import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import multer from 'multer';
import catalogRouter from './routes/catalog.js';
import filamentsRouter from './routes/filaments.js';
import quotesRouter from './routes/quotes.js';
import ordersRouter from './routes/orders.js';
import adminRouter from './routes/admin.js';
import { startQuoteCleanupScheduler } from './lib/cleanup.js';

const app = express();
const PORT = process.env.PORT || 4000;

// Trust first proxy (printshop-web Nginx) so rate limiting uses the real client IP
app.set('trust proxy', 1);

app.use(cors());
app.use(cookieParser());
app.use(express.json());

// Serve static catalog 3D models & thumbnails
app.use('/data/catalog', express.static(process.env.CATALOG_DIR || '/data/catalog'));

// Health Check
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', service: 'printshop-api', timestamp: new Date().toISOString() });
});

// API Routes
app.use('/api/catalog', catalogRouter);
app.use('/api/filaments', filamentsRouter);
app.use('/api/quotes', quotesRouter);
app.use('/api/orders', ordersRouter);
app.use('/api/admin', adminRouter);

// Multer & Upload Error Handler
app.use((err, _req, res, next) => {
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({ error: 'Fișierul depășește dimensiunea maximă admisă de 50 MB.' });
    }
    return res.status(400).json({ error: `Eroare la încărcare: ${err.message}` });
  }
  if (err) {
    const status = err.status || err.statusCode || 400;
    return res.status(status).json({ error: err.message });
  }
  next();
});

app.listen(PORT, () => {
  console.log(`printshop-api listening on http://localhost:${PORT}`);
  startQuoteCleanupScheduler();
});
