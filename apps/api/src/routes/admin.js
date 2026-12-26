import { Router } from 'express';
import fs from 'node:fs/promises';
import path from 'node:path';
import { ORDER_STATUSES, SUPPORTED_MATERIALS } from '@printshop/shared';
import prisma from '../lib/prisma.js';
import { enqueueQuoteSlicing } from '../lib/enqueueSlice.js';
import { adminLoginLimiter } from '../lib/rateLimiters.js';
import {
  ADMIN_COOKIE_NAME,
  isAdminConfigured,
  verifyAdminPassword,
  createAdminSessionToken,
  getCookieOptions,
  requireAdmin,
} from '../middleware/adminAuth.js';
import {
  UPLOAD_DIR,
  CATALOG_DIR,
  GCODE_DIR,
  uploadCatalogAssets,
  validateThumbnailSize,
  validateAndPrepareMeshFile,
  validateImageMagicBytes,
  resolveContainedPath,
} from '../middleware/uploadModel.js';

const router = Router();

function formatFilament(filament) {
  return {
    ...filament,
    pricePerGram: Number(filament.pricePerGram),
  };
}

function formatCatalogModel(model) {
  return {
    ...model,
    basePrice: Number(model.basePrice),
  };
}

function formatAdminOrder(order) {
  return {
    ...order,
    totalPrice: Number(order.totalPrice),
    items: (order.items || []).map((item) => ({
      ...item,
      unitPrice: Number(item.unitPrice),
      filament: item.filament ? formatFilament(item.filament) : null,
      catalogModel: item.catalogModel ? formatCatalogModel(item.catalogModel) : null,
      customQuote: item.customQuote
        ? {
            ...item.customQuote,
            calculatedPrice:
              item.customQuote.calculatedPrice !== null &&
              item.customQuote.calculatedPrice !== undefined
                ? Number(item.customQuote.calculatedPrice)
                : null,
          }
        : null,
    })),
  };
}

function parseBoolField(value) {
  if (value === undefined) return undefined;
  if (value === true || value === 'true' || value === '1') return true;
  if (value === false || value === 'false' || value === '0') return false;
  return null;
}

function parseDimensionsMm(raw) {
  let parsed = raw;
  if (typeof raw === 'string') {
    try {
      parsed = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return null;
  }
  const { x, y, z } = parsed;
  if (
    typeof x !== 'number' ||
    typeof y !== 'number' ||
    typeof z !== 'number' ||
    !Number.isFinite(x) ||
    !Number.isFinite(y) ||
    !Number.isFinite(z) ||
    x < 0 ||
    y < 0 ||
    z < 0
  ) {
    return null;
  }
  return { x, y, z };
}

function maybeCatalogMultipart(req, res, next) {
  if (req.is('multipart/form-data')) {
    return uploadCatalogAssets.fields([
      { name: 'model', maxCount: 1 },
      { name: 'thumbnail', maxCount: 1 },
    ])(req, res, next);
  }
  return next();
}

async function unlinkUploadedCatalogFiles(files) {
  const modelFile = files?.model?.[0];
  const thumbFile = files?.thumbnail?.[0];
  if (modelFile?.path) await fs.unlink(modelFile.path).catch(() => {});
  if (thumbFile?.path) await fs.unlink(thumbFile.path).catch(() => {});
}

// ============================================================================
// Auth endpoints (public)
// ============================================================================

router.post('/login', adminLoginLimiter, (req, res) => {
  if (!isAdminConfigured()) {
    return res.status(503).json({
      error: 'ADMIN_PASSWORD nu este configurată pe server.',
    });
  }

  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!verifyAdminPassword(password)) {
    return res.status(401).json({ error: 'Parolă administrator incorectă.' });
  }

  const token = createAdminSessionToken();
  res.cookie(ADMIN_COOKIE_NAME, token, getCookieOptions(req));
  return res.json({ authenticated: true });
});

