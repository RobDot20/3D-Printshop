# Phase 4 — Shared Cart, Phone-Confirmation Checkout & View Order

## Goal
Connect custom quotes and catalog prints through a persistent Cart, implement guest checkout focused on phone confirmation (no online payment in v1), and build the `/comanda` order tracking page with 3D item previews.

## Tasks
1. **Cart State (`apps/client/src/context/CartContext.jsx`):**
   - Persists cart items in `localStorage` (`printshop_cart_v1`).
   - Supports mixed item types:
     - `catalog`: `{ key, type: 'catalog', catalogModelId, slug, title, thumbnailUrl, filamentId, filamentName, materialType, colorHex, unitPrice, quantity }`
     - `custom`: `{ key, type: 'custom', customQuoteId, quoteStatus, originalFileName, fileFormat, filamentId, filamentName, materialType, colorHex, layerHeightMm, infillPercentage, supportsEnabled, scalePercentage, estimatedWeightG, estimatedTimeSec, dimensionsMm, unitPrice, quantity }`
   - Exposes `addItem`, `updateQuantity`, `removeItem`, `clearCart`, `itemCount`, and `subtotal`.
   - Wire *"Adaugă în coș"* buttons in `CustomPrintPage` and `ProductDetailPage` and live badge in `Navbar`.
2. **Recent Orders Helper (`apps/client/src/lib/recentOrders.js`):**
   - Stores lightweight `{ orderCode, contact, createdAt, totalPrice }` entries in `localStorage` (`printshop_recent_orders_v1`, capped at 10) so returning customers can jump straight to `/comanda` without retyping.
3. **Cart Page (`apps/client/src/pages/CartPage.jsx`, route `/cos`):**
   - Clean list of catalog items (static thumbnail) and custom quotes (file name, layer/infill/supports/scale badges, weight/time) with filament color swatch, quantity +/- controls, remove button, and item subtotal.
   - Summary card showing total `RON`, note that shipping/final confirmation is discussed by phone, and *"Continuă spre comandă"* button -> `/checkout`.
   - Helpful empty state linking to `/print-custom` and `/catalog`.
4. **Guest Checkout (`apps/client/src/pages/CheckoutPage.jsx`, route `/checkout`):**
   - Customer form:
     - **Nume complet** (required)
     - **Telefon** (required, basic Romanian phone validation)
     - **Email** (optional)
     - **Livrare:** radio choice between *Curier* (`COURIER` — shows County/Județ, City/Localitate, Address, optional Postal Code) and *Ridicare personală* (`LOCAL_PICKUP`).
     - **Observații** (optional)
   - Clear info banner: *"Nu se percepe plata online. După trimiterea cererii, te vom contacta telefonic pentru confirmarea comenzii și a detaliilor de livrare."*
   - Submits `POST /api/orders`. On `201`: clears cart, saves entry to `recentOrders`, and displays Order Confirmation screen with large copyable `orderCode` (`ORD-XXXXXX`) and button *"Vezi comanda"*.
5. **View Order Page (`apps/client/src/pages/OrderLookupPage.jsx`, routes `/comanda` & `/comanda/:orderCode`):**
   - Lookup form (`Cod comandă` + `Telefon sau Email`), plus clickable pills for saved recent orders from `localStorage`.
   - Visual status timeline mapped to `OrderStatus`:
     - `NEW_REQUEST` (*Cerere nouă*) → `CONFIRMED` (*Confirmată telefonic*) → `PRINTING` (*În printare*) → `POST_PROCESSING` (*Finisare*) → `READY_FOR_PICKUP` / `SHIPPED` (*Gata de ridicare / Expediată*)
     - Separate red badge state for `CANCELLED` (*Anulată*).
   - Order metadata card (date, delivery method, total `RON`, notes) + item list where each custom item shows its `quoteStatus` badge (`ESTIMATED` / `QUEUED` / `SLICING` / `COMPLETED` via `getQuoteStatusMeta`) and notes when final PrusaSlicer price is being calculated or ready, plus expandable *"Vezi modelul 3D"* panel loading `ModelViewer3D` (`frameloop="demand"`) from `modelPreviewUrl` (with the ordered filament color).

## Verification Checklist
- `npm run build --workspace=apps/client` passes; rebuild `client` container and test on `http://printshop.home`.
- Mixed cart (1 catalog item + 1 custom `.stl`/`.3mf` quote) survives page reload, updates quantities/totals accurately.
- Submitting `/checkout` creates a `NEW_REQUEST` order in Postgres, returns `ORD-XXXXXX`, clears cart, and appears in recent orders.
- `/comanda` rejects mismatched phone/email with a clear Romanian error and displays full timeline + interactive 3D preview on matching contact.
- Update `docs/plan/README.md` to mark Phase 4 complete.
