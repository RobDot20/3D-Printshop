import { Router } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  ALLOWED_LAYER_HEIGHTS,
  PRINTER_BED_MM,
  estimatePrintFromGeometry,
} from '@printshop/shared';
import prisma from '../lib/prisma.js';
import { enqueueQuoteSlicing } from '../lib/enqueueSlice.js';
import { analyzeMeshFile } from '../lib/meshMetrics.js';
import { redisConnection } from '../lib/queue.js';
import { quoteUploadLimiter } from '../lib/rateLimiters.js';
import {
  UPLOAD_DIR,
  uploadModel,
  validateAndPrepareMeshFile,
  resolveContainedPath,
} from '../middleware/uploadModel.js';

const router = Router();

const QUOTE_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const BED_TOLERANCE_MM = 0.05;
const SLICE_COOLDOWN_SECONDS = 100;
const MAX_SLICE_BATCH = 5;

function getSliceCooldownKey(req) {
  const rawIp = req.ip || req.socket?.remoteAddress || 'unknown';
  return `printshop:slice_cooldown:${rawIp}`;
}

function buildCooldownPayload(ttlSeconds) {
  const cooldownRemainingSec = ttlSeconds > 0 ? Math.ceil(ttlSeconds) : 0;
  return {
    cooldownSeconds: SLICE_COOLDOWN_SECONDS,
    cooldownRemainingSec,
    cooldownUntil:
      cooldownRemainingSec > 0
        ? new Date(Date.now() + cooldownRemainingSec * 1000).toISOString()
        : null,
  };
}

function formatQuote(quote) {
  return {
    ...quote,
    calculatedPrice:
      quote.calculatedPrice !== null && quote.calculatedPrice !== undefined
        ? Number(quote.calculatedPrice)
        : null,
    filament: quote.filament
      ? {
          ...quote.filament,
          pricePerGram: Number(quote.filament.pricePerGram),
        }
      : quote.filament,
  };
}

function parseBooleanStrict(value, defaultValue = false) {
  if (value === undefined || value === null || value === '') {
    return defaultValue;
  }
  if (value === true || value === 'true' || value === '1') {
    return true;
  }
  if (value === false || value === 'false' || value === '0') {
    return false;
  }
  return null;
}

/**
 * POST /api/quotes
 * Two-stage hybrid quoting (Stage 1):
 * Validates and sanitizes the uploaded .stl/.3mf, computes exact triangle volume/area in pure JS
 * (no PrusaSlicer CPU spike), verifies bed bounds, saves CustomQuote with status ESTIMATED and
 * rounded-up .00/.50 RON price. Real PrusaSlicer slicing runs only after order checkout or admin request.
 */