router.post('/logout', (req, res) => {
  const opts = getCookieOptions(req);
  res.clearCookie(ADMIN_COOKIE_NAME, {
    httpOnly: opts.httpOnly,
    sameSite: opts.sameSite,
    path: opts.path,
    secure: opts.secure,
  });
  return res.json({ authenticated: false });
});

// Protect all remaining /api/admin/* endpoints
router.use(requireAdmin);

router.get('/me', (_req, res) => {
  return res.json({ authenticated: true });
});

// ============================================================================
// Orders management
// ============================================================================

router.get('/orders', async (req, res) => {
  try {
    const { status, search } = req.query;
    const whereClause = {};

    if (status) {
      const normalizedStatus = String(status).trim().toUpperCase();
      if (!ORDER_STATUSES.includes(normalizedStatus)) {
        return res.status(400).json({ error: 'Status comandă invalid.' });
      }
      whereClause.status = normalizedStatus;
    }

    const q = typeof search === 'string' ? search.trim() : '';
    if (q) {
      whereClause.OR = [
        { orderCode: { contains: q, mode: 'insensitive' } },
        { customerName: { contains: q, mode: 'insensitive' } },
        { customerPhone: { contains: q, mode: 'insensitive' } },
        { customerEmail: { contains: q, mode: 'insensitive' } },
      ];
    }

    const orders = await prisma.order.findMany({
      where: whereClause,
      orderBy: { createdAt: 'desc' },
      include: {
        items: {
          include: {
            filament: true,
            catalogModel: true,
            customQuote: true,
          },
        },
      },
    });

    return res.json({
      count: orders.length,
      items: orders.map(formatAdminOrder),
    });
  } catch (error) {
    console.error('[GET /api/admin/orders] Error:', error);
    return res.status(500).json({ error: 'Nu s-au putut încărca comenzile.' });
  }
});

router.get('/orders/:id', async (req, res) => {
  try {
    const order = await prisma.order.findUnique({
      where: { id: req.params.id },
      include: {
        items: {
          include: {
            filament: true,
            catalogModel: true,
            customQuote: true,
          },
        },
      },
    });

    if (!order) {
      return res.status(404).json({ error: 'Comanda nu a fost găsită.' });
    }

    return res.json(formatAdminOrder(order));
  } catch (error) {
    console.error('[GET /api/admin/orders/:id] Error:', error);
    return res.status(500).json({ error: 'Nu s-a putut încărca comanda.' });
  }
});

router.patch('/orders/:id/status', async (req, res) => {
  try {
    const nextStatus =
      typeof req.body?.status === 'string' ? req.body.status.trim().toUpperCase() : '';

    if (!ORDER_STATUSES.includes(nextStatus)) {
      return res.status(400).json({
        error: `Status invalid. Valori permise: ${ORDER_STATUSES.join(', ')}.`,
      });
    }

    const existing = await prisma.order.findUnique({ where: { id: req.params.id } });
    if (!existing) {
      return res.status(404).json({ error: 'Comanda nu a fost găsită.' });
    }

    const updated = await prisma.order.update({
      where: { id: req.params.id },
      data: { status: nextStatus },
      include: {
        items: {
          include: {
            filament: true,
            catalogModel: true,
            customQuote: true,
          },
        },
      },
    });

    return res.json(formatAdminOrder(updated));
  } catch (error) {
    console.error('[PATCH /api/admin/orders/:id/status] Error:', error);
    return res.status(500).json({ error: 'Nu s-a putut actualiza statusul comenzii.' });
  }
});

// ============================================================================
// Quote file downloads (original/sanitized mesh & .gcode)
// ============================================================================

