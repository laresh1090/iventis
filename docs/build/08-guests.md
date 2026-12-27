# 08. Guests: contacts, registrations, CSV import and export

**Goal:** an event has a real guest list. Organisers add guests one by one or import a CSV file (with a preview first), search and filter the list, and download it as a CSV file. Every guest is also a contact, so the next slice can build the Contacts page on top. Tickets can never be oversold, even when two people take the last place at the same moment.
**Time:** about 4–6 hours.
**Before you start:** guide 07 is done, `npm test` passes, and `npm run db:seed` creates the 8 demo events.

## What you will build

```
Event page → Guests section (client component)
   search / source filter / Show more ── GET  /api/v1/events/{id}/guests?q=&source=&cursor=
   Add guests → One person            ── POST /api/v1/events/{id}/guests
              → Import a file          ── POST /api/v1/events/{id}/guests/import  (dryRun: true, then false)
   Export                              ── GET  /api/v1/events/{id}/guests/export  (text/csv)
   (API only, UI later)                ── POST /api/v1/events/{id}/guests/{guestId}/cancel

services/guests.ts
   contacts       one row per person per workspace (email unique, lower-case)
   registrations  one row per person per event: ticket, source, status, ticket code
   ticket_types   locked (SELECT ... FOR UPDATE) while guests are added
```

Words used in this guide:
- **Contact:** one person in a workspace, found by email. The same person at three events is one contact.
- **Registration (guest):** a contact's place at one event. It says which ticket, where they signed up (the *source*), and whether it is `registered` or `cancelled`.
- **Source:** `page` (the organiser's own registration page, later), `eventbrite`, `luma`, `meetup`, `linkedin`, `manual` ("Added by you"), `import`, `walk_in`.
- **Dry run:** do everything, report the result, then undo it. The import preview is a dry run.
- **Row lock:** `SELECT ... FOR UPDATE` makes other transactions wait for that row until this transaction ends. We lock the event's ticket types while adding guests, so two requests can't both take the last place.
- **CSV injection:** a spreadsheet runs a cell that starts with `=`, `+`, `-` or `@` as a formula. An exported guest list must never let a guest's name do that.

---

## Step 1: New id prefixes and a secret generator

In `backend/src/lib/id.ts`, add `"con"` (contacts) and `"reg"` (registrations) to `IdPrefix`, and add `newSecret()` for ticket codes (they become QR codes in the check-in slice, so they must be unguessable):

```ts
/**
 * Ids for our own tables: a short prefix that says what the id is, then 20
 * random characters. Example: "evt_3k9x2m7qa1b8c4d6e0fz".
 *
 * Why a prefix: an id seen in a log, URL or support message tells you at once
 * which table it belongs to. Why random (not 1, 2, 3...): nobody can guess
 * other ids or count how many events exist.
 */
import { randomBytes } from "node:crypto";

const ALPHABET = "0123456789abcdefghijklmnopqrstuvwxyz";

export type IdPrefix = "evt" | "tkt" | "agd" | "con" | "reg";

export function newId(prefix: IdPrefix): string {
  const bytes = randomBytes(20);
  let out = "";
  // 36 does not divide 256 evenly; dropping bytes >= 252 keeps every character equally likely.
  for (const b of bytes) if (b < 252) out += ALPHABET[b % 36];
  while (out.length < 20) {
    const [b] = randomBytes(1);
    if (b! < 252) out += ALPHABET[b! % 36];
  }
  return `${prefix}_${out}`;
}

/**
 * A secret that must be unguessable, e.g. the ticket code behind a guest's QR
 * code: 18 random bytes (144 bits) as 24 URL-safe characters.
 */
export function newSecret(): string {
  return randomBytes(18).toString("base64url");
}
```

## Step 2: The tables

Create `backend/src/db/schema/guests.ts`:

```ts
/**
 * People: contacts and their registrations for events.
 *
 *   contacts       one person in one workspace, found by email (unique per
 *                  workspace, stored lower-case). Every guest is a contact, so
 *                  the Contacts page shows everyone across all events.
 *   registrations  a contact's place at one event ("a guest"): which ticket,
 *                  where they signed up (source), and a ticket code for the QR
 *                  code used at check-in.
 *
 * A person can be registered for an event only once (unique event + contact).
 * Cancelling keeps the row (status "cancelled") so history and counts stay true.
 */
import { sql } from "drizzle-orm";
import { index, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import { user, workspace } from "./auth.ts";
import { events, ticketTypes } from "./events.ts";

const timestamps = {
  createdAt: timestamp({ withTimezone: true, precision: 3 }).notNull().defaultNow(),
  updatedAt: timestamp({ withTimezone: true, precision: 3 })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
};

export const contacts = pgTable(
  "contacts",
  {
    id: text().primaryKey(), // con_...
    workspaceId: text()
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    email: text().notNull(), // always lower-case
    name: text().notNull(),
    phone: text(),
    company: text(),
    jobTitle: text(),
    city: text(),
    notes: text(),
    tags: text()
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    // Where we first met this person (a registration source, see registrations.source)
    firstSource: text().notNull(),
    unsubscribedAt: timestamp({ withTimezone: true, precision: 3 }),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("contacts_workspace_email_idx").on(t.workspaceId, t.email),
    index("contacts_workspace_created_idx").on(t.workspaceId, t.createdAt, t.id),
  ],
);

export const registrations = pgTable(
  "registrations",
  {
    id: text().primaryKey(), // reg_...
    workspaceId: text()
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    eventId: text()
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    contactId: text()
      .notNull()
      .references(() => contacts.id, { onDelete: "cascade" }),
    // A ticket type can't be deleted while guests hold it (services/events.ts),
    // so "set null" only happens when the whole event is deleted anyway.
    ticketTypeId: text().references(() => ticketTypes.id, { onDelete: "set null" }),
    // page | eventbrite | luma | meetup | linkedin | manual | import | walk_in
    source: text().notNull(),
    status: text().notNull().default("registered"), // registered | cancelled
    // Secret code printed as the QR code on the ticket (check-in, next slice)
    ticketCode: text().notNull(),
    cancelledAt: timestamp({ withTimezone: true, precision: 3 }),
    addedBy: text().references(() => user.id, { onDelete: "set null" }),
    ...timestamps, // createdAt = when they registered
  },
  (t) => [
    uniqueIndex("registrations_event_contact_idx").on(t.eventId, t.contactId),
    uniqueIndex("registrations_ticket_code_idx").on(t.ticketCode),
    index("registrations_event_created_idx").on(t.eventId, t.createdAt, t.id),
    index("registrations_contact_idx").on(t.contactId),
    index("registrations_ticket_type_idx").on(t.ticketTypeId),
  ],
);
```

Points to notice:
- **`contacts_workspace_email_idx`** is unique on (workspace, email). This is what makes "one person = one contact" true even if two imports run at once: the database itself refuses a second row.
- **`registrations_event_contact_idx`** is unique on (event, contact): one place per person per event.
- **Cancelling keeps the row** (`status = 'cancelled'`), so history and "came back" numbers stay right. Adding the person again flips it back.
- **`created_at` is the registration time.** The guest list is ordered by it, newest first.

Add `export * from "./guests.ts";` to `backend/src/db/schema/index.ts`, then (in `iventis`):

```
npm run db:generate
```

drizzle-kit gives the file a random name. Rename it to `0003_guests.sql` and change its `"tag"` in `backend/src/db/migrations/meta/_journal.json` to `"0003_guests"`. Then:

```
npm run db:migrate
```

The migration, for comparison:

```sql
CREATE TABLE "contacts" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"email" text NOT NULL,
	"name" text NOT NULL,
	"phone" text,
	"company" text,
	"job_title" text,
	"city" text,
	"notes" text,
	"tags" text[] DEFAULT '{}'::text[] NOT NULL,
	"first_source" text NOT NULL,
	"unsubscribed_at" timestamp (3) with time zone,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "registrations" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"event_id" text NOT NULL,
	"contact_id" text NOT NULL,
	"ticket_type_id" text,
	"source" text NOT NULL,
	"status" text DEFAULT 'registered' NOT NULL,
	"ticket_code" text NOT NULL,
	"cancelled_at" timestamp (3) with time zone,
	"added_by" text,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "contacts" ADD CONSTRAINT "contacts_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "registrations" ADD CONSTRAINT "registrations_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "registrations" ADD CONSTRAINT "registrations_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "registrations" ADD CONSTRAINT "registrations_contact_id_contacts_id_fk" FOREIGN KEY ("contact_id") REFERENCES "public"."contacts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "registrations" ADD CONSTRAINT "registrations_ticket_type_id_ticket_types_id_fk" FOREIGN KEY ("ticket_type_id") REFERENCES "public"."ticket_types"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "registrations" ADD CONSTRAINT "registrations_added_by_user_id_fk" FOREIGN KEY ("added_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "contacts_workspace_email_idx" ON "contacts" USING btree ("workspace_id","email");--> statement-breakpoint
CREATE INDEX "contacts_workspace_created_idx" ON "contacts" USING btree ("workspace_id","created_at","id");--> statement-breakpoint
CREATE UNIQUE INDEX "registrations_event_contact_idx" ON "registrations" USING btree ("event_id","contact_id");--> statement-breakpoint
CREATE UNIQUE INDEX "registrations_ticket_code_idx" ON "registrations" USING btree ("ticket_code");--> statement-breakpoint
CREATE INDEX "registrations_event_created_idx" ON "registrations" USING btree ("event_id","created_at","id");--> statement-breakpoint
CREATE INDEX "registrations_contact_idx" ON "registrations" USING btree ("contact_id");--> statement-breakpoint
CREATE INDEX "registrations_ticket_type_idx" ON "registrations" USING btree ("ticket_type_id");
```

## Step 3: Reading and writing CSV

Create `backend/src/lib/csv.ts`:

```ts
/**
 * Reading and writing CSV files (RFC 4180), with the quirks real files have:
 *
 *   - a byte-order mark at the start (Excel's "CSV UTF-8" adds one);
 *   - ";" or tab instead of "," (Excel in many countries uses ";");
 *   - quoted cells containing commas, quotes ("") and line breaks;
 *   - Windows (\r\n), Unix (\n) and old Mac (\r) line endings.
 *
 * Writing protects against "CSV injection": a cell that starts with = + - @
 * would run as a formula when the file is opened in a spreadsheet, so such
 * cells get a leading apostrophe (the spreadsheet then shows them as text).
 */

export type Delimiter = "," | ";" | "\t";

/** Picks the delimiter that appears most often in the first line (outside quotes). */
export function detectDelimiter(text: string): Delimiter {
  const counts: Record<Delimiter, number> = { ",": 0, ";": 0, "\t": 0 };
  let quoted = false;
  for (const ch of text) {
    if (ch === '"') quoted = !quoted;
    else if (!quoted && (ch === "\n" || ch === "\r")) break;
    else if (!quoted && ch in counts) counts[ch as Delimiter]++;
  }
  const [best, count] = (Object.entries(counts) as [Delimiter, number][]).sort((a, b) => b[1] - a[1])[0]!;
  return count > 0 ? best : ",";
}

/** Splits CSV text into rows of cells. Rows that are completely empty are dropped. */
export function parseCsv(input: string, delimiter: Delimiter = detectDelimiter(input.replace(/^\uFEFF/, ""))): string[][] {
  const text = input.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;

  const endCell = () => {
    row.push(cell);
    cell = "";
  };
  const endRow = () => {
    endCell();
    if (row.some((c) => c.trim() !== "")) rows.push(row);
    row = [];
  };

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"'; // "" inside quotes is one quote
          i++;
        } else {
          quoted = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"' && cell === "") {
      quoted = true;
    } else if (ch === delimiter) {
      endCell();
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      endRow();
    } else {
      cell += ch;
    }
  }
  if (cell !== "" || row.length > 0) endRow();
  return rows;
}

/** One cell, quoted when needed and made safe to open in a spreadsheet. */
function formatCell(value: unknown): string {
  let s = value === null || value === undefined ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n;\t]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
}

/**
 * Rows → CSV text with \r\n line endings and a byte-order mark, so Excel
 * opens names like "Adébáyọ̀" correctly.
 */
export function toCsv(rows: unknown[][]): string {
  return "\uFEFF" + rows.map((r) => r.map(formatCell).join(",")).join("\r\n") + "\r\n";
}
```

Why not just `text.split("\n").map((l) => l.split(","))`? Real files break that at once: Excel in many countries saves with `;`, names contain commas (`"Okafor, Amara"`), notes contain line breaks, and Excel's "CSV UTF-8" starts with an invisible byte-order mark that would end up glued to the first header (`\uFEFFName`).

The export side adds the byte-order mark on purpose (without it Excel shows "AdÃ©bÃ¡yá»" instead of "Adébáyọ̀") and puts an apostrophe in front of any cell starting with `= + - @`, so a guest called `=HYPERLINK(...)` is shown as text instead of running. See decision D-33.

## Step 4: Request and response shapes

Create `backend/src/schemas/guest.ts`:

```ts
/**
 * Shapes of guest data going in and out of the API.
 * Browser-safe: the event page imports the source labels from here.
 *
 * A "guest" is a registration (one person at one event) shown together with
 * the contact's name and email.
 */
import { z } from "zod";

/** Where a guest came from, with the label the pages show. */
export const GUEST_SOURCES = {
  page: "Your page",
  eventbrite: "Eventbrite",
  luma: "Luma",
  meetup: "Meetup",
  linkedin: "LinkedIn",
  manual: "Added by you",
  import: "Imported",
  walk_in: "Walk-in",
} as const;
export type GuestSource = keyof typeof GUEST_SOURCES;
const sourceKeys = Object.keys(GUEST_SOURCES) as [GuestSource, ...GuestSource[]];

/** Sources an organiser may set when adding or importing ("page" is only for the public registration page). */
const ORGANISER_SOURCES = ["manual", "walk_in", "import", "eventbrite", "luma", "meetup", "linkedin"] as const;

/** At most this many rows per CSV import. */
export const MAX_IMPORT_ROWS = 5000;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** Lower-cases and trims; null when it is not a usable address. */
export function normaliseEmail(value: string): string | null {
  const email = value.trim().toLowerCase();
  return email.length <= 254 && EMAIL_RE.test(email) ? email : null;
}

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Use ${max} characters or fewer.`)
    .transform((v) => (v === "" ? null : v))
    .nullable()
    .optional();

export const guestParamsSchema = z.object({
  id: z.string().min(1).max(100).describe("The event id (evt_...) or its slug."),
  guestId: z.string().min(1).max(40).describe("The guest's id (reg_...)."),
});

export const addGuestSchema = z
  .object({
    email: z.string().trim().toLowerCase().max(254).regex(EMAIL_RE, "Enter a valid email address."),
    name: z.string().trim().min(1, "Enter the guest's name.").max(120),
    phone: optionalText(40),
    company: optionalText(120),
    jobTitle: optionalText(120),
    ticketTypeId: z
      .string()
      .max(40)
      .nullable()
      .optional()
      .describe("Leave out to use the event's only ticket type, if it has exactly one."),
    source: z.enum(ORGANISER_SOURCES).default("manual"),
  })
  .strict();
export type AddGuestInput = z.infer<typeof addGuestSchema>;

export const GUEST_STATUSES = ["registered", "cancelled"] as const;

export const listGuestsQuery = z.object({
  q: z.string().trim().max(100).optional().describe("Search in name, email and company."),
  source: z.enum(sourceKeys).optional(),
  status: z.enum([...GUEST_STATUSES, "all"]).default("registered"),
  ticketTypeId: z.string().max(40).optional(),
});

