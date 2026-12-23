/**
 * Nightly checks: has a platform changed its create-event form?
 *
 * Every night a script (extension/scripts/check-packs.ts) opens each step of
 * each platform's form in a real Chrome, signed in with a test account, and
 * fills it from a sample event with the extension's own engine, exactly as an
 * organiser's browser would, but it never saves or publishes anything. What it
 * saw is judged here, and the results are sent to the API (POST /pack-checks),
 * which warns the team and shows the result on the Sync page.
 *
 * Outcomes, one per step:
 *   same            every box took the sample event, nothing changed
 *   minor           a box was missing or didn't take its value, or the step has
 *                   a few controls more or fewer: the extension still fills it
 *   major           a box changed its label or kind: the extension refuses to
 *                   fill this step until the pack is updated
 *   not-recognised  the step's address opened something that doesn't look like
 *                   the step (its heading or address changed): the extension
 *                   won't recognise it either
 *   signed-out      the platform asked the checker to sign in: the test
 *                   account's session ended (our problem, not the platform's)
 *   unreachable     the address didn't load (network, platform down)
 *   not-checked     the checker can't open this step (it needs a draft event)
 *
 * The first four say something about the platform; the last three about the
 * checker. Organisers only ever see the first four (the Sync page).
 */
import { z } from "zod";
import { hostMatches } from "./hosts.ts";
import type { FillReport } from "./report.ts";
import type { PackPage, SitePack } from "./schema.ts";

export const CHECK_OUTCOMES = ["same", "minor", "major", "not-recognised", "signed-out", "unreachable", "not-checked"] as const;
export type CheckOutcome = (typeof CHECK_OUTCOMES)[number];

/** Outcomes that say the platform's form changed: worth a warning to the team. */
export const FORM_OUTCOMES: readonly CheckOutcome[] = ["same", "minor", "major", "not-recognised"];
/** Outcomes that are the checker's own trouble (a session, the network). */
export const CHECKER_OUTCOMES: readonly CheckOutcome[] = ["signed-out", "unreachable", "not-checked"];
/** The extension won't fill this step any more: the pack must be fixed. */
export const BROKEN_OUTCOMES: readonly CheckOutcome[] = ["major", "not-recognised"];

/** Fill-report reasons that come from the sample event, not from the platform: never a problem in a check. */
const SAMPLE_REASONS = new Set(["file-unavailable", "no-value", "unmapped-value"]);

export const checkProblemSchema = z.object({
  field: z.string().max(80),
  label: z.string().max(200),
  /** A fill-report reason ("not-found", "changed"...). */
  reason: z.string().max(40),
});
export type CheckProblem = z.infer<typeof checkProblemSchema>;

/** One step of one platform, as the checker found it. */
export const pageCheckSchema = z.object({
  site: z.string().min(1).max(40),
  /** The pack version that was checked. */
  version: z.string().max(40),
  page: z.string().min(1).max(40),
  pageName: z.string().max(100),
  outcome: z.enum(CHECK_OUTCOMES),
  /** One sentence for people. */
  summary: z.string().max(500),
  problems: z.array(checkProblemSchema).max(100),
  /** Where the checker ended up (after any redirect). */
  url: z.string().max(2000).nullable(),
});
export type PageCheck = z.infer<typeof pageCheckSchema>;

/** One night's run: POST /pack-checks. */
export const packCheckReportSchema = z.object({
  startedAt: z.iso.datetime(),
  finishedAt: z.iso.datetime(),
  /** Chrome's version, e.g. "Chrome/131.0.6778.86": a change in Chrome can look like a change in a platform. */
  browser: z.string().max(200),
  results: z.array(pageCheckSchema).min(1).max(300),
});
export type PackCheckReport = z.infer<typeof packCheckReportSchema>;

/** What the browser saw after opening a step's address (extension/src/checks/page-check.ts). */
export type PageVisit = {
  /** The id of the step the engine recognised, or null. */
  detected: string | null;
  url: string;
  heading: string | null;
};

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The address the checker opens for a step, or null when it can't (no address, or it needs a draft it doesn't have). */
export function checkAddress(pack: SitePack, pageId: string, draft?: string | null): string | null {
  const address = pack.checks?.pages[pageId] ?? (pack.pages[0]?.id === pageId && !pack.checks ? pack.startUrl : undefined);
  if (!address) return null;
  if (address.includes("{{draft}}")) return draft ? address.replaceAll("{{draft}}", encodeURIComponent(draft)) : null;
  return address;
}

/**
 * The page didn't turn out to be the step: either the platform sent the
 * checker to sign in, or the step looks different now.
 */
export function judgeVisit(pack: SitePack, page: PackPage, visit: PageVisit): Omit<PageCheck, "site" | "version" | "page" | "pageName" | "url"> | null {
  if (visit.detected === page.id) return null;
  let url: URL | null = null;
  try {
    url = new URL(visit.url);
  } catch {
    url = null;
  }
  const offSite = !url || !pack.hosts.some((h) => hostMatches(h, url!.hostname));
  if (offSite || /(log-?in|sign-?in|signin|auth)/i.test(url!.pathname)) {
    return {
      outcome: "signed-out",
      summary: `${pack.name} asked to sign in. Sign the checker's browser in again (npm run packs:check -- --sign-in).`,
      problems: [],
    };
  }
  const other = visit.detected ? pack.pages.find((p) => p.id === visit.detected) : null;
  return {
    outcome: "not-recognised",
    summary: other
      ? `The address of the "${page.name}" step now shows the "${other.name}" step.`
      : `The "${page.name}" step no longer looks the way Iventis recognises it${visit.heading ? ` (its heading is now "${visit.heading}")` : ""}.`,
    problems: [],
  };
}

/** Turn the fill report of a sample fill into the step's outcome. */
export function judgeFill(report: FillReport): Omit<PageCheck, "site" | "version" | "page" | "pageName" | "url"> {
  const problems = report.check.filter((c) => !SAMPLE_REASONS.has(c.reason)).map(({ field, label, reason }) => ({ field, label, reason }));
  if (report.drift === "major") return { outcome: "major", summary: report.driftSummary, problems };
  if (report.drift === "minor") return { outcome: "minor", summary: report.driftSummary, problems };
  if (problems.length > 0) {
    const names = problems.slice(0, 3).map((p) => `"${p.label}"`).join(", ");
    return {
      outcome: "minor",
      summary: `${plural(problems.length, "box", "boxes")} didn't take the sample event: ${names}${problems.length > 3 ? "…" : ""}.`,
      problems,
    };
  }
  return { outcome: "same", summary: `Every box took the sample event (${plural(report.filled.length, "box", "boxes")} filled).`, problems: [] };
}
