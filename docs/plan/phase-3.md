# Phase 3 — Custom Print Uploader & Printed-to-Order Catalog

## Goal
Build the two primary customer shopping experiences: the `/print-custom` instant slicing configurator and the eMAG-style `/catalog` + `/catalog/:slug` printed-to-order storefront (pre-configured 3D models printed to order — never pre-printed shelf stock; use Romanian copy like *"Printat la comandă"*, never *"gata făcut"* or *"în stoc gata de livrare"*).

## Tasks
1. **Custom Print Uploader (`apps/client/src/pages/CustomPrintPage.jsx`):**
   - Split desktop layout (stacks cleanly on mobile):
     - **Left column:** Drag-and-drop / click file dropzone accepting `.stl` & `.3mf` (≤ 50 MB, client-side extension & size check), instant `ModelViewer3D` preview from the local `File` before uploading, file name/size badge, *"Schimbă fișierul"* action.
     - **Right column:** Print configuration form fed by `GET /api/filaments`:
       - **Material & Culoare:** material filter tabs (`PLA`, `PETG`, `ABS`, `TPU`, `ASA`) + visual color swatch cards showing filament name, brand, and color dot.
       - **Calitate (Strat):** `0.12 mm` (Fin), `0.20 mm` (Standard), `0.28 mm` (Rapid).
       - **Infill:** preset buttons (`15%`, `25%`, `50%`, `100%`).
       - **Suporturi:** toggle switch (*Nu / Da — pentru console și forme suspendate*).
       - **Scalare:** numeric input / slider (`25% – 500%`, default `100%`) updating live 3D scale and bed-fit warning immediately.
   - **Instant Hybrid Estimate & Cart Action:**
     - Computes `liveEstimate` instantaneously in the browser via `estimatePrintFromGeometry` (`@printshop/shared`) using triangle geometry metrics emitted by `ModelViewer3D` (`frameloop="demand"`). Zero server/PrusaSlicer calls while adjusting scale, filament, infill, layer height, or supports.
     - Displays rounded-up `.00`/`.50` RON estimate, estimated weight (`~g`), time (`~h min`), dimensions (`mm`), and a clear Romanian note that exact PrusaSlicer slicing runs after checkout (typically lowering the final phone-confirmed price).
     - Clicking *"Adaugă în coș"* uploads once via `POST /api/quotes` (server verifies geometry in pure JS, returns `201` `status: ESTIMATED` and caches per config fingerprint) and adds the `custom` item to `printshop_cart_v1`.
2. **Catalog Grid (`apps/client/src/pages/CatalogPage.jsx`):**
   - eMAG-style browseable layout:
     - Top bar with live search input (synced with URL `?search=`), result count, and sort dropdown (*Populare*, *Preț crescător*, *Preț descrescător*, *Cele mai noi*).
     - Category sidebar on desktop / scrollable chips on mobile (derived from fetched models).
     - Responsive product cards with **static thumbnail image** (fallback placeholder if missing), title, category tag, compact dimensions/weight line, prominent `RON` price, and *"Vezi produsul"* button. No WebGL canvas inside grid cards.
3. **Catalog Product Detail (`apps/client/src/pages/ProductDetailPage.jsx`):**
   - Fetches `GET /api/catalog/:slug` and `GET /api/filaments`.
   - Breadcrumb navigation (`Acasă / Catalog / <Categorie> / <Produs>`).
   - Interactive `ModelViewer3D` loading `model.stlFilePath` (served via `/data/catalog/...`) tinted live with the customer's chosen filament color.
   - Spec table (`Dimensiuni mm`, `Greutate estimată g`, `Timp estimat`), description, filament swatch picker, quantity selector, `RON` price, and *"Adaugă în coș"* (shows confirmation toast/link to `/cos`).

## Verification Checklist
- `npm run build --workspace=apps/client` passes; rebuild `client` container and test on `http://printshop.home`.
- `/print-custom`: uploading `.stl` and `.3mf` shows instant local 3D preview, color/scale updates work, slicing completes and displays accurate RON price/weight/time/dimensions, and invalid/oversized files display Romanian errors.
- `/catalog`: search, category filter, and sorting query `GET /api/catalog` properly; zero WebGL contexts mounted on the grid page.
- `/catalog/:slug`: renders 3D model, updates model color on filament click, and passes correct item payload to cart handler (stubbed until Phase 4 or wired directly if `CartContext` is ready).
- Update `docs/plan/README.md` to mark Phase 3 complete.