export const importGuestsSchema = z
  .object({
    csv: z
      .string()
      .min(1, "The file is empty.")
      .max(3_000_000, "The file is too big. Split it into files under 3 MB."),
    ticketTypeId: z
      .string()
      .max(40)
      .nullable()
      .optional()
      .describe("Ticket for rows without a ticket column. Leave out to use the event's only ticket type."),
    source: z.enum(ORGANISER_SOURCES).default("import").describe("e.g. eventbrite when the file is an Eventbrite export"),
    dryRun: z.boolean().default(false).describe("Check the file and report what would happen, without saving."),
  })
  .strict();
export type ImportGuestsInput = z.infer<typeof importGuestsSchema>;

export const guestSchema = z.object({
  id: z.string(),
  contactId: z.string(),
  name: z.string(),
  email: z.string(),
  phone: z.string().nullable(),
  company: z.string().nullable(),
  jobTitle: z.string().nullable(),
  ticket: z.object({ id: z.string(), name: z.string() }).nullable(),
  source: z.enum(sourceKeys),
  status: z.enum(GUEST_STATUSES),
  registeredAt: z.string(),
  cancelledAt: z.string().nullable(),
});
export type GuestDto = z.infer<typeof guestSchema>;

export const guestPageSchema = z.object({
  data: z.array(guestSchema),
  nextCursor: z.string().nullable(),
  total: z.number().describe("How many guests match the filters, across all pages."),
});

/** Which CSV column was used for each field (null = not found). */
const columnsSchema = z.object({
  email: z.string().nullable(),
  name: z.string().nullable(),
  firstName: z.string().nullable(),
  lastName: z.string().nullable(),
  phone: z.string().nullable(),
  company: z.string().nullable(),
  jobTitle: z.string().nullable(),
  city: z.string().nullable(),
  ticket: z.string().nullable(),
});
export type ImportColumns = z.infer<typeof columnsSchema>;

export const importResultSchema = z.object({
  dryRun: z.boolean(),
  rows: z.number().describe("Data rows in the file (header not counted)."),
  columns: columnsSchema,
  added: z.number().describe("Guests added (or would be added, in a dry run)."),
  alreadyRegistered: z.number(),
  newContacts: z.number(),
  skipped: z.array(z.object({ row: z.number(), reason: z.string() })).describe("The first 50 skipped rows."),
  skippedCount: z.number(),
});
export type ImportResult = z.infer<typeof importResultSchema>;
```

Notes:
- Emails are trimmed and lower-cased by the schema itself (`.trim().toLowerCase()`), so `Amara@Example.COM ` and `amara@example.com` are the same person everywhere.
- Organisers can't set the source `page`: only the public registration page (a later phase) may say a guest came from there.
- `ticketTypeId` has three meanings: an id (that ticket), `null` (no ticket), or left out (the event's only ticket type, if it has exactly one).

## Step 5: Small changes to the API layer

Newest-first lists need the mirror image of `afterCursor`. Add `beforeCursor` to `backend/src/api/pagination.ts`:

```ts
/**
 * Cursor pagination: `?limit=50&cursor=...` -> `{ data: [...], nextCursor }`.
 *
 * Why cursors instead of page numbers: with "page 3" a row added while you
 * read shifts everything and you see duplicates; a cursor says "continue after
 * this exact row", so lists stay correct and fast however long they get.
 *
 * Lists are ordered by (created_at, id). The cursor is the last row's pair,
 * encoded as URL-safe base64. Clients must treat it as an opaque string.
 */
import { and, eq, gt, lt, or, type SQL } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";
import { z } from "zod";
import { errors } from "./errors.ts";

export const DEFAULT_PAGE_SIZE = 50;
export const MAX_PAGE_SIZE = 100;

/** Query schema for every list endpoint. Extend it with filters as needed. */
export const pageQuery = z.object({
  limit: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
  cursor: z.string().max(200).optional(),
});
export type PageQuery = z.infer<typeof pageQuery>;

/** Response schema for a list of `item`. */
export function pageOf<T extends z.ZodType>(item: T) {
  return z.object({ data: z.array(item), nextCursor: z.string().nullable() });
}

type Cursor = { createdAt: Date; id: string };

export function encodeCursor(createdAt: Date, id: string): string {
  return Buffer.from(JSON.stringify([createdAt.toISOString(), id])).toString("base64url");
}

export function decodeCursor(cursor: string | undefined): Cursor | null {
  if (!cursor) return null;
  try {
    const [iso, id] = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")) as [unknown, unknown];
    const createdAt = new Date(String(iso));
    if (typeof id !== "string" || Number.isNaN(createdAt.getTime())) throw new Error("bad cursor");
    return { createdAt, id };
  } catch {
    throw errors.invalidInput("The cursor is not valid. Start again without it.", { field: "cursor" });
  }
}

/** WHERE condition "comes after the cursor" for a (createdAt, id) ordering. */
export function afterCursor(createdAt: PgColumn, id: PgColumn, cursor: Cursor | null): SQL | undefined {
  if (!cursor) return undefined;
  return or(gt(createdAt, cursor.createdAt), and(eq(createdAt, cursor.createdAt), gt(id, cursor.id)));
}

/** The same for lists ordered newest first: (createdAt desc, id desc). */
export function beforeCursor(createdAt: PgColumn, id: PgColumn, cursor: Cursor | null): SQL | undefined {
  if (!cursor) return undefined;
  return or(lt(createdAt, cursor.createdAt), and(eq(createdAt, cursor.createdAt), lt(id, cursor.id)));
}

/**
 * Builds the page from rows fetched with `limit + 1`: the extra row only
 * tells us whether another page exists.
 */
export function toPage<Row, Item>(
  rows: Row[],
  limit: number,
  cursorOf: (row: Row) => { createdAt: Date; id: string },
  map: (row: Row) => Item,
): { data: Item[]; nextCursor: string | null } {
  const hasMore = rows.length > limit;
  const pageRows = hasMore ? rows.slice(0, limit) : rows;
  const last = pageRows.at(-1);
  const next = hasMore && last ? cursorOf(last) : null;
  return { data: pageRows.map(map), nextCursor: next ? encodeCursor(next.createdAt, next.id) : null };
}
```

`errors.conflict` now accepts `details` (the 409 for a duplicate guest returns the existing guest's id). In `backend/src/api/errors.ts`:

```ts
/**
 * API errors.
 *
 * Services throw an AppError when something expected goes wrong ("event not
 * found", "slug taken"). The route wrapper (handler.ts) turns it into the
 * standard error JSON:
 *
 *   { "error": { "code": "slug_taken", "message": "...", "requestId": "..." } }
 *
 * Anything else that is thrown is treated as our bug: the client gets a 500
 * with a generic message, and the real error is logged on the server.
 */
import { z } from "zod";

export class AppError extends Error {
  /** HTTP status code, e.g. 404. */
  readonly status: number;
  /** Stable machine-readable code in snake_case, e.g. "event_not_found". */
  readonly code: string;
  /** Extra information for the client, e.g. which fields are invalid. */
  readonly details: Record<string, unknown> | undefined;

  constructor(status: number, code: string, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = "AppError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

/** Shortcuts for the common cases, so services read clearly. */
export const errors = {
  invalidInput: (message: string, details?: Record<string, unknown>) =>
    new AppError(400, "invalid_input", message, details),
  unauthorized: (message = "Please log in to continue.") => new AppError(401, "unauthorized", message),
  forbidden: (message = "You don't have permission to do that.") => new AppError(403, "forbidden", message),
  notFound: (code: string, message: string) => new AppError(404, code, message),
  conflict: (code: string, message: string, details?: Record<string, unknown>) =>
    new AppError(409, code, message, details),
  businessRule: (code: string, message: string, details?: Record<string, unknown>) =>
    new AppError(422, code, message, details),
  rateLimited: (retryAfterSeconds: number) =>
    new AppError(429, "rate_limited", "Too many requests. Please wait a moment and try again.", {
      retryAfterSeconds,
    }),
};

/** The error body, as a Zod schema, so it appears in the OpenAPI document. */
export const errorBodySchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    requestId: z.string(),
    details: z.record(z.string(), z.unknown()).optional(),
  }),
});
export type ErrorBody = z.infer<typeof errorBodySchema>;

/** Postgres error code for "unique value already exists". */
export function isUniqueViolation(err: unknown): boolean {
  const cause = (err as { cause?: unknown })?.cause ?? err;
  return (cause as { code?: string })?.code === "23505";
}
```

The export returns a file, not JSON. Add `produces` to the endpoint definition in `backend/src/api/endpoint.ts`:

```ts
/**
 * Endpoint definitions: the contract of one API route, written once.
 *
 * A definition says the method, path, who may call it, which permission it
 * needs, and the Zod schemas for its input and output. The same object is used
 *   1. by the route wrapper (handler.ts) to check access and validate input,
 *   2. by the OpenAPI generator (openapi.ts) to document the route,
 *   3. later by the extension, to share the exact request and response types.
 */
import type { z } from "zod";
import type { Permission } from "../auth/permissions.ts";
import type { Access } from "./context.ts";
import type { RateLimitRule } from "./rate-limit.ts";

export type HttpMethod = "GET" | "POST" | "PATCH" | "PUT" | "DELETE";

export type EndpointDef = {
  /** Unique id, "area.action". Also the OpenAPI operationId and the rate-limit bucket. */
  id: string;
  method: HttpMethod;
  /** Path after /api/v1, with {name} for path parameters: "/events/{id}". */
  path: string;
  summary: string;
  description?: string;
  tag: string;
  access: Access;
  /** Checked after the workspace is known (only for access "workspace"). */
  permission?: Permission;
  params?: z.ZodType;
  query?: z.ZodType;
  body?: z.ZodType;
  /** The success body. null means "no body" (204). */
  response: z.ZodType | null;
  /**
   * Media type of the success body. Default JSON. For "text/csv" the handler
   * returns the file's text (a string) and sets Content-Disposition itself.
   */
  produces?: "application/json" | "text/csv";
  /** Success status. Default: 201 for POST, 204 when response is null, else 200. */
  successStatus?: number;
  /** Override the default limit, or false to switch it off (health checks). */
  rateLimit?: RateLimitRule | false;
};

/** Keeps the exact literal types (access, schemas) of a definition. */
export function defineEndpoint<const D extends EndpointDef>(def: D): D {
  return def;
}
```

In `backend/src/api/handler.ts`, after the `204` check, a `text/csv` endpoint sends the handler's string as is:

```ts
/**
 * The route wrapper. Every /api/v1 route is built with it:
 *
 *   export const PATCH = handle(endpoints.updateCurrentWorkspace, ({ ctx, body }) =>
 *     workspaces.updateCurrent(ctx, body),
 *   );
 *
 * For each request it does, in order:
 *   1. give the request an id (X-Request-Id), returned on every response
 *   2. find the logged-in user (from the session cookie)
 *   3. count the request against the rate limit; 429 if over;
 *      then 401 if the route needs a logged-in user and there is none
 *   4. pick the workspace and check membership + permission; 403 if not allowed
 *   5. validate path params, query and JSON body with the endpoint's schemas; 400 if invalid
 *   6. run the handler and send its result as JSON
 *   7. turn any thrown error into the standard error JSON
 *
 * Route files stay a few lines long, and every route behaves the same way.
 */
import { connection } from "next/server";
import { z } from "zod";
import { env } from "../env.ts";
import {
  assertCan,
  resolveCaller,
  resolveWorkspace,
  type ContextFor,
  type UserContext,
} from "./context.ts";
import type { EndpointDef } from "./endpoint.ts";
import { AppError, errors, type ErrorBody } from "./errors.ts";
import { clientIp, consume, type RateLimitRule } from "./rate-limit.ts";

/** Default limits per caller per endpoint. */
const DEFAULT_LIMITS: Record<"anonymous" | "user", RateLimitRule> = {
  anonymous: { max: 60, window: 60 },
  user: { max: 300, window: 60 },
};

type Infer<S> = S extends z.ZodType ? z.output<S> : undefined;

export type HandlerInput<E extends EndpointDef> = {
  ctx: ContextFor<E["access"]>;
  params: Infer<E["params"]>;
  query: Infer<E["query"]>;
  body: Infer<E["body"]>;
  request: Request;
  /** Change the success status or add headers from inside the handler. */
  response: { status: number; headers: Headers };
};

type HandlerResult<E extends EndpointDef> = E["response"] extends z.ZodType
  ? z.input<E["response"]>
  : void;

/** What Next.js passes as the second argument to a route handler. */
type RouteContext = { params?: Promise<Record<string, string | string[] | undefined>> };

export function handle<const E extends EndpointDef>(
  endpoint: E,
  fn: (input: HandlerInput<E>) => Promise<HandlerResult<E>> | HandlerResult<E>,
) {
  return async function route(request: Request, routeContext?: RouteContext): Promise<Response> {
    // Never cache or prerender an API response; run at request time.
    await connection();

    const requestId = requestIdFrom(request.headers);
    const headers = new Headers({ "X-Request-Id": requestId, "Cache-Control": "no-store" });

    try {
      // 2. Who is calling
      const caller = await resolveCaller(request.headers, requestId);

      // 3. Rate limit, per endpoint and per user (or per IP when logged out).
      //    Done before the login check so logged-out guessing is limited too.
      if (endpoint.rateLimit !== false) {
        const rule = endpoint.rateLimit ?? (caller.user ? DEFAULT_LIMITS.user : DEFAULT_LIMITS.anonymous);
        const who = caller.user ? `u:${caller.user.id}` : `ip:${clientIp(request.headers)}`;
        const result = await consume(`api:${endpoint.id}:${who}`, rule);
        headers.set("RateLimit-Limit", String(result.limit));
        headers.set("RateLimit-Remaining", String(result.remaining));
        headers.set("RateLimit-Reset", String(result.resetSeconds));
        if (!result.allowed) {
          headers.set("Retry-After", String(result.resetSeconds));
          throw errors.rateLimited(result.resetSeconds);
        }
      }

      if (endpoint.access !== "public" && !caller.user) throw errors.unauthorized();

      // 4. Workspace and permission
      let ctx: ContextFor<E["access"]>;
      if (endpoint.access === "workspace") {
        const workspaceCtx = await resolveWorkspace(caller as UserContext, request.headers);
        if (endpoint.permission) assertCan(workspaceCtx, endpoint.permission);
        ctx = workspaceCtx as ContextFor<E["access"]>;
      } else {
        ctx = caller as ContextFor<E["access"]>;
      }

      // 5. Input
      const params = endpoint.params
        ? validate(endpoint.params, (await routeContext?.params) ?? {}, "params")
        : undefined;
      const query = endpoint.query
        ? validate(endpoint.query, searchParamsToObject(new URL(request.url).searchParams), "query")
        : undefined;
      const body = endpoint.body ? validate(endpoint.body, await readJson(request), "body") : undefined;

      // 6. Run
      const response = {
        status:
          endpoint.successStatus ?? (endpoint.response === null ? 204 : endpoint.method === "POST" ? 201 : 200),
        headers,
      };
      const result = await fn({ ctx, params, query, body, request, response } as HandlerInput<E>);

      if (endpoint.response === null || response.status === 204) {
        return new Response(null, { status: response.status, headers });
      }
      if (endpoint.produces === "text/csv") {
        headers.set("Content-Type", "text/csv; charset=utf-8");
        return new Response(result as string, { status: response.status, headers });
      }
      // Outside production, check the handler returned what the endpoint promises,
      // so the API docs and the real responses never drift apart.
      if (env.NODE_ENV !== "production") {
        const check = endpoint.response.safeParse(result);
        if (!check.success) {
          throw new Error(
            `Response of ${endpoint.id} does not match its schema:\n${z.prettifyError(check.error)}`,
          );
        }
      }
      return Response.json(result, { status: response.status, headers });
    } catch (err) {
      return errorResponse(err, requestId, headers, endpoint.id);
    }
  };
}

