# 17. Reading guests back from the platforms

**Goal:** the extension works both ways. Guide 16 made it **list** an event on a platform. This guide makes it **read the people who booked there back into Iventis**:

1. On a live listing, the organiser presses **Bring in guests** in the extension's side panel. Or they simply open the event's attendee list on the platform themselves.
2. The extension opens (or uses) the platform's **attendee page** while the organiser is signed in there, and reads every booking. It uses the platform's **CSV export** when there is one, else the **table on the page, page by page**.
3. For each person it reads: name, email, phone, ticket type, the answers to the organiser's questions, order date, amount paid, and status (attending, cancelled, refunded).
4. Iventis saves them:
   - everyone becomes a **contact**, with no duplicates (matched by email);
   - attending people join the **guest list** with the platform as their source. The door scanner and check-in include them. Nobody is added twice.
   - **no ticket email** goes out, because the platform already sent theirs.
   - **cancellations and refunds** on the platform take the guest off the list, unless they were checked in already, came another way, or hold another booking.
5. The event page shows, per platform, how many people booked there and when the list was last read. It also lists each booking with its answers.

There are no platform APIs here (D-63). The extension reads what the organiser can see in their own browser, as they are signed in.

**Time:** about 4–5 hours.

**Before you start:**
- Guides 15 and 16 are done.
- `npm run packs:sync` shows the practice pack.
- The extension builds.
- You have listed one event on the practice platform at least once (guide 16, Part J), so you know the flow.

## How it fits together

```
 Side panel: "Bring in guests"                    Organiser opens an attendee page themselves
        │ guests:read                                      │ (tabs.onUpdated, page complete)
        ▼                                                  ▼
 ┌──────────────────── service worker (background/reads.ts) ─────────────────────────┐
 │ startRead: pack + listing's externalId → open attendee page (background tab)       │
 │ maybeAutoRead: URL → pack (hosts) → idPattern → live listing? → not read in 5 min? │
 │ keeps each read in chrome.storage.session "reads"                                 │
 └───────────┬───────────────────────────────────────────────▲───────────────────────┘
             │ injects reader.js                              │ reader:result (people)
             ▼                                                │
 Platform tab: reader.js ── waits for the list ── readAttendees (engine/read.ts)
                                     CSV export (fetch with the organiser's sign-in)
                                     or the table, pressing "Next" page by page
                            ── toAttendees (@iventis/site-pack) ── checks and tidies
             │
             ▼ POST /api/v1/extension/events/{id}/listings/{platform}/attendees   (≤ 500 a request)
 ┌──────────────────── backend/src/services/attendees.ts ────────────────────────────┐
 │ contacts (upsertContacts) → guest list (register, source = platform)              │
 │ status changes: cancelled/refunded → guest cancelled (with exceptions)            │
 │ platform_attendees: the platform's own record (ticket, answers, paid, status)     │
 │ listing.attendees_read_at, activity line when something changed                   │
 └────────────────────────────────────────────────────────────────────────────────────┘
```

Words used in this guide:
- **Attendee page:** the platform's list of people who booked one event (Eventbrite calls it "Attendee list" or "Orders").
- **Read / reading:** one pass over a platform's attendee page by the extension.
- **ref:** what follows one booking between reads. It is the platform's attendee id, else "order number:email", else the email.
- **Read back (two-way):** information flowing from the platform into Iventis, the opposite way to listing.

Decision for this guide: **D-72** in `DECISIONS.md`.

The rules that shaped it:
- **The platform is the truth for its own bookings, but only when something changes.** A read follows a booking's status change on the platform (attending → cancelled, cancelled → attending). It never undoes what the organiser decided in Iventis since the last change. For example, if the organiser takes someone off the list in Iventis, the next read doesn't put them back while the platform still says "attending".
- **Never remove someone who is really coming.**
  - A guest who has been checked in stays.
  - A guest who also registered another way (your page, added by hand) stays.
  - A person with another live booking on the same listing stays.
- **No ticket from us.** The platform already sent one. Iventis's guest list and door scanner still include them: at the door they are found by name or email.
- **No capacity check.** The platform sold the place. Refusing it in Iventis would only make the guest list wrong. The ticket's "sold" number includes them, which is the truth.
- **Read with the organiser's own sign-in.** The reader runs in the organiser's tab. The CSV export is downloaded by a content script `fetch`, which carries the platform site's cookies. Iventis never sees platform passwords or cookies.
- **Quiet by default.** An automatic read that changes nothing leaves no line in the activity log.

---

## Part A: The pack format for attendee pages

A site pack (guide 15) gets an optional `attendees` section. It says:
- where an event's attendee page is (`urlTemplate`, with `{{id}}` = the listing's id on the platform, saved when the event was published, `listings.external_id`);
- how to recognise that page once its list is drawn (`page`);
- how to read the event's id from an attendee page's address (`idPattern`), for automatic reads;
- how to read people:
  - `export`: the CSV export link, plus which column is which (regexes on the headers);
  - `table`: a selector for each row, a "cell" for each field, the answers, and the "Next page" control;
- which status words mean cancelled or refunded.

### A1. The schema

In `packages/site-pack/src/schema.ts`, add this section above "Drift":

```ts
// ---------------------------------------------------------------------------
// Reading guests back: the platform's attendee list (two-way, D-72)
// ---------------------------------------------------------------------------

export const ATTENDEE_FIELDS = [
  "ref", "orderRef", "name", "firstName", "lastName", "email",
  "phone", "ticket", "orderedAt", "amountPaid", "currency", "status",
] as const;
export const attendeeFieldSchema = z.enum(ATTENDEE_FIELDS);
export type AttendeeField = z.infer<typeof attendeeFieldSchema>;

/** One value inside a table row: an element in the row (or the row itself), its text or an attribute, optionally cut with a regex. */
export const cellSchema = z.object({
  selector: z.string().min(1).optional(),
  attr: z.string().min(1).optional(),
  pattern: regex.optional(),
});
export type Cell = z.infer<typeof cellSchema>;

export const attendeesRuleSchema = z
  .object({
    urlTemplate: z.string().min(1),
    page: pageMatchSchema,
    idPattern: regex.optional(),
    waitMs: z.int().min(0).max(30_000).optional(),
    export: z
      .object({
        link: findSchema,
        columns: z.partialRecord(attendeeFieldSchema, regex),
        answers: z.union([z.literal("rest"), z.array(regex)]).optional(),
      })
      .optional(),
    table: z
      .object({
        row: z.string().min(1),
        cells: z.partialRecord(attendeeFieldSchema, cellSchema),
        answers: z.array(z.object({ label: z.string().min(1), cell: cellSchema })).optional(),
        next: findSchema.optional(),
        maxPages: z.int().min(1).max(200).optional(),
      })
      .optional(),
    status: z.object({ cancelled: regex.optional(), refunded: regex.optional() }).optional(),
  })
  .refine((r) => r.export || r.table, "Give export, table, or both.")
  .refine((r) => r.urlTemplate.includes("{{id}}"), { message: "urlTemplate needs {{id}}.", path: ["urlTemplate"] })
  .refine((r) => !r.export || r.export.columns.email, { message: "Map the email column.", path: ["export", "columns", "email"] })
  .refine((r) => !r.table || r.table.cells.email, { message: "Map the email cell.", path: ["table", "cells", "email"] });
export type AttendeesRule = z.infer<typeof attendeesRuleSchema>;
```

The real file has a comment on every field; copy those too.

Then make three changes to the pack schema:
1. In `sitePackSchema`, after `success`, add `attendees: attendeesRuleSchema.optional(),`.
2. In its `superRefine`, check that the attendee page is on one of the pack's own hosts. A pack must never send the reader to another site:

```ts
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
```

3. In the short form served to the extension (`SitePackSummary` and `summarizePack`), add `readsGuests: boolean` (set to `!!pack.attendees`). The side panel uses it to show "Bring in guests" only where it works.

Why **email is required**: it is how a person becomes one contact in Iventis (D-30). A row without a usable email is skipped and counted, never guessed.

Why **both export and table**: an export is complete in one request and doesn't depend on how the page is drawn. Some platforms have no export, or put it behind a button that emails the file. The reader tries the export first and falls back to the table when the export is missing or fails (for example, because it came back as a sign-in page).

### A2. Turning what the platform shows into records (pure functions)

New file `packages/site-pack/src/attendees.ts`. It has no zod and no DOM, so the extension's bundles stay small and it is tested in plain Node. It contains:
- `parseCsv`: RFC 4180 (quotes, `""`, new lines inside quotes, CRLF, a byte-order mark, `;` files).
- `rowsFromCsv`: finds each field's column by header regex and keeps the rest as answers when `answers: "rest"`.
- `parseMoneyMinor`: `"₦4,500.00"` → `450000`, `"Free"` → `0`, `"4.500,50 €"` → `450050`.
- `currencyOf`: an ISO code, or a symbol such as ₦, £ or €.
- `parseWhen`: any date the browser reads, plus day-first `22/12/2026`.
- `statusOf`: refund is checked first, because a refund is also a cancellation.
- `toAttendees`: checks emails, builds names from first and last name, builds the `ref`, trims to the API's limits, and keeps the last row per `ref`.

```ts
/**
 * Reading guests back from a platform (two-way listing, D-72): turning what
 * the platform shows (a CSV export, or rows of a table) into attendee
 * records Iventis can save.
 *
 * Pure functions, no zod and no DOM, so the extension bundles stay small and
 * everything here is tested in plain Node (tests/attendees.test.ts). The DOM
 * part (finding rows and cells on the page, pressing "Next") lives in the
 * extension: extension/src/engine/read.ts.
 *
 * The flow:
 *   CSV text ──rowsFromCsv──▶ RawAttendee[] ─┐
 *   table rows (extension) ─▶ RawAttendee[] ─┴─toAttendees──▶ AttendeeRecord[] + skipped
 */
import type { AttendeeField, AttendeesRule } from "./schema.ts";

export const ATTENDEE_STATUSES = ["attending", "cancelled", "refunded"] as const;
export type AttendeeStatus = (typeof ATTENDEE_STATUSES)[number];

/** One person as read from the platform, before it is checked. */
export type RawAttendee = {
  fields: Partial<Record<AttendeeField, string>>;
  /** The organiser's own questions: { "Company": "Paystack", "Dietary needs": "None" }. */
  answers: Record<string, string>;
};

/** One person, ready to send to Iventis (POST .../listings/{platform}/attendees). */
export type AttendeeRecord = {
  /** The platform's id for this attendee, or "<order>:<email>", or the email: what follows the same person between reads. */
  ref: string;
  name: string;
  /** Lower-case. */
  email: string;
  phone: string | null;
  ticket: string | null;
  /** ISO 8601, or null when the platform's date couldn't be read. */
  orderedAt: string | null;
  /** In the smallest unit (kobo, cents); 0 for free; null when not shown. */
  amountPaid: number | null;
  /** ISO code when the platform shows one ("NGN"); else null (the event's currency is used). */
  currency: string | null;
  status: AttendeeStatus;
  answers: Record<string, string>;
};

export type SkippedAttendee = { row: number; reason: string };

/** Limits, kept in step with the API's checks (backend/src/schemas/extension.ts). */
export const ATTENDEE_LIMITS = { ref: 200, name: 200, phone: 40, ticket: 120, answers: 40, answerLabel: 120, answerValue: 1000 } as const;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Whitespace squeezed to single spaces, trimmed. */
export const squeeze = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim();

const cut = (s: string, n: number) => (s.length > n ? s.slice(0, n) : s);

/** The attendee page's address for one event: urlTemplate with {{id}} replaced. */
export function attendeesUrl(rule: Pick<AttendeesRule, "urlTemplate">, externalId: string): string {
  return rule.urlTemplate.replace("{{id}}", encodeURIComponent(externalId));
}

/** The event's id on the platform, read from an attendee page's address with idPattern (or null). */
export function attendeePageId(rule: Pick<AttendeesRule, "idPattern">, href: string): string | null {
  if (!rule.idPattern) return null;
  try {
    return new RegExp(rule.idPattern).exec(href)?.[1] ?? null;
  } catch {
    return null;
  }
}

/**
 * "₦4,500.00" -> 450000, "$12" -> 1200, "Free" / "0" -> 0, "" -> null.
 * The amount is taken as the main unit (naira, dollars) and turned into the
 * smallest (kobo, cents). A comma followed by exactly two digits at the end
 * ("4.500,00") is read as the decimal comma some countries use.
 */
export function parseMoneyMinor(text: string | null | undefined): number | null {
  const s = squeeze(text);
  if (!s) return null;
  if (/^(free|gratis|complimentary|comp|—|-|n\/a)$/i.test(s)) return 0;
  let digits = s.replace(/[^\d.,-]/g, "");
  if (!/\d/.test(digits)) return null;
  if (/,\d{2}$/.test(digits) && !/\.\d{2}$/.test(digits)) digits = digits.replace(/\./g, "").replace(",", ".");
  else digits = digits.replace(/,/g, "");
  const value = Number.parseFloat(digits);
  if (!Number.isFinite(value)) return null;
  return Math.round(Math.abs(value) * 100);
}

/** A three-letter currency code in the text ("NGN 4,500", "4500 USD"), else from a symbol (₦ $ £ €), else null. */
export function currencyOf(text: string | null | undefined): string | null {
  const s = squeeze(text);
  const code = /\b([A-Z]{3})\b/.exec(s)?.[1];
  if (code) return code;
  const symbols: Record<string, string> = { "₦": "NGN", "£": "GBP", "€": "EUR", "₵": "GHS", KSh: "KES", R: "ZAR", $: "USD" };
  for (const [sym, iso] of Object.entries(symbols)) {
    if (sym.length === 1 ? s.includes(sym) : s.startsWith(sym)) return iso;
  }
  return null;
}

/** Any date the browser can read -> ISO 8601; "22/12/2026" (day first) too. Null when it can't be read. */
export function parseWhen(text: string | null | undefined): string | null {
  const s = squeeze(text);
  if (!s) return null;
  const dmy = /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[ ,T]+(\d{1,2}):(\d{2}))?/.exec(s);
  if (dmy && Number(dmy[1]) > 12) {
    const [, d, m, y, hh = "0", mm = "0"] = dmy;
    const at = new Date(Number(y), Number(m) - 1, Number(d), Number(hh), Number(mm));
    return Number.isNaN(at.getTime()) ? null : at.toISOString();
  }
  const at = new Date(s.replace(/\s+at\s+/i, " "));
  return Number.isNaN(at.getTime()) ? null : at.toISOString();
}

/** The platform's status word -> attending / cancelled / refunded (refunded is checked first: a refund is also a cancellation). */
export function statusOf(text: string | null | undefined, rule: AttendeesRule["status"]): AttendeeStatus {
  const s = squeeze(text);
  if (!s) return "attending";
  const refunded = rule?.refunded ?? "refund";
  const cancelled = rule?.cancelled ?? "cancel|void|declin|removed";
  if (new RegExp(refunded, "i").test(s)) return "refunded";
  if (new RegExp(cancelled, "i").test(s)) return "cancelled";
  return "attending";
}

/**
 * Checks and tidies the people read from one platform. Rows without a usable
 * email are skipped (with the row number and why); a person seen twice keeps
 * their last row (a later page of the list is newer).
 */
export function toAttendees(raws: RawAttendee[], rule: Pick<AttendeesRule, "status">): { attendees: AttendeeRecord[]; skipped: SkippedAttendee[] } {
  const byRef = new Map<string, AttendeeRecord>();
  const skipped: SkippedAttendee[] = [];
  raws.forEach((raw, i) => {
    const row = i + 1;
    const f = raw.fields;
    const email = squeeze(f.email).toLowerCase();
    if (!email) return skipped.push({ row, reason: "No email" });
    if (email.length > 254 || !EMAIL_RE.test(email)) return skipped.push({ row, reason: `"${cut(email, 60)}" isn't an email address` });
    const name = squeeze(f.name) || squeeze(`${f.firstName ?? ""} ${f.lastName ?? ""}`) || email.split("@")[0]!;
    const orderRef = squeeze(f.orderRef);
    const ref = squeeze(f.ref) || (orderRef ? `${orderRef}:${email}` : email);
    const answers: Record<string, string> = {};
    for (const [label, value] of Object.entries(raw.answers)) {
      const l = cut(squeeze(label), ATTENDEE_LIMITS.answerLabel);
      const v = cut(squeeze(value), ATTENDEE_LIMITS.answerValue);
      if (l && v && Object.keys(answers).length < ATTENDEE_LIMITS.answers) answers[l] = v;
    }
    const money = f.amountPaid ?? "";
    const record: AttendeeRecord = {
      ref: cut(ref, ATTENDEE_LIMITS.ref),
      name: cut(name, ATTENDEE_LIMITS.name),
      email,
      phone: cut(squeeze(f.phone), ATTENDEE_LIMITS.phone) || null,
      ticket: cut(squeeze(f.ticket), ATTENDEE_LIMITS.ticket) || null,
      orderedAt: parseWhen(f.orderedAt),
      amountPaid: parseMoneyMinor(money),
      currency: (squeeze(f.currency).toUpperCase().match(/^[A-Z]{3}$/)?.[0] ?? currencyOf(money)) || null,
      status: statusOf(f.status, rule.status),
      answers,
    };
    byRef.delete(record.ref); // keep insertion order = the last time we saw them
    byRef.set(record.ref, record);
  });
  return { attendees: [...byRef.values()], skipped };
}

// ---------------------------------------------------------------------------
// CSV exports
// ---------------------------------------------------------------------------

/**
 * Reads CSV text (RFC 4180: quoted fields, "" inside quotes, new lines inside
 * quotes, \r\n or \n). A byte-order mark at the start is dropped. Empty lines
 * are skipped. Separator: comma, or semicolon when the header has more of them.
 */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^\uFEFF/, "");
  const firstLine = src.slice(0, src.search(/\r?\n|$/));
  const sep = (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ";" : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i]!;
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"' && field === "") quoted = true;
    else if (c === sep) {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(field);
      if (row.some((v) => v.trim())) rows.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  row.push(field);
  if (row.some((v) => v.trim())) rows.push(row);
  return rows;
}

/**
 * The people in a platform's CSV export, using the pack's column rules.
 * Throws an Error people can read when the file has no rows or no email column.
 */
export function rowsFromCsv(csv: string, rule: NonNullable<AttendeesRule["export"]>): RawAttendee[] {
  const [header, ...rows] = parseCsv(csv);
  if (!header) throw new Error("The export is empty.");
  const heads = header.map((h) => squeeze(h));
  const used = new Set<number>();
  const index: Partial<Record<AttendeeField, number>> = {};
  for (const [field, pattern] of Object.entries(rule.columns) as [AttendeeField, string][]) {
    const re = new RegExp(pattern, "i");
    const i = heads.findIndex((h, n) => !used.has(n) && re.test(h));
    if (i >= 0) {
      index[field] = i;
      used.add(i);
    }
  }
  if (index.email === undefined) throw new Error("The export has no email column the site pack recognises.");
  const answerCols: number[] =
    rule.answers === "rest"
      ? heads.map((_, i) => i).filter((i) => !used.has(i) && heads[i])
      : (rule.answers ?? []).flatMap((p) => {
          const re = new RegExp(p, "i");
          return heads.map((h, i) => (!used.has(i) && re.test(h) ? i : -1)).filter((i) => i >= 0);
        });
  return rows.map((cells) => {
    const fields: RawAttendee["fields"] = {};
    for (const [field, i] of Object.entries(index) as [AttendeeField, number][]) fields[field] = cells[i] ?? "";
    const answers: Record<string, string> = {};
    for (const i of answerCols) if (cells[i]?.trim()) answers[heads[i]!] = cells[i]!;
    return { fields, answers };
  });
}
```

### A3. The record as the API checks it

New file `packages/site-pack/src/attendee-schema.ts`. The API trusts no client, so it checks every record again with zod. `.strict()` refuses unknown keys:

```ts
/**
 * The attendee record as the API checks it (POST /extension/events/{id}/listings/{platform}/attendees).
 * The extension builds records with toAttendees() (attendees.ts), which
 * already keeps to these limits; the API checks again because it trusts no
 * client.
 */
import { z } from "zod";
import { ATTENDEE_LIMITS, ATTENDEE_STATUSES } from "./attendees.ts";

export const attendeeRecordSchema = z
  .object({
    ref: z.string().trim().min(1).max(ATTENDEE_LIMITS.ref),
    name: z.string().trim().min(1).max(ATTENDEE_LIMITS.name),
    email: z.string().trim().toLowerCase().max(254).regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, "Not an email address."),
    phone: z.string().trim().max(ATTENDEE_LIMITS.phone).nullable(),
    ticket: z.string().trim().max(ATTENDEE_LIMITS.ticket).nullable(),
    orderedAt: z.iso.datetime({ offset: true }).nullable(),
    amountPaid: z.int().min(0).max(1_000_000_000_00).nullable(),
    currency: z.string().regex(/^[A-Z]{3}$/).nullable(),
    status: z.enum(ATTENDEE_STATUSES),
    answers: z
      .record(z.string().max(ATTENDEE_LIMITS.answerLabel), z.string().max(ATTENDEE_LIMITS.answerValue))
      .refine((a) => Object.keys(a).length <= ATTENDEE_LIMITS.answers, `At most ${ATTENDEE_LIMITS.answers} answers.`),
  })
  .strict();
export type AttendeeRecordInput = z.infer<typeof attendeeRecordSchema>;
```

Export both new files from `packages/site-pack/src/index.ts`:

```ts
export * from "./attendees.ts";
export * from "./attendee-schema.ts";
```

The extension imports `@iventis/site-pack/attendees` directly (the zod-free subpath, D-68); the backend imports the package root.

### A4. Tests

New file `packages/site-pack/tests/attendees.test.ts`:

```ts
/**
 * Reading guests back from a platform: CSV exports, money, dates, statuses,
 * and the attendees rule in a pack.
 */
