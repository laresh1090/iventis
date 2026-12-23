/**
 * The site-pack package: transforms, pack validation, drift, redaction and
 * drafting a pack from a recording. Pure functions, so plain inputs and outputs.
 */
import { describe, expect, it } from "vitest";
import {
  applyTransforms,
  checkLaterBox,
  compareFingerprints,
  cut,
  draftFromRecording,
  formatDate,
  formatMoney,
  formatTime,
  hostMatches,
  hostPermissions,
  htmlToText,
  packForUrl,
  pathPattern,
  readPath,
  recordingSchema,
  redactValue,
  renderTemplate,
  sitePackSchema,
  type Fingerprint,
  type Recording,
  type SitePackInput,
} from "../src/index.ts";

const source = {
  event: { title: "Lagos Product Summit", venueName: null, address: "12 Admiralty Way", city: "Lagos", tags: ["ai", "", "fintech"], category: "meetup" },
  tickets: [{ name: "Early bird", priceMinor: 450000, price: 4500 }],
};

describe("transforms", () => {
  it("formats dates and times with tokens and [literal] text", () => {
    expect(formatDate("2030-06-01", "MM/DD/YYYY")).toBe("06/01/2030");
    expect(formatDate("2030-06-01", "ddd, D MMM YYYY")).toBe("Sat, 1 Jun 2030");
    expect(formatDate("2030-06-01", "dddd D MMMM [at noon]")).toBe("Saturday 1 June at noon");
    expect(formatDate("not a date", "YYYY")).toBeNull();
    expect(formatTime("20:05", "h:mm A")).toBe("8:05 PM");
    expect(formatTime("00:30", "hh:mm a")).toBe("12:30 am");
    expect(formatTime("12:00", "H[h]mm")).toBe("12h00");
  });

  it("formats money from the smallest unit", () => {
    expect(formatMoney(450000, 0, false)).toBe("4500");
    expect(formatMoney(450050, 2, true)).toBe("4,500.50");
    expect(formatMoney(123456789, 0, true)).toBe("1,234,568");
  });

  it("turns simple HTML into text and cuts at a word", () => {
    expect(htmlToText("<p>One &amp; two</p><p>Three<br>four</p>")).toBe("One & two\n\nThree\nfour");
    expect(cut("The quick brown fox jumps", 15)).toBe("The quick…");
    expect(cut("short", 15)).toBe("short");
  });

  it("drops empty template parts with their separator", () => {
    expect(renderTemplate("{{event.venueName}}, {{event.address}}, {{event.city}}", source)).toBe("12 Admiralty Way, Lagos");
    expect(renderTemplate("At {{event.venueName}}", source)).toBeNull();
    expect(renderTemplate("{{event.city}} ({{tickets.0.name}})", source)).toBe("Lagos (Early bird)");
  });

  it("chains transforms, and fixed/template ignore the value", () => {
    expect(applyTransforms(source.event.tags, [{ name: "join", separator: ", " }], source)).toBe("ai, fintech");
    expect(applyTransforms("meetup", [{ name: "map", table: { meetup: "Networking" } }], source)).toBe("Networking");
    expect(applyTransforms("party", [{ name: "map", table: { meetup: "Networking" } }], source)).toBeNull();
    expect(applyTransforms("party", [{ name: "map", table: {}, otherwise: "Other" }], source)).toBe("Other");
    expect(applyTransforms(null, [{ name: "fixed", value: "Public" }], source)).toBe("Public");
    expect(applyTransforms(450000, [{ name: "money", decimals: 2 }], source)).toBe("4500.00");
    expect(applyTransforms(true, [{ name: "boolean", yes: "Yes", no: "No" }], source)).toBe("Yes");
    expect(applyTransforms("lagos product", [{ name: "case", to: "title" }], source)).toBe("Lagos Product");
    expect(applyTransforms("   ", undefined, source)).toBeNull();
    expect(readPath(source, "tickets.0.name")).toBe("Early bird");
    expect(readPath(source, "tickets.5.name")).toBeUndefined();
  });
});

const pack: SitePackInput = {
  schema: 1,
  id: "practice",
  name: "Practice platform",
  version: "2026-12-22.1",
  status: "published",
  hosts: ["127.0.0.1", "*.example.test"],
  startUrl: "http://127.0.0.1:4600/create",
  pages: [{ id: "basics", name: "Basic info", match: { heading: "^Basic info$" } }],
  fields: [{ field: "title", label: "Event title", page: "basics", source: "event.title", kind: "text", find: { label: "^Event title" } }],
  success: { match: { url: "^/events/\\d+$" }, idPattern: "/events/(\\d+)", listingUrlTemplate: "http://127.0.0.1:4600/events/{{id}}" },
};

