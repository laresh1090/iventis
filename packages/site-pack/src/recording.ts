/**
 * Recordings: what the extension's recorder saves while someone walks through
 * a platform's create-event form once, and how a recording becomes a draft
 * site pack.
 *
 * Onboarding a platform (D-63):
 *   1. record: turn the recorder on, create a test event on the platform, publish it
 *   2. draft:  `npm run packs:draft -- <recording>` writes backend/site-packs/<id>.json
 *              with pages, guessed field rules and the drift baseline
 *   3. review: fix what the draft guessed (each guess is listed in its "review" notes)
 *   4. test:   fill a real event with the draft pack (status "draft" packs can be
 *              tried by the person who made them)
 *   5. publish: set status "published" and run `npm run packs:sync`
 *
 * Nothing in a draft is invented: pages, labels, selectors and options all
 * come from what the recorder saw.
 */
import { z } from "zod";
import type { Anchor, FieldRule, Fingerprint, InputKind, PackPage, SitePackInput, Transform } from "./schema.ts";

export const RECORDER_VERSION = "1.0.0";

/** What the recorder calls a control. Wider than the pack's input kinds: it also notes what can't be filled. */
export const RECORDED_KINDS = [
  "text", "textarea", "select", "radio", "checkbox", "date", "time", "datetime", "number",
  "email", "url", "tel", "richtext", "combobox", "file", "button", "unknown",
] as const;
export type RecordedKind = (typeof RECORDED_KINDS)[number];

export const recordedControlSchema = z.object({
  /** Stable key inside the page: name, id, test id or position. */
  key: z.string(),
  kind: z.enum(RECORDED_KINDS),
  /** A CSS selector that found the control when recorded (ids that look generated are avoided). */
  selector: z.string(),
  label: z.string().nullable(),
  name: z.string().nullable(),
  id: z.string().nullable(),
  placeholder: z.string().nullable(),
  testId: z.string().nullable(),
  required: z.boolean(),
  visible: z.boolean(),
  maxLength: z.int().nullable().optional(),
  /** For selects, radio groups and comboboxes seen open. */
  options: z.array(z.object({ value: z.string(), text: z.string() })).optional(),
  /** What was typed or chosen, after redaction (see redactValue). */
  value: z.union([z.string(), z.array(z.string()), z.boolean()]).nullable().optional(),
});
export type RecordedControl = z.infer<typeof recordedControlSchema>;

export const recordedPageSchema = z.object({
  url: z.string(),
  /** document.title */
  title: z.string(),
  /** The main heading (first visible h1, else h2). */
  heading: z.string().nullable(),
  capturedAt: z.string(),
  /** All fillable controls on the page, visible or not (the drift check compares this number). */
  controlCount: z.int().min(0),
  controls: z.array(recordedControlSchema).max(500),
});
export type RecordedPage = z.infer<typeof recordedPageSchema>;

export const recordingSchema = z.object({
  schema: z.literal(1),
  recorderVersion: z.string(),
  host: z.string(),
  /** The address where recording started (becomes the pack's startUrl). */
  startUrl: z.string(),
  startedAt: z.string(),
  finishedAt: z.string().nullable(),
  pages: z.array(recordedPageSchema).max(60),
  /** The page shown after publishing, marked by the person recording. */
  success: z
    .object({
      url: z.string(),
      heading: z.string().nullable(),
      links: z.array(z.object({ href: z.string(), text: z.string() })).max(200),
    })
    .nullable(),
  notes: z.string().max(4000).optional(),
});
export type Recording = z.infer<typeof recordingSchema>;

export { redactValue } from "./redact.ts";

// ---------------------------------------------------------------------------
// Draft pack from a recording
// ---------------------------------------------------------------------------

/** Label words -> the Iventis value that most likely belongs there. First match wins, so order matters. */
const GUESSES: Array<{ label: RegExp; source: string; transform?: Transform[] }> = [
  { label: /summary|short description|tagline|subtitle/i, source: "event.summary" },
  { label: /description|about (this|the|your) event|event details|tell (people|attendees)/i, source: "event.description" },
  { label: /event (title|name)|^title$|^name$|name of (your |the )?event/i, source: "event.title" },
  { label: /start(s|ing)? date|event date|^date$|starts? on/i, source: "event.startDate" },
  { label: /start(s|ing)? time|starts? at|^time$/i, source: "event.startTime" },
  { label: /end(s|ing)? date|ends? on/i, source: "event.endDate" },
  { label: /end(s|ing)? time|ends? at/i, source: "event.endTime" },
  { label: /venue|location name|place name/i, source: "event.venueName" },
  { label: /address|street|location/i, source: "event.address" },
  { label: /city|town/i, source: "event.city" },
  { label: /tags?|keywords/i, source: "event.tags", transform: [{ name: "join", separator: ", " }] },
  { label: /category|event type|type of event/i, source: "event.category" },
  { label: /ticket (name|type|title)|name of (the )?ticket/i, source: "tickets.0.name" },
  { label: /price|cost|amount|fee/i, source: "tickets.0.price" },
  { label: /quantity|capacity|available|how many|number of tickets/i, source: "tickets.0.capacity" },
  { label: /website|external link|event (url|link)|registration (url|link)/i, source: "event.pageUrl" },
  { label: /organi[sz]er( name)?|host(ed)? by/i, source: "organiser.name" },
  { label: /image|photo|picture|cover|banner|flyer/i, source: "event.coverUrl" },
];

