/**
 * The site pack format: everything the extension knows about one event
 * platform (Eventbrite, Event.io, ...), written as data.
 *
 * A pack says:
 *   - which websites it is for (hosts) and where creating an event starts (startUrl)
 *   - how to recognise each step of the platform's create-event form (pages)
 *   - for each box on those steps: which Iventis value goes in, how to find the
 *     box, what kind of control it is, and how to turn the value into what the
 *     platform accepts (fields)
 *   - how to tell the event was published, and read its address back (success)
 *   - what the form looked like when it was recorded (baseline), so the
 *     extension can refuse to fill a form that has changed (drift)
 *
 * Packs are served by the Iventis API (GET /api/v1/extension/sites/{id}), so
 * fixing or adding a platform never needs a new extension release (D-63).
 * The extension only contains the engine that reads packs, and the fixed list
 * of transforms below. A pack can't run code: it can only name transforms.
 */
import { z } from "zod";
import { hostMatches } from "./hosts.ts";

/** Bumped only when the format changes in a way old extensions can't read. */
export const PACK_SCHEMA_VERSION = 1;

/** True when `source` compiles as a JavaScript regular expression. */
function isRegex(source: string): boolean {
  try {
    new RegExp(source);
    return true;
  } catch {
    return false;
  }
}

/** A regular expression written as a string, e.g. "^/organizations/events/\\d+". Checked when the pack is loaded. */
export const regex = z.string().min(1).refine(isRegex, "Not a valid regular expression.");

// ---------------------------------------------------------------------------
// Transforms: a fixed list of named, safe conversions (no code in packs)
// ---------------------------------------------------------------------------

export const transformSchema = z.discriminatedUnion("name", [
  /** Text, optionally without HTML, on one line, or cut to a length (cut at a word, with "…"). */
  z.object({
    name: z.literal("text"),
    maxLength: z.int().positive().optional(),
    stripHtml: z.boolean().optional(),
    singleLine: z.boolean().optional(),
  }),
  /** A local date "2030-06-01" written the platform's way, e.g. "MM/DD/YYYY" or "ddd, D MMM YYYY". */
  z.object({ name: z.literal("date"), format: z.string().min(1) }),
  /** A local time "20:00" written the platform's way, e.g. "h:mm A" -> "8:00 PM". */
  z.object({ name: z.literal("time"), format: z.string().min(1) }),
  /** Money in the smallest unit (kobo, cents) as the main unit: 450000 -> "4500" or "4500.00" or "4,500". */
  z.object({
    name: z.literal("money"),
    decimals: z.union([z.literal(0), z.literal(2)]).optional(),
    thousands: z.boolean().optional(),
  }),
  /** Look the value up in a table: { "meetup": "Networking" }. `otherwise` when it isn't there (else: no value). */
  z.object({ name: z.literal("map"), table: z.record(z.string(), z.string()), otherwise: z.string().optional() }),
  /** A list joined into one text: ["ai", "fintech"] -> "ai, fintech". */
  z.object({ name: z.literal("join"), separator: z.string() }),
  /** Text built from several values: "{{event.venueName}}, {{event.address}}". Empty parts and their separators are dropped. */
  z.object({ name: z.literal("template"), template: z.string().min(1) }),
  /** true/false as the platform's words: { yes: "Yes", no: "No" }. */
  z.object({ name: z.literal("boolean"), yes: z.string(), no: z.string() }),
  /** Always this value, whatever the event says (e.g. a "Public" visibility option). */
  z.object({ name: z.literal("fixed"), value: z.string() }),
  /** The first item of a list. */
  z.object({ name: z.literal("first") }),
  /** Upper, lower or Title Case. */
  z.object({ name: z.literal("case"), to: z.enum(["upper", "lower", "title"]) }),
]);
export type Transform = z.infer<typeof transformSchema>;
export type TransformName = Transform["name"];

// ---------------------------------------------------------------------------
// Finding pages and controls
// ---------------------------------------------------------------------------

