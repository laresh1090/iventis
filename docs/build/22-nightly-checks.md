# 22. Nightly checks of the platforms' forms

**Goal:** find out that a platform changed its create-event form **before an organiser does**. Every night a script opens each step of each platform's form in a real Chrome, signed in with a test account. It fills the step from a sample event with the extension's own engine, never saves anything, and sends what it found to the API. The API keeps the result and shows it on the Sync page. It emails the team when something is new.

What people see:

- **The team** gets an email the night a step changes ("Eventbrite changed its form: the Add tickets step"). It says what changed and what to do. A problem that stays the same is **not** emailed again every night. When the step works again, one more email says so.
- **Organisers** see, on each platform card of the Sync page, "Eventbrite's form checked 6 h ago: unchanged". When a step changed, they see a gold notice: "The extension won't fill the Tickets step until Iventis is updated for it. Fill that step yourself for now; the other steps are filled as usual."

**How it works, in one picture:**

```
team machine, 02:00 (Task Scheduler / cron)
  npm run packs:check
      │  GET  /api/v1/pack-checks/packs      (X-Check-Token)  ──▶ the packs the extension is served
      │  esbuild bundles extension/src/checks/entry.ts         (the extension's real engine)
      │  Chrome (puppeteer-core, its own profile, signed in with TEST accounts)
      │    one tab per platform, its steps in order:
      │      open the step's address (pack.checks.pages)
      │      in the page: wait for the step → let it settle → fillPage(sample event, no picture)
      │      judge: same / minor / major / not-recognised / signed-out / unreachable / not-checked
      │    close the tab without saving
      │  POST /api/v1/pack-checks            (X-Check-Token)
      ▼
API: save in pack_checks ─▶ compare with each step's last result ─▶ email TEAM_ALERT_EMAIL if new
                         └▶ Sync page: each platform's latest check
```

**Why a real fill and not only the fingerprint.** The extension already compares a step with the pack's baseline (guide 15, drift). But many boxes are folded away: every box on Eventbrite's "Build event page" sits in a section that opens only when clicked (`later` in the baseline), so a plain fingerprint of that page checks almost nothing. `fillPage` opens the sections, checks each box as it reaches it (`checkLaterBox`), and puts the value in. So the check sees exactly what an organiser's browser would see. Typing into the form is harmless because nothing is saved: the engine never presses a platform's save, continue or publish button, and the checker closes the tab with "leave without saving". (Last session we confirmed that Eventbrite does not auto-save that form: after leaving, the account still had no events.)

**Why no picture is given.** The engine finds the upload box first and only then asks for the file (guide 21). The checker's file loader always answers "no file", so the box is reported `file-unavailable`. That proves the box is there, and nothing is uploaded to the platform.

**Time:** one day, plus signing the checker in to each platform once.

**Before you start:** guides 15 to 21 are done. Google Chrome is installed on the machine that runs the checks.

**Decisions:** D-74 (new). Platforms' forms are checked nightly by our own script with the extension's engine and test accounts, never with an organiser's account. Results are shared by all workspaces, because a platform's form is the same for everyone.

---

## Part A: the shared part (packages/site-pack)

### A1. Where each step is opened: `checks` in the pack

A pack must say where the checker opens each step. Most steps have a fixed address (Eventbrite's create page). Some exist only inside a saved event (Eventbrite's tickets page is `/manage/events/<id>/tickets`). Those name the event with `{{draft}}`. The checker puts in the id of a **draft event kept on the test account**, or skips the step when there is none.

In `packages/site-pack/src/schema.ts`, add this to `sitePackSchema`'s object, after `drift`:

```ts
// packages/site-pack/src/schema.ts (part)
    /**
     * Where the nightly checks (extension/scripts/check-packs.ts) open each step,
     * by page id. A step that only exists inside a saved event names it with
     * {{draft}}: the checker puts in the id of a draft kept on the test account
     * (CHECKS_DRAFTS), or leaves the step unchecked when there is none.
     * Left out: the checker opens startUrl for the first step only.
     */
    checks: z.object({ pages: z.record(z.string(), z.string().min(1)) }).optional(),
```

And in its `superRefine`, before the `if (pack.attendees)` check, refuse an unknown step or an address on another website:

```ts
// packages/site-pack/src/schema.ts (part)
    for (const [id, address] of Object.entries(pack.checks?.pages ?? {})) {
      if (!pageIds.has(id)) ctx.addIssue({ code: "custom", path: ["checks", "pages", id], message: `No page "${id}".` });
      let host: string | null = null;
      try {
        host = new URL(address.replace("{{draft}}", "1")).hostname;
      } catch {
        host = null;
      }
      if (!host || !pack.hosts.some((h) => hostMatches(h, host))) {
        ctx.addIssue({ code: "custom", path: ["checks", "pages", id], message: "This address is not on one of the pack's hosts." });
      }
    }
```

Then give both packs their addresses, and **bump their versions** (a pack changes, so its version changes):

`backend/site-packs/practice.json` (version `2026-12-23.2`), at the end:

```json
  "checks": {
    "pages": {
      "basics": "http://127.0.0.1:4600/create/basics",
      "when": "http://127.0.0.1:4600/create/when",
      "details": "http://127.0.0.1:4600/create/details",
      "tickets": "http://127.0.0.1:4600/create/tickets"
    }
  }
```

`backend/site-packs/eventbrite.json` (version `2026-12-23.4`), at the end:

```json
  "checks": {
    "pages": {
      "build": "https://www.eventbrite.com/manage/events/create",
      "tickets": "https://www.eventbrite.com/manage/events/{{draft}}/tickets",
      "publish": "https://www.eventbrite.com/manage/events/{{draft}}/preview_publish"
    }
  }
```

Load them into the database:

```bash
npm run packs:sync
# ✓ eventbrite.json  eventbrite 2026-12-23.4
# ✓ practice.json  practice 2026-12-23.2
```

### A2. Results and judging: `src/checks.ts`

One new file holds everything both sides agree on:

- the seven outcomes and what each means;
- the format of one night's report, which the API validates;
- `checkAddress`, which works out the address to open;
- `judgeVisit`: the page wasn't the step. Was the checker sent to sign in, or does the step look different now?
- `judgeFill`, which turns a fill report into an outcome.

Read the comment at the top: it is the definition of each outcome.

```ts
// packages/site-pack/src/checks.ts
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
```

Two rules in `judgeFill` matter:

- **Reasons that come from the sample event are never problems.** `file-unavailable` (no picture on purpose), `no-value` and `unmapped-value` (the sample has no value, or the platform has no option for it) say something about our sample, not the platform.
- **`optional-missing` is not a problem either.** Rules are marked optional because the box comes and goes by design.

Export it from `src/index.ts`:

```ts
export * from "./checks.ts";
```

### A3. Tests