router.post('/', quoteUploadLimiter, uploadModel.single('model'), async (req, res) => {
  if (!req.file) {
    return res
      .status(400)
      .json({ error: 'Lipsește fișierul 3D (.stl sau .3mf) în câmpul "model".' });
  }

  const uploadedFilePath = req.file.path;

  try {
    // 1. Validate mesh structure & sanitize .3mf (strips embedded slicer/printer configs)
    const ext = path.extname(req.file.originalname).toLowerCase();
    let fileFormat;
    try {
      fileFormat = await validateAndPrepareMeshFile(uploadedFilePath, ext);
    } catch (validationErr) {
      await fs.unlink(uploadedFilePath).catch(() => {});
      return res.status(400).json({ error: validationErr.message });
    }

    // 2. Parse & validate print parameters
    const { filamentId } = req.body;
    const layerHeight = Number.parseFloat(req.body.layerHeight ?? '0.2');
    const infillRaw = req.body.infill ?? '15';
    const infill = Number.parseInt(String(infillRaw), 10);
    const supportsEnabled = parseBooleanStrict(req.body.supportsEnabled, false);
    const scalePercentage = Number.parseFloat(req.body.scalePercentage ?? '100');

    if (!filamentId || typeof filamentId !== 'string') {
      await fs.unlink(uploadedFilePath).catch(() => {});
      return res.status(400).json({ error: 'filamentId este obligatoriu.' });
    }

    if (!ALLOWED_LAYER_HEIGHTS.includes(layerHeight)) {
      await fs.unlink(uploadedFilePath).catch(() => {});
      return res.status(400).json({
        error: `Înălțime strat invalidă. Valori permise: ${ALLOWED_LAYER_HEIGHTS.join(', ')} mm.`,
      });
    }

    if (
      !Number.isInteger(infill) ||
      String(infill) !== String(infillRaw).trim() ||
      infill < 10 ||
      infill > 100
    ) {
      await fs.unlink(uploadedFilePath).catch(() => {});
      return res.status(400).json({
        error: 'Densitatea infill trebuie să fie un număr întreg între 10 și 100.',
      });
    }

    if (supportsEnabled === null) {
      await fs.unlink(uploadedFilePath).catch(() => {});
      return res.status(400).json({ error: 'supportsEnabled trebuie să fie true sau false.' });
    }

    if (!Number.isFinite(scalePercentage) || scalePercentage < 25 || scalePercentage > 500) {
      await fs.unlink(uploadedFilePath).catch(() => {});
      return res.status(400).json({
        error: 'Scara (scalePercentage) trebuie să fie între 25 și 500.',
      });
    }

    // 3. Verify filament exists and is in stock
    const filament = await prisma.filament.findUnique({
      where: { id: filamentId },
    });

    if (!filament || !filament.inStock) {
      await fs.unlink(uploadedFilePath).catch(() => {});
      return res.status(404).json({ error: 'Filamentul selectat nu există sau nu este în stoc.' });
    }

    // 4. Analyze mesh geometry in pure JS (~5-25 ms) — zero PrusaSlicer CPU/RAM load
    let metrics;
    try {
      metrics = await analyzeMeshFile(uploadedFilePath, fileFormat);
    } catch (meshErr) {
      await fs.unlink(uploadedFilePath).catch(() => {});
      return res.status(400).json({
        error: meshErr.message || 'Modelul 3D nu a putut fi analizat.',
      });
    }

    const scaleFactor = scalePercentage / 100;
    const dimensionsMm = {
      x: Number((metrics.dimensionsMm.x * scaleFactor).toFixed(2)),
      y: Number((metrics.dimensionsMm.y * scaleFactor).toFixed(2)),
      z: Number((metrics.dimensionsMm.z * scaleFactor).toFixed(2)),
    };

    if (
      dimensionsMm.x > PRINTER_BED_MM.x + BED_TOLERANCE_MM ||
      dimensionsMm.y > PRINTER_BED_MM.y + BED_TOLERANCE_MM ||
      dimensionsMm.z > PRINTER_BED_MM.z + BED_TOLERANCE_MM
    ) {
      await fs.unlink(uploadedFilePath).catch(() => {});
      return res.status(400).json({
        error: `Modelul depășește volumul maxim de printare (${PRINTER_BED_MM.x}×${PRINTER_BED_MM.y}×${PRINTER_BED_MM.z} mm). Dimensiuni la ${scalePercentage}%: ${dimensionsMm.x}×${dimensionsMm.y}×${dimensionsMm.z} mm.`,
      });
    }

    // 5. Compute conservative rounded-up estimate (.00 / .50 RON)
    const estimate = estimatePrintFromGeometry({
      volumeCm3: metrics.volumeCm3,
      surfaceAreaCm2: metrics.surfaceAreaCm2,
      overhangAreaCm2: metrics.overhangAreaCm2,
      scalePercentage,
      layerHeightMm: layerHeight,
      infillPercentage: infill,
      supportsEnabled,
      densityGPerCm3: Number(filament.densityGPerCm3 ?? 1.24),
      pricePerGram: Number(filament.pricePerGram),
    });

    // 6. Persist CustomQuote as ESTIMATED (slicing deferred until order submit or admin action)
    const quoteId = crypto.randomUUID();
    const expiresAt = new Date(Date.now() + QUOTE_TTL_MS);

    const quote = await prisma.customQuote.create({
      data: {
        id: quoteId,
        originalFileName: req.file.originalname,
        stlFilePath: req.file.filename,
        fileFormat,
        layerHeightMm: layerHeight,
        infillPercentage: infill,
        supportsEnabled,
        scalePercentage,
        dimensionsMm,
        estimatedWeightG: estimate.estimatedWeightG,
        estimatedTimeSec: estimate.estimatedTimeSec,
        calculatedPrice: estimate.estimatedPrice.toFixed(2),
        bullMqJobId: null,
        status: 'ESTIMATED',
        filamentId: filament.id,
        expiresAt,
      },
      include: {
        filament: true,
      },
    });

    return res.status(201).json({
      message: 'Estimarea a fost calculată și salvată.',
      quote: formatQuote(quote),
    });
  } catch (error) {
    console.error('[POST /api/quotes] Error:', error);
    await fs.unlink(uploadedFilePath).catch(() => {});
    return res.status(500).json({ error: 'Nu s-a putut procesa cererea de ofertă.' });
  }
});