/** Turns any thrown value into the standard error response. */
export function errorResponse(err: unknown, requestId: string, headers: Headers, where: string): Response {
  let status = 500;
  let body: ErrorBody;
  if (err instanceof AppError) {
    status = err.status;
    body = { error: { code: err.code, message: err.message, requestId, details: err.details } };
  } else {
    // Our bug. Log everything on the server; tell the client nothing internal.
    console.error(`[api] ${where} failed (request ${requestId}):`, err);
    body = {
      error: {
        code: "internal_error",
        message: "Something went wrong on our side. Please try again.",
        requestId,
      },
    };
  }
  return Response.json(body, { status, headers });
}

function validate<S extends z.ZodType>(schema: S, value: unknown, where: "params" | "query" | "body") {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  throw errors.invalidInput(
    where === "body" ? "Some fields are not valid." : `The request ${where === "query" ? "query string" : "path"} is not valid.`,
    {
      in: where,
      issues: result.error.issues.map((issue) => ({
        // For unknown fields, name the fields themselves instead of their parent.
        path: [...issue.path, ...(issue.code === "unrecognized_keys" ? [issue.keys.join(", ")] : [])]
          .map(String)
          .join("."),
        message: issue.message,
      })),
    },
  );
}

async function readJson(request: Request): Promise<unknown> {
  const text = await request.text();
  if (!text.trim()) return {};
  try {
    return JSON.parse(text);
  } catch {
    throw new AppError(400, "invalid_json", "The request body is not valid JSON.");
  }
}

/** ?a=1&b=2&b=3 -> { a: "1", b: ["2", "3"] } */
function searchParamsToObject(params: URLSearchParams): Record<string, string | string[]> {
  const out: Record<string, string | string[]> = {};
  for (const key of new Set(params.keys())) {
    const all = params.getAll(key);
    out[key] = all.length > 1 ? all : all[0]!;
  }
  return out;
}

/** Reuse a sane incoming X-Request-Id (from a proxy), or make a new one. */
function requestIdFrom(headers: Headers): string {
  const incoming = headers.get("x-request-id");
  return incoming && /^[\w.-]{8,64}$/.test(incoming) ? incoming : `req_${crypto.randomUUID().replaceAll("-", "")}`;
}
```

And in `backend/src/api/openapi.ts` the success response uses `e.produces` as its media type:

```ts
/**
 * Builds the OpenAPI 3.1 document (served at GET /api/v1/openapi.json) from
 * the endpoint definitions. Nothing is written by hand: add an endpoint to
 * src/api/endpoints and it appears here.
 *
 * Zod 4 converts schemas to JSON Schema itself (z.toJSONSchema), and
 * OpenAPI 3.1 uses JSON Schema directly.
 */
import { z } from "zod";
import type { EndpointDef } from "./endpoint.ts";
import { errorBodySchema } from "./errors.ts";

type JsonSchema = Record<string, unknown> & {
  properties?: Record<string, Record<string, unknown>>;
  required?: string[];
};

const toSchema = (schema: z.ZodType, io: "input" | "output"): JsonSchema => {
  const { $schema: _ignored, ...rest } = z.toJSONSchema(schema, { io, unrepresentable: "any" }) as JsonSchema;
  return rest;
};

/** Path params and query fields become OpenAPI "parameters". */
function parametersOf(schema: z.ZodType | undefined, location: "path" | "query") {
  if (!schema) return [];
  const json = toSchema(schema, "input");
  return Object.entries(json.properties ?? {}).map(([name, property]) => ({
    name,
    in: location,
    required: location === "path" || (json.required ?? []).includes(name),
    description: property.description,
    schema: property,
  }));
}

const errorStatuses: Record<number, string> = {
  400: "Invalid input",
  401: "Not logged in",
  403: "Not allowed (not a member, or the role lacks the permission)",
  404: "Not found",
  409: "Conflict",
  429: "Too many requests",
  500: "Server error",
};

export function buildOpenApiDocument(endpoints: Record<string, EndpointDef>, serverUrl: string) {
  const paths: Record<string, Record<string, unknown>> = {};

  for (const e of Object.values(endpoints)) {
    const status = e.successStatus ?? (e.response === null ? 204 : e.method === "POST" ? 201 : 200);
    const errorCodes = [400, 500];
    if (e.access !== "public") errorCodes.push(401);
    if (e.access === "workspace") errorCodes.push(403);
    if (e.rateLimit !== false) errorCodes.push(429);
    if (e.method !== "GET" && e.method !== "POST") errorCodes.push(404, 409);

    const parameters = [...parametersOf(e.params, "path"), ...parametersOf(e.query, "query")];
    if (e.access === "workspace") {
      parameters.push({
        name: "X-Workspace-Id",
        in: "header" as "path",
        required: false,
        description: "Workspace to act in. Defaults to the session's current workspace.",
        schema: { type: "string" },
      });
    }

    const permission = e.permission
      ? Object.entries(e.permission)
          .map(([resource, actions]) => `${resource}:${(actions ?? []).join("|")}`)
          .join(", ")
      : null;

    paths[e.path] ??= {};
    paths[e.path]![e.method.toLowerCase()] = {
      operationId: e.id,
      summary: e.summary,
      description:
        [e.description, permission && `Requires permission: \`${permission}\`.`].filter(Boolean).join("\n\n") ||
        undefined,
      tags: [e.tag],
      security: e.access === "public" ? [] : [{ sessionCookie: [] }],
      ...(e.access === "workspace" && e.permission ? { "x-permission": e.permission } : {}),
      parameters: parameters.length ? parameters : undefined,
      requestBody: e.body
        ? { required: true, content: { "application/json": { schema: toSchema(e.body, "input") } } }
        : undefined,
      responses: {
        [status]: e.response
          ? {
              description: "Success",
              content: { [e.produces ?? "application/json"]: { schema: toSchema(e.response, "output") } },
            }
          : { description: "Success, no body" },
        ...Object.fromEntries(
          [...new Set(errorCodes)]
            .sort()
            .map((code) => [code, { $ref: `#/components/responses/Error${code}` }]),
        ),
      },
    };
  }

  return {
    openapi: "3.1.0",
    info: {
      title: "Iventis API",
      version: "1",
      description:
        "REST API used by the Iventis web app and browser extension. All errors use the Error shape. " +
        "Lists are paginated with ?limit and ?cursor. Login endpoints live under /api/v1/auth.",
    },
    servers: [{ url: `${serverUrl}/api/v1` }],
    tags: [...new Set(Object.values(endpoints).map((e) => e.tag))].map((name) => ({ name })),
    paths,
    components: {
      schemas: { Error: toSchema(errorBodySchema, "output") },
      responses: Object.fromEntries(
        Object.entries(errorStatuses).map(([code, description]) => [
          `Error${code}`,
          { description, content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } },
        ]),
      ),
      securitySchemes: {
        sessionCookie: {
          type: "apiKey",
          in: "cookie",
          name: "better-auth.session_token",
          description: "Set by logging in through /api/v1/auth. Browser clients send it automatically.",
        },
      },
    },
  };
}
```

## Step 6: Real counts and ticket rules in the events service

`backend/src/services/events.ts` changes in four places:
- `childrenOf()` also counts registered guests per event and per ticket type, so `registered` (cards) and `sold` (tickets) are real.
- `findRow` is exported as `findEventRow`, and `Tx` is exported, for the guest service.
- `saveTickets()` locks the event's ticket rows and refuses to delete a ticket type that guests hold (`422 ticket_has_guests`) or to set its quantity below what is sold (`422 capacity_below_sold`).

The whole file:

```ts
/**
 * Event service: create, read, update, publish, archive, duplicate, delete.
 *
 * Rules that hold for every function here:
 *   - every query filters by ctx.workspace.id, so a workspace only ever sees its own events;
 *   - an event can be addressed by its id (evt_...) or its slug;
 *   - ticket types and agenda items are saved in the same transaction as the event,
 *     so a half-saved event can never exist;
 *   - a published event must stay publishable: an edit that would break that is refused;
 *   - a ticket type that guests hold can't be removed, nor made smaller than what is sold.
 */
import { and, asc, count, eq, ilike, inArray, ne, or, sql, type SQL } from "drizzle-orm";
import { db } from "../db/client.ts";
import { agendaItems, events, registrations, ticketTypes } from "../db/schema/index.ts";
import type { WorkspaceContext } from "../api/context.ts";
import { errors } from "../api/errors.ts";
import { afterCursor, decodeCursor, toPage, type PageQuery } from "../api/pagination.ts";
import { newId } from "../lib/id.ts";
import type { EventDto, EventFieldsInput, EventPhase, EventSummaryDto } from "../schemas/event.ts";
import { readiness } from "../shared/event-readiness.ts";
import { localToUtc, utcToLocal } from "../shared/time.ts";

type EventRow = typeof events.$inferSelect;
type TicketRow = typeof ticketTypes.$inferSelect;
type AgendaRow = typeof agendaItems.$inferSelect;
export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Registered (not cancelled) guests per event, in total and per ticket type. */
type GuestCounts = { total: number; byTicket: Map<string, number> };
const NO_GUESTS: GuestCounts = { total: 0, byTicket: new Map() };

// ---------------------------------------------------------------- reading

/** draft / live / past / archived, from the status and the dates. */
export function phaseOf(row: Pick<EventRow, "status" | "startsAt" | "endsAt">, now = new Date()): EventPhase {
  if (row.status === "draft") return "draft";
  if (row.status === "archived") return "archived";
  const end = row.endsAt ?? row.startsAt;
  return end && end < now ? "past" : "live";
}

function readinessOf(row: EventRow, tickets: Pick<TicketRow, "name">[]) {
  return readiness({
    title: row.title,
    category: row.category,
    summary: row.summary,
    description: row.description,
    format: row.format as EventDto["format"],
    startsAt: row.startsAt,
    venueName: row.venueName,
    cover: row.cover,
    platforms: row.platforms,
    tickets,
  });
}