```ts
// packages/site-pack/tests/checks.test.ts
/**
 * Nightly checks: where a step is opened, and how what the checker saw
 * becomes an outcome (src/checks.ts).
 */
import { describe, expect, it } from "vitest";
import { checkAddress, judgeFill, judgeVisit, packCheckReportSchema, sitePackSchema, type FillReport, type SitePackInput } from "../src/index.ts";

const input: SitePackInput = {
  schema: 1,
  id: "practice",
  name: "Practice platform",
  version: "2026-12-23.1",
  status: "published",
  hosts: ["127.0.0.1", "*.example.test"],
  startUrl: "http://127.0.0.1:4600/create/basics",
  pages: [
    { id: "basics", name: "Basic info", match: { heading: "^Basic info$" } },
    { id: "tickets", name: "Tickets", match: { heading: "^Tickets$" } },
  ],
  fields: [{ field: "title", label: "Event title", page: "basics", source: "event.title", kind: "text", find: { label: "^Event title" } }],
  success: { match: { url: "^/events/\\d+$" } },
};
const plain = sitePackSchema.parse(input);
const withChecks = sitePackSchema.parse({
  ...input,
  checks: { pages: { basics: "http://127.0.0.1:4600/create/basics", tickets: "http://127.0.0.1:4600/manage/{{draft}}/tickets" } },
});

const report = (change: Partial<FillReport> = {}): FillReport => ({
  pageId: "basics",
  pageName: "Basic info",
  packVersion: "2026-12-23.1",
  at: "2026-12-23T02:00:00.000Z",
  drift: "none",
  driftSummary: "This step looks the same as when it was recorded.",
  filled: [{ field: "title", label: "Event title", value: "Afrobeats Unplugged" }],
  check: [],
  skipped: [],
  ...change,
});

describe("the checks block in a pack", () => {
  it("refuses an unknown step or an address off the pack's hosts", () => {
    const bad = (pages: Record<string, string>) => sitePackSchema.safeParse({ ...input, checks: { pages } });
    expect(bad({ nope: "http://127.0.0.1:4600/x" }).error?.issues[0]?.message).toBe('No page "nope".');
    expect(bad({ basics: "https://elsewhere.test/create" }).error?.issues[0]?.path).toEqual(["checks", "pages", "basics"]);
    expect(bad({ tickets: "http://www.example.test/manage/{{draft}}/tickets" }).success).toBe(true);
  });

  it("opens startUrl for the first step when the pack names no addresses", () => {
    expect(checkAddress(plain, "basics")).toBe("http://127.0.0.1:4600/create/basics");
    expect(checkAddress(plain, "tickets")).toBeNull();
  });

  it("puts the draft's id in, and leaves a draft step unchecked without one", () => {
    expect(checkAddress(withChecks, "tickets", "98765")).toBe("http://127.0.0.1:4600/manage/98765/tickets");
    expect(checkAddress(withChecks, "tickets")).toBeNull();
    expect(checkAddress(withChecks, "basics")).toBe("http://127.0.0.1:4600/create/basics");
  });
});

describe("judging what the checker saw", () => {
  const basics = plain.pages[0]!;

  it("passes a recognised step on to the fill", () => {
    expect(judgeVisit(plain, basics, { detected: "basics", url: "http://127.0.0.1:4600/create/basics", heading: "Basic info" })).toBeNull();
  });

  it("tells a sign-in page from a changed step", () => {
    expect(judgeVisit(plain, basics, { detected: null, url: "https://login.other.test/", heading: "Log in" })?.outcome).toBe("signed-out");
    expect(judgeVisit(plain, basics, { detected: null, url: "http://127.0.0.1:4600/signin?next=/create", heading: null })?.outcome).toBe("signed-out");
    const changed = judgeVisit(plain, basics, { detected: null, url: "http://127.0.0.1:4600/create/basics", heading: "Tell us about your event" });
    expect(changed).toMatchObject({ outcome: "not-recognised" });
    expect(changed?.summary).toContain('"Tell us about your event"');
    expect(judgeVisit(plain, basics, { detected: "tickets", url: "http://127.0.0.1:4600/create/basics", heading: "Tickets" })?.summary).toBe(
      'The address of the "Basic info" step now shows the "Tickets" step.',
    );
  });

  it("calls a clean fill the same", () => {
    expect(judgeFill(report())).toEqual({ outcome: "same", summary: "Every box took the sample event (1 box filled).", problems: [] });
  });

  it("doesn't count what comes from the sample event (no picture given, a value the platform has no option for)", () => {
    const result = judgeFill(
      report({ check: [{ field: "cover", label: "Event image", reason: "file-unavailable" }, { field: "category", label: "Category", reason: "unmapped-value" }] }),
    );
    expect(result.outcome).toBe("same");
  });

  it("calls a box that's gone or refused minor, and a changed box major", () => {
    const minor = judgeFill(report({ check: [{ field: "title", label: "Event title", reason: "not-found" }] }));
    expect(minor).toMatchObject({ outcome: "minor", problems: [{ field: "title", reason: "not-found" }] });
    expect(minor.summary).toBe('1 box didn\'t take the sample event: "Event title".');
    const major = judgeFill(
      report({ drift: "major", driftSummary: 'The box that was "Event title" is now "Name".', check: [{ field: "title", label: "Event title", reason: "changed" }] }),
    );
    expect(major).toMatchObject({ outcome: "major", summary: 'The box that was "Event title" is now "Name".' });
  });

  it("validates a night's report", () => {
    const night = {
      startedAt: "2026-12-23T02:00:00.000Z",
      finishedAt: "2026-12-23T02:03:00.000Z",
      browser: "Chrome/143.0.0.0",
      results: [{ site: "practice", version: "2026-12-23.1", page: "basics", pageName: "Basic info", outcome: "same", summary: "ok", problems: [], url: null }],
    };
    expect(packCheckReportSchema.safeParse(night).success).toBe(true);
    expect(packCheckReportSchema.safeParse({ ...night, results: [] }).success).toBe(false);
    expect(packCheckReportSchema.safeParse({ ...night, results: [{ ...night.results[0], outcome: "fine" }] }).success).toBe(false);
  });
});
```

```bash
cd packages/site-pack && npx vitest run     # 42 passed
```

---

## Part B: the page side (extension/src/checks)

These files are **not part of the extension** the organiser installs. The build (`scripts/build.mjs`) never bundles them. They reuse the extension's engine, so the check and the real extension can never disagree.

### B1. The sample event

A believable real event, never "Test event" (our rule for anything typed into a real platform). It is chosen so that every rule in every pack has something to do:

| Choice | Why |
|---|---|
| in person, with venue, address, city | the venue and location boxes are filled |
| category `concert` | the only category both packs map (Eventbrite: "Music") |
| a paid ticket in **GBP** | Eventbrite's price box only takes the currencies its rule lists; NGN isn't one, so a naira ticket would skip it |
| a cover address | the picture box is looked for (the file is never given) |
| 45 days ahead | date pickers refuse past dates |

```ts
// extension/src/checks/sample.ts
/**
 * The sample event the nightly checks fill every platform's form with.
 *
 * It is a believable real-world event (never "Test event"), and it is chosen
 * so that every rule in a pack has something to do:
 *   - in person, so the venue and address boxes are filled
 *   - a concert, the one category every pack maps (Eventbrite: "Music")
 *   - a paid ticket in pounds, a currency Eventbrite takes, so the price box is filled
 *   - a cover address, so the picture box is looked for (the checker never gives the file)
 * The date is always 45 days ahead, so date pickers that refuse the past take it.
 */
import type { ListingSource } from "@iventis/site-pack";

const day = (d: Date) => d.toISOString().slice(0, 10);

export function sampleSource(platform: string, appUrl: string, now = new Date()): ListingSource {
  const app = appUrl.replace(/\/$/, "");
  const date = day(new Date(now.getTime() + 45 * 24 * 60 * 60 * 1000));
  const description = [
    "Afrobeats Unplugged brings the songs that filled Lagos dance floors to a seated room in Camden, rearranged for a nine-piece band with strings and horns.",
    "Doors open at 7pm. The band plays two sets with a short interval. The bar and kitchen stay open all night.",
    "Over 18s only. Seats are unreserved, so come early for the front tables.",
  ];
  return {
    platform,
    event: {
      id: "evt_samplenightlycheck0",
      title: "Afrobeats Unplugged: Live at the Jazz Cafe",
      summary: "An evening of Afrobeats classics reworked for a live band, strings and horns, in the heart of Camden.",
      description: description.join("\n\n"),
      descriptionHtml: description.map((p) => `<p>${p}</p>`).join(""),
      category: "concert",
      format: "in_person",
      tags: ["afrobeats", "live music", "camden"],
      timezone: "Europe/London",
      startDate: date,
      startTime: "19:00",
      endDate: date,
      endTime: "22:30",
      startsAt: `${date}T19:00:00.000Z`,
      endsAt: `${date}T22:30:00.000Z`,
      venueName: "The Jazz Cafe",
      address: "5 Parkway",
      city: "London",
      online: false,
      coverUrl: `${app}/covers/festival-phones`,
      pageUrl: `${app}/e/afrobeats-unplugged-jazz-cafe?src=${platform}`,
      currency: "GBP",
      isFree: false,
      capacity: 250,
    },
    organiser: { name: "Lagos to London Live", workspace: "Lagos to London Live" },
    tickets: [
      {
        name: "General admission",
        price: 28,
        priceMinor: 2800,
        free: false,
        currency: "GBP",
        capacity: 250,
        salesStartDate: null,
        salesStartTime: null,
        salesEndDate: null,
        salesEndTime: null,
      },
    ],
    agenda: [
      { time: "19:00", title: "Doors and DJ set" },
      { time: "20:00", title: "First set" },
      { time: "21:15", title: "Second set" },
    ],
    speakers: [],
  };
}
```

### B2. Checking one step

