/**
 * The single database connection for the whole app.
 *
 * A connection pool keeps a few open connections and reuses them.
 * In development, Next.js reloads modules on every change; we keep the pool
 * on `globalThis` so each reload reuses it instead of opening new connections
 * until Postgres runs out.
 */
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { env } from "../env.ts";
import * as schema from "./schema/index.ts";

const globalForDb = globalThis as unknown as { iventisPool?: Pool };

export const pool =
  globalForDb.iventisPool ??
  new Pool({
    connectionString: env.DATABASE_URL,
    max: 10,
    idleTimeoutMillis: 30_000,
  });

if (env.NODE_ENV !== "production") globalForDb.iventisPool = pool;

export const db = drizzle(pool, { schema, casing: "snake_case" });
export type Db = typeof db;
