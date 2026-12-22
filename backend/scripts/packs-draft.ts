/**
 * npm run packs:draft -- --id eventbrite --name Eventbrite <recording>
 *
 * Turns a recording of a platform's create-event form into a draft site pack:
 * backend/site-packs/<id>.json with status "draft", plus a list of everything
 * a person must check before publishing it (printed, and saved next to the
 * pack as <id>.review.txt).
 *
 * <recording> is either a file exported from the extension's recorder
 * (recording.json), or the id of a recording uploaded to Iventis (rec_...).
 *
 * Refuses to overwrite an existing pack unless --force is given.
 */
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { draftFromRecording, recordingSchema } from "@iventis/site-pack";
import { eq } from "drizzle-orm";
import { db, pool } from "../src/db/client.ts";
import { extensionRecordings } from "../src/db/schema/index.ts";
import { PACKS_DIR } from "../src/services/site-packs.ts";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { id: { type: "string" }, name: { type: "string" }, force: { type: "boolean", default: false } },
});
const source = positionals[0];
if (!values.id || !values.name || !source || !/^[a-z0-9][a-z0-9-]{1,39}$/.test(values.id)) {
  console.error("Usage: npm run packs:draft -- --id <platform-id> --name <Platform name> <recording.json | rec_...> [--force]");
  process.exit(1);
}

let raw: unknown;
if (source.startsWith("rec_")) {
  const [row] = await db.select().from(extensionRecordings).where(eq(extensionRecordings.id, source));
  if (!row) throw new Error(`No recording ${source} in the database.`);
  raw = row.recording;
} else {
  raw = JSON.parse(await readFile(source, "utf8"));
}
const recording = recordingSchema.parse(raw);

const today = new Date().toISOString().slice(0, 10);
const { pack, review } = draftFromRecording(recording, { id: values.id, name: values.name, version: `${today}.1` });

const target = join(PACKS_DIR, `${values.id}.json`);
if (existsSync(target) && !values.force) {
  console.error(`${target} already exists. Add --force to replace it.`);
  process.exit(1);
}
await writeFile(target, `${JSON.stringify(pack, null, 2)}\n`);
await writeFile(join(PACKS_DIR, `${values.id}.review.txt`), `${review.join("\n")}\n`);
console.log(`Draft written: ${target}`);
console.log(`${pack.pages.length} pages, ${pack.fields.length} field rules guessed.\n\nCheck before publishing:`);
for (const line of review) console.log(`  - ${line}`);
await pool.end();