```ts
// extension/src/checks/page-check.ts
/**
 * One step of the nightly checks, run inside the platform's page by the
 * checker (scripts/check-packs.ts), which injects this code with Chrome's
 * DevTools protocol. It is the extension's own engine, so the check sees the
 * form exactly as an organiser's browser would:
 *
 *   1. wait for the step to be recognised (detectPage), as the side panel does
 *   2. wait for the page to settle (platforms draw their forms in pieces)
 *   3. fill it from the sample event with fillPage, which first compares the
 *      step with the pack's baseline and checks each folded-away box as it
 *      opens it. No picture is given: the picture box is found, then reported
 *      "file-unavailable", so nothing is uploaded.
 *
 * Nothing is ever saved: fillPage never presses a platform's save, continue or
 * publish button, and the checker closes the tab without leaving it.
 */
import type { FillReport, ListingSource, PageVisit, SitePack } from "@iventis/site-pack";
import { detectPage } from "../engine/detect.ts";
import { controls, mainHeading, waitFor } from "../engine/dom.ts";
import { fillPage } from "../engine/fill.ts";

export type PageCheckResult = { visit: PageVisit; report: FillReport | null };

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Waits until the number of controls on the page stops changing for `quietMs` (at most `maxMs`). */
export async function settle(doc: Document, quietMs = 1500, maxMs = 10_000): Promise<void> {
  const until = Date.now() + maxMs;
  let count = controls(doc).length;
  let still = Date.now();
  while (Date.now() < until) {
    await pause(250);
    const now = controls(doc).length;
    if (now !== count) {
      count = now;
      still = Date.now();
    } else if (Date.now() - still >= quietMs) {
      return;
    }
  }
}

export async function checkPage(
  doc: Document,
  pack: SitePack,
  pageId: string,
  source: ListingSource,
  options: { waitMs?: number; quietMs?: number } = {},
): Promise<PageCheckResult> {
  const here = () => detectPage(doc, new URL(doc.location.href), pack);
  const page = await waitFor(() => {
    const found = here();
    return found?.id === pageId ? found : null;
  }, options.waitMs ?? 20_000);
  const visit = (): PageVisit => ({ detected: page?.id ?? here()?.id ?? null, url: doc.location.href, heading: mainHeading(doc) });
  if (!page) return { visit: visit(), report: null };
  await settle(doc, options.quietMs);
  const report = await fillPage(doc, pack, page, source, undefined, async () => null);
  return { visit: visit(), report };
}
```

Why `settle`: platforms draw their forms in pieces. On Eventbrite the step is recognised (its `EventOverviewSection` exists) a moment before all its boxes are there. Filling at that moment would report boxes as missing. Waiting until the number of controls stops changing for 1.5 seconds is what a person does naturally before pressing "Fill".

### B3. The injected script

```ts
// extension/src/checks/entry.ts
/**
 * The script the checker injects into each platform page (bundled by
 * scripts/check-packs.ts with esbuild, never part of the extension itself).
 * It only adds one function to the page; the checker calls it.
 */
import type { ListingSource, SitePack } from "@iventis/site-pack";
import { checkPage, type PageCheckResult } from "./page-check.ts";

declare global {
  interface Window {
    __iventisCheckPage?: (pack: SitePack, pageId: string, source: ListingSource) => Promise<PageCheckResult>;
  }
}

window.__iventisCheckPage = (pack, pageId, source) => checkPage(document, pack, pageId, source);
```

### B4. Tests

The `@vitest-environment-options` line on top makes jsdom's address `http://127.0.0.1:4600/`, the practice platform's. Without it, `judgeVisit` sees `localhost`, which isn't one of the practice pack's hosts, and calls it a sign-in redirect.

```ts
// extension/tests/checks.test.ts
// @vitest-environment-options {"url":"http://127.0.0.1:4600/"}
/**
 * The nightly checks' page code (src/checks): the practice platform's
 * Tickets step built in jsdom, checked with the real practice pack and the
 * sample event, the way scripts/check-packs.ts runs it in Chrome.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { judgeFill, judgeVisit, listingSourceSchema, sitePackSchema, type SitePack } from "@iventis/site-pack";
import { beforeEach, describe, expect, it } from "vitest";
import { checkPage } from "../src/checks/page-check.ts";
import { sampleSource } from "../src/checks/sample.ts";

const pack: SitePack = sitePackSchema.parse(
  JSON.parse(readFileSync(resolve(import.meta.dirname, "../../backend/site-packs/practice.json"), "utf8")),
);
const tickets = pack.pages.find((p) => p.id === "tickets")!;
const source = sampleSource("practice", "http://localhost:3000", new Date("2026-12-23T02:00:00Z"));
const fast = { waitMs: 300, quietMs: 200 };

function ticketsStep(nameLabel = "Ticket name", heading = "Tickets") {
  history.replaceState(null, "", "/create/tickets");
  document.body.innerHTML = `<h1>${heading}</h1><form>
    <label for="d1">${nameLabel}</label><input id="d1" type="text">
    <label for="d2">Price (₦)</label><input id="d2" type="number">
    <label for="d3">Quantity</label><input id="d3" type="number">
    <label><input type="checkbox"> Free ticket</label></form>`;
}

beforeEach(() => {
  document.body.innerHTML = "";
});

describe("the sample event", () => {
  it("is a valid listing source, 45 days ahead, with every part a pack can fill", () => {
    expect(listingSourceSchema.safeParse(source).success).toBe(true);
    expect(source.event.startDate).toBe("2027-02-06");
    expect(source.event.title).not.toMatch(/test/i);
    expect(source.tickets[0]).toMatchObject({ free: false, currency: "GBP" });
    expect(source.event.coverUrl).toBe("http://localhost:3000/covers/festival-phones");
  });
});

describe("checking one step", () => {
  it("fills an unchanged step from the sample event: same", async () => {
    ticketsStep();
    const { visit, report } = await checkPage(document, pack, "tickets", source, fast);
    expect(visit.detected).toBe("tickets");
    expect(judgeVisit(pack, tickets, visit)).toBeNull();
    expect(report?.filled.map((f) => f.field)).toEqual(["ticket-name", "price", "quantity", "free"]);
    expect(judgeFill(report!).outcome).toBe("same");
    expect((document.getElementById("d1") as HTMLInputElement).value).toBe("General admission");
  });

  it("stops at a box whose label changed: major", async () => {
    ticketsStep("Ticket name shown on receipts");
    const { report } = await checkPage(document, pack, "tickets", source, fast);
    const result = judgeFill(report!);
    expect(result.outcome).toBe("major");
    expect(result.summary).toBe('The box that was "Ticket name" is now "Ticket name shown on receipts".');
    expect((document.getElementById("d2") as HTMLInputElement).value).toBe(""); // nothing filled
  });

  it("calls a box it can no longer find minor, and fills the rest", async () => {
    ticketsStep("Name this ticket type");
    const { report } = await checkPage(document, pack, "tickets", source, fast);
    const result = judgeFill(report!);
    expect(result.outcome).toBe("minor");
    expect(result.summary).toBe("1 box we fill is no longer on this step.");
    expect((document.getElementById("d2") as HTMLInputElement).value).toBe("28");
  });

  it("reports a step it can't recognise any more", async () => {
    ticketsStep("Ticket name", "Add your tickets");
    const { visit, report } = await checkPage(document, pack, "tickets", source, fast);
    expect(report).toBeNull();
    expect(judgeVisit(pack, tickets, visit)).toMatchObject({ outcome: "not-recognised" });
    expect(judgeVisit(pack, tickets, visit)?.summary).toContain('"Add your tickets"');
  });
});
```

Note the two tests about a label. The practice pack finds "Ticket name" by `label: "^Ticket name"`:

- A label that **still starts with "Ticket name"** but says more ("Ticket name shown on receipts") is found but different. That is a **major** change, and nothing is filled.
- A label that **no longer matches** ("Name this ticket type") means the box can't be found. That counts as **minor**: one box of four vanished, and the rest are filled.

That is the engine's existing drift rule (guide 15), not something new.

Add `scripts/**/*.ts` to `extension/tsconfig.json`'s `include`, so the checker script is type-checked too:

```json
  "include": ["src", "tests", "scripts/**/*.ts"]
```

---

## Part C: the checker script

### C1. Install puppeteer-core

`puppeteer-core` drives an installed Chrome through the DevTools protocol. Unlike `puppeteer`, it does not download its own browser.

```bash
npm install -D puppeteer-core@26.3.0 --workspace extension
```

### C2. `extension/scripts/check-packs.ts`