/**
 * GET /api/quotes/slice-cooldown
 * Returns remaining server-side cooldown (seconds) before this IP can trigger exact slicing again.
 */
router.get('/slice-cooldown', async (req, res) => {
  try {
    const ttl = await redisConnection.ttl(getSliceCooldownKey(req));
    return res.json(buildCooldownPayload(ttl));
  } catch (error) {
    console.error('[GET /api/quotes/slice-cooldown] Error:', error);
    return res.status(500).json({ error: 'Nu s-a putut verifica timpul de așteptare.' });
  }
});

/**
 * POST /api/quotes/slice-exact
 * Body: { quoteIds: string[] }
 * Enqueues on-demand low-priority PrusaSlicer slicing for eligible custom quotes (ESTIMATED/FAILED),
 * enforcing a 100-second per-IP Redis cooldown.
 */
router.post('/slice-exact', async (req, res) => {
  try {
    const rawIds = req.body?.quoteIds;
    if (!Array.isArray(rawIds)) {
      return res.status(400).json({ error: 'Lista quoteIds este obligatorie.' });
    }

    const uniqueIds = [
      ...new Set(
        rawIds
          .filter((id) => typeof id === 'string')
          .map((id) => id.trim())
          .filter(Boolean),
      ),
    ];

    if (uniqueIds.length === 0 || uniqueIds.length > 10) {
      return res.status(400).json({
        error: 'Trimite între 1 și 10 oferte personalizate pentru calculul exact.',
      });
    }

    const foundQuotes = await prisma.customQuote.findMany({
      where: { id: { in: uniqueIds } },
      include: { filament: true },
    });

    if (foundQuotes.length === 0) {
      return res.status(404).json({ error: 'Ofertele selectate nu au fost găsite.' });
    }

    const now = new Date();
    const validQuotes = foundQuotes.filter((q) => !q.expiresAt || q.expiresAt >= now);
    if (validQuotes.length === 0) {
      return res.status(400).json({
        error: 'Oferta personalizată a expirat. Te rugăm să încarci din nou modelul 3D.',
      });
    }

    const cooldownKey = getSliceCooldownKey(req);
    const eligible = validQuotes.filter(
      (q) => q.status === 'ESTIMATED' || q.status === 'FAILED',
    );

    if (eligible.length === 0) {
      const ttl = await redisConnection.ttl(cooldownKey);
      const allCompleted = validQuotes.every((q) => q.status === 'COMPLETED');
      return res.status(allCompleted ? 200 : 202).json({
        message: allCompleted
          ? 'Prețul exact PrusaSlicer este deja calculat.'
          : 'Felierea exactă în PrusaSlicer este deja în curs.',
        quotes: validQuotes.map(formatQuote),
        enqueuedIds: [],
        deferredCount: 0,
        ...buildCooldownPayload(ttl),
      });
    }

    const batch = eligible.slice(0, MAX_SLICE_BATCH);
    const acquired = await redisConnection.set(
      cooldownKey,
      String(Date.now()),
      'EX',
      SLICE_COOLDOWN_SECONDS,
      'NX',
    );

    if (!acquired) {
      const ttl = await redisConnection.ttl(cooldownKey);
      const retryAfterSec = ttl > 0 ? ttl : SLICE_COOLDOWN_SECONDS;
      res.setHeader('Retry-After', String(retryAfterSec));
      return res.status(429).json({
        error: `Poți calcula din nou prețul exact peste ${retryAfterSec} secunde (protecție server).`,
        retryAfterSec,
        ...buildCooldownPayload(retryAfterSec),
      });
    }

    const updatedMap = new Map(validQuotes.map((q) => [q.id, q]));
    const enqueuedIds = [];

    for (const quote of batch) {
      try {
        const isRetry = quote.status === 'FAILED' || Boolean(quote.bullMqJobId);
        const updatedQuote = await enqueueQuoteSlicing(quote, quote.filament, { isRetry });
        updatedMap.set(quote.id, updatedQuote);
        enqueuedIds.push(quote.id);
      } catch (enqueueErr) {
        console.error(
          `[POST /api/quotes/slice-exact] Failed to enqueue quote ${quote.id}:`,
          enqueueErr.message,
        );
      }
    }

    if (enqueuedIds.length === 0) {
      await redisConnection.del(cooldownKey).catch(() => {});
      return res.status(500).json({
        error: 'Nu s-a putut porni felierea PrusaSlicer. Încearcă din nou.',
      });
    }

    const updatedQuotes = validQuotes.map((q) => updatedMap.get(q.id) || q);

    return res.status(202).json({
      message: 'Felierea exactă în PrusaSlicer a pornit.',
      quotes: updatedQuotes.map(formatQuote),
      enqueuedIds,
      deferredCount: Math.max(0, eligible.length - batch.length),
      ...buildCooldownPayload(SLICE_COOLDOWN_SECONDS),
    });
  } catch (error) {
    console.error('[POST /api/quotes/slice-exact] Error:', error);
    return res.status(500).json({ error: 'Nu s-a putut porni verificarea exactă a prețului.' });
  }
});