import { describe, expect, it } from "vitest";
import {
  attendeePageId,
  attendeeRecordSchema,
  attendeesUrl,
  currencyOf,
  parseCsv,
  parseMoneyMinor,
  parseWhen,
  rowsFromCsv,
  sitePackSchema,
  statusOf,
  toAttendees,
  type SitePackInput,
} from "../src/index.ts";

describe("parseCsv", () => {
  it("reads quotes, doubled quotes, new lines in quotes, CRLF and a BOM", () => {
    const csv = '\uFEFFName,Email,Note\r\n"Okafor, Amara",amara@x.com,"said ""hi""\nthen left"\r\n\r\nTunde,tunde@x.com,\n';
    expect(parseCsv(csv)).toEqual([
      ["Name", "Email", "Note"],
      ["Okafor, Amara", "amara@x.com", 'said "hi"\nthen left'],
      ["Tunde", "tunde@x.com", ""],
    ]);
  });
  it("uses semicolons when the header has more of them", () => {
    expect(parseCsv("Name;Email\nAda;ada@x.com")).toEqual([["Name", "Email"], ["Ada", "ada@x.com"]]);
  });
});

describe("values", () => {
  it("turns money into the smallest unit", () => {
    expect(parseMoneyMinor("₦4,500.00")).toBe(450000);
    expect(parseMoneyMinor("$12")).toBe(1200);
    expect(parseMoneyMinor("4.500,50 €")).toBe(450050);
    expect(parseMoneyMinor("Free")).toBe(0);
    expect(parseMoneyMinor("")).toBeNull();
    expect(parseMoneyMinor("n/a")).toBe(0);
    expect(parseMoneyMinor("pending")).toBeNull();
  });
  it("finds the currency", () => {
    expect(currencyOf("NGN 4,500")).toBe("NGN");
    expect(currencyOf("₦4,500")).toBe("NGN");
    expect(currencyOf("£20")).toBe("GBP");
    expect(currencyOf("4500")).toBeNull();
  });
  it("reads dates, day-first ones too", () => {
    expect(parseWhen("2026-12-22T15:05:00Z")).toBe("2026-12-22T15:05:00.000Z");
    expect(parseWhen("Dec 22, 2026 at 4:05 PM")).not.toBeNull();
    expect(parseWhen("22/12/2026 16:05")).toBe(new Date(2026, 11, 22, 16, 5).toISOString());
    expect(parseWhen("yesterday-ish")).toBeNull();
  });
  it("maps status words, refunds first", () => {
    expect(statusOf("Attending", undefined)).toBe("attending");
    expect(statusOf("Cancelled", undefined)).toBe("cancelled");
    expect(statusOf("Refunded (cancelled)", undefined)).toBe("refunded");
    expect(statusOf("Not going", { cancelled: "not going" })).toBe("cancelled");
    expect(statusOf("", undefined)).toBe("attending");
  });
});

describe("rowsFromCsv + toAttendees", () => {
  const rule = {
    link: { selector: "a.export" },
    columns: { ref: "^attendee #", orderRef: "^order #", firstName: "^first name", lastName: "^last name", email: "^email", ticket: "^ticket", orderedAt: "^order date", amountPaid: "^paid", status: "^status" },
    answers: "rest" as const,
  };
  const csv = [
    "Order #,Attendee #,First Name,Last Name,Email,Ticket Type,Order Date,Paid,Status,Company,How did you hear?",
    "5001,A1,Amara,Okafor,AMARA@x.com ,Early bird,2026-12-20T10:00:00Z,₦4500.00,Attending,Paystack,Twitter",
    "5002,,Kemi,Bello,kemi@x.com,Regular,2026-12-21T11:00:00Z,₦6000.00,Refunded,,",
    "5003,A3,No,Email,,Regular,,,Attending,,",
    "5004,A4,Bad,Email,not-an-email,Regular,,,Attending,,",
    "5001,A1,Amara,Okafor,amara@x.com,Early bird,2026-12-20T10:00:00Z,₦4500.00,Cancelled,Paystack,Twitter",
  ].join("\n");

  it("reads columns by header and keeps the other columns as answers", () => {
    const raws = rowsFromCsv(csv, rule);
    expect(raws).toHaveLength(5);
    expect(raws[0]!.fields.email).toBe("AMARA@x.com ");
    expect(raws[0]!.answers).toEqual({ Company: "Paystack", "How did you hear?": "Twitter" });
  });

  it("checks people, skips rows without a usable email and keeps the last row per person", () => {
    const { attendees, skipped } = toAttendees(rowsFromCsv(csv, rule), {});
    expect(skipped).toEqual([
      { row: 3, reason: "No email" },
      { row: 4, reason: '"not-an-email" isn\'t an email address' },
    ]);
    expect(attendees.map((a) => [a.ref, a.status])).toEqual([
      ["5002:kemi@x.com", "refunded"],
      ["A1", "cancelled"],
    ]);
    const amara = attendees[1]!;
    expect(amara).toMatchObject({ name: "Amara Okafor", email: "amara@x.com", ticket: "Early bird", amountPaid: 450000, currency: "NGN" });
    expect(attendeeRecordSchema.safeParse(amara).success).toBe(true);
  });

  it("explains an export without an email column", () => {
    expect(() => rowsFromCsv("Name\nAda", rule)).toThrow(/no email column/);
  });
});

describe("the attendees rule in a pack", () => {
  const base: SitePackInput = {
    schema: 1,
    id: "demo",
    name: "Demo",
    version: "2026-12-22.1",
    status: "published",
    hosts: ["*.demo.test"],
    startUrl: "https://www.demo.test/create",
    pages: [{ id: "basics", name: "Basics", match: { url: "^/create" } }],
    fields: [],
    success: { match: { url: "^/done" } },
  };
  const attendees = {
    urlTemplate: "https://www.demo.test/manage/{{id}}/attendees",
    page: { url: "^/manage/\\d+/attendees" },
    idPattern: "/manage/(\\d+)/attendees",
    table: { row: "tr.attendee", cells: { email: { selector: ".email" } } },
  };

  it("accepts a good rule and builds the address", () => {
    const pack = sitePackSchema.parse({ ...base, attendees });
    expect(attendeesUrl(pack.attendees!, "42")).toBe("https://www.demo.test/manage/42/attendees");
    expect(attendeePageId(pack.attendees!, "https://www.demo.test/manage/42/attendees?page=2")).toBe("42");
  });

  it("refuses a rule without {{id}}, an email, or on another site", () => {
    const issues = (a: object) => sitePackSchema.safeParse({ ...base, attendees: a }).error?.issues.map((i) => i.message) ?? [];
    expect(issues({ ...attendees, urlTemplate: "https://www.demo.test/attendees" })).toContain("urlTemplate needs {{id}}.");
    expect(issues({ ...attendees, table: { row: "tr", cells: { name: {} } } })).toContain("Map the email cell.");
    expect(issues({ ...attendees, urlTemplate: "https://evil.test/{{id}}" })).toContain("attendees.urlTemplate is not on one of the pack's hosts.");
    expect(issues({ urlTemplate: attendees.urlTemplate, page: attendees.page })).toContain("Give export, table, or both.");
  });
});
```

Run `npx vitest run` in `packages/site-pack`. Expect **26 passed** (15 from before, 11 new).

---

## Part B: The database

### B1. Tables

In `backend/src/db/schema/extension.ts`, make three changes:
1. Import `contacts` and `registrations` from `./guests.ts`.
2. Add a column to `listings`:

```ts
    // When the extension last read the platform's attendee list ("Bring in guests")
    attendeesReadAt: timestamp({ withTimezone: true, precision: 3 }),
```

3. Add a new table, `platform_attendees`. It has one row per booking per listing, as the platform last showed it. The unique index on `(listing_id, ref)` is what lets a second read update rows instead of adding them again.

```ts
export const platformAttendees = pgTable(
  "platform_attendees",
  {
    id: text().primaryKey(), // pat_...
    workspaceId: text().notNull().references(() => workspace.id, { onDelete: "cascade" }),
    listingId: text().notNull().references(() => listings.id, { onDelete: "cascade" }),
    eventId: text().notNull().references(() => events.id, { onDelete: "cascade" }),
    platform: text().notNull(),
    ref: text().notNull(),
    contactId: text().notNull().references(() => contacts.id, { onDelete: "cascade" }),
    registrationId: text().references(() => registrations.id, { onDelete: "set null" }),
    email: text().notNull(),
    name: text().notNull(),
    phone: text(),
    ticketName: text(),
    status: text().notNull(), // attending | cancelled | refunded
    amountPaidMinor: integer(),
    currency: text(),
    orderedAt: timestamp({ withTimezone: true, precision: 3 }),
    answers: jsonb().$type<Record<string, string>>().notNull().default({}),
    firstSeenAt: timestamp({ withTimezone: true, precision: 3 }).notNull().defaultNow(),
    lastSeenAt: timestamp({ withTimezone: true, precision: 3 }).notNull().defaultNow(),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("platform_attendees_listing_ref_idx").on(t.listingId, t.ref),
    index("platform_attendees_event_idx").on(t.eventId, t.platform, t.status),
    index("platform_attendees_registration_idx").on(t.registrationId),
    index("platform_attendees_contact_idx").on(t.contactId),
  ],
);
```

Add `"pat"` to `IdPrefix` in `backend/src/lib/id.ts`.

### B2. Migration

```bash
cd backend
npx drizzle-kit generate --name attendees_read_back
npm run db:migrate
```

The generated file is `backend/src/db/migrations/0009_attendees_read_back.sql`:

```sql
CREATE TABLE "platform_attendees" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"listing_id" text NOT NULL,
	"event_id" text NOT NULL,
	"platform" text NOT NULL,
	"ref" text NOT NULL,
	"contact_id" text NOT NULL,
	"registration_id" text,
	"email" text NOT NULL,
	"name" text NOT NULL,
	"phone" text,
	"ticket_name" text,
	"status" text NOT NULL,
	"amount_paid_minor" integer,
	"currency" text,
	"ordered_at" timestamp (3) with time zone,
	"answers" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"first_seen_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN "attendees_read_at" timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "platform_attendees" ADD CONSTRAINT "platform_attendees_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "platform_attendees" ADD CONSTRAINT "platform_attendees_listing_id_listings_id_fk" FOREIGN KEY ("listing_id") REFERENCES "public"."listings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "platform_attendees" ADD CONSTRAINT "platform_attendees_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "platform_attendees" ADD CONSTRAINT "platform_attendees_contact_id_contacts_id_fk" FOREIGN KEY ("contact_id") REFERENCES "public"."contacts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "platform_attendees" ADD CONSTRAINT "platform_attendees_registration_id_registrations_id_fk" FOREIGN KEY ("registration_id") REFERENCES "public"."registrations"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "platform_attendees_listing_ref_idx" ON "platform_attendees" USING btree ("listing_id","ref");--> statement-breakpoint
CREATE INDEX "platform_attendees_event_idx" ON "platform_attendees" USING btree ("event_id","platform","status");--> statement-breakpoint
CREATE INDEX "platform_attendees_registration_idx" ON "platform_attendees" USING btree ("registration_id");--> statement-breakpoint
CREATE INDEX "platform_attendees_contact_idx" ON "platform_attendees" USING btree ("contact_id");
```

The test database is migrated by the test setup (guide 06), so there's nothing to do for it.

### B3. Guest sources for platforms

A guest read back has the platform as its `registrations.source`. The guest list, Contacts filters, the dashboard and CSV exports all use the fixed list `GUEST_SOURCES`, so every platform that reads guests must be on it.

In `backend/src/schemas/guest.ts`:
- add `eventio: "Event.io"` and `practice: "Practice platform"` to `GUEST_SOURCES`;
- add `"eventio"` to `ORGANISER_SOURCES`;
- add this function:

```ts
/** A site pack's platform id as a guest source, or null when Iventis has no source for it yet (add it to GUEST_SOURCES). */
export function platformSource(platform: string): GuestSource | null {
  return Object.hasOwn(GUEST_SOURCES, platform) && !["page", "manual", "import", "walk_in"].includes(platform) ? (platform as GuestSource) : null;
}
```

`npm run packs:sync` now refuses a pack that has `attendees` when its id isn't a guest source (`readPackFiles` in `backend/src/services/site-packs.ts`):

```ts
      if (parsed.data.attendees && !platformSource(parsed.data.id)) {
        return { file, problems: [`attendees: add "${parsed.data.id}" to GUEST_SOURCES (backend/src/schemas/guest.ts) before reading guests back.`] };
      }
```

TypeScript then points at every `Record<GuestSource, …>` that needs the new keys. Add colours and icons:
- `SOURCE_PILL` in `frontend/src/components/app/people-ui.tsx`;
- `SOURCE_ICON` in `frontend/src/app/(app)/dashboard/page.tsx`.

The seed's source type also excludes `practice` (see `backend/scripts/seed.ts`).

> **Adding a new platform later** (Luma, say): add its id to `GUEST_SOURCES` and give it a pill colour and an icon. Then write the pack. That is the only code change a new platform needs on the Iventis side; the extension needs none.

---

## Part C: The API

### C1. Pack serving moves to its own file

`loadPacks()` and `findPack()` used to live in `services/extension.ts`. The new attendees service needs them too, so they move to `backend/src/services/packs.ts`. They do **not** go in `site-packs.ts`: that file reads the pack *files* and works out its folder path with `import.meta.dirname` when it loads, and that value is undefined inside the Next.js bundle. `next build` then fails with `The "paths[0]" argument must be of type string`. `site-packs.ts` stays for scripts only.

```ts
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
```

In `services/extension.ts`, delete the two functions, import them with `import { findPack, loadPacks } from "./packs.ts";`, and drop the now-unused `sitePackSchema` and `showInternalPacks` imports.

### C2. Shapes

In `backend/src/schemas/extension.ts`:
- `siteSummarySchema` gets `readsGuests: z.boolean()`.
- A new `listingGuestsSchema` holds attending, cancelled and refunded counts, `paidMinor`, `currency` and `readAt`. It is added to `listingSchema` as `guests`.
- `extensionEventSchema.listings` also picks `externalId` and `guests`, so the side panel knows them.
- New: `saveAttendeesSchema` (at most `MAX_ATTENDEES_PER_REQUEST` = 500 records), `saveAttendeesResultSchema`, `liveListingsQuerySchema`, `liveListingSchema` and `platformAttendeeSchema`.

The full block, as it is in the file:

```ts
// --- Reading guests back (two-way, D-72) ---------------------------------------

export const MAX_ATTENDEES_PER_REQUEST = 500;

export const saveAttendeesSchema = z
  .object({
    packVersion: z.string().max(40),
    attendees: z.array(attendeeRecordSchema).max(MAX_ATTENDEES_PER_REQUEST),
    skipped: z.int().min(0).max(100_000).optional(),
    via: z.enum(["button", "auto"]).optional(),
  })
  .strict();

export const saveAttendeesResultSchema = z.object({
  received: z.number(),      // people in this request, repeats removed
  newGuests: z.number(),     // added to the guest list now
  alreadyGuests: z.number(), // on the list some other way already; not added twice
  cancelled: z.number(),     // taken off the list (cancelled/refunded on the platform)
  keptOnList: z.number(),    // cancelled there but kept (checked in, or another source)
  newContacts: z.number(),
  guests: listingGuestsSchema, // the listing's totals after this request
});

export const liveListingsQuerySchema = z.object({ platform: siteParamsSchema.shape.id });
export const liveListingSchema = z.object({
  id: z.string(), eventId: z.string(), eventTitle: z.string(), platform: z.string(),
  externalId: z.string(), url: z.string().nullable(), attendeesReadAt: iso.nullable(),
});
export const platformAttendeeSchema = z.object({
  id: z.string(), platform: z.string(), name: z.string(), email: z.string(),
  phone: z.string().nullable(), ticket: z.string().nullable(),
  status: z.enum(["attending", "cancelled", "refunded"]),
  amountPaidMinor: z.number().nullable(), currency: z.string().nullable(),
  orderedAt: iso.nullable(), answers: z.record(z.string(), z.string()),
  guestId: z.string().nullable(), lastSeenAt: iso,
});
```

### C3. The service

New file `backend/src/services/attendees.ts`. Read the top comment first: it is the whole behaviour in words. Inside `saveAttendees`, in one transaction:

1. The listing is locked (`for update`), so two reads of one listing can't interleave. It must be `live`; otherwise the result is 422 `listing_not_live`.
2. Repeats of one `ref` in the request: the last wins.
3. **Contacts:** one entry per email. One person with two bookings must be a single row in the upsert. Postgres refuses `ON CONFLICT DO UPDATE` touching the same row twice in one statement (error 21000), which a test caught.
4. **Joining the list:** attending bookings that are new, or were not attending before. Their ticket is matched by name (case and spaces ignored); if there's no match and the event has exactly one ticket type, that one is used, else none. They go through the same `register()` as every other way in, with `source` = the platform. `register()` leaves people already registered alone, so they count as `alreadyGuests`.
5. **Leaving the list:** bookings that became cancelled or refunded (or are new and already cancelled). Each is checked against the person's registration. It is cancelled only when:
   - it is `registered`;
   - its source is this platform;
   - it isn't checked in;
   - the person holds no other attending booking on this listing (in this request or saved before).

   Otherwise it counts as `keptOnList`, but only when the status really changed now.
6. **The platform's record:** upserted on `(listing_id, ref)`, with the registration it made or matched.
7. `listings.attendees_read_at` = now. An activity line is written only when something changed.
8. The listing's totals are counted inside the transaction, so they include this request.

```ts
/**
 * Reading guests back from the platforms (two-way listing, D-72).
 *
 * The extension reads an event's attendee list on a platform (Eventbrite,
 * the practice platform...) while the organiser is signed in there, and
 * sends the people here in parts of up to 500. For each person:
 *
 *   1. they become a contact (found by email; known contacts keep their
 *      details, empty ones are filled in: upsertContacts, D-30)
 *   2. while the platform says "attending", they are a guest of the event,
 *      with the platform as the source, so the door scanner and the guest
 *      list include them. Someone already on the list (registered on the
 *      event page too, say) is not added twice.
 *   3. the platform's own record is kept in platform_attendees: ticket,
 *      answers to the organiser's questions, order date, amount paid, status.
 *
 * Changes on the platform follow, but only when the platform's status
 * CHANGES (so an organiser's own decision in Iventis isn't undone by the
 * next read):
 *   attending -> cancelled/refunded  the guest is taken off the list, unless
 *                                    they were checked in already, came from
 *                                    another source, or hold another booking
 *   cancelled -> attending           they are put back on the list
 *
 * Iventis sends no ticket email to these guests: the platform already gave
 * them their ticket. Capacity isn't enforced either: the platform sold the
 * place, so refusing it here would only make the guest list wrong.
 */
import { and, asc, count, desc, eq, inArray, isNotNull, ne, notInArray, sql } from "drizzle-orm";
import type { WorkspaceContext } from "../api/context.ts";
import { errors } from "../api/errors.ts";
import { db } from "../db/client.ts";
import { events, listingActivity, listings, platformAttendees, registrations, ticketTypes } from "../db/schema/index.ts";
import { newId } from "../lib/id.ts";
import type {
  ListingGuestsDto,
  LiveListingDto,
  PlatformAttendeeDto,
  SaveAttendeesInput,
  SaveAttendeesResult,
} from "../schemas/extension.ts";
import { platformSource } from "../schemas/guest.ts";
import { findEventRow } from "./events.ts";
import { register } from "./guests.ts";
import { upsertContacts } from "./people.ts";
import { findPack } from "./packs.ts";

type AttendeeRow = typeof platformAttendees.$inferSelect;

const EMPTY_GUESTS: ListingGuestsDto = { attending: 0, cancelled: 0, refunded: 0, paidMinor: 0, currency: null, readAt: null };

/** Name of a ticket as people type it: lower-case, single spaces. */
const ticketKey = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();

/**
 * Per listing: how many people the platform shows as attending, cancelled
 * and refunded, and what the attending ones paid. Keyed by listing id.
 */
export async function guestsByListing(listingRows: Array<{ id: string; attendeesReadAt: Date | null }>): Promise<Map<string, ListingGuestsDto>> {
  const out = new Map<string, ListingGuestsDto>();
  for (const l of listingRows) out.set(l.id, { ...EMPTY_GUESTS, readAt: l.attendeesReadAt?.toISOString() ?? null });
  if (!listingRows.length) return out;
  const rows = await db
    .select({
      listingId: platformAttendees.listingId,
      status: platformAttendees.status,
      n: count(),
      paid: sql<number>`coalesce(sum(${platformAttendees.amountPaidMinor}), 0)::int`,
      currency: sql<string | null>`max(${platformAttendees.currency})`,
    })
    .from(platformAttendees)
    .where(inArray(platformAttendees.listingId, listingRows.map((l) => l.id)))
    .groupBy(platformAttendees.listingId, platformAttendees.status);
  for (const r of rows) {
    const g = out.get(r.listingId)!;
    if (r.status === "attending") Object.assign(g, { attending: r.n, paidMinor: r.paid, currency: r.currency });
    if (r.status === "cancelled") g.cancelled = r.n;
    if (r.status === "refunded") g.refunded = r.n;
  }
  return out;
}

/** GET /extension/listings?platform=: this workspace's live listings on a platform with the platform's id for each (newest first, at most 200). */
export async function liveListings(ctx: WorkspaceContext, platform: string): Promise<LiveListingDto[]> {
  const rows = await db
    .select({
      id: listings.id,
      eventId: listings.eventId,
      eventTitle: events.title,
      platform: listings.platform,
      externalId: listings.externalId,
      url: listings.url,
      attendeesReadAt: listings.attendeesReadAt,
    })
    .from(listings)
    .innerJoin(events, eq(events.id, listings.eventId))
    .where(
      and(
        eq(listings.workspaceId, ctx.workspace.id),
        eq(listings.platform, platform),
        eq(listings.status, "live"),
        isNotNull(listings.externalId),
        ne(events.status, "archived"),
      ),
    )
    .orderBy(desc(listings.publishedAt))
    .limit(200);
  return rows.map((r) => ({ ...r, externalId: r.externalId!, attendeesReadAt: r.attendeesReadAt?.toISOString() ?? null }));
}

