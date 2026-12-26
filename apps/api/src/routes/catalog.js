// apps/api/src/routes/catalog.js
import { Router } from 'express';
import prisma from '../lib/prisma.js';

const router = Router();

const SORT_MAP = {
  popular: [{ popularityScore: 'desc' }, { createdAt: 'desc' }],
  price_asc: [{ basePrice: 'asc' }, { createdAt: 'desc' }],
  price_desc: [{ basePrice: 'desc' }, { createdAt: 'desc' }],
  newest: [{ createdAt: 'desc' }],
};

/**
 * GET /api/catalog
 * Query params:
 *   - category (optional): e.g., /api/catalog?category=Desk%20Toys
 *   - search (optional): case-insensitive match on title or description
 *   - sort (optional): popular | price_asc | price_desc | newest
 *   - featured (optional): e.g., /api/catalog?featured=true
 *   - limit (optional): number of items to return (default 20, max 50)
 */
router.get('/', async (req, res) => {
  try {
    const { category, search, sort = 'popular', featured, limit = 20 } = req.query;

    const whereClause = {
      isActive: true,
    };

    if (category) {
      whereClause.category = String(category);
    }

    if (featured === 'true') {
      whereClause.isFeatured = true;
    }

    const searchQuery = typeof search === 'string' ? search.trim() : '';
    if (searchQuery) {
      whereClause.OR = [
        { title: { contains: searchQuery, mode: 'insensitive' } },
        { description: { contains: searchQuery, mode: 'insensitive' } },
      ];
    }

    const orderBy = SORT_MAP[String(sort)] || SORT_MAP.popular;
    const take = Math.min(Math.max(Number.parseInt(String(limit), 10) || 20, 1), 50);

    const models = await prisma.catalogModel.findMany({
      where: whereClause,
      orderBy,
      take,
    });

    const formattedModels = models.map((model) => ({
      ...model,
      basePrice: Number(model.basePrice),
    }));

    res.json({
      count: formattedModels.length,
      items: formattedModels,
    });
  } catch (error) {
    console.error('[GET /api/catalog] Database error:', error);
    res.status(500).json({ error: 'Nu s-a putut încărca catalogul de produse.' });
  }
});

/**
 * GET /api/catalog/:slug
 * Fetches a single active catalog model by its unique slug for the 3D product page.
 */
router.get('/:slug', async (req, res) => {
  try {
    const { slug } = req.params;

    const model = await prisma.catalogModel.findUnique({
      where: { slug },
    });

    if (!model || !model.isActive) {
      return res.status(404).json({ error: 'Produsul nu a fost găsit.' });
    }

    res.json({
      ...model,
      basePrice: Number(model.basePrice),
    });
  } catch (error) {
    console.error(`[GET /api/catalog/${req.params.slug}] Database error:`, error);
    res.status(500).json({ error: 'Nu s-au putut încărca detaliile produsului.' });
  }
});

export default router;
