# Architecture

## Runtime & Container Topology (`pepitosv`)
All 5 services in `docker-compose.yml` stay intact with existing `container_name` values, `com.centurylinklabs.watchtower.enable=false` labels, and `/home/pepe/volumes/printshop/...` bind mounts (depended on by `/home/pepe/infra/backup/pepitosv-backup.sh`):

| Service | Container | Role | Limits / Binding |
|---|---|---|---|
| `postgres` | `printshop-db` | PostgreSQL `16.16-alpine` | `127.0.0.1:5432` |
| `redis` | `printshop-redis` | Redis `7.4-alpine` (BullMQ, `noeviction`) | Internal only |
| `api` | `printshop-api` | Express + Prisma 7 + Multer + BullMQ producer | `127.0.0.1:4000` |
| `slicer-worker` | `printshop-slicer` | BullMQ worker + PrusaSlicer `2.5.0` | `concurrency: 1`, `1.50` CPU, `1536M` RAM |
| `client` | `printshop-web` | React 19 + Vite static build served by Nginx | `127.0.0.1:8085`, `proxy` alias `printshop` (`http://printshop.home`) |

Nginx proxies `/api/` (with `client_max_body_size 55m` and `proxy_read_timeout 120s`) and `/data/catalog/` to `api:4000`.

## Frontend Stack & Routes (`apps/client`)
- **Stack:** React 19, Vite 8, `react-router`, Tailwind CSS (`@tailwindcss/vite`), `lucide-react`, `three`, `@react-three/fiber`, `@react-three/drei`.
- **Routes:**
  - `/` — Workshop landing page + 3 graphic navigation tiles
  - `/print-custom` — `.stl`/`.3mf` drag-and-drop quote configurator & slicer polling
  - `/catalog` — eMAG-style product grid (static thumbnails only, filters, search, sort)
  - `/catalog/:slug` — Product detail page with interactive 3D viewer & filament color picker
  - `/cos` — Shared `localStorage` cart (catalog items + custom quotes)
  - `/checkout` — Phone-confirmation guest checkout & `ORD-XXXXXX` success screen
  - `/comanda` and `/comanda/:orderCode` — Order lookup, recent orders, status timeline, 3D previews
  - `/admin` — Password login & tabs (`Comenzi`, `Catalog`, `Filamente`)

## Shared 3D Viewer (`ModelViewer3D`)
- Single reusable component using `STLLoader` (`.stl`) and `3MFLoader` (`.3mf`) from `three/examples/jsm/loaders/`.
- Accepts a local `File`/`Blob` object URL (instant preview before upload) or a backend streaming URL, plus `fileFormat` (`"stl"` | `"3mf"`), `colorHex`, and `scalePercentage`.
- Auto-centers XY and rests geometry bottom at `Z=0` on a visual `220×220 mm` build-plate grid (`PRINTER_BED_MM` from `@printshop/shared`).
- Applies `colorHex` via `MeshStandardMaterial`, supports orbit/zoom/reset camera, computes live scaled bounding box (`X × Y × Z mm`), and displays a red out-of-bounds warning if exceeding `220×220×250 mm`.
- **Never** mounted inside `/catalog` grid cards to avoid browser WebGL context limits.

## `.stl` & `.3mf` Geometry-Only Slicing Pipeline
- **`.stl` validation (`apps/api`):** existing 84-byte check verifying exact binary triangle byte formula or ASCII `"solid"` header.
- **`.3mf` validation & sanitization (`apps/api`):**
  1. Verify ZIP magic bytes (`PK\x03\x04`).
  2. Parse entries with `fflate`: reject path traversal (`..` / leading `/`), > `200` entries, or > `150 MB` total uncompressed size (zip-bomb guard).
  3. Require at least one `3D/*.model` XML entry.
  4. Strip `Metadata/*.config` (and any non-essential embedded slicer/printer/G-code config files) and repack into a clean geometry-only `.3mf` written to `/data/uploads`.
- **Headless slicing (`apps/slicer-worker/src/worker.js`):**
  1. Inspect mesh bounding box via `prusa-slicer --info` (or geometry bounds check) scaled by `scalePercentage / 100`.
  2. Reject with a clear Romanian error message if scaled `X > 220`, `Y > 220`, or `Z > 250` mm.
  3. Persist `dimensionsMm` on `CustomQuote`.
  4. Run `prusa-slicer --load /app/profiles/standard_pla.ini --export-gcode --center 110,110 --ensure-on-bed --layer-height <h> --first-layer-height 0.2 --fill-density <infill>% --scale <scaleFactor> --filament-diameter 1.75 --filament-density <d> --nozzle-diameter 0.4 --perimeters 3 [--support-material] --output <gcode> <input>` (`60s` timeout).
  5. Parse footer metadata (`gcodeParser.js`) and calculate `RON` price (`pricing.js`).

## Security, File Streaming & Retention
- `/data/uploads` and `/data/gcode` are **never** served via open static Nginx/Express directories.
- Customer mesh previews stream through `GET /api/quotes/:id/model` and verified `GET /api/orders/:orderCode/items/:itemId/model?contact=...` using `path.basename` / resolved-path containment checks and `Content-Disposition: attachment` or safe MIME headers.
- Raw `.stl`/`.3mf` and `.gcode` downloads are restricted to authenticated `/api/admin/quotes/:id/*` routes.
- **Cleanup job (`apps/api`):** Runs on startup and every 6 hours; finds `CustomQuote` rows where `expiresAt < now()` and `orderItems` is empty, unlinks associated files from `/data/uploads` and `/data/gcode`, and deletes the DB rows.
- **Order notifications:** Optional fire-and-forget `POST` to `ORDER_WEBHOOK_URL` supporting Discord (`{ content }`) or Telegram Bot API URLs without blocking checkout response.
- **Admin auth:** `ADMIN_PASSWORD` env var verified with `crypto.timingSafeEqual`; issues an `HttpOnly`, `SameSite=Lax` HMAC-SHA256 signed cookie (`ADMIN_SESSION_SECRET`, fallback derived via SHA-256 of `ADMIN_PASSWORD` if unset — explicit secret recommended for production).