/** One line for the activity log, or null when nothing changed (quiet automatic reads leave no trace). */
function activityLine(r: SaveAttendeesResult, platformName: string, skipped: number): string | null {
  const parts: string[] = [];
  if (r.newGuests) parts.push(`${r.newGuests} new guest${r.newGuests === 1 ? "" : "s"}`);
  if (r.cancelled) parts.push(`${r.cancelled} cancelled`);
  if (r.keptOnList) parts.push(`${r.keptOnList} cancelled there but kept (checked in or registered another way)`);
  if (!parts.length) return null;
  const skip = skipped ? `; ${skipped} row${skipped === 1 ? "" : "s"} without a usable email skipped` : "";
  return `Brought in from ${platformName}: ${parts.join(", ")}${skip}`;
}

/**
 * POST /extension/events/{id}/listings/{platform}/attendees: saves the
 * people the extension read from the platform (see the top of this file).
 */
export async function saveAttendees(ctx: WorkspaceContext, eventRef: string, platform: string, input: SaveAttendeesInput): Promise<SaveAttendeesResult> {
  const pack = await findPack(platform);
  const source = platformSource(pack.id);
  if (!pack.attendees || !source) throw errors.businessRule("cant_read_guests", `Iventis can't read guests from ${pack.name} yet.`);
  const event = await findEventRow(ctx, eventRef);
  const now = new Date();

  return db.transaction(async (tx) => {
    const [listing] = await tx
      .select()
      .from(listings)
      .where(and(eq(listings.eventId, event.id), eq(listings.platform, pack.id)))
      .for("update");
    if (!listing || listing.status !== "live") {
      throw errors.businessRule("listing_not_live", `Publish the event on ${pack.name} with the extension first, then bring its guests in.`);
    }

    // The same booking twice in one request: the last one wins (a later page of the list is newer).
    const people = [...new Map(input.attendees.map((a) => [a.ref, a])).values()];
    const result: SaveAttendeesResult = { received: people.length, newGuests: 0, alreadyGuests: 0, cancelled: 0, keptOnList: 0, newContacts: 0, guests: EMPTY_GUESTS };

    if (people.length) {
      const before = new Map(
        (
          await tx
            .select()
            .from(platformAttendees)
            .where(and(eq(platformAttendees.listingId, listing.id), inArray(platformAttendees.ref, people.map((p) => p.ref))))
        ).map((r) => [r.ref, r]),
      );

      // 1. Everyone becomes a contact (cancelled bookings too: they are still people who wanted to come).
      //    One entry per email: a person with two bookings is one contact (the first phone number seen is kept).
      const byEmail = new Map<string, { email: string; name: string; phone: string | null }>();
      for (const p of people) {
        const seen = byEmail.get(p.email);
        if (!seen) byEmail.set(p.email, { email: p.email, name: p.name, phone: p.phone });
        else if (!seen.phone && p.phone) seen.phone = p.phone;
      }
      const contacts = await upsertContacts(tx, ctx.workspace.id, [...byEmail.values()], source);
      result.newContacts = [...byEmail.keys()].filter((e) => contacts.get(e)?.created).length;
      const contactOf = (email: string) => contacts.get(email)!.id;

      // 2. Attending people who are new, or were cancelled before, go on the guest list.
      const tickets = await tx.select().from(ticketTypes).where(eq(ticketTypes.eventId, event.id)).orderBy(asc(ticketTypes.position));
      const byName = new Map(tickets.map((t) => [ticketKey(t.name), t.id]));
      const ticketFor = (name: string | null) => (name ? byName.get(ticketKey(name)) : undefined) ?? (tickets.length === 1 ? tickets[0]!.id : null);
      const joining = people.filter((p) => {
        const was = before.get(p.ref);
        return p.status === "attending" && (!was || was.status !== "attending" || !was.registrationId);
      });
      const added = await register(
        tx,
        { workspaceId: ctx.workspace.id, userId: ctx.user.id },
        event,
        [...new Map(joining.map((p) => [contactOf(p.email), { contactId: contactOf(p.email), ticketTypeId: ticketFor(p.ticket) }])).values()],
        source,
      );
      result.newGuests = added.size;
      result.alreadyGuests = new Set(joining.map((p) => contactOf(p.email)).filter((id) => !added.has(id))).size;

      // The guest (registration) of each person, whoever added them.
      const contactIds = [...new Set(people.map((p) => contactOf(p.email)))];
      const regs = new Map(
        (
          await tx
            .select({ id: registrations.id, contactId: registrations.contactId, source: registrations.source, status: registrations.status, checkedInAt: registrations.checkedInAt })
            .from(registrations)
            .where(and(eq(registrations.eventId, event.id), inArray(registrations.contactId, contactIds)))
        ).map((r) => [r.contactId, r]),
      );

      // 3. Bookings that became cancelled or refunded on the platform take the guest off the list,
      //    unless they still hold another booking here, came another way, or were checked in already.
      const stillBooked = new Set(people.filter((p) => p.status === "attending").map((p) => contactOf(p.email)));
      const leaving = people.filter((p) => p.status !== "attending" && (!before.has(p.ref) || before.get(p.ref)!.status === "attending"));
      if (leaving.length) {
        const otherBookings = await tx
          .select({ contactId: platformAttendees.contactId })
          .from(platformAttendees)
          .where(
            and(
              eq(platformAttendees.listingId, listing.id),
              eq(platformAttendees.status, "attending"),
              inArray(platformAttendees.contactId, leaving.map((p) => contactOf(p.email))),
              notInArray(platformAttendees.ref, people.map((p) => p.ref)),
            ),
          );
        for (const r of otherBookings) stillBooked.add(r.contactId);
      }
      const cancelIds = new Set<string>();
      for (const p of leaving) {
        const reg = regs.get(contactOf(p.email));
        if (!reg || reg.status !== "registered" || stillBooked.has(reg.contactId)) continue;
        if (reg.source === source && !reg.checkedInAt) cancelIds.add(reg.id);
        else if (before.get(p.ref)?.status === "attending") result.keptOnList++;
      }
      if (cancelIds.size) {
        await tx.update(registrations).set({ status: "cancelled", cancelledAt: now }).where(inArray(registrations.id, [...cancelIds]));
      }
      result.cancelled = cancelIds.size;

      // 4. The platform's own record of each booking.
      const values = people.map((p) => {
        const contactId = contactOf(p.email);
        const reg = regs.get(contactId);
        const linked = p.status === "attending" || (reg && cancelIds.has(reg.id)) ? (reg?.id ?? null) : (before.get(p.ref)?.registrationId ?? null);
        return {
          id: newId("pat"),
          workspaceId: ctx.workspace.id,
          listingId: listing.id,
          eventId: event.id,
          platform: pack.id,
          ref: p.ref,
          contactId,
          registrationId: linked,
          email: p.email,
          name: p.name,
          phone: p.phone,
          ticketName: p.ticket,
          status: p.status,
          amountPaidMinor: p.amountPaid,
          currency: p.currency ?? (p.amountPaid !== null ? event.currency : null),
          orderedAt: p.orderedAt ? new Date(p.orderedAt) : null,
          answers: p.answers,
          lastSeenAt: now,
        };
      });
      for (let i = 0; i < values.length; i += 250) {
        await tx
          .insert(platformAttendees)
          .values(values.slice(i, i + 250))
          .onConflictDoUpdate({
            target: [platformAttendees.listingId, platformAttendees.ref],
            set: {
              contactId: sql`excluded.contact_id`,
              registrationId: sql`excluded.registration_id`,
              email: sql`excluded.email`,
              name: sql`excluded.name`,
              phone: sql`excluded.phone`,
              ticketName: sql`excluded.ticket_name`,
              status: sql`excluded.status`,
              amountPaidMinor: sql`excluded.amount_paid_minor`,
              currency: sql`excluded.currency`,
              orderedAt: sql`excluded.ordered_at`,
              answers: sql`excluded.answers`,
              lastSeenAt: sql`excluded.last_seen_at`,
              updatedAt: now,
            },
          });
      }
    }

    await tx.update(listings).set({ attendeesReadAt: now }).where(eq(listings.id, listing.id));
    const line = activityLine(result, pack.name, input.skipped ?? 0);
    if (line) {
      await tx.insert(listingActivity).values({
        id: newId("lac"),
        workspaceId: ctx.workspace.id,
        listingId: listing.id,
        eventId: event.id,
        platform: pack.id,
        kind: "guests",
        message: line,
        actorId: ctx.user.id,
      });
    }
    // Totals as they stand now (read inside the transaction, so they include this request).
    const [totals] = await tx
      .select({
        attending: sql<number>`count(*) filter (where ${platformAttendees.status} = 'attending')::int`,
        cancelled: sql<number>`count(*) filter (where ${platformAttendees.status} = 'cancelled')::int`,
        refunded: sql<number>`count(*) filter (where ${platformAttendees.status} = 'refunded')::int`,
        paid: sql<number>`coalesce(sum(${platformAttendees.amountPaidMinor}) filter (where ${platformAttendees.status} = 'attending'), 0)::int`,
        currency: sql<string | null>`max(${platformAttendees.currency})`,
      })
      .from(platformAttendees)
      .where(eq(platformAttendees.listingId, listing.id));
    result.guests = {
      attending: totals!.attending,
      cancelled: totals!.cancelled,
      refunded: totals!.refunded,
      paidMinor: totals!.paid,
      currency: totals!.currency,
      readAt: now.toISOString(),
    };
    return result;
  });
}

const attendeeDto = (r: AttendeeRow): PlatformAttendeeDto => ({
  id: r.id,
  platform: r.platform,
  name: r.name,
  email: r.email,
  phone: r.phone,
  ticket: r.ticketName,
  status: r.status as PlatformAttendeeDto["status"],
  amountPaidMinor: r.amountPaidMinor,
  currency: r.currency,
  orderedAt: r.orderedAt?.toISOString() ?? null,
  answers: r.answers,
  guestId: r.registrationId,
  lastSeenAt: r.lastSeenAt.toISOString(),
});

/** GET /events/{id}/platform-attendees: everyone read back from the platforms for one event, newest booking first. */
export async function eventPlatformAttendees(ctx: WorkspaceContext, eventRef: string, platform?: string): Promise<PlatformAttendeeDto[]> {
  const event = await findEventRow(ctx, eventRef);
  const rows = await db
    .select()
    .from(platformAttendees)
    .where(and(eq(platformAttendees.eventId, event.id), platform ? eq(platformAttendees.platform, platform) : undefined))
    .orderBy(sql`${platformAttendees.orderedAt} desc nulls last`, desc(platformAttendees.createdAt))
    .limit(2000);
  return rows.map(attendeeDto);
}
```

In `services/extension.ts`:
- `listingDto(row, name, guests?)` adds `guests`;
- `extensionEvents`, `eventListings` and `saveListing` pass `guestsByListing(...)` results in;
- import `guestsByListing` from `./attendees.ts`.

### C4. Endpoints and routes

Append to `backend/src/api/endpoints/extension.ts` and register them in `api/endpoints/index.ts` (`saveAttendees`, `liveListings`, `platformAttendees`):

```ts
export const saveAttendees = defineEndpoint({
  id: "extension.saveAttendees",
  method: "POST",
  path: "/extension/events/{id}/listings/{platform}/attendees",
  summary: "Bring in the people who booked on a platform",
  tag,
  access: "workspace",
  permission: { listing: ["write"], guest: ["write"] },
  extension: true,
  params: listingParamsSchema,
  body: saveAttendeesSchema,
  response: saveAttendeesResultSchema,
  successStatus: 200, // nothing new is created at an address of its own
  rateLimit: { max: 240, window: 3600 },
});

export const liveListings = defineEndpoint({
  id: "extension.liveListings",
  method: "GET",
  path: "/extension/listings",
  summary: "Live listings on one platform, with the platform's id for each",
  tag,
  access: "workspace",
  permission: { listing: ["read"] },
  extension: true,
  query: liveListingsQuerySchema,
  response: z.array(liveListingSchema),
});

export const platformAttendees = defineEndpoint({
  id: "listings.attendees",
  method: "GET",
  path: "/events/{id}/platform-attendees",
  summary: "People read back from the platforms for one event",
  tag: "Listings",
  access: "workspace",
  permission: { guest: ["read"] },
  params: eventParamsSchema,
  query: z.object({ platform: siteParamsSchema.shape.id.optional() }),
  response: z.array(platformAttendeeSchema),
});
```

Notes on the endpoints:
- **Permission:** saving needs both `listing:write` and `guest:write`, because it changes the guest list. Door staff get 403.
- **Who can call:** `platformAttendees` is for the web app only (no `extension: true`).
- **Success status:** without `successStatus: 200`, a POST answers 201.

Route files, one line each:

```ts
/** POST /api/v1/extension/events/{id}/listings/{platform}/attendees */
import { endpoints, handle } from "@iventis/backend/api";
import { saveAttendees } from "@iventis/backend/services/attendees";

export const POST = handle(endpoints.saveAttendees, ({ ctx, params, body }) => saveAttendees(ctx, params.id, params.platform, body));
```

```ts
/** GET /api/v1/extension/listings?platform= */
import { endpoints, handle } from "@iventis/backend/api";
import { liveListings } from "@iventis/backend/services/attendees";

export const GET = handle(endpoints.liveListings, ({ ctx, query }) => liveListings(ctx, query.platform));
```

```ts
/** GET /api/v1/events/{id}/platform-attendees */
import { endpoints, handle } from "@iventis/backend/api";
import { eventPlatformAttendees } from "@iventis/backend/services/attendees";

export const GET = handle(endpoints.platformAttendees, ({ ctx, params, query }) => eventPlatformAttendees(ctx, params.id, query.platform));
```

### C5. Tests

New file `backend/tests/attendees.test.ts`. It covers:
- refusing before the listing is live, and refusing door staff;
- the first read: contacts, guests, ticket matching, an existing guest not added twice, no emails, answers kept, capacity not enforced;
- a second identical read that changes and logs nothing;
- cancellations and refunds, a checked-in guest, an organiser's own cancel, a cancelled booking coming back, and a person with two bookings;
- the totals on every endpoint, and the activity lines;
- refusing bad records.

```ts
/**
 * Reading guests back from a platform (two-way listing, D-72):
 * POST /extension/events/{id}/listings/{platform}/attendees and what it does
 * to contacts, the guest list, check-in, and the listing's totals.
 */
import { and, eq, inArray } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { endpoints, handle } from "../src/api/index.ts";
import { db } from "../src/db/client.ts";
import { contacts, emailOutbox, platformAttendees, registrations } from "../src/db/schema/index.ts";
import * as attendees from "../src/services/attendees.ts";
import * as events from "../src/services/events.ts";
import * as ext from "../src/services/extension.ts";
import * as guests from "../src/services/guests.ts";
import { readPackFiles, savePack } from "../src/services/site-packs.ts";
import { addMember, createWorkspace, request, resetDatabase, signIn, signUp } from "./helpers.ts";

type Route = (r: Request, c: { params: Promise<Record<string, string>> }) => Promise<Response>;

const routes = {
  createEvent: handle(endpoints.createEvent, ({ ctx, body }) => events.createEvent(ctx, body)),
  publish: handle(endpoints.publishEvent, ({ ctx, params }) => events.publishEvent(ctx, params.id)),
  connect: handle(endpoints.connectBrowser, ({ ctx, body }) => ext.connectBrowser(ctx, body)),
  save: handle(endpoints.saveListing, ({ ctx, params, body }) => ext.saveListing(ctx, params.id, params.platform, body)),
  eventListings: handle(endpoints.eventListings, ({ ctx, params }) => ext.eventListings(ctx, params.id)),
  extEvents: handle(endpoints.extensionEvents, ({ ctx }) => ext.extensionEvents(ctx)),
  activity: handle(endpoints.listingActivity, ({ ctx }) => ext.recentActivity(ctx)),
  sites: handle(endpoints.listSites, () => ext.listSites()),
  addGuest: handle(endpoints.addGuest, ({ ctx, params, body }) => guests.addGuest(ctx, params.id, body)),
  cancelGuest: handle(endpoints.cancelGuest, ({ ctx, params }) => guests.cancelGuest(ctx, params.id, params.guestId)),
  attendees: handle(endpoints.saveAttendees, ({ ctx, params, body }) => attendees.saveAttendees(ctx, params.id, params.platform, body)),
  live: handle(endpoints.liveListings, ({ ctx, query }) => attendees.liveListings(ctx, query.platform)),
  people: handle(endpoints.platformAttendees, ({ ctx, params, query }) => attendees.eventPlatformAttendees(ctx, params.id, query.platform)),
};

type Init = Parameters<typeof request>[1] & { token?: string; path?: string };
const call = (route: Route, params: Record<string, string> = {}, init: Init = {}) => {
  const { token, path = "/x", ...rest } = init;
  const headers = { ...(rest.headers ?? {}), ...(token ? { authorization: `Bearer ${token}` } : {}) };
  return route(request(path, { ...rest, headers }), { params: Promise.resolve(params) });
};
const json = async (res: Response) => ({ status: res.status, body: res.status === 204 ? null : await res.json() });

let organiser: string;
let doorStaff: string;
let token: string;
let eventId: string;
let earlyBird: string;

/** One person as the extension sends them (see @iventis/site-pack attendees.ts). */
const person = (ref: string, email: string, over: object = {}) => ({
  ref,
  name: email.split("@")[0]!.replace(".", " "),
  email,
  phone: null,
  ticket: "Early bird",
  orderedAt: "2026-12-20T10:00:00.000Z",
  amountPaid: 450000,
  currency: "NGN",
  status: "attending",
  answers: {},
  ...over,
});

const read = (people: object[], auth: Init = { token }) =>
  call(routes.attendees, { id: eventId, platform: "practice" }, { method: "POST", body: { packVersion: "2026-12-22.4", attendees: people, via: "button" }, ...auth }).then(json);

/** Each email's guest status and source for the event ("missing" = not on the list at all). */
async function guestList(emails: string[]) {
  const rows = await db
    .select({ email: contacts.email, status: registrations.status, source: registrations.source, ticket: registrations.ticketTypeId })
    .from(registrations)
    .innerJoin(contacts, eq(contacts.id, registrations.contactId))
    .where(and(eq(registrations.eventId, eventId), inArray(contacts.email, emails)));
  return Object.fromEntries(emails.map((e) => [e, rows.find((r) => r.email === e) ?? "missing"]));
}

beforeAll(async () => {
  await resetDatabase();
  const o = await signUp("Ola Organiser", "ola@example.test");
  organiser = o.cookie;
  const workspaceId = await createWorkspace(organiser, "List House", "list-house");
  const d = await signUp("Dayo Door", "dayo@example.test");
  await addMember(workspaceId, d.id, "door_staff");
  doorStaff = await signIn("dayo@example.test");
  await savePack((await readPackFiles()).find((f) => f.file === "practice.json")!.pack!);

  const created = await json(
    await call(routes.createEvent, {}, {
      method: "POST",
      cookie: organiser,
      body: {
        title: "Guests Night",
        category: "meetup",
        format: "in_person",
        summary: "s",
        description: "d",
        startsLocal: "2030-06-01T20:00",
        timezone: "Africa/Lagos",
        venueName: "The Hall",
        city: "Lagos",
        currency: "NGN",
        registrationForm: { phone: false, company: false },
        tickets: [
          { name: "Early bird", priceMinor: 450_000, capacity: 2 },
          { name: "Regular", priceMinor: 600_000, capacity: null },
        ],
      },
    }),
  );
  eventId = created.body.id;
  earlyBird = created.body.tickets[0].id;
  await call(routes.publish, { id: eventId }, { method: "POST", cookie: organiser });
  token = (await json(await call(routes.connect, {}, { method: "POST", cookie: organiser, body: { label: "Chrome" } }))).body.token;
});

describe("before the listing is live", () => {
  it("refuses, and door staff can't bring guests in", async () => {
    expect((await read([person("A1", "amara@example.com")])).body.error.code).toBe("listing_not_live");
    expect((await read([], { cookie: doorStaff })).status).toBe(403);
  });

  it("says which platforms can read guests", async () => {
    const sites = await json(await call(routes.sites, {}, { token }));
    expect(sites.body).toEqual([expect.objectContaining({ id: "practice", readsGuests: true })]);
  });
});

