# Phase 4 — Shared Cart, Phone-Confirmation Checkout & View Order

## Goal
Connect custom quotes (two-stage hybrid: `ESTIMATED` instant geometry quotes → deferred low-priority PrusaSlicer on order) and catalog prints through a persistent Cart, implement guest checkout focused on phone confirmation (no online payment in v1), and build the `/comanda` order tracking page with `quoteStatus` updates and 3D item previews (`frameloop="demand"`).

## Tasks
1. **Cart State (`apps/client/src/context/CartContext.jsx`):**
   - Builds on the existing `apps/client/src/lib/cartStorage.js` (`printshop_cart_v1`, `CART_UPDATED_EVENT`, `MAX_CART_ITEM_QUANTITY = 50`, `readCartItems`, `writeCartItems`, `addCartItem`).
   - Supports mixed item types:
     - `catalog`: `{ key, type: 'catalog', catalogModelId, slug, title, thumbnailUrl, filamentId, filamentName, materialType, colorHex, unitPrice, quantity }`
     - `custom`: `{ key, type: 'custom', customQuoteId, quoteStatus, originalFileName, fileFormat, filamentId, filamentName, materialType, colorHex, layerHeightMm, infillPercentage, supportsEnabled, scalePercentage, estimatedWeightG, estimatedTimeSec, dimensionsMm, unitPrice, quantity }`
   - Exposes `items`, `addItem`, `updateQuantity`, `removeItem`, `clearCart`, `itemCount`, `subtotal`, and `hasEstimatedItems` (true when any `custom` item has `quoteStatus === 'ESTIMATED'`).
   - Wrap app in `CartProvider` and wire `Navbar` badge + `CartPage` / `CheckoutPage` (note: `CustomPrintPage` and `ProductDetailPage` already persist to `cartStorage` via `addCartItem` and emit `CART_UPDATED_EVENT`).
2. **Recent Orders Helper (`apps/client/src/lib/recentOrders.js`):**
   - Stores lightweight `{ orderCode, contact, createdAt, totalPrice }` entries in `localStorage` (`printshop_recent_orders_v1`, capped at 10) so returning customers can jump straight to `/comanda` without retyping.
3. **Cart Page (`apps/client/src/pages/CartPage.jsx`, route `/cos`):**
   - Clean list of catalog items (static `CatalogThumbnail`, zero WebGL) and custom quotes (file name, layer/infill/supports/scale badges, weight/time, `quoteStatus` badge via `getQuoteStatusMeta`) with filament color swatch, `QuantitySelector` (`1..50`), remove button, and item subtotal.
   - For `ESTIMATED` custom items: prefix unit/subtotal prices with `~`, render the *"Estimare orientativă"* badge, and note that exact PrusaSlicer slicing runs automatically after checkout (typically lowering the final phone-confirmed price).
   - Summary card showing total `RON` (prefixed with `~` if `hasEstimatedItems`), optional *"Calculează prețul exact acum"* button directly above *"Continuă spre comandă"* (calls `POST /api/quotes/slice-exact` with a 100s per-IP Redis cooldown + live countdown synced via `GET /api/quotes/slice-cooldown`, polls `GET /api/quotes/:id` until `COMPLETED`, shows strikethrough original estimate & savings), note that final price/shipping/confirmation are handled by phone, and *"Continuă spre comandă"* button -> `/checkout`.
   - Helpful empty state linking to `/print-custom` and `/catalog`.
4. **Guest Checkout (`apps/client/src/pages/CheckoutPage.jsx`, route `/checkout`):**
   - Customer form:
     - **Nume complet** (required)
     - **Telefon** (required, basic Romanian phone validation via `isValidPhone`)
     - **Email** (optional)
     - **Livrare:** radio choice between *Curier* (`COURIER` — shows County/Județ, City/Localitate, Address, optional Postal Code) and *Ridicare personală* (`LOCAL_PICKUP`).
     - **Observații** (optional)
   - Clear info banner: *"Nu se percepe plata online. După trimiterea cererii, te vom contacta telefonic pentru confirmarea comenzii și a detaliilor de livrare."*
   - When `hasEstimatedItems` is true, display an additional hybrid-pricing note explaining that submitting the order immediately triggers exact low-priority PrusaSlicer slicing in the background and refines the final price (usually lower than the rounded-up `.00`/`.50` RON estimate) before phone confirmation.
   - Submits `POST /api/orders` (server accepts `ESTIMATED` or `COMPLETED` custom quotes, clears `expiresAt`, and enqueues deferred `nice -n 15` PrusaSlicer for `ESTIMATED` items).
   - On `201`: clears cart, saves entry to `recentOrders` (using the phone number or email), and displays Order Confirmation screen with large copyable `orderCode` (`ORD-XXXXXX`), note if custom items are queued (`QUEUED`) for exact slicing, and button *"Vezi comanda"* -> `/comanda/:orderCode`.
5. **View Order Page (`apps/client/src/pages/OrderLookupPage.jsx`, routes `/comanda` & `/comanda/:orderCode`):**
   - Lookup form (`Cod comandă` + `Telefon sau Email`), plus clickable pills for saved recent orders from `localStorage` (auto-submitting when matching `orderCode` is found).
   - Visual status timeline mapped to `OrderStatus`:
     - `NEW_REQUEST` (*Cerere nouă*) → `CONFIRMED` (*Confirmată telefonic*) → `PRINTING` (*În printare*) → `POST_PROCESSING` (*Finisare*) → `READY_FOR_PICKUP` / `SHIPPED` (*Gata de ridicare / Expediată*)
     - Separate red badge state for `CANCELLED` (*Anulată*).
   - Order metadata card (date, delivery method, total `RON`, notes) + item list where each custom item shows:
     - `quoteStatus` badge (`ESTIMATED` / `QUEUED` / `SLICING` / `COMPLETED` / `FAILED` via `getQuoteStatusMeta`).
     - Clear Romanian note on whether the displayed price is still an estimate / currently slicing in PrusaSlicer or finalized to the exact sliced price (`hasGcode` / `COMPLETED`).
     - Expandable *"Vezi modelul 3D"* panel loading `ModelViewer3D` (`frameloop="demand"`) from `modelPreviewUrl` (with the ordered filament color).
   - Lightweight optional refresh (e.g., polling `POST /api/orders/lookup` every ~5s, capped) only while any custom item in the loaded order has status `QUEUED` or `SLICING`, so the updated exact lower price appears automatically once deferred slicing completes.

## Verification Checklist
- `npm run lint --workspace=apps/client` and `npm run build --workspace=apps/client` pass; rebuild `client` container and test on `http://printshop.home` (or `http://127.0.0.1:8085`).
- Mixed cart (1 catalog item + 1 `ESTIMATED` custom `.stl`/`.3mf` quote) survives page reload, shows `~` estimate badge/note, and updates quantities/totals accurately.
- Submitting `/checkout` creates a `NEW_REQUEST` order in Postgres, returns `ORD-XXXXXX`, clears cart, saves to recent orders, and enqueues deferred `nice -n 15` PrusaSlicer for `ESTIMATED` items (with zero blocking on checkout).
- `/comanda` rejects mismatched phone/email with a clear Romanian error, displays full timeline + `quoteStatus` badges, reflects the refined exact lower `unitPrice`/`totalPrice` once deferred slicing hits `COMPLETED`, and renders interactive `ModelViewer3D` (`frameloop="demand"`) previews on expand.
- Clean up any synthetic QA orders/quotes created during verification.
- Update `docs/plan/README.md` to mark Phase 4 complete.