function toSummary(row: EventRow, tickets: TicketRow[], guests: GuestCounts = NO_GUESTS): EventSummaryDto {
  const capacity = tickets.length && tickets.every((t) => t.capacity !== null)
    ? tickets.reduce((sum, t) => sum + t.capacity!, 0)
    : null;
  return {
    id: row.id,
    title: row.title,
    slug: row.slug,
    format: row.format as EventSummaryDto["format"],
    status: row.status as EventSummaryDto["status"],
    phase: phaseOf(row),
    startsAt: row.startsAt?.toISOString() ?? null,
    endsAt: row.endsAt?.toISOString() ?? null,
    startsLocal: row.startsAt ? utcToLocal(row.startsAt, row.timezone) : null,
    timezone: row.timezone,
    venueName: row.venueName,
    city: row.city,
    cover: row.cover,
    currency: row.currency,
    platforms: row.platforms,
    capacity,
    registered: guests.total,
    minPriceMinor: tickets.length ? Math.min(...tickets.map((t) => t.priceMinor)) : null,
    readiness: (({ pct, missing, canPublish, blocking }) => ({ pct, missing, canPublish, blocking }))(
      readinessOf(row, tickets),
    ),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toDto(row: EventRow, tickets: TicketRow[], agenda: AgendaRow[], guests: GuestCounts = NO_GUESTS): EventDto {
  return {
    ...toSummary(row, tickets, guests),
    category: row.category,
    summary: row.summary,
    description: row.description,
    tags: row.tags,
    endsLocal: row.endsAt ? utcToLocal(row.endsAt, row.timezone) : null,
    address: row.address,
    onlineUrl: row.onlineUrl,
    showTicketsLeft: row.showTicketsLeft,
    absorbFees: row.absorbFees,
    registrationForm: row.registrationForm,
    publishedAt: row.publishedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    tickets: tickets.map((t) => ({ id: t.id, name: t.name, priceMinor: t.priceMinor, capacity: t.capacity, sold: guests.byTicket.get(t.id) ?? 0 })),
    agenda: agenda.map((a) => ({ id: a.id, time: a.time, title: a.title })),
  };
}

/** Finds an event of this workspace by id or slug, or throws 404. */
export async function findEventRow(ctx: WorkspaceContext, idOrSlug: string, tx: Tx | typeof db = db): Promise<EventRow> {
  const [row] = await tx
    .select()
    .from(events)
    .where(
      and(
        eq(events.workspaceId, ctx.workspace.id),
        idOrSlug.startsWith("evt_") ? eq(events.id, idOrSlug) : eq(events.slug, idOrSlug),
      ),
    )
    .limit(1);
  if (!row) throw errors.notFound("event_not_found", "Event not found.");
  return row;
}

async function childrenOf(eventIds: string[], tx: Tx | typeof db = db) {
  if (eventIds.length === 0) {
    return {
      tickets: new Map<string, TicketRow[]>(),
      agenda: new Map<string, AgendaRow[]>(),
      guests: new Map<string, GuestCounts>(),
    };
  }
  const [ticketRows, agendaRows, countRows] = await Promise.all([
    tx.select().from(ticketTypes).where(inArray(ticketTypes.eventId, eventIds)).orderBy(asc(ticketTypes.position)),
    tx.select().from(agendaItems).where(inArray(agendaItems.eventId, eventIds)).orderBy(asc(agendaItems.position)),
    tx
      .select({ eventId: registrations.eventId, ticketTypeId: registrations.ticketTypeId, n: count() })
      .from(registrations)
      .where(and(inArray(registrations.eventId, eventIds), eq(registrations.status, "registered")))
      .groupBy(registrations.eventId, registrations.ticketTypeId),
  ]);
  const guests = new Map<string, GuestCounts>();
  for (const c of countRows) {
    const g = guests.get(c.eventId) ?? { total: 0, byTicket: new Map<string, number>() };
    g.total += c.n;
    if (c.ticketTypeId) g.byTicket.set(c.ticketTypeId, c.n);
    guests.set(c.eventId, g);
  }
  const group = <T extends { eventId: string }>(rows: T[]) => {
    const map = new Map<string, T[]>();
    for (const r of rows) map.set(r.eventId, [...(map.get(r.eventId) ?? []), r]);
    return map;
  };
  return { tickets: group(ticketRows), agenda: group(agendaRows), guests };
}

export async function getEvent(ctx: WorkspaceContext, idOrSlug: string): Promise<EventDto> {
  const row = await findEventRow(ctx, idOrSlug);
  const { tickets, agenda, guests } = await childrenOf([row.id]);
  return toDto(row, tickets.get(row.id) ?? [], agenda.get(row.id) ?? [], guests.get(row.id));
}

/** SQL condition for one phase (all = everything except archived). */
function phaseWhere(phase: EventPhase | "all"): SQL | undefined {
  const ended = sql`coalesce(${events.endsAt}, ${events.startsAt}) < now()`;
  switch (phase) {
    case "all":
      return ne(events.status, "archived");
    case "draft":
      return eq(events.status, "draft");
    case "archived":
      return eq(events.status, "archived");
    case "live":
      return and(eq(events.status, "published"), sql`not (${ended})`);
    case "past":
      return and(eq(events.status, "published"), ended);
  }
}

function searchWhere(q: string | undefined): SQL | undefined {
  if (!q) return undefined;
  const pattern = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  return or(ilike(events.title, pattern), ilike(events.venueName, pattern), ilike(events.city, pattern));
}

/** GET /events: paginated, oldest first, filtered by phase and search. */
export async function listEvents(ctx: WorkspaceContext, query: PageQuery & { phase: EventPhase | "all"; q?: string }) {
  const cursor = decodeCursor(query.cursor);
  const rows = await db
    .select()
    .from(events)
    .where(
      and(
        eq(events.workspaceId, ctx.workspace.id),
        phaseWhere(query.phase),
        searchWhere(query.q),
        afterCursor(events.createdAt, events.id, cursor),
      ),
    )
    .orderBy(asc(events.createdAt), asc(events.id))
    .limit(query.limit + 1);
  const { tickets, guests } = await childrenOf(rows.slice(0, query.limit).map((r) => r.id));
  return toPage(rows, query.limit, (r) => r, (r) => toSummary(r, tickets.get(r.id) ?? [], guests.get(r.id)));
}

/**
 * Everything the events page shows, in the page's order: live events by date
 * (soonest first), then drafts (last edited first), then past events (latest
 * first). Capped at 300 events; past ones beyond that are reached via search.
 */
export async function eventBoard(ctx: WorkspaceContext) {
  const rows = await db
    .select()
    .from(events)
    .where(and(eq(events.workspaceId, ctx.workspace.id), ne(events.status, "archived")))
    .limit(300);
  const { tickets, guests } = await childrenOf(rows.map((r) => r.id));
  const items = rows.map((r) => toSummary(r, tickets.get(r.id) ?? [], guests.get(r.id)));
  const time = (v: string | null) => (v ? Date.parse(v) : Number.MAX_SAFE_INTEGER);
  const order = { live: 0, draft: 1, past: 2, archived: 3 } as const;
  items.sort((a, b) => {
    if (a.phase !== b.phase) return order[a.phase] - order[b.phase];
    if (a.phase === "live") return time(a.startsAt) - time(b.startsAt);
    if (a.phase === "past") return time(b.startsAt) - time(a.startsAt);
    return Date.parse(b.updatedAt) - Date.parse(a.updatedAt);
  });
  const counts = { all: items.length, live: 0, draft: 0, past: 0 };
  for (const e of items) if (e.phase !== "archived") counts[e.phase]++;
  return { events: items, counts };
}

// ---------------------------------------------------------------- writing

const slugify = (s: string) =>
  s.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 50) || "event";

/** "summit", or "summit-2", "summit-3"... if taken in this workspace. */
async function uniqueSlug(tx: Tx, workspaceId: string, title: string, exceptId?: string): Promise<string> {
  const base = slugify(title);
  const taken = await tx
    .select({ slug: events.slug })
    .from(events)
    .where(
      and(
        eq(events.workspaceId, workspaceId),
        or(eq(events.slug, base), sql`${events.slug} ~ ${`^${base}-[0-9]+$`}`),
        exceptId ? ne(events.id, exceptId) : undefined,
      ),
    );
  const used = new Set(taken.map((t) => t.slug));
  if (!used.has(base)) return base;
  for (let n = 2; ; n++) if (!used.has(`${base}-${n}`)) return `${base}-${n}`;
}

/** Turns API input into column values (local times → UTC using the time zone). */
function columnsFrom(input: EventFieldsInput, current: EventRow | null) {
  const timezone = input.timezone ?? current?.timezone ?? "Africa/Lagos";
  // Keep the same wall time when only the time zone changes.
  const keepLocal = (at: Date | null | undefined) => (at && current ? utcToLocal(at, current.timezone) : null);
  const startsLocal = input.startsLocal !== undefined ? input.startsLocal : keepLocal(current?.startsAt);
  const endsLocal = input.endsLocal !== undefined ? input.endsLocal : keepLocal(current?.endsAt);
  const startsAt = startsLocal ? localToUtc(startsLocal, timezone) : null;
  const endsAt = endsLocal ? localToUtc(endsLocal, timezone) : null;
  if (startsAt && endsAt && endsAt <= startsAt) {
    throw errors.businessRule("ends_before_start", "The event must end after it starts.");
  }

  const { tickets: _t, agenda: _a, startsLocal: _s, endsLocal: _e, ...plain } = input;
  return { ...plain, timezone, startsAt, endsAt };
}

/**
 * Saves the ticket list: keeps rows whose id is sent, adds new ones, deletes the rest.
 * Refuses (422) to delete a ticket type guests hold, or to make one smaller than
 * what is already sold: guests would silently lose their ticket otherwise.
 */
async function saveTickets(tx: Tx, ctx: WorkspaceContext, eventId: string, list: NonNullable<EventFieldsInput["tickets"]>) {
  const existing = await tx
    .select({ id: ticketTypes.id, name: ticketTypes.name })
    .from(ticketTypes)
    .where(eq(ticketTypes.eventId, eventId))
    .for("update"); // a guest can't take a ticket while we change the list
  const soldRows = await tx
    .select({ ticketTypeId: registrations.ticketTypeId, n: count() })
    .from(registrations)
    .where(and(eq(registrations.eventId, eventId), eq(registrations.status, "registered")))
    .groupBy(registrations.ticketTypeId);
  const sold = new Map(soldRows.map((r) => [r.ticketTypeId, r.n]));
  const existingIds = new Set(existing.map((t) => t.id));
  const keep = new Set<string>();
  for (const [position, t] of list.entries()) {
    const values = { name: t.name, priceMinor: t.priceMinor, capacity: t.capacity, position };
    if (t.id && existingIds.has(t.id)) {
      const n = sold.get(t.id) ?? 0;
      if (t.capacity !== null && t.capacity < n) {
        throw errors.businessRule(
          "capacity_below_sold",
          `"${t.name}" already has ${n} guests, so its quantity can't be lower than ${n}.`,
          { ticketTypeId: t.id, sold: n },
        );
      }
      keep.add(t.id);
      await tx.update(ticketTypes).set(values).where(eq(ticketTypes.id, t.id));
    } else {
      await tx.insert(ticketTypes).values({ id: newId("tkt"), workspaceId: ctx.workspace.id, eventId, ...values });
    }
  }
  const remove = existing.filter((t) => !keep.has(t.id));
  const held = remove.find((t) => (sold.get(t.id) ?? 0) > 0);
  if (held) {
    throw errors.businessRule(
      "ticket_has_guests",
      `"${held.name}" has guests, so it can't be removed. Move or cancel those guests first.`,
      { ticketTypeId: held.id, sold: sold.get(held.id) },
    );
  }
  if (remove.length) await tx.delete(ticketTypes).where(inArray(ticketTypes.id, remove.map((t) => t.id)));
}

async function saveAgenda(tx: Tx, ctx: WorkspaceContext, eventId: string, list: NonNullable<EventFieldsInput["agenda"]>) {
  await tx.delete(agendaItems).where(eq(agendaItems.eventId, eventId));
  if (list.length === 0) return;
  await tx.insert(agendaItems).values(
    list.map((a, position) => ({
      id: a.id?.startsWith("agd_") ? a.id : newId("agd"),
      workspaceId: ctx.workspace.id,
      eventId,
      time: a.time,
      title: a.title,
      position,
    })),
  );
}

/** Reloads the event inside the transaction and refuses if a published event became incomplete. */
async function finish(tx: Tx, ctx: WorkspaceContext, eventId: string): Promise<EventDto> {
  const row = await findEventRow(ctx, eventId, tx);
  const { tickets, agenda, guests } = await childrenOf([eventId], tx);
  const dto = toDto(row, tickets.get(eventId) ?? [], agenda.get(eventId) ?? [], guests.get(eventId));
  // Throwing inside the transaction rolls the whole edit back.
  if (row.status === "published" && !dto.readiness.canPublish) {
    throw errors.businessRule(
      "event_not_ready",
      `A published event needs: ${dto.readiness.blocking.join(", ")}.`,
      { missing: dto.readiness.blocking },
    );
  }
  return dto;
}

export async function createEvent(ctx: WorkspaceContext, input: EventFieldsInput): Promise<EventDto> {
  return db.transaction(async (tx) => {
    const title = input.title ?? "Untitled event";
    const id = newId("evt");
    await tx.insert(events).values({
      cover: "library:ballroom-setup", // the builder's default picture
      ...columnsFrom({ ...input, title }, null),
      id,
      workspaceId: ctx.workspace.id,
      slug: await uniqueSlug(tx, ctx.workspace.id, title),
      title,
      status: "draft",
      createdBy: ctx.user.id,
    });
    if (input.tickets) await saveTickets(tx, ctx, id, input.tickets);
    if (input.agenda) await saveAgenda(tx, ctx, id, input.agenda);
    return finish(tx, ctx, id);
  });
}

export async function updateEvent(ctx: WorkspaceContext, idOrSlug: string, input: EventFieldsInput): Promise<EventDto> {
  return db.transaction(async (tx) => {
    const current = await findEventRow(ctx, idOrSlug, tx);
    if (current.status === "archived") {
      throw errors.businessRule("event_archived", "Archived events can't be edited.");
    }
    const values: Partial<typeof events.$inferInsert> = columnsFrom(input, current);
    // While an event is a draft its web address follows the title. Once it is
    // published, the address stays fixed so shared links keep working.
    if (input.title && current.status === "draft" && input.title !== current.title) {
      values.slug = await uniqueSlug(tx, ctx.workspace.id, input.title, current.id);
    }
    await tx.update(events).set(values).where(eq(events.id, current.id));
    if (input.tickets) await saveTickets(tx, ctx, current.id, input.tickets);
    if (input.agenda) await saveAgenda(tx, ctx, current.id, input.agenda);
    return finish(tx, ctx, current.id);
  });
}

export async function publishEvent(ctx: WorkspaceContext, idOrSlug: string): Promise<EventDto> {
  const event = await getEvent(ctx, idOrSlug);
  if (event.status === "archived") throw errors.businessRule("event_archived", "Archived events can't be published.");
  if (!event.readiness.canPublish) {
    throw errors.businessRule("event_not_ready", `Before publishing, add: ${event.readiness.blocking.join(", ")}.`, {
      missing: event.readiness.blocking,
    });
  }
  if (event.status === "published") return event;
  await db
    .update(events)
    .set({ status: "published", publishedAt: new Date() })
    .where(and(eq(events.id, event.id), eq(events.workspaceId, ctx.workspace.id)));
  return getEvent(ctx, event.id);
}

export async function archiveEvent(ctx: WorkspaceContext, idOrSlug: string): Promise<EventDto> {
  const row = await findEventRow(ctx, idOrSlug);
  await db.update(events).set({ status: "archived" }).where(eq(events.id, row.id));
  return getEvent(ctx, row.id);
}

/** A new draft with the same details, tickets and agenda; dates are cleared. */
export async function duplicateEvent(ctx: WorkspaceContext, idOrSlug: string): Promise<EventDto> {
  const source = await getEvent(ctx, idOrSlug);
  return createEvent(ctx, {
    title: `${source.title} (copy)`.slice(0, 75),
    category: source.category as EventFieldsInput["category"],
    format: source.format,
    summary: source.summary,
    description: source.description,
    tags: source.tags,
    timezone: source.timezone,
    venueName: source.venueName,
    address: source.address,
    city: source.city,
    onlineUrl: source.onlineUrl,
    currency: source.currency as EventFieldsInput["currency"],
    showTicketsLeft: source.showTicketsLeft,
    absorbFees: source.absorbFees,
    cover: source.cover,
    registrationForm: source.registrationForm,
    platforms: source.platforms as EventFieldsInput["platforms"],
    tickets: source.tickets.map(({ name, priceMinor, capacity }) => ({ name, priceMinor, capacity })),
    agenda: source.agenda.map(({ time, title }) => ({ time, title })),
  });
}

/** Only drafts can be deleted; published events are archived instead, to keep their history. */
export async function deleteEvent(ctx: WorkspaceContext, idOrSlug: string): Promise<void> {
  const row = await findEventRow(ctx, idOrSlug);
  if (row.status !== "draft") {
    throw errors.businessRule("archive_instead", "Only drafts can be deleted. Archive this event instead.");
  }
  await db.delete(events).where(and(eq(events.id, row.id), eq(events.workspaceId, ctx.workspace.id)));
}
```

## Step 7: The guest service

Create `backend/src/services/guests.ts`:

```ts
/**
 * Guest service: list, add, cancel, import from CSV, export to CSV.
 *
 * Rules that hold for every function here:
 *   - the event is found inside the caller's workspace (404 otherwise), and every
 *     query filters by workspace, like the event service;
 *   - every guest is also a contact: people are matched by email (lower-case), so
 *     the same person at three events is one contact with three registrations;
 *   - existing contact details are never overwritten by a guest form or an import,
 *     only empty ones are filled in (the organiser may have corrected them);
 *   - a ticket type never ends up with more guests than its quantity: the ticket
 *     rows are locked while guests are added, so two requests can't both take the
 *     last place;
 *   - archived events take no new guests.
 */
import { and, asc, count, desc, eq, ilike, or, sql, type SQL } from "drizzle-orm";
import { db } from "../db/client.ts";
import { contacts, events, registrations, ticketTypes } from "../db/schema/index.ts";
import type { WorkspaceContext } from "../api/context.ts";
import { errors } from "../api/errors.ts";
import { beforeCursor, decodeCursor, toPage, type PageQuery } from "../api/pagination.ts";
import { parseCsv, toCsv } from "../lib/csv.ts";
import { newId, newSecret } from "../lib/id.ts";
import {
  GUEST_SOURCES,
  MAX_IMPORT_ROWS,
  normaliseEmail,
  type AddGuestInput,
  type GuestDto,
  type GuestSource,
  type ImportColumns,
  type ImportGuestsInput,
  type ImportResult,
} from "../schemas/guest.ts";
import { findEventRow, type Tx } from "./events.ts";

type EventRow = typeof events.$inferSelect;
type TicketRow = typeof ticketTypes.$inferSelect;

// ---------------------------------------------------------------- reading

const guestColumns = {
  id: registrations.id,
  contactId: registrations.contactId,
  name: contacts.name,
  email: contacts.email,
  phone: contacts.phone,
  company: contacts.company,
  jobTitle: contacts.jobTitle,
  ticketId: ticketTypes.id,
  ticketName: ticketTypes.name,
  source: registrations.source,
  status: registrations.status,
  createdAt: registrations.createdAt,
  cancelledAt: registrations.cancelledAt,
};
type GuestRow = { [K in keyof typeof guestColumns]: (typeof guestColumns)[K]["_"]["data"] | null } & {
  id: string;
  contactId: string;
  createdAt: Date;
};

function toGuest(r: GuestRow): GuestDto {
  return {
    id: r.id,
    contactId: r.contactId,
    name: r.name ?? "",
    email: r.email ?? "",
    phone: r.phone,
    company: r.company,
    jobTitle: r.jobTitle,
    ticket: r.ticketId && r.ticketName ? { id: r.ticketId, name: r.ticketName } : null,
    source: r.source as GuestSource,
    status: r.status as GuestDto["status"],
    registeredAt: r.createdAt.toISOString(),
    cancelledAt: r.cancelledAt?.toISOString() ?? null,
  };
}

/** Guests of one event joined with their contact and ticket type. */
function selectGuests(tx: Tx | typeof db = db) {
  return tx
    .select(guestColumns)
    .from(registrations)
    .innerJoin(contacts, eq(contacts.id, registrations.contactId))
    .leftJoin(ticketTypes, eq(ticketTypes.id, registrations.ticketTypeId));
}

export type GuestFilters = {
  q?: string;
  source?: GuestSource;
  status: "registered" | "cancelled" | "all";
  ticketTypeId?: string;
};

function filtersWhere(event: EventRow, f: GuestFilters): SQL | undefined {
  const pattern = f.q ? `%${f.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%` : null;
  return and(
    eq(registrations.workspaceId, event.workspaceId),
    eq(registrations.eventId, event.id),
    f.status === "all" ? undefined : eq(registrations.status, f.status),
    f.source ? eq(registrations.source, f.source) : undefined,
    f.ticketTypeId ? eq(registrations.ticketTypeId, f.ticketTypeId) : undefined,
    pattern
      ? or(ilike(contacts.name, pattern), ilike(contacts.email, pattern), ilike(contacts.company, pattern))
      : undefined,
  );
}

/** GET /events/{id}/guests: newest first, with the total for "Showing 6 of 412". */
export async function listGuests(ctx: WorkspaceContext, eventRef: string, query: PageQuery & GuestFilters) {
  const event = await findEventRow(ctx, eventRef);
  const where = filtersWhere(event, query);
  const cursor = decodeCursor(query.cursor);
  const [rows, [totalRow]] = await Promise.all([
    selectGuests()
      .where(and(where, beforeCursor(registrations.createdAt, registrations.id, cursor)))
      .orderBy(desc(registrations.createdAt), desc(registrations.id))
      .limit(query.limit + 1),
    db
      .select({ n: count() })
      .from(registrations)
      .innerJoin(contacts, eq(contacts.id, registrations.contactId))
      .where(where),
  ]);
  const page = toPage(rows as GuestRow[], query.limit, (r) => r, toGuest);
  return { ...page, total: totalRow?.n ?? 0 };
}

async function getGuest(tx: Tx | typeof db, event: EventRow, guestId: string): Promise<GuestDto> {
  const [row] = await selectGuests(tx)
    .where(and(eq(registrations.eventId, event.id), eq(registrations.id, guestId)))
    .limit(1);
  if (!row) throw errors.notFound("guest_not_found", "Guest not found.");
  return toGuest(row as GuestRow);
}

// ---------------------------------------------------------------- shared write helpers

function assertOpen(event: EventRow) {
  if (event.status === "archived") {
    throw errors.businessRule("event_archived", "Archived events can't take new guests.");
  }
}

/** The event's ticket types, locked until the transaction ends (see the capacity rule above). */
async function lockTickets(tx: Tx, eventId: string): Promise<TicketRow[]> {
  return tx
    .select()
    .from(ticketTypes)
    .where(eq(ticketTypes.eventId, eventId))
    .orderBy(asc(ticketTypes.position))
    .for("update");
}

/** The ticket a guest gets when none is named: the event's only ticket type, if it has exactly one. */
function pickTicket(tickets: TicketRow[], ticketTypeId: string | null | undefined): TicketRow | null {
  if (ticketTypeId) {
    const ticket = tickets.find((t) => t.id === ticketTypeId);
    if (!ticket) throw errors.businessRule("ticket_not_found", "That ticket type doesn't belong to this event.");
    return ticket;
  }
  if (ticketTypeId === null) return null;
  return tickets.length === 1 ? tickets[0]! : null;
}

/** Refuses (422, rolling everything back) when a ticket type now has more guests than its quantity. */
async function assertCapacity(tx: Tx, eventId: string, tickets: TicketRow[]) {
  const limited = tickets.filter((t) => t.capacity !== null);
  if (limited.length === 0) return;
  const rows = await tx
    .select({ ticketTypeId: registrations.ticketTypeId, n: count() })
    .from(registrations)
    .where(and(eq(registrations.eventId, eventId), eq(registrations.status, "registered")))
    .groupBy(registrations.ticketTypeId);
  for (const t of limited) {
    const n = rows.find((r) => r.ticketTypeId === t.id)?.n ?? 0;
    if (n > t.capacity!) {
      throw errors.businessRule(
        "sold_out",
        n - t.capacity! === 1
          ? `"${t.name}" is sold out (${t.capacity} of ${t.capacity} taken).`
          : `Not enough places on "${t.name}": it has ${t.capacity}, and this would make ${n}.`,
        { ticketTypeId: t.id, capacity: t.capacity, wouldBe: n },
      );
    }
  }
}

type ContactInput = {
  email: string;
  name: string;
  phone?: string | null;
  company?: string | null;
  jobTitle?: string | null;
  city?: string | null;
};

/**
 * Creates the contacts that don't exist yet and fills in empty details of
 * those that do. Returns email → { id, created }.
 */
async function upsertContacts(tx: Tx, workspaceId: string, people: ContactInput[], source: GuestSource) {
  const out = new Map<string, { id: string; created: boolean }>();
  // 500 rows per statement keeps us far below Postgres's 65,535 parameter limit.
  for (let i = 0; i < people.length; i += 500) {
    const chunk = people.slice(i, i + 500);
    const rows = await tx
      .insert(contacts)
      .values(
        chunk.map((p) => ({
          id: newId("con"),
          workspaceId,
          email: p.email,
          name: p.name,
          phone: p.phone ?? null,
          company: p.company ?? null,
          jobTitle: p.jobTitle ?? null,
          city: p.city ?? null,
          firstSource: source,
        })),
      )
      .onConflictDoUpdate({
        target: [contacts.workspaceId, contacts.email],
        set: {
          phone: sql`coalesce(${contacts.phone}, excluded.phone)`,
          company: sql`coalesce(${contacts.company}, excluded.company)`,
          jobTitle: sql`coalesce(${contacts.jobTitle}, excluded.job_title)`,
          city: sql`coalesce(${contacts.city}, excluded.city)`,
          updatedAt: sql`now()`,
        },
      })
      // xmax = 0 only for a row this statement inserted (a Postgres detail).
      .returning({ id: contacts.id, email: contacts.email, created: sql<boolean>`(xmax = 0)` });
    for (const r of rows) out.set(r.email, { id: r.id, created: r.created });
  }
  return out;
}

/**
 * Registers contacts for the event. People already registered are left as they
 * are; people who had cancelled are registered again with the new ticket.
 * Returns the contact ids that were added (or re-added).
 */
async function register(
  tx: Tx,
  ctx: WorkspaceContext,
  event: EventRow,
  entries: { contactId: string; ticketTypeId: string | null }[],
  source: GuestSource,
): Promise<Set<string>> {
  const added = new Set<string>();
  for (let i = 0; i < entries.length; i += 500) {
    const chunk = entries.slice(i, i + 500);
    const inserted = await tx
      .insert(registrations)
      .values(
        chunk.map((e) => ({
          id: newId("reg"),
          workspaceId: ctx.workspace.id,
          eventId: event.id,
          contactId: e.contactId,
          ticketTypeId: e.ticketTypeId,
          source,
          ticketCode: newSecret(),
          addedBy: ctx.user.id,
        })),
      )
      .onConflictDoNothing({ target: [registrations.eventId, registrations.contactId] })
      .returning({ contactId: registrations.contactId });
    for (const r of inserted) added.add(r.contactId);

    // Those that were not inserted already have a row; bring back the cancelled ones.
    for (const e of chunk.filter((c) => !added.has(c.contactId))) {
      const back = await tx
        .update(registrations)
        .set({ status: "registered", cancelledAt: null, ticketTypeId: e.ticketTypeId, source, createdAt: sql`now()` })
        .where(
          and(
            eq(registrations.eventId, event.id),
            eq(registrations.contactId, e.contactId),
            eq(registrations.status, "cancelled"),
          ),
        )
        .returning({ contactId: registrations.contactId });
      if (back.length) added.add(e.contactId);
    }
  }
  return added;
}

// ---------------------------------------------------------------- add and cancel

/** POST /events/{id}/guests: add one guest (409 if already registered). */
export async function addGuest(ctx: WorkspaceContext, eventRef: string, input: AddGuestInput): Promise<GuestDto> {
  return db.transaction(async (tx) => {
    const event = await findEventRow(ctx, eventRef, tx);
    assertOpen(event);
    const tickets = await lockTickets(tx, event.id);
    const ticket = pickTicket(tickets, input.ticketTypeId);
    const people = await upsertContacts(tx, ctx.workspace.id, [input], input.source);
    const contactId = people.get(input.email)!.id;
    const added = await register(tx, ctx, event, [{ contactId, ticketTypeId: ticket?.id ?? null }], input.source);
    if (!added.has(contactId)) {
      const [existing] = await tx
        .select({ id: registrations.id })
        .from(registrations)
        .where(and(eq(registrations.eventId, event.id), eq(registrations.contactId, contactId)));
      throw errors.conflict("already_registered", `${input.email} is already on the guest list.`, {
        guestId: existing?.id,
      });
    }
    await assertCapacity(tx, event.id, tickets);
    const [row] = await tx
      .select({ id: registrations.id })
      .from(registrations)
      .where(and(eq(registrations.eventId, event.id), eq(registrations.contactId, contactId)));
    return getGuest(tx, event, row!.id);
  });
}

/** POST /events/{id}/guests/{guestId}/cancel: frees the place; the row is kept for history. */
export async function cancelGuest(ctx: WorkspaceContext, eventRef: string, guestId: string): Promise<GuestDto> {
  const event = await findEventRow(ctx, eventRef);
  await db
    .update(registrations)
    .set({ status: "cancelled", cancelledAt: new Date() })
    .where(
      and(
        eq(registrations.workspaceId, ctx.workspace.id),
        eq(registrations.eventId, event.id),
        eq(registrations.id, guestId),
        eq(registrations.status, "registered"),
      ),
    );
  return getGuest(db, event, guestId);
}

// ---------------------------------------------------------------- CSV import

/** Header names we recognise, after lower-casing and removing spaces, dashes and underscores. */
const HEADER_ALIASES: Record<keyof ImportColumns, string[]> = {
  email: ["email", "emailaddress", "mail", "attendeeemail"],
  name: ["name", "fullname", "attendeename", "guestname", "attendee", "guest"],
  firstName: ["firstname", "first", "givenname"],
  lastName: ["lastname", "last", "surname", "familyname"],
  phone: ["phone", "phonenumber", "mobile", "mobilephone", "cellphone", "tel", "telephone", "whatsapp"],
  company: ["company", "companyname", "organisation", "organization", "employer"],
  jobTitle: ["jobtitle", "title", "role", "position"],
  city: ["city", "town", "location"],
  ticket: ["ticket", "tickettype", "ticketname", "tickettier", "tier"],
};

const normaliseHeader = (h: string) => h.toLowerCase().replace(/[^a-z0-9]/g, "");

/** Finds the column index for each field from the header row. */
function mapColumns(header: string[]) {
  const keys = header.map(normaliseHeader);
  const index = {} as Record<keyof ImportColumns, number>;
  const columns = {} as ImportColumns;
  for (const field of Object.keys(HEADER_ALIASES) as (keyof ImportColumns)[]) {
    const i = keys.findIndex((k) => HEADER_ALIASES[field].includes(k));
    index[field] = i;
    columns[field] = i >= 0 ? header[i]!.trim() : null;
  }
  return { index, columns };
}

/** Thrown inside the transaction to undo a dry run; carries the result out. */
class DryRunDone {
  readonly result: ImportResult;
  constructor(result: ImportResult) {
    this.result = result;
  }
}

/**
 * POST /events/{id}/guests/import. A dry run does the whole import inside a
 * transaction and then rolls it back, so its numbers are exactly what a real
 * import would do (including the sold-out check).
 */
export async function importGuests(ctx: WorkspaceContext, eventRef: string, input: ImportGuestsInput): Promise<ImportResult> {
  const [header, ...dataRows] = parseCsv(input.csv);
  if (!header) throw errors.businessRule("empty_file", "The file has no rows.");
  if (dataRows.length > MAX_IMPORT_ROWS) {
    throw errors.businessRule(
      "too_many_rows",
      `The file has ${dataRows.length} rows; import at most ${MAX_IMPORT_ROWS} at a time.`,
    );
  }
  const { index, columns } = mapColumns(header);
  if (index.email < 0) {
    throw errors.businessRule("no_email_column", "We couldn't find an email column. Name it \"Email\".", {
      headers: header.map((h) => h.trim()),
    });
  }

  try {
    return await db.transaction(async (tx) => {
      const event = await findEventRow(ctx, eventRef, tx);
      assertOpen(event);
      const tickets = await lockTickets(tx, event.id);
      const fallback = pickTicket(tickets, input.ticketTypeId);
      const byName = new Map(tickets.map((t) => [t.name.trim().toLowerCase(), t]));

      const skipped: ImportResult["skipped"] = [];
      const seen = new Map<string, number>(); // email -> first row number
      const people: (ContactInput & { ticketTypeId: string | null })[] = [];
      const cell = (row: string[], i: number) => (i >= 0 ? (row[i] ?? "").trim() : "");

      dataRows.forEach((row, n) => {
        const rowNumber = n + 2; // as the spreadsheet shows it: header is row 1
        const rawEmail = cell(row, index.email);
        const email = normaliseEmail(rawEmail);
        if (!rawEmail) return skipped.push({ row: rowNumber, reason: "No email" });
        if (!email) return skipped.push({ row: rowNumber, reason: `"${rawEmail.slice(0, 60)}" is not a valid email` });
        if (seen.has(email)) {
          return skipped.push({ row: rowNumber, reason: `Same email as row ${seen.get(email)}` });
        }
        let ticketTypeId = fallback?.id ?? null;
        const ticketName = cell(row, index.ticket);
        if (ticketName) {
          const t = byName.get(ticketName.toLowerCase());
          if (!t) return skipped.push({ row: rowNumber, reason: `No ticket type called "${ticketName.slice(0, 60)}"` });
          ticketTypeId = t.id;
        }
        const name =
          cell(row, index.name) ||
          [cell(row, index.firstName), cell(row, index.lastName)].filter(Boolean).join(" ") ||
          email.split("@")[0]!;
        seen.set(email, rowNumber);
        people.push({
          email,
          name: name.slice(0, 120),
          phone: cell(row, index.phone).slice(0, 40) || null,
          company: cell(row, index.company).slice(0, 120) || null,
          jobTitle: cell(row, index.jobTitle).slice(0, 120) || null,
          city: cell(row, index.city).slice(0, 120) || null,
          ticketTypeId,
        });
      });

      const contactIds = await upsertContacts(tx, ctx.workspace.id, people, input.source);
      const added = await register(
        tx,
        ctx,
        event,
        people.map((p) => ({ contactId: contactIds.get(p.email)!.id, ticketTypeId: p.ticketTypeId })),
        input.source,
      );
      await assertCapacity(tx, event.id, tickets);

      const result: ImportResult = {
        dryRun: input.dryRun,
        rows: dataRows.length,
        columns,
        added: added.size,
        alreadyRegistered: people.length - added.size,
        newContacts: [...contactIds.values()].filter((c) => c.created).length,
        skipped: skipped.slice(0, 50),
        skippedCount: skipped.length,
      };
      if (input.dryRun) throw new DryRunDone(result);
      return result;
    });
  } catch (err) {
    if (err instanceof DryRunDone) return err.result;
    throw err;
  }
}

// ---------------------------------------------------------------- CSV export

/** GET /events/{id}/guests/export: every guest (cancelled ones too, marked) as CSV. */
export async function exportGuests(ctx: WorkspaceContext, eventRef: string): Promise<{ filename: string; csv: string }> {
  const event = await findEventRow(ctx, eventRef);
  const rows = (await selectGuests()
    .where(and(eq(registrations.workspaceId, ctx.workspace.id), eq(registrations.eventId, event.id)))
    .orderBy(asc(registrations.createdAt), asc(registrations.id))) as GuestRow[];
  const when = new Intl.DateTimeFormat("en-GB", {
    timeZone: event.timezone,
    dateStyle: "medium",
    timeStyle: "short",
  });
  const csv = toCsv([
    ["Name", "Email", "Phone", "Company", "Job title", "Ticket", "Source", "Registered", "Status"],
    ...rows.map((r) => [
      r.name,
      r.email,
      r.phone,
      r.company,
      r.jobTitle,
      r.ticketName ?? "",
      GUEST_SOURCES[r.source as GuestSource] ?? r.source,
      when.format(r.createdAt),
      r.status === "cancelled" ? "Cancelled" : "Registered",
    ]),
  ]);
  const today = new Date().toISOString().slice(0, 10);
  return { filename: `${event.slug}-guests-${today}.csv`, csv };
}

/** Registered guests per source for one event, e.g. { page: 188, eventbrite: 127 }. */
export async function guestsBySource(ctx: WorkspaceContext, eventRef: string): Promise<Partial<Record<GuestSource, number>>> {
  const event = await findEventRow(ctx, eventRef);
  const rows = await db
    .select({ source: registrations.source, n: count() })
    .from(registrations)
    .where(
      and(
        eq(registrations.workspaceId, ctx.workspace.id),
        eq(registrations.eventId, event.id),
        eq(registrations.status, "registered"),
      ),
    )
    .groupBy(registrations.source);
  return Object.fromEntries(rows.map((r) => [r.source, r.n]));
}
```

How the important parts work:

**Never overselling (decision D-31).** Every write starts with `lockTickets()`, which reads the event's ticket types `FOR UPDATE`. A second request for the same event waits at that line until the first one commits. After inserting, `assertCapacity()` counts again; if any ticket type is over its quantity it throws, and the transaction rolls back. The test "never oversells when requests arrive at the same moment" fires 8 requests at a 3-place ticket and expects exactly 3 to succeed.

**Contacts are merged, not overwritten (decision D-30).** `upsertContacts()` uses `INSERT ... ON CONFLICT (workspace_id, email) DO UPDATE SET phone = coalesce(contacts.phone, excluded.phone), ...`: an existing value wins, an empty one is filled in. The name is never changed. `RETURNING (xmax = 0)` tells us which rows were new (a Postgres detail: `xmax` is 0 only for a row this statement inserted).

**Importing in bulk.** Contacts and registrations are written 500 rows per statement (Postgres allows at most 65,535 parameters per statement; 500 rows × 9 columns is far below). Registrations use `ON CONFLICT DO NOTHING`, so people already on the list are counted, not duplicated; cancelled ones are restored.

**The preview is a real import, undone (decision D-32).** With `dryRun: true` the service does everything inside the transaction, then throws a private `DryRunDone` object holding the result. Throwing rolls the transaction back, and the `catch` outside returns the result. So the preview's numbers, including a sold-out refusal, are exactly what the real import will do.

**Columns are found by header name**, ignoring case, spaces, dashes and underscores (`E-mail Address` → `emailaddress`). That covers Eventbrite (`First Name`, `Last Name`, `Email`, `Ticket Type`), Luma (`name`, `email`, `ticket_name`, `phone_number`) and most spreadsheets. Rows are skipped, with a reason, when the email is missing or invalid, repeats an earlier row, or names a ticket type the event doesn't have. Row numbers match what a spreadsheet shows (the header is row 1).

## Step 8: The endpoints and route files

Create `backend/src/api/endpoints/guests.ts`:

```ts
import { z } from "zod";
import { eventParamsSchema } from "../../schemas/event.ts";
import {
  addGuestSchema,
  guestPageSchema,
  guestParamsSchema,
  guestSchema,
  importGuestsSchema,
  importResultSchema,
  listGuestsQuery,
} from "../../schemas/guest.ts";
import { defineEndpoint } from "../endpoint.ts";
import { pageQuery } from "../pagination.ts";

const tag = "Guests";

export const listGuests = defineEndpoint({
  id: "guests.list",
  method: "GET",
  path: "/events/{id}/guests",
  summary: "Guests of an event, newest first",
  description: "Only registered guests unless `status` says otherwise. `total` counts every page.",
  tag,
  access: "workspace",
  permission: { guest: ["read"] },
  params: eventParamsSchema,
  query: pageQuery.extend(listGuestsQuery.shape),
  response: guestPageSchema,
});

export const addGuest = defineEndpoint({
  id: "guests.add",
  method: "POST",
  path: "/events/{id}/guests",
  summary: "Add one guest",
  description:
    "Creates the contact if the email is new (existing details are kept; only empty ones are filled in). " +
    "409 `already_registered` if the person is already on the list; 422 `sold_out` if the ticket is full.",
  tag,
  access: "workspace",
  permission: { guest: ["write"] },
  params: eventParamsSchema,
  body: addGuestSchema,
  response: guestSchema,
  rateLimit: { max: 120, window: 60 },
});

export const cancelGuest = defineEndpoint({
  id: "guests.cancel",
  method: "POST",
  path: "/events/{id}/guests/{guestId}/cancel",
  summary: "Cancel a guest's registration",
  description: "Frees the place. The guest stays in the list with status `cancelled`; adding them again restores them.",
  tag,
  access: "workspace",
  permission: { guest: ["write"] },
  params: guestParamsSchema,
  response: guestSchema,
  successStatus: 200,
});

export const importGuests = defineEndpoint({
  id: "guests.import",
  method: "POST",
  path: "/events/{id}/guests/import",
  summary: "Import guests from a CSV file",
  description:
    "Send the file's text as `csv`. Columns are found by their header (Email, Name or First/Last name, " +
    "Phone, Company, Job title, City, Ticket). Send `dryRun: true` first to see what would happen. " +
    "Nothing is saved if any ticket would go over its quantity (422 `sold_out`).",
  tag,
  access: "workspace",
  permission: { guest: ["import"] },
  params: eventParamsSchema,
  body: importGuestsSchema,
  response: importResultSchema,
  successStatus: 200,
  rateLimit: { max: 20, window: 60 },
});

export const exportGuests = defineEndpoint({
  id: "guests.export",
  method: "GET",
  path: "/events/{id}/guests/export",
  summary: "Download every guest as a CSV file",
  tag,
  access: "workspace",
  permission: { guest: ["export"] },
  params: eventParamsSchema,
  response: z.string().describe("CSV, UTF-8 with a byte-order mark"),
  produces: "text/csv",
  rateLimit: { max: 20, window: 60 },
});
```

Register them in `backend/src/api/endpoints/index.ts`:

```ts
/**
 * Every API endpoint, in one list. The OpenAPI document is built from it,
 * so an endpoint missing here is missing from the docs.
 */
import * as events from "./events.ts";
import * as guests from "./guests.ts";
import { getMe } from "./me.ts";
import { health } from "./system.ts";
import { getCurrentWorkspace, listWorkspaces, updateCurrentWorkspace } from "./workspaces.ts";

export const endpoints = {
  health,
  getMe,
  listWorkspaces,
  getCurrentWorkspace,
  updateCurrentWorkspace,
  listEvents: events.listEvents,
  createEvent: events.createEvent,
  getEvent: events.getEvent,
  updateEvent: events.updateEvent,
  publishEvent: events.publishEvent,
  archiveEvent: events.archiveEvent,
  duplicateEvent: events.duplicateEvent,
  deleteEvent: events.deleteEvent,
  listGuests: guests.listGuests,
  addGuest: guests.addGuest,
  cancelGuest: guests.cancelGuest,
  importGuests: guests.importGuests,
  exportGuests: guests.exportGuests,
};
```

Who may do what:

| Endpoint | Permission | Organiser | Editor | Door staff |
|---|---|---|---|---|
| list | `guest:read` | yes | yes | yes |
| add, cancel | `guest:write` | yes | yes | no |
| import | `guest:import` | yes | yes | no |
| export | `guest:export` | yes | yes | no |

The route files (in `frontend/src/app/api/v1/events/[id]/guests/`):

`route.ts`:

```ts
/** GET and POST /api/v1/events/{id}/guests */
import { endpoints, handle } from "@iventis/backend/api";
import { addGuest, listGuests } from "@iventis/backend/services/guests";

export const GET = handle(endpoints.listGuests, ({ ctx, params, query }) => listGuests(ctx, params.id, query));

export const POST = handle(endpoints.addGuest, ({ ctx, params, body }) => addGuest(ctx, params.id, body));
```

`import/route.ts`:

```ts
/** POST /api/v1/events/{id}/guests/import */
import { endpoints, handle } from "@iventis/backend/api";
import { importGuests } from "@iventis/backend/services/guests";

export const POST = handle(endpoints.importGuests, ({ ctx, params, body }) => importGuests(ctx, params.id, body));
```

`export/route.ts` (sets the download file name; the slug only contains `a-z 0-9 -`, so it is safe inside the header):

```ts
/** GET /api/v1/events/{id}/guests/export (a CSV download) */
import { endpoints, handle } from "@iventis/backend/api";
import { exportGuests } from "@iventis/backend/services/guests";

export const GET = handle(endpoints.exportGuests, async ({ ctx, params, response }) => {
  const { filename, csv } = await exportGuests(ctx, params.id);
  response.headers.set("Content-Disposition", `attachment; filename="${filename}"`);
  return csv;
});
```

`[guestId]/cancel/route.ts`:

```ts
/** POST /api/v1/events/{id}/guests/{guestId}/cancel */
import { endpoints, handle } from "@iventis/backend/api";
import { cancelGuest } from "@iventis/backend/services/guests";

export const POST = handle(endpoints.cancelGuest, ({ ctx, params }) => cancelGuest(ctx, params.id, params.guestId));
```

Check with curl (logged-in cookie jar from guide 05, an event id from `GET /api/v1/events`):

```
curl -s -b jar.txt -X POST localhost:3000/api/v1/events/EVENT_ID/guests -H "content-type: application/json" -d '{"email":"Test@Example.com","name":"Test Person"}'
curl -s -b jar.txt -X POST localhost:3000/api/v1/events/EVENT_ID/guests -H "content-type: application/json" -d '{"email":"test@example.com","name":"Again"}'
curl -s -b jar.txt localhost:3000/api/v1/events/EVENT_ID/guests/export -D - -o guests.csv
```

The first returns `201` with `"email":"test@example.com"`; the second `409 already_registered`; the third prints `Content-Type: text/csv; charset=utf-8` and a `Content-Disposition` with the file name.

## Step 9: Tests

Create `backend/tests/guests.test.ts`:

```ts
/**
 * Guests API end to end: add, cancel, list, CSV import and export, ticket
 * limits (including simultaneous requests) and who may do what.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { endpoints, handle } from "../src/api/index.ts";
import { parseCsv, toCsv } from "../src/lib/csv.ts";
import * as events from "../src/services/events.ts";
import * as guests from "../src/services/guests.ts";
import { addMember, createWorkspace, request, resetDatabase, signIn, signUp } from "./helpers.ts";

const routes = {
  createEvent: handle(endpoints.createEvent, ({ ctx, body }) => events.createEvent(ctx, body)),
  getEvent: handle(endpoints.getEvent, ({ ctx, params }) => events.getEvent(ctx, params.id)),
  updateEvent: handle(endpoints.updateEvent, ({ ctx, params, body }) => events.updateEvent(ctx, params.id, body)),
  archiveEvent: handle(endpoints.archiveEvent, ({ ctx, params }) => events.archiveEvent(ctx, params.id)),
  list: handle(endpoints.listGuests, ({ ctx, params, query }) => guests.listGuests(ctx, params.id, query)),
  add: handle(endpoints.addGuest, ({ ctx, params, body }) => guests.addGuest(ctx, params.id, body)),
  cancel: handle(endpoints.cancelGuest, ({ ctx, params }) => guests.cancelGuest(ctx, params.id, params.guestId)),
  import: handle(endpoints.importGuests, ({ ctx, params, body }) => guests.importGuests(ctx, params.id, body)),
  export: handle(endpoints.exportGuests, async ({ ctx, params, response }) => {
    const { filename, csv } = await guests.exportGuests(ctx, params.id);
    response.headers.set("Content-Disposition", `attachment; filename="${filename}"`);
    return csv;
  }),
};

type Route = (r: Request, c: { params: Promise<Record<string, string>> }) => Promise<Response>;
const call = (route: Route, params: Record<string, string>, init: Parameters<typeof request>[1] = {}, query = "") =>
  route(request(`/x${query}`, init), { params: Promise.resolve(params) });
const json = async (res: Response) => ({ status: res.status, body: await res.json() });

let organiser: string;
let doorStaff: string;
let outsider: string;

beforeAll(async () => {
  await resetDatabase();
  const o = await signUp("Ola Organiser", "ola@example.test");
  const ws = await createWorkspace(o.cookie, "Ola Events", "ola-events");
  organiser = o.cookie;
  const d = await signUp("Dayo Door", "dayo@example.test");
  await addMember(ws, d.id, "door_staff");
  doorStaff = await signIn("dayo@example.test");
  const x = await signUp("Xena Outsider", "xena@example.test");
  await createWorkspace(x.cookie, "Xena Events", "xena-events");
  outsider = x.cookie;
});

/** A new event with the given tickets; returns its id and ticket ids. */
async function newEvent(tickets: { name: string; priceMinor: number; capacity: number | null }[]) {
  const res = await json(
    await routes.createEvent(request("/events", { method: "POST", cookie: organiser, body: { title: "Guest test", tickets } })),
  );
  expect(res.status).toBe(201);
  return { id: res.body.id as string, tickets: (res.body.tickets as { id: string }[]).map((t) => t.id) };
}

const add = (id: string, body: object, cookie = organiser) =>
  call(routes.add, { id }, { method: "POST", cookie, body }).then(json);
const importCsv = (id: string, body: object) =>
  call(routes.import, { id }, { method: "POST", cookie: organiser, body }).then(json);

describe("CSV files", () => {
  it("reads quotes, byte-order marks, semicolons and every kind of line ending", () => {
    expect(parseCsv('\uFEFFName,Email\r\n"Okafor, Amara",a@x.co\n"Say ""hi""",b@x.co\r')).toEqual([
      ["Name", "Email"],
      ["Okafor, Amara", "a@x.co"],
      ['Say "hi"', "b@x.co"],
    ]);
    expect(parseCsv("Name;Email\nAmara;a@x.co")).toEqual([["Name", "Email"], ["Amara", "a@x.co"]]);
    expect(parseCsv('a,"line one\nline two"\n\n,\n')).toEqual([["a", "line one\nline two"]]);
  });

  it("writes cells that can't run as spreadsheet formulas", () => {
    const csv = toCsv([["=HYPERLINK(\"x\")", "+234 803", "plain", 'say "hi"']]);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain(`"'=HYPERLINK(""x"")",'+234 803,plain,"say ""hi"""`);
  });
});

describe("adding guests", () => {
  it("adds a guest, creates the contact and uses the only ticket type", async () => {
    const e = await newEvent([{ name: "Standard", priceMinor: 0, capacity: 10 }]);
    const res = await add(e.id, { email: "  Amara@Example.TEST ", name: "Amara Okafor", company: "Paystack" });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      email: "amara@example.test",
      name: "Amara Okafor",
      company: "Paystack",
      ticket: { id: e.tickets[0], name: "Standard" },
      source: "manual",
      status: "registered",
    });
    expect(res.body.id).toMatch(/^reg_/);
    expect(res.body.contactId).toMatch(/^con_/);
  });

  it("refuses the same person twice (email case does not matter)", async () => {
    const e = await newEvent([]);
    expect((await add(e.id, { email: "dup@example.test", name: "Dup" })).status).toBe(201);
    const again = await add(e.id, { email: "DUP@example.test", name: "Dup Again" });
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe("already_registered");
    expect(again.body.error.details.guestId).toMatch(/^reg_/);
  });

  it("keeps a contact's details and only fills in empty ones", async () => {
    const a = await newEvent([]);
    const b = await newEvent([]);
    await add(a.id, { email: "keep@example.test", name: "Keep Me", company: "First Co" });
    const res = await add(b.id, { email: "keep@example.test", name: "Other Name", company: "Second Co", phone: "+234 1" });
    expect(res.body).toMatchObject({ name: "Keep Me", company: "First Co", phone: "+234 1" });
  });

  it("validates input", async () => {
    const e = await newEvent([]);
    const res = await add(e.id, { email: "not-an-email", name: "" });
    expect(res.status).toBe(400);
    expect(res.body.error.details.issues.map((i: { path: string }) => i.path).sort()).toEqual(["email", "name"]);
    const wrongTicket = await add(e.id, { email: "t@example.test", name: "T", ticketTypeId: "tkt_notthisevent" });
    expect(wrongTicket.body.error.code).toBe("ticket_not_found");
  });

  it("never sells more than a ticket's quantity", async () => {
    const e = await newEvent([{ name: "Tiny", priceMinor: 0, capacity: 2 }]);
    await add(e.id, { email: "s1@example.test", name: "S1" });
    await add(e.id, { email: "s2@example.test", name: "S2" });
    const third = await add(e.id, { email: "s3@example.test", name: "S3" });
    expect(third.status).toBe(422);
    expect(third.body.error.code).toBe("sold_out");
  });

  it("never oversells when requests arrive at the same moment", async () => {
    const e = await newEvent([{ name: "Rush", priceMinor: 0, capacity: 3 }]);
    const results = await Promise.all(
      Array.from({ length: 8 }, (_, i) => add(e.id, { email: `rush${i}@example.test`, name: `Rush ${i}` })),
    );
    expect(results.filter((r) => r.status === 201)).toHaveLength(3);
    expect(results.filter((r) => r.status === 422)).toHaveLength(5);
    const event = await json(await call(routes.getEvent, { id: e.id }, { cookie: organiser }));
    expect(event.body.tickets[0].sold).toBe(3);
    expect(event.body.registered).toBe(3);
  });

  it("cancelling frees the place, and adding again restores the guest", async () => {
    const e = await newEvent([{ name: "One", priceMinor: 0, capacity: 1 }]);
    const g = await add(e.id, { email: "c1@example.test", name: "C1" });
    const cancelled = await json(
      await call(routes.cancel, { id: e.id, guestId: g.body.id }, { method: "POST", cookie: organiser }),
    );
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.status).toBe("cancelled");
    expect((await add(e.id, { email: "c2@example.test", name: "C2" })).status).toBe(201);
    // The place is taken again, so the first guest can't come back now.
    expect((await add(e.id, { email: "c1@example.test", name: "C1" })).body.error.code).toBe("sold_out");
  });

  it("archived events take no new guests", async () => {
    const e = await newEvent([]);
    await call(routes.archiveEvent, { id: e.id }, { method: "POST", cookie: organiser });
    expect((await add(e.id, { email: "late@example.test", name: "Late" })).body.error.code).toBe("event_archived");
  });
});