describe("bringing guests in", () => {
  beforeAll(async () => {
    const save = (body: object) => call(routes.save, { id: eventId, platform: "practice" }, { method: "PUT", token, body }).then(json);
    await save({ event: "started", packVersion: "2026-12-22.4" });
    await save({ event: "published", packVersion: "2026-12-22.4", url: "http://127.0.0.1:4600/e/100001", externalId: "100001" });
    // Someone the organiser added by hand before the platform's list was read.
    await call(routes.addGuest, { id: eventId }, { method: "POST", cookie: organiser, body: { email: "femi@example.com", name: "Femi Johnson", source: "manual" } });
  });

  it("adds attending people as guests and contacts, keeps the platform's details, sends no ticket", async () => {
    const res = await read([
      person("A1", "amara@example.com", { name: "Amara Okafor", answers: { Company: "Paystack", "How did you hear about us?": "Twitter" }, phone: "+234 803 000 0001" }),
      person("A2", "TUNDE@example.com", { ticket: "  early   BIRD " }),
      person("A3", "kemi@example.com", { ticket: "VIP", amountPaid: 0 }), // no such ticket here: no ticket type
      person("A4", "chidi@example.com", { status: "cancelled" }), // cancelled before we ever saw them
      person("A5", "femi@example.com"), // already on the list (added by hand)
      person("A5", "femi@example.com"), // the same booking twice in one request counts once
    ]);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ received: 5, newGuests: 3, alreadyGuests: 1, cancelled: 0, keptOnList: 0, newContacts: 4 });
    expect(res.body.guests).toMatchObject({ attending: 4, cancelled: 1, refunded: 0, paidMinor: 3 * 450000, currency: "NGN" });

    const list = await guestList(["amara@example.com", "tunde@example.com", "kemi@example.com", "chidi@example.com", "femi@example.com"]);
    expect(list["amara@example.com"]).toMatchObject({ status: "registered", source: "practice", ticket: earlyBird });
    expect(list["tunde@example.com"]).toMatchObject({ status: "registered", ticket: earlyBird }); // names matched loosely, emails lower-cased
    expect(list["kemi@example.com"]).toMatchObject({ status: "registered", ticket: null });
    expect(list["chidi@example.com"]).toBe("missing");
    expect(list["femi@example.com"]).toMatchObject({ status: "registered", source: "manual" }); // not added twice, source kept

    const [amara] = await db.select().from(contacts).where(eq(contacts.email, "amara@example.com"));
    expect(amara).toMatchObject({ name: "Amara Okafor", phone: "+234 803 000 0001", firstSource: "practice" });
    expect(await db.select().from(emailOutbox)).toEqual([]); // the platform sent their tickets, not us

    // Over the Early bird's capacity of 2 (Amara, Tunde, Femi's ticket aside): the platform sold them, so they're kept.
    const people = await json(await call(routes.people, { id: eventId }, { cookie: organiser }));
    expect(people.body).toHaveLength(5);
    expect(people.body.find((p: { email: string }) => p.email === "amara@example.com")).toMatchObject({
      platform: "practice",
      ticket: "Early bird",
      status: "attending",
      amountPaidMinor: 450000,
      answers: { Company: "Paystack", "How did you hear about us?": "Twitter" },
      guestId: expect.stringMatching(/^reg_/),
    });
  });

  it("reading the same list again changes nothing and logs nothing", async () => {
    const before = (await json(await call(routes.activity, {}, { cookie: organiser }))).body.length;
    const res = await read([
      person("A1", "amara@example.com", { name: "Amara Okafor" }),
      person("A2", "tunde@example.com"),
      person("A3", "kemi@example.com", { ticket: "VIP", amountPaid: 0 }),
      person("A4", "chidi@example.com", { status: "cancelled" }),
      person("A5", "femi@example.com"),
    ]);
    expect(res.body).toMatchObject({ newGuests: 0, alreadyGuests: 0, cancelled: 0, newContacts: 0 });
    expect((await json(await call(routes.activity, {}, { cookie: organiser }))).body.length).toBe(before);
  });

  it("follows cancellations and refunds, but never undoes a check-in, another source or the organiser's own choice", async () => {
    // Tunde has arrived; the organiser took Kemi off the list in Iventis.
    await db.update(registrations).set({ checkedInAt: new Date() }).where(eq(registrations.contactId, (await db.select().from(contacts).where(eq(contacts.email, "tunde@example.com")))[0]!.id));
    const kemi = (await json(await call(routes.people, { id: eventId }, { cookie: organiser }))).body.find((p: { email: string }) => p.email === "kemi@example.com");
    await call(routes.cancelGuest, { id: eventId, guestId: kemi.guestId }, { method: "POST", cookie: organiser });

    const res = await read([
      person("A1", "amara@example.com", { status: "refunded" }), // -> off the list
      person("A2", "tunde@example.com", { status: "cancelled" }), // checked in -> kept
      person("A3", "kemi@example.com", { ticket: "VIP" }), // still attending there; the organiser's cancel stands
      person("A4", "chidi@example.com"), // was cancelled, now attending -> on the list
      person("A5", "femi@example.com", { status: "cancelled" }), // added by hand -> kept
    ]);
    expect(res.body).toMatchObject({ newGuests: 1, cancelled: 1, keptOnList: 2 });
    expect(res.body.guests).toMatchObject({ attending: 2, cancelled: 2, refunded: 1 });
    const list = await guestList(["amara@example.com", "tunde@example.com", "kemi@example.com", "chidi@example.com", "femi@example.com"]);
    expect(Object.fromEntries(Object.entries(list).map(([e, r]) => [e, typeof r === "string" ? r : r.status]))).toEqual({
      "amara@example.com": "cancelled",
      "tunde@example.com": "registered",
      "kemi@example.com": "cancelled",
      "chidi@example.com": "registered",
      "femi@example.com": "registered",
    });
  });

  it("keeps a guest who still holds another booking", async () => {
    // Chidi books a second ticket, then cancels the first: still coming.
    const res = await read([person("A6", "chidi@example.com", { ticket: "Regular" }), person("A4", "chidi@example.com", { status: "cancelled" })]);
    expect(res.body).toMatchObject({ cancelled: 0 });
    expect((await guestList(["chidi@example.com"]))["chidi@example.com"]).toMatchObject({ status: "registered" });
    const rows = await db.select().from(platformAttendees).where(eq(platformAttendees.email, "chidi@example.com"));
    expect(rows.map((r) => [r.ref, r.status]).sort()).toEqual([["A4", "cancelled"], ["A6", "attending"]]);
  });

  it("shows the totals on listings, the extension's events and its live-listing lookup, and logs changes", async () => {
    const listings = await json(await call(routes.eventListings, { id: eventId }, { cookie: organiser }));
    expect(listings.body[0].guests).toMatchObject({ attending: 2, cancelled: 3, refunded: 1, readAt: expect.any(String) });
    const extEvents = await json(await call(routes.extEvents, {}, { token }));
    expect(extEvents.body[0].listings[0]).toMatchObject({ platform: "practice", externalId: "100001", guests: { attending: 2 } });
    const live = await json(await call(routes.live, {}, { token, path: "/x?platform=practice" }));
    expect(live.body).toEqual([expect.objectContaining({ eventId, externalId: "100001", eventTitle: "Guests Night" })]);

    const activity = (await json(await call(routes.activity, {}, { cookie: organiser }))).body.map((a: { message: string }) => a.message);
    expect(activity.slice(0, 2)).toEqual([
      "Brought in from Practice platform: 1 new guest, 1 cancelled, 2 cancelled there but kept (checked in or registered another way)",
      "Brought in from Practice platform: 3 new guests",
    ]);
  });

  it("refuses bad records", async () => {
    expect((await read([person("A9", "not-an-email")])).status).toBe(400);
    expect((await read([person("A9", "x@example.com", { status: "maybe" })])).status).toBe(400);
    expect((await read([{ ...person("A9", "x@example.com"), password: "x" }])).status).toBe(400);
  });
});
```

```bash
cd backend && npx vitest run
```

Expect **16 files, 176 tests passed**.

---

## Part D: The practice platform gets an attendee list

The practice platform (D-71) must behave like a real platform's attendee page:
- the list is drawn by script after its data arrives (so the reader has to wait);
- it shows 5 people a page, and "Next" swaps the rows without a page load;
- it has a CSV export link;
- there are buttons to **add a booking**, **cancel** and **refund**, so every change the extension must follow can be tried by hand.

A newly published event starts with 7 bookings; the 7th is already cancelled.

`extension/scripts/practice-site.mjs` (the server):

```js
/**
 * The practice platform: a pretend event platform on http://127.0.0.1:4600,
 * used to try the extension end to end without a real platform account, and
 * in the demo ("Practice platform" site pack, backend/site-packs/practice.json).
 *
 * It behaves like the real ones do, on purpose:
 *   - a create-event form in 4 steps that change WITHOUT a page load (like React apps)
 *   - values kept in the page's own state, updated only by input/change events
 *     (a value set without those events is lost when the step changes)
 *   - a scripted dropdown (start time), a rich-text editor (description),
 *     and an address box that only appears for in-person events
 *   - a "published" page at /events/<number> with a link to the public listing
 *     and one to the event's attendees
 *   - an attendee list at /manage/<number>/attendees (two-way, D-72): drawn by
 *     script after the page loads, 5 people a page with a "Next" button, a CSV
 *     export, and buttons to add, cancel and refund bookings so every change
 *     the extension must follow can be tried
 *
 * Everything is kept in memory while the server runs.
 * Run: npm run practice-site --workspace extension
 */
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = join(dirname(fileURLToPath(import.meta.url)), "practice-site");
const port = Number(process.env.PRACTICE_PORT ?? 4600);
const published = new Map(); // id -> event
const bookings = new Map(); // id -> [booking]

// People who "book" on the practice platform. Example addresses only (example.com never delivers mail).
const PEOPLE = [
  ["Amara", "Okafor", "Paystack", "Twitter"],
  ["Tunde", "Bakare", "Andela", "A friend"],
  ["Kemi", "Adeyemi", "", "Instagram"],
  ["Chidi", "Nwosu", "Flutterwave", "Practice Events"],
  ["Zainab", "Bello", "Kuda", "A friend"],
  ["Femi", "Johnson", "", "LinkedIn"],
  ["Ngozi", "Eze", "Moniepoint", "Twitter"],
  ["Bayo", "Adewale", "Interswitch", "Newsletter"],
  ["Halima", "Musa", "", "Instagram"],
  ["Emeka", "Obi", "Piggyvest", "A friend"],
  ["Funke", "Alade", "Cowrywise", "LinkedIn"],
  ["Segun", "Ojo", "", "Practice Events"],
];

function book(id, n, status = "Attending") {
  const ev = published.get(id) ?? {};
  const [first, last, company, heard] = PEOPLE[n % PEOPLE.length];
  const round = Math.floor(n / PEOPLE.length);
  const price = ev.free || !Number(ev.price) ? 0 : Number(ev.price);
  return {
    attendeeId: `A${id}-${n + 1}`,
    order: String(5000 + n + 1),
    first,
    last,
    email: `${first}.${last}${round ? round + 1 : ""}@example.com`.toLowerCase(),
    phone: `+234 80${String(31234567 + n * 7919).slice(0, 8)}`,
    ticket: ev.ticketName || "General admission",
    orderedAt: new Date(Date.now() - (12 - n) * 3_600_000).toISOString(),
    paid: price,
    status,
    company,
    heard,
  };
}

const money = (naira) => (naira ? `₦${naira.toLocaleString("en-NG", { minimumFractionDigits: 2 })}` : "Free");
const csvCell = (v) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
const shortDate = (iso) =>
  new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });

createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", `http://127.0.0.1:${port}`);
  const send = (status, type, body, extra = {}) => {
    res.writeHead(status, { "content-type": type, "cache-control": "no-store", ...extra });
    res.end(body);
  };
  const json = (status, body) => send(status, "application/json", JSON.stringify(body));

  if (req.method === "POST" && url.pathname === "/api/publish") {
    let body = "";
    for await (const chunk of req) body += chunk;
    const id = String(100000 + published.size + 1);
    published.set(id, JSON.parse(body || "{}"));
    // A new listing starts with 7 bookings; the 7th has already cancelled.
    bookings.set(id, [...Array.from({ length: 6 }, (_, n) => book(id, n)), book(id, 6, "Cancelled")]);
    return json(200, { id });
  }

  // The attendee list's data, and the organiser's changes to it.
  const api = /^\/api\/events\/(\d+)\/attendees(?:\/([^/]+)\/(cancel|refund))?$/.exec(url.pathname);
  if (api) {
    const [, id, attendeeId, action] = api;
    const list = bookings.get(id);
    if (!list) return json(404, { error: "No such event" });
    if (req.method === "POST" && !attendeeId) {
      list.push(book(id, list.length));
      return json(200, list.at(-1));
    }
    if (req.method === "POST" && attendeeId) {
      const b = list.find((x) => x.attendeeId === attendeeId);
      if (!b) return json(404, { error: "No such attendee" });
      b.status = action === "refund" ? "Refunded" : "Cancelled";
      return json(200, b);
    }
    return json(200, { event: published.get(id)?.title ?? "", attendees: list });
  }

  // The CSV export, as platforms offer it ("Export" on the attendee list).
  const csv = /^\/manage\/(\d+)\/attendees\.csv$/.exec(url.pathname);
  if (csv) {
    const list = bookings.get(csv[1]);
    if (!list) return send(404, "text/plain", "Not found");
    const head = ["Order #", "Attendee ID", "First name", "Last name", "Email", "Phone", "Ticket type", "Order date", "Amount paid", "Status", "Company", "How did you hear about us?"];
    const rows = list.map((b) => [b.order, b.attendeeId, b.first, b.last, b.email, b.phone, b.ticket, shortDate(b.orderedAt), money(b.paid), b.status, b.company, b.heard]);
    const text = [head, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n");
    return send(200, "text/csv; charset=utf-8", `\uFEFF${text}\r\n`, { "content-disposition": `attachment; filename="attendees-${csv[1]}.csv"` });
  }

  if (url.pathname === "/app.js") return send(200, "text/javascript", await readFile(join(here, "app.js")));
  if (url.pathname.startsWith("/e/")) {
    const ev = published.get(url.pathname.slice(3));
    if (!ev) return send(404, "text/html", "<h1>Not found</h1>");
    const rows = Object.entries(ev).map(([k, v]) => `<tr><th>${k}</th><td>${String(v).replace(/</g, "&lt;")}</td></tr>`).join("");
    return send(200, "text/html", `<!doctype html><title>${ev.title}</title><h1>${ev.title}</h1><table>${rows}</table>`);
  }
  // Everything else is the app (it reads the address itself).
  return send(200, "text/html", await readFile(join(here, "index.html")));
}).listen(port, "127.0.0.1", () => console.log(`Practice platform on http://127.0.0.1:${port}/create`));
```

In `extension/scripts/practice-site/app.js`:
- the published page links to "Manage attendees";
- `render()` sends `/manage/<id>/attendees` to a new `attendees()` function.

```js
// The practice platform's page script. Plain JavaScript on purpose: it is a
// stand-in for a real platform, not part of Iventis. See ../practice-site.mjs.
(() => {
  const app = document.getElementById("app");
  // The form's own state. Like a React app, only input/change events update it,
  // and every step is drawn again from it.
  const state = {
    title: "", summary: "", category: "", tags: "", format: "",
    startDate: "", startTime: "", endDate: "", endTime: "", venue: "", address: "", city: "",
    description: [], website: "",
    ticketName: "", price: "", quantity: "", free: false,
  };
  const STEPS = [
    { path: "/create/basics", heading: "Basic info" },
    { path: "/create/when", heading: "Date and location" },
    { path: "/create/details", heading: "Details" },
    { path: "/create/tickets", heading: "Tickets" },
  ];
  // Ids change on every load, like generated ids on real platforms, so a pack can't rely on them.
  const uid = () => `f-${Math.random().toString(36).slice(2, 8)}`;
  const TIMES = [];
  for (let h = 0; h < 24; h++) for (const m of ["00", "30"]) TIMES.push(`${h % 12 === 0 ? 12 : h % 12}:${m} ${h < 12 ? "AM" : "PM"}`);

  function textField(key, label, extra = "") {
    const id = uid();
    return `<div class="field"><label for="${id}">${label}</label><input type="text" id="${id}" data-key="${key}" value="${esc(state[key])}" ${extra}></div>`;
  }
  const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

  function stepHtml(i) {
    if (i === 0) {
      const cat = uid();
      const sum = uid();
      return `
        ${textField("title", "Event title *", 'maxlength="75"')}
        <div class="field"><label for="${sum}">Summary</label><textarea id="${sum}" data-key="summary" maxlength="140" rows="2">${esc(state.summary)}</textarea></div>
        <div class="field"><label for="${cat}">Category</label>
          <select id="${cat}" data-key="category">
            <option value="">Choose one</option>
            ${["Business", "Music", "Technology", "Food & Drink", "Community", "Other"].map((c, n) => `<option value="c${n + 1}" ${state.category === `c${n + 1}` ? "selected" : ""}>${c}</option>`).join("")}
          </select></div>
        <div class="field"><input type="text" aria-label="Tags" placeholder="Add tags, separated by commas" data-key="tags" value="${esc(state.tags)}"></div>
        <div class="field"><span class="label">Where will it happen?</span>
          <div class="radios" role="radiogroup" aria-label="Where will it happen?">
            <label><input type="radio" name="format" value="venue" ${state.format === "venue" ? "checked" : ""}> At a venue</label>
            <label><input type="radio" name="format" value="online" ${state.format === "online" ? "checked" : ""}> Online</label>
          </div></div>`;
    }
    if (i === 1) {
      const endTime = uid();
      return `
        <div class="row">${textField("startDate", "Start date", 'placeholder="MM/DD/YYYY"')}
          <div class="field"><span class="label" id="st-label">Start time</span>
            <div class="pv-select" data-key="startTime">
              <div class="pv-select__control"><input role="combobox" aria-labelledby="st-label" readonly value="${esc(state.startTime)}" placeholder="Select…"><span>▾</span></div>
            </div></div></div>
        <div class="row">${textField("endDate", "End date", 'placeholder="MM/DD/YYYY"')}
          <div class="field"><label for="${endTime}">End time</label>
            <select id="${endTime}" data-key="endTime"><option value="">Select…</option>${TIMES.map((t) => `<option ${state.endTime === t ? "selected" : ""}>${t}</option>`).join("")}</select></div></div>
        ${state.format === "online" ? "" : textField("venue", "Venue name")}
        <div class="field" id="address-field" style="${state.format === "venue" ? "" : "display:none"}">${textField("address", "Address")}</div>
        ${textField("city", "City")}`;
    }
    if (i === 2) {
      return `
        <div class="field"><span class="label" id="desc-label">Description</span>
          <div class="editor" contenteditable="true" role="textbox" aria-multiline="true" aria-labelledby="desc-label">${state.description.map((p) => `<p>${esc(p)}</p>`).join("") || "<p><br></p>"}</div></div>
        ${textField("website", "Website or registration link")}`;
    }
    const price = uid();
    const qty = uid();
    const free = uid();
    return `
      ${textField("ticketName", "Ticket name")}
      <div class="row"><div class="field"><label for="${price}">Price (₦)</label><input type="number" id="${price}" data-key="price" value="${esc(state.price)}"></div>
      <div class="field"><label for="${qty}">Quantity</label><input type="number" id="${qty}" data-key="quantity" value="${esc(state.quantity)}"></div></div>
      <div class="field"><label><input type="checkbox" id="${free}" data-key="free" ${state.free ? "checked" : ""}> Free ticket</label></div>`;
  }

  function render() {
    const path = location.pathname;
    const done = /^\/events\/(\d+)$/.exec(path);
    if (done) {
      app.innerHTML = `<h1>Your event is live!</h1><p>People can now find and book it.</p><p><a id="view" href="/e/${done[1]}">View your event</a> · <a href="/manage/${done[1]}/attendees">Manage attendees</a></p>`;
      return;
    }
    const manage = /^\/manage\/(\d+)\/attendees$/.exec(path);
    if (manage) return attendees(manage[1]);
    let i = STEPS.findIndex((s) => s.path === path);
    if (i < 0) {
      history.replaceState(null, "", STEPS[0].path);
      i = 0;
    }
    app.innerHTML = `
      <p class="steps">Step ${i + 1} of ${STEPS.length}</p>
      <h1>${STEPS[i].heading}</h1>
      <form id="form" novalidate>${stepHtml(i)}
        <div class="actions">
          ${i > 0 ? '<button type="button" id="back">Back</button>' : "<span></span>"}
          <button class="primary" type="submit">${i === STEPS.length - 1 ? "Publish" : "Save and continue"}</button>
        </div></form>`;
    wire(i);
  }

  function go(path) {
    history.pushState(null, "", path);
    render();
  }

  function wire(i) {
    const form = document.getElementById("form");
    form.addEventListener("input", onChange);
    form.addEventListener("change", onChange);
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (i < STEPS.length - 1) return go(STEPS[i + 1].path);
      const res = await fetch("/api/publish", { method: "POST", body: JSON.stringify({ ...state, description: state.description.join("\n\n") }) });
      const { id } = await res.json();
      go(`/events/${id}`);
    });
    document.getElementById("back")?.addEventListener("click", () => go(STEPS[i - 1].path));

    // The scripted dropdown: opens on mousedown, options picked with the mouse.
    for (const box of form.querySelectorAll(".pv-select")) {
      const control = box.querySelector(".pv-select__control");
      control.addEventListener("mousedown", (e) => {
        e.preventDefault();
        if (box.querySelector(".pv-select__menu")) return closeMenu(box);
        const menu = document.createElement("div");
        menu.className = "pv-select__menu";
        menu.id = uid();
        menu.setAttribute("role", "listbox");
        menu.innerHTML = TIMES.map((t) => `<div class="pv-select__option" role="option">${t}</div>`).join("");
        box.appendChild(menu);
        box.querySelector("input").setAttribute("aria-controls", menu.id);
        box.querySelector("input").setAttribute("aria-expanded", "true");
        menu.addEventListener("mousedown", (ev) => {
          const opt = ev.target.closest(".pv-select__option");
          if (!opt) return;
          ev.preventDefault();
          state[box.dataset.key] = opt.textContent;
          box.querySelector("input").value = opt.textContent;
          closeMenu(box);
        });
      });
    }

    // The rich-text editor keeps paragraphs in state. Typing is read back on
    // "input"; scripted text arrives as beforeinput events, which a browser
    // doesn't apply by itself, so the editor applies them (as ProseMirror does).
    const editor = form.querySelector(".editor");
    if (editor) {
      editor.addEventListener("beforeinput", (e) => {
        if (e.isTrusted) return;
        e.preventDefault();
        if (e.inputType === "insertParagraph") state.description.push("");
        if (e.inputType === "insertText") {
          if (!state.description.length) state.description.push("");
          state.description[state.description.length - 1] += e.data ?? "";
        }
        editor.innerHTML = state.description.map((p) => `<p>${esc(p)}</p>`).join("");
      });
      editor.addEventListener("input", (e) => {
        if (!e.isTrusted) return;
        state.description = [...editor.querySelectorAll("p")].map((p) => p.textContent).filter(Boolean);
      });
    }
  }

  function closeMenu(box) {
    box.querySelector(".pv-select__menu")?.remove();
    box.querySelector("input").removeAttribute("aria-controls");
    box.querySelector("input").setAttribute("aria-expanded", "false");
  }

  function onChange(e) {
    const el = e.target;
    if (el.name === "format") {
      state.format = el.value;
      // The address box appears only for venue events, like a real platform's follow-up question.
      const field = document.getElementById("address-field");
      if (field) field.style.display = state.format === "venue" ? "" : "none";
      return;
    }
    const key = el.dataset?.key;
    if (!key) return;
    state[key] = el.type === "checkbox" ? el.checked : el.value;
  }

  // ---------------------------------------------------------------------------
  // The attendee list (two-way, D-72): drawn after its data arrives, like a real
  // platform's. 5 people a page; "Next" changes the page without a page load.
  // ---------------------------------------------------------------------------
  const PER_PAGE = 5;
  const money = (naira) => (naira ? `₦${naira.toLocaleString("en-NG", { minimumFractionDigits: 2 })}` : "Free");
  const shortDate = (iso) =>
    new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });

  async function attendees(id, page = 0) {
    if (!app.querySelector("table.attendees")) app.innerHTML = `<p class="steps">Loading attendees…</p>`;
    const res = await fetch(`/api/events/${id}/attendees`);
    if (!res.ok) {
      app.innerHTML = `<h1>Not found</h1><p>There's no event ${esc(id)} on this server (it forgets events when restarted).</p>`;
      return;
    }
    const data = await res.json();
    const pages = Math.max(1, Math.ceil(data.attendees.length / PER_PAGE));
    page = Math.min(page, pages - 1);
    const rows = data.attendees.slice(page * PER_PAGE, (page + 1) * PER_PAGE);
    app.innerHTML = `
      <p class="steps">${esc(data.event)} · ${data.attendees.length} bookings</p>
      <h1>Attendees</h1>
      <div class="toolbar">
        <a data-testid="export-csv" href="/manage/${id}/attendees.csv" download>Export CSV</a>
        <button type="button" id="add">Add a booking</button>
      </div>
      <table class="attendees">
        <thead><tr><th>Order</th><th>Attendee</th><th>Ticket</th><th>Booked</th><th>Paid</th><th>Status</th><th>Answers</th><th></th></tr></thead>
        <tbody>${rows
          .map(
            (b) => `
          <tr class="attendee" data-attendee-id="${esc(b.attendeeId)}">
            <td class="order">#${esc(b.order)}</td>
            <td><b><span class="first">${esc(b.first)}</span> <span class="last">${esc(b.last)}</span></b>
              <div class="email">${esc(b.email)}</div><div class="phone">${esc(b.phone)}</div></td>
            <td class="ticket">${esc(b.ticket)}</td>
            <td class="date">${esc(shortDate(b.orderedAt))}</td>
            <td class="paid">${esc(money(b.paid))}</td>
            <td class="status">${esc(b.status)}</td>
            <td><dl>${b.company ? `<dt>Company</dt><dd data-q="company">${esc(b.company)}</dd>` : ""}<dt>Heard from</dt><dd data-q="heard">${esc(b.heard)}</dd></dl></td>
            <td>${b.status === "Attending" ? `<button type="button" data-act="cancel">Cancel</button> <button type="button" data-act="refund">Refund</button>` : ""}</td>
          </tr>`,
          )
          .join("")}</tbody>
      </table>
      <nav class="pager">
        <button type="button" id="prev" ${page === 0 ? "disabled" : ""}>Previous</button>
        <span>Page ${page + 1} of ${pages}</span>
        <button type="button" id="next" aria-label="Next page" ${page >= pages - 1 ? "disabled" : ""}>Next</button>
      </nav>`;
    document.getElementById("prev").addEventListener("click", () => attendees(id, page - 1));
    document.getElementById("next").addEventListener("click", () => attendees(id, page + 1));
    document.getElementById("add").addEventListener("click", async () => {
      await fetch(`/api/events/${id}/attendees`, { method: "POST" });
      attendees(id, page);
    });
    for (const btn of app.querySelectorAll("button[data-act]")) {
      btn.addEventListener("click", async () => {
        const row = btn.closest("tr");
        await fetch(`/api/events/${id}/attendees/${row.dataset.attendeeId}/${btn.dataset.act}`, { method: "POST" });
        attendees(id, page);
      });
    }
  }

  window.addEventListener("popstate", render);
  render();
})();
```

The styles added to `practice-site/index.html`:

```css
  main:has(table.attendees) { max-width: 980px; }
  table.attendees { width: 100%; border-collapse: collapse; font-size: 13px; margin-top: 12px; }
  table.attendees th, table.attendees td { text-align: left; padding: 8px 6px; border-bottom: 1px solid #ececf2; vertical-align: top; }
  table.attendees .email, table.attendees .phone { color: #6b6b80; }
  table.attendees dl { margin: 0; display: grid; grid-template-columns: auto 1fr; gap: 0 6px; }
  table.attendees dt { color: #6b6b80; }
  table.attendees dd { margin: 0; }
  .toolbar, .pager { display: flex; gap: 12px; align-items: center; }
  .pager { justify-content: space-between; margin-top: 14px; }
```

Try it:

```bash
npm run practice-site --workspace extension
curl -s -X POST http://127.0.0.1:4600/api/publish -d '{"title":"Test","ticketName":"General","price":"4500"}'
# {"id":"100001"}  then open http://127.0.0.1:4600/manage/100001/attendees
```

### D1. The practice pack's `attendees` section

In `backend/site-packs/practice.json`, after `success`, with the version bumped to `2026-12-22.4`. The pack includes both `export` and `table`, so both ways of reading are exercised:

```json
  "attendees": {
    "urlTemplate": "http://127.0.0.1:4600/manage/{{id}}/attendees",
    "page": { "url": "^/manage/\\d+/attendees$", "heading": "^Attendees$", "selector": "table.attendees" },
    "idPattern": "^https?://[^/]+/manage/(\\d+)/attendees",
    "export": {
      "link": { "testId": "export-csv" },
      "columns": {
        "ref": "^attendee id$", "orderRef": "^order #$", "firstName": "^first name$", "lastName": "^last name$",
        "email": "^email$", "phone": "^phone$", "ticket": "^ticket type$", "orderedAt": "^order date$",
        "amountPaid": "^amount paid$", "status": "^status$"
      },
      "answers": "rest"
    },
    "table": {
      "row": "tr.attendee",
      "cells": {
        "ref": { "attr": "data-attendee-id" },
        "orderRef": { "selector": ".order", "pattern": "\\d+" },
        "firstName": { "selector": ".first" }, "lastName": { "selector": ".last" },
        "email": { "selector": ".email" }, "phone": { "selector": ".phone" },
        "ticket": { "selector": ".ticket" }, "orderedAt": { "selector": ".date" },
        "amountPaid": { "selector": ".paid" }, "status": { "selector": ".status" }
      },
      "answers": [
        { "label": "Company", "cell": { "selector": "dd[data-q=company]" } },
        { "label": "How did you hear about us?", "cell": { "selector": "dd[data-q=heard]" } }
      ],
      "next": { "selector": "button[aria-label='Next page']" },
      "maxPages": 50
    },
    "status": { "cancelled": "^cancel", "refunded": "^refund" }
  },
```

Points to notice:
- `page.selector` is `table.attendees`, which only exists once the list has loaded. That is how "the list is ready" is described: **make `page` match something that appears only when the people are on the page.**
- Column regexes are anchored (`^…$`). `"^order"` alone would also match "Order date".
- The export link is found by a test id. The table's `ref` comes from an attribute, which survives any wording change.

Then run `npm run packs:sync`. Expect `✓ practice.json  practice 2026-12-22.4`.

---

## Part E: The extension

### E1. The reading engine (DOM)

New file `extension/src/engine/read.ts`:
- **`readCell`:** reads text or an attribute, cut with a regex.
- **`readRows`:** reads the page shown now.
- **`readTable`:** presses "Next" until it is missing, hidden or disabled. After each press it waits up to 5 s for the rows' text to change; no change means stop, so a broken "Next" never loops.
- **`readExport`:** downloads the CSV. It refuses a link to another site, and treats an HTML answer as "signed out".
- **`readAttendees`:** tries the export first, then the table.

```ts
/**
 * Reading a platform's attendee list (two-way listing, D-72): the DOM part.
 * What the values mean, and turning them into records, is pure and lives in
 * @iventis/site-pack (attendees.ts).
 *
 *   readExport()  finds the pack's "Export CSV" link and downloads it with the
 *                 organiser's own sign-in (a content script's fetch to the
 *                 page's own site carries its cookies), then reads the columns
 *   readTable()   reads the rows shown, presses "Next", waits for the rows to
 *                 change, and repeats until the last page (or maxPages)
 *   readAttendees()  the export first, the table when there's no export or it fails
 */
import type { AttendeesRule, Cell, RawAttendee } from "@iventis/site-pack";
import { rowsFromCsv, squeeze } from "@iventis/site-pack/attendees";
import { findControl, isHidden, waitFor } from "./dom.ts";

type Table = NonNullable<AttendeesRule["table"]>;

/** One value in a row: the element's text (or attribute), cut with the cell's pattern. "" when missing. */
export function readCell(row: Element, cell: Cell): string {
  let el: Element | null = row;
  if (cell.selector) {
    try {
      el = row.querySelector(cell.selector);
    } catch {
      el = null;
    }
  }
  if (!el) return "";
  const raw = cell.attr ? (el.getAttribute(cell.attr) ?? "") : squeeze(el.textContent);
  if (!cell.pattern) return raw;
  const m = new RegExp(cell.pattern, "i").exec(raw);
  return m ? (m[1] ?? m[0]) : "";
}

function rowsOf(doc: Document, table: Table): Element[] {
  try {
    return Array.from(doc.querySelectorAll(table.row));
  } catch {
    return [];
  }
}

/** The people on the page shown now. */
export function readRows(doc: Document, table: Table): RawAttendee[] {
  return rowsOf(doc, table).map((row) => {
    const fields: RawAttendee["fields"] = {};
    for (const [field, cell] of Object.entries(table.cells) as [keyof RawAttendee["fields"], Cell][]) fields[field] = readCell(row, cell);
    const answers: Record<string, string> = {};
    for (const a of table.answers ?? []) {
      const v = readCell(row, a.cell);
      if (v) answers[a.label] = v;
    }
    return { fields, answers };
  });
}

/** What the rows say, to notice the page has changed after "Next". */
const signature = (doc: Document, table: Table) =>
  rowsOf(doc, table)
    .map((r) => squeeze(r.textContent))
    .join("|");

/** The "Next page" control, when it can still be pressed. */
function nextButton(doc: Document, table: Table): HTMLElement | null {
  if (!table.next) return null;
  const el = findControl(doc, table.next);
  if (!el || isHidden(el)) return null;
  if ((el as HTMLButtonElement).disabled || el.getAttribute("aria-disabled") === "true") return null;
  return el;
}

/** Every page of the table. `onPage` is told the page number as each is read (for "Reading page 2…"). */
export async function readTable(doc: Document, table: Table, onPage?: (page: number) => void): Promise<{ raws: RawAttendee[]; pages: number }> {
  const raws: RawAttendee[] = [];
  const max = table.maxPages ?? 50;
  let pages = 0;
  for (;;) {
    pages++;
    onPage?.(pages);
    raws.push(...readRows(doc, table));
    const next = pages < max ? nextButton(doc, table) : null;
    if (!next) break;
    const before = signature(doc, table);
    next.click();
    // The platform swaps the rows without a page load; wait for them to differ (5 s at most).
    const changed = await waitFor(() => {
      const now = signature(doc, table);
      return now && now !== before ? true : null;
    }, 5000);
    if (!changed) break;
  }
  return { raws, pages };
}

/** The CSV export, or null when the page has no export link. Throws when the download fails or isn't a CSV. */
export async function readExport(doc: Document, url: URL, rule: NonNullable<AttendeesRule["export"]>): Promise<RawAttendee[] | null> {
  const link = findControl(doc, rule.link);
  const href = link?.getAttribute("href");
  if (!href) return null;
  const target = new URL(href, url);
  if (target.origin !== url.origin) throw new Error("The export link points at another site.");
  const res = await fetch(target.href, { credentials: "include" });
  if (!res.ok) throw new Error(`The export didn't download (${res.status}).`);
  const text = await res.text();
  // A sign-in page instead of a file: the platform logged the organiser out.
  if (/^\s*</.test(text)) throw new Error("The export came back as a web page, not a file.");
  return rowsFromCsv(text, rule);
}

export type ReadOutcome = { raws: RawAttendee[]; method: "export" | "table"; pages: number; exportError: string | null };

/** The export first (complete, and one request), the table when there's no export or it failed. */
export async function readAttendees(doc: Document, url: URL, rule: AttendeesRule, onPage?: (page: number) => void): Promise<ReadOutcome> {
  let exportError: string | null = null;
  if (rule.export) {
    try {
      const raws = await readExport(doc, url, rule.export);
      if (raws) return { raws, method: "export", pages: 1, exportError: null };
      exportError = "No export link on the page.";
    } catch (err) {
      exportError = err instanceof Error ? err.message : String(err);
      if (!rule.table) throw err;
    }
  }
  if (!rule.table) throw new Error(exportError ?? "The site pack says nothing about how to read this list.");
  const { raws, pages } = await readTable(doc, rule.table, onPage);
  return { raws, method: "table", pages, exportError };
}
```

### E2. The card on the attendee page

The filling panel's tiny element builder `h()` and `icon()` are now exported from `extension/src/onpage/panel.ts`, so the card can reuse them. A `users` icon is added to `extension/src/ui/icons.ts`:

```ts
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7"/><path d="M18 14a6 6 0 0 1 3.5 6"/>',
```

`extension/src/onpage/toast.ts` uses the same closed shadow root and the same styles as the filling panel (guide 16, Part F), and adds a narrower card. Its states are reading (with the page number), saving, done (the summary lines and "See them in Iventis"), and failed. An automatic read's card closes by itself after 12 s; a button read's card stays until closed.

```ts
/**
 * The small card Iventis shows on a platform's attendee page while it reads
 * the guests (two-way listing, D-72): "Reading your guests…", then what was
 * brought in, or what went wrong. Bottom-right, like the filling panel, in a
 * closed shadow root with the same styles; text only ever goes in as text.
 */
import { h, icon } from "./panel.ts";
import { PANEL_CSS } from "./panel-css.ts";

export type ToastState =
  | { status: "reading"; page: number }
  | { status: "saving"; people: number }
  | { status: "done"; lines: string[]; good: boolean }
  | { status: "failed"; message: string };

export type ToastOptions = { platformName: string; eventTitle: string; onOpenGuests: () => void };

const TOAST_CSS = `${PANEL_CSS}
.card { width: 300px; }
.body { gap: 8px; }
.lines { margin: 0; padding: 0 0 0 18px; display: flex; flex-direction: column; gap: 2px; font-size: 13px; color: rgba(255,255,255,.85); }
`;

export function createToast(options: ToastOptions) {
  const host = document.createElement("div");
  host.id = "iventis-toast-host";
  host.style.cssText = "all: initial; position: fixed; right: 16px; bottom: 16px; z-index: 2147483646;";
  const root = host.attachShadow({ mode: "closed" });
  const style = document.createElement("style");
  style.textContent = TOAST_CSS;
  const container = h("div", { class: "wrap" });
  root.append(style, container);
  document.documentElement.append(host);

  let state: ToastState = { status: "reading", page: 1 };
  let timer: ReturnType<typeof setTimeout> | undefined;

  function body(): HTMLElement {
    switch (state.status) {
      case "reading":
        return h("div", { class: "body" },
          h("p", { class: "lead row" }, h("span", { class: "spinner" }), state.page > 1 ? `Reading your guests… page ${state.page}` : "Reading your guests…"),
          h("p", { class: "small" }, `"${options.eventTitle}" on ${options.platformName}. Leave this tab open for a moment.`),
        );
      case "saving":
        return h("div", { class: "body" }, h("p", { class: "lead row" }, h("span", { class: "spinner" }), `Saving ${state.people} ${state.people === 1 ? "person" : "people"} to Iventis…`));
      case "done":
        return h("div", { class: "body" },
          h("div", { class: `notice ${state.good ? "good" : "warn"}` }, icon(state.good ? "check" : "alert"), h("div", {},
            h("b", {}, state.good ? "Guests brought in" : "Read, with a problem"),
            h("ul", { class: "lines" }, ...state.lines.map((l) => h("li", {}, l))),
          )),
          h("div", { class: "actions" }, h("button", { class: "btn", type: "button", onclick: options.onOpenGuests }, icon("users", 14), "See them in Iventis")),
        );
      case "failed":
        return h("div", { class: "body" },
          h("div", { class: "notice warn" }, icon("alert"), h("div", {}, h("b", {}, "Couldn't read the guests"), h("p", {}, state.message))),
        );
    }
  }

  function draw() {
    container.replaceChildren(
      h("div", { class: "card", role: "status", "aria-live": "polite" },
        h("header", {},
          h("div", { class: "brand" }, h("span", { class: "mark" }, icon("ticket", 14)), h("span", { class: "word" }, "iventis"), h("span", { class: "chip" }, options.platformName)),
          h("button", { class: "iconBtn", type: "button", "aria-label": "Close", onclick: () => remove() }, icon("close", 14)),
        ),
        body(),
      ),
    );
  }

  function remove() {
    clearTimeout(timer);
    host.remove();
  }

  draw();
  return {
    set(next: ToastState, closeAfterMs?: number) {
      state = next;
      draw();
      clearTimeout(timer);
      if (closeAfterMs) timer = setTimeout(remove, closeAfterMs);
    },
    remove,
  };
}
```

### E3. The words for a read's outcome

The same lines are used on the card and in the side panel, from `extension/src/shared/read-summary.ts`:

```ts
/**
 * What a read of a platform's guests brought in, in words: used on the card
 * on the attendee page (content/reader.ts) and in the side panel.
 */
import type { ReadSummary } from "./state.ts";

/** The lines on the card after a read, e.g. "3 new guests", "1 cancelled". */
export function summaryLines(r: ReadSummary, platformName: string): string[] {
  const lines: string[] = [];
  if (r.newGuests) lines.push(`${r.newGuests} new guest${r.newGuests === 1 ? "" : "s"} on your list`);
  if (r.cancelled) lines.push(`${r.cancelled} taken off (cancelled or refunded on ${platformName})`);
  if (r.keptOnList) lines.push(`${r.keptOnList} cancelled there but kept (checked in, or registered another way)`);
  if (r.alreadyGuests) lines.push(`${r.alreadyGuests} already on your list`);
  if (!lines.length) lines.push("No changes since the last read");
  lines.push(`${r.guests.attending} attending from ${platformName} in all`);
  if (r.skipped) lines.push(`${r.skipped} row${r.skipped === 1 ? "" : "s"} without a usable email skipped`);
  return lines;
}
```

### E4. The reader content script

`extension/src/content/reader.ts`:

```ts
/**
 * Put into a platform's attendee page by the service worker when guests are
 * to be read back (two-way listing, D-72): after "Bring in guests" in the
 * panel, or when the organiser opens a live listing's attendee page. It:
 *
 *   1. asks the service worker what to read (the pack's attendees rule)
 *   2. waits for the attendee list to appear (platforms draw it by script);
 *      a sign-in page never matches, so it says to sign in instead
 *   3. reads the people: the CSV export, else the table page by page
 *      (engine/read.ts), and checks them (toAttendees, @iventis/site-pack)
 *   4. hands them to the service worker, which sends them to Iventis, and
 *      shows what was brought in on a small card on the page
 *
 * It only reads. It never presses anything but the list's own "Next page".
 */
import { toAttendees } from "@iventis/site-pack/attendees";
import { pageMatches } from "../engine/detect.ts";
import { waitFor } from "../engine/dom.ts";
import { readAttendees } from "../engine/read.ts";
import { createToast } from "../onpage/toast.ts";
import { send, type ReaderContext, type ReaderSaved } from "../shared/messages.ts";
import { summaryLines } from "../shared/read-summary.ts";

declare global {
  interface Window {
    __iventisReader?: boolean;
  }
}

async function start() {
  const ctx = await send<ReaderContext | null>({ type: "reader:ready" }).catch(() => null);
  if (!ctx) {
    window.__iventisReader = false;
    return;
  }
  const { job } = ctx;
  const toast = createToast({
    platformName: job.platformName,
    eventTitle: job.eventTitle,
    onOpenGuests: () => send({ type: "app:open", path: `/events/${job.eventId}#guests` }).catch(() => {}),
  });

  const fail = (message: string) => {
    toast.set({ status: "failed", message });
    send({ type: "reader:failed", message }).catch(() => {});
  };

  const ready = await waitFor(() => (pageMatches(document, new URL(location.href), job.rule.page) ? true : null), job.rule.waitMs ?? 10_000);
  if (!ready) {
    return fail(`This isn't ${job.platformName}'s attendee list for the event. If ${job.platformName} asked you to sign in, sign in and press "Bring in guests" again.`);
  }

  try {
    const outcome = await readAttendees(document, new URL(location.href), job.rule, (page) => toast.set({ status: "reading", page }));
    const { attendees, skipped } = toAttendees(outcome.raws, job.rule);
    toast.set({ status: "saving", people: attendees.length });
    const saved = await send<ReaderSaved>({
      type: "reader:result",
      attendees,
      skipped: skipped.length,
      method: outcome.method,
      pages: outcome.pages,
    });
    toast.set({ status: "done", lines: summaryLines(saved, job.platformName), good: true }, job.via === "auto" ? 12_000 : undefined);
  } catch (err) {
    fail(err instanceof Error ? err.message : String(err));
  }
}

// The service worker may put the reader in twice (two page loads close together); run once.
if (!window.__iventisReader) {
  window.__iventisReader = true;
  start().catch((err) => console.warn("[iventis] reader:", err));
}
```

Add it to the build. In `extension/scripts/build.mjs`, the content scripts' entry points get `reader: "src/content/reader.ts",`. Because the content scripts import only zod-free files, `dist/reader.js` is about 19 KB.

### E5. State, messages and API shapes

In `extension/src/shared/state.ts`:
- `Settings` gets `autoRead: boolean`, default `true`.
- New types: `ReadSummary`, `ReadJob` (one read: tab, event, platform, `externalId`, `via`, `openedTab`, status, `rule`, `hosts`, result, error) and `Cache`.
- `KEYS` gets `reads` and `cache` (both in `chrome.storage.session`).
- New helpers: `readKey(eventId, platform)`, `getReads()`, `putRead()` and `updateReadInTab()`.

```ts
export const readKey = (eventId: string, platform: string) => `${eventId}:${platform}`;

export async function getReads(): Promise<Record<string, ReadJob>> {
  return ((await chrome.storage.session.get(KEYS.reads))[KEYS.reads] as Record<string, ReadJob> | undefined) ?? {};
}

export async function putRead(job: ReadJob): Promise<void> {
  const reads = await getReads();
  await chrome.storage.session.set({ [KEYS.reads]: { ...reads, [job.key]: job } });
}

export async function updateReadInTab(tabId: number, change: (job: ReadJob) => ReadJob): Promise<ReadJob | null> {
  const reads = await getReads();
  const current = Object.values(reads).find((r) => r.tabId === tabId && r.status === "reading");
  if (!current) return null;
  const next = change(current);
  await chrome.storage.session.set({ [KEYS.reads]: { ...reads, [current.key]: next } });
  return next;
}
```

Reads are kept **per event and platform**, not per tab. The side panel shows "the last read of this listing", whichever tab it happened in.

In `extension/src/shared/api-types.ts`:
- add `ListingGuests`, `LiveListing` and `SaveAttendeesResult`;
- `ExtensionEvent.listings` gets `externalId` and `guests`.

In `extension/src/shared/messages.ts`:
- `ToWorker` gets `guests:read`, `guests:dismiss`, `reader:ready`, `reader:result` and `reader:failed`;
- add the types `ReaderContext` and `ReaderSaved`.

### E6. The service worker's part

New file `extension/src/background/reads.ts`. Read its top comment. Key points:
- **Cache:** the sites list, packs and live listings are cached in `chrome.storage.session` for 5 minutes. Checking whether a page load is an attendee page then doesn't call Iventis every time.
- **Opening the tab:** `startRead` opens the tab as `about:blank` first, saves the read, then navigates. This is the same race fix as listing (guide 16). The tab opens in the background (`active: false`).
- **Automatic reads:** `maybeAutoRead` goes from the URL to the platform (hosts, only packs with `readsGuests`), then to the event id (`idPattern`), then to a live listing. It runs at most every 5 minutes per listing, counting both this browser's last read and `attendeesReadAt` from Iventis.
- **Sending:** `readerResult` sends people in parts of 500 and adds up the answers. An empty list is still sent once, which records that the list was read. A tab the extension opened closes 4 s after success. On failure it is brought to the front, so the organiser can sign in.

```ts
/**
 * Reading guests back from the platforms (two-way listing, D-72): the
 * service worker's part. Two ways in:
 *
 *   "Bring in guests" (button)   the side panel asks; this opens the event's
 *                                attendee page on the platform in a background
 *                                tab, the reader reads it, the tab closes.
 *   the organiser opens it (auto)  after every page load on a platform Iventis
 *                                can read, if the address is a live listing's
 *                                attendee page (the pack's idPattern gives the
 *                                event's id there), the reader reads it quietly.
 *                                At most once every 5 minutes per listing.
 *
 * The reader (content/reader.ts) does the reading; this sends what it read
 * to Iventis in parts of 500 and keeps the outcome in session storage
 * (KEYS.reads), where the side panel shows it.
 */
import type { AttendeeRecord, SitePack, SitePackSummary } from "@iventis/site-pack";
import { attendeePageId, attendeesUrl } from "@iventis/site-pack/attendees";
import { hostPermissions, packForUrl } from "@iventis/site-pack/hosts";
import type { ListingStatus, LiveListing, SaveAttendeesResult } from "../shared/api-types.ts";
import type { ReaderContext } from "../shared/messages.ts";
import {
  KEYS,
  getConnection,
  getReads,
  getSettings,
  putRead,
  readKey,
  updateReadInTab,
  type Cache,
  type ReadJob,
  type ReadSummary,
} from "../shared/state.ts";
import { api } from "./api.ts";

/** Parts sent per request (the API takes at most 500). */
const PART = 500;
/** How long cached packs and listings are trusted. */
const CACHE_MS = 5 * 60_000;
/** An automatic read of the same listing happens at most this often. */
const AUTO_EVERY_MS = 5 * 60_000;

// ---------------------------------------------------------------------------
// Cached lookups (so noticing an attendee page doesn't call Iventis on every page load)
// ---------------------------------------------------------------------------

async function getCache(): Promise<Cache> {
  return ((await chrome.storage.session.get(KEYS.cache))[KEYS.cache] as Cache | undefined) ?? {};
}

async function cached<T>(pick: (c: Cache) => { at: number; data: T } | undefined, put: (c: Cache, v: { at: number; data: T }) => void, load: () => Promise<T>): Promise<T> {
  const hit = pick(await getCache());
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.data;
  const data = await load();
  const cache = await getCache(); // read again: another call may have written meanwhile
  put(cache, { at: Date.now(), data });
  await chrome.storage.session.set({ [KEYS.cache]: cache });
  return data;
}

const sites = () =>
  cached(
    (c) => c.sites,
    (c, v) => (c.sites = v),
    () => api<SitePackSummary[]>("/extension/sites"),
  );

const pack = (id: string) =>
  cached(
    (c) => c.packs?.[id],
    (c, v) => (c.packs = { ...c.packs, [id]: v }),
    () => api<SitePack>(`/extension/sites/${id}`),
  );

const liveListings = (platform: string) =>
  cached(
    (c) => c.live?.[platform],
    (c, v) => (c.live = { ...c.live, [platform]: v }),
    () => api<LiveListing[]>(`/extension/listings?platform=${encodeURIComponent(platform)}`),
  );

/** Forgets cached listings (after a listing is published, so its attendee page is recognised at once). */
export async function forgetLiveListings() {
  const cache = await getCache();
  delete cache.live;
  await chrome.storage.session.set({ [KEYS.cache]: cache });
}

// ---------------------------------------------------------------------------
// Starting a read
// ---------------------------------------------------------------------------

function newJob(p: SitePack, eventId: string, eventTitle: string, externalId: string, tabId: number, via: ReadJob["via"], openedTab: boolean): ReadJob {
  return {
    key: readKey(eventId, p.id),
    tabId,
    eventId,
    eventTitle,
    platform: p.id,
    platformName: p.name,
    packVersion: p.version,
    externalId,
    via,
    openedTab,
    status: "reading",
    startedAt: new Date().toISOString(),
    finishedAt: null,
    rule: p.attendees!,
    hosts: p.hosts,
    result: null,
    error: null,
  };
}

/** "Bring in guests" from the side panel. Opens the attendee page in a background tab. */
export async function startRead(eventId: string, eventTitle: string, platform: string) {
  const current = (await getReads())[readKey(eventId, platform)];
  if (current?.status === "reading") throw new Error("Iventis is already reading these guests.");
  const p = await pack(platform);
  if (!p.attendees) throw new Error(`Iventis can't read guests from ${p.name} yet.`);
  // The side panel asked for this permission before sending the message (it must come from a click).
  if (!(await chrome.permissions.contains({ origins: hostPermissions(p) }))) throw new Error(`Allow Iventis to work on ${p.name} first.`);
  const listings = await api<Array<{ platform: string; status: ListingStatus; externalId: string | null }>>(`/events/${eventId}/listings`);
  const listing = listings.find((l) => l.platform === platform);
  if (!listing || listing.status !== "live") throw new Error(`List the event on ${p.name} first.`);
  if (!listing.externalId) throw new Error(`Iventis doesn't know the event's address on ${p.name}. Open it there and press "Bring in guests" again.`);

  // Blank first, then the platform: the job must be saved before the page can load (as for listing).
  const tab = await chrome.tabs.create({ url: "about:blank", active: false });
  if (tab.id === undefined) throw new Error("Couldn't open a tab.");
  await putRead(newJob(p, eventId, eventTitle, listing.externalId, tab.id, "button", true));
  await chrome.tabs.update(tab.id, { url: attendeesUrl(p.attendees, listing.externalId) });
  return { tabId: tab.id };
}

/**
 * After a page load with no read going on: is this a live listing's attendee
 * page? Then read it quietly. Anything unexpected just means "not now".
 */
export async function maybeAutoRead(tabId: number, url: string) {
  if (!/^https?:/.test(url)) return;
  if (!(await getSettings()).autoRead || !(await getConnection())) return;
  const summary = packForUrl((await sites()).filter((s) => s.readsGuests), url);
  if (!summary) return;
  const p = await pack(summary.id);
  if (!p.attendees) return;
  const externalId = attendeePageId(p.attendees, url);
  if (!externalId) return;
  const listing = (await liveListings(p.id)).find((l) => l.externalId === externalId);
  if (!listing) return;
  const last = (await getReads())[readKey(listing.eventId, p.id)];
  if (last?.status === "reading") return;
  const lastAt = Math.max(last?.finishedAt ? Date.parse(last.finishedAt) : 0, listing.attendeesReadAt ? Date.parse(listing.attendeesReadAt) : 0);
  if (Date.now() - lastAt < AUTO_EVERY_MS) return;
  await putRead(newJob(p, listing.eventId, listing.eventTitle, externalId, tabId, "auto", false));
  await injectReader(tabId);
}

export async function injectReader(tabId: number) {
  await chrome.scripting.executeScript({ target: { tabId }, files: ["reader.js"] }).catch((err) => console.warn("[iventis] reader not injected:", err));
}

/** After a page load in a tab that is reading: put the reader in, on the platform's own pages only. */
export async function onReadTabLoaded(tabId: number, url: string | undefined): Promise<boolean> {
  const job = Object.values(await getReads()).find((r) => r.tabId === tabId && r.status === "reading");
  if (!job) return false;
  if (url && packForUrl([{ hosts: job.hosts }], url)) await injectReader(tabId);
  return true;
}

// ---------------------------------------------------------------------------
// The reader's answers
// ---------------------------------------------------------------------------

export async function readerReady(tabId: number): Promise<ReaderContext | null> {
  const job = Object.values(await getReads()).find((r) => r.tabId === tabId && r.status === "reading");
  return job ? { job } : null;
}

/** Sends what the reader read to Iventis, in parts, and adds up the answers. */
export async function readerResult(tabId: number, attendees: AttendeeRecord[], skipped: number, method: ReadSummary["method"], pages: number): Promise<ReadSummary> {
  const job = Object.values(await getReads()).find((r) => r.tabId === tabId && r.status === "reading");
  if (!job) throw new Error("This read was stopped.");
  try {
    const total: ReadSummary = { received: 0, newGuests: 0, alreadyGuests: 0, cancelled: 0, keptOnList: 0, newContacts: 0, skipped, method, pages, guests: { attending: 0, cancelled: 0, refunded: 0, paidMinor: 0, currency: null, readAt: null } };
    // An empty list is still sent once: it records that the list was read.
    for (let i = 0; i === 0 || i < attendees.length; i += PART) {
      const part = await api<SaveAttendeesResult>(`/extension/events/${job.eventId}/listings/${job.platform}/attendees`, {
        method: "POST",
        body: { packVersion: job.packVersion, attendees: attendees.slice(i, i + PART), skipped: i === 0 ? skipped : 0, via: job.via },
      });
      for (const k of ["received", "newGuests", "alreadyGuests", "cancelled", "keptOnList", "newContacts"] as const) total[k] += part[k];
      total.guests = part.guests;
    }
    await updateReadInTab(tabId, (j) => ({ ...j, status: "done", finishedAt: new Date().toISOString(), result: total, error: null }));
    // A tab we opened in the background has done its job.
    if (job.openedTab) setTimeout(() => chrome.tabs.remove(tabId).catch(() => {}), 4000);
    return total;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await readerFailed(tabId, message);
    throw err;
  }
}

/** The read didn't work. A tab we opened in the background comes to the front, so the organiser can sign in. */
export async function readerFailed(tabId: number, message: string) {
  const job = await updateReadInTab(tabId, (j) => ({ ...j, status: "failed", finishedAt: new Date().toISOString(), error: message }));
  if (job?.openedTab) await chrome.tabs.update(tabId, { active: true }).catch(() => {});
}

/** Closing the tab before the read finished. */
export async function onReadTabRemoved(tabId: number) {
  await updateReadInTab(tabId, (j) => ({ ...j, status: "failed", finishedAt: new Date().toISOString(), error: "The tab was closed before the guests were read." }));
}

export async function dismissRead(key: string) {
  const reads = await getReads();
  if (reads[key]?.status === "reading") return;
  delete reads[key];
  await chrome.storage.session.set({ [KEYS.reads]: reads });
}
```

In `extension/src/background/service-worker.ts`:

```ts
import { dismissRead, forgetLiveListings, maybeAutoRead, onReadTabLoaded, onReadTabRemoved, readerFailed, readerReady, readerResult, startRead } from "./reads.ts";

    // --- Reading guests back ------------------------------------------------
    case "guests:read":
      return startRead(message.eventId, message.eventTitle, message.platform);
    case "guests:dismiss":
      return dismissRead(message.key);
    case "reader:ready":
      return tabId === undefined ? null : readerReady(tabId);
    case "reader:result":
      if (tabId === undefined) return null;
      return readerResult(tabId, message.attendees, message.skipped, message.method, message.pages);
    case "reader:failed":
      if (tabId !== undefined) await readerFailed(tabId, message.message);
      return null;
```

Three more changes in the same file:
- `markPublished` calls `await forgetLiveListings()` after reporting, so a just-published listing's attendee page is recognised at once.
- In `chrome.tabs.onUpdated`, after `injectFiller`:

```ts
  (async () => {
    if (await onReadTabLoaded(tabId, tab.url)) return;
    if (tab.url && !(await getJobs())[tabId]) await maybeAutoRead(tabId, tab.url);
  })().catch(() => {});
```

- `chrome.tabs.onRemoved` also calls `onReadTabRemoved(tabId)`.

`tab.url` is only visible for sites the extension has permission for. So automatic reads only ever happen on platforms the organiser has allowed. Nothing extra needs checking.

### E7. How the UI was built

**Side panel: `EventView`.** For each live listing on a platform that `readsGuests`:
- a **guests line**: `👥 6 guests from Practice platform · read 5 min ago` (or "not read yet");
- **Bring in guests** (primary, `users` icon), in the same `btn-row` as **Open listing**. The row holds one or two buttons, always on a single line, as the owner asked for in guide 16. The button shows its spinner while the read is going on, even when the read was started elsewhere (the state comes from storage).
- the **last read's outcome**:
  - done: a green notice ("Guests brought in", or "Brought in when you opened Practice platform") with the summary lines, plus **See guests** and **Dismiss**;
  - failed: a red notice with the reason, plus **Go to that tab** and **Dismiss**.

The click asks Chrome for the platform's permission first (`chrome.permissions.request`). It must come straight from the click, as for listing. The counts shown come from the read's result when there is one, so they update without refetching the events.

```tsx
/**
 * One event and the platforms it can be listed on (the published site
 * packs). "List on <platform>":
 *   1. asks the organiser's permission for that platform's site (Chrome shows
 *      its own prompt; only the first time)
 *   2. asks the service worker to start: it opens the platform's create-event
 *      page in a new tab, and the panel switches to that listing (JobView)
 *
 * Once live, "Bring in guests" reads the platform's attendee list back into
 * Iventis (two-way, D-72): the service worker opens the attendee page in a
 * background tab, and the outcome shows here (session storage, KEYS.reads).
 */
import { useEffect, useState } from "react";
import type { SitePackSummary } from "@iventis/site-pack";
import { hostPermissions } from "@iventis/site-pack/hosts";
import type { ExtensionEvent } from "../../shared/api-types.ts";
import { send } from "../../shared/messages.ts";
import { summaryLines } from "../../shared/read-summary.ts";
import { KEYS, readKey, type ReadJob } from "../../shared/state.ts";
import { Button, Icon, Notice, Spinner, StatusPill } from "../../ui/components.tsx";
import { eventDate, timeAgo, useAction, useStored } from "../../ui/runtime.ts";
import { openApp } from "../App.tsx";

export function EventView({ event: given, onBack, canList }: { event: ExtensionEvent; onBack: () => void; canList: boolean }) {
  const [sites, setSites] = useState<SitePackSummary[] | null>(null);
  // The list the event came from may be old (a listing finished since), so read it again.
  const [event, setEvent] = useState(given);
  const { busy, error, run } = useAction();
  const reads = useStored<Record<string, ReadJob>>("session", KEYS.reads, {});

  useEffect(() => {
    send<SitePackSummary[]>({ type: "sites:list" }).then(setSites, () => setSites([]));
    send<ExtensionEvent[]>({ type: "events:list" }).then(
      (events) => setEvent(events.find((e) => e.id === given.id) ?? given),
      () => {},
    );
  }, [given]);

  const list = (site: SitePackSummary) =>
    run(site.id, async () => {
      // Must be asked here, straight from the click: Chrome only shows the prompt for a user action.
      const granted = await chrome.permissions.request({ origins: hostPermissions(site) });
      if (!granted) throw new Error(`Iventis needs your permission to fill ${site.name}'s form.`);
      await send({ type: "listing:start", eventId: event.id, eventTitle: event.title, platform: site.id });
    });

  const bringIn = (site: SitePackSummary) =>
    run(`guests:${site.id}`, async () => {
      const granted = await chrome.permissions.request({ origins: hostPermissions(site) });
      if (!granted) throw new Error(`Iventis needs your permission to read your guests on ${site.name}.`);
      await send({ type: "guests:read", eventId: event.id, eventTitle: event.title, platform: site.id });
    });

  return (
    <>
      <button type="button" className="back" onClick={onBack}>
        <Icon name="chevronLeft" /> Your events
      </button>
      <section className="card dark">
        <h1>{event.title}</h1>
        <span className="meta" style={{ color: "rgba(255,255,255,.75)" }}>
          <span>
            <Icon name="calendar" size={13} />
            {eventDate(event.startsAt, event.timezone)}
          </span>
          {event.venue && (
            <span>
              <Icon name="pin" size={13} />
              {event.venue}
            </span>
          )}
        </span>
      </section>

      {event.notReady && (
        <Notice tone="warn" title="Not ready to list">
          <p>{event.notReady}</p>
          <div style={{ marginTop: 8 }}>
            <Button size="sm" icon="external" onClick={() => openApp(`/events/${event.id}/edit`)}>
              Open in Iventis
            </Button>
          </div>
        </Notice>
      )}
      {!canList && <Notice tone="info">Your role can see listings but not create them. Ask an organiser or editor.</Notice>}
      {error && <Notice tone="bad">{error}</Notice>}

      <section className="card">
        <p className="eyebrow">List on</p>
        {!sites && <Spinner label="Loading platforms…" />}
        {sites?.length === 0 && <p className="muted">No platforms are available yet.</p>}
        {sites?.map((site) => {
          const listing = event.listings.find((l) => l.platform === site.id);
          const status = listing?.status ?? "none";
          const read = reads[readKey(event.id, site.id)];
          return (
            <div key={site.id} className="platform">
              <div className="between">
                <span className="row">
                  <span className="dot" style={{ background: site.color ?? "var(--ink-300)" }} />
                  <span className="name">{site.name}</span>
                </span>
                <StatusPill status={status} toCheck={listing?.toCheck} />
              </div>
              {site.tips?.map((t) => (
                <p key={t} className="small muted">
                  {t}
                </p>
              ))}
              {status === "live" && site.readsGuests && <GuestsFrom site={site} guests={read?.result?.guests ?? listing!.guests} read={read} />}
              <div className="btn-row">
                {listing?.url && (
                  <a className="btn secondary" href={listing.url} target="_blank" rel="noopener noreferrer">
                    <Icon name="external" /> Open listing
                  </a>
                )}
                {status === "live" && site.readsGuests && (
                  <Button
                    variant="primary"
                    icon="users"
                    busy={busy === `guests:${site.id}` || read?.status === "reading"}
                    disabled={!canList || (busy !== null && busy !== `guests:${site.id}`)}
                    onClick={() => bringIn(site)}
                  >
                    Bring in guests
                  </Button>
                )}
                {status !== "live" && (
                  <Button
                    variant="primary"
                    busy={busy === site.id}
                    disabled={!!event.notReady || !canList || (busy !== null && busy !== site.id)}
                    onClick={() => list(site)}
                  >
                    {status === "none" ? `List on ${site.name}` : "Try again"}
                  </Button>
                )}
              </div>
            </div>
          );
        })}
      </section>
      <p className="small muted">
        Iventis fills the platform's form for you. You check it and press Publish there yourself. Once it's live, Iventis brings the people who book there
        into your guest list.
      </p>
    </>
  );
}

/** How many guests came from this platform, and what the last read did. */
function GuestsFrom({ site, guests, read }: { site: SitePackSummary; guests: ExtensionEvent["listings"][number]["guests"]; read: ReadJob | undefined }) {
  const dismiss = () => read && send({ type: "guests:dismiss", key: read.key }).catch(() => {});
  return (
    <>
      <p className="guests-line">
        <Icon name="users" size={14} />
        <span>
          <b>{guests.attending}</b> {guests.attending === 1 ? "guest" : "guests"} from {site.name}
          {guests.readAt ? ` · read ${timeAgo(guests.readAt)}` : " · not read yet"}
        </span>
      </p>
      {read?.status === "reading" && <Spinner label={`Reading your guests on ${site.name}…`} />}
      {read?.status === "done" && read.result && (
        <Notice tone="good" title={read.via === "auto" ? `Brought in when you opened ${site.name}` : "Guests brought in"}>
          <ul className="lines">
            {summaryLines(read.result, site.name).map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
          <div className="btn-row" style={{ marginTop: 8 }}>
            <Button size="sm" icon="external" onClick={() => openApp(`/events/${read.eventId}#guests`)}>
              See guests
            </Button>
            <Button size="sm" variant="ghost" onClick={dismiss}>
              Dismiss
            </Button>
          </div>
        </Notice>
      )}
      {read?.status === "failed" && (
        <Notice tone="bad" title="Couldn't read the guests">
          <p>{read.error}</p>
          <div className="btn-row" style={{ marginTop: 8 }}>
            <Button size="sm" onClick={() => chrome.tabs.update(read.tabId, { active: true }).catch(() => {})}>
              Go to that tab
            </Button>
            <Button size="sm" variant="ghost" onClick={dismiss}>
              Dismiss
            </Button>
          </div>
        </Notice>
      )}
    </>
  );
}
```

New in `extension/src/ui/theme.css`:

```css
.guests-line { display: flex; align-items: center; gap: 6px; font-size: 13px; color: var(--ink-500); }
.guests-line b { color: var(--forest-900); }
.lines { margin: 4px 0 0; padding-left: 18px; display: flex; flex-direction: column; gap: 2px; }
```

New in `extension/src/ui/runtime.ts`: `timeAgo(iso)` ("just now", "5 min ago", "3 h ago", "2 days ago").

**Options page.** A new card, **Bring in guests by itself**, with a switch bound to `settings.autoRead`, sits above the site recorder. "Your data" gets a line saying what is read and that it goes only into the organiser's own Iventis.

**On the platform's page.** The card from E2 sits bottom-right, where the filling panel sits. Both never show at once, because a tab is either filling or reading.

### E8. Extension tests

New file `extension/tests/read.test.ts`. It is built in jsdom, and loads the **real** practice pack from `backend/site-packs/practice.json`, so a pack change that breaks reading fails here.

```ts
/**
 * Reading a platform's attendee list (engine/read.ts): cells, a table read
 * page by page with a script-driven "Next" button, and the CSV export with
 * the table as the fallback. Pages are built in jsdom.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { sitePackSchema, toAttendees, type AttendeesRule } from "@iventis/site-pack";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { readAttendees, readCell, readRows, readTable } from "../src/engine/read.ts";
import { summaryLines } from "../src/shared/read-summary.ts";

// The practice platform's real pack: what the extension reads there in the end-to-end test.
const practice = sitePackSchema.parse(JSON.parse(readFileSync(resolve(import.meta.dirname, "../../backend/site-packs/practice.json"), "utf8")));
const rule = practice.attendees!;

const PEOPLE = Array.from({ length: 12 }, (_, i) => ({
  id: `A1-${i + 1}`,
  order: 5001 + i,
  first: `Person${i + 1}`,
  last: "Test",
  email: `person${i + 1}@example.com`,
  status: i === 11 ? "Refunded" : "Attending",
}));

/** A page like the practice platform's: 5 rows a page, "Next" swaps them without a page load. */
function drawList(page = 0) {
  const rows = PEOPLE.slice(page * 5, page * 5 + 5)
    .map(
      (p) => `<tr class="attendee" data-attendee-id="${p.id}"><td class="order">#${p.order}</td>
      <td><b><span class="first">${p.first}</span> <span class="last">${p.last}</span></b><div class="email">${p.email}</div><div class="phone">+234 800</div></td>
      <td class="ticket">General admission</td><td class="date">Dec 22, 2026, 4:05 PM</td><td class="paid">₦4,500.00</td><td class="status">${p.status}</td>
      <td><dl><dt>Company</dt><dd data-q="company">Co ${p.order}</dd><dt>Heard from</dt><dd data-q="heard">Twitter</dd></dl></td></tr>`,
    )
    .join("");
  const last = (page + 1) * 5 >= PEOPLE.length;
  document.body.innerHTML = `<main><h1>Attendees</h1><a data-testid="export-csv" href="/manage/100001/attendees.csv">Export CSV</a>
    <table class="attendees"><tbody>${rows}</tbody></table>
    <nav><button type="button" aria-label="Next page" ${last ? "disabled" : ""}>Next</button></nav></main>`;
  document.querySelector("button[aria-label='Next page']")!.addEventListener("click", () => setTimeout(() => drawList(page + 1), 30));
}

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

describe("cells and rows", () => {
  it("reads text, attributes and patterns", () => {
    drawList();
    const row = document.querySelector("tr.attendee")!;
    expect(readCell(row, { attr: "data-attendee-id" })).toBe("A1-1");
    expect(readCell(row, { selector: ".order", pattern: "\\d+" })).toBe("5001");
    expect(readCell(row, { selector: ".nothing" })).toBe("");
    expect(readCell(row, { selector: "[[bad" })).toBe("");
  });

  it("reads a row's fields and answers with the practice pack", () => {
    drawList();
    const [first] = readRows(document, rule.table!);
    expect(first).toEqual({
      fields: {
        ref: "A1-1",
        orderRef: "5001",
        firstName: "Person1",
        lastName: "Test",
        email: "person1@example.com",
        phone: "+234 800",
        ticket: "General admission",
        orderedAt: "Dec 22, 2026, 4:05 PM",
        amountPaid: "₦4,500.00",
        status: "Attending",
      },
      answers: { Company: "Co 5001", "How did you hear about us?": "Twitter" },
    });
  });
});

describe("the table, page by page", () => {
  it("presses Next until it's disabled, and reads every page", async () => {
    drawList();
    const pages: number[] = [];
    const { raws, pages: n } = await readTable(document, rule.table!, (p) => pages.push(p));
    expect(n).toBe(3);
    expect(pages).toEqual([1, 2, 3]);
    expect(raws.map((r) => r.fields.ref)).toEqual(PEOPLE.map((p) => p.id));
    const { attendees } = toAttendees(raws, rule);
    expect(attendees.at(-1)).toMatchObject({ status: "refunded", amountPaid: 450000, currency: "NGN", name: "Person12 Test" });
  });

  it("stops at maxPages", async () => {
    drawList();
    const { raws, pages } = await readTable(document, { ...rule.table!, maxPages: 2 });
    expect(pages).toBe(2);
    expect(raws).toHaveLength(10);
  });
});

describe("the export first, the table as the fallback", () => {
  const csv = "Order #,Attendee ID,First name,Last name,Email,Status,Company\r\n5001,A1-1,Ada,Obi,ada@example.com,Attending,Paystack\r\n";

  it("downloads the export with the organiser's sign-in", async () => {
    drawList();
    const fetchMock = vi.fn(async () => new Response(`\uFEFF${csv}`));
    vi.stubGlobal("fetch", fetchMock);
    const out = await readAttendees(document, new URL("http://127.0.0.1:4600/manage/100001/attendees"), rule);
    expect(fetchMock).toHaveBeenCalledWith("http://127.0.0.1:4600/manage/100001/attendees.csv", { credentials: "include" });
    expect(out).toMatchObject({ method: "export", pages: 1, exportError: null });
    expect(out.raws).toEqual([{ fields: { ref: "A1-1", orderRef: "5001", firstName: "Ada", lastName: "Obi", email: "ada@example.com", status: "Attending" }, answers: { Company: "Paystack" } }]);
  });

  it("reads the table when the export comes back as a sign-in page", async () => {
    drawList();
    vi.stubGlobal("fetch", vi.fn(async () => new Response("<!doctype html><h1>Sign in</h1>")));
    const out = await readAttendees(document, new URL("http://127.0.0.1:4600/manage/100001/attendees"), rule);
    expect(out.method).toBe("table");
    expect(out.exportError).toBe("The export came back as a web page, not a file.");
    expect(out.raws).toHaveLength(12);
  });

  it("refuses an export link to another site, and fails without a table to fall back on", async () => {
    document.body.innerHTML = `<a data-testid="export-csv" href="https://evil.test/x.csv">Export</a>`;
    const exportOnly: AttendeesRule = { ...rule, table: undefined };
    await expect(readAttendees(document, new URL("http://127.0.0.1:4600/manage/1/attendees"), exportOnly)).rejects.toThrow("another site");
  });
});

describe("what the panel and the card say", () => {
  it("puts the outcome in words", () => {
    const lines = summaryLines(
      { received: 9, newGuests: 3, alreadyGuests: 1, cancelled: 1, keptOnList: 0, newContacts: 3, skipped: 2, method: "export", pages: 1, guests: { attending: 7, cancelled: 1, refunded: 1, paidMinor: 0, currency: null, readAt: null } },
      "Practice platform",
    );
    expect(lines).toEqual([
      "3 new guests on your list",
      "1 taken off (cancelled or refunded on Practice platform)",
      "1 already on your list",
      "7 attending from Practice platform in all",
      "2 rows without a usable email skipped",
    ]);
  });
});
```

```bash
cd extension && npx tsc --noEmit && npx vitest run && npm run build
```

Expect **20 passed**, and `dist/reader.js` built.

---

## Part F: The web app

On the event page, `frontend/src/app/(app)/events/[id]/page.tsx`:

- **Loading:** `eventListings()` and `eventPlatformAttendees()` are loaded alongside the guests.
- **Where it's listed:** the table is now real.
  - Platforms are the ones ticked in the builder plus any actually listed.
  - The subtitle is the listing's host, "Listing in progress", or "Waiting for the extension".
  - **Sign-ups** shows the attending count read from the platform (falling back to guests with that source), with "read 5 min ago · 3 cancelled" underneath.
  - **Status** shows Live, In progress, Not finished, or Not listed yet.
  - A link opens the listing.
  - The "Your page" row now links to the real page.
- **Before the day:** "Listed on 4+ platforms" ticks itself when four listings are live.
- **Booked on other platforms:** a new section under the guest list. It shows the 12 latest bookings with person, platform, ticket, paid, booked, status pill and answers, then "And N more".

```tsx
import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AppError } from "@iventis/backend/api";
import { EVENT_CATEGORIES, type EventDto } from "@iventis/backend/schemas/event";
import type { EventPaymentsDto } from "@iventis/backend/schemas/payment";
import { can as roleCan } from "@iventis/backend/auth/permissions";
import { getEvent } from "@iventis/backend/services/events";
import { guestsBySource, listGuests } from "@iventis/backend/services/guests";
import { eventPayments } from "@iventis/backend/services/payments";
import { eventListings } from "@iventis/backend/services/extension";
import { eventPlatformAttendees } from "@iventis/backend/services/attendees";
import type { ListingDto, PlatformAttendeeDto } from "@iventis/backend/schemas/extension";
import { getById as getWorkspace } from "@iventis/backend/services/workspaces";
import { GuestsSection } from "@/components/app/guests";
import { coverImage } from "@/lib/covers";
import { daysUntil, money, placeLine, whenLine } from "@/lib/event-format";
import { requireWorkspace } from "@/lib/workspace";
import { CopyButton } from "@/components/ui/toast";
import { env } from "@iventis/backend/env";

export const metadata: Metadata = {
  title: { absolute: "Event · Iventis" },
};

type Params = { params: Promise<{ id: string }> };

export default function EventPage({ params }: Params) {
  return (
    <main className="px-4 py-8 sm:px-6 lg:px-8 lg:py-10">
      <div className="mx-auto max-w-[1320px]">
        <Link href="/events" className="inline-flex items-center gap-2 text-sm font-medium text-ink-500 hover:text-forest-900">
          <i className="fa-regular fa-arrow-left text-xs" />
          Events
        </Link>
        <Suspense fallback={<div aria-hidden="true" className="mt-4 h-[340px] animate-pulse rounded-[32px] bg-forest-950/10" />}>
          <EventDetail params={params} />
        </Suspense>
      </div>
    </main>
  );
}

/** Loads the event (by id or slug) for the current workspace. */
async function EventDetail({ params }: Params) {
  const [{ id }, ctx] = await Promise.all([params, requireWorkspace()]);
  const event = await getEvent(ctx, id).catch((err: unknown) => {
    if (err instanceof AppError && err.status === 404) return null;
    throw err;
  });
  if (!event) notFound();
  const [workspace, guests, bySource, online, listings, booked] = await Promise.all([
    getWorkspace(ctx.workspace.id),
    listGuests(ctx, event.id, { limit: 25, status: "registered" }),
    guestsBySource(ctx, event.id),
    eventPayments(ctx, event.id),
    eventListings(ctx, event.id),
    eventPlatformAttendees(ctx, event.id),
  ]);
  const roles = ctx.workspace.roles;
  const can = {
    write: roleCan(roles, { guest: ["write"] }),
    import: roleCan(roles, { guest: ["import"] }),
    export: roleCan(roles, { guest: ["export"] }),
  };
  return (
    <Detail
      event={event}
      workspaceSlug={workspace?.slug ?? "your-workspace"}
      guests={guests}
      bySource={bySource}
      online={online}
      listings={listings}
      booked={booked}
      can={can}
    />
  );
}

const PLATFORM_ROW: Record<string, { name: string; className: string; content: React.ReactNode }> = {
  eventbrite: { name: "Eventbrite", className: "bg-[#F05537] text-xs font-bold", content: "eb" },
  luma: { name: "Luma", className: "bg-forest-950 text-xs font-bold", content: "lu" },
  meetup: { name: "Meetup", className: "bg-[#ED1C40]", content: <i className="fa-brands fa-meetup" /> },
  linkedin: { name: "LinkedIn", className: "bg-[#0A66C2]", content: <i className="fa-brands fa-linkedin-in" /> },
  eventio: { name: "Event.io", className: "bg-[#6D28D9] text-xs font-bold", content: "ei" },
  practice: { name: "Practice platform", className: "bg-[#3B1F8E]", content: <i className="fa-regular fa-flask" /> },
};

/** A listing's state, as the listings table shows it. */
const LISTING_STATUS = {
  live: { text: "Live", icon: "fa-solid fa-circle-check", className: "text-brand-600" },
  filling: { text: "In progress", icon: "fa-regular fa-pen-to-square", className: "text-gold-700" },
  failed: { text: "Not finished", icon: "fa-regular fa-circle-exclamation", className: "text-[#B42318]" },
} as const;

const BOOKING_STATUS = {
  attending: "bg-brand-50 text-brand-700",
  cancelled: "bg-ink-100 text-ink-700",
  refunded: "bg-gold-100 text-gold-700",
} as const;

/** "just now", "5 min ago", "3 h ago", "2 days ago". */
function timeAgo(iso: string): string {
  const min = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  if (min < 1) return "just now";
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  return h < 48 ? `${h} h ago` : `${Math.round(h / 24)} days ago`;
}

const hostOf = (url: string) => {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
};

const FORMAT_LABEL = { in_person: "In person", online: "Online", hybrid: "Hybrid" } as const;

type DetailProps = {
  event: EventDto;
  workspaceSlug: string;
  guests: Awaited<ReturnType<typeof listGuests>>;
  /** Registered guests per source ("page", "eventbrite", ...). */
  bySource: Awaited<ReturnType<typeof guestsBySource>>;
  /** Payments taken on the event page through Paystack. */
  online: EventPaymentsDto;
  /** The event on other platforms (listed with the extension), with the guests read back from each. */
  listings: ListingDto[];
  /** People who booked on other platforms, as each platform last showed them. */
  booked: PlatformAttendeeDto[];
  can: { write: boolean; import: boolean; export: boolean };
};

function Detail({ event: e, workspaceSlug, guests, bySource, online, listings, booked, can }: DetailProps) {
  // Platforms ticked in the builder, then any listed without being ticked.
  const platforms = [...new Set([...e.platforms, ...listings.map((l) => l.platform)])];
  const revenue = e.tickets.reduce((sum, t) => sum + t.sold * t.priceMinor, 0);
  const days = e.startsAt ? daysUntil(e.startsAt, e.timezone) : null;
  const endTime =
    e.endsAt && e.endsLocal?.slice(0, 10) === e.startsLocal?.slice(0, 10)
      ? new Intl.DateTimeFormat("en-US", { timeZone: e.timezone, hour: "numeric", minute: "2-digit" }).format(new Date(e.endsAt))
      : null;
  const when = whenLine(e);
  const regPct = e.capacity ? Math.min(100, Math.round((e.registered / e.capacity) * 100)) : 0;
  // The event's public page (/e/<workspace>/<event>). Drafts have none yet.
  const pagePath = `/e/${workspaceSlug}/${e.slug}`;
  const pageLink = `${env.APP_URL.replace(/\/$/, "")}${pagePath}`;
  const pageUrl = pageLink.replace(/^https?:\/\//, "");
  const hasPage = e.status !== "draft";
  const category = e.category ? EVENT_CATEGORIES[e.category as keyof typeof EVENT_CATEGORIES] : null;

  // "Before the day": what we can tell from the event itself is pre-ticked; the rest are the organiser's own ticks.
  const checklist = [
    { label: "Venue confirmed", done: e.format === "online" || !!e.venueName },
    { label: "Listed on 4+ platforms", done: listings.filter((l) => l.status === "live").length >= 4 },
    { label: "Reminder emails scheduled", done: false },
    // Ticked when every speaker has a bio; with no speakers yet, a link to add them.
    e.speakers.length > 0 && e.speakers.every((p) => p.bio)
      ? { label: "Speakers' bios collected", done: true }
      : { label: "Speakers' bios collected", done: false, action: { href: `/events/${e.id}/edit#s-speakers`, text: e.speakers.length ? "Add bios" : "Add" } },
    { label: "Door staff invited to check-in", done: false, action: { href: "/settings", text: "Invite" } },
    { label: "Post-event survey ready", done: false, action: { href: "/emails", text: "Set up" } },
  ];
  const checked = checklist.filter((c) => c.done).length;

  return (
    <>
        {/* ============ <EventHero /> ============ */}
        <section className="relative isolate mt-4 overflow-hidden rounded-[32px] bg-forest-950 text-white">
          <Image preload src={coverImage(e.cover)} alt="" width={1600} height={800} className="absolute inset-0 -z-20 h-full w-full object-cover" sizes="100vw" />
          <div aria-hidden="true" className="absolute inset-0 -z-10 bg-gradient-to-t from-forest-950 via-forest-950/70 to-forest-950/20" />
          <div className="flex min-h-[300px] flex-col justify-end p-6 sm:p-8 lg:min-h-[340px]">
            <div className="flex flex-wrap gap-2">
              {e.phase === "live" && (
                <span className="flex items-center gap-1.5 rounded-full bg-brand-500 px-3 py-1 text-xs font-bold">
                  <span className="h-1.5 w-1.5 rounded-full bg-white" />
                  Live
                </span>
              )}
              {e.phase === "draft" && (
                <span className="flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-xs font-bold backdrop-blur">
                  <i className="fa-regular fa-pen text-[10px]" />
                  Draft
                </span>
              )}
              {(e.phase === "past" || e.phase === "archived") && (
                <span className="rounded-full bg-ink-100 px-3 py-1 text-xs font-bold text-ink-700">
                  {e.phase === "past" ? "Ended" : "Archived"}
                </span>
              )}
              <span className="rounded-full bg-white/15 px-3 py-1 text-xs font-medium backdrop-blur">
                {[category?.split(" / ")[0], FORMAT_LABEL[e.format]].filter(Boolean).join(" · ")}
              </span>
              {days !== null && days >= 0 && e.phase !== "past" && (
                <span className="rounded-full bg-gold-400 px-3 py-1 text-xs font-bold text-forest-950">
                  {days === 0 ? "Today" : days === 1 ? "Tomorrow" : `${days} days to go`}
                </span>
              )}
            </div>
            <div className="mt-4 flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
              <div>
                <h1 className="max-w-2xl text-[34px] font-bold leading-[1.05] tracking-tight sm:text-5xl">
                  {e.title}
                </h1>
                <p className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm text-white/70">
                  <span>
                    <i className="fa-regular fa-calendar mr-1.5" />
                    {when ? (endTime ? `${when} – ${endTime}` : when) : "Date not set"}
                  </span>
                  <span>
                    <i className="fa-regular fa-location-dot mr-1.5" />
                    {placeLine(e) ?? "Venue not set"}
                  </span>
                </p>
              </div>
              <div className="flex flex-wrap gap-2 lg:shrink-0 lg:flex-nowrap">
                {e.phase !== "archived" && (
                  <Link href={`/events/${e.id}/edit`} className="inline-flex items-center gap-2 rounded-full bg-white px-5 py-2.5 text-sm font-semibold text-forest-950 transition hover:bg-gold-300">
                    <i className="fa-regular fa-pen" />
                    {e.phase === "draft" ? "Continue editing" : "Edit event"}
                  </Link>
                )}
                {hasPage ? (
                  <a href={pagePath} target="_blank" rel="noopener" className="inline-flex items-center gap-2 rounded-full px-4 py-2.5 text-sm font-medium ring-1 ring-white/30 backdrop-blur transition hover:bg-white/10">
                    <i className="fa-regular fa-arrow-up-right-from-square text-xs" />
                    Open page
                  </a>
                ) : (
                  <span title="Publish the event to open its page" aria-disabled="true" className="inline-flex cursor-not-allowed items-center gap-2 rounded-full px-4 py-2.5 text-sm font-medium opacity-50 ring-1 ring-white/30">
                    <i className="fa-regular fa-arrow-up-right-from-square text-xs" />
                    Open page
                  </span>
                )}
                <CopyButton text={pageLink} disabled={!hasPage} title={hasPage ? undefined : "Publish the event to get its link"} className="inline-flex items-center gap-2 rounded-full px-4 py-2.5 text-sm font-medium ring-1 ring-white/30 backdrop-blur transition hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent">
                  <i className="fa-regular fa-link-simple" />
                  Copy link
                </CopyButton>
                <button type="button" aria-label="More actions" className="grid h-10 w-10 place-items-center rounded-full ring-1 ring-white/30 backdrop-blur transition hover:bg-white/10">
                  <i className="fa-regular fa-ellipsis" />
                </button>
              </div>
            </div>
          </div>
        </section>
        {/* section tabs (anchors) */}
        <nav aria-label="Event sections" className="iv-noscroll sticky top-[72px] z-20 -mx-4 mt-6 flex gap-1 overflow-x-auto bg-paper/90 px-4 py-2 text-sm font-semibold backdrop-blur sm:mx-0 sm:px-0">
          <a href="#overview" className="shrink-0 rounded-full bg-forest-900 px-4 py-2 text-white">
            Overview
          </a>
          <a href="#listings" className="shrink-0 rounded-full px-4 py-2 text-ink-500 hover:text-forest-900">
            Listings
          </a>
          <a href="#guests" className="shrink-0 rounded-full px-4 py-2 text-ink-500 hover:text-forest-900">
            Guests{" "}
            <span className="opacity-60">
              {e.registered}
            </span>
          </a>
          <a href="#tickets" className="shrink-0 rounded-full px-4 py-2 text-ink-500 hover:text-forest-900">
            Tickets
          </a>
          <a href="#emails" className="shrink-0 rounded-full px-4 py-2 text-ink-500 hover:text-forest-900">
            Emails
          </a>
          <Link href={`/checkin/${e.slug}`} className="shrink-0 rounded-full px-4 py-2 text-ink-500 hover:text-forest-900">
            Check-in{" "}
            <i className="fa-regular fa-arrow-up-right text-[10px]" />
          </Link>
        </nav>
        {/* ============ KPIs ============ */}
        <div id="overview" className="mt-4 grid scroll-mt-40 grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          <div className="rounded-3xl bg-white p-5 ring-1 ring-forest-900/10 sm:p-6">
            <p className="text-sm text-ink-500">
              Registered
            </p>
            <p className="mt-3 font-display text-4xl font-bold text-forest-900">
              {e.registered}
              {e.capacity !== null && (
                <>
                  {" "}
                  <span className="text-lg font-medium text-ink-300">
                    / {e.capacity}
                  </span>
                </>
              )}
            </p>
            <div className="mt-3 h-2 rounded-full bg-paper">
              <div className="h-full rounded-full bg-brand-500" style={{ width: `${regPct}%` }} />
            </div>
          </div>
          <div className="rounded-3xl bg-white p-5 ring-1 ring-forest-900/10 sm:p-6">
            <p className="text-sm text-ink-500">
              Ticket revenue
            </p>
            <p className="mt-3 font-display text-4xl font-bold text-forest-900">
              {money(revenue, e.currency, false)}
            </p>
            <p className="mt-2 text-xs text-ink-500">
              {online.paid > 0
                ? `${money(online.collectedMinor, online.currency, false)} paid online · ${online.paid} ${online.paid === 1 ? "order" : "orders"}`
                : "across all platforms"}
              {online.refunded > 0 && ` · ${online.refunded} refunded`}
            </p>
            {online.refundFailed > 0 && (
              <p role="alert" className="mt-2 rounded-xl bg-[#FDECEC] px-3 py-2 text-xs font-medium text-[#B42318]">
                {online.refundFailed} {online.refundFailed === 1 ? "payment needs" : "payments need"} refunding by hand in Paystack: the event was full and the
                automatic refund failed.
              </p>
            )}
          </div>
          <div className="rounded-3xl bg-white p-5 ring-1 ring-forest-900/10 sm:p-6">
            <p className="text-sm text-ink-500">
              Page visits
            </p>
            <p className="mt-3 font-display text-4xl font-bold text-forest-900">
              —
            </p>
            <p className="mt-2 text-xs text-ink-500">
              Counted once your page is live
            </p>
          </div>
          <div className="rounded-3xl bg-forest-900 p-5 text-white sm:p-6">
            <p className="text-sm text-white/60">
              Email open rate
            </p>
            <p className="mt-3 font-display text-4xl font-bold">
              —
            </p>
            <p className="mt-2 text-xs text-white/55">
              No emails sent yet
            </p>
          </div>
        </div>
        <div className="mt-6 grid gap-6 xl:grid-cols-[1.6fr_1fr]">
          {/* ============ <EventListings /> one event, every platform ============ */}
          <section id="listings" className="scroll-mt-40 rounded-[28px] bg-white p-6 ring-1 ring-forest-900/10 sm:p-7">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-xl font-bold text-forest-900">
                  Where it&apos;s listed
                </h2>
                <p className="text-sm text-ink-500">
                  {platforms.length
                    ? `One event in Iventis, ${platforms.length + 1} listings out there. Guests who book on a platform join your list when the extension reads it.`
                    : "One event in Iventis, on your own page."}
                </p>
              </div>
              <Link href="/sync" className="text-sm font-semibold text-brand-600 hover:text-brand-700">
                Sync settings
              </Link>
            </div>
            <div className="iv-scroll -mx-6 mt-5 overflow-x-auto px-6 sm:-mx-7 sm:px-7">
              <table className="w-full min-w-[560px] text-left text-sm">
                <thead className="text-xs uppercase tracking-wider text-ink-500">
                  <tr className="border-b border-ink-100">
                    <th className="pb-3 font-medium">
                      Platform
                    </th>
                    <th className="pb-3 font-medium">
                      Sign-ups
                    </th>
                    <th className="pb-3 font-medium">
                      Status
                    </th>
                    <th className="pb-3">
                      <span className="sr-only">
                        Actions
                      </span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ink-100">
                  <tr>
                    <td className="py-3.5">
                      <div className="flex items-center gap-3">
                        <span className="grid h-9 w-9 place-items-center rounded-xl bg-brand-500 text-white">
                          <i className="fa-regular fa-globe" />
                        </span>
                        <div>
                          <b className="block text-forest-900">
                            Your page
                          </b>
                          <span className="text-xs text-ink-500">
                            {pageUrl}
                          </span>
                        </div>
                      </div>
                    </td>
                    <td className="py-3.5">
                      <b className="font-display text-lg text-forest-900">
                        {bySource.page ?? 0}
                      </b>
                    </td>
                    <td className="py-3.5">
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-brand-600">
                        <i className="fa-solid fa-circle-check" />
                        Source
                      </span>
                    </td>
                    <td className="py-3.5 text-right">
                      <a href={hasPage ? pagePath : `/events/${e.id}/edit#s-publish`} target={hasPage ? "_blank" : undefined} rel="noopener" aria-label="Open your page" className="inline-grid h-8 w-8 place-items-center rounded-full text-ink-500 hover:bg-paper">
                        <i className="fa-regular fa-arrow-up-right-from-square text-xs" />
                      </a>
                    </td>
                  </tr>
                  {platforms.map((p) => {
                    const listing = listings.find((l) => l.platform === p);
                    const row = PLATFORM_ROW[p] ?? { name: listing?.platformName ?? p, className: "bg-ink-500 text-xs font-bold", content: p.slice(0, 2) };
                    const status = listing ? LISTING_STATUS[listing.status] : null;
                    const fromPlatform = listing?.guests.readAt ? listing.guests.attending : (bySource[p as keyof typeof bySource] ?? 0);
                    return (
                      <tr key={p}>
                        <td className="py-3.5">
                          <div className="flex items-center gap-3">
                            <span className={`grid h-9 w-9 place-items-center rounded-xl text-white ${row.className}`}>
                              {row.content}
                            </span>
                            <div>
                              <b className="block text-forest-900">
                                {row.name}
                              </b>
                              <span className="text-xs text-ink-500">
                                {listing?.url ? hostOf(listing.url) : listing ? "Listing in progress" : "Waiting for the extension"}
                              </span>
                            </div>
                          </div>
                        </td>
                        <td className="py-3.5">
                          {fromPlatform ? (
                            <b className="font-display text-lg text-forest-900">
                              {fromPlatform}
                            </b>
                          ) : (
                            <b className="font-display text-lg text-ink-300">
                              —
                            </b>
                          )}
                          {listing?.status === "live" && (
                            <span className="block text-xs text-ink-500">
                              {listing.guests.readAt
                                ? `read ${timeAgo(listing.guests.readAt)}${listing.guests.cancelled + listing.guests.refunded ? ` · ${listing.guests.cancelled + listing.guests.refunded} cancelled` : ""}`
                                : "not read yet"}
                            </span>
                          )}
                        </td>
                        <td className="py-3.5">
                          {status ? (
                            <span className={`inline-flex items-center gap-1 text-xs font-semibold ${status.className}`}>
                              <i className={status.icon} />
                              {status.text}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-xs font-semibold text-ink-500">
                              <i className="fa-regular fa-clock" />
                              Not listed yet
                            </span>
                          )}
                        </td>
                        <td className="py-3.5 text-right">
                          {listing?.url && (
                            <a href={listing.url} target="_blank" rel="noopener noreferrer" aria-label={`Open the listing on ${row.name}`} className="inline-grid h-8 w-8 place-items-center rounded-full text-ink-500 hover:bg-paper">
                              <i className="fa-regular fa-arrow-up-right-from-square text-xs" />
                            </a>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <Link href={`/events/${e.id}/edit#s-publish`} className="mt-4 flex w-full items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-forest-900/15 py-3 text-sm font-semibold text-forest-900 transition hover:border-brand-400">
              <i className="fa-regular fa-plus" />
              List on another platform
            </Link>
          </section>
          {/* ============ <EventChecklist /> ============ */}
          <section className="rounded-[28px] bg-forest-900 p-6 xl:self-start text-white sm:p-7">
            <div className="flex items-center justify-between">
              <h2 className="text-xl font-bold">
                Before the day
              </h2>
              <span className="rounded-full bg-white/10 px-3 py-1 text-xs font-semibold">
                {checked} of {checklist.length}
              </span>
            </div>
            <div className="mt-3 h-1.5 rounded-full bg-white/10">
              <div className="h-full rounded-full bg-gold-400" style={{ width: `${Math.round((checked / checklist.length) * 100)}%` }} />
            </div>
            <ul className="mt-5 space-y-2">
              {checklist.map((c) => (
                <li key={c.label}>
                  <label className="flex cursor-pointer items-center gap-3 rounded-2xl bg-white/[.06] p-3 text-sm">
                    <input type="checkbox" defaultChecked={c.done} className="peer h-5 w-5 accent-brand-500" />
                    <span className="flex-1 peer-checked:text-white/45 peer-checked:line-through">
                      {c.label}
                    </span>
                    {c.action && (
                      <Link href={c.action.href} className="text-xs font-semibold text-gold-300">
                        {c.action.text}
                      </Link>
                    )}
                  </label>
                </li>
              ))}
            </ul>
          </section>
        </div>
        {/* ============ <GuestsTable /> ============ */}
        <GuestsSection
          event={{ id: e.id, title: e.title, timezone: e.timezone, open: e.status !== "archived" }}
          tickets={e.tickets.map(({ id, name, capacity, sold }) => ({ id, name, capacity, sold }))}
          initial={guests}
          can={can}
        />
        {booked.length > 0 && <BookedElsewhere booked={booked} listings={listings} currency={e.currency} timezone={e.timezone} />}
        <div className="mt-6 grid gap-6 lg:grid-cols-2">
          {/* ============ <TicketBreakdown /> ============ */}
          <section id="tickets" className="scroll-mt-40 rounded-[28px] bg-white p-6 ring-1 ring-forest-900/10 sm:p-7">
            <h2 className="text-xl font-bold text-forest-900">
              Tickets
            </h2>
            <p className="text-sm text-ink-500">
              Sold across every platform
            </p>
            {e.tickets.length === 0 ? (
              <p className="mt-6 text-sm text-ink-500">
                No ticket types yet.{" "}
                <Link href={`/events/${e.id}/edit#s-tickets`} className="font-semibold text-brand-600 hover:text-brand-700">
                  Add tickets
                </Link>
              </p>
            ) : (
              <ul className="mt-6 space-y-5">
                {e.tickets.map((t) => {
                  const pill =
                    t.saleState === "sold_out"
                      ? "Sold out"
                      : t.saleState === "ended"
                        ? "Sales ended"
                        : t.saleState === "scheduled" && t.salesStart
                          ? `Opens ${new Intl.DateTimeFormat("en-GB", { timeZone: e.timezone, day: "numeric", month: "short" }).format(new Date(t.salesStart))}`
                          : null;
                  const pct = t.capacity ? Math.min(100, Math.round((t.sold / t.capacity) * 100)) : 0;
                  return (
                    <li key={t.id}>
                      <div className="flex items-center justify-between text-sm">
                        <span className="font-medium text-forest-900">
                          {t.name} · {money(t.priceMinor, e.currency)}
                        </span>
                        <span className="text-ink-500">
                          <b className="text-forest-900">
                            {t.sold}
                          </b>
                          {t.capacity !== null && <>{" "}/ {t.capacity}</>}
                          {pill && (
                            <>
                              {" "}
                              <span className={`ml-1 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${t.saleState === "scheduled" ? "bg-gold-100 text-gold-700" : "bg-forest-900 text-gold-400"}`}>
                                {pill}
                              </span>
                            </>
                          )}
                        </span>
                      </div>
                      <div className="mt-2 h-3 rounded-full bg-paper">
                        <div className="h-full rounded-full bg-brand-500" style={{ width: `${pct}%` }} />
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
          {/* ============ <EventEmails /> ============ */}
          <section id="emails" className="scroll-mt-40 rounded-[28px] bg-white p-6 ring-1 ring-forest-900/10 sm:p-7">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-xl font-bold text-forest-900">
                  Emails for this event
                </h2>
                <p className="text-sm text-ink-500">
                  No sequence yet
                </p>
              </div>
              <Link href="/emails" className="text-sm font-semibold text-brand-600 hover:text-brand-700">
                Set up
              </Link>
            </div>
            <div className="mt-5 rounded-2xl bg-paper p-6 text-center">
              <i className="fa-regular fa-envelope-open-text text-3xl text-ink-300" />
              <p className="mt-3 text-sm text-ink-500">
                Confirmation, reminder and thank-you emails for this event will show here once email follow-ups are switched on.
              </p>
            </div>
          </section>
        </div>
    </>
  );
}

/**
 * People who booked on other platforms, as each platform last showed them
 * (read back by the extension, D-72): ticket, what they paid, when, their
 * status there and their answers to the organiser's questions. Attending
 * ones are also on the guest list above.
 */
function BookedElsewhere({ booked, listings, currency, timezone }: { booked: PlatformAttendeeDto[]; listings: ListingDto[]; currency: string; timezone: string }) {
  const SHOW = 12;
  const name = (platform: string) => PLATFORM_ROW[platform]?.name ?? listings.find((l) => l.platform === platform)?.platformName ?? platform;
  const when = (iso: string) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: timezone }).format(new Date(iso));
  return (
    <section id="booked" className="mt-6 scroll-mt-40 rounded-[28px] bg-white p-6 ring-1 ring-forest-900/10 sm:p-7">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-forest-900">
            Booked on other platforms
          </h2>
          <p className="text-sm text-ink-500">
            Read back by the Iventis extension: {booked.filter((b) => b.status === "attending").length} attending,{" "}
            {booked.filter((b) => b.status !== "attending").length} cancelled or refunded. Attending people are on your guest list and can be checked in.
          </p>
        </div>
      </div>
      <div className="iv-scroll -mx-6 mt-5 overflow-x-auto px-6 sm:-mx-7 sm:px-7">
        <table className="w-full min-w-[760px] text-left text-sm">
          <thead className="text-xs uppercase tracking-wider text-ink-500">
            <tr className="border-b border-ink-100">
              <th className="pb-3 font-medium">Person</th>
              <th className="pb-3 font-medium">Platform</th>
              <th className="pb-3 font-medium">Ticket</th>
              <th className="pb-3 font-medium">Paid</th>
              <th className="pb-3 font-medium">Booked</th>
              <th className="pb-3 font-medium">Status</th>
              <th className="pb-3 font-medium">Answers</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-ink-100">
            {booked.slice(0, SHOW).map((b) => (
              <tr key={b.id} className="align-top">
                <td className="py-3">
                  <b className="block text-forest-900">{b.name}</b>
                  <span className="text-xs text-ink-500">{b.email}{b.phone ? ` · ${b.phone}` : ""}</span>
                </td>
                <td className="py-3 text-ink-700">{name(b.platform)}</td>
                <td className="py-3 text-ink-700">{b.ticket ?? "—"}</td>
                <td className="py-3 text-ink-700">{b.amountPaidMinor === null ? "—" : money(b.amountPaidMinor, b.currency ?? currency)}</td>
                <td className="py-3 text-ink-700">{b.orderedAt ? when(b.orderedAt) : "—"}</td>
                <td className="py-3">
                  <span className={`rounded-full px-2.5 py-1 text-xs font-semibold capitalize ${BOOKING_STATUS[b.status]}`}>{b.status}</span>
                </td>
                <td className="py-3 text-xs text-ink-700">
                  {Object.entries(b.answers).length
                    ? Object.entries(b.answers).map(([q, a]) => (
                        <span key={q} className="block">
                          <span className="text-ink-500">{q}:</span> {a}
                        </span>
                      ))
                    : "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {booked.length > SHOW && (
        <p className="mt-3 text-xs text-ink-500">
          And {booked.length - SHOW} more. Everyone attending is in the guest list above, marked with their platform.
        </p>
      )}
    </section>
  );
}
```

---

## Part G: Check it end to end

1. Start the services. Run `npm run practice-site --workspace extension`, and start the app (`npm run dev`, or `next build` then `next start`).
2. Load `extension/dist` unpacked (guide 16, Part H) and connect it.
3. List an event on the practice platform and publish it there (guide 16, Part J).
4. In the side panel, on that event, press **Bring in guests**. Allow the site if asked.
   - A background tab opens, the card reads "Reading your guests…", and the tab closes.
   - The panel shows "6 new guests on your list · 6 attending from Practice platform in all".
5. On the practice platform's attendee page, press **Cancel** on one person and **Refund** on another, then **Add a booking**.
6. Wait 5 minutes (the automatic-read limit), or press **Bring in guests** again. Expect "1 new guest, 2 taken off".
7. In Iventis, open the event:
   - the listing row shows the count and "read … ago";
   - "Booked on other platforms" lists everyone with their answers;
   - the guest list has the practice guests with the "Practice platform" pill;
   - the Sync activity shows "Brought in from Practice platform: …".
8. Check in one practice guest at the door, cancel them on the practice platform, and read again. They stay on the list ("kept").

What was checked when this guide was written (2026-12-22):
- **API and engine end to end:** the practice platform's real attendee page was loaded in jsdom (its own script drew the list). The extension's `readAttendees` read it by export, then by table across 2 pages after cancel, refund and two new bookings. The records went to the running API with an extension token. Results:

  | Read | Outcome |
  |---|---|
  | 1st | 6 new guests, 7 new contacts |
  | 2nd | 2 new guests, 2 taken off |
  | 3rd | no changes |

  The event went from 96 to 102 guests, 0 ticket emails were sent, and there were 2 activity lines. The signed-in event page showed the listing as "Live · read just now · 3 cancelled", and every booking with ticket, ₦4,500, status and answers.
- **Not clicked through in Chrome:** the browser automation connection was down when this was written. The side panel button, the automatic read and the on-page card are covered by type checks and unit tests, but not yet by a real click-through. Do steps 2–8 above in Chrome before relying on it.

## What can go wrong

| What you see | Why | Fix |
|---|---|---|
| `next build`: `The "paths[0]" argument must be of type string` | An API route imports `services/site-packs.ts`, which resolves its folder with `import.meta.dirname` (undefined in the bundle) | Import pack serving from `services/packs.ts` (C1) |
| 500 `ON CONFLICT DO UPDATE command cannot affect row a second time` | One person's email appears twice in one contacts upsert | One entry per email before `upsertContacts` (C3, step 3) |
| `packs:sync`: `add "x" to GUEST_SOURCES` | A pack reads guests but its id isn't a guest source | Add it to `GUEST_SOURCES`, `SOURCE_PILL`, `SOURCE_ICON` (B3) |
| 422 `listing_not_live` | The event isn't published on that platform through the extension (no live listing) | List it first; or "I've published it" (guide 16) so Iventis has its address |
| "Iventis doesn't know the event's address on X" | The listing is live but `external_id` is empty (published by pasting a URL the pack's `idPattern` couldn't read) | Open the listing on the platform; fix the pack's `success.idPattern` |
| The card says "This isn't …'s attendee list" | Signed out (a sign-in page never matches `page`), or the platform changed the page | Sign in and press Bring in guests again; if it persists, update the pack's `attendees.page` |
| Export ignored, table read instead | The export link is missing, points elsewhere, or answered with HTML | Expected fallback. Check `link` in the pack if the platform does have an export |
| Only the first page read | The "Next" control wasn't found, or the rows didn't change within 5 s | Check `table.next`; make sure `row` matches only people rows |
| Nobody added, many skipped | The email column/cell isn't matched | Check `columns.email` / `cells.email` against the real headers/markup |
| Automatic read never happens | Switch off in Options, no permission for the site, `idPattern` doesn't match the address, or read in the last 5 min | Check each in that order |
| A guest the organiser cancelled came back | It shouldn't: only a status *change* on the platform re-adds. If it happens, the platform showed them cancelled then attending again | Expected in that case; the platform is the truth for its own bookings |

## Files in this guide

| File | What |
|---|---|
| `packages/site-pack/src/schema.ts` | `attendees` rule, `readsGuests` in summaries |
| `packages/site-pack/src/attendees.ts` | CSV, money, dates, statuses, `toAttendees` (pure) |
| `packages/site-pack/src/attendee-schema.ts` | The record the API checks |
| `packages/site-pack/tests/attendees.test.ts` | Tests |
| `backend/src/db/schema/extension.ts` | `platform_attendees`, `listings.attendees_read_at` |
| `backend/src/db/migrations/0009_attendees_read_back.sql` | Migration |
| `backend/src/schemas/guest.ts` | `eventio`, `practice` sources, `platformSource()` |
| `backend/src/schemas/extension.ts` | Shapes |
| `backend/src/services/packs.ts` | Pack serving (moved) |
| `backend/src/services/attendees.ts` | Saving people read back; totals; lookups |
| `backend/src/api/endpoints/extension.ts` | 3 endpoints |
| `frontend/src/app/api/v1/...` | 3 route files |
| `backend/tests/attendees.test.ts` | Tests |
| `backend/site-packs/practice.json` | `attendees` section, version .4 |
| `extension/scripts/practice-site.mjs`, `practice-site/app.js`, `index.html` | Attendee list, CSV, add/cancel/refund |
| `extension/src/engine/read.ts` | Reading the page |
| `extension/src/content/reader.ts` | The reader content script |
| `extension/src/onpage/toast.ts` | The card on the page |
| `extension/src/background/reads.ts` | Starting, automatic reads, sending |
| `extension/src/shared/*` | State, messages, API types, summary lines |
| `extension/src/sidepanel/views/EventView.tsx` | Bring in guests |
| `extension/src/options/main.tsx` | The automatic-read switch |
| `extension/tests/read.test.ts` | Tests |
| `frontend/src/app/(app)/events/[id]/page.tsx` | Real listings table, Booked on other platforms |
