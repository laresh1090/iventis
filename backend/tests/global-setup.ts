/**
 * Runs once before all tests: brings the test database up to date by applying
 * every migration in src/db/migrations (the same files production uses).
 */
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";

export default async function setup() {
  const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
  try {
    await migrate(drizzle(pool), {
      migrationsFolder: fileURLToPath(new URL("../src/db/migrations", import.meta.url)),
    });
  } finally {
    await pool.end();
  }
}
