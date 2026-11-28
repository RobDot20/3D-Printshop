FROM node:22-bookworm-slim

RUN apt-get update && apt-get install -y --no-install-recommends \
    cura-engine \
    prusa-slicer \
    libgomp1 \
    ca-certificates \
    && rm -rf /var/lib/apt/lists/*

RUN mkdir -p /app /app/profiles && chown -R node:node /app
USER node
WORKDIR /app

COPY --chown=node:node package*.json ./
COPY --chown=node:node packages/shared/package.json ./packages/shared/
COPY --chown=node:node apps/slicer-worker/package.json ./apps/slicer-worker/

RUN npm ci --workspace=apps/slicer-worker --include-workspace-root

COPY --chown=node:node packages/shared ./packages/shared
COPY --chown=node:node apps/slicer-worker ./apps/slicer-worker

# The schema lives in apps/api. Copy it together with the shared Prisma CLI config
# so the worker generates its client from the same single source of truth.
COPY --chown=node:node apps/api/prisma ./apps/api/prisma
COPY --chown=node:node apps/api/prisma.config.ts ./apps/api/

RUN cd apps/api && npx prisma generate

COPY --chown=node:node docker/slicer-profiles /app/profiles

CMD ["node", "apps/slicer-worker/src/worker.js"]
