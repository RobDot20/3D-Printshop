import prisma from './prisma.js';
import { slicingQueue } from './queue.js';

/**
 * Transitions a CustomQuote to QUEUED and enqueues a deferred PrusaSlicer job
 * on BullMQ `slicing-queue`. Used by POST /api/orders and POST /api/admin/quotes/:id/slice.
 */
export async function enqueueQuoteSlicing(quote, filament, { isRetry = false } = {}) {
  const jobId = isRetry ? `quote-${quote.id}-${Date.now()}` : `quote-${quote.id}`;

  const updatedQuote = await prisma.customQuote.update({
    where: { id: quote.id },
    data: {
      status: 'QUEUED',
      errorMessage: null,
      bullMqJobId: jobId,
    },
    include: {
      filament: true,
    },
  });

  await slicingQueue.add(
    'slice-model',
    {
      quoteId: updatedQuote.id,
      stlFileName: updatedQuote.stlFilePath,
      fileFormat: updatedQuote.fileFormat || 'stl',
      layerHeightMm: updatedQuote.layerHeightMm,
      infillPercentage: updatedQuote.infillPercentage,
      supportsEnabled: Boolean(updatedQuote.supportsEnabled),
      scalePercentage: updatedQuote.scalePercentage,
      filament: {
        id: filament.id,
        materialType: filament.materialType,
        pricePerGram: Number(filament.pricePerGram),
        densityGPerCm3: Number(filament.densityGPerCm3 ?? 1.24),
        nozzleTempC: filament.nozzleTempC,
        bedTempC: filament.bedTempC,
      },
    },
    { jobId },
  );

  return updatedQuote;
}
