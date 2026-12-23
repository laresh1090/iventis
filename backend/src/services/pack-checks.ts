/**
 * The nightly checks of each platform's form (POST /pack-checks).
 *
 * A script on a team machine (extension/scripts/check-packs.ts) opens each
 * step of each platform's create-event form every night, fills it from a
 * sample event with the extension's engine, never saves, and sends what it
 * found here. This file:
 *   - checks the checker's token (PACK_CHECK_TOKEN)
 *   - gives the checker the packs to check (the ones the extension is served)
 *   - saves each step's result (table pack_checks)
 *   - emails the team (TEAM_ALERT_EMAIL) when something is NEW: a step that
 *     changed since the last night, or one that works again. A problem that
 *     stays the same is not emailed again every night.
 *   - gives the Sync page each platform's latest form check
 */
import { createHash, timingSafeEqual } from "node:crypto";
import {
  FORM_OUTCOMES,
  type CheckOutcome,
  type PackCheckReport,
  type PageCheck,
  type SitePack,
} from "@iventis/site-pack";
import { and, asc, desc, eq, inArray, ne } from "drizzle-orm";
import { AppError, errors } from "../api/errors.ts";
import { db } from "../db/client.ts";
import { packChecks, sitePacks } from "../db/schema/index.ts";
import { sendEmail } from "../email/index.ts";
import { env } from "../env.ts";
import { newId } from "../lib/id.ts";
import { loadPacks } from "./packs.ts";

const hash = (s: string) => createHash("sha256").update(s).digest();

/**
 * Only the checker may call /pack-checks: it sends PACK_CHECK_TOKEN in the
 * X-Check-Token header (not Authorization: the API refuses Bearer tokens on
 * endpoints that aren't the extension's, see api/context.ts). Off (404) when
 * PACK_CHECK_TOKEN isn't set, so a server that doesn't run checks has no such door.
 * The hashes are compared in constant time, so the answer's timing can't
 * leak the token a character at a time.
 */
export function assertCheckToken(given: string | null, token = env.PACK_CHECK_TOKEN): void {
  if (!token) throw errors.notFound("checks_off", "Nightly checks aren't set up on this server.");
  if (!timingSafeEqual(hash(given ?? ""), hash(token))) throw new AppError(401, "invalid_token", "That isn't the checker's token.");
}

/** The packs the extension is served: those are the forms to check. */
export async function checkPlan(): Promise<{ packs: SitePack[] }> {
  return { packs: await loadPacks() };
}

export type CheckAlert = {
  kind: "new" | "fixed";
  site: string;
  siteName: string;
  page: string;
  pageName: string;
  outcome: CheckOutcome;
  summary: string;
};

type Latest = { site: string; page: string; outcome: string; summary: string; checkedAt: Date };

/** The latest result of each step, ignoring steps the checker couldn't open. */
async function latestBySite(sites?: string[]): Promise<Latest[]> {
  return db
    .selectDistinctOn([packChecks.site, packChecks.page], {
      site: packChecks.site,
      page: packChecks.page,
      outcome: packChecks.outcome,
      summary: packChecks.summary,
      checkedAt: packChecks.checkedAt,
    })
    .from(packChecks)
    .where(and(sites ? inArray(packChecks.site, sites) : undefined, ne(packChecks.outcome, "not-checked")))
    .orderBy(asc(packChecks.site), asc(packChecks.page), desc(packChecks.checkedAt));
}

/** What is new tonight, compared with each step's last result. */
export function alertsFor(results: PageCheck[], previous: Latest[], names: Map<string, string>): CheckAlert[] {
  const before = new Map(previous.map((p) => [`${p.site}/${p.page}`, p]));
  const alerts: CheckAlert[] = [];
  for (const r of results) {
    if (r.outcome === "not-checked") continue;
    const last = before.get(`${r.site}/${r.page}`);
    const base = { site: r.site, siteName: names.get(r.site) ?? r.site, page: r.page, pageName: r.pageName, outcome: r.outcome, summary: r.summary };
    if (r.outcome !== "same") {
      if (!last || last.outcome !== r.outcome || last.summary !== r.summary) alerts.push({ ...base, kind: "new" });
    } else if (last && last.outcome !== "same") {
      alerts.push({ ...base, kind: "fixed" });
    }
  }
  return alerts;
}

const NEXT_STEP: Partial<Record<CheckOutcome, string>> = {
  major: "The extension now refuses to fill this step. Open it with the recorder (guide 16), update the pack's rules and baseline, and publish a new pack version (npm run packs:sync).",
  "not-recognised": "The extension no longer recognises this step. Open it, update the step's match (address, heading or selector) in the pack, and publish a new pack version.",
  minor: "The extension still fills the rest of this step. Look at the boxes named, and update the pack when it's convenient.",
  "signed-out": "Not a change on the platform: the checker's session ended. Run npm run packs:check -- --sign-in on the checker's machine and sign in with the test account.",
  unreachable: "Not a change on the platform: the address didn't load. If it happens again tomorrow, open it by hand.",
};

