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