describe("ticket types with guests", () => {
  it("can't be removed or made smaller than what is sold", async () => {
    const e = await newEvent([{ name: "Held", priceMinor: 0, capacity: 5 }]);
    await add(e.id, { email: "h1@example.test", name: "H1" });
    await add(e.id, { email: "h2@example.test", name: "H2" });
    const patch = (body: object) =>
      call(routes.updateEvent, { id: e.id }, { method: "PATCH", cookie: organiser, body }).then(json);

    const removed = await patch({ tickets: [{ name: "Other", priceMinor: 0, capacity: null }] });
    expect(removed.status).toBe(422);
    expect(removed.body.error.code).toBe("ticket_has_guests");

    const smaller = await patch({ tickets: [{ id: e.tickets[0], name: "Held", priceMinor: 0, capacity: 1 }] });
    expect(smaller.body.error.code).toBe("capacity_below_sold");

    const same = await patch({ tickets: [{ id: e.tickets[0], name: "Held (renamed)", priceMinor: 0, capacity: 2 }] });
    expect(same.status).toBe(200);
    expect(same.body.tickets[0]).toMatchObject({ name: "Held (renamed)", sold: 2 });
  });
});

describe("listing guests", () => {
  it("lists newest first with search, source filter, total and pages", async () => {
    const e = await newEvent([]);
    await add(e.id, { email: "first@example.test", name: "First Person", company: "Paystack" });
    await add(e.id, { email: "second@example.test", name: "Second Person", source: "eventbrite" });
    await add(e.id, { email: "third@example.test", name: "Third Person", source: "eventbrite" });

    const all = await json(await call(routes.list, { id: e.id }, { cookie: organiser }, "?limit=2"));
    expect(all.body.total).toBe(3);
    expect(all.body.data.map((g: { name: string }) => g.name)).toEqual(["Third Person", "Second Person"]);
    const next = await json(
      await call(routes.list, { id: e.id }, { cookie: organiser }, `?limit=2&cursor=${all.body.nextCursor}`),
    );
    expect(next.body.data.map((g: { name: string }) => g.name)).toEqual(["First Person"]);
    expect(next.body.nextCursor).toBeNull();

    const search = await json(await call(routes.list, { id: e.id }, { cookie: organiser }, "?q=paystack"));
    expect(search.body.data.map((g: { email: string }) => g.email)).toEqual(["first@example.test"]);
    const bySource = await json(await call(routes.list, { id: e.id }, { cookie: organiser }, "?source=eventbrite"));
    expect(bySource.body.total).toBe(2);
  });
});

