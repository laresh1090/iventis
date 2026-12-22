/**
 * Test settings (Vitest).
 *
 * Tests use the separate TEST database (TEST_DATABASE_URL, e.g. iventis_test),
 * never the development one: tests delete every row between files.
 */
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { defineConfig } from "vitest/config";

// Locally, settings come from iventis/.env. In CI they are set by the workflow.
const envFile = resolve(import.meta.dirname, "../.env");
if (existsSync(envFile)) process.loadEnvFile(envFile);

const testUrl = process.env.TEST_DATABASE_URL;
if (!testUrl || !new URL(testUrl).pathname.endsWith("_test")) {
  throw new Error("TEST_DATABASE_URL must be set and point at a database whose name ends in _test.");
}

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    environment: "node",
    // Point the app code at the test database before anything imports src/env.ts.
    // Uploaded test pictures go to a temporary folder, never the real storage folder.
    env: {
      NODE_ENV: "test",
      DATABASE_URL: testUrl,
      EMAIL_TRANSPORT: "outbox",
      FILE_STORAGE_DIR: resolve(tmpdir(), "iventis-test-files"),
      // Test-only key (32 zero-ish bytes); real keys live in .env.
      ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"),
      // A stand-in for Paystack that tests start themselves (tests/fake-paystack.ts).
      PAYSTACK_API_URL: "http://127.0.0.1:4599",
    },
    globalSetup: ["tests/global-setup.ts"],
    setupFiles: ["tests/setup.ts"],
    // Test files share one database, so run them one after another.
    fileParallelism: false,
    testTimeout: 20_000,
  },
});