/**
 * How to recognise a page (a step of the form, or the "published" page).
 * Every part given must match. Give at least one.
 */
export const pageMatchSchema = z
  .object({
    /** Regex on the address path + query, e.g. "^/organizations/events/create". */
    url: regex.optional(),
    /** Regex on the main heading (the first visible h1, else h2), case ignored. */
    heading: regex.optional(),
    /** A CSS selector that must exist on the page. */
    selector: z.string().min(1).optional(),
    /** Regex on the page's visible text, case ignored. Slowest; use last. */
    text: regex.optional(),
  })
  .refine((m) => m.url || m.heading || m.selector || m.text, "Give at least one of url, heading, selector or text.");
export type PageMatch = z.infer<typeof pageMatchSchema>;

/**
 * How to find one control. Tried in this order, first hit wins:
 * selector, name, testId, label, placeholder.
 * Prefer what a platform keeps stable (labels people read, name attributes,
 * test ids) over generated class names, which change on every deploy.
 */
export const findSchema = z
  .object({
    selector: z.string().min(1).optional(),
    /** The control's name attribute. */
    name: z.string().min(1).optional(),
    /** data-testid, data-test, data-qa or data-automation (platforms use different ones). */
    testId: z.string().min(1).optional(),
    /** Regex on the control's label (its <label>, aria-label or aria-labelledby text), case ignored. */
    label: regex.optional(),
    /** Regex on the placeholder, case ignored. */
    placeholder: regex.optional(),
    /** When several controls match, which one (0 = first). */
    nth: z.int().min(0).optional(),
    /** Only look inside this element (a section of the page). */
    within: z.string().min(1).optional(),
  })
  .refine(
    (f) => f.selector || f.name || f.testId || f.label || f.placeholder,
    "Give at least one of selector, name, testId, label or placeholder.",
  );
export type Find = z.infer<typeof findSchema>;

export const INPUT_KINDS = [
  "text", // <input> of any text-like type, typed into
  "textarea",
  "select", // a real <select>
  "radio", // a group of radio buttons; the option is picked by value or label
  "checkbox", // ticked when the value is true / "yes" / non-empty, unticked when false
  "date", // <input type="date"> (value YYYY-MM-DD), or a text box with a date transform
  "time", // <input type="time"> (value HH:mm), or a text box with a time transform
  "richtext", // a contenteditable editor (ProseMirror, Draft.js, Quill...)
  "combobox", // a scripted dropdown: opened with the mouse, option clicked by its text
  "calendar", // a date box that only takes a day clicked in its calendar: opened, moved to the month, the day clicked (value YYYY-MM-DD, no date transform)
  "autocomplete", // a search box that suggests as you type (an address): typed into, then the best suggestion clicked
  "tags", // a box that makes a chip of each typed word (tags, keywords): each value typed and Enter pressed; values already shown are skipped
  "file", // an upload box (a picture): the value is an address the extension downloads (event.coverUrl), then gives to the <input type=file> (or drops on the box). May be hidden, as upload inputs usually are
  "click", // not a box: a button or tab to press (e.g. "Add ticket"); the value only decides whether to press. A toggle already on is left alone
] as const;
export const inputKindSchema = z.enum(INPUT_KINDS);
export type InputKind = z.infer<typeof inputKindSchema>;

/** Only fill this rule when a value in the listing source meets a condition. */
export const conditionSchema = z
  .object({
    source: z.string().min(1),
    equals: z.union([z.string(), z.number(), z.boolean()]).optional(),
    oneOf: z.array(z.string()).optional(),
    notEmpty: z.boolean().optional(),
  })
  .refine((c) => c.equals !== undefined || c.oneOf || c.notEmpty !== undefined, "Give equals, oneOf or notEmpty.");
export type Condition = z.infer<typeof conditionSchema>;