describe("CSV import", () => {
  const FILE = [
    "First Name,Last Name,Email,Ticket Type,Company",
    "Amara,Okafor,amara@import.test,VIP,Paystack",
    "Daniel,Reyes,DANIEL@import.test,,Flutterwave",
    ",,,VIP,",
    "Bad,Email,not-an-email,,",
    "Amara,Again,amara@import.test,,",
    "Who,Ever,who@import.test,Platinum,",
  ].join("\r\n");

  it("previews without saving, then imports with clear reasons for skipped rows", async () => {
    const e = await newEvent([
      { name: "Standard", priceMinor: 0, capacity: null },
      { name: "VIP", priceMinor: 6_000_000, capacity: 10 },
    ]);
    const preview = await importCsv(e.id, { csv: FILE, ticketTypeId: e.tickets[0], dryRun: true });
    expect(preview.status).toBe(200);
    expect(preview.body).toMatchObject({ dryRun: true, rows: 6, added: 2, alreadyRegistered: 0, skippedCount: 4 });
    expect(preview.body.columns).toMatchObject({ email: "Email", firstName: "First Name", ticket: "Ticket Type" });
    expect(preview.body.skipped).toEqual([
      { row: 4, reason: "No email" },
      { row: 5, reason: '"not-an-email" is not a valid email' },
      { row: 6, reason: "Same email as row 2" },
      { row: 7, reason: 'No ticket type called "Platinum"' },
    ]);
    const nothingYet = await json(await call(routes.list, { id: e.id }, { cookie: organiser }));
    expect(nothingYet.body.total).toBe(0);

    const real = await importCsv(e.id, { csv: FILE, ticketTypeId: e.tickets[0], source: "eventbrite" });
    expect(real.body).toMatchObject({ dryRun: false, added: 2, newContacts: 2 });
    const list = await json(await call(routes.list, { id: e.id }, { cookie: organiser }));
    const byEmail = Object.fromEntries(list.body.data.map((g: { email: string }) => [g.email, g]));
    expect(byEmail["amara@import.test"]).toMatchObject({ name: "Amara Okafor", ticket: { name: "VIP" }, source: "eventbrite" });
    expect(byEmail["daniel@import.test"]).toMatchObject({ company: "Flutterwave", ticket: { name: "Standard" } });

    const again = await importCsv(e.id, { csv: FILE, ticketTypeId: e.tickets[0] });
    expect(again.body).toMatchObject({ added: 0, alreadyRegistered: 2, newContacts: 0 });
  });

  it("saves nothing when the file would oversell a ticket", async () => {
    const e = await newEvent([{ name: "Small", priceMinor: 0, capacity: 2 }]);
    const csv = "email\nx1@import.test\nx2@import.test\nx3@import.test";
    const res = await importCsv(e.id, { csv });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("sold_out");
    const list = await json(await call(routes.list, { id: e.id }, { cookie: organiser }));
    expect(list.body.total).toBe(0);
  });

  it("explains a file without an email column", async () => {
    const e = await newEvent([]);
    const res = await importCsv(e.id, { csv: "Name;Phone\nAmara;123" });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("no_email_column");
    expect(res.body.error.details.headers).toEqual(["Name", "Phone"]);
  });
});

