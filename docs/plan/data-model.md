# Data Model & Storage

Schema file: `apps/api/prisma/schema.prisma` (Prisma 7 + PostgreSQL 16 via `@prisma/adapter-pg`).

## Enums
- `Role`: `CUSTOMER`, `ADMIN` (existing; unused in v1 guest flow)
- `MaterialType`: `PLA`, `PETG`, `ABS`, `TPU`, `ASA`
- `QuoteStatus`: `ESTIMATED`, `QUEUED`, `SLICING`, `COMPLETED`, `FAILED`
  - *(`ESTIMATED` added for two-stage hybrid quoting: saved on `POST /api/quotes` from pure-JS triangle geometry math; deferred PrusaSlicer moves it to `QUEUED` → `SLICING` → `COMPLETED`/`FAILED` after order submit or admin trigger.)*
- `OrderStatus`: `NEW_REQUEST`, `CONFIRMED`, `PRINTING`, `POST_PROCESSING`, `READY_FOR_PICKUP`, `SHIPPED`, `CANCELLED`
  - *(Replaces v0 values `PENDING_PAYMENT` / `PAID_QUEUED` via Prisma migration.)*
- `DeliveryMethod`: `COURIER`, `LOCAL_PICKUP`

## Model Changes for v1

### `CatalogModel`
- Add `fileFormat String @default("stl")` (`"stl"` | `"3mf"`)
- Add `isActive Boolean @default(true)` (soft-archive so existing `OrderItem` FKs stay valid)
- Note on `stlFilePath`: stores `/data/catalog/<filename>` or basename normalized consistently via API helper.

### `CustomQuote`
- Keep `stlFilePath` (stores relative filename `<ts>-<uuid>.stl|.3mf` inside `/data/uploads`)
- Add `fileFormat String @default("stl")` (`"stl"` | `"3mf"`)
- Actively populate existing fields:
  - `supportsEnabled Boolean @default(false)`
  - `scalePercentage Float @default(100.0)`
  - `dimensionsMm Json?` (`{ x, y, z }` in mm after scaling)
  - `expiresAt DateTime?` (set to `createdAt + 7 days`; cleared to `null` when attached to an `OrderItem`)

### `Order`
| Field | Type | Notes |
|---|---|---|
| `id` | `String @id @default(uuid())` | Internal PK |
| `orderCode` | `String @unique` | Format `ORD-XXXXXX` (unambiguous uppercase alphanumeric, e.g. excluding `0/O/1/I`) |
| `userId` | `String?` | Optional FK to `User` (`onDelete: SetNull`) for future v2 accounts |
| `customerName` | `String` | Required full name |
| `customerPhone` | `String` | Required phone; normalized digits used for lookup verification (`@@index([customerPhone])`) |
| `customerEmail` | `String?` | Optional email; lowercase comparison allowed for lookup |
| `deliveryMethod` | `DeliveryMethod @default(COURIER)` | `COURIER` or `LOCAL_PICKUP` |
| `shippingAddress` | `String?` | Required when `deliveryMethod == COURIER` |
| `city` | `String?` | Required when `deliveryMethod == COURIER` |
| `county` | `String?` | Required when `deliveryMethod == COURIER` |
| `postalCode` | `String?` | Optional/required when `COURIER` |
| `notes` | `String?` | Customer instructions |
| `status` | `OrderStatus @default(NEW_REQUEST)` | Indexed |
| `totalPrice` | `Decimal @db.Decimal(10, 2)` | Server-computed sum of `quantity * unitPrice` in `RON` |

### `OrderItem` & Pricing Rule
- Existing polymorphic structure: `catalogModelId?` XOR `customQuoteId?`, `filamentId`, `quantity`, `unitPrice`.
- **v1 Pricing Rule (`packages/shared/src/index.js`):**
  - Shared `PRICING_CONFIG`, `calculateQuotePrice`, `roundUpEstimatePrice`, and `estimatePrintFromGeometry` are the single source of truth across `client`, `api`, and `slicer-worker`.
  - Custom quote item: starts as `ESTIMATED` with conservative `+8%` buffer rounded **up** to `.00`/`.50` RON; when deferred PrusaSlicer finishes on a `NEW_REQUEST` order, `OrderItem.unitPrice` and `Order.totalPrice` are atomically refined to the exact sliced price before phone confirmation.
  - Catalog item (printed-to-order): `unitPrice = catalogModel.basePrice` in `RON` across in-stock selectable filaments so the product card price always matches checkout.

## Persistent Volume Paths (`/home/pepe/volumes/printshop/`)
| Host Path | Container Mount | Contents | Exposure |
|---|---|---|---|
| `catalog-models/` | `/data/catalog` (`api`) | Catalog `.stl`/`.3mf` files & `thumbnails/` WebP/PNG | Public read via `/data/catalog/` |
| `customer-uploads/` | `/data/uploads` (`api` rw, `slicer` ro) | Customer `.stl`/`.3mf` uploads | Streamed via controlled API routes only |
| `gcode-output/` | `/data/gcode` (`slicer` rw, `api` ro) | Sliced `.gcode` files | Admin download route only |
| `postgres/` | `/var/lib/postgresql/data` | PostgreSQL data | Internal only |
| `redis/` | `/data` | Redis AOF | Internal only |