```ts
// extension/scripts/check-packs.ts
/**
 * The nightly checks: has a platform changed its create-event form?
 *
 * Opens each step of each platform's form in a real Chrome (its own profile,
 * signed in to the platforms with a test account), fills it from a sample
 * event with the extension's own engine (src/checks), never saves or
 * publishes, judges what it saw (@iventis/site-pack checks.ts), and sends the
 * results to the API, which saves them, shows them on the Sync page and emails
 * the team when something is new.
 *
 *   npm run packs:check                          check every platform, send the results
 *   npm run packs:check -- --only=eventbrite     one platform
 *   npm run packs:check -- --show                watch it work (a visible window)
 *   npm run packs:check -- --dry                 print the results, don't send them
 *   npm run packs:check -- --local               packs from backend/site-packs (before packs:sync); implies --dry
 *   npm run packs:check -- --sign-in             open the checker's Chrome to sign in to the platforms (once, and when told to)
 *
 * Settings (the root .env, or the environment):
 *   CHECKS_APP_URL       the Iventis app to ask for packs and send results to (default APP_URL, else http://localhost:3000)
 *   PACK_CHECK_TOKEN     the same secret as the app's PACK_CHECK_TOKEN
 *   CHECKS_CHROME_PATH   Chrome's program (default: the usual place on Windows, macOS or Linux)
 *   CHECKS_PROFILE_DIR   the checker's own Chrome profile (default ~/.iventis-checks/chrome-profile)
 *   CHECKS_SCREENS_DIR   where a screenshot of each step that isn't "same" goes (default ~/.iventis-checks/screens)
 *   CHECKS_DRAFTS        draft events kept on the test accounts, for steps that only exist inside one: "eventbrite=1234567890"
 *
 * Exit code: 0 nothing changed, 1 something to look at, 2 the checker couldn't run.
 */
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  checkAddress,
  judgeFill,
  judgeVisit,
  sitePackSchema,
  type CheckOutcome,
  type PackCheckReport,
  type PageCheck,
  type SitePack,
} from "@iventis/site-pack";
import * as esbuild from "esbuild";
import puppeteer, { type Browser, type Page } from "puppeteer-core";
import type { PageCheckResult } from "../src/checks/page-check.ts";
import { sampleSource } from "../src/checks/sample.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const flag = (name: string) => args.includes(`--${name}`);
const option = (name: string) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);

const local = flag("local");
const dry = flag("dry") || local;
const signIn = flag("sign-in");
const only = option("only");
const appUrl = (process.env.CHECKS_APP_URL || process.env.APP_URL || "http://localhost:3000").replace(/\/$/, "");
const token = process.env.PACK_CHECK_TOKEN ?? "";
const profileDir = process.env.CHECKS_PROFILE_DIR || join(homedir(), ".iventis-checks", "chrome-profile");
const screensDir = process.env.CHECKS_SCREENS_DIR || join(homedir(), ".iventis-checks", "screens");
const drafts = new Map(
  (process.env.CHECKS_DRAFTS ?? "")
    .split(",")
    .map((pair) => pair.split("=").map((s) => s.trim()))
    .filter((pair): pair is [string, string] => pair.length === 2 && !!pair[0] && !!pair[1]),
);

const NAVIGATE_MS = 45_000;
const CHECK_MS = 120_000;

function fail(message: string): never {
  console.error(`\n✗ ${message}\n`);
  process.exit(2);
}

function chromePath(): string {
  const candidates = [
    process.env.CHECKS_CHROME_PATH,
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
    join(homedir(), "AppData/Local/Google/Chrome/Application/chrome.exe"),
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium",
  ].filter((p): p is string => !!p);
  const found = candidates.find((p) => existsSync(p));
  if (!found) fail("Chrome wasn't found. Set CHECKS_CHROME_PATH to chrome.exe (or the Chrome program on macOS/Linux).");
  return found;
}

async function api(path: string, init: RequestInit = {}): Promise<Response> {
  if (!token) fail("PACK_CHECK_TOKEN isn't set. Put the same value in the app's .env and here (see docs/build/22-nightly-checks.md).");
  try {
    return await fetch(`${appUrl}/api/v1${path}`, {
      ...init,
      headers: { "content-type": "application/json", "x-check-token": token, ...(init.headers ?? {}) },
    });
  } catch {
    fail(`The Iventis app at ${appUrl} didn't answer. Is it running? (CHECKS_APP_URL)`);
  }
}

/** The packs to check: what the extension is served, or (--local) the pack files themselves. */
async function loadPacks(): Promise<SitePack[]> {
  if (local) {
    const dir = join(root, "..", "backend", "site-packs");
    const packs: SitePack[] = [];
    for (const file of (await readdir(dir)).filter((f) => f.endsWith(".json"))) {
      const parsed = sitePackSchema.safeParse(JSON.parse(await readFile(join(dir, file), "utf8")));
      if (!parsed.success) console.warn(`  ${file} isn't a valid pack: skipped`);
      else if (parsed.data.status === "published") packs.push(parsed.data);
    }
    return packs;
  }
  const res = await api("/pack-checks/packs");
  if (res.status === 404) fail(`${appUrl} has nightly checks switched off: set PACK_CHECK_TOKEN in the app's .env and restart it.`);
  if (res.status === 401) fail("The app refused the token: PACK_CHECK_TOKEN here must match the app's.");
  if (!res.ok) fail(`The app answered ${res.status} for the packs.`);
  const body = (await res.json()) as { packs: unknown[] };
  return body.packs.map((p) => sitePackSchema.parse(p));
}

/** The page code (src/checks/entry.ts) as one script, made fresh from the source each run. */
async function pageScript(): Promise<string> {
  const out = await esbuild.build({
    absWorkingDir: root,
    entryPoints: ["src/checks/entry.ts"],
    bundle: true,
    write: false,
    format: "iife",
    target: "chrome116",
    logLevel: "silent",
  });
  // esbuild keeps a helper process running for later builds; there are none, so stop it (else Node never exits).
  await esbuild.stop();
  return out.outputFiles[0]!.text;
}

function launch(visible: boolean): Promise<Browser> {
  return puppeteer.launch({
    executablePath: chromePath(),
    userDataDir: profileDir,
    headless: !visible,
    defaultViewport: visible ? null : { width: 1366, height: 900 },
    args: ["--no-first-run", "--no-default-browser-check", "--window-size=1366,900"],
  });
}

const within = <T>(ms: number, work: Promise<T>, message: string) =>
  Promise.race([work, new Promise<never>((_, reject) => setTimeout(() => reject(new Error(message)), ms))]);

/**
 * One tab per platform, its steps opened in order, as an organiser goes
 * through them: a platform may show a box only after an answer on an earlier
 * step (the practice platform's address, for an event at a venue), and keeps
 * that answer in its draft. Nothing is ever saved on the platform: the
 * checker never presses its buttons, and leaves without saving.
 */
async function openTab(browser: Browser, script: string): Promise<Page> {
  const page = await browser.newPage();
  // "Leave site? Changes you made may not be saved": yes, leave (that's the point).
  // Any other dialog: dismissed.
  page.on("dialog", (d) => void (d.type() === "beforeunload" ? d.accept() : d.dismiss()).catch(() => {}));
  // Added to every document the tab loads, so a redirect after loading doesn't lose it.
  await page.evaluateOnNewDocument(script);
  return page;
}

async function checkStep(page: Page, pack: SitePack, pageId: string): Promise<PageCheck> {
  const step = pack.pages.find((p) => p.id === pageId)!;
  const base = { site: pack.id, version: pack.version, page: step.id, pageName: step.name };
  const address = checkAddress(pack, step.id, drafts.get(pack.id));
  if (!address) {
    const needsDraft = pack.checks?.pages[step.id]?.includes("{{draft}}");
    return {
      ...base,
      outcome: "not-checked",
      summary: needsDraft
        ? `This step only exists inside a saved event: keep a draft on the test account and set CHECKS_DRAFTS=${pack.id}=<its id>.`
        : "The pack doesn't say where to open this step (checks.pages).",
      problems: [],
      url: null,
    };
  }

  try {
    try {
      const response = await page.goto(address, { waitUntil: "domcontentloaded", timeout: NAVIGATE_MS });
      if (response && response.status() >= 500) {
        return { ...base, outcome: "unreachable", summary: `${address} answered ${response.status()}.`, problems: [], url: page.url() };
      }
    } catch (err) {
      return { ...base, outcome: "unreachable", summary: `${address} didn't load: ${(err as Error).message.split("\n")[0]}`, problems: [], url: null };
    }

    const source = sampleSource(pack.id, appUrl);
    const run = () =>
      page.evaluate(
        (p, id, s) => (window as unknown as { __iventisCheckPage: (...a: unknown[]) => Promise<unknown> }).__iventisCheckPage(p, id, s),
        pack as never,
        step.id,
        source as never,
      ) as Promise<PageCheckResult>;
    let result: PageCheckResult;
    try {
      result = await within(CHECK_MS, run(), `The check didn't finish in ${CHECK_MS / 1000} seconds.`);
    } catch (err) {
      // The page navigated while being checked (a sign-in redirect, a client-side redirect): check once more where it landed.
      if (!/context was destroyed|detached|navigat/i.test((err as Error).message)) throw err;
      await page.waitForNetworkIdle({ idleTime: 1000, timeout: NAVIGATE_MS }).catch(() => {});
      result = await within(CHECK_MS, run(), `The check didn't finish in ${CHECK_MS / 1000} seconds.`);
    }

    const judged = judgeVisit(pack, step, result.visit) ?? judgeFill(result.report!);
    const check: PageCheck = { ...base, ...judged, url: result.visit.url };
    if (check.outcome !== "same") await screenshot(page, pack.id, step.id);
    return check;
  } catch (err) {
    await screenshot(page, pack.id, step.id);
    return { ...base, outcome: "unreachable", summary: (err as Error).message.split("\n")[0]!.slice(0, 400), problems: [], url: page.url() };
  }
}

