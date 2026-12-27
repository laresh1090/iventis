/**
 * The background worker: runs due jobs (sending emails, retries, Brevo's
 * delivery reports, Ivy's daily look) from the jobs table.
 *
 *   npm run worker            keep running (Ctrl+C to stop)
 *   npm run worker -- --once  one round, then exit (scheduled tasks, checks)
 *
 * Run exactly as many as you like: jobs are claimed with SKIP LOCKED, so two
 * workers never run the same job. In production, run one next to the app.
 */
import { pool } from "../src/db/client.ts";
import { tick } from "../src/jobs/worker.ts";

const EVERY_MS = 5_000;
const once = process.argv.includes("--once");

let stopping = false;
const stop = () => {
  if (!stopping) console.info("[worker] stopping after this round…");
  stopping = true;
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);

console.info(`[worker] started${once ? " (one round)" : `, every ${EVERY_MS / 1000}s`}`);
let code = 0;
try {
  while (!stopping) {
    try {
      const ran = await tick();
      if (ran) console.info(`[worker] ran ${ran} job${ran === 1 ? "" : "s"}`);
    } catch (err) {
      // A database hiccup must not kill the worker: log it and try again next round.
      console.error("[worker] round failed:", err);
      if (once) code = 1;
    }
    if (once) break;
    await new Promise((r) => setTimeout(r, EVERY_MS));
  }
} finally {
  await pool.end();
  process.exitCode = code;
}