const FILLABLE: Partial<Record<RecordedKind, InputKind>> = {
  text: "text", number: "text", email: "text", url: "text", tel: "text", textarea: "textarea", select: "select",
  radio: "radio", checkbox: "checkbox", date: "date", time: "time", richtext: "richtext", combobox: "combobox", file: "file",
};

export type PackDraft = {
  pack: SitePackInput;
  /** What a person must look at before publishing, one line each. */
  review: string[];
};

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const slug = (s: string) =>
  s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "page";

/** "/organizations/events/1234567/details?x=1" -> "^/organizations/events/\d+/details" */
export function pathPattern(url: string): string {
  const u = new URL(url);
  const path = u.pathname.split("/").map((part) => (/^\d+$/.test(part) ? "\\d+" : /^[0-9a-f-]{16,}$/i.test(part) ? "[^/]+" : escapeRegex(part)));
  return `^${path.join("/")}`;
}

/**
 * Turns a recording into a draft pack. Returns the pack (status "draft") and
 * the review list. Pages recorded twice (the person went back) are merged.
 */
export function draftFromRecording(recording: Recording, meta: { id: string; name: string; version: string }): PackDraft {
  const review: string[] = [];
  const pages: PackPage[] = [];
  const fields: FieldRule[] = [];
  const baseline: Record<string, Fingerprint> = {};
  const usedSources = new Set<string>();
  const seenPages = new Map<string, string>(); // heading/url key -> page id

  for (const page of recording.pages) {
    const key = page.heading ?? pathPattern(page.url);
    if (seenPages.has(key)) continue;
    let id = slug(page.heading ?? new URL(page.url).pathname.split("/").filter(Boolean).pop() ?? "page");
    while (pages.some((p) => p.id === id)) id = `${id}-${pages.length + 1}`;
    seenPages.set(key, id);
    pages.push({
      id,
      name: page.heading ?? page.title ?? id,
      match: page.heading ? { url: pathPattern(page.url), heading: `^${escapeRegex(page.heading)}$` } : { url: pathPattern(page.url) },
    });

    const anchors: Anchor[] = [];
    for (const control of page.controls) {
      const kind = FILLABLE[control.kind];
      if (!kind || !control.label) continue;
      const guess = GUESSES.find((g) => g.label.test(control.label!));
      if (!guess) {
        review.push(`Page "${id}": "${control.label}" (${control.kind}) has no guess; map it or leave it out.`);
        continue;
      }
      if (usedSources.has(guess.source)) {
        review.push(`Page "${id}": "${control.label}" looks like ${guess.source} again; left out.`);
        continue;
      }
      usedSources.add(guess.source);
      const field = slug(control.label);
      const transform: Transform[] = [...(guess.transform ?? [])];
      if (guess.source.endsWith("Date") && kind !== "date") {
        transform.push({ name: "date", format: "MM/DD/YYYY" });
        review.push(`"${field}": the date format is a guess (MM/DD/YYYY). Recorded value: ${JSON.stringify(control.value ?? null)}.`);
      }
      if (guess.source.endsWith("Time") && kind !== "time") {
        transform.push({ name: "time", format: "h:mm A" });
        review.push(`"${field}": the time format is a guess (h:mm A). Recorded value: ${JSON.stringify(control.value ?? null)}.`);
      }
      if (guess.source === "event.category") {
        transform.push({ name: "map", table: {} });
        review.push(`"${field}": fill the category table from the options: ${(control.options ?? []).map((o) => o.text).join(" | ")}.`);
      }
      if (control.maxLength && ["event.title", "event.summary"].includes(guess.source)) {
        transform.push({ name: "text", maxLength: control.maxLength });
      }
      fields.push({
        field: fields.some((f) => f.field === field) ? `${field}-${fields.length}` : field,
        label: control.label,
        page: id,
        source: guess.source,
        kind,
        find: findFor(control),
        ...(transform.length ? { transform } : {}),
        ...(control.visible ? {} : { waitMs: 1500 }),
      });
      // The kind as the page shows it ("number"), the same thing the live fingerprint reads.
      anchors.push({ field: fields[fields.length - 1]!.field, present: true, kind: control.kind, label: control.label });
      review.push(`"${field}" <- ${guess.source} (guessed from the label "${control.label}"). Check it.`);
    }
    baseline[id] = { controlCount: page.controlCount, anchors };
  }

  const success = recording.success;
  const idInUrl = success ? /\/(\d{6,})(?:[/?#]|$)/.exec(new URL(success.url).pathname + "/") : null;
  if (!success) review.push("No success page was marked: fill in success.match by hand.");
  else review.push("Check success.listingUrlTemplate: where does the public listing live?");

  const host = recording.host;
  const pack: SitePackInput = {
    schema: 1,
    id: meta.id,
    name: meta.name,
    version: meta.version,
    status: "draft",
    hosts: [host],
    startUrl: recording.startUrl,
    pages,
    fields,
    success: {
      match: success ? { url: pathPattern(success.url) } : { text: "REPLACE: words on the published page" },
      ...(idInUrl ? { idPattern: `/(\\d{6,})(?:[/?#]|$)` } : {}),
    },
    baseline,
  };
  return { pack, review };
}

/** The steadiest way to find a recorded control: its label, else its name, test id, then the recorded selector. */
function findFor(control: RecordedControl): FieldRule["find"] {
  if (control.label) return { label: `^${escapeRegex(control.label.replace(/\s*\*\s*$/, "").trim())}` };
  if (control.name) return { name: control.name };
  if (control.testId) return { testId: control.testId };
  return { selector: control.selector };
}
