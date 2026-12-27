import { Router } from 'express';
import fs from 'node:fs/promises';
import { DELIVERY_METHODS } from '@printshop/shared';
import prisma from '../lib/prisma.js';
import { enqueueQuoteSlicing } from '../lib/enqueueSlice.js';
import { ordersLimiter } from '../lib/rateLimiters.js';
import { generateOrderCode, normalizePhoneDigits, matchesOrderContact } from '../lib/orderCode.js';
import { sendOrderWebhook } from '../lib/webhook.js';
import { UPLOAD_DIR, CATALOG_DIR, resolveContainedPath } from '../middleware/uploadModel.js';

const router = Router();

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function formatOrderItem(item, { orderCode, contact } = {}) {
  const isCustom = Boolean(item.customQuote);
  const fileFormat = isCustom
    ? item.customQuote.fileFormat || 'stl'
    : item.catalogModel?.fileFormat || 'stl';

  return {
    id: item.id,
    quantity: item.quantity,
    unitPrice: Number(item.unitPrice),
    lineTotal: Number((Math.round(Number(item.unitPrice) * 100) * item.quantity) / 100),
    type: isCustom ? 'custom' : 'catalog',
    fileFormat,
    filament: item.filament
      ? {
          id: item.filament.id,
          name: item.filament.name,
          brand: item.filament.brand,
          materialType: item.filament.materialType,
          colorHex: item.filament.colorHex,
        }
      : null,
    catalogModel: item.catalogModel
      ? {
          id: item.catalogModel.id,
          title: item.catalogModel.title,
          slug: item.catalogModel.slug,
          thumbnailUrl: item.catalogModel.thumbnailUrl,
          fileFormat: item.catalogModel.fileFormat || 'stl',
          dimensionsMm: item.catalogModel.dimensionsMm,
        }
      : null,
    customQuote: item.customQuote
      ? {
          id: item.customQuote.id,
          status: item.customQuote.status,
          hasGcode: Boolean(item.customQuote.gcodeFilePath),
          originalFileName: item.customQuote.originalFileName,
          fileFormat: item.customQuote.fileFormat || 'stl',
          layerHeightMm: item.customQuote.layerHeightMm,
          infillPercentage: item.customQuote.infillPercentage,
          supportsEnabled: item.customQuote.supportsEnabled,
          scalePercentage: item.customQuote.scalePercentage,
          dimensionsMm: item.customQuote.dimensionsMm,
          estimatedWeightG: item.customQuote.estimatedWeightG,
          estimatedTimeSec: item.customQuote.estimatedTimeSec,
        }
      : null,
    ...(orderCode && contact
      ? {
          modelPreviewUrl: `/api/orders/${encodeURIComponent(orderCode)}/items/${encodeURIComponent(
            item.id
          )}/model?contact=${encodeURIComponent(contact)}`,
        }
      : {}),
  };
}

/**
 * POST /api/orders
 * Creates a phone-confirmed guest order (status: NEW_REQUEST).
 */