router.get('/quotes/:id/file', async (req, res) => {
  try {
    const quote = await prisma.customQuote.findUnique({
      where: { id: req.params.id },
      select: { id: true, stlFilePath: true, originalFileName: true, fileFormat: true },
    });

    if (!quote) {
      return res.status(404).json({ error: 'Oferta nu a fost găsită.' });
    }

    const filePath = resolveContainedPath(UPLOAD_DIR, quote.stlFilePath);
    if (!filePath) {
      return res.status(404).json({ error: 'Fișierul nu este disponibil.' });
    }

    try {
      await fs.access(filePath);
    } catch {
      return res.status(404).json({ error: 'Fișierul lipsește de pe disc.' });
    }

    const fmt = quote.fileFormat === '3mf' ? '3mf' : 'stl';
    const downloadName = path.basename(quote.originalFileName || `quote-${quote.id}.${fmt}`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return res.download(filePath, downloadName);
  } catch (error) {
    console.error('[GET /api/admin/quotes/:id/file] Error:', error);
    return res.status(500).json({ error: 'Nu s-a putut descărca fișierul.' });
  }
});

router.get('/quotes/:id/gcode', async (req, res) => {
  try {
    const quote = await prisma.customQuote.findUnique({
      where: { id: req.params.id },
      select: { id: true, gcodeFilePath: true },
    });

    if (!quote || !quote.gcodeFilePath) {
      return res.status(404).json({ error: 'Fișierul G-code nu este disponibil încă.' });
    }

    const filePath = resolveContainedPath(GCODE_DIR, quote.gcodeFilePath);
    if (!filePath) {
      return res.status(404).json({ error: 'Fișierul G-code nu este disponibil.' });
    }

    try {
      await fs.access(filePath);
    } catch {
      return res.status(404).json({ error: 'Fișierul G-code lipsește de pe disc.' });
    }

    res.setHeader('X-Content-Type-Options', 'nosniff');
    return res.download(filePath, `quote-${quote.id}.gcode`);
  } catch (error) {
    console.error('[GET /api/admin/quotes/:id/gcode] Error:', error);
    return res.status(500).json({ error: 'Nu s-a putut descărca fișierul G-code.' });
  }
});

/**
 * POST /api/admin/quotes/:id/slice
 * Manually triggers (or retries) deferred PrusaSlicer slicing for a custom quote.
 */
router.post('/quotes/:id/slice', async (req, res) => {
  try {
    const quote = await prisma.customQuote.findUnique({
      where: { id: req.params.id },
      include: { filament: true },
    });

    if (!quote) {
      return res.status(404).json({ error: 'Oferta nu a fost găsită.' });
    }

    if (quote.status === 'QUEUED' || quote.status === 'SLICING') {
      return res.status(409).json({
        error: 'Oferta este deja în coada sau procesul de feliere.',
      });
    }

    const updated = await enqueueQuoteSlicing(quote, quote.filament, { isRetry: true });

    return res.status(202).json({
      message: 'Jobul de feliere PrusaSlicer a fost pus în coadă.',
      quote: {
        ...updated,
        calculatedPrice:
          updated.calculatedPrice !== null && updated.calculatedPrice !== undefined
            ? Number(updated.calculatedPrice)
            : null,
        filament: updated.filament ? formatFilament(updated.filament) : null,
      },
    });
  } catch (error) {
    console.error('[POST /api/admin/quotes/:id/slice] Error:', error);
    return res.status(500).json({ error: 'Nu s-a putut porni felierea PrusaSlicer.' });
  }
});

// ============================================================================
// Catalog CRUD
// ============================================================================

router.get('/catalog', async (_req, res) => {
  try {
    const models = await prisma.catalogModel.findMany({
      orderBy: { createdAt: 'desc' },
    });

    return res.json({
      count: models.length,
      items: models.map(formatCatalogModel),
    });
  } catch (error) {
    console.error('[GET /api/admin/catalog] Error:', error);
    return res.status(500).json({ error: 'Nu s-a putut încărca catalogul.' });
  }
});

router.post(
  '/catalog',
  uploadCatalogAssets.fields([
    { name: 'model', maxCount: 1 },
    { name: 'thumbnail', maxCount: 1 },
  ]),
  async (req, res) => {
    const modelFile = req.files?.model?.[0];
    const thumbFile = req.files?.thumbnail?.[0];

    try {
      if (!modelFile) {
        await unlinkUploadedCatalogFiles(req.files);
        return res.status(400).json({ error: 'Fișierul 3D ("model") este obligatoriu.' });
      }
      if (!thumbFile) {
        await unlinkUploadedCatalogFiles(req.files);
        return res.status(400).json({ error: 'Imaginea thumbnail ("thumbnail") este obligatorie.' });
      }
      if (!validateThumbnailSize(thumbFile)) {
        await unlinkUploadedCatalogFiles(req.files);
        return res.status(400).json({ error: 'Imaginea thumbnail depășește limita de 10 MB.' });
      }

      const modelExt = path.extname(modelFile.originalname).toLowerCase();
      let fileFormat;
      try {
        fileFormat = await validateAndPrepareMeshFile(modelFile.path, modelExt);
      } catch (validationErr) {
        await unlinkUploadedCatalogFiles(req.files);
        return res.status(400).json({ error: validationErr.message });
      }

      const validImg = await validateImageMagicBytes(thumbFile.path);
      if (!validImg) {
        await unlinkUploadedCatalogFiles(req.files);
        return res.status(400).json({ error: 'Imaginea thumbnail nu este un fișier PNG/JPEG/WebP valid.' });
      }

      const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
      const slug = typeof req.body?.slug === 'string' ? req.body.slug.trim().toLowerCase() : '';
      const description = typeof req.body?.description === 'string' ? req.body.description.trim() : '';
      const category = typeof req.body?.category === 'string' ? req.body.category.trim() : '';
      const basePrice = Number.parseFloat(req.body?.basePrice);
      const estimatedWeightG = Number.parseFloat(req.body?.estimatedWeightG ?? '0');
      const estimatedTimeSec = Number.parseInt(req.body?.estimatedTimeSec ?? '0', 10);
      const popularityScore = Number.parseInt(req.body?.popularityScore ?? '0', 10);
      const isFeatured = parseBoolField(req.body?.isFeatured) ?? false;
      const isActive = parseBoolField(req.body?.isActive) ?? true;

      let dimensionsMm = { x: 0, y: 0, z: 0 };
      if (req.body?.dimensionsMm !== undefined && req.body.dimensionsMm !== '') {
        dimensionsMm = parseDimensionsMm(req.body.dimensionsMm);
        if (!dimensionsMm) {
          await unlinkUploadedCatalogFiles(req.files);
          return res.status(400).json({
            error: 'dimensionsMm trebuie să fie un obiect cu valori numerice finite non-negative { x, y, z }.',
          });
        }
      }

      if (!title || !slug || !description || !category) {
        await unlinkUploadedCatalogFiles(req.files);
        return res.status(400).json({
          error: 'Câmpurile title, slug, description și category sunt obligatorii.',
        });
      }
      if (!Number.isFinite(basePrice) || basePrice <= 0) {
        await unlinkUploadedCatalogFiles(req.files);
        return res.status(400).json({ error: 'basePrice trebuie să fie un număr pozitiv.' });
      }

      const created = await prisma.catalogModel.create({
        data: {
          title,
          slug,
          description,
          category,
          stlFilePath: `/data/catalog/${modelFile.filename}`,
          fileFormat,
          thumbnailUrl: `/data/catalog/thumbnails/${thumbFile.filename}`,
          basePrice: basePrice.toFixed(2),
          estimatedWeightG: Number.isFinite(estimatedWeightG) ? estimatedWeightG : 0,
          estimatedTimeSec: Number.isFinite(estimatedTimeSec) ? estimatedTimeSec : 0,
          dimensionsMm,
          popularityScore: Number.isFinite(popularityScore) ? popularityScore : 0,
          isFeatured,
          isActive,
        },
      });

      return res.status(201).json(formatCatalogModel(created));
    } catch (error) {
      await unlinkUploadedCatalogFiles(req.files);
      if (error.code === 'P2002') {
        return res.status(409).json({ error: 'Există deja un produs cu acest slug.' });
      }
      console.error('[POST /api/admin/catalog] Error:', error);
      return res.status(500).json({ error: 'Nu s-a putut crea produsul de catalog.' });
    }
  }
);

router.patch('/catalog/:id', maybeCatalogMultipart, async (req, res) => {
  const modelFile = req.files?.model?.[0];
  const thumbFile = req.files?.thumbnail?.[0];

  try {
    const existing = await prisma.catalogModel.findUnique({ where: { id: req.params.id } });
    if (!existing) {
      await unlinkUploadedCatalogFiles(req.files);
      return res.status(404).json({ error: 'Produsul nu a fost găsit.' });
    }

    const data = {};
    if (req.body?.title !== undefined) {
      const val = typeof req.body.title === 'string' ? req.body.title.trim() : '';
      if (!val) {
        await unlinkUploadedCatalogFiles(req.files);
        return res.status(400).json({ error: 'Câmpul title nu poate fi gol.' });
      }
      data.title = val;
    }
    if (req.body?.slug !== undefined) {
      const val = typeof req.body.slug === 'string' ? req.body.slug.trim().toLowerCase() : '';
      if (!val) {
        await unlinkUploadedCatalogFiles(req.files);
        return res.status(400).json({ error: 'Câmpul slug nu poate fi gol.' });
      }
      data.slug = val;
    }
    if (req.body?.description !== undefined) {
      const val = typeof req.body.description === 'string' ? req.body.description.trim() : '';
      if (!val) {
        await unlinkUploadedCatalogFiles(req.files);
        return res.status(400).json({ error: 'Câmpul description nu poate fi gol.' });
      }
      data.description = val;
    }
    if (req.body?.category !== undefined) {
      const val = typeof req.body.category === 'string' ? req.body.category.trim() : '';
      if (!val) {
        await unlinkUploadedCatalogFiles(req.files);
        return res.status(400).json({ error: 'Câmpul category nu poate fi gol.' });
      }
      data.category = val;
    }

    if (req.body?.basePrice !== undefined) {
      const bp = Number.parseFloat(req.body.basePrice);
      if (!Number.isFinite(bp) || bp <= 0) {
        await unlinkUploadedCatalogFiles(req.files);
        return res.status(400).json({ error: 'basePrice trebuie să fie un număr pozitiv.' });
      }
      data.basePrice = bp.toFixed(2);
    }

    if (req.body?.estimatedWeightG !== undefined) {
      const w = Number.parseFloat(req.body.estimatedWeightG);
      if (Number.isFinite(w) && w >= 0) data.estimatedWeightG = w;
    }

    if (req.body?.estimatedTimeSec !== undefined) {
      const t = Number.parseInt(req.body.estimatedTimeSec, 10);
      if (Number.isFinite(t) && t >= 0) data.estimatedTimeSec = t;
    }

    if (req.body?.popularityScore !== undefined) {
      const p = Number.parseInt(req.body.popularityScore, 10);
      if (Number.isFinite(p)) data.popularityScore = p;
    }

    if (req.body?.dimensionsMm !== undefined) {
      const parsedDimensions = parseDimensionsMm(req.body.dimensionsMm);
      if (!parsedDimensions) {
        await unlinkUploadedCatalogFiles(req.files);
        return res.status(400).json({
          error: 'dimensionsMm trebuie să fie un obiect cu valori numerice finite non-negative { x, y, z }.',
        });
      }
      data.dimensionsMm = parsedDimensions;
    }

    const isFeatured = parseBoolField(req.body?.isFeatured);
    if (isFeatured === null) {
      await unlinkUploadedCatalogFiles(req.files);
      return res.status(400).json({ error: 'isFeatured trebuie să fie boolean.' });
    }
    if (isFeatured !== undefined) data.isFeatured = isFeatured;

    const isActive = parseBoolField(req.body?.isActive);
    if (isActive === null) {
      await unlinkUploadedCatalogFiles(req.files);
      return res.status(400).json({ error: 'isActive trebuie să fie boolean.' });
    }
    if (isActive !== undefined) data.isActive = isActive;

    if (modelFile) {
      const modelExt = path.extname(modelFile.originalname).toLowerCase();
      try {
        const fileFormat = await validateAndPrepareMeshFile(modelFile.path, modelExt);
        data.stlFilePath = `/data/catalog/${modelFile.filename}`;
        data.fileFormat = fileFormat;
      } catch (validationErr) {
        await unlinkUploadedCatalogFiles(req.files);
        return res.status(400).json({ error: validationErr.message });
      }
    }

    if (thumbFile) {
      if (!validateThumbnailSize(thumbFile)) {
        await unlinkUploadedCatalogFiles(req.files);
        return res.status(400).json({ error: 'Imaginea thumbnail depășește limita de 10 MB.' });
      }
      const validImg = await validateImageMagicBytes(thumbFile.path);
      if (!validImg) {
        await unlinkUploadedCatalogFiles(req.files);
        return res.status(400).json({ error: 'Imaginea thumbnail nu este un fișier PNG/JPEG/WebP valid.' });
      }
      data.thumbnailUrl = `/data/catalog/thumbnails/${thumbFile.filename}`;
    }

    const updated = await prisma.catalogModel.update({
      where: { id: req.params.id },
      data,
    });

    return res.json(formatCatalogModel(updated));
  } catch (error) {
    await unlinkUploadedCatalogFiles(req.files);
    if (error.code === 'P2002') {
      return res.status(409).json({ error: 'Există deja un produs cu acest slug.' });
    }
    console.error('[PATCH /api/admin/catalog/:id] Error:', error);
    return res.status(500).json({ error: 'Nu s-a putut actualiza produsul.' });
  }
});

router.delete('/catalog/:id', async (req, res) => {
  try {
    const existing = await prisma.catalogModel.findUnique({ where: { id: req.params.id } });
    if (!existing) {
      return res.status(404).json({ error: 'Produsul nu a fost găsit.' });
    }

    const archived = await prisma.catalogModel.update({
      where: { id: req.params.id },
      data: { isActive: false },
    });

    return res.json(formatCatalogModel(archived));
  } catch (error) {
    console.error('[DELETE /api/admin/catalog/:id] Error:', error);
    return res.status(500).json({ error: 'Nu s-a putut arhiva produsul.' });
  }
});

// ============================================================================
// Filaments CRUD
// ============================================================================

router.get('/filaments', async (_req, res) => {
  try {
    const filaments = await prisma.filament.findMany({
      orderBy: [{ materialType: 'asc' }, { name: 'asc' }],
    });

    return res.json({
      count: filaments.length,
      items: filaments.map(formatFilament),
    });
  } catch (error) {
    console.error('[GET /api/admin/filaments] Error:', error);
    return res.status(500).json({ error: 'Nu s-au putut încărca filamentele.' });
  }
});

router.post('/filaments', async (req, res) => {
  try {
    const body = req.body || {};
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const brand = typeof body.brand === 'string' ? body.brand.trim() : '';
    const materialType =
      typeof body.materialType === 'string' ? body.materialType.trim().toUpperCase() : '';
    const colorHex = typeof body.colorHex === 'string' ? body.colorHex.trim() : '';
    const pricePerGram = Number.parseFloat(body.pricePerGram);
    const densityGPerCm3 = Number.parseFloat(body.densityGPerCm3 ?? '1.24');
    const nozzleTempC = Number.parseInt(body.nozzleTempC ?? '210', 10);
    const bedTempC = Number.parseInt(body.bedTempC ?? '60', 10);
    const spoolWeightG = Number.parseInt(body.spoolWeightG ?? '1000', 10);
    const inStock = body.inStock === undefined ? true : Boolean(body.inStock);

    if (!name || !brand || !colorHex) {
      return res.status(400).json({ error: 'name, brand și colorHex sunt obligatorii.' });
    }
    if (!SUPPORTED_MATERIALS.includes(materialType)) {
      return res.status(400).json({
        error: `materialType invalid. Valori permise: ${SUPPORTED_MATERIALS.join(', ')}.`,
      });
    }
    if (!/^#[0-9a-fA-F]{6}$/.test(colorHex)) {
      return res.status(400).json({ error: 'colorHex trebuie să fie în format #RRGGBB.' });
    }
    if (!Number.isFinite(pricePerGram) || pricePerGram <= 0) {
      return res.status(400).json({ error: 'pricePerGram trebuie să fie un număr pozitiv.' });
    }

    const created = await prisma.filament.create({
      data: {
        name,
        brand,
        materialType,
        colorHex,
        pricePerGram: pricePerGram.toFixed(4),
        densityGPerCm3: Number.isFinite(densityGPerCm3) && densityGPerCm3 > 0 ? densityGPerCm3 : 1.24,
        nozzleTempC: Number.isFinite(nozzleTempC) ? nozzleTempC : 210,
        bedTempC: Number.isFinite(bedTempC) ? bedTempC : 60,
        spoolWeightG: Number.isFinite(spoolWeightG) && spoolWeightG > 0 ? spoolWeightG : 1000,
        inStock,
      },
    });

    return res.status(201).json(formatFilament(created));
  } catch (error) {
    console.error('[POST /api/admin/filaments] Error:', error);
    return res.status(500).json({ error: 'Nu s-a putut crea filamentul.' });
  }
});

router.patch('/filaments/:id', async (req, res) => {
  try {
    const existing = await prisma.filament.findUnique({ where: { id: req.params.id } });
    if (!existing) {
      return res.status(404).json({ error: 'Filamentul nu a fost găsit.' });
    }

    const body = req.body || {};
    const data = {};

    if (body.name !== undefined) data.name = String(body.name).trim();
    if (body.brand !== undefined) data.brand = String(body.brand).trim();
    if (body.materialType !== undefined) {
      const mt = String(body.materialType).trim().toUpperCase();
      if (!SUPPORTED_MATERIALS.includes(mt)) {
        return res.status(400).json({
          error: `materialType invalid. Valori permise: ${SUPPORTED_MATERIALS.join(', ')}.`,
        });
      }
      data.materialType = mt;
    }
    if (body.colorHex !== undefined) {
      const hex = String(body.colorHex).trim();
      if (!/^#[0-9a-fA-F]{6}$/.test(hex)) {
        return res.status(400).json({ error: 'colorHex trebuie să fie în format #RRGGBB.' });
      }
      data.colorHex = hex;
    }
    if (body.pricePerGram !== undefined) {
      const ppg = Number.parseFloat(body.pricePerGram);
      if (!Number.isFinite(ppg) || ppg <= 0) {
        return res.status(400).json({ error: 'pricePerGram trebuie să fie un număr pozitiv.' });
      }
      data.pricePerGram = ppg.toFixed(4);
    }
    if (body.densityGPerCm3 !== undefined) {
      const d = Number.parseFloat(body.densityGPerCm3);
      if (Number.isFinite(d) && d > 0) data.densityGPerCm3 = d;
    }
    if (body.nozzleTempC !== undefined) {
      const t = Number.parseInt(body.nozzleTempC, 10);
      if (Number.isFinite(t)) data.nozzleTempC = t;
    }
    if (body.bedTempC !== undefined) {
      const t = Number.parseInt(body.bedTempC, 10);
      if (Number.isFinite(t)) data.bedTempC = t;
    }
    if (body.spoolWeightG !== undefined) {
      const w = Number.parseInt(body.spoolWeightG, 10);
      if (Number.isFinite(w) && w > 0) data.spoolWeightG = w;
    }
    if (body.inStock !== undefined) {
      data.inStock = Boolean(body.inStock);
    }

    const updated = await prisma.filament.update({
      where: { id: req.params.id },
      data,
    });

    return res.json(formatFilament(updated));
  } catch (error) {
    console.error('[PATCH /api/admin/filaments/:id] Error:', error);
    return res.status(500).json({ error: 'Nu s-a putut actualiza filamentul.' });
  }
});

export default router;
