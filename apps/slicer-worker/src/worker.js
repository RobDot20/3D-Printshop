import 'dotenv/config';
import { Worker, UnrecoverableError } from 'bullmq';
import IORedis from 'ioredis';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import fs from 'node:fs/promises';
import { PRINTER_BED_MM } from '@printshop/shared';
import prisma from './lib/prisma.js';
import { parsePrusaGcodeMetadata } from './lib/gcodeParser.js';
import { calculateQuotePrice } from './lib/pricing.js';

const execFileAsync = promisify(execFile);

const UPLOAD_DIR = process.env.UPLOAD_DIR || '/data/uploads';
const GCODE_DIR = process.env.GCODE_DIR || '/data/gcode';
const PRUSA_SLICER_BIN = process.env.PRUSA_SLICER_BIN || 'prusa-slicer';
const NICE_BIN = process.env.NICE_BIN || '/usr/bin/nice';
const SLICING_QUEUE_NAME = 'slicing-queue';
const BED_TOLERANCE_MM = 0.05;

function execPrusaLowPriority(args, options) {
  return execFileAsync(NICE_BIN, ['-n', '15', PRUSA_SLICER_BIN, ...args], options);
}

const redisConnection = new IORedis(process.env.REDIS_URL, { maxRetriesPerRequest: null });

/**
 * Parses `prusa-slicer --info` output across one or more mesh blocks (including multi-object .3mf).
 */
function parsePrusaInfoBounds(stdout) {
  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  let maxSizeX = 0;
  let maxSizeY = 0;
  let maxSizeZ = 0;
  let totalFacets = 0;
  let foundMinMax = false;
  let foundSize = false;

  const lines = String(stdout || '').split(/\r?\n/);
  for (const line of lines) {
    const match = line.match(/^\s*([a-z0-9_]+)\s*=\s*([-+]?\d+(?:\.\d+)?)\s*$/i);
    if (!match) continue;
    const key = match[1].toLowerCase();
    const val = Number.parseFloat(match[2]);
    if (!Number.isFinite(val)) continue;

    switch (key) {
      case 'min_x':
        minX = Math.min(minX, val);
        foundMinMax = true;
        break;
      case 'max_x':
        maxX = Math.max(maxX, val);
        foundMinMax = true;
        break;
      case 'min_y':
        minY = Math.min(minY, val);
        foundMinMax = true;
        break;
      case 'max_y':
        maxY = Math.max(maxY, val);
        foundMinMax = true;
        break;
      case 'min_z':
        minZ = Math.min(minZ, val);
        foundMinMax = true;
        break;
      case 'max_z':
        maxZ = Math.max(maxZ, val);
        foundMinMax = true;
        break;
      case 'size_x':
        maxSizeX = Math.max(maxSizeX, val);
        foundSize = true;
        break;
      case 'size_y':
        maxSizeY = Math.max(maxSizeY, val);
        foundSize = true;
        break;
      case 'size_z':
        maxSizeZ = Math.max(maxSizeZ, val);
        foundSize = true;
        break;
      case 'number_of_facets':
        totalFacets += Math.round(val);
        break;
      default:
        break;
    }
  }

  if (totalFacets <= 0) {
    return null;
  }

  if (
    foundMinMax &&
    Number.isFinite(minX) &&
    Number.isFinite(maxX) &&
    Number.isFinite(minY) &&
    Number.isFinite(maxY) &&
    Number.isFinite(minZ) &&
    Number.isFinite(maxZ)
  ) {
    return {
      x: Number((maxX - minX).toFixed(2)),
      y: Number((maxY - minY).toFixed(2)),
      z: Number((maxZ - minZ).toFixed(2)),
    };
  }

  if (foundSize && (maxSizeX > 0 || maxSizeY > 0 || maxSizeZ > 0)) {
    return {
      x: Number(maxSizeX.toFixed(2)),
      y: Number(maxSizeY.toFixed(2)),
      z: Number(maxSizeZ.toFixed(2)),
    };
  }

  return null;
}

async function processCleanupGcodeJob(job) {
  const fileNames = Array.isArray(job.data?.gcodeFileNames) ? job.data.gcodeFileNames : [];
  const resolvedBase = path.resolve(GCODE_DIR);
  let cleaned = 0;

  for (const rawName of fileNames) {
    const baseName = path.basename(String(rawName || ''));
    if (!baseName || baseName === '.' || baseName === '..' || !baseName.endsWith('.gcode')) {
      continue;
    }
    const targetPath = path.resolve(resolvedBase, baseName);
    if (!targetPath.startsWith(resolvedBase + path.sep)) {
      continue;
    }
    try {
      await fs.unlink(targetPath);
      cleaned += 1;
    } catch (err) {
      if (err.code !== 'ENOENT') {
        console.warn(`[Worker] Failed to unlink expired G-code ${baseName}:`, err.message);
      }
    }
  }

  console.log(`[Worker] Cleaned up ${cleaned} expired G-code file(s).`);
  return { cleaned };
}

