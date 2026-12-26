import fs from 'node:fs/promises';
import prisma from './prisma.js';
import { slicingQueue } from './queue.js';
import { UPLOAD_DIR, GCODE_DIR, resolveContainedPath } from '../middleware/uploadModel.js';

const CLEANUP_INTERVAL_MS = 6 * 60 * 60 * 1000; // 6 hours

/**
 * Deletes expired un-ordered CustomQuote records and cleans up their mesh and G-code files.
 * Because /data/gcode is mounted read-only in printshop-api, G-code deletions hitting EROFS
 * are delegated to slicer-worker via a BullMQ cleanup-gcode job.
 */
export async function cleanupExpiredQuotes() {
  try {
    const expiredQuotes = await prisma.customQuote.findMany({
      where: {
        expiresAt: { lt: new Date() },
        orderItems: { none: {} },
      },
      select: {
        id: true,
        stlFilePath: true,
        gcodeFilePath: true,
      },
      take: 500,
    });

    if (expiredQuotes.length === 0) {
      return { deleted: 0, delegatedGcode: 0 };
    }

    const gcodeForWorker = [];
    let deletedCount = 0;

    for (const quote of expiredQuotes) {
      // Remove DB row first guarded by orderItems: none to avoid deleting a concurrently ordered quote
      const deleted = await prisma.customQuote.deleteMany({
        where: {
          id: quote.id,
          orderItems: { none: {} },
        },
      });

      if (deleted.count === 0) {
        continue;
      }
      deletedCount += 1;

      const uploadPath = resolveContainedPath(UPLOAD_DIR, quote.stlFilePath);
      if (uploadPath) {
        await fs.unlink(uploadPath).catch((err) => {
          if (err.code !== 'ENOENT') {
            console.warn(`[Cleanup] Could not unlink upload ${quote.stlFilePath}:`, err.message);
          }
        });
      }

      if (quote.gcodeFilePath) {
        const gcodePath = resolveContainedPath(GCODE_DIR, quote.gcodeFilePath);
        if (gcodePath) {
          try {
            await fs.unlink(gcodePath);
          } catch (err) {
            if (err.code === 'EROFS' || err.code === 'EACCES') {
              gcodeForWorker.push(quote.gcodeFilePath);
            } else if (err.code !== 'ENOENT') {
              console.warn(`[Cleanup] Could not unlink gcode ${quote.gcodeFilePath}:`, err.message);
            }
          }
        }
      }
    }

    if (gcodeForWorker.length > 0) {
      await slicingQueue.add('cleanup-gcode', { gcodeFileNames: gcodeForWorker });
    }

    console.log(
      `[Cleanup] Removed ${deletedCount} expired quote(s); delegated ${gcodeForWorker.length} G-code file(s) to worker.`
    );
    return { deleted: deletedCount, delegatedGcode: gcodeForWorker.length };
  } catch (error) {
    console.error('[Cleanup] Error cleaning up expired quotes:', error);
    return { deleted: 0, delegatedGcode: 0, error: error.message };
  }
}

export function startQuoteCleanupScheduler() {
  cleanupExpiredQuotes();
  const timer = setInterval(cleanupExpiredQuotes, CLEANUP_INTERVAL_MS);
  if (typeof timer.unref === 'function') {
    timer.unref();
  }
  return timer;
}
