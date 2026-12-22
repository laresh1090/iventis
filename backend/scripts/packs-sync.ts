/**
 * npm run packs:sync
 *
 * Checks every site pack in backend/site-packs/ and copies the published and
 * retired ones into the database (table site_packs), where the API serves
 * them to the extension. Drafts are skipped. Any invalid pack is listed with
 * its problems and the command fails, so a broken pack never goes live.
 */
import { syncPacks } from "../src/services/site-packs.ts";
import { pool } from "../src/db/client.ts";

const results = await syncPacks();
let failed = false;
for (const r of results) {
  if (r.outcome === "invalid") {
    failed = true;
    console.error(`✗ ${r.file}\n${r.problems.map((p) => `    ${p}`).join("\n")}`);
  } else {
    console.log(`${r.outcome === "synced" ? "✓" : "–"} ${r.file}  ${r.id} ${r.version}${r.outcome === "skipped-draft" ? "  (draft, not served)" : ""}`);
  }
}
await pool.end();
process.exit(failed ? 1 : 0);