describe("pack validation", () => {
  it("accepts a good pack and fills defaults", () => {
    const parsed = sitePackSchema.parse(pack);
    expect(parsed.baseline).toEqual({});
  });

  it("refuses broken packs with a clear path", () => {
    const bad = (change: Partial<SitePackInput>) => sitePackSchema.safeParse({ ...pack, ...change });
    expect(bad({ fields: [{ ...pack.fields[0]!, page: "nope" }] }).error?.issues[0]?.message).toBe('No page "nope".');
    expect(bad({ startUrl: "https://elsewhere.test/create" }).error?.issues[0]?.path).toEqual(["startUrl"]);
    expect(bad({ pages: [{ id: "basics", name: "x", match: { heading: "([" } }] }).success).toBe(false);
    expect(bad({ fields: [pack.fields[0]!, pack.fields[0]!] }).error?.issues[0]?.message).toBe('"title" is used twice.');
    expect(bad({ fields: [{ ...pack.fields[0]!, source: undefined }] }).success).toBe(false);
    expect(bad({ version: "1" }).success).toBe(false);
  });

  it("matches hosts and makes permission patterns", () => {
    expect(hostMatches("*.example.test", "www.example.test")).toBe(true);
    expect(hostMatches("*.example.test", "example.test")).toBe(true);
    expect(hostMatches("*.example.test", "badexample.test")).toBe(false);
    expect(packForUrl([sitePackSchema.parse(pack)], "http://127.0.0.1:4600/create")?.id).toBe("practice");
    expect(packForUrl([sitePackSchema.parse(pack)], "https://evil.test/")).toBeNull();
    expect(hostPermissions(pack)).toEqual(["http://127.0.0.1/*", "http://*.example.test/*"]);
  });
});

describe("drift", () => {
  const base: Fingerprint = {
    controlCount: 10,
    anchors: [
      { field: "title", present: true, kind: "text", label: "Event title *" },
      { field: "summary", present: true, kind: "textarea", label: "Summary" },
      { field: "date", present: true, kind: "date", label: "Start date" },
    ],
  };

  it("says unchecked when there is no baseline", () => {
    expect(compareFingerprints(undefined, base)).toMatchObject({ level: "none", unchecked: true });
  });

  it("ignores case, spacing and required markers in labels", () => {
    const live = { ...base, anchors: base.anchors.map((a) => ({ ...a, label: a.label!.replace(" *", "").toUpperCase() })) };
    expect(compareFingerprints(base, live).level).toBe("none");
  });

  it("is minor when one box is gone or the control count moves a lot", () => {
    const oneGone = { ...base, anchors: base.anchors.map((a, i) => (i === 2 ? { ...a, present: false } : a)) };
    expect(compareFingerprints(base, oneGone)).toMatchObject({ level: "minor", summary: "1 box we fill is no longer on this step." });
    expect(compareFingerprints(base, { ...base, controlCount: 20 }).level).toBe("minor");
  });

  it("is major when a label or kind changes, or too many boxes are gone", () => {
    const relabelled = { ...base, anchors: base.anchors.map((a, i) => (i === 0 ? { ...a, label: "Organiser name" } : a)) };
    expect(compareFingerprints(base, relabelled)).toMatchObject({ level: "major", summary: 'The box that was "Event title *" is now "Organiser name".' });
    const rekinded = { ...base, anchors: base.anchors.map((a, i) => (i === 1 ? { ...a, kind: "richtext" } : a)) };
    expect(compareFingerprints(base, rekinded).level).toBe("major");
    const twoGone = { ...base, anchors: base.anchors.map((a, i) => (i > 0 ? { ...a, present: false } : a)) };
    expect(compareFingerprints(base, twoGone).level).toBe("major");
  });

  it("leaves boxes that show only after a click to be checked when they're filled", () => {
    const accordion: Fingerprint = { ...base, anchors: base.anchors.map((a, i) => (i === 0 ? { ...a, later: true } : a)) };
    const closed = { ...base, anchors: base.anchors.map((a, i) => (i === 0 ? { ...a, present: false, kind: null, label: null } : a)) };
    expect(compareFingerprints(accordion, closed).level).toBe("none");
    expect(checkLaterBox(accordion.anchors[0]!, { kind: "text", label: "Event title" })).toBeNull();
    expect(checkLaterBox(accordion.anchors[0]!, { kind: "text", label: "Organiser name" })).toMatchObject({
      level: "major",
      summary: 'The box that was "Event title *" is now "Organiser name". Iventis stopped filling this step there.',
    });
  });
});