async function screenshot(page: Page, site: string, step: string) {
  try {
    await mkdir(screensDir, { recursive: true });
    const file = join(screensDir, `${new Date().toISOString().slice(0, 10)}-${site}-${step}.png`);
    await page.screenshot({ path: file as `${string}.png`, fullPage: true });
    console.log(`      screenshot: ${file}`);
  } catch {
    // A screenshot is a help, never a reason to fail the check.
  }
}

const MARK: Record<CheckOutcome, string> = {
  same: "✓",
  minor: "!",
  major: "✗",
  "not-recognised": "✗",
  "signed-out": "?",
  unreachable: "?",
  "not-checked": "–",
};

async function main() {
  const packs = (await loadPacks()).filter((p) => !only || p.id === only);
  if (packs.length === 0) fail(only ? `No published pack "${only}".` : "No packs to check.");

  if (signIn) {
    const browser = await launch(true);
    const [first] = await browser.pages();
    const outside = packs.filter((p) => !p.internal);
    for (const [i, pack] of outside.entries()) {
      const tab = i === 0 && first ? first : await browser.newPage();
      await tab.goto(pack.startUrl).catch(() => {});
    }
    console.log(`\nThe checker's Chrome is open (profile ${profileDir}).`);
    console.log(`Sign in to ${outside.map((p) => p.name).join(", ") || "the platforms"} with the TEST account, then close the window.\n`);
    await new Promise<void>((resolve) => browser.on("disconnected", () => resolve()));
    return;
  }

  const script = await pageScript();
  const browser = await launch(flag("show"));
  const browserVersion = await browser.version();
  const startedAt = new Date().toISOString();
  const results: PageCheck[] = [];
  try {
    for (const pack of packs) {
      console.log(`\n${pack.name} (${pack.version})`);
      const tab = await openTab(browser, script);
      for (const step of pack.pages) {
        const check = await checkStep(tab, pack, step.id);
        results.push(check);
        console.log(`  ${MARK[check.outcome]} ${check.pageName.padEnd(22)} ${check.outcome.padEnd(15)} ${check.summary}`);
        for (const p of check.problems) console.log(`      ${p.label}: ${p.reason}`);
      }
      // Closed without "Leave site?": nothing typed is ever saved.
      await tab.close({ runBeforeUnload: false }).catch(() => {});
    }
  } finally {
    await browser.close();
  }

  const report: PackCheckReport = { startedAt, finishedAt: new Date().toISOString(), browser: browserVersion, results };
  if (dry) {
    console.log("\n(--dry: not sent)");
  } else {
    const res = await api("/pack-checks", { method: "POST", body: JSON.stringify(report) });
    if (!res.ok) fail(`The app refused the results (${res.status}): ${await res.text()}`);
    const body = (await res.json()) as { saved: number; emailed: boolean; alerts: unknown[] };
    console.log(`\nSent ${body.saved} results. ${body.alerts.length ? `${body.alerts.length} new, ${body.emailed ? "the team was emailed" : "nobody emailed (TEAM_ALERT_EMAIL isn't set)"}.` : "Nothing new."}`);
  }
  process.exitCode = results.some((r) => r.outcome !== "same" && r.outcome !== "not-checked") ? 1 : 0;
}

// Exit as soon as the work is done: a scheduled run must never hang on a leftover connection.
main()
  .then(() => process.exit(process.exitCode ?? 0))
  .catch((err) => fail((err as Error).stack ?? String(err)));
```

Things a junior should notice:

- **Its own Chrome profile** (`CHECKS_PROFILE_DIR`, default `~/.iventis-checks/chrome-profile`). It is signed in to the platforms with **test accounts only**, never a client's account. It must not be the profile you browse with: Chrome locks a profile while it is open.
- **One tab per platform, steps in order.** A platform may show a box only because of an answer on an earlier step. On the practice platform, the address box shows only for an event "At a venue", chosen on the first step. Real platforms keep that answer in their draft. Opening each step in a fresh tab would report the box as missing every night (we saw exactly that false alarm on the first run).
- **`evaluateOnNewDocument`** adds the page code to every document the tab loads, so a redirect after loading doesn't lose it. Code added this way is not blocked by the platform's Content-Security-Policy.
- **Dialogs:** "Leave site? Changes you made may not be saved" is answered *leave*, because leaving without saving is the point. Any other dialog is dismissed.
- **Screenshots** of every step that isn't "same" go to `CHECKS_SCREENS_DIR`. The email says what changed; the screenshot shows it.
- **`esbuild.stop()`** and the final `process.exit`: esbuild keeps a helper process alive for later builds. Without stopping it, Node never exits, and a scheduled run would hang. That happened on our first runs.
- **Exit codes:** 0 nothing changed, 1 something to look at, 2 the checker couldn't run. A scheduler can act on them.
- The token travels in **`X-Check-Token`**, not `Authorization: Bearer`. The API refuses Bearer tokens on every endpoint that isn't the extension's (`api/context.ts`, D-67). That rule is deliberate, and we keep it.

### C3. npm scripts

`extension/package.json`:

```json
"packs:check": "node --env-file-if-exists=../.env scripts/check-packs.ts"
```

Root `package.json`:

```json
"packs:check": "npm run packs:check --workspace extension"
```

Node 24 runs `.ts` files directly (type stripping), as the backend's scripts already do.

---

## Part D: the API

### D1. Settings

`backend/src/env.ts`, before the social login settings:

```ts
// backend/src/env.ts (part)
  // Nightly checks of the platforms' forms (extension/scripts/check-packs.ts).
  // The checker sends this in the X-Check-Token header. Empty = the
  // /pack-checks endpoints answer 404 (switched off). 32+ random characters.
  PACK_CHECK_TOKEN: z.preprocess((v) => (v === "" ? undefined : v), z.string().min(32, "must be at least 32 characters").optional()),
  // Where the checks' warnings go (a platform changed its form, the checker
  // needs signing in again). Empty = nobody is emailed; results still show on the Sync page.
  TEAM_ALERT_EMAIL: z.preprocess((v) => (v === "" ? undefined : v), z.email().optional()),
```

`.env.example` gets the same two settings plus the checker's optional ones (`CHECKS_APP_URL`, `CHECKS_CHROME_PATH`, `CHECKS_PROFILE_DIR`, `CHECKS_SCREENS_DIR`, `CHECKS_DRAFTS`). Make a token and put it in `.env`:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```

```
PACK_CHECK_TOKEN=<the value printed>
TEAM_ALERT_EMAIL=team@iventis.local
```

The app and the checker both read the root `.env` when run from this repository, so one line serves both. On a server, set the same value in the app's settings and in the checker machine's `.env`.

Other small additions:

