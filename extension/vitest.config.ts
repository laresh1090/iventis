/**
 * Extension tests: the filling engine, drift fingerprints, the recorder and
 * the on-page panel, run against pages built in jsdom (a browser DOM in Node).
 * Nothing here needs Chrome; chrome.* is only used by the service worker and UI.
 */
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: { include: ["tests/**/*.test.ts"], environment: "jsdom" },
});
