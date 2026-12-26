# Phase 2 — Frontend Shell, Landing Page & Shared 3D Viewer

## Goal
Replace the Vite starter page in `apps/client` with a clean Romanian e-commerce shell (`3dok.ro` + `eMAG` light aesthetic), client-side routing, the presentation landing page with graphic navigation buttons, and the reusable `ModelViewer3D` component.

## Tasks
1. **Dependencies & Tailwind Setup (`apps/client/package.json`, `vite.config.js`, `src/index.css`):**
   - Install `react-router`, `tailwindcss`, `@tailwindcss/vite`, and `lucide-react` (`three`, `@react-three/fiber`, `@react-three/drei` are already installed; add `fflate` only if Vite bundling requires it for `3MFLoader`).
   - Configure clean light theme tokens in `src/index.css` (white/light-gray surfaces, crisp borders, primary brand accent + eMAG-style clear CTA buttons, Romanian-friendly sans font, `tabular-nums` for `RON` prices).
   - Add API dev proxy in `apps/client/vite.config.js` (`/api` and `/data/catalog` -> `http://127.0.0.1:4000`) for smooth local `vite dev`.
2. **API Client & Utilities (`apps/client/src/lib/`):**
   - `api.js`: thin `fetch` wrapper with JSON & multipart helpers, Romanian error extraction, credentials included for `/api/admin/*`.
   - `format.js`: `formatRon(price)`, `formatDuration(seconds)`, `formatWeight(grams)`, Romanian order status labels & badge styles, and phone normalization helper.
3. **Layout Shell & Routing (`apps/client/src/App.jsx`, `src/components/Layout.jsx`, `src/components/Navbar.jsx`, `src/components/Footer.jsx`):**
   - Configure `BrowserRouter` with routes for `/`, `/print-custom`, `/catalog`, `/catalog/:slug`, `/cos`, `/checkout`, `/comanda`, `/comanda/:orderCode`, and `/admin` (placeholder screens for Phases 3–5).
   - Sticky top navbar inspired by `eMAG` / `3dok.ro`: brand logo, compact search bar (navigates to `/catalog?search=...`), links for *Printare Custom*, *Catalog*, *Verifică Comanda*, and *Coș* icon with item count badge.
   - Footer with workshop summary, contact info placeholder, quick links, and subtle `/admin` link.
4. **Landing Page (`apps/client/src/pages/HomePage.jsx`):**
   - Clean hero presenting what the workshop offers (*"Imprimare 3D de calitate, livrare rapidă în România"*).
   - **3 prominent graphic navigation cards/buttons** linking to:
     1. **Printare 3D la Comandă** (`/print-custom`) — upload `.stl` / `.3mf` for instant price & 3D preview.
     2. **Catalog Modele 3D** (`/catalog`) — pre-configured 3D models printed to order (no file upload or slicing needed; pick filament color & inspect in 3D — never pre-printed stock).
     3. **Verifică Comanda** (`/comanda`) — track order status & inspect 3D models.
   - *"Cum funcționează"* 3-step strip (1. Încarci/Alegi → 2. Trimiți cererea → 3. Confirmăm telefonic & printăm).
   - Featured catalog preview row fetching `GET /api/catalog?featured=true&limit=4` (static thumbnails + RON price).
5. **Reusable 3D Viewer (`apps/client/src/components/ModelViewer3D.jsx`):**
   - Supports `.stl` (`STLLoader`) and `.3mf` (`3MFLoader`) from local `File`/`Blob` URL or remote API URL.
   - Renders a `220×220 mm` reference build-plate grid with subtle axes, soft studio lighting, orbit/zoom controls, and camera reset button.
   - Auto-centers geometry XY and rests bottom on `Z=0` (mapping Z-up CAD models cleanly onto Three.js Y-up space).
   - Live filament `colorHex` tinting and `scalePercentage` preview scaling.
   - Emits/displays computed `X × Y × Z mm` bounding box and renders a clear Romanian warning badge when exceeding `220×220×250 mm`.
   - Includes React ErrorBoundary + loading spinner + empty/error states and disposes GPU geometries/object URLs cleanly on unmount.

## Verification Checklist
- `npm run build --workspace=apps/client` succeeds without errors.
- `docker compose up -d --build client` serves `/` at `http://printshop.home` with working SPA fallback on direct reloads of `/print-custom`, `/catalog`, `/comanda`.
- Landing page renders cleanly on desktop and mobile widths with all 3 graphic buttons navigating properly.
- `ModelViewer3D` tested with both a `.stl` and a `.3mf` sample file (verifying color switch, scale update, `mm` dimensions, build-plate fit warning, and zero console WebGL errors).
- Update `docs/plan/README.md` to mark Phase 2 complete.