describe("CSV export", () => {
  it("downloads every guest as a safe CSV file", async () => {
    const e = await newEvent([{ name: "General", priceMinor: 0, capacity: null }]);
    await add(e.id, { email: "x@export.test", name: '=HYPERLINK("http://evil")', company: "Acme, Inc." });
    const res = await call(routes.export, { id: e.id }, { cookie: organiser });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/csv; charset=utf-8");
    expect(res.headers.get("content-disposition")).toMatch(/^attachment; filename="guest-test(-\d+)?-guests-\d{4}-\d{2}-\d{2}\.csv"$/);
    const rows = parseCsv(await res.text());
    expect(rows[0]).toEqual(["Name", "Email", "Phone", "Company", "Job title", "Ticket", "Source", "Registered", "Status"]);
    expect(rows[1]!.slice(0, 7)).toEqual(["'=HYPERLINK(\"http://evil\")", "x@export.test", "", "Acme, Inc.", "", "General", "Added by you"]);
    expect(rows[1]![8]).toBe("Registered");
  });
});

describe("who may do what", () => {
  it("door staff can look guests up but not change the list; other workspaces see nothing", async () => {
    const e = await newEvent([]);
    await add(e.id, { email: "seen@example.test", name: "Seen" });
    expect((await call(routes.list, { id: e.id }, { cookie: doorStaff })).status).toBe(200);
    expect((await add(e.id, { email: "no@example.test", name: "No" }, doorStaff)).status).toBe(403);
    expect((await call(routes.export, { id: e.id }, { cookie: doorStaff })).status).toBe(403);
    expect((await call(routes.list, { id: e.id }, { cookie: outsider })).status).toBe(404);
    expect((await add(e.id, { email: "no@example.test", name: "No" }, outsider)).status).toBe(404);
  });
});
```

Run (in `iventis`): `npm test`. Check: `Test Files 7 passed`, `Tests 71 passed`.

## Step 10: Demo guests in the seed

The seed now gives the events the design's numbers: the summit gets 412 guests (Early bird 100/100, Standard 260/350, VIP 40/50, Speakers & guests 12/20), the design meetup 96, the supper club 42, the workshop 18, and the two past events 300 and 520. The source mix matches the dashboard (46% your page, 31% Eventbrite, 15% Luma, 8% Meetup).

It goes through the services: the six people named in the design are added with `addGuest`, everyone else with `importGuests`, one CSV per source. Names come from a seeded random generator, so every run creates the same people, and people overlap between events (342 contacts come to more than one).

**Every demo email ends in `.test`** (decision D-34). The design shows `amara@paystack.com`, but once emails are switched on (Phase 3) a seeded real-looking address could reach a real inbox. `.test` is reserved and can never receive mail.

Replace `backend/scripts/seed.ts`:

```ts
/**
 * Loads demo data into the DEVELOPMENT database, matching the people and
 * workspace shown in the frontend design (Settings → Team).
 *
 *   npm run db:seed            (in iventis or backend)
 *
 * Safe to run again: it first deletes the previous demo data (users with an
 * @demo.iventis.test email and the demo workspace), then creates it fresh.
 * It also empties the rate_limit table, so you can log in straight away.
 * Nothing else in the database is touched.
 *
 * It refuses to run when NODE_ENV is "production" or APP_URL is not localhost.
 *
 * Events: the eight events from the design's Events page (four live, two
 * drafts, two past), dated relative to today so "live" events stay upcoming.
 *
 * Guests: the design's numbers (412 for the summit, 96 for the design meetup,
 * ...), added through the same services as the API: the six people named in
 * the design one by one, everyone else through the CSV import. Every guest
 * email ends in .test, a domain that can never receive mail, so later email
 * features can't reach a real person by mistake.
 * Email demo data is added in the slice that creates those tables.
 */
import { eq, inArray, like, sql } from "drizzle-orm";
import { auth } from "../src/auth/auth.ts";
import type { RoleName } from "../src/auth/permissions.ts";
import { db, pool } from "../src/db/client.ts";
import { emailOutbox, events, invitation, rateLimit, registrations, user, workspace } from "../src/db/schema/index.ts";
import { env } from "../src/env.ts";
import type { WorkspaceContext } from "../src/api/context.ts";
import type { EventFieldsInput } from "../src/schemas/event.ts";
import { createEvent, publishEvent } from "../src/services/events.ts";
import { addGuest, importGuests } from "../src/services/guests.ts";
import type { GuestSource } from "../src/schemas/guest.ts";
import { toCsv } from "../src/lib/csv.ts";
import { utcToLocal } from "../src/shared/time.ts";

/** Every demo account uses this password. It is only ever used on your own computer. */
export const DEMO_PASSWORD = "iventis-demo-2026";
export const DEMO_DOMAIN = "demo.iventis.test"; // ".test" is reserved: it can never be a real address

const DEMO_WORKSPACE = { name: "Lagos Founders Meetup", slug: "lagos-founders-meetup", brandColor: "#0E8F62" };

const DEMO_PEOPLE: { name: string; email: string; role: RoleName }[] = [
  { name: "Amara Okafor", email: `amara@${DEMO_DOMAIN}`, role: "organiser" }, // creates the workspace
  { name: "Daniel Reyes", email: `daniel@${DEMO_DOMAIN}`, role: "organiser" },
  { name: "Chloe Martin", email: `chloe@${DEMO_DOMAIN}`, role: "editor" },
  { name: "Tunde Bakare", email: `tunde@${DEMO_DOMAIN}`, role: "door_staff" },
];

function refuseOutsideDevelopment() {
  const host = new URL(env.APP_URL).hostname;
  if (env.NODE_ENV === "production" || !["localhost", "127.0.0.1"].includes(host)) {
    throw new Error(`Seed refused: NODE_ENV=${env.NODE_ENV}, APP_URL=${env.APP_URL}. Demo data is for local development only.`);
  }
}

/** Removes the demo data from a previous run. Memberships, sessions and accounts go with their user (cascade). */
async function removeDemoData() {
  await db.delete(workspace).where(eq(workspace.slug, DEMO_WORKSPACE.slug));
  await db.delete(invitation).where(like(invitation.email, `%@${DEMO_DOMAIN}`));
  await db.delete(user).where(like(user.email, `%@${DEMO_DOMAIN}`));
  await db.delete(emailOutbox).where(like(emailOutbox.to, `%@${DEMO_DOMAIN}`));
  await db.delete(rateLimit);
}

async function createDemoData() {
  // 1. Accounts (Better Auth hashes the passwords, exactly as on the sign-up page)
  const ids = new Map<string, string>();
  for (const person of DEMO_PEOPLE) {
    const result = await auth.api.signUpEmail({
      body: { name: person.name, email: person.email, password: DEMO_PASSWORD },
    });
    ids.set(person.email, result.user.id);
  }
  // The demo addresses cannot receive email, so mark them as verified.
  await db.update(user).set({ emailVerified: true }).where(inArray(user.id, [...ids.values()]));

  // 2. The workspace, created by the first person (who becomes its organiser)
  const [owner, ...team] = DEMO_PEOPLE;
  const created = await auth.api.createOrganization({
    body: { ...DEMO_WORKSPACE, userId: ids.get(owner!.email)! },
  });
  if (!created) throw new Error("Could not create the demo workspace.");

  // 3. Everyone else joins with their role
  for (const person of team) {
    await auth.api.addMember({
      body: { userId: ids.get(person.email)!, organizationId: created.id, role: person.role },
    });
  }
  return { workspaceId: created.id, ownerId: ids.get(owner!.email)!, owner: owner! };
}

/** "YYYY-MM-DDTHH:mm" in Lagos, `days` from today at `time`. */
function day(days: number, time: string): string {
  const date = utcToLocal(new Date(Date.now() + days * 86_400_000), "Africa/Lagos").slice(0, 10);
  return `${date}T${time}`;
}

const naira = (n: number) => n * 100;

type DemoEvent = EventFieldsInput & { publish: boolean };

const BASE: EventFieldsInput = {
  timezone: "Africa/Lagos",
  currency: "NGN",
  city: "Lagos",
  registrationForm: { phone: true, company: true },
};