function alertEmail(alerts: CheckAlert[], report: PackCheckReport) {
  const one = alerts.length === 1 ? alerts[0]! : null;
  const subject = one
    ? one.kind === "fixed"
      ? `${one.siteName}: the ${one.pageName} step fills again`
      : one.outcome === "signed-out"
        ? `Nightly checks: sign in to ${one.siteName} again`
        : one.outcome === "unreachable"
          ? `Nightly checks: ${one.siteName} didn't load`
          : `${one.siteName} changed its form: the ${one.pageName} step`
    : `Nightly checks: ${alerts.length} changes on the platforms`;
  const lines = alerts.map((a) =>
    a.kind === "fixed"
      ? `${a.siteName}, ${a.pageName} step: works again. ${a.summary}`
      : `${a.siteName}, ${a.pageName} step (${a.outcome}): ${a.summary}\n${NEXT_STEP[a.outcome] ?? ""}`.trim(),
  );
  return {
    kind: "pack_check" as const,
    to: env.TEAM_ALERT_EMAIL!,
    subject,
    text: [
      "Tonight's check of the platforms' forms found something new.",
      ...lines,
      `Checked ${report.startedAt.slice(0, 16).replace("T", " ")} UTC with ${report.browser}. A step that stays the same isn't emailed again.`,
    ].join("\n\n"),
  };
}

export async function saveChecks(report: PackCheckReport): Promise<{ saved: number; alerts: CheckAlert[]; emailed: boolean }> {
  const sites = [...new Set(report.results.map((r) => r.site))];
  const known = await db.select({ id: sitePacks.id, name: sitePacks.name }).from(sitePacks).where(inArray(sitePacks.id, sites));
  const names = new Map(known.map((k) => [k.id, k.name]));
  const unknown = sites.filter((s) => !names.has(s));
  if (unknown.length) throw errors.businessRule("unknown_site", `No site pack "${unknown[0]}".`);

  const previous = await latestBySite(sites);
  const alerts = alertsFor(report.results, previous, names);

  const runId = newId("pcr");
  const checkedAt = new Date(report.startedAt);
  await db.insert(packChecks).values(
    report.results.map((r) => ({
      id: newId("pck"),
      runId,
      site: r.site,
      packVersion: r.version,
      page: r.page,
      pageName: r.pageName,
      outcome: r.outcome,
      summary: r.summary,
      problems: r.problems,
      url: r.url,
      browser: report.browser,
      checkedAt,
    })),
  );

  let emailed = false;
  if (alerts.length && env.TEAM_ALERT_EMAIL) {
    await sendEmail(alertEmail(alerts, report));
    emailed = true;
  } else if (alerts.length) {
    console.warn(`[pack-checks] ${alerts.length} new result(s), but TEAM_ALERT_EMAIL isn't set: nobody was emailed.`);
  }
  return { saved: report.results.length, alerts, emailed };
}

export type FormOutcome = "same" | "minor" | "major" | "not-recognised";
export type PlatformCheck = {
  at: Date;
  /** The worst step: major or not-recognised before minor before same. */
  outcome: FormOutcome;
  /** Steps that aren't "same", with what changed. */
  changed: Array<{ page: string; name: string; outcome: FormOutcome; summary: string; since: Date }>;
};

const RANK: Record<FormOutcome, number> = { same: 0, minor: 1, "not-recognised": 2, major: 3 };

/**
 * Each platform's latest form check, for the Sync page. Only what says
 * something about the platform (same, minor, major, not-recognised): a night
 * the checker was signed out just leaves the last real result in place.
 */
export async function platformChecks(): Promise<Map<string, PlatformCheck>> {
  const rows = await db
    .selectDistinctOn([packChecks.site, packChecks.page], {
      site: packChecks.site,
      page: packChecks.page,
      pageName: packChecks.pageName,
      outcome: packChecks.outcome,
      summary: packChecks.summary,
      checkedAt: packChecks.checkedAt,
    })
    .from(packChecks)
    .where(inArray(packChecks.outcome, FORM_OUTCOMES as CheckOutcome[]))
    .orderBy(asc(packChecks.site), asc(packChecks.page), desc(packChecks.checkedAt));

  const out = new Map<string, PlatformCheck>();
  for (const r of rows) {
    const outcome = r.outcome as FormOutcome;
    const entry = out.get(r.site) ?? { at: r.checkedAt, outcome: "same" as FormOutcome, changed: [] };
    if (r.checkedAt > entry.at) entry.at = r.checkedAt;
    if (RANK[outcome] > RANK[entry.outcome]) entry.outcome = outcome;
    if (outcome !== "same") entry.changed.push({ page: r.page, name: r.pageName, outcome, summary: r.summary, since: await sinceWhen(r.site, r.page, outcome, r.checkedAt) });
    out.set(r.site, entry);
  }
  return out;
}

/** When a step's current outcome began: the oldest result in its latest unbroken run of that outcome. */
async function sinceWhen(site: string, page: string, outcome: string, latest: Date): Promise<Date> {
  const history = await db
    .select({ outcome: packChecks.outcome, checkedAt: packChecks.checkedAt })
    .from(packChecks)
    .where(and(eq(packChecks.site, site), eq(packChecks.page, page), inArray(packChecks.outcome, FORM_OUTCOMES as CheckOutcome[])))
    .orderBy(desc(packChecks.checkedAt))
    .limit(400);
  let since = latest;
  for (const h of history) {
    if (h.checkedAt > latest) continue;
    if (h.outcome !== outcome) break;
    since = h.checkedAt;
  }
  return since;
}
