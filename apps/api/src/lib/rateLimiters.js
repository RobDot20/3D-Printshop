import { rateLimit } from 'express-rate-limit';

const WINDOW_MS = 15 * 60 * 1000; // 15 minutes

export const quoteUploadLimiter = rateLimit({
  windowMs: WINDOW_MS,
  limit: 15,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: {
    error: 'Prea multe cereri de calcul preț. Te rugăm să încerci din nou peste câteva minute.',
  },
});

export const ordersLimiter = rateLimit({
  windowMs: WINDOW_MS,
  limit: 20,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: {
    error: 'Prea multe cereri pentru comenzi. Te rugăm să încerci din nou peste câteva minute.',
  },
});

export const adminLoginLimiter = rateLimit({
  windowMs: WINDOW_MS,
  limit: 5,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: {
    error: 'Prea multe încercări de autentificare. Te rugăm să aștepți 15 minute.',
  },
});
