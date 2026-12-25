# 3D-Printshop Workspace Guide (`/home/pepe/projects/3D-Printshop`)

## Monorepo Map

- `apps/api/` — Express REST API + Prisma 7 (`@prisma/client` + `@prisma/adapter-pg`), BullMQ producer, Multer uploads.
- `apps/client/` — React 19 + Vite frontend (`@react-three/fiber`, `@react-three/drei`, `three`), served by Nginx (`printshop-web` bound to `127.0.0.1:8085` and attached to standalone external network `proxy` as alias `printshop` for `http://printshop.home`, proxying `/api/` and `/data/catalog/` to `api:4000`).
- `apps/slicer-worker/` — BullMQ worker consuming Redis slicing jobs and invoking PrusaSlicer / CuraEngine.
- `packages/shared/` — Workspace package (`@printshop/shared`) shared by `api` and `slicer-worker`.
- `docker/slicer-profiles/` — Printer/slicer INI profiles (e.g., `standard_pla.ini`) copied into `slicer-worker` (`/app/profiles`).

## Database & Prisma

- Active Prisma 7 CLI config: `apps/api/prisma.config.js` paired with `apps/api/prisma/schema.prisma` (and migrations in `apps/api/prisma/migrations/`).
- Runtime database access uses `pg.Pool` + `PrismaPg` in `apps/api/src/lib/prisma.js` and `apps/slicer-worker/src/lib/prisma.js`.

## External Volume Contract

- Persistent bind mounts live in `/home/pepe/volumes/printshop/` (off-limits to indexing and Git):
  - `postgres` (`70:1000`, mode `700`) -> `/var/lib/postgresql/data`
  - `redis` (`999:1000`, mode `775`) -> `/data`
  - `catalog-models` -> `/data/catalog` (`api`)
  - `customer-uploads` -> `/data/uploads` (`api`, `:ro` in `slicer-worker`)
  - `gcode-output` -> `/data/gcode` (`slicer-worker`, `:ro` in `api`)
- Use explicit `/home/pepe/...` paths in `docker-compose.yml` (never `~`). Moving `postgres` (`70:1000`) or `redis` (`999:1000`) requires interactive `sudo mv`.

## Safety & Verification Rules

- Never read or print `.env` or `apps/api/.env`.
- Never run `docker compose down -v`.
- Always validate compose changes with `docker compose config --quiet`, then verify with `docker compose ps` and `docker compose logs`.

## Project Plan (Lazy-Loaded)
Project specs and phase plans live in `docs/plan/`.
- **Do NOT read `docs/plan/` by default** on small fixes or localized tasks.
- Only open `docs/plan/README.md` first when starting a new phase, making architectural decisions, or checking scope—then read only the specific topic file(s) relevant to the current task.
- When a phase completes or an architectural decision changes, update the relevant file and bump the status in `docs/plan/README.md`.
