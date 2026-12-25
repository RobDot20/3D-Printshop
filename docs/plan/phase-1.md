# Phase 1 — Backend Foundation (`.3mf` Slicing, Orders & Admin APIs)

## Goal
Extend the existing Express API and PrusaSlicer worker so all v1 backend workflows (`.3mf` geometry-only slicing, supports/scale/dimensions, guest checkout & lookup, admin auth/CRUD, rate limits, webhook alerts, and 7-day cleanup) work end-to-end before frontend UI work begins.

## Tasks
1. **Shared Constants (`packages/shared/src/index.js`):**
   - Export `PRINTER_BED_MM` (`{ x: 220, y: 220, z: 250 }`), `ALLOWED_LAYER_HEIGHTS`, `INFILL_PRESETS` (`[15, 25, 50, 100]`), `ALLOWED_FILE_EXTENSIONS` (`['.stl', '.3mf']`), `ORDER_STATUSES`, and `DELIVERY_METHODS`.
2. **Prisma Schema & Migration (`apps/api/prisma/schema.prisma`):**
   - Apply all changes listed in [data-model.md](data-model.md) (`OrderStatus`, `DeliveryMethod`, `CatalogModel.fileFormat`/`isActive`, `CustomQuote.fileFormat`, guest `Order` fields & nullable `userId`).
   - Run `prisma migrate dev` (or create migration + deploy) and regenerate Prisma client for both `api` and `slicer-worker`.
   - Ensure `apps/api/prisma/seed.js` is idempotent (replace `create` on filaments with `findFirst`/`upsert`).
3. **Dependencies (`apps/api/package.json`):**
   - Add `fflate` (ZIP inspection & `.3mf` config stripping), `express-rate-limit`, and `cookie-parser` (or parse cookies via helper + Node `node:crypto` HMAC).
   - Document required optional/new env vars in `.env.example` (do **not** read or print `.env`): `ADMIN_PASSWORD`, `ADMIN_SESSION_SECRET`, `ORDER_WEBHOOK_URL`.
4. **Upload Validation & `.3mf` Sanitization (`apps/api/src/middleware/uploadModel.js`):**
   - Extend Multer upload (replace/wrap `uploadStl.js`) to accept `.stl` and `.3mf` up to 50 MB.
   - Keep binary/ASCII STL validation.
   - Add `validateAndSanitize3mf(filePath)`: check `PK\x03\x04` magic bytes, inspect entries with `fflate`, reject path traversal / > 200 entries / > 150 MB uncompressed, require `3D/*.model`, strip `Metadata/*.config` and repack geometry-only `.3mf`.
5. **Quote Route & Slicer Worker (`apps/api/src/routes/quotes.js`, `apps/slicer-worker/src/worker.js`):**
   - Accept `supportsEnabled` (`true`/`false`) and `scalePercentage` (`25..500`), set `expiresAt = now + 7 days`, pass `fileFormat`, `supportsEnabled`, and `scalePercentage` in BullMQ job data.
   - Add `GET /api/quotes/:id/model` with path containment check.
   - Update `worker.js`: handle `.stl` and `.3mf` output path naming (`path.basename` / replace `\.(stl|3mf)$/i`), check scaled dimensions via `prusa-slicer --info` against `220×220×250 mm` (fail cleanly with Romanian error if oversized), persist `dimensionsMm`, pass `--scale` and conditional `--support-material`.
6. **Catalog & Filaments Public Filters (`apps/api/src/routes/catalog.js`):**
   - Support `search` (case-insensitive `title`/`description`), `sort` (`popular|price_asc|price_desc|newest`), and filter `isActive: true`.
7. **Guest Orders & Lookup (`apps/api/src/routes/orders.js`, `apps/api/src/lib/orderCode.js`, `apps/api/src/lib/webhook.js`):**
   - Implement `POST /api/orders`, `POST /api/orders/lookup`, and `GET /api/orders/:orderCode/items/:itemId/model?contact=...`.
   - Clear `expiresAt` on ordered quotes inside a Prisma transaction.
   - Fire optional `ORDER_WEBHOOK_URL` notification asynchronously (Discord or Telegram).
8. **Admin Auth & Routes (`apps/api/src/middleware/adminAuth.js`, `apps/api/src/routes/admin.js`):**
   - Implement all `/api/admin/*` endpoints from [api.md](api.md) (login/logout/me, orders queue + status update, `.stl`/`.3mf`/`.gcode` downloads, catalog CRUD with mesh + thumbnail upload, filament CRUD).
9. **Rate Limits, Cleanup Job & Wiring (`apps/api/src/index.js`, `apps/api/src/lib/cleanup.js`):**
   - Mount `/api/orders`, `/api/admin`, rate limiters, and start periodic 6-hour cleanup of expired un-ordered quotes.

## Verification Checklist
- `docker compose config --quiet` passes.
- `docker compose up -d --build api slicer-worker` succeeds; `docker compose ps` shows all 5 containers up.
- `.stl` and `.3mf` (including one containing a fake `Metadata/*.config`) upload via `POST /api/quotes` -> slice to `COMPLETED` with `dimensionsMm` and `calculatedPrice`.
- Scaled oversized model (> `220×220×250 mm`) fails cleanly with a Romanian bed-size error message.
- `POST /api/orders` returns `ORD-XXXXXX`, clears quote `expiresAt`, and `POST /api/orders/lookup` rejects wrong phone/email and succeeds with matching contact.
- `/api/admin/*` returns `401` when unauthenticated; login cookie allows listing orders, updating status, downloading `.gcode`, and toggling filament stock.
- Update `docs/plan/README.md` to mark Phase 1 complete.