- `backend/src/lib/id.ts`: the prefixes `"pck"` (one result) and `"pcr"` (one night's run) join `IdPrefix`.
- `backend/src/email/index.ts`: `"pack_check"` joins `EmailKind`. It is an email to the team, never to organisers.

### D2. The table `pack_checks`

Add it at the end of `backend/src/db/schema/extension.ts` (also add `CheckProblem` to the `@iventis/site-pack` type import, and a line about it to the file's top comment):

```ts
// backend/src/db/schema/extension.ts (part)
export const packChecks = pgTable(
  "pack_checks",
  {
    id: text().primaryKey(), // pck_...
    runId: text().notNull(), // pcr_...: every step checked in one night's run
    site: text().notNull(), // a site pack id (no foreign key: the history stays if a pack is removed)
    packVersion: text().notNull(),
    page: text().notNull(),
    pageName: text().notNull(),
    // same | minor | major | not-recognised | signed-out | unreachable | not-checked
    outcome: text().notNull(),
    summary: text().notNull(),
    problems: jsonb().$type<CheckProblem[]>().notNull().default([]),
    url: text(),
    browser: text().notNull(),
    checkedAt: timestamp({ withTimezone: true, precision: 3 }).notNull(),
    createdAt: timestamp({ withTimezone: true, precision: 3 }).notNull().defaultNow(),
  },
  (t) => [index("pack_checks_site_page_idx").on(t.site, t.page, t.checkedAt)],
);
```

There is no foreign key to `site_packs`, so the history stays if a pack is removed. There is no `workspace_id` either, because a platform's form is the same for everyone.

```bash
cd backend
npx drizzle-kit generate
# rename the new file to 0011_pack_checks.sql and its "tag" in migrations/meta/_journal.json to "0011_pack_checks"
npm run db:migrate
```

```sql
-- backend/src/db/migrations/0011_pack_checks.sql
CREATE TABLE "pack_checks" (
	"id" text PRIMARY KEY NOT NULL,
	"run_id" text NOT NULL,
	"site" text NOT NULL,
	"pack_version" text NOT NULL,
	"page" text NOT NULL,
	"page_name" text NOT NULL,
	"outcome" text NOT NULL,
	"summary" text NOT NULL,
	"problems" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"url" text,
	"browser" text NOT NULL,
	"checked_at" timestamp (3) with time zone NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "pack_checks_site_page_idx" ON "pack_checks" USING btree ("site","page","checked_at");
```

### D3. The service

```ts
// backend/src/services/pack-checks.ts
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
```

The alert rule, in plain words (`alertsFor`):

| Last result of the step | Tonight | Email? |
|---|---|---|
| none, or `same` | anything but `same` | yes: new |
| `major`, same summary | `major`, same summary | **no** (already told) |
| `minor` | `major` (or another summary) | yes: new |
| anything but `same` | `same` | yes: "works again" |
| anything | `not-checked` | no, and it isn't saved as "the last result" either |

`platformChecks` (for the Sync page) only uses the four outcomes about the platform. A night when the checker was signed out leaves the last real result in place: organisers shouldn't see our own session trouble.

### D4. Endpoints and routes

`backend/src/api/endpoints/pack-checks.ts`:

```ts
// backend/src/api/endpoints/pack-checks.ts
import { CHECK_OUTCOMES, packCheckReportSchema } from "@iventis/site-pack";
import { z } from "zod";
import { sitePackResponseSchema } from "../../schemas/extension.ts";
import { defineEndpoint } from "../endpoint.ts";

const tag = "Nightly checks";
const who =
  "Only for the nightly checker (extension/scripts/check-packs.ts): send PACK_CHECK_TOKEN in the X-Check-Token header. " +
  "404 when the server has no PACK_CHECK_TOKEN, 401 when the token is wrong.";

export const packCheckPlan = defineEndpoint({
  id: "packChecks.plan",
  method: "GET",
  path: "/pack-checks/packs",
  summary: "The site packs to check tonight",
  description: `The packs the extension is served (published, plus internal ones where SITE_PACKS_INTERNAL allows). ${who}`,
  tag,
  access: "public",
  response: z.object({ packs: z.array(sitePackResponseSchema) }),
  rateLimit: { max: 60, window: 3600 },
});

export const packCheckReport = defineEndpoint({
  id: "packChecks.report",
  method: "POST",
  path: "/pack-checks",
  summary: "Send one night's check of the platforms' forms",
  description:
    "One result per step per platform. Saved, shown on the Sync page, and emailed to TEAM_ALERT_EMAIL when a step changed since " +
    `the last night (or works again). A step that stays the same is not emailed again. ${who}`,
  tag,
  access: "public",
  body: packCheckReportSchema,
  response: z.object({
    saved: z.number(),
    emailed: z.boolean(),
    alerts: z.array(
      z.object({
        kind: z.enum(["new", "fixed"]),
        site: z.string(),
        siteName: z.string(),
        page: z.string(),
        pageName: z.string(),
        outcome: z.enum(CHECK_OUTCOMES),
        summary: z.string(),
      }),
    ),
  }),
  successStatus: 200,
  rateLimit: { max: 60, window: 3600 },
});
```

Add them to `backend/src/api/endpoints/index.ts`: import `{ packCheckPlan, packCheckReport }` from `./pack-checks.ts`, and list both after `syncOverview`.

They are `access: "public"` because the checker has no login session. The token check happens first thing in the route:

```ts
// frontend/src/app/api/v1/pack-checks/packs/route.ts
/** GET /api/v1/pack-checks/packs: the site packs the checker checks tonight (token in X-Check-Token). */
import { endpoints, handle } from "@iventis/backend/api";
import { assertCheckToken, checkPlan } from "@iventis/backend/services/pack-checks";

export const GET = handle(endpoints.packCheckPlan, async ({ request }) => {
  assertCheckToken(request.headers.get("x-check-token"));
  return checkPlan();
});
```

```ts
// frontend/src/app/api/v1/pack-checks/route.ts
/** POST /api/v1/pack-checks: one night's check of the platforms' forms, from the checker (token in X-Check-Token). */
import { endpoints, handle } from "@iventis/backend/api";
import { assertCheckToken, saveChecks } from "@iventis/backend/services/pack-checks";

export const POST = handle(endpoints.packCheckReport, async ({ body, request }) => {
  assertCheckToken(request.headers.get("x-check-token"));
  return saveChecks(body);
});
```

### D5. Tests

```ts
// backend/tests/pack-checks.test.ts
/**
 * The nightly checks (POST /pack-checks, GET /pack-checks/packs): only the
 * checker's token gets in, results are saved, the team is emailed only when
 * something is new (and when it works again), and the Sync page shows each
 * platform's latest form check.
 */
import { desc, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { endpoints, handle } from "../src/api/index.ts";
import { db } from "../src/db/client.ts";
import { emailOutbox, packChecks } from "../src/db/schema/index.ts";
import { env } from "../src/env.ts";
import { assertCheckToken, checkPlan, saveChecks } from "../src/services/pack-checks.ts";
import { readPackFiles, savePack } from "../src/services/site-packs.ts";
import * as sync from "../src/services/sync.ts";
import { createWorkspace, request, resetDatabase, signUp } from "./helpers.ts";

type Route = (r: Request, c: { params: Promise<Record<string, string>> }) => Promise<Response>;

const TOKEN = "checker-token-0123456789-abcdefghijklmnop";
const TEAM = "team@iventis.example";

const routes = {
  plan: handle(endpoints.packCheckPlan, async ({ request }) => {
    assertCheckToken(request.headers.get("x-check-token"));
    return checkPlan();
  }),
  report: handle(endpoints.packCheckReport, async ({ body, request }) => {
    assertCheckToken(request.headers.get("x-check-token"));
    return saveChecks(body);
  }),
  overview: handle(endpoints.syncOverview, ({ ctx }) => sync.syncOverview(ctx)),
};

const call = (route: Route, init: Parameters<typeof request>[1] & { bearer?: string } = {}) => {
  const { bearer, ...rest } = init;
  return route(request("/x", { ...rest, headers: { ...(rest.headers ?? {}), ...(bearer ? { "x-check-token": bearer } : {}) } }), {
    params: Promise.resolve({}),
  });
};
const json = async (res: Response) => ({ status: res.status, body: await res.json() });

type Result = { site: string; page: string; pageName: string; outcome: string; summary: string; problems?: object[] };
let night = 0;
/** One night's run, a day after the last. */
const report = (results: Result[]) => {
  night += 1;
  const at = new Date(Date.UTC(2026, 11, 1 + night, 2, 0)).toISOString();
  return call(routes.report, {
    method: "POST",
    bearer: TOKEN,
    body: {
      startedAt: at,
      finishedAt: at,
      browser: "Chrome/143.0.7499.40",
      results: results.map((r) => ({ version: "2026-12-23.1", url: null, problems: [], ...r })),
    },
  }).then(json);
};
const tickets = (outcome: string, summary: string): Result => ({ site: "practice", page: "tickets", pageName: "Tickets", outcome, summary });
const basicsSame: Result = { site: "practice", page: "basics", pageName: "Basic info", outcome: "same", summary: "Every box took the sample event (5 boxes filled)." };
const teamEmails = () => db.select().from(emailOutbox).where(eq(emailOutbox.kind, "pack_check")).orderBy(desc(emailOutbox.createdAt));

let organiser: string;
const saved = { token: env.PACK_CHECK_TOKEN, team: env.TEAM_ALERT_EMAIL };

beforeAll(async () => {
  await resetDatabase();
  env.PACK_CHECK_TOKEN = TOKEN;
  env.TEAM_ALERT_EMAIL = TEAM;
  const files = await readPackFiles();
  await savePack(files.find((f) => f.file === "practice.json")!.pack!);
  organiser = (await signUp("Ngozi Okafor", "ngozi@example.test")).cookie;
  await createWorkspace(organiser, "Product Circle", "product-circle");
});

afterAll(() => {
  env.PACK_CHECK_TOKEN = saved.token;
  env.TEAM_ALERT_EMAIL = saved.team;
});

describe("who may call", () => {
  it("is switched off without PACK_CHECK_TOKEN, and refuses a wrong token", async () => {
    expect(() => assertCheckToken("anything", "")).toThrow(/aren't set up/);
    expect((await call(routes.plan)).status).toBe(401);
    expect((await call(routes.plan, { bearer: "not-the-token" })).status).toBe(401);
  });

  it("gives the checker the packs the extension is served", async () => {
    const { status, body } = await call(routes.plan, { bearer: TOKEN }).then(json);
    expect(status).toBe(200);
    expect(body.packs.map((p: { id: string }) => p.id)).toEqual(["practice"]);
    expect(body.packs[0].checks.pages.tickets).toBe("http://127.0.0.1:4600/create/tickets");
  });

  it("refuses results for a platform it doesn't know", async () => {
    const { status, body } = await report([{ ...basicsSame, site: "nowhere" }]);
    expect(status).toBe(422);
    expect(body.error.code).toBe("unknown_site");
  });
});

describe("a night's results", () => {
  it("saves every step and stays quiet when nothing changed", async () => {
    const { status, body } = await report([basicsSame, tickets("same", "Every box took the sample event (4 boxes filled).")]);
    expect(status).toBe(200);
    expect(body).toEqual({ saved: 2, emailed: false, alerts: [] });
    expect(await db.select().from(packChecks)).toHaveLength(2);
    expect(await teamEmails()).toHaveLength(0);
  });

  it("emails the team the night a step changes, with what to do", async () => {
    const changed = 'The box that was "Ticket name" is now "Ticket type".';
    const { body } = await report([basicsSame, { ...tickets("major", changed), problems: [{ field: "ticket-name", label: "Ticket name", reason: "changed" }] }]);
    expect(body.emailed).toBe(true);
    expect(body.alerts).toEqual([expect.objectContaining({ kind: "new", site: "practice", siteName: "Practice platform", page: "tickets", outcome: "major" })]);
    const [email] = await teamEmails();
    expect(email).toMatchObject({ to: TEAM, subject: "Practice platform changed its form: the Tickets step" });
    expect(email!.text).toContain(changed);
    expect(email!.text).toContain("refuses to fill this step");
  });

  it("doesn't email the same problem again the next night", async () => {
    const { body } = await report([basicsSame, tickets("major", 'The box that was "Ticket name" is now "Ticket type".')]);
    expect(body).toMatchObject({ emailed: false, alerts: [] });
    expect(await teamEmails()).toHaveLength(1);
  });

  it("shows the change on the Sync page, since the night it began", async () => {
    const { body } = await call(routes.overview, { cookie: organiser }).then(json);
    const practice = body.platforms.find((p: { id: string }) => p.id === "practice");
    expect(practice.check).toMatchObject({
      outcome: "major",
      changed: [{ page: "tickets", name: "Tickets", outcome: "major", since: "2026-12-04T02:00:00.000Z" }],
    });
    expect(practice.check.at).toBe("2026-12-05T02:00:00.000Z");
  });

  it("a night signed out is the checker's problem: emailed, but the Sync page keeps the last real result", async () => {
    const { body } = await report([
      { ...basicsSame, outcome: "signed-out", summary: "Practice platform asked to sign in." },
      { ...tickets("signed-out", "Practice platform asked to sign in.") },
    ]);
    expect(body.alerts.map((a: { outcome: string }) => a.outcome)).toEqual(["signed-out", "signed-out"]);
    const [email] = await teamEmails();
    expect(email!.subject).toBe("Nightly checks: 2 changes on the platforms");
    expect(email!.text).toContain("--sign-in");
    const overview = await call(routes.overview, { cookie: organiser }).then(json);
    expect(overview.body.platforms.find((p: { id: string }) => p.id === "practice").check.outcome).toBe("major");
  });

  it("says when a step works again", async () => {
    const { body } = await report([basicsSame, tickets("same", "Every box took the sample event (4 boxes filled).")]);
    expect(body.alerts.filter((a: { kind: string }) => a.kind === "fixed").map((a: { page: string }) => a.page)).toEqual(["basics", "tickets"]);
    const overview = await call(routes.overview, { cookie: organiser }).then(json);
    expect(overview.body.platforms.find((p: { id: string }) => p.id === "practice").check).toMatchObject({ outcome: "same", changed: [] });
  });

  it("leaves a step it couldn't open out of the comparison", async () => {
    const { body } = await report([basicsSame, tickets("not-checked", "Needs a draft event (CHECKS_DRAFTS).")]);
    expect(body).toMatchObject({ saved: 2, alerts: [] });
  });
});
```

Two traps when you write tests like these:

- `assertCheckToken("x", undefined)` uses the **default** (the setting), because that is how JavaScript treats an explicit `undefined`. To test "switched off", pass `""`.
- Every call to `report()` uses up one night, including the one the API refuses. Count them when you write the expected dates.

```bash
cd backend && npx vitest run      # 208 passed
```

---

## Part E: the Sync page

### E1. The data

`backend/src/schemas/sync.ts`: add `const checkOutcomeSchema = z.enum(["same", "minor", "major", "not-recognised"]);` after `iso`, and this field at the end of `syncPlatformSchema`:

```ts
// backend/src/schemas/sync.ts (part)
  /**
   * The latest nightly check of the platform's form (extension/scripts/check-packs.ts);
   * null until it has been checked. outcome is the worst step:
   *   same            every step took the sample event
   *   minor           a box was missing or refused; the extension still fills the rest
   *   major           a box changed: the extension won't fill that step until Iventis updates it
   *   not-recognised  a step looks different: the extension won't recognise it
   */
  check: z
    .object({
      at: iso,
      outcome: checkOutcomeSchema,
      changed: z.array(z.object({ page: z.string(), name: z.string(), outcome: checkOutcomeSchema, summary: z.string(), since: iso })),
    })
    .nullable(),
});
```

`backend/src/services/sync.ts`:

- import `platformChecks` and the `PlatformCheck` type from `./pack-checks.ts`;
- add `platformChecks()` as the first query of the `Promise.all` (its result is `checks`);
- give each platform `check: checkDto(checks.get(id))`, using:

```ts
// backend/src/services/sync.ts (part)
function checkDto(check: PlatformCheck | undefined): SyncPlatformDto["check"] {
  if (!check) return null;
  return {
    at: check.at.toISOString(),
    outcome: check.outcome,
    changed: check.changed.map((c) => ({ ...c, since: c.since.toISOString() })),
  };
}

```

### E2. The card

In `frontend/src/app/(app)/sync/page.tsx`, put `<FormCheck platform={p} />` as the last child of each platform's `<article>`, and add the component:

```tsx
// frontend/src/app/(app)/sync/page.tsx (part)
/**
 * What the nightly check of the platform's form found (services/pack-checks.ts).
 * Nothing until the platform has been checked once.
 */
function FormCheck({ platform: p }: { platform: SyncOverviewDto["platforms"][number] }) {
  if (!p.check) return null;
  const when = <time dateTime={p.check.at} suppressHydrationWarning>{timeAgo(p.check.at)}</time>;
  if (p.check.outcome === "same") {
    return (
      <p className="mt-auto flex items-center gap-2 pt-4 text-xs text-ink-500">
        <i className="fa-solid fa-shield-check text-brand-600" />
        <span>
          {p.name}&rsquo;s form checked {when}: unchanged
        </span>
      </p>
    );
  }
  const broken = p.check.changed.filter((c) => c.outcome !== "minor");
  const steps = (broken.length ? broken : p.check.changed).map((c) => c.name).join(", ");
  return (
    <div className="mt-auto pt-4">
      <div className="rounded-2xl bg-gold-100 p-4 ring-1 ring-gold-300">
        <p className="text-xs font-bold uppercase tracking-wider text-gold-700">
          <i className="fa-regular fa-triangle-exclamation mr-1" />
          {p.name} changed its form
        </p>
        <p className="mt-1 text-sm text-forest-900">
          {broken.length
            ? `The extension won't fill the ${steps} step until Iventis is updated for it. Fill that step yourself for now; the other steps are filled as usual.`
            : `A box on the ${steps} step moved or changed. The extension still fills the rest; check that step before publishing.`}
        </p>
        <p className="mt-2 text-xs text-ink-500">Found by Iventis&rsquo;s nightly check, {when}.</p>
      </div>
    </div>
  );
}
```

Design notes:

- The notice uses the gold warning style of "Needs your attention", with no new colours. It sits at the bottom of the card (`mt-auto`), so cards in a row stay aligned.
- "Unchanged" is one quiet line with a shield. Nothing shows until the platform has been checked once.
- The copy tells the organiser what to do (fill that step themselves) and what still works (the other steps).

---

## Part F: the practice platform behaves like a real one

### F1. The draft survives moving between steps

The practice platform kept its answers only in memory, so opening `/create/when` directly forgot the "At a venue" chosen on `/create/basics`. Real platforms keep a draft. Now the practice platform keeps it in `sessionStorage` for as long as the tab is open, and clears it after publishing. In `extension/scripts/practice-site/app.js`, after `state`:

```ts
// extension/scripts/practice-site/app.js (part)
  // The draft outlives a reload in the same tab, as real platforms keep a draft
  // between steps (Eventbrite keeps it on its server). Opening /create/when
  // after filling /create/basics in the same tab shows the answers given there
  // (the address box for an event at a venue). A new tab starts empty. The
  // picture isn't kept: its preview only lives as long as the page.
  const DRAFT = "practice-draft";
  const EMPTY = JSON.stringify(state);
  try {
    Object.assign(state, JSON.parse(sessionStorage.getItem(DRAFT) ?? "{}"), { cover: null });
  } catch {
    sessionStorage.removeItem(DRAFT);
  }
  addEventListener("pagehide", () => sessionStorage.setItem(DRAFT, JSON.stringify({ ...state, cover: null })));