async function processSlicingJob(job) {
  const { quoteId, stlFileName, filament } = job.data;
  const layerHeightMm = job.data.layerHeightMm ?? job.data.layerHeight;
  const infillPercentage = job.data.infillPercentage ?? job.data.infill;
  const supportsEnabled = Boolean(job.data.supportsEnabled);
  const scalePercentage = Number(job.data.scalePercentage ?? 100);
  const scaleFactor = Number((scalePercentage / 100).toFixed(4));
  const densityGPerCm3 = Number(filament?.densityGPerCm3 ?? filament?.density ?? 1.24);
  const nozzleTempC =
    filament?.nozzleTempC !== undefined && filament?.nozzleTempC !== null
      ? Number(filament.nozzleTempC)
      : null;
  const bedTempC =
    filament?.bedTempC !== undefined && filament?.bedTempC !== null
      ? Number(filament.bedTempC)
      : null;

  const safeFileName = path.basename(String(stlFileName || ''));
  const inputModelPath = path.join(UPLOAD_DIR, safeFileName);
  const gcodeFileName = `${safeFileName.replace(/\.(stl|3mf)$/i, '')}.gcode`;
  const outputGcodePath = path.join(GCODE_DIR, gcodeFileName);

  console.log(
    `[Worker] Starting job ${job.id} for Quote ${quoteId} (${safeFileName}, scale=${scalePercentage}%, supports=${supportsEnabled}, nozzle=${nozzleTempC ?? 'default'}C, bed=${bedTempC ?? 'default'}C)`
  );

  await prisma.customQuote.update({
    where: { id: quoteId },
    data: { status: 'SLICING', errorMessage: null },
  });

  await fs.mkdir(GCODE_DIR, { recursive: true });

  // 1. Inspect scaled geometry dimensions against printer bed bounds (low CPU priority)
  const { stdout: infoStdout } = await execPrusaLowPriority(
    ['--scale', String(scaleFactor), '--info', inputModelPath],
    {
      timeout: 30_000,
      maxBuffer: 5 * 1024 * 1024,
    }
  );

  const dimensionsMm = parsePrusaInfoBounds(infoStdout);
  if (!dimensionsMm) {
    throw new UnrecoverableError('Fișierul 3D nu conține geometrie validă pentru printare.');
  }

  // Persist scaled bounding box immediately so frontend/admin can see dimensions even if oversized
  await prisma.customQuote.update({
    where: { id: quoteId },
    data: { dimensionsMm },
  });

  if (
    dimensionsMm.x > PRINTER_BED_MM.x + BED_TOLERANCE_MM ||
    dimensionsMm.y > PRINTER_BED_MM.y + BED_TOLERANCE_MM ||
    dimensionsMm.z > PRINTER_BED_MM.z + BED_TOLERANCE_MM
  ) {
    throw new UnrecoverableError(
      `Modelul depășește volumul maxim de printare (${PRINTER_BED_MM.x}×${PRINTER_BED_MM.y}×${PRINTER_BED_MM.z} mm). Dimensiuni la ${scalePercentage}%: ${dimensionsMm.x}×${dimensionsMm.y}×${dimensionsMm.z} mm.`
    );
  }

  // 2. Build safe CLI arguments for PrusaSlicer
  const cliArgs = [
    '--export-gcode',
    '--center', `${PRINTER_BED_MM.x / 2},${PRINTER_BED_MM.y / 2}`,
    '--ensure-on-bed',
    '--layer-height', String(layerHeightMm),
    '--first-layer-height', '0.2',
    '--fill-density', `${infillPercentage}%`,
    '--scale', String(scaleFactor),
    '--filament-diameter', '1.75',
    '--filament-density', String(densityGPerCm3),
    '--nozzle-diameter', '0.4',
    '--perimeters', '3',
  ];

  if (Number.isFinite(nozzleTempC) && nozzleTempC > 0) {
    const tempStr = String(Math.round(nozzleTempC));
    cliArgs.push('--temperature', tempStr, '--first-layer-temperature', tempStr);
  }

  if (Number.isFinite(bedTempC) && bedTempC >= 0) {
    const bedTempStr = String(Math.round(bedTempC));
    cliArgs.push('--bed-temperature', bedTempStr, '--first-layer-bed-temperature', bedTempStr);
  }

  if (supportsEnabled) {
    cliArgs.push('--support-material');
  }

  cliArgs.push('--output', outputGcodePath, inputModelPath);

  if (process.env.PRUSA_PROFILE_PATH) {
    cliArgs.unshift('--load', process.env.PRUSA_PROFILE_PATH);
  }

  // 3. Run headless PrusaSlicer CLI at low CPU priority with a 90-second timeout
  await execPrusaLowPriority(cliArgs, {
    timeout: 90_000,
    maxBuffer: 10 * 1024 * 1024,
  });

  // 4. Parse the generated G-code footer for time, filament mass, and length
  const { printTimeSeconds, filamentGrams, filamentLengthMm } = await parsePrusaGcodeMetadata(
    outputGcodePath,
    densityGPerCm3
  );

  // 5. Calculate exact quote price (RON)
  const { totalPrice } = calculateQuotePrice({
    filamentGrams,
    printTimeSeconds,
    pricePerGram: filament.pricePerGram,
  });

  // 6. Atomically update CustomQuote to COMPLETED and refine linked NEW_REQUEST orders
  const updatedQuote = await prisma.$transaction(async (tx) => {
    const savedQuote = await tx.customQuote.update({
      where: { id: quoteId },
      data: {
        status: 'COMPLETED',
        gcodeFilePath: gcodeFileName,
        dimensionsMm,
        estimatedTimeSec: printTimeSeconds,
        estimatedWeightG: filamentGrams,
        estimatedLengthMm: filamentLengthMm,
        calculatedPrice: totalPrice.toFixed(2),
        errorMessage: null,
      },
    });

    const linkedItems = await tx.orderItem.findMany({
      where: {
        customQuoteId: quoteId,
        order: { status: 'NEW_REQUEST' },
      },
      select: { id: true, orderId: true },
    });

    if (linkedItems.length > 0) {
      await tx.orderItem.updateMany({
        where: { id: { in: linkedItems.map((item) => item.id) } },
        data: { unitPrice: totalPrice.toFixed(2) },
      });

      const affectedOrderIds = [...new Set(linkedItems.map((item) => item.orderId))];
      for (const orderId of affectedOrderIds) {
        const orderItems = await tx.orderItem.findMany({
          where: { orderId },
          select: { unitPrice: true, quantity: true },
        });
        const totalBani = orderItems.reduce(
          (sum, row) => sum + Math.round(Number(row.unitPrice) * 100) * row.quantity,
          0,
        );
        await tx.order.update({
          where: { id: orderId },
          data: { totalPrice: (totalBani / 100).toFixed(2) },
        });
      }
    }

    return savedQuote;
  }, { maxWait: 10_000, timeout: 15_000 });

  console.log(
    `[Worker] Completed Quote ${quoteId}: ${dimensionsMm.x}x${dimensionsMm.y}x${dimensionsMm.z}mm, ${filamentGrams}g, ${printTimeSeconds}s -> ${totalPrice} RON`
  );

  return updatedQuote;
}

