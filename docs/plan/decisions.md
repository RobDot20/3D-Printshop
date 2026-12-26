# Decisions & MVP Scope (v1)

## Product & UX Conventions
- **Language & Currency:** Romanian (`RO`) UI and `RON` (`lei`) pricing throughout.
- **Visual Direction:** Light e-commerce aesthetic inspired by `3dok.ro` (clean workshop landing page with prominent graphic navigation tiles) and `eMAG.ro` (familiar product grid, category/search/sort filters, sticky header with Cart badge and *"Verifică Comanda"*).
- **Host & Exposure:** LAN-first deployment at `http://printshop.home` (`127.0.0.1:8085`), built with upload hardening and rate limits ready for future public domain launch.

## Agreed MVP Features (v1)
1. **Custom Print Uploader (`/print-custom`):**
   - Accepts `.stl` and `.3mf` files up to 50 MB.
   - `.3mf` files are treated as **geometry-only** — server slicer profiles and customer UI selections always control slicing and pricing.
   - Customer options: in-stock **Filament** (material + color), **Quality** (`0.12 / 0.20 / 0.28 mm`), **Infill presets** (`15% / 25% / 50% / 100%`), **Supports** toggle, and **Uniform Scale %**.
   - Shows live Three.js 3D preview (`frameloop="demand"`) on a `220×220 mm` bed, `mm` dimensions, bed-fit warning, **two-stage hybrid pricing** (instant pure-JS geometry estimate in browser rounded **up** to `.00`/`.50` RON + server-side geometry verification on *"Adaugă în coș"* → deferred low-priority headless PrusaSlicer only after order submission or on-demand in `/admin`), and *"Adaugă în coș"*.
   - Why hybrid? Keeps the home server (`i3-4170`, `3.2 GiB RAM`) and Glances responsive during browsing/scaling (`100%→500%`), while customers receive a reassuringly conservative estimate and often a lower exact PrusaSlicer price on phone confirmation.
2. **Pre-Configured Printed-to-Order Catalog (`/catalog`, `/catalog/:slug`):**
   - Pre-configured 3D models so customers do **not** need to upload or slice files themselves — **always printed to order** in the customer's chosen filament and color (never pre-printed / ready-to-ship shelf stock).
   - Static thumbnails on grid cards (fast, avoids WebGL context exhaustion). Avoid Romanian copy like *"produse gata făcute"*; use *"Catalog Modele 3D"* / *"Printate la comandă"*.
   - Product detail page renders interactive Three.js 3D preview with live filament color switching; shares the same Cart as custom quotes.
3. **Shared Cart, Phone-Confirmation Checkout & Order Lookup (`/cos`, `/checkout`, `/comanda`):**
   - **No online payment in v1** and **no mandatory user accounts**.
   - Guest checkout collects customer name, **required phone number**, optional email, delivery method (`COURIER` or `LOCAL_PICKUP`), address (when courier), and notes.
   - Creates a `NEW_REQUEST` order with unique `orderCode` (`ORD-XXXXXX`); admin contacts the customer by phone to confirm price, details, and payment before printing.
   - Customers view status and 3D item previews at `/comanda` via `orderCode` + phone/email (plus recent orders saved in `localStorage`).
4. **Lightweight Admin (`/admin`):**
   - Password-protected via `ADMIN_PASSWORD` env + HTTP-only HMAC-signed session cookie.
   - View incoming orders & `tel:` phone links, download `.stl`/`.3mf`/`.gcode`, update order statuses, and manage catalog items & filament stock.
5. **Operational Safeguards:**
   - Optional Telegram/Discord webhook alert on new orders (`ORDER_WEBHOOK_URL`).
   - Automated 7-day cleanup of un-ordered `CustomQuote` DB rows and files in `/data/uploads` & `/data/gcode`.
   - Basic per-IP rate limiting on quote uploads, order submission/lookup, and admin login.

## Explicitly Out of Scope (v1)
- Online card payments (Stripe, Netopia, etc.)
- Customer registration/login UI (`Order.userId` stays nullable in schema for v2)
- Automated courier AWB generation
- Multi-color / AMS slicing
- Honoring embedded `.3mf` slicer/printer/start-G-code configs