```

And in the submit handler, after reading `{ id }`:

```js
      Object.assign(state, JSON.parse(EMPTY));
      sessionStorage.removeItem(DRAFT);
```

### F2. Pretending the form changed: `PRACTICE_CHANGE`

To see a warning without waiting for a real platform to change, start the practice platform with `PRACTICE_CHANGE`:

| Value | What changes | Outcome |
|---|---|---|
| `label` | "Ticket name" becomes "Ticket name shown on receipts" | major |
| `heading` | the Tickets step's heading becomes "Add your tickets" | not-recognised |

`extension/scripts/practice-site.mjs` reads it, then adds `window.PRACTICE_CHANGE = "<value>";` in front of `app.js` when serving it:

```js
// extension/scripts/practice-site.mjs (part)
  }

  if (url.pathname === "/app.js") {
    const script = `window.PRACTICE_CHANGE = ${JSON.stringify(change)};\n${await readFile(join(here, "app.js"), "utf8")}`;
    return send(200, "text/javascript", script);
  }
```

`app.js` reads it in two places: the Tickets heading in `STEPS`, and the ticket name's label (`window.PRACTICE_CHANGE === "label" ? "Ticket name shown on receipts" : "Ticket name"`).

---

## Part G: run it

### G1. On the practice platform

```bash
npm run practice-site --workspace extension        # terminal 1
npm run build && npm start                          # terminal 2 (the app, after the code above)
npm run packs:check -- --only=practice              # terminal 3
```

What we got:

```
Practice platform (2026-12-23.2)
  ✓ Basic info             same            Every box took the sample event (5 boxes filled).
  ✓ Date and location      same            Every box took the sample event (7 boxes filled).
  ✓ Details                same            Every box took the sample event (2 boxes filled).
  ✓ Tickets                same            Every box took the sample event (4 boxes filled).

