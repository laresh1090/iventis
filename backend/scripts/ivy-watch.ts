/**
 * Ivy watches, the daily job (guide 27). Run from backend/:
 *
 *   npm run ivy:watch            look at every workspace now
 *
 * For each workspace: one look at its upcoming events (the nudges on the
 * dashboard), then the debrief's "three changes for next time" for events
 * that ended in the last week (only if AI keys are set up; otherwise the
 * debrief shows its numbers without them).
 *
 * Run it once a day (locally the "Iventis nightly checks" scheduled task runs
 * it after the form checks; in production a cron job). The app also looks
 * again by itself when someone opens the dashboard and the last look is more
 * than an hour old, so a missed night only delays, never loses, a nudge.
 */
import { pool } from "../src/db/client.ts";
import { watchAll } from "../src/services/ivy-watch.ts";

let code = 0;
try {
  const started = Date.now();
  const r = await watchAll(new Date(), (line) => console.log(`  ${line}`));
  console.log(
    `Ivy looked at ${r.workspaces} ${r.workspaces === 1 ? "workspace" : "workspaces"} in ${((Date.now() - started) / 1000).toFixed(1)}s: ` +
      `${r.nudges} open nudges, ${r.debriefs} debriefs with changes written${r.failed ? `, ${r.failed} failed` : ""}.`,
  );
  if (r.failed) code = 1;
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  code = 1;
}
await pool.end();
process.exitCode = code;