router.post('/', ordersLimiter, async (req, res) => {
  try {
    const body = req.body || {};
    const customerName = typeof body.customerName === 'string' ? body.customerName.trim() : '';
    const customerPhone = typeof body.customerPhone === 'string' ? body.customerPhone.trim() : '';
    const customerEmailRaw = typeof body.customerEmail === 'string' ? body.customerEmail.trim() : '';
    const customerEmail = customerEmailRaw ? customerEmailRaw.toLowerCase() : null;
    const deliveryMethod = body.deliveryMethod
      ? String(body.deliveryMethod).trim().toUpperCase()
      : 'COURIER';
    const shippingAddress =
      typeof body.shippingAddress === 'string' ? body.shippingAddress.trim() : null;
    const city = typeof body.city === 'string' ? body.city.trim() : null;
    const county = typeof body.county === 'string' ? body.county.trim() : null;
    const postalCode = typeof body.postalCode === 'string' ? body.postalCode.trim() : null;
    const notes = typeof body.notes === 'string' ? body.notes.trim() : null;
    const rawItems = Array.isArray(body.items) ? body.items : [];

    if (customerName.length < 2 || customerName.length > 120) {
      return res.status(400).json({ error: 'Numele complet este obligatoriu (2–120 caractere).' });
    }

    const phoneDigits = normalizePhoneDigits(customerPhone);
    if (phoneDigits.length < 9 || phoneDigits.length > 15) {
      return res.status(400).json({ error: 'Numărul de telefon este invalid (9–15 cifre).' });
    }

    if (customerEmail && !EMAIL_REGEX.test(customerEmail)) {
      return res.status(400).json({ error: 'Adresa de email introdusă nu este validă.' });
    }

    if (!DELIVERY_METHODS.includes(deliveryMethod)) {
      return res.status(400).json({
        error: `Metodă de livrare invalidă. Valori permise: ${DELIVERY_METHODS.join(', ')}.`,
      });
    }

    if (deliveryMethod === 'COURIER' && (!shippingAddress || !city || !county)) {
      return res.status(400).json({
        error: 'Pentru livrare prin curier sunt obligatorii adresa, orașul și județul.',
      });
    }

    if (rawItems.length === 0 || rawItems.length > 50) {
      return res.status(400).json({ error: 'Comanda trebuie să conțină între 1 și 50 de produse.' });
    }

    for (let i = 0; i < rawItems.length; i += 1) {
      const item = rawItems[i];
      const qty = item?.quantity;
      if (!Number.isInteger(qty) || qty < 1 || qty > 50) {
        return res.status(400).json({
          error: `Produsul #${i + 1} are o cantitate invalidă (întreg între 1 și 50).`,
        });
      }
      if (!item?.filamentId || typeof item.filamentId !== 'string') {
        return res.status(400).json({ error: `Produsul #${i + 1} nu are filamentId valid.` });
      }
      const hasCatalog = Boolean(item.catalogModelId);
      const hasQuote = Boolean(item.customQuoteId);
      if (hasCatalog === hasQuote) {
        return res.status(400).json({
          error: `Produsul #${i + 1} trebuie să specifice exact unul dintre catalogModelId sau customQuoteId.`,
        });
      }
    }

    const createdOrder = await prisma.$transaction(async (tx) => {
      const filamentIds = [...new Set(rawItems.map((i) => i.filamentId))];
      const catalogIds = [...new Set(rawItems.map((i) => i.catalogModelId).filter(Boolean))];
      const quoteIds = [...new Set(rawItems.map((i) => i.customQuoteId).filter(Boolean))];

      const filaments = await tx.filament.findMany({
        where: { id: { in: filamentIds }, inStock: true },
      });
      const filamentMap = new Map(filaments.map((f) => [f.id, f]));

      const catalogModels = catalogIds.length
        ? await tx.catalogModel.findMany({
            where: { id: { in: catalogIds }, isActive: true },
          })
        : [];
      const catalogMap = new Map(catalogModels.map((c) => [c.id, c]));

      const customQuotes = quoteIds.length
        ? await tx.customQuote.findMany({
            where: { id: { in: quoteIds }, status: { in: ['ESTIMATED', 'QUEUED', 'SLICING', 'COMPLETED'] } },
          })
        : [];
      const quoteMap = new Map(customQuotes.map((q) => [q.id, q]));

      let totalBani = 0;
      const orderItemsData = [];
      const now = new Date();

      for (let i = 0; i < rawItems.length; i += 1) {
        const item = rawItems[i];
        const filament = filamentMap.get(item.filamentId);
        if (!filament) {
          const err = new Error(`Filamentul pentru produsul #${i + 1} nu există sau nu este în stoc.`);
          err.status = 400;
          throw err;
        }

        let unitPriceNum;
        if (item.catalogModelId) {
          const catalogModel = catalogMap.get(item.catalogModelId);
          if (!catalogModel) {
            const err = new Error(`Produsul de catalog #${i + 1} nu există sau nu mai este activ.`);
            err.status = 400;
            throw err;
          }
          unitPriceNum = Number(catalogModel.basePrice);
        } else {
          const customQuote = quoteMap.get(item.customQuoteId);
          if (!customQuote || customQuote.calculatedPrice === null) {
            const err = new Error(
              `Oferta personalizată #${i + 1} nu există sau nu a fost finalizată.`
            );
            err.status = 400;
            throw err;
          }
          if (customQuote.expiresAt && customQuote.expiresAt < now) {
            const err = new Error(
              `Oferta personalizată #${i + 1} a expirat. Te rugăm să refaci calculul prețului.`
            );
            err.status = 400;
            throw err;
          }
          if (item.filamentId !== customQuote.filamentId) {
            const err = new Error(
              `Filamentul selectat pentru produsul #${i + 1} nu corespunde cu cel din oferta personalizată.`
            );
            err.status = 400;
            throw err;
          }
          unitPriceNum = Number(customQuote.calculatedPrice);
        }

        const unitBani = Math.round(unitPriceNum * 100);
        totalBani += unitBani * item.quantity;

        orderItemsData.push({
          catalogModelId: item.catalogModelId || null,
          customQuoteId: item.customQuoteId || null,
          filamentId: filament.id,
          quantity: item.quantity,
          unitPrice: (unitBani / 100).toFixed(2),
        });
      }

      const totalPriceStr = (totalBani / 100).toFixed(2);

      // Generate unique ORD-XXXXXX with collision retry
      let order = null;
      for (let attempt = 0; attempt < 5; attempt += 1) {
        try {
          order = await tx.order.create({
            data: {
              orderCode: generateOrderCode(),
              customerName,
              customerPhone,
              customerEmail,
              deliveryMethod,
              shippingAddress: deliveryMethod === 'COURIER' ? shippingAddress : null,
              city: deliveryMethod === 'COURIER' ? city : null,
              county: deliveryMethod === 'COURIER' ? county : null,
              postalCode: deliveryMethod === 'COURIER' ? postalCode : null,
              notes: notes || null,
              status: 'NEW_REQUEST',
              totalPrice: totalPriceStr,
              items: {
                create: orderItemsData,
              },
            },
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
          break;
        } catch (err) {
          if (err.code === 'P2002' && attempt < 4) {
            continue;
          }
          throw err;
        }
      }

      if (quoteIds.length > 0) {
        await tx.customQuote.updateMany({
          where: { id: { in: quoteIds } },
          data: { expiresAt: null },
        });
      }

      return order;
    });

    // Stage 2: Enqueue deferred low-priority PrusaSlicer jobs for any ESTIMATED custom quotes
    const queuedQuoteIds = new Set();
    for (const item of createdOrder.items) {
      const q = item.customQuote;
      if (q && q.status === 'ESTIMATED' && !queuedQuoteIds.has(q.id)) {
        queuedQuoteIds.add(q.id);
        try {
          const updatedQuote = await enqueueQuoteSlicing(q, item.filament);
          q.status = updatedQuote.status;
        } catch (enqueueErr) {
          console.error(
            `[POST /api/orders] Failed to enqueue deferred slicing for quote ${q.id}:`,
            enqueueErr.message,
          );
        }
      }
    }

    // Fire-and-forget webhook alert
    sendOrderWebhook(createdOrder).catch(() => {});

    return res.status(201).json({
      orderCode: createdOrder.orderCode,
      status: createdOrder.status,
      totalPrice: Number(createdOrder.totalPrice),
      deliveryMethod: createdOrder.deliveryMethod,
      createdAt: createdOrder.createdAt,
      items: createdOrder.items.map((item) => formatOrderItem(item)),
    });
  } catch (error) {
    if (error.status) {
      return res.status(error.status).json({ error: error.message });
    }
    console.error('[POST /api/orders] Error:', error);
    return res.status(500).json({ error: 'Nu s-a putut înregistra comanda.' });
  }
});

/**
 * POST /api/orders/lookup
 * Body: { orderCode, contact }
 */
router.post('/lookup', ordersLimiter, async (req, res) => {
  try {
    const orderCode =
      typeof req.body?.orderCode === 'string' ? req.body.orderCode.trim().toUpperCase() : '';
    const contact = typeof req.body?.contact === 'string' ? req.body.contact.trim() : '';

    if (!orderCode || !contact) {
      return res.status(400).json({ error: 'Codul comenzii și datele de contact sunt obligatorii.' });
    }

    const order = await prisma.order.findUnique({
      where: { orderCode },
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

    if (!order || !matchesOrderContact(order, contact)) {
      return res.status(404).json({
        error: 'Nu am găsit nicio comandă cu acest cod și aceste date de contact.',
      });
    }

    return res.json({
      orderCode: order.orderCode,
      status: order.status,
      customerName: order.customerName,
      deliveryMethod: order.deliveryMethod,
      shippingAddress: order.shippingAddress,
      city: order.city,
      county: order.county,
      postalCode: order.postalCode,
      notes: order.notes,
      totalPrice: Number(order.totalPrice),
      createdAt: order.createdAt,
      updatedAt: order.updatedAt,
      items: order.items.map((item) =>
        formatOrderItem(item, { orderCode: order.orderCode, contact })
      ),
    });
  } catch (error) {
    console.error('[POST /api/orders/lookup] Error:', error);
    return res.status(500).json({ error: 'Nu s-a putut verifica comanda.' });
  }
});

/**
 * GET /api/orders/:orderCode/items/:itemId/model?contact=...
 * Streams the catalog or custom .stl/.3mf file after verifying orderCode + contact.
 */
router.get('/:orderCode/items/:itemId/model', ordersLimiter, async (req, res) => {
  try {
    const orderCode = String(req.params.orderCode || '').trim().toUpperCase();
    const itemId = String(req.params.itemId || '').trim();
    const contact = typeof req.query.contact === 'string' ? req.query.contact.trim() : '';

    if (!orderCode || !itemId || !contact) {
      return res.status(404).json({ error: 'Modelul solicitat nu a fost găsit.' });
    }

    const order = await prisma.order.findUnique({
      where: { orderCode },
      include: {
        items: {
          where: { id: itemId },
          include: {
            catalogModel: true,
            customQuote: true,
          },
        },
      },
    });

    if (!order || !matchesOrderContact(order, contact) || order.items.length === 0) {
      return res.status(404).json({ error: 'Modelul solicitat nu a fost găsit.' });
    }

    const item = order.items[0];
    let filePath = null;
    let fileFormat = 'stl';

    if (item.customQuote) {
      fileFormat = item.customQuote.fileFormat === '3mf' ? '3mf' : 'stl';
      filePath = resolveContainedPath(UPLOAD_DIR, item.customQuote.stlFilePath);
    } else if (item.catalogModel) {
      fileFormat = item.catalogModel.fileFormat === '3mf' ? '3mf' : 'stl';
      filePath = resolveContainedPath(CATALOG_DIR, item.catalogModel.stlFilePath);
    }

    if (!filePath) {
      return res.status(404).json({ error: 'Fișierul modelului nu este disponibil.' });
    }

    try {
      await fs.access(filePath);
    } catch {
      return res.status(404).json({ error: 'Fișierul modelului lipsește de pe disc.' });
    }

    const contentType = fileFormat === '3mf' ? 'model/3mf' : 'model/stl';
    res.setHeader('Content-Type', contentType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${order.orderCode}-${item.id}.${fileFormat}"`
    );
    return res.sendFile(filePath);
  } catch (error) {
    console.error('[GET /api/orders/:orderCode/items/:itemId/model] Error:', error);
    return res.status(500).json({ error: 'Nu s-a putut transmite fișierul 3D.' });
  }
});

export default router;
