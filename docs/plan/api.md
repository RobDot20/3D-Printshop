# API Contract (`/api`)

All monetary values are returned as JSON numbers in `RON` (`lei`). Errors return `{ "error": "<Romanian or diagnostic message>" }`.

## Rate Limits (`express-rate-limit`)
| Scope | Limit |
|---|---|
| `POST /api/quotes` | `15` requests / `15 min` / IP |
| `POST /api/orders`, `POST /api/orders/lookup` | `20` requests / `15 min` / IP |
| `POST /api/admin/login` | `5` requests / `15 min` / IP |

## Public Catalog & Filaments
| Method & Path | Query / Body | Response |
|---|---|---|
| `GET /api/health` | — | `{ status, service, timestamp }` |
| `GET /api/catalog` | `category`, `search`, `sort` (`popular\|price_asc\|price_desc\|newest`), `featured`, `limit` (max 50) | `{ count, items }` (`isActive: true` only) |
| `GET /api/catalog/:slug` | — | Full `CatalogModel` (`404` if missing or inactive) |
| `GET /api/filaments` | `materialType`, `includeOutOfStock` (default `false`) | `{ count, items }` |

## Custom Quotes & Slicing
| Method & Path | Query / Body | Response |
|---|---|---|
| `POST /api/quotes` | `multipart/form-data`: `model` (`.stl` or `.3mf`, ≤ 50 MB), `filamentId`, `layerHeight` (`0.12\|0.2\|0.28`), `infill` (`10..100`; UI presets `15/25/50/100`), `supportsEnabled` (`true\|false`), `scalePercentage` (`25..500`, default `100`) | `201`: `{ message, quote }` (`status: ESTIMATED`, pure-JS geometry verification, conservative price rounded up to `.00`/`.50` RON, `expiresAt: +7d`, zero PrusaSlicer load) |
| `GET /api/quotes/slice-cooldown` | — | `200`: `{ cooldownSeconds, cooldownRemainingSec, cooldownUntil }` (per-IP Redis TTL before next on-demand exact slice) |
| `POST /api/quotes/slice-exact` | JSON: `{ quoteIds: string[] }` (`1..10` IDs; enqueues up to `5` eligible `ESTIMATED`/`FAILED` quotes) | `202` / `200`: `{ message, quotes, enqueuedIds, deferredCount, cooldownSeconds, cooldownRemainingSec, cooldownUntil }`; `429` with `Retry-After` if 100s per-IP Redis cooldown is active |
| `GET /api/quotes/:id` | — | `CustomQuote` + `filament` (`status`: `ESTIMATED\|QUEUED\|SLICING\|COMPLETED\|FAILED`, `calculatedPrice`, `estimatedWeightG`, `estimatedTimeSec`, `dimensionsMm`, `fileFormat`, `errorMessage`) |
| `GET /api/quotes/:id/model` | — | Streams sanitized `.stl`/`.3mf` from `/data/uploads` for `ModelViewer3D` |

## Guest Orders & Lookup
| Method & Path | Query / Body | Response |
|---|---|---|
| `POST /api/orders` | JSON: `{ customerName, customerPhone, customerEmail?, deliveryMethod, shippingAddress?, city?, county?, postalCode?, notes?, items: [{ catalogModelId?, customQuoteId?, filamentId, quantity }] }` | `201`: `{ orderCode, status, totalPrice, deliveryMethod, createdAt, items }` (clears `expiresAt`, enqueues deferred low-priority PrusaSlicer for `ESTIMATED` quotes, fires optional `ORDER_WEBHOOK_URL`) |
| `POST /api/orders/lookup` | JSON: `{ orderCode, contact }` (`contact` matches last 9 digits of `customerPhone` OR case-insensitive `customerEmail`) | `200`: Order summary, status, delivery info, items with `modelPreviewUrl` (`404` on mismatch) |
| `GET /api/orders/:orderCode/items/:itemId/model` | Query `?contact=...` | Verifies `orderCode` + `contact`; streams catalog or custom `.stl`/`.3mf` file |

Server validation on `POST /api/orders`:
- Every item must have `quantity` integer `1..50` and an existing `inStock` `filamentId`.
- Each item must specify exactly one of `catalogModelId` (must be `isActive: true`) or `customQuoteId` (must have `status` in `ESTIMATED`, `QUEUED`, `SLICING`, or `COMPLETED`).
- `totalPrice` and each `unitPrice` are always calculated server-side; client prices are ignored.

## Admin API (`/api/admin/*`)
Protected by `HttpOnly; SameSite=Lax` HMAC-signed cookie (`printshop_admin_session`) issued after checking `ADMIN_PASSWORD`. Unauthenticated requests return `401`.

| Method & Path | Payload / Query | Notes |
|---|---|---|
| `POST /api/admin/login` | `{ password }` | Constant-time check; sets session cookie |
| `POST /api/admin/logout` | — | Clears session cookie |
| `GET /api/admin/me` | — | `{ authenticated: true }` or `401` |
| `GET /api/admin/orders` | `status`, `search` (`orderCode`/name/phone) | Newest first, includes `items` + `filament` + `catalogModel` + `customQuote` |
| `GET /api/admin/orders/:id` | — | Full single order details |
| `PATCH /api/admin/orders/:id/status` | `{ status }` | Validates against `OrderStatus` enum |
| `GET /api/admin/quotes/:id/file` | — | Downloads original `.stl`/`.3mf` from `/data/uploads` |
| `GET /api/admin/quotes/:id/gcode` | — | Downloads `.gcode` from `/data/gcode` (`404` if not yet sliced) |
| `POST /api/admin/quotes/:id/slice` | — | Manually triggers or retries deferred low-priority PrusaSlicer job (`202`; `409` if already `QUEUED`/`SLICING`) |
| `GET /api/admin/catalog` | — | All catalog models (including `isActive: false`) |
| `POST /api/admin/catalog` | `multipart/form-data`: `model` (`.stl`/`.3mf`), `thumbnail` (image), metadata fields | Saves files into `/data/catalog` & `/data/catalog/thumbnails` |
| `PATCH /api/admin/catalog/:id` | JSON or multipart | Updates fields, optionally replaces model/thumbnail |
| `DELETE /api/admin/catalog/:id` | — | Soft-archives (`isActive: false`) |
| `GET /api/admin/filaments` | — | All spools (including out-of-stock) |
| `POST /api/admin/filaments` | `{ name, brand, materialType, colorHex, pricePerGram, densityGPerCm3, nozzleTempC, bedTempC, inStock, spoolWeightG }` | Creates filament spool |
| `PATCH /api/admin/filaments/:id` | Partial filament fields | Toggles `inStock`, updates price/color/temps |