/** One box on the platform's form, and the Iventis value that goes in it. */
export const fieldRuleSchema = z.object({
  /** Unique key inside the pack, e.g. "title", "start-date". Used in reports and the drift baseline. */
  field: z.string().regex(/^[a-z0-9][a-z0-9-]*$/, "Use lower-case letters, digits and dashes."),
  /** What the organiser reads in the fill report: "Event title". */
  label: z.string().min(1),
  /** The page id (from `pages`) this box is on. */
  page: z.string().min(1),
  /** Dotted path into the listing source: "event.title", "tickets.0.price". Not needed for kind "click" or a "fixed" transform. */
  source: z.string().min(1).optional(),
  kind: inputKindSchema,
  find: findSchema,
  /** Applied in order to the source value. */
  transform: z.array(transformSchema).optional(),
  /** For select, radio and combobox: match the option by its value or by its visible text (default text). */
  optionMatch: z.enum(["value", "text"]).optional(),
  /** For select: when the list has only one real option, pick it whatever the value. */
  soleOption: z.boolean().optional(),
  /** Wait up to this long (ms) for the control to appear or become visible, e.g. after a previous answer reveals it. */
  waitMs: z.int().min(0).max(10_000).optional(),
  /**
   * Only fill when this holds (e.g. venue boxes only when event.format is "in_person").
   * A list means every condition must hold (e.g. a paid ticket AND a currency the platform takes).
   */
  when: z.union([conditionSchema, z.array(conditionSchema).min(1)]).optional(),
  /** Missing on the page isn't a problem worth showing (e.g. a box the platform only sometimes shows). */
  optional: z.boolean().optional(),
  /** Leave this box out of drift checks (it comes and goes by design). */
  driftExempt: z.boolean().optional(),
});
export type FieldRule = z.infer<typeof fieldRuleSchema>;

export const pageSchema = z.object({
  /** Short id, e.g. "basics", "details", "tickets", "publish". */
  id: z.string().regex(/^[a-z0-9][a-z0-9-]*$/),
  /** What the organiser reads: "Basic info". */
  name: z.string().min(1),
  match: pageMatchSchema,
});
export type PackPage = z.infer<typeof pageSchema>;

// ---------------------------------------------------------------------------
// Reading the published listing back
// ---------------------------------------------------------------------------

export const successSchema = z.object({
  /** How to recognise the page the platform shows once the event is published. */
  match: pageMatchSchema,
  /** Regex on the full address with one capture group: the platform's id for the event. */
  idPattern: regex.optional(),
  /** Where the public listing lives, with {{id}} from idPattern: "https://www.eventbrite.com/e/{{id}}". */
  listingUrlTemplate: z.string().min(1).optional(),
  /** Or: a link on the success page that points at the public listing. */
  listingLink: z.string().min(1).optional(),
});
export type SuccessRule = z.infer<typeof successSchema>;

// ---------------------------------------------------------------------------
// Reading guests back: the platform's attendee list (two-way, D-72)
// ---------------------------------------------------------------------------

/**
 * What can be read about one attendee. `email` is required (it is how a
 * person is matched to an Iventis contact); the rest are read when the
 * platform shows them.
 *   ref        the platform's own id for the attendee (or ticket); best for following changes
 *   orderRef   the order (booking) number; with the email it makes a ref when there's no attendee id
 *   name       the full name, or firstName + lastName
 *   ticket     the ticket type's name, matched to the event's ticket types by name
 *   orderedAt  when they booked (any date the browser can read, e.g. "Dec 22, 2026 4:05 PM")
 *   amountPaid what they paid, as shown ("₦4,500.00", "Free"): turned into kobo/cents
 *   status     the platform's word for it, turned into attending / cancelled / refunded by `status`
 */
export const ATTENDEE_FIELDS = [
  "ref",
  "orderRef",
  "name",
  "firstName",
  "lastName",
  "email",
  "phone",
  "ticket",
  "orderedAt",
  "amountPaid",
  "currency",
  "status",
] as const;
export const attendeeFieldSchema = z.enum(ATTENDEE_FIELDS);
export type AttendeeField = z.infer<typeof attendeeFieldSchema>;

