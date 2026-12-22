/**
 * Serving site packs from the database (table site_packs) to the API.
 * Kept apart from site-packs.ts, which reads the pack FILES and is only used
 * by scripts: this file must load inside the web app, where there is no
 * folder of pack files to find.
 */
import { sitePackSchema, type SitePack } from "@iventis/site-pack";
import { and, asc, eq } from "drizzle-orm";
import { errors } from "../api/errors.ts";
import { db } from "../db/client.ts";
import { sitePacks } from "../db/schema/index.ts";
import { showInternalPacks } from "../env.ts";

/** Published packs, plus internal ones (the practice platform) when SITE_PACKS_INTERNAL allows. */
export async function loadPacks(): Promise<SitePack[]> {
  const rows = await db
    .select()
    .from(sitePacks)
    .where(and(eq(sitePacks.status, "published"), showInternalPacks ? undefined : eq(sitePacks.internal, false)))
    .orderBy(asc(sitePacks.name));
  // Stored packs were validated when synced; parse again so a hand-edited row can't reach the extension broken.
  return rows.flatMap((r) => {
    const parsed = sitePackSchema.safeParse(r.pack);
    if (!parsed.success) console.error(`[extension] site pack ${r.id} is invalid and was skipped`);
    return parsed.success ? [parsed.data] : [];
  });
}

export async function findPack(id: string): Promise<SitePack> {
  const pack = (await loadPacks()).find((p) => p.id === id);
  if (!pack) throw errors.notFound("site_not_found", "Iventis can't list on that platform yet.");
  return pack;
}