describe("recordings", () => {
  it("never keeps secrets", () => {
    expect(redactValue({ kind: "text", type: "password" }, "hunter2")).toBeNull();
    expect(redactValue({ kind: "file" }, "C:\\fakepath\\x.png")).toBeNull();
    expect(redactValue({ kind: "text", label: "Card number" }, "anything")).toBe("[redacted]");
    expect(redactValue({ kind: "text" }, "4084 0840 8408 4081")).toBe("[redacted]");
    expect(redactValue({ kind: "text" }, "tok_9f8e7d6c5b4a3f2e1d0c9b8a7f6e5d4c")).toBe("[redacted]");
    expect(redactValue({ kind: "text" }, "amara@example.com")).toBe("[email]");
    expect(redactValue({ kind: "text" }, "+234 803 000 0000")).toBe("[phone]");
    expect(redactValue({ kind: "text" }, "Lagos Product Summit")).toBe("Lagos Product Summit");
    expect(redactValue({ kind: "select" }, ["a@b.co", "Music"])).toEqual(["[email]", "Music"]);
  });

  it("generalises ids in paths", () => {
    expect(pathPattern("https://x.test/organizations/events/1234567/details?y=1")).toBe("^/organizations/events/\\d+/details");
  });

  it("drafts a pack with guesses, review notes and a baseline", () => {
    const control = (over: Partial<Recording["pages"][number]["controls"][number]>) => ({
      key: "k", kind: "text" as const, selector: "#x", label: null, name: null, id: null, placeholder: null,
      testId: null, required: false, visible: true, ...over,
    });
    const recording: Recording = recordingSchema.parse({
      schema: 1,
      recorderVersion: "1.0.0",
      host: "www.example.test",
      startUrl: "https://www.example.test/create",
      startedAt: "2026-12-22T10:00:00Z",
      finishedAt: "2026-12-22T10:10:00Z",
      pages: [
        {
          url: "https://www.example.test/events/123456/basics",
          title: "Create",
          heading: "Basic info",
          capturedAt: "2026-12-22T10:01:00Z",
          controlCount: 6,
          controls: [
            control({ key: "title", label: "Event title *", name: "title", maxLength: 75 }),
            control({ key: "date", label: "Start date", value: "06/01/2030" }),
            control({ key: "cat", kind: "select", label: "Category", options: [{ value: "1", text: "Music" }] }),
            control({ key: "x", label: "Favourite colour" }),
            control({ key: "pw", kind: "file", label: "Upload" }),
          ],
        },
        // The person went back to the same step: merged, not a second page.
        { url: "https://www.example.test/events/123456/basics", title: "Create", heading: "Basic info", capturedAt: "x", controlCount: 6, controls: [] },
      ],
      success: { url: "https://www.example.test/events/123456/published", heading: "You're live", links: [] },
    });
    const { pack: draft, review } = draftFromRecording(recording, { id: "example", name: "Example", version: "2026-12-22.1" });
    const parsed = sitePackSchema.parse(draft);
    expect(parsed.status).toBe("draft");
    expect(parsed.pages).toEqual([{ id: "basic-info", name: "Basic info", match: { url: "^/events/\\d+/basics", heading: "^Basic info$" } }]);
    expect(parsed.fields.map((f) => [f.field, f.source])).toEqual([
      ["event-title", "event.title"],
      ["start-date", "event.startDate"],
      ["category", "event.category"],
    ]);
    expect(parsed.fields[0]!.find).toEqual({ label: "^Event title" });
    expect(parsed.fields[0]!.transform).toEqual([{ name: "text", maxLength: 75 }]);
    expect(parsed.baseline["basic-info"]!.anchors).toHaveLength(3);
    expect(parsed.success.idPattern).toBeDefined();
    expect(review.some((r) => r.includes('"Favourite colour"'))).toBe(true);
    expect(review.some((r) => r.includes("date format is a guess"))).toBe(true);
    expect(review.some((r) => r.includes("Music"))).toBe(true);
  });
});