/** One value inside a table row: an element in the row (or the row itself), its text or an attribute, optionally cut with a regex. */
export const cellSchema = z.object({
  /** CSS selector inside the row. Leave out to read the row itself. */
  selector: z.string().min(1).optional(),
  /** Read this attribute instead of the text, e.g. "href" or "data-id". */
  attr: z.string().min(1).optional(),
  /** Regex applied to the text; its first capture group (or the whole match) is kept. */
  pattern: regex.optional(),
});
export type Cell = z.infer<typeof cellSchema>;

export const attendeesRuleSchema = z
  .object({
    /** Where one event's attendee list is, with {{id}} = the listing's id on the platform (listings.external_id). */
    urlTemplate: z.string().min(1),
    /** How to recognise the attendee page (it may still be loading: the reader waits up to waitMs). */
    page: pageMatchSchema,
    /**
     * Regex on the full address with one capture group: the event's id on the
     * platform. Lets the extension notice the organiser opening an attendee
     * page by themselves and bring the guests in quietly.
     */
    idPattern: regex.optional(),
    /** How long to wait for the page (and its list) to appear, in ms (default 10 s). */
    waitMs: z.int().min(0).max(30_000).optional(),
    /**
     * Preferred: the platform's CSV export. Either a link with an href (the reader downloads it with the
     * organiser's own sign-in), or buttons to press (`run`) after which the browser downloads the file:
     * the extension catches that download, reads it and removes it from the Downloads folder.
     */
    export: z
      .object({
        link: findSchema.optional(),
        run: z
          .object({
            /** Pressed in order, each waited for (e.g. "Export", then "Export CSV" in the dialog that opens). */
            clicks: z.array(findSchema).min(1).max(5),
            /** How long the platform may take to make the file, in ms (default 60 s). */
            waitMs: z.int().min(1000).max(180_000).optional(),
          })
          .optional(),
        /**
         * Where the platform keeps the finished file, when it is not on one of the pack's hosts
         * (e.g. its cloud storage). The extension asks the organiser for access to these too.
         */
        fileHosts: z.array(z.string().regex(/^(\*\.)?[a-z0-9-]+(\.[a-z0-9-]+)+$/, "A host name.")).max(5).optional(),
        /** Regex on the column header for each field, case ignored: { email: "^email", name: "^(attendee )?name$" }. */
        columns: z.partialRecord(attendeeFieldSchema, regex),
        /** Which other columns are the organiser's questions: "rest" (every column not used above) or regexes on headers. */
        answers: z.union([z.literal("rest"), z.array(regex)]).optional(),
        /** With answers "rest": columns that are never questions (the platform's own: event name, seating...). */
        ignore: z.array(regex).optional(),
      })
      .refine((e) => e.link || e.run, "Give the export's link or the buttons to press (run).")
      .optional(),
    /** Otherwise (or when the export fails): read the list on the page, row by row, page by page. */
    table: z
      .object({
        /** CSS selector matching each attendee's row. */
        row: z.string().min(1),
        cells: z.partialRecord(attendeeFieldSchema, cellSchema),
        /** The organiser's questions shown in the row, by the label to save them under. */
        answers: z.array(z.object({ label: z.string().min(1), cell: cellSchema })).optional(),
        /** The "Next page" button. Missing, hidden or disabled = this is the last page. */
        next: findSchema.optional(),
        /** Never read more pages than this (default 50). */
        maxPages: z.int().min(1).max(200).optional(),
      })
      .optional(),
    /**
     * The export lists only people who are attending (cancelled and refunded bookings are left out,
     * as on Eventbrite): someone Iventis saw attending before who is missing from a complete export
     * has cancelled. Only applied to a full export, never to a table read, and never when the export is empty.
     */
    absentMeansCancelled: z.boolean().optional(),
    /** Regexes on the status text (case ignored). Anything else counts as attending. */
    status: z.object({ cancelled: regex.optional(), refunded: regex.optional() }).optional(),
  })
  .refine((r) => r.export || r.table, "Give export, table, or both.")
  .refine((r) => r.urlTemplate.includes("{{id}}"), { message: "urlTemplate needs {{id}}.", path: ["urlTemplate"] })
  .refine((r) => !r.export || r.export.columns.email, { message: "Map the email column.", path: ["export", "columns", "email"] })
  .refine((r) => !r.table || r.table.cells.email, { message: "Map the email cell.", path: ["table", "cells", "email"] });
