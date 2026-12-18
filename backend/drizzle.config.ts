/**
 * drizzle-kit settings: where the schema lives, where migration files go,
 * and which database to apply them to.
 * Settings come from the .env file in the project root.
 */
import { existsSync } from "node:fs";
import { defineConfig } from "drizzle-kit";

if (existsSync("../.env")) process.loadEnvFile("../.env");

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/db/schema/index.ts",
  out: "./src/db/migrations",
  casing: "snake_case",
  dbCredentials: { url: process.env.DATABASE_URL! },
  strict: true,
  verbose: true,
});