const worker = new Worker(
  SLICING_QUEUE_NAME,
  async (job) => {
    if (job.name === 'cleanup-gcode') {
      return processCleanupGcodeJob(job);
    }

    try {
      return await processSlicingJob(job);
    } catch (error) {
      console.error(`[Worker] Job ${job.id} failed:`, error.message);

      if (job.data?.quoteId) {
        const maxAttempts = Number(job.opts?.attempts ?? 1);
        const willRetry =
          !(error instanceof UnrecoverableError) && job.attemptsMade + 1 < maxAttempts;

        await prisma.customQuote
          .update({
            where: { id: job.data.quoteId },
            data: {
              status: willRetry ? 'QUEUED' : 'FAILED',
              errorMessage: willRetry ? null : error.message,
            },
          })
          .catch((dbErr) => console.error('[Worker] Failed to update quote status:', dbErr));
      }

      throw error;
    }
  },
  {
    connection: redisConnection,
    concurrency: 1, // Process 1 slice at a time to respect 1.50 CPU / 1536M RAM limit
  }
);

worker.on('ready', () => {
  console.log('[Worker] printshop-slicer worker connected to Redis and waiting for jobs...');
});

worker.on('failed', (job, err) => {
  console.error(`[Worker] Job ${job?.id} permanently failed: ${err.message}`);
});