/**
 * GET /api/quotes/:id
 * Returns current CustomQuote state (ESTIMATED, QUEUED, SLICING, COMPLETED, FAILED).
 */
router.get('/:id', async (req, res) => {
  try {
    const quote = await prisma.customQuote.findUnique({
      where: { id: req.params.id },
      include: {
        filament: {
          select: {
            id: true,
            name: true,
            brand: true,
            materialType: true,
            colorHex: true,
            pricePerGram: true,
            densityGPerCm3: true,
          },
        },
      },
    });

    if (!quote) {
      return res.status(404).json({ error: 'Oferta nu a fost găsită.' });
    }

    return res.json(formatQuote(quote));
  } catch (error) {
    console.error('[GET /api/quotes/:id] Error:', error);
    return res.status(500).json({ error: 'Nu s-a putut prelua statusul ofertei.' });
  }
});

/**
 * GET /api/quotes/:id/model
 * Streams the sanitized .stl/.3mf file from /data/uploads for ModelViewer3D.
 */
router.get('/:id/model', async (req, res) => {
  try {
    const quote = await prisma.customQuote.findUnique({
      where: { id: req.params.id },
      select: { id: true, stlFilePath: true, fileFormat: true },
    });

    if (!quote) {
      return res.status(404).json({ error: 'Oferta nu a fost găsită.' });
    }

    const filePath = resolveContainedPath(UPLOAD_DIR, quote.stlFilePath);
    if (!filePath) {
      return res.status(404).json({ error: 'Fișierul modelului nu este disponibil.' });
    }

    try {
      await fs.access(filePath);
    } catch {
      return res.status(404).json({ error: 'Fișierul modelului lipsește de pe disc.' });
    }

    const fmt = quote.fileFormat === '3mf' ? '3mf' : 'stl';
    const contentType = fmt === '3mf' ? 'model/3mf' : 'model/stl';
    res.setHeader('Content-Type', contentType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', `attachment; filename="quote-${quote.id}.${fmt}"`);
    return res.sendFile(filePath);
  } catch (error) {
    console.error('[GET /api/quotes/:id/model] Error:', error);
    return res.status(500).json({ error: 'Nu s-a putut transmite fișierul 3D.' });
  }
});

export default router;