export type AttendeesRule = z.infer<typeof attendeesRuleSchema>;

// ---------------------------------------------------------------------------
// Drift: what the form looked like when it was recorded
// ---------------------------------------------------------------------------

/** One mapped box as it was seen: there or not, its kind, its label. */
export const anchorSchema = z.object({
  field: z.string(),
  present: z.boolean(),
  kind: z.string().nullable(),
  label: z.string().nullable(),
  /**
   * The box only shows once an earlier rule has clicked something open (an
   * accordion, like Eventbrite's "Event Overview"): it is checked just before
   * it is filled, not when the step loads.
   */
  later: z.boolean().optional(),
});
export type Anchor = z.infer<typeof anchorSchema>;

/** A page's fingerprint: the mapped boxes plus how many controls the page has. */
export const fingerprintSchema = z.object({
  controlCount: z.int().min(0),
  anchors: z.array(anchorSchema),
});
export type Fingerprint = z.infer<typeof fingerprintSchema>;

export const driftThresholdsSchema = z.object({
  /** More than this share of the recorded boxes gone = major (default 0.34). */
  majorMissingRatio: z.number().min(0).max(1).default(0.34),
  /** The page's number of controls may differ by this much before it is mentioned (default 3). */
  controlTolerance: z.int().min(0).default(3),
});
export type DriftThresholds = z.infer<typeof driftThresholdsSchema>;

// ---------------------------------------------------------------------------
// The pack
// ---------------------------------------------------------------------------

/** "www.eventbrite.com" or "*.eventbrite.com" (any sub-domain, and the bare domain). */
const hostSchema = z
  .string()
  .regex(/^(\*\.)?[a-z0-9-]+(\.[a-z0-9-]+)+$/, "A host name such as www.eventbrite.com or *.eventbrite.com.");

