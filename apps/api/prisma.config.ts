// apps/api/prisma.config.ts
// Single Prisma CLI config for the backend (apps/api and apps/slicer-worker both
// generate their client from prisma/schema.prisma).
//
// Prisma 7 does not load .env automatically, so dotenv must be imported first.
import "dotenv/config";
import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    url: process.env.DATABASE_URL,
  },
});