const DEMO_EVENTS: DemoEvent[] = [
  {
    ...BASE,
    publish: true,
    title: "Design Meetup #14",
    category: "meetup",
    format: "in_person",
    summary: "Show-and-tell from designers shipping real products in Lagos.",
    description: "Three short talks, portfolio reviews and plenty of time to meet people.",
    tags: ["design", "community"],
    startsLocal: day(9, "18:30"),
    endsLocal: day(9, "21:00"),
    venueName: "CcHub",
    city: "Yaba",
    cover: "library:meetup-audience",
    platforms: ["eventbrite", "luma", "meetup"],
    tickets: [{ name: "General", priceMinor: 0, capacity: 150 }],
    agenda: [
      { time: "18:30", title: "Doors open & networking" },
      { time: "19:00", title: "Lightning talks" },
    ],
  },
  {
    ...BASE,
    publish: true,
    title: "Lagos Product Summit 2026",
    category: "conference",
    format: "in_person",
    summary: "A day of sharp talks and real conversations with the people building African products.",
    description: "Keynotes, panels and workshops on building, launching and growing products across Africa.",
    tags: ["product", "startups"],
    startsLocal: day(17, "09:00"),
    endsLocal: day(17, "17:00"),
    venueName: "Landmark Centre",
    address: "Water Corporation Dr",
    city: "Victoria Island",
    cover: "library:keynote-screen",
    platforms: ["eventbrite", "luma", "meetup", "linkedin"],
    tickets: [
      { name: "Early bird", priceMinor: naira(15_000), capacity: 100 },
      { name: "Standard", priceMinor: naira(25_000), capacity: 350 },
      { name: "VIP", priceMinor: naira(60_000), capacity: 50 },
      { name: "Speakers & guests", priceMinor: 0, capacity: 20 },
    ],
    agenda: [
      { time: "09:00", title: "Registration & breakfast" },
      { time: "10:00", title: "Opening keynote" },
      { time: "13:00", title: "Lunch" },
      { time: "14:00", title: "Panels and workshops" },
    ],
  },
  {
    ...BASE,
    publish: true,
    title: "Founders Supper Club",
    category: "party",
    format: "in_person",
    summary: "An intimate dinner for founders. Good food, honest conversations.",
    description: "Seated dinner for 48 founders, with a short fireside chat.",
    tags: ["founders"],
    startsLocal: day(24, "19:00"),
    endsLocal: day(24, "22:00"),
    venueName: "The Wheatbaker",
    city: "Ikoyi",
    cover: "library:dinner-social",
    platforms: ["luma"],
    tickets: [{ name: "Dinner seat", priceMinor: naira(45_000), capacity: 48 }],
    agenda: [],
  },
  {
    ...BASE,
    publish: true,
    title: "UX Workshop: Research Sprints",
    category: "workshop",
    format: "online",
    summary: "Plan and run a one-week user research sprint, hands on.",
    description: "A practical, small-group workshop. Bring a product question; leave with a research plan.",
    tags: ["design", "research"],
    startsLocal: day(31, "10:00"),
    endsLocal: day(31, "13:00"),
    city: null,
    onlineUrl: "https://zoom.us/j/1234567890",
    cover: "library:workshop-loft",
    platforms: ["luma", "eventbrite"],
    tickets: [{ name: "Workshop seat", priceMinor: naira(10_000), capacity: 30 }],
    agenda: [],
  },
  {
    ...BASE,
    publish: false,
    title: "Afro Nights Live",
    category: "concert",
    format: "in_person",
    summary: "A night of live Afrobeats and highlife.",
    startsLocal: day(38, "20:00"),
    venueName: "Eko Convention Centre",
    cover: "library:festival-phones",
    platforms: ["eventbrite"],
    tickets: [],
  },
  {
    ...BASE,
    publish: false,
    title: "Product Leaders Panel",
    category: "panel",
    format: "in_person",
    startsLocal: day(65, "17:00"),
    cover: "library:panel-gallery",
    tickets: [],
  },
  {
    ...BASE,
    publish: true,
    title: "Lagos Tech Mixer",
    category: "meetup",
    format: "in_person",
    summary: "Meet builders from across the Lagos tech scene.",
    description: "Drinks, demos and good conversation.",
    startsLocal: day(-18, "18:00"),
    endsLocal: day(-18, "22:00"),
    venueName: "Muson Centre",
    cover: "library:hall-crowd",
    platforms: ["eventbrite", "meetup"],
    tickets: [{ name: "Free entry", priceMinor: 0, capacity: 380 }],
  },
  {
    ...BASE,
    publish: true,
    title: "Community Awards Night",
    category: "party",
    format: "in_person",
    summary: "Celebrating the people who make the community work.",
    description: "Awards, dinner and dancing.",
    startsLocal: day(-42, "18:00"),
    endsLocal: day(-42, "23:00"),
    venueName: "Eko Hotel",
    cover: "library:confetti",
    platforms: ["eventbrite"],
    tickets: [{ name: "Guest", priceMinor: naira(20_000), capacity: 640 }],
  },
];

async function createDemoEvents(seed: Awaited<ReturnType<typeof createDemoData>>) {
  // The same context the API would build for Amara, so events go through the normal service rules.
  const ctx: WorkspaceContext = {
    requestId: "seed",
    user: { id: seed.ownerId, email: seed.owner.email, name: seed.owner.name, image: null },
    sessionId: "seed",
    activeWorkspaceId: seed.workspaceId,
    workspace: { id: seed.workspaceId, roles: ["organiser"] },
  };
  const created = new Map<string, Awaited<ReturnType<typeof createEvent>>>();
  for (const { publish, ...input } of DEMO_EVENTS) {
    const event = await createEvent(ctx, input);
    if (publish) await publishEvent(ctx, event.id);
    created.set(event.title, event);
  }
  return { ctx, created };
}

// ---------------------------------------------------------------- guests

/** A small seeded random generator (mulberry32), so every seed run makes the same people. */
function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const FIRST = ["Adaeze", "Bola", "Chidi", "Damilola", "Emeka", "Funmi", "Gbenga", "Halima", "Ifeoma", "Jide", "Kemi", "Lanre", "Musa", "Ngozi", "Obinna", "Precious", "Rotimi", "Sade", "Tolu", "Uche", "Wale", "Yemi", "Zainab", "Kofi", "Ama", "Wanjiru", "Otieno", "Thandi", "Sipho", "Fatou", "Moussa", "Leila", "Omar", "Sarah", "James", "Grace", "David", "Mary", "Peter", "Ruth"];
const LAST = ["Adeyemi", "Balogun", "Chukwu", "Danjuma", "Eze", "Fashola", "Garba", "Hassan", "Ibrahim", "Johnson", "Kalu", "Lawal", "Mohammed", "Nwosu", "Obi", "Okeke", "Olawale", "Onyeka", "Salami", "Tijani", "Udoh", "Yusuf", "Mensah", "Asante", "Kamau", "Ndlovu", "Diallo", "Traore", "Mwangi", "Owusu"];
const COMPANIES = ["Paystack", "Flutterwave", "Andela", "Kuda", "Moniepoint", "Piggyvest", "Interswitch", "Cowrywise", "Konga", "Jumia", "Studio Nine", "Bloom Design", "Helium Health", "54gene", ""];

/** A pool of 900 made-up people; events pick from it, so some people come to several events. */
const POOL = (() => {
  const rnd = random(2026);
  const people: { name: string; email: string; company: string }[] = [];
  for (let i = 0; people.length < 900; i++) {
    const first = FIRST[Math.floor(rnd() * FIRST.length)]!;
    const last = LAST[Math.floor(rnd() * LAST.length)]!;
    people.push({
      name: `${first} ${last}`,
      email: `${first}.${last}.${i}@guests.demo.iventis.test`.toLowerCase(),
      company: COMPANIES[Math.floor(rnd() * COMPANIES.length)]!,
    });
  }
  return people;
})();

/** The six guests the design shows by name in the summit's guest table. */
const NAMED_GUESTS: { name: string; email: string; company: string; ticket: string; source: GuestSource }[] = [
  { name: "Amara Okafor", email: "amara.okafor@guests.demo.iventis.test", company: "Paystack", ticket: "VIP", source: "eventbrite" },
  { name: "Daniel Reyes", email: "daniel.reyes@guests.demo.iventis.test", company: "Flutterwave", ticket: "Standard", source: "page" },
  { name: "Chloe Martin", email: "chloe.martin@guests.demo.iventis.test", company: "Studio Nine", ticket: "Early bird", source: "luma" },
  { name: "Tunde Bakare", email: "tunde.bakare@guests.demo.iventis.test", company: "", ticket: "Standard", source: "meetup" },
  { name: "Marco Bianchi", email: "marco.bianchi@guests.demo.iventis.test", company: "Paystack", ticket: "Speakers & guests", source: "manual" },
  { name: "Siobhan Kelly", email: "siobhan.kelly@guests.demo.iventis.test", company: "", ticket: "Standard", source: "linkedin" },
];

/** How many guests each event gets, per ticket type, and where they came from. */
const GUEST_PLAN: Record<string, { tickets: Record<string, number>; offset: number }> = {
  "Lagos Product Summit 2026": { tickets: { "Early bird": 100, Standard: 260, VIP: 40, "Speakers & guests": 12 }, offset: 0 },
  "Design Meetup #14": { tickets: { General: 96 }, offset: 380 },
  "Founders Supper Club": { tickets: { "Dinner seat": 42 }, offset: 120 },
  "UX Workshop: Research Sprints": { tickets: { "Workshop seat": 18 }, offset: 470 },
  "Lagos Tech Mixer": { tickets: { "Free entry": 300 }, offset: 200 },
  "Community Awards Night": { tickets: { Guest: 520 }, offset: 340 },
};

/** Share of sign-ups per source, as on the dashboard ("Where sign-ups come from"). */
const SOURCE_MIX: [GuestSource, number][] = [["page", 0.46], ["eventbrite", 0.31], ["luma", 0.15], ["meetup", 0.08]];

/**
 * Guests who signed up on the organiser's own page. That page arrives in a
 * later phase and the API doesn't let organisers set "page" themselves, so the
 * seed adds them another way and then changes the source here.
 */
async function markFromPage(where: ReturnType<typeof sql>) {
  await db.update(registrations).set({ source: "page" }).where(where);
}

async function createDemoGuests(ctx: WorkspaceContext, created: Map<string, Awaited<ReturnType<typeof createEvent>>>) {
  let total = 0;
  for (const [title, plan] of Object.entries(GUEST_PLAN)) {
    const event = created.get(title)!;
    const rows: { person: (typeof POOL)[number]; ticket: string }[] = [];
    const named = title === "Lagos Product Summit 2026" ? NAMED_GUESTS : [];
    let next = plan.offset;
    for (const [ticket, n] of Object.entries(plan.tickets)) {
      const own = named.filter((g) => g.ticket === ticket).length;
      for (let i = 0; i < n - own; i++) rows.push({ person: POOL[next++ % POOL.length]!, ticket });
    }

    // The named guests first, one by one (like "Add guest" in the app).
    for (const g of named) {
      const guest = await addGuest(ctx, event.id, {
        email: g.email,
        name: g.name,
        company: g.company || null,
        ticketTypeId: event.tickets.find((t) => t.name === g.ticket)!.id,
        source: g.source === "page" ? "manual" : g.source,
      });
      if (g.source === "page") await markFromPage(sql`${registrations.id} = ${guest.id}`);
    }

    // Everyone else through the CSV import, one file per source.
    let start = 0;
    for (const [i, [source, share]] of SOURCE_MIX.entries()) {
      const end = i === SOURCE_MIX.length - 1 ? rows.length : start + Math.round(rows.length * share);
      const part = rows.slice(start, end);
      start = end;
      if (part.length === 0) continue;
      const csv = toCsv([["Name", "Email", "Company", "Ticket"], ...part.map((r) => [r.person.name, r.person.email, r.person.company, r.ticket])]);
      await importGuests(ctx, event.id, { csv, source: source === "page" ? "import" : source, dryRun: false });
      if (source === "page") {
        await markFromPage(sql`${registrations.eventId} = ${event.id} and ${registrations.source} = 'import'`);
      }
    }
    total += rows.length + named.length;
  }

  // Spread registration times over the four weeks before each event (or before today).
  await db.execute(sql`
    update ${registrations} r
    set created_at = least(now(), coalesce(e.starts_at, now())) - (random() * interval '28 days') - interval '1 hour'
    from ${events} e
    where e.id = r.event_id and e.workspace_id = ${ctx.workspace.id}
  `);
  return total;
}

async function main() {
  refuseOutsideDevelopment();
  console.log(`Seeding ${new URL(env.DATABASE_URL).pathname.slice(1)} ...`);
  await removeDemoData();
  const seed = await createDemoData();
  const { ctx, created } = await createDemoEvents(seed);
  const guestCount = await createDemoGuests(ctx, created);

  console.log(
    `\nDemo workspace "${DEMO_WORKSPACE.name}" (${seed.workspaceId}) with ${created.size} events and ${guestCount} guests`,
  );
  console.table(DEMO_PEOPLE.map((p) => ({ name: p.name, email: p.email, role: p.role })));
  console.log(`Password for every demo account: ${DEMO_PASSWORD}`);
  console.log(`Log in at ${env.APP_URL}/login`);
}

main()
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
```

Run (in `iventis`): `npm run db:seed`. Check: `... with 8 events and 1388 guests`.

## Step 11: Frontend files touched in this slice (for reference)

- `frontend/src/lib/api.ts`: `api()` for browser calls; `ApiError` with `fieldErrors` for forms
- `frontend/src/components/app/guests.tsx`: guest table, search, filter, Show more, Export, Add guests drawer
- `frontend/src/app/(app)/events/[id]/page.tsx`: loads the first 25 guests, per-source counts and the viewer's guest permissions; real revenue
- `frontend/src/components/app/EventBuilder.tsx`: uses `apiError()` from `lib/api.ts`

## Verify the whole guide
- [ ] `npm run typecheck`, `npm run lint` and `npm test` (71 tests) pass
- [ ] `npm run db:seed` ends with `... with 8 events and 1388 guests`
- [ ] The summit's page shows 412 / 520 registered, ₦10,400,000 revenue, "Early bird 100 / 100 SOLD OUT", and listings Your page 188, Eventbrite 127, Luma 62, Meetup 33
- [ ] Searching "chloe" shows one guest; the LinkedIn filter shows one; Eventbrite shows "25 of 127" and Show more makes it 50
- [ ] Add guests → One person with empty fields shows an error under name and email; a valid guest is added and the count goes up; the same email again says "already on the guest list"
- [ ] Add guests → Import a file: a file with a bad row shows the preview with the reason; Import adds only the good rows
- [ ] Export downloads `lagos-product-summit-2026-guests-YYYY-MM-DD.csv` that opens in Excel with correct accents
- [ ] Logged in as `tunde@demo.iventis.test` (door staff): the guest list shows, but no Add guests or Export button
- [ ] Your push's GitHub Actions run is green

## Troubleshooting
- **`422 sold_out` on import:** the file has more rows for a ticket type than places left. Raise the quantity in the builder, pick another ticket for rows without one, or split the file.
- **`422 no_email_column`:** no header matched; rename the column to `Email`. The error's `details.headers` lists what we found.
- **A duplicate contact appears with different capitals:** emails must be lower-cased before they reach the database; check that the input went through `normaliseEmail()` or the schema's `.toLowerCase()`.
- **`ON CONFLICT DO UPDATE command cannot affect row a second time`:** the same email twice in one insert statement. `importGuests` removes repeats before inserting; keep that check if you change it.
- **The builder shows "… has guests, so it can't be removed":** expected (Step 6). Cancel or move those guests first.
- **Export opens in Excel with broken accents:** the byte-order mark was lost; `toCsv()` must start its output with `\uFEFF`.

## Versions used
- Same as guide 07. No new packages.