export const sitePackSchema = z
  .object({
    schema: z.literal(PACK_SCHEMA_VERSION),
    /** The platform's id, also the value of ?src= on tracked links: "eventbrite". */
    id: z.string().regex(/^[a-z0-9][a-z0-9-]{1,39}$/),
    name: z.string().min(1),
    /** Changed whenever anything in the pack changes: "2026-12-22.1". Saved with each listing. */
    version: z.string().regex(/^\d{4}-\d{2}-\d{2}\.\d+$/, "Use the date and a number: 2026-12-22.1"),
    /** draft: being made, never served; published: served to everyone; retired: no longer offered. */
    status: z.enum(["draft", "published", "retired"]),
    /** Only served outside production (the practice platform used in tests and demos). */
    internal: z.boolean().optional(),
    hosts: z.array(hostSchema).min(1),
    /** Where creating an event starts on the platform. */
    startUrl: z.url({ protocol: /^https?$/ }),
    /** A colour for the platform's chip in the panel. */
    color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
    /** Notes for the organiser shown before filling ("Sign in to Eventbrite first."). */
    tips: z.array(z.string()).optional(),
    /** The platform's limits, for writing copy that fits (Ivy, Phase 4). */
    limits: z
      .object({ title: z.int().positive().optional(), summary: z.int().positive().optional(), description: z.int().positive().optional() })
      .optional(),
    pages: z.array(pageSchema).min(1),
    fields: z.array(fieldRuleSchema),
    success: successSchema,
    /** How to read the event's attendees back into Iventis. Leave out when the platform has no attendee list to read. */
    attendees: attendeesRuleSchema.optional(),
    /** Fingerprint of each page when recorded, by page id. Missing = never checked (a warning, not a block). */
    baseline: z.record(z.string(), fingerprintSchema).default({}),
    drift: driftThresholdsSchema.optional(),
    /**
     * Where the nightly checks (extension/scripts/check-packs.ts) open each step,
     * by page id. A step that only exists inside a saved event names it with
     * {{draft}}: the checker puts in the id of a draft kept on the test account
     * (CHECKS_DRAFTS), or leaves the step unchecked when there is none.
     * Left out: the checker opens startUrl for the first step only.
     */
    checks: z.object({ pages: z.record(z.string(), z.string().min(1)) }).optional(),
  })
  .superRefine((pack, ctx) => {
    const pageIds = new Set(pack.pages.map((p) => p.id));
    if (pageIds.size !== pack.pages.length) ctx.addIssue({ code: "custom", path: ["pages"], message: "Two pages have the same id." });
    const seen = new Set<string>();
    pack.fields.forEach((f, i) => {
      if (seen.has(f.field)) ctx.addIssue({ code: "custom", path: ["fields", i, "field"], message: `"${f.field}" is used twice.` });
      seen.add(f.field);
      if (!pageIds.has(f.page)) ctx.addIssue({ code: "custom", path: ["fields", i, "page"], message: `No page "${f.page}".` });
      const fixed = f.transform?.some((t) => t.name === "fixed" || t.name === "template");
      if (!f.source && f.kind !== "click" && !fixed) {
        ctx.addIssue({ code: "custom", path: ["fields", i, "source"], message: "Give a source (or a fixed/template transform)." });
      }
    });
    for (const id of Object.keys(pack.baseline)) {
      if (!pageIds.has(id)) ctx.addIssue({ code: "custom", path: ["baseline", id], message: `No page "${id}".` });
    }
    const startHost = (() => {
      try {
        return new URL(pack.startUrl).hostname;
      } catch {
        return null;
      }
    })();
    if (startHost && !pack.hosts.some((h) => hostMatches(h, startHost))) {
      ctx.addIssue({ code: "custom", path: ["startUrl"], message: "startUrl is not on one of the pack's hosts." });
    }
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
    if (pack.attendees) {
      let host: string | null = null;
      try {
        host = new URL(pack.attendees.urlTemplate.replace("{{id}}", "1")).hostname;
      } catch {
        host = null;
      }
      if (!host || !pack.hosts.some((h) => hostMatches(h, host))) {
        ctx.addIssue({ code: "custom", path: ["attendees", "urlTemplate"], message: "attendees.urlTemplate is not on one of the pack's hosts." });
      }
    }
  });
export type SitePack = z.infer<typeof sitePackSchema>;
/** A pack as written in a JSON file, before defaults are filled in. */
export type SitePackInput = z.input<typeof sitePackSchema>;

/** The short form listed to the extension and the web app (no rules). */
export type SitePackSummary = Pick<SitePack, "id" | "name" | "version" | "hosts" | "startUrl" | "color" | "tips"> & {
  internal: boolean;
  /** The pack can read the event's attendees back ("Bring in guests"). */
  readsGuests: boolean;
  /** Other hosts needed to read guests: where the platform keeps its export files (asked for with the pack's hosts). */
  fileHosts: string[];
};

export function summarizePack(pack: SitePack): SitePackSummary {
  return {
    readsGuests: !!pack.attendees,
    fileHosts: pack.attendees?.export?.fileHosts ?? [],
    id: pack.id,
    name: pack.name,
    version: pack.version,
    hosts: pack.hosts,
    startUrl: pack.startUrl,
    color: pack.color,
    tips: pack.tips,
    internal: pack.internal ?? false,
  };
}

export { hostMatches, hostPermissions, packForUrl } from "./hosts.ts";
