# Phase 5 — Admin Dashboard (`/admin`) & End-to-End Verification

## Goal
Deliver the lightweight password-protected `/admin` console for managing incoming phone-confirmation orders, downloads, catalog products, and filament stock, then verify the entire stack live on `http://printshop.home`.

## Tasks
1. **Admin Auth Gate & Shell (`apps/client/src/pages/AdminPage.jsx`):**
   - On mount, checks `GET /api/admin/me`.
   - If `401`, renders clean password login form calling `POST /api/admin/login`.
   - Once authenticated, shows header with logout button and 3 tabs: **Comenzi**, **Catalog**, **Filamente**.
2. **Orders Tab (`apps/client/src/components/admin/AdminOrdersTab.jsx`):**
   - Status filter pills (*Toate*, *Cerere nouă*, *Confirmată*, *În printare*, *Finisare*, *Gata / Expediată*, *Anulată*) and search input (`orderCode`, name, phone).
   - Orders table showing `orderCode`, customer name, clickable `tel:` phone link, delivery method, item count, `RON` total, status badge, and timestamp.
   - Expandable order detail panel/drawer:
     - Status dropdown updating immediately via `PATCH /api/admin/orders/:id/status`.
     - Full address/notes/contact info.
     - Per-item details (catalog title or custom print settings: quote status badge `ESTIMATED`/`QUEUED`/`SLICING`/`COMPLETED`/`FAILED`, layer height, infill, supports, scale, dimensions, weight, time).
     - Direct download links for custom `.stl`/`.3mf` (`GET /api/admin/quotes/:id/file`) and `.gcode` (`GET /api/admin/quotes/:id/gcode`), plus a **"Feliază / Refeliază (PrusaSlicer)"** button calling `POST /api/admin/quotes/:id/slice` for deferred or failed quotes.
     - Optional *"Previzualizare 3D"* toggle using `ModelViewer3D`.
3. **Catalog Tab (`apps/client/src/components/admin/AdminCatalogTab.jsx`):**
   - Table listing all `CatalogModel` rows (including archived ones) with thumbnail, title, category, `RON` price, featured toggle, active status.
   - Add/Edit form (`multipart/form-data`) allowing upload of `.stl`/`.3mf` mesh + thumbnail image, editing title, slug, description, category, `basePrice`, estimated weight/time, dimensions (`x/y/z`), `isFeatured`, and `isActive`.
   - Archive button (`DELETE /api/admin/catalog/:id`).
4. **Filaments Tab (`apps/client/src/components/admin/AdminFilamentsTab.jsx`):**
   - Table/cards showing color swatch, name, brand, material type, `pricePerGram` (`RON/g`), density, nozzle/bed temps, spool weight, and quick `În stoc` toggle (`PATCH /api/admin/filaments/:id`).
   - Add/Edit filament modal or inline form (`POST /api/admin/filaments`, `PATCH /api/admin/filaments/:id`).
5. **Final Polish & End-to-End Verification:**
   - Run `docker compose config --quiet` and rebuild affected services cleanly (`docker compose up -d --build`).
   - Check `docker compose ps` and `docker compose logs --tail=50` for clean startup and zero uncaught errors.
   - Verify full customer + admin journey live on `http://printshop.home`:
     1. Landing page graphic buttons navigate to `/print-custom`, `/catalog`, `/comanda`.
     2. Custom `.stl` & `.3mf` upload -> live 3D preview -> slice -> add to cart.
     3. Catalog browse -> product detail -> switch filament color in 3D -> add to cart.
     4. Checkout with phone number -> receive `ORD-XXXXXX` (and webhook alert if `ORDER_WEBHOOK_URL` is configured).
     5. `/admin` login -> view order -> click `tel:` / download `.stl`/`.3mf`/`.gcode` -> update status to `CONFIRMED` -> verify `/comanda` reflects updated status + 3D preview.
     6. Admin adds/toggles filament stock and confirms `/print-custom` & `/catalog/:slug` reflect the change immediately.
   - Update `docs/plan/README.md` with final Phase 5 status.
