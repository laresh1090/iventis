/**
 * Loading site packs from their JSON files into the database.
 *
 * Packs are written and reviewed as files (backend/site-packs/<id>.json, in
 * git, so every change is reviewed and can be undone), and served from the
 * site_packs table. `npm run packs:sync` copies the files into the table;
 * the seed does the same for a fresh database.
 *
 *   status "draft"      never copied (still being made)
 *   status "published"  copied and served
 *   status "retired"    copied, but no longer offered to organisers
 */
import { readdir, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { sitePackSchema, type SitePack } from "@iventis/site-pack";
import { z } from "zod";
import { db } from "../db/client.ts";
import { sitePacks } from "../db/schema/index.ts";
import { platformSource } from "../schemas/guest.ts";

/** backend/site-packs */
export const PACKS_DIR = resolve(import.meta.dirname, "../../site-packs");

export type PackFileResult =
  | { file: string; id: string; outcome: "synced" | "skipped-draft"; version: string }
  | { file: string; outcome: "invalid"; problems: string[] };

/** Reads and checks every pack file. Invalid files are reported, never loaded. */
export async function readPackFiles(dir = PACKS_DIR): Promise<Array<{ file: string; pack?: SitePack; problems?: string[] }>> {
  const files = (await readdir(dir)).filter((f) => f.endsWith(".json")).sort();
  return Promise.all(
    files.map(async (file) => {
      let raw: unknown;
      try {
        raw = JSON.parse(await readFile(join(dir, file), "utf8"));
      } catch (err) {
        return { file, problems: [`Not valid JSON: ${(err as Error).message}`] };
      }
      const parsed = sitePackSchema.safeParse(raw);
      if (!parsed.success) {
        return { file, problems: parsed.error.issues.map((i) => `${i.path.join(".") || "(pack)"}: ${i.message}`) };
      }
      if (`${parsed.data.id}.json` !== file) {
        return { file, problems: [`The file must be named after the pack's id: ${parsed.data.id}.json`] };
      }
      // Guests read back are saved with the platform as their source, which the guest list must know.
      if (parsed.data.attendees && !platformSource(parsed.data.id)) {
        return { file, problems: [`attendees: add "${parsed.data.id}" to GUEST_SOURCES (backend/src/schemas/guest.ts) before reading guests back.`] };
      }
      return { file, pack: parsed.data };
    }),
  );
}

/** Copies published and retired packs into the database. */
export async function syncPacks(dir = PACKS_DIR): Promise<PackFileResult[]> {
  const results: PackFileResult[] = [];
  for (const { file, pack, problems } of await readPackFiles(dir)) {
    if (!pack) {
      results.push({ file, outcome: "invalid", problems: problems! });
      continue;
    }
    if (pack.status === "draft") {
      results.push({ file, id: pack.id, outcome: "skipped-draft", version: pack.version });
      continue;
    }
    const row = { name: pack.name, version: pack.version, status: pack.status, internal: pack.internal ?? false, pack };
    await db.insert(sitePacks).values({ id: pack.id, ...row }).onConflictDoUpdate({ target: sitePacks.id, set: row });
    results.push({ file, id: pack.id, outcome: "synced", version: pack.version });
  }
  return results;
}

/** For tests: put one pack straight into the table. */
export async function savePack(pack: z.input<typeof sitePackSchema>): Promise<SitePack> {
  const parsed = sitePackSchema.parse(pack);
  const row = { name: parsed.name, version: parsed.version, status: parsed.status, internal: parsed.internal ?? false, pack: parsed };
  await db.insert(sitePacks).values({ id: parsed.id, ...row }).onConflictDoUpdate({ target: sitePacks.id, set: row });
  return parsed;
}