Sent 4 results. Nothing new.
```

"Details: 2 boxes filled" is right: description and website are filled, and the picture box was found and reported `file-unavailable`, which isn't a problem.

Then restart the practice platform with `PRACTICE_CHANGE=label` (in Git Bash: `PRACTICE_CHANGE=label npm run practice-site --workspace extension`; in PowerShell: `$env:PRACTICE_CHANGE='label'; npm run practice-site --workspace extension`) and check again:

```
  ✗ Tickets                major           The box that was "Ticket name" is now "Ticket name shown on receipts".
      screenshot: C:\Users\<you>\.iventis-checks\screens\2026-12-23-practice-tickets.png
Sent 4 results. 1 new, the team was emailed.
```

The email, at `/dev/outbox`:

```
To: team@iventis.local
Subject: Practice platform changed its form: the Tickets step

Tonight's check of the platforms' forms found something new.

Practice platform, Tickets step (major): The box that was "Ticket name" is now "Ticket name shown on receipts".
The extension now refuses to fill this step. Open it with the recorder (guide 16), update the pack's rules and baseline, and publish a new pack version (npm run packs:sync).

Checked 2026-12-23 13:01 UTC with Chrome/159.0.8154.108. A step that stays the same isn't emailed again.
```

Run it a second time: `Sent 4 results. Nothing new.` (no second email). The Sync page's Practice platform card shows the gold "Practice platform changed its form" notice. Restart the practice platform without `PRACTICE_CHANGE` and check again: "1 new, the team was emailed", the "works again" email. The card goes back to "form checked just now: unchanged".

### G2. On Eventbrite

First sign the checker's own Chrome in, **with the test account** (laresh1090), never a client's:

```bash
npm run packs:check -- --sign-in
```

A Chrome window opens on Eventbrite. Sign in, then close the window. The session stays in the checker's profile. When Eventbrite ends it (weeks later), the night's result is `signed-out` and the team is emailed to do this again.

Without signing in, the checker reports exactly that, and nothing else:

```
Eventbrite (2026-12-23.4)
  ? Build event page       signed-out      Eventbrite asked to sign in. Sign the checker's browser in again (npm run packs:check -- --sign-in).
  – Add tickets            not-checked     This step only exists inside a saved event: keep a draft on the test account and set CHECKS_DRAFTS=eventbrite=<its id>.
  – Publish                not-checked     This step only exists inside a saved event: keep a draft on the test account and set CHECKS_DRAFTS=eventbrite=<its id>.
```

The screenshot showed Eventbrite's real "Continue to Eventbrite" sign-in page. Headless Chrome was not blocked.

**Add tickets and Publish need a draft.** Create one event on the test account with "Save and continue" and **never publish it**. Its address is `/manage/events/<id>/...`. Put that id in `.env`: `CHECKS_DRAFTS=eventbrite=<id>`. The checker fills those steps every night but never saves them.

### G3. Every night

Windows (Task Scheduler), on the team machine, from the repository folder:

```bat
schtasks /Create /SC DAILY /ST 02:00 /TN "Iventis nightly checks" /TR "cmd /c cd /d C:\path\to\iventis && npm run packs:check >> %USERPROFILE%\.iventis-checks\checks.log 2>&1"
```

On our team machine the command is kept in a small file instead, which avoids quoting problems in `/TR` and writes a dated line before each run (`%USERPROFILE%\.iventis-checks\run-nightly.cmd`):

```bat
@echo off
rem Iventis nightly checks of the platforms' forms (guide 22). Run by Task Scheduler at 02:00.
cd /d C:\Users\<you>\Desktop\project_star\iventis
echo ===== %DATE% %TIME% >> "%USERPROFILE%\.iventis-checks\checks.log"
call npm run packs:check >> "%USERPROFILE%\.iventis-checks\checks.log" 2>&1
```

```bat
schtasks /Create /SC DAILY /ST 02:00 /TN "Iventis nightly checks" /TR "%USERPROFILE%\.iventis-checks\run-nightly.cmd" /F
schtasks /Query /TN "Iventis nightly checks" /FO LIST
```

The checker sends its results to the app (`CHECKS_APP_URL`), so **the app must be running at 02:00**. If it isn't, the run ends with exit code 2 and the log says the app couldn't be reached. The task runs only while you are logged in to Windows (Task Scheduler's default), which is what the checker's visible Chrome needs.

macOS or Linux (`crontab -e`):

```
0 2 * * * cd /path/to/iventis && npm run packs:check >> ~/.iventis-checks/checks.log 2>&1
```

The machine must be on, and (Windows) the user logged on. The checker runs headless, so nothing appears on screen.

---

## Troubleshooting

| You see | Why | Do |
|---|---|---|
| `PACK_CHECK_TOKEN isn't set` | the checker found no token | put it in the root `.env` |
| `... has nightly checks switched off` (404) | the **app** has no token | set it in the app's settings and restart the app |
| `The app refused the token` (401) | the two values differ | copy the same value to both |
| `Chrome wasn't found` | Chrome isn't in a usual place | `CHECKS_CHROME_PATH=...chrome.exe` |
| `npm warn Unknown cli config "--sign-in"` and a normal check starts | The root script didn't pass the option on (fixed: the root `packs:check` script now ends with `--`) | Pull the fix, or run `node --env-file-if-exists=../.env scripts/check-packs.ts --sign-in` in `extension/` |
| `The browser is already running for ...chrome-profile` | the profile is open in another Chrome (often a `--sign-in` window left open) | close that window |
| `signed-out` every night | the session ended | `npm run packs:check -- --sign-in` |
| a step `minor` with "Address: not-visible" | the step was opened without the earlier step's answer | check the pack's steps are in form order, and the platform keeps its draft |
| `unreachable: The check didn't finish in 120 seconds` | the page hung, or a box waits forever | look at the screenshot; run with `--show` to watch |
| the run never ends | something kept Node alive | the script ends with `process.exit`; check you didn't remove it or `esbuild.stop()` |
| `422 unknown_site` | results for a pack the app doesn't have | `npm run packs:sync` on the app's database |

## Checklist

- [ ] `checks.pages` in every pack, versions bumped, `npm run packs:sync`
- [ ] site-pack 42, extension 38, backend 208 tests pass; type checks and lint clean
- [ ] migration `0011_pack_checks` applied
- [ ] `PACK_CHECK_TOKEN` and `TEAM_ALERT_EMAIL` set; app rebuilt and restarted
- [ ] practice: same → `PRACTICE_CHANGE=label` → major, one email → again, no email → normal → "works again"
- [ ] Sync page shows the notice, then "unchanged"
- [ ] checker signed in to each platform with the test account (`--sign-in`)
- [ ] a draft event per platform whose later steps need one (`CHECKS_DRAFTS`)
- [ ] the nightly schedule created
