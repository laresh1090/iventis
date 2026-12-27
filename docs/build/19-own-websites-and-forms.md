# 19. Registrations from the organiser's own website or form (no code)

**Goal:** many organisers already take registrations somewhere of their own: a form on their website, a Google Form, Jotform, Typeform, Tally, WPForms. This guide brings those people into the event's guest list in Iventis, so everyone is in one place, **without the organiser writing any code**. Two ways:

1. **A list on a page** (the extension). The organiser opens the page where their registrations already show: their website's admin list, or the Google Sheet their Google Form fills. They click the list once. The extension works out the rows and columns, guesses which column is the email, the name, the phone, and shows its guess on a white card with a preview. The organiser confirms. The people join the guest list, and Iventis remembers the page: later the organiser presses **Bring in again**, or simply opens the page, and new people come in.
2. **A form link** (the web app). On the event page the organiser presses **Make a form link** and gets a private address. They paste it into their form tool's webhook setting (each tool's steps are shown). From then on every new registration comes in by itself, as it happens.

People from either way go through **exactly the same steps** as people read back from a platform in guide 17: they become contacts (matched by email), attending people join the guest list (source "Your own form"), nobody is added twice, and their answers are kept.

**Time:** about 5–6 hours.

**Before you start:**
- Guides 15, 16 and 17 are done: the extension builds, it can read guests back from the practice platform.
- Postgres is running and `npm run db:migrate --workspace backend` works.
- You can load the extension in Chrome (guide 16, Part J).

Decision for this guide: **D-73** in `DECISIONS.md`.

## How it fits together

```
 A. A LIST ON A PAGE (extension)                          B. A FORM LINK (form tool → Iventis)
 ─────────────────────────────────                        ─────────────────────────────────────
 Side panel "Read a list on a page"                       Event page "Make a form link"
   or toolbar popup "Bring people from this page"           POST /events/{id}/own-sources {kind:"inbox"}
        │ own:pick                                          → https://app/api/v1/inbox/<secret>
        ▼                                                         │ organiser pastes it in Typeform…
 service worker (background/own.ts)                               ▼
   puts own.js into the page ("pick" mode)                 form tool POSTs each registration
        ▼                                                  POST /api/v1/inbox/<secret>  (no login)
 own.js: click the list → engine/own-list.ts learnList     readDelivery: JSON / urlencoded / multipart
   → guessColumns (@iventis/site-pack own-list.ts)         peopleFromDelivery (lib/form-payload.ts)
   → white card: confirm columns, preview                    Typeform / Tally / Jotform / labels+values
   → readRows/readTable (engine/read.ts) → toAttendees            │
        │ own:save                                                 │
        ▼                                                          │
 POST /extension/events/{id}/own-sources {name,url,reader}         │
 POST /extension/events/{id}/own-sources/{sid}/people              │
        └──────────────────────┬───────────────────────────────────┘
                               ▼
            backend/src/services/attendees.ts  applyBookings()
            contacts → guest list (source own_form) → cancellations → platform_attendees
                               (own_source_id instead of listing_id)

 Later: "Bring in again" (own:read) or the organiser opens the page (tabs.onUpdated)
        → own.js in "read" mode → same reader → own:result → .../people
```

Words used in this guide:
- **Own source:** one of the organiser's own websites or forms connected to one event. Two kinds: **page** and **inbox** (the form link). Table `own_sources`.
- **Teaching a list:** the first time, when the organiser clicks their list and confirms the columns.
- **OwnList:** what was learned when teaching: for a page, a CSS selector for the rows and one "cell" per column; for a Google Sheet, its CSV address and the exact column headings.
- **Delivery:** one POST from a form tool to a form link.
- **Webhook:** a setting in a form tool: "send each new submission to this address".

The rules that shaped it:
- The organiser never writes code, never copies an API key, never maps fields in a technical screen. The extension guesses; they only correct.
- Iventis only **reads** the organiser's page. It never changes it. The click that picks the list is caught so the page doesn't react to it.
- Nobody is taken off the guest list because they are missing from a page (the page may be filtered or paged). Only a status column saying "cancelled" can do that.
- A form link is a secret. Only its hash is used for lookup; the secret itself is stored encrypted so the organiser can copy it again.
- One set of guest-list rules for everything that comes from outside Iventis: the platform read-back code from guide 17 is reused, not copied.

---

## Part A: the database

People from an own source are stored in the same table as people read back from platforms (`platform_attendees`, guide 17), so the event page and the guest-list rules work for both. A booking now belongs either to a **listing** (a platform) or to an **own source**, never both.

### A1. The schema

Open `backend/src/db/schema/extension.ts` and make these changes (the full file is below so you can compare):

1. At the top, import `sql` from `drizzle-orm` and add `check` to the `drizzle-orm/pg-core` import. Import the `OwnList` type from `@iventis/site-pack` (you write it in Part B; type-only imports are fine before the file exists only if you do Part B first, so do Part B1 before running the type check).
2. Add the `ownSources` table **before** `platformAttendees` (it is referenced by it).
3. In `platformAttendees`:
   - `listingId` loses `.notNull()` (people from an own source have no listing);
   - add `ownSourceId` referencing `ownSources.id`, `onDelete: "cascade"` (removing a source removes its records; the guests stay, see Part D);
   - add a unique index on `(ownSourceId, ref)` next to the one on `(listingId, ref)`;
   - add a check that exactly one of the two is set.
4. Add both tables to the comment at the top of the file.

```ts
// backend/src/db/schema/extension.ts
/**
 * The browser extension and listings on other event platforms (Phase 2).
 *
 *   extension_tokens      one row per browser connected to Iventis. The extension
 *                         sends the token as "Authorization: Bearer <token>"; we
 *                         keep only its SHA-256 hash, so a database copy can't be
 *                         used to act as anyone. A token belongs to one user in
 *                         one workspace, and can be revoked ("Disconnect").
 *   site_packs            the published site pack of each platform (Eventbrite...),
 *                         loaded from backend/site-packs/*.json by `npm run packs:sync`
 *                         and served to the extension as data (D-63).
 *   listings              one event on one platform: its status, its address there,
 *                         and the last fill report.
 *   listing_activity      what happened to listings, newest first on the Sync page
 *                         ("Filled 9 boxes on Eventbrite", "Published", ...).
 *   extension_recordings  recordings of platforms' create-event forms, uploaded by
 *                         the recorder, used to make new site packs.
 *   platform_attendees    the people who booked on a platform, read back by the
 *                         extension from the platform's attendee list (two-way,
 *                         D-72). One row per person per listing, as the platform
 *                         last showed them; each is also a contact, and while
 *                         attending, a guest (registrations.source = the platform).
 *                         Also the people from an organiser's own website or
 *                         form (own_source_id set instead of listing_id).
 *   own_sources           registrations the organiser already takes on their own
 *                         website or form, brought in without code (D-73): a list
 *                         on one of their pages the extension learned to read
 *                         (kind "page"), or a private link their form tool sends
 *                         each new registration to (kind "inbox").
 *
 * Listing status:
 *   filling   the extension opened the platform's form and is filling it; the organiser hasn't published yet
 *   live      published on the platform; `url` is the public listing
 *   failed    the organiser stopped, or the form had changed too much to fill (drift)
 */
import type { FillReport, OwnList, Recording, SitePack } from "@iventis/site-pack";
import { sql } from "drizzle-orm";
import { boolean, check, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import { user, workspace } from "./auth.ts";
import { events } from "./events.ts";
import { contacts, registrations } from "./guests.ts";

const timestamps = {
  createdAt: timestamp({ withTimezone: true, precision: 3 }).notNull().defaultNow(),
  updatedAt: timestamp({ withTimezone: true, precision: 3 })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
};

export const extensionTokens = pgTable(
  "extension_tokens",
  {
    id: text().primaryKey(), // ext_...
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    workspaceId: text()
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    // Which browser, as the organiser will recognise it: "Chrome on Windows"
    label: text().notNull(),
    tokenHash: text().notNull(), // sha256 of the token, hex
    lastUsedAt: timestamp({ withTimezone: true, precision: 3 }),
    revokedAt: timestamp({ withTimezone: true, precision: 3 }),
    ...timestamps,
  },
  (t) => [uniqueIndex("extension_tokens_hash_idx").on(t.tokenHash), index("extension_tokens_user_idx").on(t.userId, t.workspaceId)],
);

export const sitePacks = pgTable("site_packs", {
  id: text().primaryKey(), // the platform id: "eventbrite"
  name: text().notNull(),
  version: text().notNull(),
  status: text().notNull(), // published | retired (drafts are never stored here)
  internal: boolean().notNull().default(false), // served only outside production (the practice platform)
  pack: jsonb().$type<SitePack>().notNull(),
  ...timestamps,
});

export const listings = pgTable(
  "listings",
  {
    id: text().primaryKey(), // lst_...
    workspaceId: text()
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    eventId: text()
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    platform: text().notNull(), // a site pack id
    status: text().notNull(), // filling | live | failed
    url: text(), // the public listing on the platform
    externalId: text(), // the platform's own id for the event
    packVersion: text(),
    // The last page's fill report, so the Sync page can show what needed checking
    lastReport: jsonb().$type<FillReport>(),
    lastError: text(),
    publishedAt: timestamp({ withTimezone: true, precision: 3 }),
    // When the extension last read the platform's attendee list ("Bring in guests")
    attendeesReadAt: timestamp({ withTimezone: true, precision: 3 }),
    updatedBy: text().references(() => user.id, { onDelete: "set null" }),
    ...timestamps,
  },
  (t) => [uniqueIndex("listings_event_platform_idx").on(t.eventId, t.platform), index("listings_workspace_updated_idx").on(t.workspaceId, t.updatedAt)],
);

export const listingActivity = pgTable(
  "listing_activity",
  {
    id: text().primaryKey(), // lac_...
    workspaceId: text()
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    listingId: text()
      .notNull()
      .references(() => listings.id, { onDelete: "cascade" }),
    eventId: text()
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    platform: text().notNull(),
    // started | filled | drift_blocked | published | failed
    kind: text().notNull(),
    // One line for people: "Filled 9 boxes on Basic info, 2 to check"
    message: text().notNull(),
    actorId: text().references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp({ withTimezone: true, precision: 3 }).notNull().defaultNow(),
  },
  (t) => [index("listing_activity_workspace_idx").on(t.workspaceId, t.createdAt), index("listing_activity_listing_idx").on(t.listingId, t.createdAt)],
);

export const extensionRecordings = pgTable(
  "extension_recordings",
  {
    id: text().primaryKey(), // rec_...
    workspaceId: text()
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    userId: text().references(() => user.id, { onDelete: "set null" }),
    host: text().notNull(),
    pageCount: integer().notNull(),
    recording: jsonb().$type<Recording>().notNull(),
    createdAt: timestamp({ withTimezone: true, precision: 3 }).notNull().defaultNow(),
  },
  (t) => [index("extension_recordings_host_idx").on(t.host, t.createdAt)],
);

export const ownSources = pgTable(
  "own_sources",
  {
    id: text().primaryKey(), // own_...
    workspaceId: text()
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    eventId: text()
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    // page: a list on one of the organiser's pages, read by the extension | inbox: a link their form tool sends to
    kind: text().notNull(),
    // What the organiser calls it: "lagosdesignweek.com", "Typeform"
    name: text().notNull(),
    // page: the address of the list
    url: text(),
    // page: how to read the list (rows and columns the organiser confirmed)
    reader: jsonb().$type<OwnList>(),
    // inbox: sha256 of the link's secret part (looked up on every delivery) ...
    tokenHash: text(),
    // ... and the secret itself, encrypted (lib/secrets.ts), so the link can be shown and copied again
    tokenEnc: text(),
    // When people last came in (a read, or a delivery to the inbox)
    lastReceivedAt: timestamp({ withTimezone: true, precision: 3 }),
    // Why the last delivery or read was refused ("No email address in what the form sent"); null when it worked
    lastError: text(),
    createdBy: text().references(() => user.id, { onDelete: "set null" }),
    ...timestamps,
  },
  (t) => [index("own_sources_event_idx").on(t.eventId), uniqueIndex("own_sources_token_idx").on(t.tokenHash)],
);

export const platformAttendees = pgTable(
  "platform_attendees",
  {
    id: text().primaryKey(), // pat_...
    workspaceId: text()
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    // The listing they booked on; null for people from the organiser's own website or form (ownSourceId)
    listingId: text().references(() => listings.id, { onDelete: "cascade" }),
    ownSourceId: text().references(() => ownSources.id, { onDelete: "cascade" }),
    eventId: text()
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    // The platform (a site pack id), or "own_form" for the organiser's own website or form
    platform: text().notNull(),
    // The platform's id for this attendee, or "<order>:<email>", or the email (see @iventis/site-pack attendees.ts)
    ref: text().notNull(),
    contactId: text()
      .notNull()
      .references(() => contacts.id, { onDelete: "cascade" }),
    // The guest this booking made (or matched). Null when they were never attending, or the guest was deleted.
    registrationId: text().references(() => registrations.id, { onDelete: "set null" }),
    email: text().notNull(),
    name: text().notNull(),
    phone: text(),
    ticketName: text(),
    // attending | cancelled | refunded (as the platform last showed it)
    status: text().notNull(),
    amountPaidMinor: integer(),
    currency: text(),
    orderedAt: timestamp({ withTimezone: true, precision: 3 }),
    // The organiser's own questions on the platform: { "Company": "Paystack" }
    answers: jsonb().$type<Record<string, string>>().notNull().default({}),
    firstSeenAt: timestamp({ withTimezone: true, precision: 3 }).notNull().defaultNow(),
    lastSeenAt: timestamp({ withTimezone: true, precision: 3 }).notNull().defaultNow(),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("platform_attendees_listing_ref_idx").on(t.listingId, t.ref),
    uniqueIndex("platform_attendees_own_source_ref_idx").on(t.ownSourceId, t.ref),
    // A booking belongs to one listing or to one own source, never both or neither.
    check("platform_attendees_one_owner", sql`(${t.listingId} is null) <> (${t.ownSourceId} is null)`),
    index("platform_attendees_event_idx").on(t.eventId, t.platform, t.status),
    index("platform_attendees_registration_idx").on(t.registrationId),
    index("platform_attendees_contact_idx").on(t.contactId),
  ],
);
```

Why a unique index on `(own_source_id, ref)`: when the same registration is read twice, the second read **updates** the first row instead of adding one (`onConflictDoUpdate`, Part D). Postgres treats `NULL`s as different from each other in a unique index, so rows from own sources never clash on the listing index, and rows from listings never clash on the own-source index.

Add `"own"` to the id prefixes in `backend/src/lib/id.ts`:

```ts
export type IdPrefix = "evt" | "tkt" | "agd" | "spk" | "con" | "reg" | "scn" | "fil" | "ord" | "ext" | "lst" | "lac" | "rec" | "pat" | "own";
```

`EventRow` in `backend/src/services/events.ts` must be exported (Part D uses it):

```ts
export type EventRow = typeof events.$inferSelect;
```

### A2. The migration

```bash
cd backend
npx drizzle-kit generate --name own_sources
npx drizzle-kit migrate
```

drizzle-kit writes `backend/src/db/migrations/0010_own_sources.sql`. Check it looks like this:

```sql
-- backend/src/db/migrations/0010_own_sources.sql
CREATE TABLE "own_sources" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"event_id" text NOT NULL,
	"kind" text NOT NULL,
	"name" text NOT NULL,
	"url" text,
	"reader" jsonb,
	"token_hash" text,
	"token_enc" text,
	"last_received_at" timestamp (3) with time zone,
	"last_error" text,
	"created_by" text,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "platform_attendees" ALTER COLUMN "listing_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "platform_attendees" ADD COLUMN "own_source_id" text;--> statement-breakpoint
ALTER TABLE "own_sources" ADD CONSTRAINT "own_sources_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "own_sources" ADD CONSTRAINT "own_sources_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "own_sources" ADD CONSTRAINT "own_sources_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "own_sources_event_idx" ON "own_sources" USING btree ("event_id");--> statement-breakpoint
CREATE UNIQUE INDEX "own_sources_token_idx" ON "own_sources" USING btree ("token_hash");--> statement-breakpoint
ALTER TABLE "platform_attendees" ADD CONSTRAINT "platform_attendees_own_source_id_own_sources_id_fk" FOREIGN KEY ("own_source_id") REFERENCES "public"."own_sources"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "platform_attendees_own_source_ref_idx" ON "platform_attendees" USING btree ("own_source_id","ref");--> statement-breakpoint
ALTER TABLE "platform_attendees" ADD CONSTRAINT "platform_attendees_one_owner" CHECK (("platform_attendees"."listing_id" is null) <> ("platform_attendees"."own_source_id" is null));
```

If it differs, your schema differs: fix the schema, delete the generated `0010_*` file and its snapshot in `migrations/meta`, remove the last entry from `meta/_journal.json`, and generate again.

### A3. A new guest source

Guests from own sources need a source label. In `backend/src/schemas/guest.ts` add `own_form` to `GUEST_SOURCES`, right after `page`:

```ts
export const GUEST_SOURCES = {
  page: "Your page",
  // The organiser's own website or form, brought in by the extension or the form link (D-73)
  own_form: "Your own form",
  eventbrite: "Eventbrite",
  ...
```

and exclude it from `platformSource()` (it is not a platform):

```ts
return Object.hasOwn(GUEST_SOURCES, platform) && !["page", "own_form", "manual", "import", "walk_in"].includes(platform) ? (platform as GuestSource) : null;
```

Every `Record<GuestSource, …>` in the app now needs an `own_form` entry, or TypeScript stops you:
- `frontend/src/components/app/people-ui.tsx` `SOURCE_PILL`: `own_form: "bg-brand-50 text-brand-700",`
- `frontend/src/app/(app)/dashboard/page.tsx` `SOURCE_ICON`: `own_form: <i className="fa-regular fa-inbox w-4 text-ink-500" />,`
- `frontend/src/components/app/guests.tsx`: add `"own_form"` after `"page"` in `FILTER_SOURCES`, so the guest list can be filtered by it.
- `backend/scripts/seed.ts`: the seed's own source type becomes `type GuestSource = Exclude<AnySource, "practice" | "own_form">;` (the demo data doesn't use it).

---

## Part B: the shared format (`@iventis/site-pack`)

What the extension learns on a page must be understood by the extension (to read it again) and by the API (to check it). So, like site packs, it lives in the shared package. Two files, because the extension must not bundle zod:

- `own-list.ts`: types and pure functions, **no zod, no DOM** (the extension imports it);
- `own-list-schema.ts`: the zod check the API uses.

### B1. `packages/site-pack/src/own-list.ts`

```ts
// packages/site-pack/src/own-list.ts
/**
 * Registrations an organiser already takes on their own website or form
 * (no code, D-73): the list Iventis learns to read there.
 *
 * The organiser opens the page where their registrations show (their
 * website's admin page, a Google Sheet their form fills...) and clicks the
 * list once. The extension works out the rows and columns, guesses which
 * column is the email, the name, the phone (guessColumns below), shows its
 * guess, and the organiser confirms or changes it. What it learned is saved
 * as an OwnList and read again later the same way, without asking.
 *
 *   table   a list in the page itself (an HTML table, or repeated blocks):
 *           a selector for the rows and one cell per column, exactly the
 *           shape a site pack's attendee table uses, so the same reader
 *           (extension/src/engine/read.ts, readTable) reads it
 *   sheet   a Google Sheet. Its page is drawn on a canvas, so nothing can be
 *           read from it; its CSV export is read instead, with the
 *           organiser's own Google sign-in
 *
 * Pure: no zod and no DOM (the extension bundles this). The API's check of
 * the same shape is in own-list-schema.ts.
 */
import type { AttendeeField, Cell, Find } from "./schema.ts";

export type OwnTable = {
  kind: "table";
  /** CSS selector matching each person's row (header rows left out). */
  row: string;
  cells: Partial<Record<AttendeeField, Cell>>;
  /** The other columns, kept as the person's answers under their heading. */
  answers?: Array<{ label: string; cell: Cell }>;
  /** The list's "Next page" control, when it has more pages. */
  next?: Find;
  maxPages?: number;
};

export type OwnSheet = {
  kind: "sheet";
  /** https://docs.google.com/spreadsheets/d/<id>/export?format=csv&gid=<gid> */
  csvUrl: string;
  /** Regex on the column heading for each field (exact headings, as the organiser confirmed them). */
  columns: Partial<Record<AttendeeField, string>>;
  /** Columns that are not kept as answers. */
  ignore?: string[];
};

export type OwnList = OwnTable | OwnSheet;

/** Fields the organiser can point a column at, in the order the confirm card shows them. */
export const OWN_FIELDS = ["email", "name", "firstName", "lastName", "phone", "ticket", "orderedAt", "status", "ref"] as const satisfies readonly AttendeeField[];
export type OwnField = (typeof OWN_FIELDS)[number];

export const OWN_FIELD_LABELS: Record<OwnField, string> = {
  email: "Email",
  name: "Full name",
  firstName: "First name",
  lastName: "Last name",
  phone: "Phone",
  ticket: "Ticket",
  orderedAt: "Registered on",
  status: "Status",
  ref: "Registration number",
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** An address somewhere in the text ("Email: ada@obi.ng"): the page reader takes the address out of such a cell. */
const HAS_EMAIL = /[^\s@:;,<>()"']+@[^\s@]+\.[a-z]{2,}/i;
const PHONE_RE = /^\+?[\d\s().-]{7,20}$/;

/** Headings that name each field, tried in order (case ignored). */
const HEADINGS: Record<OwnField, RegExp> = {
  email: /e-?mail/i,
  firstName: /^(first|given|fore)[\s_-]*name$|^first$/i,
  lastName: /^(last|sur|family)[\s_-]*name$|^surname$|^last$/i,
  name: /^((your|full|attendee|guest|participant|registrant|delegate)[\s_-]*)?names?$|^(name of|full name)/i,
  phone: /phone|mobile|whats\s*app|\btel\b|telephone|contact number|gsm/i,
  ticket: /^ticket|ticket[\s_-]*(type|class|category)|^package$|^tier$|^pass$/i,
  orderedAt: /^(timestamp|date|submitted|registered|created|signed up)|(date|time)[\s_-]*(of\s+)?(registration|submission|sign[\s-]*up)|submitted[\s_-]*(at|on)|registered[\s_-]*(at|on)|created[\s_-]*(at|on)/i,
  status: /^(registration[\s_-]*)?status$/i,
  ref: /^(id|ref|reference|registration[\s_-]*(id|number|no\.?|#)|ticket[\s_-]*(id|number|no\.?|#)|submission[\s_-]*id|entry[\s_-]*id)$/i,
};

/** Headings that mention a name but are not the person's name. */
const NOT_A_PERSON = /company|business|organi[sz]ation|employer|event|user\s*name|username|ticket|school|church|brand|team|file|emergency|next of kin|referr/i;

const share = (values: string[], test: (v: string) => boolean) => {
  const filled = values.filter((v) => v.trim());
  return filled.length ? filled.filter((v) => test(v.trim())).length / filled.length : 0;
};

/**
 * Which column holds which field, from the headings (when there are any)
 * and what the values look like. `headings[i]` may be "" (a list without
 * headings). Returns column indexes; a field is left out when no column
 * fits. Each column is used once.
 */
export function guessColumns(headings: string[], rows: string[][]): Partial<Record<OwnField, number>> {
  const n = Math.max(headings.length, ...rows.map((r) => r.length), 0);
  const column = (i: number) => rows.map((r) => r[i] ?? "");
  const used = new Set<number>();
  const out: Partial<Record<OwnField, number>> = {};
  const take = (field: OwnField, i: number) => {
    out[field] = i;
    used.add(i);
  };
  const free = () => Array.from({ length: n }, (_, i) => i).filter((i) => !used.has(i));
  const head = (i: number) => (headings[i] ?? "").trim();

  // Email: the column whose values are email addresses (a heading alone isn't enough: "Email consent").
  // Cells that are just an address first; then cells with an address in them.
  const emailCols = free().filter((i) => share(column(i), (v) => EMAIL_RE.test(v)) >= 0.6);
  const looseCols = free().filter((i) => share(column(i), (v) => HAS_EMAIL.test(v)) >= 0.6);
  const email = emailCols.find((i) => HEADINGS.email.test(head(i))) ?? emailCols[0] ?? looseCols.find((i) => HEADINGS.email.test(head(i))) ?? looseCols[0];
  if (email !== undefined) take("email", email);

  // By heading, in an order that settles "First name" before "Name".
  for (const field of ["firstName", "lastName", "name", "phone", "ticket", "orderedAt", "status", "ref"] as const) {
    const i = free().find((c) => {
      const h = head(c);
      if (!h || !HEADINGS[field].test(h)) return false;
      if (field === "name" && NOT_A_PERSON.test(h)) return false;
      return true;
    });
    if (i !== undefined) take(field, i);
  }
  // A heading with "name" in it, when nothing better was found ("Name of attendee", "Participant's name").
  if (out.name === undefined && out.firstName === undefined) {
    const i = free().find((c) => /name/i.test(head(c)) && !NOT_A_PERSON.test(head(c)));
    if (i !== undefined) take("name", i);
  }

  // No headings to go by: what the values look like.
  if (out.phone === undefined) {
    const i = free().find((c) => share(column(c), (v) => PHONE_RE.test(v) && v.replace(/\D/g, "").length >= 7) >= 0.8);
    if (i !== undefined) take("phone", i);
  }
  if (out.name === undefined && out.firstName === undefined) {
    const looksLikeName = (v: string) => /^[\p{L}'’.-]+(\s+[\p{L}'’.-]+){1,3}$/u.test(v);
    const i = free().find((c) => share(column(c), looksLikeName) >= 0.7);
    if (i !== undefined) take("name", i);
  }
  return out;
}

/** A label for a column with no heading: "Column 3". */
export const columnLabel = (headings: string[], i: number) => (headings[i] ?? "").trim() || `Column ${i + 1}`;

/**
 * The CSV address of the Google Sheet tab open at `href`, or null when it
 * isn't a Google Sheet. The tab is the #gid= (or ?gid=) of the address; the
 * first tab when there is none.
 */
export function sheetCsvUrl(href: string): string | null {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  if (url.hostname !== "docs.google.com") return null;
  const id = /^\/spreadsheets\/d\/([\w-]{20,})/.exec(url.pathname)?.[1];
  if (!id) return null;
  const gid = /(?:^|[#&?])gid=(\d+)/.exec(url.hash)?.[1] ?? url.searchParams.get("gid") ?? "0";
  return `https://docs.google.com/spreadsheets/d/${id}/export?format=csv&gid=${gid}`;
}

/** "^Email address$" for a heading, so a saved sheet finds the same column again. */
export const exactHeading = (heading: string) => `^${heading.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`;
```

How `guessColumns` decides, in order:
1. **Email:** a column where at least 60% of filled values are email addresses. A heading alone is not enough: "Email me updates: Yes/No" is not the email. If no column is *only* addresses, a column whose values *contain* one ("Email bisi@ade.ng") is taken; the page reader cuts the address out (Part C).
2. **By heading**, in an order that settles "First name" before "Name": first name, last name, name, phone, ticket, date, status, registration number. "Company name" or "Event name" never count as the person's name (`NOT_A_PERSON`).
3. **By what values look like**, when there were no headings: phone-like values (80%), then values that look like names (two to four words, 70%).
Each column is used once.

`sheetCsvUrl` turns a Google Sheet's address into the address of the open tab's CSV export: `https://docs.google.com/spreadsheets/d/<id>/export?format=csv&gid=<gid>`. `exactHeading` makes a regex that matches one heading exactly (a saved sheet finds its columns again by heading, so a column moved in the sheet is still found).

### B2. `packages/site-pack/src/own-list-schema.ts`

```ts
// packages/site-pack/src/own-list-schema.ts
/**
 * The API's check of a list learned on an organiser's own page (own-list.ts).
 * The extension sends it when the organiser confirms the columns; the API
 * trusts no client, so the selectors, cells and address are checked here.
 */
import { z } from "zod";
import type { OwnList } from "./own-list.ts";
import { attendeeFieldSchema, cellSchema, findSchema, regex } from "./schema.ts";

const ownTableSchema = z
  .object({
    kind: z.literal("table"),
    row: z.string().min(1).max(600),
    cells: z.partialRecord(attendeeFieldSchema, cellSchema),
    answers: z
      .array(z.object({ label: z.string().trim().min(1).max(120), cell: cellSchema }))
      .max(40)
      .optional(),
    next: findSchema.optional(),
    maxPages: z.int().min(1).max(100).optional(),
  })
  .strict()
  .refine((t) => t.cells.email, { message: "Say which column is the email.", path: ["cells", "email"] });

const ownSheetSchema = z
  .object({
    kind: z.literal("sheet"),
    csvUrl: z
      .string()
      .max(400)
      .regex(/^https:\/\/docs\.google\.com\/spreadsheets\/d\/[\w-]{20,}\/export\?format=csv&gid=\d+$/, "Not a Google Sheet's CSV address."),
    columns: z.partialRecord(attendeeFieldSchema, regex),
    ignore: z.array(regex).max(40).optional(),
  })
  .strict()
  .refine((s) => s.columns.email, { message: "Say which column is the email.", path: ["columns", "email"] });

export const ownListSchema: z.ZodType<OwnList> = z.union([ownTableSchema, ownSheetSchema]);
```

The API trusts no client: a sheet address must be Google's CSV export address exactly (so an organiser's saved "page" can never make the extension fetch some other site), and both kinds need an email column.

The zod schema uses `regex` from `schema.ts`. It was a private `const`; export it:

```ts
export const regex = z.string().min(1).refine(isRegex, "Not a valid regular expression.");
```

Add both files to `packages/site-pack/src/index.ts`:

```ts
export * from "./own-list.ts";
export * from "./own-list-schema.ts";
```

### B3. Tests: `packages/site-pack/tests/own-list.test.ts`

```ts
// packages/site-pack/tests/own-list.test.ts
/** Guessing columns and Google Sheet addresses for lists on organisers' own pages (own-list.ts, D-73). */
import { describe, expect, it } from "vitest";
import { exactHeading, guessColumns, ownListSchema, sheetCsvUrl } from "../src/index.ts";

describe("guessColumns", () => {
  it("a Google Form's responses sheet", () => {
    const headings = ["Timestamp", "Email Address", "First name", "Last name", "WhatsApp number", "Company name", "Which sessions?"];
    const rows = [["12/20/2026 14:05:00", "ngozi@eze.ng", "Ngozi", "Eze", "08031234567", "Andela", "Keynote, Panel"]];
    expect(guessColumns(headings, rows)).toEqual({ orderedAt: 0, email: 1, firstName: 2, lastName: 3, phone: 4 });
  });

  it("no headings: what the values look like", () => {
    const rows = [
      ["Ngozi Eze", "ngozi@eze.ng", "+234 803 123 4567"],
      ["Tunde Bakare", "tunde@bakare.ng", "0803 555 0101"],
    ];
    expect(guessColumns(["", "", ""], rows)).toEqual({ email: 1, phone: 2, name: 0 });
  });

  it("an email heading over values that aren't addresses isn't the email", () => {
    expect(guessColumns(["Email me updates", "Contact"], [["Yes", "a@b.ng"], ["No", "c@d.ng"]])).toEqual({ email: 1 });
  });
});

describe("sheetCsvUrl", () => {
  it("the open tab's CSV, the first tab without a gid, nothing for other sites", () => {
    const id = "1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789";
    expect(sheetCsvUrl(`https://docs.google.com/spreadsheets/d/${id}/edit#gid=184720`)).toBe(`https://docs.google.com/spreadsheets/d/${id}/export?format=csv&gid=184720`);
    expect(sheetCsvUrl(`https://docs.google.com/spreadsheets/d/${id}/edit`)).toBe(`https://docs.google.com/spreadsheets/d/${id}/export?format=csv&gid=0`);
    expect(sheetCsvUrl("https://docs.google.com/document/d/abc/edit")).toBeNull();
    expect(sheetCsvUrl("https://example.com/spreadsheets/d/x")).toBeNull();
  });

  it("the saved sheet is checked by the API", () => {
    const csvUrl = sheetCsvUrl("https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789/edit")!;
    expect(ownListSchema.safeParse({ kind: "sheet", csvUrl, columns: { email: exactHeading("Email Address (work)") } }).success).toBe(true);
    expect(new RegExp(exactHeading("Email Address (work)")).test("Email Address (work)")).toBe(true);
    expect(ownListSchema.safeParse({ kind: "sheet", csvUrl, columns: { name: "^Name$" } }).success).toBe(false);
  });
});
```

```bash
cd packages/site-pack && npx vitest run && npx tsc --noEmit
```

---

## Part C: one set of guest-list rules (`applyBookings`)

Guide 17's `saveAttendees` did four steps for people read from a platform (contacts → guest list → cancellations → the platform's record). Own sources need the very same four steps. Instead of copying them, move them into a function that works for either owner.

Open `backend/src/services/attendees.ts`:

1. Add the type `BookingOwner`: either `{ listingId, platform, source }` or `{ ownSourceId, platform: "own_form", source: "own_form" }`, and the helper `ownedBy(owner)` that gives the right `where` condition.
2. Move steps 1 to 4 out of `saveAttendees` into `applyBookings(tx, by, event, owner, people, now)`. Everywhere the old code said `eq(platformAttendees.listingId, listing.id)`, it now says `ownedBy(owner)`. The insert sets `listingId: owner.listingId ?? null` and `ownSourceId: owner.ownSourceId ?? null`, and the conflict target is `[listingId, ref]` or `[ownSourceId, ref]`.
3. `by` is `AddedBy` from `guests.ts` (`{ workspaceId, userId }`). For a form link nobody is signed in, so `userId` is `null`: `register()` already allows that (guests registering on the event page do the same).
4. Move the totals query into `bookingTotals(tx, owner, readAt)`.
5. `saveAttendees` now only finds the listing, adds the "missing means cancelled" people (guide 17), calls `applyBookings`, writes the activity line and returns the totals.
6. `attendeeDto` returns `ownSourceId` too (add `ownSourceId: z.string().nullable()` to `platformAttendeeSchema` in `backend/src/schemas/extension.ts`), so the event page can say which form a booking came from.

The whole file after the change:

```ts
// backend/src/services/attendees.ts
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
import type { AttendeeRecord } from "@iventis/site-pack";
import type {
  ListingGuestsDto,
  LiveListingDto,
  PlatformAttendeeDto,
  SaveAttendeesInput,
  SaveAttendeesResult,
} from "../schemas/extension.ts";
import { platformSource, type GuestSource } from "../schemas/guest.ts";
import { findEventRow } from "./events.ts";
import { register, type AddedBy } from "./guests.ts";
import type { EventRow, Tx } from "./events.ts";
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
    const g = out.get(r.listingId!)!;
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

/** Where bookings are kept: one platform listing, or one of the organiser's own websites or forms (D-73). */
export type BookingOwner =
  | { listingId: string; ownSourceId?: undefined; platform: string; source: GuestSource }
  | { ownSourceId: string; listingId?: undefined; platform: "own_form"; source: "own_form" };

const ownedBy = (owner: BookingOwner) =>
  owner.listingId !== undefined ? eq(platformAttendees.listingId, owner.listingId) : eq(platformAttendees.ownSourceId, owner.ownSourceId);

export type BookingCounts = Omit<SaveAttendeesResult, "guests">;

/**
 * Steps 1 to 4 at the top of this file, for people read from one place (a
 * platform listing, or an organiser's own website or form). `people` must
 * have one entry per ref. Returns what changed.
 */
export async function applyBookings(tx: Tx, by: AddedBy, event: EventRow, owner: BookingOwner, people: AttendeeRecord[], now: Date): Promise<BookingCounts> {
  const result: BookingCounts = { received: people.length, newGuests: 0, alreadyGuests: 0, cancelled: 0, keptOnList: 0, newContacts: 0 };
  if (!people.length) return result;
  const { source } = owner;
  const before = new Map(
    (
      await tx
        .select()
        .from(platformAttendees)
        .where(and(ownedBy(owner), inArray(platformAttendees.ref, people.map((p) => p.ref))))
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
  const contacts = await upsertContacts(tx, by.workspaceId, [...byEmail.values()], source);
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
    by,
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

  // 3. Bookings that became cancelled or refunded take the guest off the list,
  //    unless they still hold another booking here, came another way, or were checked in already.
  const stillBooked = new Set(people.filter((p) => p.status === "attending").map((p) => contactOf(p.email)));
  const leaving = people.filter((p) => p.status !== "attending" && (!before.has(p.ref) || before.get(p.ref)!.status === "attending"));
  if (leaving.length) {
    const otherBookings = await tx
      .select({ contactId: platformAttendees.contactId })
      .from(platformAttendees)
      .where(
        and(
          ownedBy(owner),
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

  // 4. The record of each booking, as the platform (or the organiser's form) last showed it.
  const values = people.map((p) => {
    const contactId = contactOf(p.email);
    const reg = regs.get(contactId);
    const linked = p.status === "attending" || (reg && cancelIds.has(reg.id)) ? (reg?.id ?? null) : (before.get(p.ref)?.registrationId ?? null);
    return {
      id: newId("pat"),
      workspaceId: by.workspaceId,
      listingId: owner.listingId ?? null,
      ownSourceId: owner.ownSourceId ?? null,
      eventId: event.id,
      platform: owner.platform,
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
  const target = owner.listingId !== undefined ? [platformAttendees.listingId, platformAttendees.ref] : [platformAttendees.ownSourceId, platformAttendees.ref];
  for (let i = 0; i < values.length; i += 250) {
    await tx
      .insert(platformAttendees)
      .values(values.slice(i, i + 250))
      .onConflictDoUpdate({
        target,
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
  return result;
}

/** The people kept for one listing or own source, as they stand now (inside the transaction, so they include its changes). */
export async function bookingTotals(tx: Tx, owner: BookingOwner, readAt: Date | null): Promise<ListingGuestsDto> {
  const [totals] = await tx
    .select({
      attending: sql<number>`count(*) filter (where ${platformAttendees.status} = 'attending')::int`,
      cancelled: sql<number>`count(*) filter (where ${platformAttendees.status} = 'cancelled')::int`,
      refunded: sql<number>`count(*) filter (where ${platformAttendees.status} = 'refunded')::int`,
      paid: sql<number>`coalesce(sum(${platformAttendees.amountPaidMinor}) filter (where ${platformAttendees.status} = 'attending'), 0)::int`,
      currency: sql<string | null>`max(${platformAttendees.currency})`,
    })
    .from(platformAttendees)
    .where(ownedBy(owner));
  return {
    attending: totals!.attending,
    cancelled: totals!.cancelled,
    refunded: totals!.refunded,
    paidMinor: totals!.paid,
    currency: totals!.currency,
    readAt: readAt?.toISOString() ?? null,
  };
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
    const owner: BookingOwner = { listingId: listing.id, platform: pack.id, source };

    // The same booking twice in one request: the last one wins (a later page of the list is newer).
    const people = [...new Map(input.attendees.map((a) => [a.ref, a])).values()];

    // A complete export of attending people (Eventbrite leaves cancelled bookings out): whoever was
    // attending here before and is missing from it has cancelled, and goes through step 3 like any
    // cancellation (kept on the list when checked in or registered another way).
    if (input.attendingRefs) {
      const present = new Set([...input.attendingRefs, ...people.map((p) => p.ref)]);
      const gone = (
        await tx
          .select()
          .from(platformAttendees)
          .where(and(ownedBy(owner), eq(platformAttendees.status, "attending")))
      ).filter((r) => !present.has(r.ref));
      for (const r of gone) {
        people.push({
          ref: r.ref,
          name: r.name,
          email: r.email,
          phone: r.phone,
          ticket: r.ticketName,
          orderedAt: r.orderedAt?.toISOString() ?? null,
          amountPaid: r.amountPaidMinor,
          currency: r.currency,
          status: "cancelled",
          answers: r.answers,
        });
      }
    }

    const counts = await applyBookings(tx, { workspaceId: ctx.workspace.id, userId: ctx.user.id }, event, owner, people, now);
    const result: SaveAttendeesResult = { ...counts, received: new Set(input.attendees.map((a) => a.ref)).size, guests: EMPTY_GUESTS };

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
    result.guests = await bookingTotals(tx, owner, now);
    return result;
  });
}

const attendeeDto = (r: AttendeeRow): PlatformAttendeeDto => ({
  id: r.id,
  platform: r.platform,
  ownSourceId: r.ownSourceId,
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

Run guide 17's tests now: they must still pass unchanged. That proves the move changed nothing for platforms.

```bash
cd backend && npx vitest run tests/attendees.test.ts
```

---

## Part D: the API

### D1. Shapes: `backend/src/schemas/own-source.ts`

```ts
// backend/src/schemas/own-source.ts
/**
 * Registrations an organiser already takes on their own website or form,
 * brought into Iventis without code (D-73). Two kinds of "own source":
 *
 *   page    a list on one of their pages (a website's admin list, a Google
 *           Sheet their form fills): the extension learned to read it when the
 *           organiser clicked it, and reads it again on "Bring in again" or
 *           when they open that page
 *   inbox   a private link their form tool (Jotform, Typeform, Tally,
 *           WPForms, Zapier...) sends each new registration to, as it happens
 */
import { attendeeRecordSchema, ownListSchema } from "@iventis/site-pack";
import { z } from "zod";
import { listingGuestsSchema, MAX_ATTENDEES_PER_REQUEST } from "./extension.ts";

const iso = z.string().describe("ISO 8601 date-time (UTC)");

export const OWN_SOURCE_KINDS = ["page", "inbox"] as const;
/** At most this many own sources per event. */
export const MAX_OWN_SOURCES = 10;

const name = z.string().trim().min(1, "Give it a name.").max(80, "Use 80 characters or fewer.");

export const ownSourceSchema = z.object({
  id: z.string(),
  eventId: z.string(),
  kind: z.enum(OWN_SOURCE_KINDS),
  name: z.string(),
  /** page: the address of the list. */
  url: z.string().nullable(),
  /** inbox: the link to paste into the form tool's webhook setting. */
  inboxUrl: z.string().nullable(),
  /** How many people came in this way, and when the last ones did (guests.readAt). */
  guests: listingGuestsSchema,
  /** Why the last delivery or read didn't work, or null. */
  lastError: z.string().nullable(),
  createdAt: iso,
});
export type OwnSourceDto = z.infer<typeof ownSourceSchema>;

export const ownSourceParamsSchema = z.object({
  id: z.string().min(1).max(100).describe("The event id (evt_...) or its slug."),
  sourceId: z.string().min(1).max(40).describe("The own source's id (own_...)."),
});

/** POST /events/{id}/own-sources: a form link (the web app). Pages are added by the extension. */
export const createInboxSchema = z
  .object({
    kind: z.literal("inbox"),
    name: name.describe('Which form tool, as you call it: "Typeform", "Registration form on our website"'),
  })
  .strict();
export type CreateInboxInput = z.infer<typeof createInboxSchema>;

/** POST /extension/events/{id}/own-sources: a list the organiser confirmed on one of their pages. */
export const createOwnPageSchema = z
  .object({
    name,
    url: z
      .string()
      .url()
      .max(2000)
      .refine((u) => /^https?:\/\//.test(u), "Use an http(s) address."),
    reader: ownListSchema,
  })
  .strict();
export type CreateOwnPageInput = z.infer<typeof createOwnPageSchema>;

/** POST /extension/events/{id}/own-sources/{sourceId}/people: what the extension read from that page. */
export const saveOwnPeopleSchema = z
  .object({
    attendees: z.array(attendeeRecordSchema).max(MAX_ATTENDEES_PER_REQUEST),
    skipped: z.int().min(0).max(100_000).optional(),
    via: z.enum(["button", "auto", "first"]).optional(),
  })
  .strict();
export type SaveOwnPeopleInput = z.infer<typeof saveOwnPeopleSchema>;

/** A page the extension reads by itself when the organiser opens it (and on "Bring in again"). */
export const ownPageSchema = z.object({
  id: z.string(),
  eventId: z.string(),
  eventTitle: z.string(),
  name: z.string(),
  url: z.string(),
  reader: ownListSchema,
  lastReceivedAt: iso.nullable(),
});
export type OwnPageDto = z.infer<typeof ownPageSchema>;

export const inboxParamsSchema = z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{20,80}$/) });

export const inboxResultSchema = z.object({
  ok: z.literal(true),
  /** People in this delivery (forms send one; some tools send a few at once). */
  received: z.number(),
  newGuests: z.number(),
});
export type InboxResult = z.infer<typeof inboxResultSchema>;
```

`guests` reuses the listing's guest totals shape, with `readAt` meaning "when people last came in".

### D2. What form tools send: `backend/src/lib/form-payload.ts`

Each form tool sends a registration differently. This file turns any of them into the same "raw attendee" the platform reader makes, then `toAttendees` (guide 17) checks and tidies it.

```ts
// backend/src/lib/form-payload.ts
/**
 * What a form tool sends to an Iventis form link (own source "inbox", D-73),
 * turned into people.
 *
 * Every tool sends a registration its own way. The ones organisers use most
 * are recognised by their shape; anything else is read as "labels and
 * values", which is what WPForms, Gravity Forms, Fluent Forms, Formspree,
 * Netlify Forms, Zapier and Make send:
 *
 *   Typeform   { event_type: "form_response", form_response: { token, submitted_at,
 *                definition: { fields: [{ id, title }] }, answers: [{ field: { id }, type, <type>: value }] } }
 *   Tally      { eventType: "FORM_RESPONSE", data: { responseId, createdAt,
 *                fields: [{ label, type, value, options? }] } }
 *   Jotform    form fields (multipart): submissionID, rawRequest = JSON of
 *                { "q3_fullName": { first, last }, "q4_email": "..." }
 *   anything   an object (or a list of them) of label -> value, nested at most
 *                a few levels ({ data: { email } }, { fields: { ... } }); values
 *                that are lists are joined with ", "
 *
 * Then the person is picked out of the labels: the email (a label with
 * "email" whose value is an address, else the first value that is one), the
 * name (or first and last name), the phone. Everything else the person
 * answered is kept as their answers, under the form's own labels. The
 * tools' own bookkeeping (form ids, IP address, user agent...) is left out.
 */
import { toAttendees, type AttendeeRecord, type RawAttendee } from "@iventis/site-pack";

/** One answer: the form's label for it, and what the person gave. */
type Pair = { label: string; value: string };

/** At most this many people in one delivery. */
export const MAX_PEOPLE_PER_DELIVERY = 50;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Labels that are the tool's bookkeeping, not the person's answers. */
const SYSTEM =
  /^(form[\s_-]*(id|name|title)|formid|webhook[\s_-]*url|event[\s_-]*(id|type)|eventtype|type|slug|ip|ip[\s_-]*address|user[\s_-]*agent|useragent|referr?er|page[\s_-]*url|source[\s_-]*url|url|username|team[\s_-]*id|workspace[\s_-]*id|signature|hidden|token|key|secret|honeypot|g-recaptcha-response|captcha|submit|_.*|pretty|raw[\s_-]*request|form[\s_-]*response|definition|landed[\s_-]*at|calculated|ending|variables)$/i;
/** Labels that carry the submission's own id (the ref that follows the same registration). */
const REF = /^(submission[\s_-]*id|submissionid|response[\s_-]*id|responseid|entry[\s_-]*id|entryid|registration[\s_-]*id|id)$/i;
/** Labels that carry when they registered. */
const WHEN = /^(submitted[\s_-]*at|submission[\s_-]*date|created[\s_-]*at|createdat|date[\s_-]*created|date[\s_-]*submitted|timestamp|created)$/i;

const FIELD_LABELS = {
  firstName: /^(first|given|fore)[\s_-]*name$|^first$/i,
  lastName: /^(last|sur|family)[\s_-]*name$|^surname$|^last$/i,
  name: /^((your|full|attendee|guest|participant|registrant|delegate)[\s_-]*)?name$|^(name of|full name)/i,
  phone: /phone|mobile|whats\s*app|\btel\b|telephone|contact[\s_-]*number|gsm/i,
  ticket: /^ticket|ticket[\s_-]*(type|class|category)|^package$|^tier$|^pass$/i,
} as const;
const NOT_A_PERSON = /company|business|organi[sz]ation|employer|event|user\s*name|school|church|brand|team|file|emergency|next of kin|referr/i;

/** "q3_fullName" -> "Full name", "phone_number" -> "Phone number", "data.email" -> "Email". */
export function humanLabel(key: string): string {
  const last = key.split(".").pop() ?? key;
  const words = last
    .replace(/^q\d+_/, "")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .trim()
    .toLowerCase();
  return words ? words[0]!.toUpperCase() + words.slice(1) : key;
}

const text = (v: unknown): string => {
  if (v === null || v === undefined) return "";
  if (typeof v === "string") return v.trim();
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  if (Array.isArray(v)) return v.map(text).filter(Boolean).join(", ");
  if (typeof v === "object") {
    const o = v as Record<string, unknown>;
    // Name and phone parts (Jotform, Gravity Forms): { first, last } / { full } / { area, phone }
    if ("full" in o) return text(o.full);
    if ("first" in o || "last" in o) return [o.prefix, o.first, o.middle, o.last].map(text).filter(Boolean).join(" ");
    if ("area" in o && "phone" in o) return `${text(o.area)} ${text(o.phone)}`.trim();
    if ("label" in o) return text(o.label);
    if ("labels" in o) return text(o.labels);
    if ("value" in o) return text(o.value);
  }
  return "";
};

/** Label -> value pairs of a plain object, nested objects flattened (at most 3 levels), name parts kept together. */
function flatten(obj: Record<string, unknown>, prefix = "", depth = 0, out: Pair[] = []): Pair[] {
  for (const [key, value] of Object.entries(obj)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (value && typeof value === "object" && !Array.isArray(value)) {
      const o = value as Record<string, unknown>;
      const isPart = ["full", "first", "last", "area", "label", "labels", "value"].some((k) => k in o);
      if (isPart || depth >= 3) out.push({ label: path, value: text(value) });
      else flatten(o, path, depth + 1, out);
    } else out.push({ label: path, value: text(value) });
  }
  return out;
}

function typeform(body: Record<string, unknown>): Pair[] | null {
  const fr = body.form_response as Record<string, unknown> | undefined;
  if (!fr || !Array.isArray(fr.answers)) return null;
  const fields = ((fr.definition as { fields?: Array<{ id: string; title: string }> } | undefined)?.fields ?? []).reduce<Record<string, string>>((m, f) => {
    m[f.id] = f.title;
    return m;
  }, {});
  const pairs: Pair[] = [];
  if (fr.token) pairs.push({ label: "submission_id", value: text(fr.token) });
  if (fr.submitted_at) pairs.push({ label: "submitted_at", value: text(fr.submitted_at) });
  for (const a of fr.answers as Array<Record<string, unknown>>) {
    const field = a.field as { id?: string; ref?: string } | undefined;
    const label = (field?.id && fields[field.id]) || field?.ref || "Answer";
    const type = text(a.type);
    pairs.push({ label, value: text(a[type === "phone_number" ? "phone_number" : type === "choice" ? "choice" : type === "choices" ? "choices" : type]) });
  }
  return pairs;
}

function tally(body: Record<string, unknown>): Pair[] | null {
  const data = body.data as Record<string, unknown> | undefined;
  if (!data || !Array.isArray(data.fields) || !("eventType" in body || "responseId" in data)) return null;
  const pairs: Pair[] = [];
  if (data.responseId) pairs.push({ label: "submission_id", value: text(data.responseId) });
  if (data.createdAt) pairs.push({ label: "submitted_at", value: text(data.createdAt) });
  for (const f of data.fields as Array<{ label?: string; key?: string; value?: unknown; options?: Array<{ id: string; text: string }> }>) {
    let value = f.value;
    // Choices come as option ids: show their text.
    if (f.options && value !== null && value !== undefined) {
      const ids = Array.isArray(value) ? value : [value];
      value = ids.map((id) => f.options!.find((o) => o.id === id)?.text ?? id);
    }
    pairs.push({ label: f.label || f.key || "Answer", value: text(value) });
  }
  return pairs;
}

function jotform(body: Record<string, unknown>): Pair[] | null {
  if (typeof body.rawRequest !== "string") return null;
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(body.rawRequest) as Record<string, unknown>;
  } catch {
    return null;
  }
  const pairs: Pair[] = [];
  if (body.submissionID) pairs.push({ label: "submission_id", value: text(body.submissionID) });
  for (const [key, value] of Object.entries(raw)) {
    if (!/^q\d+_/.test(key)) continue; // Jotform's own keys (slug, event_id, path...)
    pairs.push({ label: humanLabel(key), value: text(value) });
  }
  return pairs;
}

/** The label -> value pairs of one submission, whichever tool sent it. */
export function submissionPairs(body: Record<string, unknown>): Pair[] {
  return (typeform(body) ?? tally(body) ?? jotform(body) ?? flatten(body)).filter((p) => p.value);
}

/** Picks the person out of one submission's pairs. */
export function personFrom(pairs: Pair[]): RawAttendee {
  const fields: RawAttendee["fields"] = {};
  const used = new Set<number>();
  const take = (field: keyof RawAttendee["fields"], i: number) => {
    if (i < 0 || fields[field] !== undefined) return;
    fields[field] = pairs[i]!.value;
    used.add(i);
  };
  const leaf = (p: Pair) => p.label.split(".").pop()!;

  take("email", pairs.findIndex((p) => /e-?mail/i.test(leaf(p)) && EMAIL_RE.test(p.value)));
  take("email", pairs.findIndex((p) => EMAIL_RE.test(p.value)));
  take("ref", pairs.findIndex((p) => REF.test(leaf(p))));
  take("orderedAt", pairs.findIndex((p) => WHEN.test(leaf(p))));
  for (const [field, re] of Object.entries(FIELD_LABELS) as [keyof typeof FIELD_LABELS, RegExp][]) {
    take(
      field,
      pairs.findIndex((p, i) => !used.has(i) && re.test(humanLabel(leaf(p))) && !(field === "name" && NOT_A_PERSON.test(leaf(p)))),
    );
  }
  if (fields.name === undefined && fields.firstName === undefined) {
    take("name", pairs.findIndex((p, i) => !used.has(i) && /name/i.test(leaf(p)) && !NOT_A_PERSON.test(leaf(p))));
  }

  const answers: Record<string, string> = {};
  pairs.forEach((p, i) => {
    if (used.has(i) || SYSTEM.test(leaf(p)) || REF.test(leaf(p)) || WHEN.test(leaf(p))) return;
    const label = /^q\d+_|[_.]|[a-z][A-Z]/.test(p.label) || p.label === p.label.toLowerCase() ? humanLabel(p.label) : p.label;
    if (!(label in answers)) answers[label] = p.value;
  });
  return { fields, answers };
}

/**
 * Everything one delivery holds: the people in it (a form sends one; some
 * tools send a list), checked like any other list (toAttendees). A
 * submission's own id becomes the ref (so a tool sending the same one twice
 * doesn't make two), prefixed so it can't clash with an email.
 */
export function peopleFromDelivery(body: unknown): { attendees: AttendeeRecord[]; skipped: number } {
  const items = (Array.isArray(body) ? body : [body]).filter((b): b is Record<string, unknown> => !!b && typeof b === "object").slice(0, MAX_PEOPLE_PER_DELIVERY);
  const raws = items.map((item) => {
    const raw = personFrom(submissionPairs(item));
    if (raw.fields.ref) raw.fields.ref = `sub:${raw.fields.ref}`;
    return raw;
  });
  const { attendees, skipped } = toAttendees(raws, {});
  return { attendees, skipped: skipped.length };
}
```

How to read it:
- `submissionPairs` tries Typeform, then Tally, then Jotform (each recognised by its shape), else flattens any object into label/value pairs ("data.email" → "email").
- `personFrom` picks the email (a label with "email" whose value is an address, else the first address anywhere), the submission's id (becomes the ref, so a tool sending the same submission twice doesn't add two), the date, the name parts and the phone. Everything else the person answered becomes an answer, under the form's own label. The tools' bookkeeping (form id, IP, user agent…) is dropped (`SYSTEM`).
- `peopleFromDelivery` takes one submission or a list (at most 50), prefixes submission ids with `sub:` so they can never equal an email-based ref.

To see real payloads while developing, every tool has a "test webhook" button; or point it at a request inspector such as webhook.site and copy what arrives into a test.

### D3. The service: `backend/src/services/own-sources.ts`

```ts
// backend/src/services/own-sources.ts
/**
 * Registrations an organiser already takes on their own website or form,
 * brought into Iventis without code (D-73). See schemas/own-source.ts for
 * the two kinds (a list on a page the extension reads; a form link).
 *
 * People from either go through exactly the same steps as people read back
 * from a platform (applyBookings in attendees.ts): they become contacts,
 * attending ones become guests with the source "own_form", nobody is added
 * twice, and their answers are kept with the booking.
 *
 * A form link's secret is 24 random bytes. Iventis looks it up by its
 * SHA-256 hash and keeps the secret itself encrypted (lib/secrets.ts), so
 * the organiser can copy the link again later but a database copy alone
 * can't be used to send people in.
 */
import { createHash, randomBytes } from "node:crypto";
import { and, count, desc, eq, inArray, ne, sql } from "drizzle-orm";
import type { WorkspaceContext } from "../api/context.ts";
import { errors } from "../api/errors.ts";
import { consume } from "../api/rate-limit.ts";
import { db } from "../db/client.ts";
import { events, ownSources, platformAttendees } from "../db/schema/index.ts";
import { env } from "../env.ts";
import { peopleFromDelivery } from "../lib/form-payload.ts";
import { newId } from "../lib/id.ts";
import { decryptSecret, encryptSecret } from "../lib/secrets.ts";
import type { ListingGuestsDto, SaveAttendeesResult } from "../schemas/extension.ts";
import {
  MAX_OWN_SOURCES,
  type CreateInboxInput,
  type CreateOwnPageInput,
  type InboxResult,
  type OwnPageDto,
  type OwnSourceDto,
  type SaveOwnPeopleInput,
} from "../schemas/own-source.ts";
import { applyBookings, bookingTotals, type BookingOwner } from "./attendees.ts";
import { findEventRow } from "./events.ts";

type SourceRow = typeof ownSources.$inferSelect;

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
const inboxUrl = (token: string) => `${env.APP_URL.replace(/\/$/, "")}/api/v1/inbox/${token}`;
const ownerOf = (row: Pick<SourceRow, "id">): BookingOwner => ({ ownSourceId: row.id, platform: "own_form", source: "own_form" });
const EMPTY: ListingGuestsDto = { attending: 0, cancelled: 0, refunded: 0, paidMinor: 0, currency: null, readAt: null };

function toDto(row: SourceRow, guests: ListingGuestsDto): OwnSourceDto {
  let link: string | null = null;
  if (row.kind === "inbox" && row.tokenEnc) {
    try {
      link = inboxUrl(decryptSecret(row.tokenEnc));
    } catch {
      link = null; // the server's encryption key changed: the organiser makes a new link
    }
  }
  return {
    id: row.id,
    eventId: row.eventId,
    kind: row.kind as OwnSourceDto["kind"],
    name: row.name,
    url: row.url,
    inboxUrl: link,
    guests: { ...guests, readAt: row.lastReceivedAt?.toISOString() ?? null },
    lastError: row.lastError,
    createdAt: row.createdAt.toISOString(),
  };
}

/** Attending / cancelled people per own source. */
async function guestsBySource(ids: string[]): Promise<Map<string, ListingGuestsDto>> {
  const out = new Map<string, ListingGuestsDto>(ids.map((id) => [id, { ...EMPTY }]));
  if (!ids.length) return out;
  const rows = await db
    .select({ id: platformAttendees.ownSourceId, status: platformAttendees.status, n: count() })
    .from(platformAttendees)
    .where(inArray(platformAttendees.ownSourceId, ids))
    .groupBy(platformAttendees.ownSourceId, platformAttendees.status);
  for (const r of rows) {
    const g = out.get(r.id!)!;
    if (r.status === "attending") g.attending = r.n;
    if (r.status === "cancelled") g.cancelled = r.n;
    if (r.status === "refunded") g.refunded = r.n;
  }
  return out;
}

/** GET /events/{id}/own-sources: the event's own websites and forms, oldest first. */
export async function listOwnSources(ctx: WorkspaceContext, eventRef: string): Promise<OwnSourceDto[]> {
  const event = await findEventRow(ctx, eventRef);
  const rows = await db.select().from(ownSources).where(eq(ownSources.eventId, event.id)).orderBy(ownSources.createdAt);
  const guests = await guestsBySource(rows.map((r) => r.id));
  return rows.map((r) => toDto(r, guests.get(r.id)!));
}

async function assertRoom(eventId: string) {
  const [{ n }] = (await db.select({ n: count() }).from(ownSources).where(eq(ownSources.eventId, eventId))) as [{ n: number }];
  if (n >= MAX_OWN_SOURCES) {
    throw errors.businessRule("too_many_own_sources", `An event can bring people in from ${MAX_OWN_SOURCES} websites and forms at most. Remove one you no longer use.`);
  }
}

/** POST /events/{id}/own-sources: a new form link. */
export async function createInbox(ctx: WorkspaceContext, eventRef: string, input: CreateInboxInput): Promise<OwnSourceDto> {
  const event = await findEventRow(ctx, eventRef);
  await assertRoom(event.id);
  const token = randomBytes(24).toString("base64url");
  const [row] = await db
    .insert(ownSources)
    .values({
      id: newId("own"),
      workspaceId: ctx.workspace.id,
      eventId: event.id,
      kind: "inbox",
      name: input.name,
      tokenHash: hashToken(token),
      tokenEnc: encryptSecret(token),
      createdBy: ctx.user.id,
    })
    .returning();
  return toDto(row!, EMPTY);
}

/** The same page, whatever its #hash: a list taught again replaces the one taught before. */
const samePage = (a: string, b: string) => {
  const strip = (u: string) => {
    const url = new URL(u);
    url.hash = /^#gid=/.test(url.hash) ? url.hash : "";
    return url.href;
  };
  return strip(a) === strip(b);
};

/** POST /extension/events/{id}/own-sources: a list the organiser confirmed on one of their pages (taught again = replaced). */
export async function createOwnPage(ctx: WorkspaceContext, eventRef: string, input: CreateOwnPageInput): Promise<OwnSourceDto> {
  const event = await findEventRow(ctx, eventRef);
  const pages = await db
    .select()
    .from(ownSources)
    .where(and(eq(ownSources.eventId, event.id), eq(ownSources.kind, "page")));
  const known = pages.find((p) => p.url && samePage(p.url, input.url));
  if (known) {
    const [row] = await db
      .update(ownSources)
      .set({ name: input.name, url: input.url, reader: input.reader, lastError: null })
      .where(eq(ownSources.id, known.id))
      .returning();
    return toDto(row!, (await guestsBySource([known.id])).get(known.id)!);
  }
  await assertRoom(event.id);
  const [row] = await db
    .insert(ownSources)
    .values({
      id: newId("own"),
      workspaceId: ctx.workspace.id,
      eventId: event.id,
      kind: "page",
      name: input.name,
      url: input.url,
      reader: input.reader,
      createdBy: ctx.user.id,
    })
    .returning();
  return toDto(row!, EMPTY);
}

async function findSource(ctx: WorkspaceContext, eventRef: string, sourceId: string): Promise<SourceRow> {
  const event = await findEventRow(ctx, eventRef);
  const [row] = await db
    .select()
    .from(ownSources)
    .where(and(eq(ownSources.id, sourceId), eq(ownSources.eventId, event.id)))
    .limit(1);
  if (!row) throw errors.notFound("own_source_not_found", "That website or form isn't connected to this event.");
  return row;
}

/**
 * DELETE /events/{id}/own-sources/{sourceId}: stop bringing people in from it.
 * The form link stops working at once. Guests it brought in stay on the
 * guest list (they registered); only the record of what the form said goes.
 */
export async function deleteOwnSource(ctx: WorkspaceContext, eventRef: string, sourceId: string): Promise<void> {
  const row = await findSource(ctx, eventRef, sourceId);
  await db.delete(ownSources).where(eq(ownSources.id, row.id));
}

/** POST /extension/events/{id}/own-sources/{sourceId}/people: what the extension read from the organiser's page. */
export async function saveOwnPeople(ctx: WorkspaceContext, eventRef: string, sourceId: string, input: SaveOwnPeopleInput): Promise<SaveAttendeesResult> {
  const source = await findSource(ctx, eventRef, sourceId);
  if (source.kind !== "page") throw errors.businessRule("not_a_page", "People come into a form link by themselves.");
  const event = await findEventRow(ctx, eventRef);
  const now = new Date();
  return db.transaction(async (tx) => {
    await tx.select({ id: ownSources.id }).from(ownSources).where(eq(ownSources.id, source.id)).for("update");
    const people = [...new Map(input.attendees.map((a) => [a.ref, a])).values()];
    const counts = await applyBookings(tx, { workspaceId: ctx.workspace.id, userId: ctx.user.id }, event, ownerOf(source), people, now);
    await tx.update(ownSources).set({ lastReceivedAt: now, lastError: null }).where(eq(ownSources.id, source.id));
    return { ...counts, guests: await bookingTotals(tx, ownerOf(source), now) };
  });
}

/** GET /extension/own-pages: the workspace's pages the extension reads (at most 200, newest first). */
export async function ownPages(ctx: WorkspaceContext): Promise<OwnPageDto[]> {
  const rows = await db
    .select({ source: ownSources, eventTitle: events.title })
    .from(ownSources)
    .innerJoin(events, eq(events.id, ownSources.eventId))
    .where(and(eq(ownSources.workspaceId, ctx.workspace.id), eq(ownSources.kind, "page"), ne(events.status, "archived")))
    .orderBy(desc(ownSources.createdAt))
    .limit(200);
  return rows
    .filter((r) => r.source.url && r.source.reader)
    .map(({ source: s, eventTitle }) => ({
      id: s.id,
      eventId: s.eventId,
      eventTitle,
      name: s.name,
      url: s.url!,
      reader: s.reader!,
      lastReceivedAt: s.lastReceivedAt?.toISOString() ?? null,
    }));
}

// ---------------------------------------------------------------------------
// Form links: what a form tool sends (POST /inbox/{token}, no login)
// ---------------------------------------------------------------------------

/** Largest delivery read (a registration is a few kB; files are sent as links). */
const MAX_DELIVERY_BYTES = 512_000;

/** The delivery's body as an object: JSON, a urlencoded form, or a multipart form (Jotform). */
export async function readDelivery(request: Request): Promise<unknown> {
  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > MAX_DELIVERY_BYTES) throw errors.businessRule("delivery_too_big", "That's too much for one registration.");
  const type = request.headers.get("content-type") ?? "";
  if (type.includes("multipart/form-data")) {
    const form = await request.formData();
    const out: Record<string, string> = {};
    for (const [key, value] of form.entries()) if (typeof value === "string") out[key] = key in out ? `${out[key]}, ${value}` : value;
    return out;
  }
  const raw = await request.text();
  if (raw.length > MAX_DELIVERY_BYTES) throw errors.businessRule("delivery_too_big", "That's too much for one registration.");
  if (/^\s*[[{]/.test(raw)) {
    try {
      return JSON.parse(raw) as unknown;
    } catch {
      throw errors.invalidInput("That isn't valid JSON.");
    }
  }
  const out: Record<string, string> = {};
  for (const [key, value] of new URLSearchParams(raw)) out[key] = key in out ? `${out[key]}, ${value}` : value;
  return out;
}

/**
 * POST /inbox/{token}: one delivery from the organiser's form tool. The
 * people in it join the event's guest list (same steps as any other list).
 * A delivery with nobody usable in it is refused with a reason the tool
 * shows, and the reason is kept for the event page ("Last delivery: ...").
 */
export async function receiveInbox(token: string, body: unknown, now = new Date()): Promise<InboxResult> {
  const [source] = await db
    .select()
    .from(ownSources)
    .where(and(eq(ownSources.tokenHash, hashToken(token)), eq(ownSources.kind, "inbox")))
    .limit(1);
  if (!source) throw errors.notFound("form_link_not_found", "This Iventis form link isn't in use any more. Copy the current link from the event in Iventis.");
  const limit = await consume(`inbox:${source.id}`, { max: 60, window: 60 });
  if (!limit.allowed) throw errors.rateLimited(limit.resetSeconds);
  const [event] = await db.select().from(events).where(eq(events.id, source.eventId)).limit(1);
  if (!event) throw errors.notFound("form_link_not_found", "This Iventis form link isn't in use any more.");

  const { attendees } = peopleFromDelivery(body);
  if (!attendees.length) {
    const reason = "Nothing in what the form sent is an email address. Add an email question to the form (Iventis finds people by their email).";
    await db.update(ownSources).set({ lastError: reason }).where(eq(ownSources.id, source.id));
    throw errors.businessRule("no_email", reason);
  }
  return db.transaction(async (tx) => {
    await tx.select({ id: ownSources.id }).from(ownSources).where(eq(ownSources.id, source.id)).for("update");
    const counts = await applyBookings(tx, { workspaceId: source.workspaceId, userId: null }, event, ownerOf(source), attendees, now);
    await tx.update(ownSources).set({ lastReceivedAt: now, lastError: null, updatedAt: sql`now()` }).where(eq(ownSources.id, source.id));
    return { ok: true as const, received: counts.received, newGuests: counts.newGuests };
  });
}
```

Points to notice:
- **The secret:** 24 random bytes, base64url (32 characters). The row stores `sha256(secret)` (looked up on every delivery, unique index) and `encryptSecret(secret)` (AES-GCM, guide 14) so `toDto` can show the link again. If the server's `ENCRYPTION_KEY` ever changes, the old link can't be shown; the organiser makes a new one.
- **Rate limits:** form tools send from shared servers (every Typeform customer's deliveries come from Typeform's addresses), so the endpoint's per-address limit is loose (1200 a minute) and `receiveInbox` limits **each link** to 60 a minute with `consume()` (guide 05).
- **A refused delivery** (no email address in it) answers 422 with a sentence the form tool shows in its webhook log, and stores the same sentence in `last_error`, which the event page and the panel show. The next good delivery clears it.
- **Teaching the same page again** (same address, ignoring `#…` except a sheet's `#gid=`) replaces what was learned, instead of adding a second source.
- **Removing** a source deletes it (its `platform_attendees` rows go by cascade); the guests it brought in stay on the guest list, because they did register.
- `readDelivery` accepts JSON, `application/x-www-form-urlencoded`, and `multipart/form-data` (Jotform). Files in a multipart body are ignored. Bodies over 512 kB are refused.

### D4. Endpoints: `backend/src/api/endpoints/own-sources.ts`

```ts
// backend/src/api/endpoints/own-sources.ts
/**
 * Registrations an organiser already takes on their own website or form,
 * brought into Iventis without code (D-73): a list on one of their pages
 * (read by the extension) or a form link their form tool sends to.
 */
import { eventParamsSchema } from "../../schemas/event.ts";
import { saveAttendeesResultSchema } from "../../schemas/extension.ts";
import {
  createInboxSchema,
  createOwnPageSchema,
  inboxParamsSchema,
  inboxResultSchema,
  ownPageSchema,
  ownSourceParamsSchema,
  ownSourceSchema,
  saveOwnPeopleSchema,
} from "../../schemas/own-source.ts";
import { z } from "zod";
import { defineEndpoint } from "../endpoint.ts";

const tag = "Own websites and forms";

export const listOwnSources = defineEndpoint({
  id: "ownSources.list",
  method: "GET",
  path: "/events/{id}/own-sources",
  summary: "The organiser's own websites and forms people come in from",
  description: "Each with how many people came in from it, when the last ones did, and (for a form link) the link to paste into the form tool.",
  tag,
  access: "workspace",
  permission: { guest: ["read"] },
  extension: true,
  params: eventParamsSchema,
  response: z.array(ownSourceSchema),
});

export const createInbox = defineEndpoint({
  id: "ownSources.createInbox",
  method: "POST",
  path: "/events/{id}/own-sources",
  summary: "Make a form link",
  description:
    "A private address for the event. Paste it into your form tool's webhook setting (Jotform, Typeform, Tally, WPForms, Zapier...) and every new registration joins the guest list. " +
    "422 too_many_own_sources at 10 per event. (Lists on your own pages are added by the extension.)",
  tag,
  access: "workspace",
  permission: { guest: ["import"] },
  params: eventParamsSchema,
  body: createInboxSchema,
  response: ownSourceSchema,
  rateLimit: { max: 30, window: 600 },
});

export const deleteOwnSource = defineEndpoint({
  id: "ownSources.delete",
  method: "DELETE",
  path: "/events/{id}/own-sources/{sourceId}",
  summary: "Stop bringing people in from a website or form",
  description: "A form link stops working at once. Guests it already brought in stay on the guest list.",
  tag,
  access: "workspace",
  permission: { guest: ["import"] },
  params: ownSourceParamsSchema,
  response: null,
});

export const createOwnPage = defineEndpoint({
  id: "ownSources.createPage",
  method: "POST",
  path: "/extension/events/{id}/own-sources",
  summary: "Save a list the organiser taught the extension on one of their pages",
  description: "The rows and columns they confirmed. The same page taught again replaces what was learned before. 422 too_many_own_sources at 10 per event.",
  tag,
  access: "workspace",
  permission: { guest: ["import"] },
  extension: true,
  params: eventParamsSchema,
  body: createOwnPageSchema,
  response: ownSourceSchema,
  rateLimit: { max: 60, window: 600 },
});

export const saveOwnPeople = defineEndpoint({
  id: "ownSources.savePeople",
  method: "POST",
  path: "/extension/events/{id}/own-sources/{sourceId}/people",
  summary: "Bring in the people the extension read from the organiser's page",
  description: "Up to 500 per request. Same steps as people from a platform: contacts, then attending ones join the guest list (source own_form), nobody twice.",
  tag,
  access: "workspace",
  permission: { guest: ["import"] },
  extension: true,
  params: ownSourceParamsSchema,
  body: saveOwnPeopleSchema,
  response: saveAttendeesResultSchema,
  successStatus: 200,
  rateLimit: { max: 240, window: 3600 },
});

export const ownPages = defineEndpoint({
  id: "ownSources.pages",
  method: "GET",
  path: "/extension/own-pages",
  summary: "The organiser's pages the extension reads",
  description: "So it can bring people in when the organiser opens one of them. At most 200, newest first.",
  tag,
  access: "workspace",
  permission: { guest: ["read"] },
  extension: true,
  response: z.array(ownPageSchema),
});

export const receiveInbox = defineEndpoint({
  id: "ownSources.inbox",
  method: "POST",
  path: "/inbox/{token}",
  summary: "A form tool sends a registration",
  description:
    "Called by the organiser's form tool, no login: the link itself is the secret. JSON, a urlencoded form or a multipart form (Jotform). " +
    "Typeform, Tally and Jotform are recognised by their shape; anything else is read as labels and values. " +
    "404 when the link isn't in use; 422 no_email when nothing sent is an email address.",
  tag,
  access: "public",
  params: inboxParamsSchema,
  response: inboxResultSchema,
  successStatus: 200,
  // Form tools send from shared servers (every Typeform customer's deliveries come from Typeform's), so
  // this limit per address is loose; receiveInbox also limits each link to 60 a minute.
  rateLimit: { max: 1200, window: 60 },
});
```

Who may do what:

| Endpoint | Web app | Extension token | Permission |
|---|---|---|---|
| `GET /events/{id}/own-sources` | yes | yes | guest: read |
| `POST /events/{id}/own-sources` (form link) | yes | **no** | guest: import |
| `DELETE /events/{id}/own-sources/{sourceId}` | yes | no | guest: import |
| `POST /extension/events/{id}/own-sources` (a page) | yes | yes | guest: import |
| `POST /extension/events/{id}/own-sources/{sourceId}/people` | yes | yes | guest: import |
| `GET /extension/own-pages` | yes | yes | guest: read |
| `POST /inbox/{token}` | public, the link is the secret | | |

Door staff have `guest: read` only, so they can see sources but not add or remove them.

Register them in `backend/src/api/endpoints/index.ts`:

```ts
import * as own from "./own-sources.ts";
...
  listOwnSources: own.listOwnSources,
  createInbox: own.createInbox,
  deleteOwnSource: own.deleteOwnSource,
  createOwnPage: own.createOwnPage,
  saveOwnPeople: own.saveOwnPeople,
  ownPages: own.ownPages,
  receiveInbox: own.receiveInbox,
```

### D5. Next.js route files

Each endpoint needs a route file in the frontend app (as in every earlier guide). Create these six files:

`frontend/src/app/api/v1/events/[id]/own-sources/route.ts`
```ts
// frontend/src/app/api/v1/events/[id]/own-sources/route.ts
import { endpoints, handle } from "@iventis/backend/api";
import { createInbox, listOwnSources } from "@iventis/backend/services/own-sources";

export const GET = handle(endpoints.listOwnSources, ({ ctx, params }) => listOwnSources(ctx, params.id));
export const POST = handle(endpoints.createInbox, ({ ctx, params, body }) => createInbox(ctx, params.id, body));
```

`frontend/src/app/api/v1/events/[id]/own-sources/[sourceId]/route.ts`
```ts
// frontend/src/app/api/v1/events/[id]/own-sources/[sourceId]/route.ts
import { endpoints, handle } from "@iventis/backend/api";
import { deleteOwnSource } from "@iventis/backend/services/own-sources";

export const DELETE = handle(endpoints.deleteOwnSource, ({ ctx, params }) => deleteOwnSource(ctx, params.id, params.sourceId));
```

`frontend/src/app/api/v1/extension/events/[id]/own-sources/route.ts`
```ts
// frontend/src/app/api/v1/extension/events/[id]/own-sources/route.ts
import { endpoints, handle } from "@iventis/backend/api";
import { createOwnPage } from "@iventis/backend/services/own-sources";

export const POST = handle(endpoints.createOwnPage, ({ ctx, params, body }) => createOwnPage(ctx, params.id, body));
```

`frontend/src/app/api/v1/extension/events/[id]/own-sources/[sourceId]/people/route.ts`
```ts
// frontend/src/app/api/v1/extension/events/[id]/own-sources/[sourceId]/people/route.ts
import { endpoints, handle } from "@iventis/backend/api";
import { saveOwnPeople } from "@iventis/backend/services/own-sources";

export const POST = handle(endpoints.saveOwnPeople, ({ ctx, params, body }) => saveOwnPeople(ctx, params.id, params.sourceId, body));
```

`frontend/src/app/api/v1/extension/own-pages/route.ts`
```ts
// frontend/src/app/api/v1/extension/own-pages/route.ts
import { endpoints, handle } from "@iventis/backend/api";
import { ownPages } from "@iventis/backend/services/own-sources";

export const GET = handle(endpoints.ownPages, ({ ctx }) => ownPages(ctx));
```

`frontend/src/app/api/v1/inbox/[token]/route.ts` (the body is read here because it may be a form, not JSON):
```ts
// frontend/src/app/api/v1/inbox/[token]/route.ts
/** POST /api/v1/inbox/{token}: a form tool sends a registration. The body is read here: it may be JSON or a form (Jotform sends multipart). */
import { endpoints, handle } from "@iventis/backend/api";
import { readDelivery, receiveInbox } from "@iventis/backend/services/own-sources";

export const POST = handle(endpoints.receiveInbox, async ({ params, request }) => receiveInbox(params.token, await readDelivery(request)));
```

### D6. Tests: `backend/tests/own-sources.test.ts`

```ts
// backend/tests/own-sources.test.ts
/**
 * Registrations from the organiser's own website or form (D-73):
 *   - what form tools send, turned into people (lib/form-payload.ts)
 *   - form links: made in the app, filled by the form tool, no login
 *   - lists on the organiser's pages, saved and read by the extension
 */
import { and, eq, inArray } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { endpoints, handle } from "../src/api/index.ts";
import { db } from "../src/db/client.ts";
import { contacts, ownSources, platformAttendees, registrations } from "../src/db/schema/index.ts";
import { peopleFromDelivery } from "../src/lib/form-payload.ts";
import * as attendees from "../src/services/attendees.ts";
import * as events from "../src/services/events.ts";
import * as ext from "../src/services/extension.ts";
import * as guests from "../src/services/guests.ts";
import * as own from "../src/services/own-sources.ts";
import { addMember, createWorkspace, request, resetDatabase, signIn, signUp } from "./helpers.ts";

type Route = (r: Request, c: { params: Promise<Record<string, string>> }) => Promise<Response>;

const routes = {
  createEvent: handle(endpoints.createEvent, ({ ctx, body }) => events.createEvent(ctx, body)),
  connect: handle(endpoints.connectBrowser, ({ ctx, body }) => ext.connectBrowser(ctx, body)),
  list: handle(endpoints.listOwnSources, ({ ctx, params }) => own.listOwnSources(ctx, params.id)),
  createInbox: handle(endpoints.createInbox, ({ ctx, params, body }) => own.createInbox(ctx, params.id, body)),
  remove: handle(endpoints.deleteOwnSource, ({ ctx, params }) => own.deleteOwnSource(ctx, params.id, params.sourceId)),
  createPage: handle(endpoints.createOwnPage, ({ ctx, params, body }) => own.createOwnPage(ctx, params.id, body)),
  savePeople: handle(endpoints.saveOwnPeople, ({ ctx, params, body }) => own.saveOwnPeople(ctx, params.id, params.sourceId, body)),
  pages: handle(endpoints.ownPages, ({ ctx }) => own.ownPages(ctx)),
  inbox: handle(endpoints.receiveInbox, async ({ params, request }) => own.receiveInbox(params.token, await own.readDelivery(request))),
  addGuest: handle(endpoints.addGuest, ({ ctx, params, body }) => guests.addGuest(ctx, params.id, body)),
  people: handle(endpoints.platformAttendees, ({ ctx, params, query }) => attendees.eventPlatformAttendees(ctx, params.id, query.platform)),
};

type Init = Parameters<typeof request>[1] & { token?: string };
const call = (route: Route, params: Record<string, string> = {}, init: Init = {}) => {
  const { token, ...rest } = init;
  const headers = { ...(rest.headers ?? {}), ...(token ? { authorization: `Bearer ${token}` } : {}) };
  return route(request("/x", { ...rest, headers }), { params: Promise.resolve(params) });
};
const json = async (res: Response) => ({ status: res.status, body: res.status === 204 ? null : await res.json() });

/** What a form tool does: POST to the link, no login, its own content type. */
const deliver = (link: string, body: string | FormData, contentType?: string) => {
  const token = link.split("/").pop()!;
  const req = new Request(`http://localhost:3000/api/v1/inbox/${token}`, {
    method: "POST",
    headers: contentType ? { "content-type": contentType } : undefined,
    body,
  });
  return routes.inbox(req, { params: Promise.resolve({ token }) }).then(json);
};

// ---------------------------------------------------------------------------
// What form tools send
// ---------------------------------------------------------------------------

describe("reading what a form tool sends", () => {
  it("Typeform: answers matched to their questions, the response token as the ref", () => {
    const { attendees: [p] } = peopleFromDelivery({
      event_id: "01J0",
      event_type: "form_response",
      form_response: {
        form_id: "lT4Z3j",
        token: "a3a12ec67a1365927098a606107fac15",
        submitted_at: "2026-12-20T14:05:00Z",
        definition: {
          id: "lT4Z3j",
          title: "Lagos Design Week: register",
          fields: [
            { id: "f1", title: "What's your full name?", type: "short_text" },
            { id: "f2", title: "Your email address", type: "email" },
            { id: "f3", title: "Phone number", type: "phone_number" },
            { id: "f4", title: "Which day will you attend?", type: "multiple_choice" },
            { id: "f5", title: "Where do you work?", type: "short_text" },
          ],
        },
        answers: [
          { type: "text", text: "Ngozi Eze", field: { id: "f1", type: "short_text" } },
          { type: "email", email: "Ngozi.Eze@gmail.com", field: { id: "f2", type: "email" } },
          { type: "phone_number", phone_number: "+2348031234567", field: { id: "f3", type: "phone_number" } },
          { type: "choice", choice: { label: "Saturday" }, field: { id: "f4", type: "multiple_choice" } },
          { type: "text", text: "Andela", field: { id: "f5", type: "short_text" } },
        ],
      },
    });
    expect(p).toMatchObject({
      ref: "sub:a3a12ec67a1365927098a606107fac15",
      name: "Ngozi Eze",
      email: "ngozi.eze@gmail.com",
      phone: "+2348031234567",
      status: "attending",
      orderedAt: "2026-12-20T14:05:00.000Z",
      answers: { "Which day will you attend?": "Saturday", "Where do you work?": "Andela" },
    });
  });

  it("Tally: labels kept, choice ids turned into their text", () => {
    const { attendees: [p] } = peopleFromDelivery({
      eventId: "a4cb",
      eventType: "FORM_RESPONSE",
      createdAt: "2026-12-20T15:00:00Z",
      data: {
        responseId: "2wgx4n",
        submissionId: "2wgx4n",
        formId: "VwbNEw",
        formName: "Founders breakfast",
        createdAt: "2026-12-20T15:00:00Z",
        fields: [
          { key: "question_a", label: "First name", type: "INPUT_TEXT", value: "Tunde" },
          { key: "question_b", label: "Last name", type: "INPUT_TEXT", value: "Bakare" },
          { key: "question_c", label: "Email", type: "INPUT_EMAIL", value: "tunde@paystack.com" },
          {
            key: "question_d",
            label: "Dietary needs",
            type: "MULTIPLE_CHOICE",
            value: ["opt2"],
            options: [
              { id: "opt1", text: "None" },
              { id: "opt2", text: "Vegetarian" },
            ],
          },
        ],
      },
    });
    expect(p).toMatchObject({ ref: "sub:2wgx4n", name: "Tunde Bakare", email: "tunde@paystack.com", answers: { "Dietary needs": "Vegetarian" } });
  });

  it("Jotform: the raw request's questions, name and phone parts joined", () => {
    const { attendees: [p] } = peopleFromDelivery({
      formID: "240011",
      submissionID: "5900112233",
      pretty: "Full Name:Halima Yusuf, E-mail:halima@yusuf.ng",
      rawRequest: JSON.stringify({
        slug: "submit/240011",
        q3_fullName: { first: "Halima", last: "Yusuf" },
        q4_email: "halima@yusuf.ng",
        q5_phoneNumber: { full: "(080) 3555-0101" },
        q6_howDid: "Instagram",
        event_id: "1700",
      }),
    });
    expect(p).toMatchObject({ ref: "sub:5900112233", name: "Halima Yusuf", email: "halima@yusuf.ng", phone: "(080) 3555-0101", answers: { "How did": "Instagram" } });
  });

  it("anything else: labels and values, nested or flat, bookkeeping left out", () => {
    const { attendees: [p] } = peopleFromDelivery({
      form_id: "7",
      entry_id: "311",
      date_created: "2026-12-21 09:30:00",
      ip: "102.89.1.1",
      user_agent: "Mozilla/5.0",
      fields: { your_name: "Kemi Adeyemi", email_address: "kemi@adeyemi.co", whatsapp_number: "0803 000 1111", company: "Kuda", "t-shirt_size": "M" },
    });
    expect(p).toMatchObject({ ref: "sub:311", name: "Kemi Adeyemi", email: "kemi@adeyemi.co", phone: "0803 000 1111", answers: { Company: "Kuda", "T shirt size": "M" } });
    expect(Object.keys(p!.answers)).toEqual(["Company", "T shirt size"]);
  });

  it("a list of registrations at once; one without an email is skipped", () => {
    const out = peopleFromDelivery([{ name: "Ada Obi", email: "ada@obi.ng" }, { name: "No Email" }, { name: "Femi Ola", email: "femi@ola.ng" }]);
    expect(out.attendees.map((a) => a.email)).toEqual(["ada@obi.ng", "femi@ola.ng"]);
    expect(out.skipped).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// The API
// ---------------------------------------------------------------------------

let organiser: string;
let doorStaff: string;
let token: string;
let eventId: string;

async function guestList(emails: string[]) {
  const rows = await db
    .select({ email: contacts.email, status: registrations.status, source: registrations.source })
    .from(registrations)
    .innerJoin(contacts, eq(contacts.id, registrations.contactId))
    .where(and(eq(registrations.eventId, eventId), inArray(contacts.email, emails)));
  return Object.fromEntries(emails.map((e) => [e, rows.find((r) => r.email === e) ?? "missing"]));
}

beforeAll(async () => {
  await resetDatabase();
  organiser = (await signUp("Ola Organiser", "ola@example.test")).cookie;
  const workspaceId = await createWorkspace(organiser, "Own Forms House", "own-forms-house");
  const d = await signUp("Dayo Door", "dayo@example.test");
  await addMember(workspaceId, d.id, "door_staff");
  doorStaff = await signIn("dayo@example.test");
  const created = await json(
    await call(routes.createEvent, {}, {
      method: "POST",
      cookie: organiser,
      body: {
        title: "Lagos Design Week: Opening Night",
        category: "meetup",
        format: "in_person",
        summary: "s",
        description: "d",
        startsLocal: "2030-06-01T18:00",
        timezone: "Africa/Lagos",
        venueName: "Alliance Française",
        city: "Lagos",
        currency: "NGN",
        registrationForm: { phone: false, company: false },
        tickets: [{ name: "General admission", priceMinor: 0, capacity: 300 }],
      },
    }),
  );
  eventId = created.body.id;
  token = (await json(await call(routes.connect, {}, { method: "POST", cookie: organiser, body: { label: "Chrome" } }))).body.token;
});

describe("form links", () => {
  let link: string;
  let sourceId: string;

  it("are made in the app by organisers (not door staff), and shown with their link", async () => {
    expect((await call(routes.createInbox, { id: eventId }, { method: "POST", cookie: doorStaff, body: { kind: "inbox", name: "Typeform" } })).status).toBe(403);
    // The extension's token can't make one either: links are made in the app.
    expect((await call(routes.createInbox, { id: eventId }, { method: "POST", token, body: { kind: "inbox", name: "Typeform" } })).status).toBe(401);
    const made = await json(await call(routes.createInbox, { id: eventId }, { method: "POST", cookie: organiser, body: { kind: "inbox", name: "Typeform" } }));
    expect(made.status).toBe(201);
    expect(made.body).toMatchObject({ kind: "inbox", name: "Typeform", url: null, guests: { attending: 0, readAt: null }, lastError: null });
    expect(made.body.inboxUrl).toMatch(/^http:\/\/localhost:3000\/api\/v1\/inbox\/[\w-]{32}$/);
    link = made.body.inboxUrl;
    sourceId = made.body.id;
    // Only the hash and an encrypted copy are stored.
    const [row] = await db.select().from(ownSources).where(eq(ownSources.id, sourceId));
    expect(row!.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(row!.tokenEnc).not.toContain(link.split("/").pop());
  });

  it("put each registration on the guest list (JSON), once, whatever the tool sends twice", async () => {
    const body = JSON.stringify({ submission_id: "S-1001", name: "Ngozi Eze", email: "ngozi@eze.ng", phone: "+2348031234567", company: "Andela" });
    const first = await deliver(link, body, "application/json");
    expect(first).toEqual({ status: 200, body: { ok: true, received: 1, newGuests: 1 } });
    expect((await deliver(link, body, "application/json")).body.newGuests).toBe(0);
    expect(await guestList(["ngozi@eze.ng"])).toEqual({ "ngozi@eze.ng": { email: "ngozi@eze.ng", status: "registered", source: "own_form" } });
    const listed = (await json(await call(routes.list, { id: eventId }, { cookie: organiser }))).body;
    expect(listed[0]).toMatchObject({ id: sourceId, guests: { attending: 1 }, lastError: null });
    expect(listed[0].guests.readAt).not.toBeNull();
    const people = (await json(await call(routes.people, { id: eventId }, { cookie: organiser }))).body;
    expect(people[0]).toMatchObject({ platform: "own_form", ownSourceId: sourceId, name: "Ngozi Eze", phone: "+2348031234567", answers: { Company: "Andela" } });
  });

  it("take a urlencoded form and a multipart form (Jotform)", async () => {
    expect((await deliver(link, "full_name=Tunde+Bakare&email=tunde%40bakare.ng", "application/x-www-form-urlencoded")).body.newGuests).toBe(1);
    const form = new FormData();
    form.set("formID", "240011");
    form.set("submissionID", "5900112233");
    form.set("rawRequest", JSON.stringify({ q3_fullName: { first: "Halima", last: "Yusuf" }, q4_email: "halima@yusuf.ng" }));
    expect((await deliver(link, form)).body.newGuests).toBe(1);
    expect(await guestList(["tunde@bakare.ng", "halima@yusuf.ng"])).toMatchObject({ "tunde@bakare.ng": { status: "registered" }, "halima@yusuf.ng": { status: "registered" } });
  });

  it("refuse a delivery with no email, and say why on the event", async () => {
    const res = await deliver(link, JSON.stringify({ name: "Someone" }), "application/json");
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("no_email");
    const listed = (await json(await call(routes.list, { id: eventId }, { cookie: organiser }))).body;
    expect(listed[0].lastError).toMatch(/email question/);
    // The next good delivery clears it.
    await deliver(link, JSON.stringify({ name: "Femi Ola", email: "femi@ola.ng" }), "application/json");
    expect((await json(await call(routes.list, { id: eventId }, { cookie: organiser }))).body[0].lastError).toBeNull();
  });

  it("stop working when removed; the guests stay", async () => {
    expect((await call(routes.remove, { id: eventId, sourceId }, { method: "DELETE", cookie: doorStaff })).status).toBe(403);
    expect((await call(routes.remove, { id: eventId, sourceId }, { method: "DELETE", cookie: organiser })).status).toBe(204);
    expect((await deliver(link, JSON.stringify({ email: "late@comer.ng" }), "application/json")).status).toBe(404);
    expect(await guestList(["ngozi@eze.ng"])).toMatchObject({ "ngozi@eze.ng": { status: "registered" } });
    expect(await db.select().from(platformAttendees).where(eq(platformAttendees.ownSourceId, sourceId))).toHaveLength(0);
  });

  it("don't take a made-up link", async () => {
    expect((await deliver("x/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA", JSON.stringify({ email: "a@b.ng" }), "application/json")).status).toBe(404);
  });
});

describe("lists on the organiser's own pages (the extension)", () => {
  const reader = {
    kind: "table",
    row: "#registrations tbody > tr:has(> td)",
    cells: { name: { selector: ":scope > :nth-child(1)" }, email: { selector: ":scope > :nth-child(2)" } },
    answers: [{ label: "Company", cell: { selector: ":scope > :nth-child(3)" } }],
  };
  const url = "https://lagosdesignweek.com/wp-admin/admin.php?page=registrations";
  let sourceId: string;
  const one = (ref: string, email: string, name: string, over: object = {}) => ({
    ref,
    name,
    email,
    phone: null,
    ticket: null,
    orderedAt: null,
    amountPaid: null,
    currency: null,
    status: "attending",
    answers: {},
    ...over,
  });

  it("are saved from the extension; the same page taught again replaces the first", async () => {
    const made = await json(await call(routes.createPage, { id: eventId }, { method: "POST", token, body: { name: "lagosdesignweek.com", url, reader } }));
    expect(made.status).toBe(201);
    expect(made.body).toMatchObject({ kind: "page", url, inboxUrl: null });
    sourceId = made.body.id;
    const again = await json(await call(routes.createPage, { id: eventId }, { method: "POST", token, body: { name: "Our website", url: `${url}#top`, reader } }));
    expect(again.body.id).toBe(sourceId);
    expect(again.body.name).toBe("Our website");
    // A list without an email column, or a sheet address that isn't Google's, is refused.
    const bad = await call(routes.createPage, { id: eventId }, { method: "POST", token, body: { name: "x", url, reader: { ...reader, cells: { name: reader.cells.name } } } });
    expect(bad.status).toBe(400);
    const sheet = { kind: "sheet", csvUrl: "https://evil.example/export?format=csv&gid=0", columns: { email: "^Email$" } };
    expect((await call(routes.createPage, { id: eventId }, { method: "POST", token, body: { name: "x", url, reader: sheet } })).status).toBe(400);
    const pages = (await json(await call(routes.pages, {}, { token }))).body;
    expect(pages).toEqual([expect.objectContaining({ id: sourceId, eventId, eventTitle: "Lagos Design Week: Opening Night", url: `${url}#top`, reader })]);
  });

  it("bring the people read there in; someone already registered isn't added twice", async () => {
    await call(routes.addGuest, { id: eventId }, { method: "POST", cookie: organiser, body: { email: "chidi@okeke.ng", name: "Chidi Okeke" } });
    const res = await json(
      await call(routes.savePeople, { id: eventId, sourceId }, {
        method: "POST",
        token,
        body: { attendees: [one("bisi@ade.ng", "bisi@ade.ng", "Bisi Ade", { answers: { Company: "Moniepoint" } }), one("chidi@okeke.ng", "chidi@okeke.ng", "Chidi Okeke")], skipped: 1, via: "first" },
      }),
    );
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ received: 2, newGuests: 1, alreadyGuests: 1, guests: { attending: 2 } });
    expect(await guestList(["bisi@ade.ng", "chidi@okeke.ng"])).toMatchObject({ "bisi@ade.ng": { source: "own_form" }, "chidi@okeke.ng": { source: "manual" } });
    expect((await call(routes.savePeople, { id: eventId, sourceId }, { method: "POST", cookie: doorStaff, body: { attendees: [] } })).status).toBe(403);
  });
});
```

```bash
cd backend && npx tsc --noEmit && npx vitest run
```

All test files must pass (17 files, 190 tests when this guide was written).

### D7. Try a form link by hand

With the app running (`npm run dev`), signed in, on an event page, press **Make a form link** (Part F) and copy the link. Then send what Typeform sends:

```bash
curl -s -X POST "<the link>" -H "content-type: application/json" -d '{"event_type":"form_response","form_response":{"token":"8f2c1e0a9b7d4c65","submitted_at":"2026-12-23T07:41:12Z","definition":{"fields":[{"id":"q1","title":"What is your full name?"},{"id":"q2","title":"Your email address"},{"id":"q3","title":"Where do you work?"}]},"answers":[{"type":"text","text":"Adaobi Nnamdi","field":{"id":"q1"}},{"type":"email","email":"adaobi.nnamdi@flutterwave.com","field":{"id":"q2"}},{"type":"text","text":"Flutterwave","field":{"id":"q3"}}]}}'
```

Expected: `{"ok":true,"received":1,"newGuests":1}`. Reload the event page: Adaobi is in the guest list with source "Your own form", and in "Booked elsewhere" with "Where do you work?: Flutterwave". Send it again: `newGuests` is 0.

---

## Part E: the extension

### E1. What the organiser sees (the UI)

**Side panel, on an event** (below "List on"), a white card **"Your own website or form"**:
- Empty: one line: "Already taking registrations on your own website or a Google Form? Bring those people in too, so everyone is in one place."
- One row per source (same look as a platform row): an icon (page or link), the name, "Page" or "Form link" on the right; under it "**6** people · last 5 min ago"; any problem as an amber notice; the last read's outcome as a green notice (the same lines as platform reads: "6 new guests on your list", "6 attending from … in all").
- A page row has two buttons in **one row**: **Open page** (secondary) and **Bring in again** (primary, gold).
- A form link row says: "New registrations come in by themselves. Manage the link on the event in Iventis."
- At the bottom, one row of two buttons: **Read a list on a page** and **Form links** (ghost; opens the event page at `#own-forms`).
- "Read a list on a page" uses the tab the organiser is on. If that tab is Iventis itself (or Chrome won't say what it is), the card asks instead: a label "Paste the address of the page where your registrations show (your website's list, or your Google Sheet)", an address box, and one row: **Open it** (primary) and **Cancel**.

**Toolbar popup**, on any website that isn't Iventis: a card "This page" with "Registrations on your own website or Google Sheet? Bring them into Iventis." and a full-width button **Bring people from this page**. The card on the page then asks which event.

**On the organiser's page**, a white card bottom-right (same family as the filling panel and the guest card: closed shadow root, white, forest text, gold primary button, never blue):
1. *Pick:* "Click the list of people on this page" / "The list where your registrations show. Iventis reads the names and emails in it; it never changes your page." / **Cancel**. While the pointer moves, a gold outline (2px, 8px radius, faint gold fill) is drawn around the list under it. Escape cancels.
2. *Confirm:* "Found 6 people", the event to bring them into (only when started from the popup), "Check which column is which. Iventis guessed; change anything that's wrong.", three dropdowns (**Email**, **Full name**, **Phone**), "More columns" (First name, Last name, Ticket, Registered on, Status, Registration number), a grey preview of the first three people ("**Ngozi Eze** · ngozi.eze@andela.com"), a tick box "Keep the other 2 columns as their answers", the link "This list has more pages" (then "Click the list's Next page button"), a "Call it" name box, and one row of buttons: **Bring them in** (gold), **Pick again**, **Cancel**. Each dropdown option shows the column heading and a sample value ("Email · ngozi.eze@andela.com"); a column without a heading shows "Column 1: Ngozi Eze".
3. *Saving:* a spinner and "Bringing people into Iventis…".
4. *Done:* a green notice "Brought into Iventis" with the lines, "Iventis remembers this list. New people come in when you open this page again, or press "Bring in again" in the Iventis panel.", and **See them in Iventis** (gold) and **Close**.
5. *Problem:* an amber notice with the reason, and **Back to the columns** / **Close**.

For a Google Sheet there is nothing to click (Sheets draws on a canvas): the card says "Reading your sheet…" and goes straight to step 2.

Later reads ("Bring in again", or the organiser opening the page) show guide 17's small guest card with the source's name in the chip.

### E2. Shared pieces

`extension/src/shared/own.ts`, used by the side panel, popup and service worker:

```ts
// extension/src/shared/own.ts
/** Shared by the side panel and the service worker for the organiser's own pages (D-73). */

/** Origins Iventis needs for a page: the site itself; for a Google Sheet also where Google sends the CSV from. */
export function ownOrigins(url: string): string[] {
  const u = new URL(url);
  if (u.hostname === "docs.google.com") return ["https://docs.google.com/*", "https://*.googleusercontent.com/*"];
  return [`${u.protocol}//${u.hostname}/*`];
}
```

A Google Sheet needs two origins: `docs.google.com` (the sheet) and `*.googleusercontent.com` (Google answers the CSV export with a redirect to it).

In `extension/src/shared/api-types.ts` add `OwnSource` and `OwnPage` (they mirror the API shapes of Part D1):

```ts
import type { OwnList } from "@iventis/site-pack";
...
export type OwnSource = {
  id: string;
  eventId: string;
  kind: "page" | "inbox";
  name: string;
  url: string | null;
  inboxUrl: string | null;
  guests: ListingGuests;
  lastError: string | null;
  createdAt: string;
};

export type OwnPage = {
  id: string;
  eventId: string;
  eventTitle: string;
  name: string;
  url: string;
  reader: OwnList;
  lastReceivedAt: string | null;
};
```

In `extension/src/shared/state.ts`:
- describe the two new session keys in the top comment (`own`, `ownPick`);
- import `OwnList` and `OwnPage`;
- add the types:

```ts
/** Reading one of the organiser's own pages (D-73): first time (taught), "Bring in again", or when they open it. */
export type OwnRead = {
  sourceId: string;
  name: string;
  eventId: string;
  eventTitle: string;
  url: string;
  reader: OwnList;
  tabId: number;
  via: "first" | "button" | "auto";
  openedTab: boolean;
  status: "reading" | "done" | "failed";
  startedAt: string;
  finishedAt: string | null;
  result: ReadSummary | null;
  error: string | null;
};

/** A tab where the organiser is teaching Iventis a list; eventId null = they pick the event on the page. */
export type OwnPick = { eventId: string | null; eventTitle: string | null };
```

- add `own?: { at: number; data: OwnPage[] };` to `Cache`, and `own: "own", ownPick: "ownPick",` to `KEYS`.

In `extension/src/shared/messages.ts` add these messages to `ToWorker` (before the recorder's), and the two reply types:

```ts
  // The organiser's own website or form (D-73)
  /** Teach Iventis a list: in this tab, or open `url` in a new one first. From the panel or the popup. */
  | { type: "own:pick"; tabId?: number; url?: string; eventId: string | null; eventTitle: string | null }
  | { type: "own:list"; eventId: string }
  /** "Bring in again": read a page taught before, in a background tab. */
  | { type: "own:read"; sourceId: string; eventId: string }
  | { type: "own:dismiss"; sourceId: string }
  // From the own-list script on the organiser's page (content/own.ts)
  | { type: "own:ready" }
  /** A Google Sheet's CSV, fetched by the service worker with the organiser's Google sign-in. */
  | { type: "own:sheet"; csvUrl: string }
  /** The organiser confirmed the columns: save the page and bring the people in. */
  | { type: "own:save"; eventId: string; eventTitle: string; name: string; url: string; reader: OwnList; attendees: AttendeeRecord[]; skipped: number }
  | { type: "own:result"; attendees: AttendeeRecord[]; skipped: number; pages: number }
  | { type: "own:failed"; message: string }
  | { type: "own:done" }
```

```ts
/** What the own-list script gets back from "own:ready": teach a list, read one, or nothing to do here. */
export type OwnContext =
  | { mode: "pick"; eventId: string | null; eventTitle: string | null; events: Array<{ id: string; title: string }>; appUrl: string }
  | { mode: "read"; read: OwnRead; appUrl: string }
  | null;
/** What "own:save" gives back. */
export type OwnSaved = { source: OwnSource; summary: ReadSummary };
```

(import `OwnList` from `@iventis/site-pack`, `OwnSource` from `./api-types.ts`, `OwnRead` from `./state.ts`).

### E3. Finding the list: `extension/src/engine/own-list.ts`

This is the heart of "click the list". It is pure DOM (tested in jsdom).

```ts
// extension/src/engine/own-list.ts
/**
 * Learning a list on an organiser's own page (D-73): the organiser clicks
 * anywhere in the list of registrations, and this works out
 *
 *   - which element is one person's row, and a selector that finds every row
 *     again on a later visit (header rows left out)
 *   - the columns: one cell per column, read the same way in every row
 *   - each column's heading (a table's header row, a list's header row, or a
 *     label that repeats in every row, like "Email:")
 *
 * Two kinds of list:
 *   table      an HTML <table>: rows are <tr> with <td>, columns are cell positions
 *   repeated   any repeated blocks (cards, <li>s, div "rows"): the row is the
 *              nearest ancestor of the click that has siblings shaped like it,
 *              preferring the one where most rows hold an email address;
 *              columns are the pieces of text inside each row, found by
 *              their position in the row
 *
 * The result is an OwnTable (@iventis/site-pack own-list.ts), which the
 * attendee reader (read.ts: readRows/readTable) reads, exactly as later
 * visits will.
 */
import type { Cell, OwnTable } from "@iventis/site-pack";
import { squeeze } from "@iventis/site-pack/attendees";
import { looksGenerated } from "./dom.ts";
import { readCell } from "./read.ts";

const EMAIL_IN = /[^\s@:;,<>()"']+@[^\s@]+\.[a-z]{2,}/i;
/** Extracts the address from a cell that has more in it ("Email: ada@obi.ng"). */
export const EMAIL_PATTERN = "[^\\s@:;,<>()\"']+@[^\\s@,;<>()\"']+\\.[A-Za-z]{2,}";

export type LearnedList = {
  /** Every row element found now. */
  rows: Element[];
  /** The rule: row selector and one cell per column (cells.email etc. are set once the organiser confirms). */
  row: string;
  columns: Cell[];
  /** A heading per column ("" when the list has none). */
  headings: string[];
  /** The values now, row by row, column by column (for the guess and the preview). */
  values: string[][];
  /** The element that holds all the rows (outlined while picking). */
  container: Element;
};

const cssIdent = (s: string) => s.replace(/([^\w-])/g, "\\$1");

/** A selector for one element: from the nearest ancestor with a steady id (or <body>), step by step. */
export function pathTo(el: Element): string {
  const parts: string[] = [];
  for (let node: Element | null = el; node; node = node.parentElement) {
    const tag = node.tagName.toLowerCase();
    const id = node.getAttribute("id");
    if (id && !looksGenerated(id)) {
      parts.unshift(`#${cssIdent(id)}`);
      break;
    }
    if (tag === "body" || tag === "html") {
      parts.unshift(tag);
      break;
    }
    const parent: Element | null = node.parentElement;
    const index = parent ? Array.from(parent.children).indexOf(node) + 1 : 1;
    parts.unshift(`${tag}:nth-child(${index})`);
  }
  return parts.join(" > ");
}

/** Classes that are part of a design, not made up by a build (no digits). */
const steadyClasses = (el: Element) => Array.from(el.classList).filter((c) => !/\d/.test(c) && c.length < 40);
const shapeOf = (el: Element) => `${el.tagName}.${steadyClasses(el).sort().join(".")}`;

/** The pieces of text in a row: elements with text of their own (not inside another piece). Paths are relative to the row. */
function leaves(row: Element): Array<{ path: string; text: string }> {
  const out: Array<{ path: string; text: string }> = [];
  const walk = (el: Element, path: string) => {
    const own = Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent!.trim());
    const mail = el.matches("a[href^='mailto:']");
    if ((own || mail) && path) {
      out.push({ path, text: squeeze(el.textContent) });
      return;
    }
    Array.from(el.children).forEach((child, i) => {
      if (/^(script|style|svg|button|input|select|textarea|img)$/i.test(child.tagName)) return;
      walk(child, `${path} > ${child.tagName.toLowerCase()}:nth-child(${i + 1})`);
    });
  };
  walk(row, "");
  // A row that is only text (<li>Ada Obi, ada@obi.ng</li>): the row itself.
  if (!out.length && squeeze(row.textContent)) out.push({ path: "", text: squeeze(row.textContent) });
  return out.map((l) => ({ ...l, path: l.path ? `:scope${l.path}` : "" }));
}

const cellFor = (path: string): Cell => (path ? { selector: path } : {});
const readText = (row: Element, path: string) => squeeze((path ? row.querySelector(path) : row)?.textContent ?? "");

function fromTable(table: HTMLTableElement): LearnedList | null {
  const base = pathTo(table);
  const row = `${base} > tbody > tr:has(> td), ${base} > tr:has(> td)`;
  const rows = Array.from(table.querySelectorAll(":scope > tbody > tr, :scope > tr")).filter((r) => r.querySelector(":scope > td"));
  if (!rows.length) return null;
  const n = Math.max(...rows.map((r) => r.children.length));
  const columns = Array.from({ length: n }, (_, i) => cellFor(`:scope > :nth-child(${i + 1})`));
  const headRow = table.querySelector(":scope > thead > tr") ?? Array.from(table.querySelectorAll("tr")).find((r) => r.querySelector(":scope > th") && !r.querySelector(":scope > td"));
  const headings = Array.from({ length: n }, (_, i) => squeeze(headRow?.children[i]?.textContent));
  const values = rows.map((r) => columns.map((c) => readText(r, c.selector ?? "")));
  return { rows, row, columns, headings, values, container: table };
}

function fromRepeated(target: Element): LearnedList | null {
  // The candidates: each ancestor of the click that has siblings shaped like it.
  const candidates: Array<{ row: Element; rows: Element[]; withEmail: number }> = [];
  for (let el: Element | null = target; el && el.parentElement && !/^(BODY|HTML)$/.test(el.tagName); el = el.parentElement) {
    const rows = Array.from(el.parentElement.children).filter((c) => shapeOf(c) === shapeOf(el!));
    if (rows.length >= 2) candidates.push({ row: el, rows, withEmail: rows.filter((r) => EMAIL_IN.test(r.textContent ?? "")).length });
  }
  const best = [...candidates].sort((a, b) => b.withEmail - a.withEmail)[0];
  if (!best) return null;
  const parent = best.row.parentElement!;
  let rows = best.rows;

  // A first block without an email, when the others have one, is the list's header row.
  let header: Element | null = null;
  if (best.withEmail >= 2 && !EMAIL_IN.test(rows[0]!.textContent ?? "") && rows[0] === parent.firstElementChild) {
    header = rows[0]!;
    rows = rows.slice(1);
  }
  const classes = steadyClasses(best.row).map((c) => `.${cssIdent(c)}`).join("");
  const row = `${pathTo(parent)} > ${best.row.tagName.toLowerCase()}${classes}${header ? ":not(:first-child)" : ""}`;

  // Columns: the text pieces found in at least half the rows, in the order of the first row that has them.
  const perRow = rows.map(leaves);
  const seen = new Map<string, number>();
  for (const pieces of perRow) for (const p of pieces) seen.set(p.path, (seen.get(p.path) ?? 0) + 1);
  const order: string[] = [];
  for (const pieces of perRow) for (const p of pieces) if (!order.includes(p.path) && seen.get(p.path)! >= rows.length / 2) order.push(p.path);
  let paths = order;
  let headings = paths.map((p) => (header ? readText(header, p) : ""));

  // A piece that says the same thing in every row ("Email:") is the label of the piece after it.
  if (rows.length >= 2) {
    const constant = (p: string) => {
      const texts = rows.map((r) => readText(r, p));
      return texts.every((t) => t === texts[0]) && texts[0]!.length > 0 && texts[0]!.length <= 40 && !EMAIL_IN.test(texts[0]!);
    };
    const keep: string[] = [];
    const heads: string[] = [];
    paths.forEach((p, i) => {
      if (constant(p) && i + 1 < paths.length && !constant(paths[i + 1]!)) return;
      const label = i > 0 && constant(paths[i - 1]!) ? readText(rows[0]!, paths[i - 1]!).replace(/[:\s]+$/, "") : "";
      keep.push(p);
      heads.push(headings[i] || label);
    });
    paths = keep;
    headings = heads;
  }
  const columns = paths.map(cellFor);
  // A piece without a heading whose every value starts with the same word ("Registered Dec 18, 2026"):
  // the word is its heading, and only the rest is read.
  columns.forEach((cell, i) => {
    if (headings[i]) return;
    const texts = rows.map((r) => readText(r, paths[i]!));
    const word = /^([A-Za-z][A-Za-z'’-]{1,19}):?\s+\S/.exec(texts[0] ?? "")?.[1];
    if (!word || EMAIL_IN.test(texts[0]!) || !texts.every((t) => t.startsWith(`${word} `) || t.startsWith(`${word}: `))) return;
    headings[i] = word;
    cell.pattern = `^${word}:?\\s+(.+)$`;
  });
  const values = rows.map((r) => columns.map((c) => readCell(r, c)));
  return { rows, row, columns, headings, values, container: parent };
}

/** The list the organiser clicked in, or null when the click wasn't in anything that repeats. */
export function learnList(target: Element): LearnedList | null {
  const table = target.closest("table");
  if (table) {
    const learned = fromTable(table as HTMLTableElement);
    if (learned) return learned;
  }
  return fromRepeated(target);
}

/**
 * The rule to save, once the organiser said which column is which.
 * `fields` maps a field to a column index; `answers` lists the other columns kept as answers.
 */
export function ownTableRule(list: Pick<LearnedList, "row" | "columns" | "headings">, fields: Partial<Record<string, number>>, answers: number[]): OwnTable {
  const cells: OwnTable["cells"] = {};
  for (const [field, i] of Object.entries(fields)) {
    if (i === undefined) continue;
    const cell = { ...list.columns[i]! };
    // The address alone, whatever else the cell says.
    if (field === "email") cell.pattern = EMAIL_PATTERN;
    cells[field as keyof OwnTable["cells"]] = cell;
  }
  return {
    kind: "table",
    row: list.row,
    cells,
    answers: answers.map((i) => ({ label: list.headings[i] || `Column ${i + 1}`, cell: list.columns[i]! })),
  };
}
```

How it works, step by step:
1. **A table?** If the click is inside a `<table>`, rows are its `<tr>`s that have a `<td>` (so header rows with only `<th>` are left out), columns are cell positions (`:scope > :nth-child(3)`), headings come from `<thead>` or a `<th>`-only row. The saved row selector is `<path to table> > tbody > tr:has(> td), <path> > tr:has(> td)`.
2. **Repeated blocks.** Otherwise, walk up from the clicked element. For each ancestor, count its siblings with the same "shape" (same tag and same design classes; classes with digits are ignored because builds generate them). Every ancestor with at least one look-alike sibling is a candidate row. The winner is the candidate where **most rows contain an email address**: so a click on a name inside a card picks the card, not the name's line.
3. **A header row** of the same shape (the first block, without an email, when the others have one) gives the headings and is left out with `:not(:first-child)`.
4. **Columns** are the pieces of text inside a row: elements that hold text themselves (not only through children). Each is found again by its position path from the row (`:scope > p:nth-child(2) > span:nth-child(2)`). Only pieces present in at least half the rows count.
5. **Labels in the row** ("Email:" before the address) say the same thing in every row: such a piece becomes the heading of the piece after it and is dropped as a column.
6. **A first word shared by every value** of a column without a heading ("Registered Dec 21, 2026") becomes its heading, and the cell gets a pattern so only the rest ("Dec 21, 2026") is read.
7. `pathTo` builds selectors from the nearest ancestor with a **steady** id (`looksGenerated` from guide 16 rejects build-made ids), else from `<body>`.
8. `ownTableRule` turns the organiser's confirmed choice into the saved rule. The email cell always gets `EMAIL_PATTERN`, so a cell that says more than the address still gives just the address.

The saved rule has the same shape as a site pack's attendee table, so `readRows` / `readTable` from guide 17 read it, with "Next" pages if the organiser picked a Next button.

### E4. The script on the organiser's page: `extension/src/content/own.ts`

```ts
// extension/src/content/own.ts
/**
 * Put into the organiser's own page (their website's list of registrations,
 * a Google Sheet their form fills...) by the service worker (D-73). Two modes,
 * from "own:ready":
 *
 *   pick   teaching Iventis the list, once:
 *            1. "Click the list of people": hovering outlines the list under
 *               the pointer; the click is caught (the page doesn't see it)
 *            2. Iventis works out the rows and columns (engine/own-list.ts) and
 *               guesses which column is which (guessColumns); the card shows
 *               the guess with a preview, and the organiser changes what's wrong
 *            3. optional: "This list has more pages" → click its Next button
 *            4. "Bring them in": the people are read (every page), the page is
 *               saved in Iventis with what was learned, and the people join
 *               the event's guest list
 *          A Google Sheet has nothing to click (it's drawn on a canvas): its
 *          CSV is read straight away and the card starts at step 2.
 *   read   reading a page taught before ("Bring in again", or the organiser
 *          opened it): the same reader, a small card says what came in.
 *
 * Like every Iventis card on other sites: a closed shadow root, white, text
 * only ever put in as text. It reads; it never changes the organiser's page.
 */
import type { Find } from "@iventis/site-pack";
import { columnLabel, exactHeading, guessColumns, OWN_FIELD_LABELS, OWN_FIELDS, sheetCsvUrl, type OwnField, type OwnList } from "@iventis/site-pack/own-list";
import { parseCsv, rowsFromCsv, squeeze, toAttendees, type RawAttendee } from "@iventis/site-pack/attendees";
import { selectorFor, waitFor } from "../engine/dom.ts";
import { learnList, ownTableRule, type LearnedList } from "../engine/own-list.ts";
import { readRows, readTable } from "../engine/read.ts";
import { h, icon } from "../onpage/panel.ts";
import { PANEL_CSS } from "../onpage/panel-css.ts";
import { createToast } from "../onpage/toast.ts";
import { send, type OwnContext, type OwnSaved } from "../shared/messages.ts";
import { summaryLines } from "../shared/read-summary.ts";
import type { OwnRead, ReadSummary } from "../shared/state.ts";

declare global {
  interface Window {
    __iventisOwn?: boolean;
  }
}

const OWN_CSS = `${PANEL_CSS}
.card { width: 360px; }
.field { display: grid; grid-template-columns: 110px 1fr; align-items: center; gap: 8px; }
.field label { font-size: 12px; font-weight: 600; color: #2F4A50; }
select, input[type=text] { all: unset; box-sizing: border-box; width: 100%; height: 34px; line-height: 34px; padding: 0 10px; border-radius: 10px; font-size: 13px;
  background: #fff; color: #12302F; box-shadow: inset 0 0 0 1px #E2E9E7; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
select { cursor: pointer; padding-right: 26px; background-image: linear-gradient(45deg, transparent 50%, #5D7275 50%), linear-gradient(135deg, #5D7275 50%, transparent 50%);
  background-position: calc(100% - 15px) 15px, calc(100% - 10px) 15px; background-size: 5px 5px; background-repeat: no-repeat; }
select:focus-visible, input[type=text]:focus-visible { box-shadow: inset 0 0 0 2px #E8B04B; }
.fields { display: flex; flex-direction: column; gap: 6px; }
details summary { cursor: pointer; font-size: 12px; font-weight: 600; color: #0C3130; margin: 2px 0 6px; }
.preview { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 4px; background: #F7FAF9; border-radius: 12px; padding: 8px 10px; }
.preview li { font-size: 12px; color: #2F4A50; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.preview b { color: #12302F; }
.tick { display: flex; align-items: flex-start; gap: 8px; font-size: 13px; color: #2F4A50; cursor: pointer; }
.tick input { margin: 2px 0 0; accent-color: #0C3130; }
.actions { flex-wrap: nowrap; }
.actions .btn { white-space: nowrap; }
`;

/** Where the people are: a list on the page (table or repeated blocks), or a Google Sheet's CSV. */
type Found =
  | { kind: "table"; list: LearnedList; headings: string[]; values: string[][] }
  | { kind: "sheet"; csvUrl: string; csv: string; headings: string[]; values: string[][] };

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

// ---------------------------------------------------------------------------
// Reading a page taught before
// ---------------------------------------------------------------------------

/** The people on the page (or in the sheet) as taught. */
async function readTaught(reader: OwnList, onPage?: (page: number) => void): Promise<{ raws: RawAttendee[]; pages: number }> {
  if (reader.kind === "sheet") {
    const csv = await send<string>({ type: "own:sheet", csvUrl: reader.csvUrl });
    return { raws: rowsFromCsv(csv, { columns: reader.columns, answers: "rest", ignore: reader.ignore }), pages: 1 };
  }
  // The list may be drawn by a script after the page loads.
  const ready = await waitFor(() => (document.querySelector(reader.row) ? true : null), 15_000);
  if (!ready) throw new Error("Iventis couldn't find the list on this page. If the site asked you to sign in, sign in and try again. If the page has changed, teach Iventis the list again.");
  return readTable(document, reader, onPage);
}

async function runRead(read: OwnRead) {
  const toast = createToast({
    platformName: read.name,
    eventTitle: read.eventTitle,
    onOpenGuests: () => send({ type: "app:open", path: `/events/${read.eventId}#guests` }).catch(() => {}),
  });
  try {
    const { raws, pages } = await readTaught(read.reader, (page) => toast.set({ status: "reading", page }));
    const { attendees, skipped } = toAttendees(raws, {});
    toast.set({ status: "saving", people: attendees.length });
    const saved = await send<ReadSummary>({ type: "own:result", attendees, skipped: skipped.length, pages });
    toast.set({ status: "done", lines: summaryLines(saved, read.name), good: true }, read.via === "auto" ? 12_000 : undefined);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    toast.set({ status: "failed", message });
    send({ type: "own:failed", message }).catch(() => {});
  }
}

// ---------------------------------------------------------------------------
// Teaching a list
// ---------------------------------------------------------------------------

function runPick(ctx: Extract<NonNullable<OwnContext>, { mode: "pick" }>) {
  const host = document.createElement("div");
  host.id = "iventis-own-host";
  host.style.cssText = "all: initial; position: fixed; right: 16px; bottom: 16px; z-index: 2147483647;";
  const root = host.attachShadow({ mode: "closed" });
  const style = document.createElement("style");
  style.textContent = OWN_CSS;
  const container = h("div", { class: "wrap" });
  root.append(style, container);
  // The outline drawn over the list under the pointer (never catches clicks itself).
  const outline = document.createElement("div");
  outline.style.cssText =
    "all: initial; position: fixed; z-index: 2147483646; pointer-events: none; border: 2px solid #E8B04B; border-radius: 8px; background: rgba(232,176,75,.10); display: none;";
  document.documentElement.append(host, outline);

  const sheetUrl = sheetCsvUrl(location.href);
  let eventId = ctx.eventId ?? ctx.events[0]?.id ?? null;
  let eventTitle = ctx.eventTitle ?? ctx.events[0]?.title ?? "";
  let found: Found | null = null;
  let fields: Partial<Record<OwnField, number>> = {};
  let keepAnswers = true;
  let next: Find | undefined;
  let name = sheetUrl ? squeeze(document.title.replace(/\s*-\s*Google Sheets\s*$/i, "")) || "Google Sheet" : location.hostname.replace(/^www\./, "");
  type Step = "pick" | "next" | "loading" | "confirm" | "saving" | "done" | "error";
  let step: Step = sheetUrl ? "loading" : "pick";
  let message = "";
  let saved: OwnSaved | null = null;

  // --- Catching the click on the list (and on its Next button) ---------------
  const ours = (e: Event) => e.composedPath().includes(host);
  const picking = () => step === "pick" || step === "next";
  const onMove = (e: MouseEvent) => {
    if (!picking() || ours(e)) return void (outline.style.display = "none");
    const target = e.target as Element;
    const el = step === "pick" ? learnList(target)?.container : (target.closest("button, a, [role=button]") ?? target);
    if (!el) return void (outline.style.display = "none");
    const r = el.getBoundingClientRect();
    Object.assign(outline.style, { display: "block", left: `${r.left - 3}px`, top: `${r.top - 3}px`, width: `${r.width + 6}px`, height: `${r.height + 6}px` });
  };
  const swallow = (e: Event) => {
    if (!picking() || ours(e)) return;
    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();
  };
  const onClick = (e: MouseEvent) => {
    if (!picking() || ours(e)) return;
    swallow(e);
    const target = e.target as Element;
    if (step === "next") {
      next = { selector: selectorFor(target.closest("button, a, [role=button]") ?? target) };
      step = "confirm";
      outline.style.display = "none";
      return draw();
    }
    const list = learnList(target);
    if (!list || !list.values.length) {
      message = "That isn't a list Iventis can read. Click on one of the people in the list.";
      return draw();
    }
    message = "";
    found = { kind: "table", list, headings: list.headings, values: list.values };
    fields = guessColumns(found.headings, found.values);
    step = "confirm";
    outline.style.display = "none";
    draw();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape" && picking()) close();
  };
  document.addEventListener("mousemove", onMove, true);
  for (const type of ["mousedown", "mouseup", "pointerdown", "pointerup"]) document.addEventListener(type, swallow, true);
  document.addEventListener("click", onClick, true);
  document.addEventListener("keydown", onKey, true);

  function close() {
    for (const type of ["mousedown", "mouseup", "pointerdown", "pointerup"]) document.removeEventListener(type, swallow, true);
    document.removeEventListener("mousemove", onMove, true);
    document.removeEventListener("click", onClick, true);
    document.removeEventListener("keydown", onKey, true);
    host.remove();
    outline.remove();
    window.__iventisOwn = false;
    send({ type: "own:done" }).catch(() => {});
  }

  // --- Reading what was confirmed ------------------------------------------
  const columnCount = () => (found ? Math.max(found.headings.length, ...found.values.map((r) => r.length)) : 0);
  const answerColumns = () => {
    const used = new Set(Object.values(fields));
    return Array.from({ length: columnCount() }, (_, i) => i).filter((i) => !used.has(i) && (found!.kind === "table" || found!.headings[i]));
  };

  function reader(): OwnList {
    const f = found!;
    if (f.kind === "sheet") {
      const columns: Record<string, string> = {};
      for (const [field, i] of Object.entries(fields)) if (i !== undefined) columns[field] = exactHeading(f.headings[i]!);
      return { kind: "sheet", csvUrl: f.csvUrl, columns, ...(keepAnswers ? {} : { ignore: answerColumns().map((i) => exactHeading(f.headings[i]!)) }) };
    }
    const rule = ownTableRule(f.list, fields, keepAnswers ? answerColumns() : []);
    return next ? { ...rule, next } : rule;
  }

  async function people(r: OwnList): Promise<{ raws: RawAttendee[]; pages: number }> {
    if (r.kind === "sheet") return { raws: rowsFromCsv((found as Extract<Found, { kind: "sheet" }>).csv, { columns: r.columns, answers: "rest", ignore: r.ignore }), pages: 1 };
    if (r.next) return readTable(document, r);
    return { raws: readRows(document, r), pages: 1 };
  }

  async function bringIn() {
    if (!eventId) return;
    step = "saving";
    draw();
    try {
      const r = reader();
      const { raws } = await people(r);
      const { attendees, skipped } = toAttendees(raws, {});
      if (!attendees.length) throw new Error("None of the rows has an email address in the column you chose as Email.");
      saved = await send<OwnSaved>({ type: "own:save", eventId, eventTitle, name: name.trim() || location.hostname, url: location.href, reader: r, attendees, skipped: skipped.length });
      step = "done";
    } catch (err) {
      message = err instanceof Error ? err.message : String(err);
      step = "error";
    }
    draw();
  }

  // --- The card --------------------------------------------------------------
  function columnSelect(field: OwnField) {
    const f = found!;
    const select = h("select", {
      "aria-label": OWN_FIELD_LABELS[field],
      onchange: (e) => {
        const v = (e.target as HTMLSelectElement).value;
        // A column is used for one field: taking it here frees it elsewhere.
        for (const k of Object.keys(fields) as OwnField[]) if (String(fields[k]) === v) delete fields[k];
        if (v === "") delete fields[field];
        else fields[field] = Number(v);
        draw();
      },
    }) as HTMLSelectElement;
    select.append(h("option", { value: "" }, "Not in this list"));
    for (let i = 0; i < columnCount(); i++) {
      if (f.kind === "sheet" && !f.headings[i]) continue;
      const sample = f.values.find((r) => r[i])?.[i] ?? "";
      select.append(h("option", { value: String(i) }, cut(`${columnLabel(f.headings, i)}${sample && f.headings[i] ? ` · ${sample}` : sample ? `: ${sample}` : ""}`, 60)));
    }
    select.value = fields[field] === undefined ? "" : String(fields[field]);
    return h("div", { class: "field" }, h("label", {}, OWN_FIELD_LABELS[field]), select);
  }

  function preview() {
    const f = found!;
    const at = (row: string[], k: OwnField) => (fields[k] === undefined ? "" : squeeze(row[fields[k]!]));
    const items = f.values.slice(0, 3).map((row) => {
      const who = at(row, "name") || squeeze(`${at(row, "firstName")} ${at(row, "lastName")}`) || "No name";
      const email = at(row, "email");
      return h("li", {}, h("b", {}, who), email ? ` · ${email}` : " · no email");
    });
    return h("ul", { class: "preview", "aria-label": "The first people" }, ...items);
  }

  function header(chip: string) {
    return h("header", {},
      h("div", { class: "brand" }, h("span", { class: "mark" }, icon("ticket", 14)), h("span", { class: "word" }, "iventis"), h("span", { class: "chip" }, chip)),
      h("button", { class: "iconBtn", type: "button", "aria-label": "Close", onclick: () => close() }, icon("close", 14)),
    );
  }

  function eventChoice() {
    if (ctx.eventId || !ctx.events.length) return null;
    const select = h("select", {
      "aria-label": "Event",
      onchange: (e) => {
        eventId = (e.target as HTMLSelectElement).value;
        eventTitle = ctx.events.find((ev) => ev.id === eventId)?.title ?? "";
      },
    }) as HTMLSelectElement;
    for (const ev of ctx.events) select.append(h("option", { value: ev.id }, cut(ev.title, 60)));
    select.value = eventId ?? "";
    return h("div", { class: "field" }, h("label", {}, "Bring them into"), select);
  }

  function body(): HTMLElement {
    switch (step) {
      case "pick":
        return h("div", { class: "body" },
          h("p", { class: "lead" }, "Click the list of people on this page"),
          h("p", { class: "small" }, "The list where your registrations show. Iventis reads the names and emails in it; it never changes your page."),
          message ? h("div", { class: "notice warn" }, icon("alert"), h("p", {}, message)) : null,
          h("div", { class: "actions" }, h("button", { class: "btn ghost", type: "button", onclick: () => close() }, "Cancel")),
        );
      case "next":
        return h("div", { class: "body" },
          h("p", { class: "lead" }, "Click the list's Next page button"),
          h("p", { class: "small" }, "Iventis presses it to read every page of the list."),
          h("div", { class: "actions" }, h("button", { class: "btn ghost", type: "button", onclick: () => ((step = "confirm"), (outline.style.display = "none"), draw()) }, "Back")),
        );
      case "loading":
        return h("div", { class: "body" }, h("p", { class: "lead row" }, h("span", { class: "spinner" }), "Reading your sheet…"));
      case "saving":
        return h("div", { class: "body" }, h("p", { class: "lead row" }, h("span", { class: "spinner" }), next ? "Reading every page and bringing people in…" : "Bringing people into Iventis…"));
      case "error":
        return h("div", { class: "body" },
          h("div", { class: "notice warn" }, icon("alert"), h("div", {}, h("b", {}, "That didn't work"), h("p", {}, message))),
          h("div", { class: "actions" },
            found ? h("button", { class: "btn primary", type: "button", onclick: () => ((step = "confirm"), draw()) }, "Back to the columns") : null,
            h("button", { class: "btn ghost", type: "button", onclick: () => close() }, "Close"),
          ),
        );
      case "done": {
        const s = saved!;
        return h("div", { class: "body" },
          h("div", { class: "notice good" }, icon("check"), h("div", {},
            h("b", {}, "Brought into Iventis"),
            h("ul", { class: "lines" }, ...summaryLines(s.summary, s.source.name).map((l) => h("li", {}, l))),
          )),
          h("p", { class: "small" }, "Iventis remembers this list. New people come in when you open this page again, or press \u201CBring in again\u201D in the Iventis panel."),
          h("div", { class: "actions" },
            h("button", { class: "btn primary", type: "button", onclick: () => send({ type: "app:open", path: `/events/${eventId}#guests` }).catch(() => {}) }, icon("users", 14), "See them in Iventis"),
            h("button", { class: "btn ghost", type: "button", onclick: () => close() }, "Close"),
          ),
        );
      }
      case "confirm": {
        const f = found!;
        const ready = fields.email !== undefined && !!eventId;
        const extra = answerColumns().length;
        return h("div", { class: "body" },
          h("p", { class: "lead" }, `Found ${plural(f.values.length, "person", "people")}${f.kind === "table" && next ? " on this page" : ""}`),
          eventChoice(),
          h("p", { class: "small" }, "Check which column is which. Iventis guessed; change anything that's wrong."),
          h("div", { class: "fields" }, columnSelect("email"), columnSelect("name"), columnSelect("phone")),
          h("details", {}, h("summary", {}, "More columns"), h("div", { class: "fields" }, ...OWN_FIELDS.filter((k) => !["email", "name", "phone"].includes(k)).map(columnSelect))),
          fields.email === undefined ? h("div", { class: "notice warn" }, icon("alert"), h("p", {}, "Choose the column with their email: Iventis finds people by it.")) : preview(),
          extra
            ? h("label", { class: "tick" },
                h("input", { type: "checkbox", checked: keepAnswers, onchange: (e) => ((keepAnswers = (e.target as HTMLInputElement).checked), draw()) }),
                `Keep the other ${plural(extra, "column")} as their answers`,
              )
            : null,
          f.kind === "table"
            ? h("p", { class: "small" },
                next ? "Every page will be read. " : "",
                h("button", { class: "linkish", type: "button", onclick: () => ((step = "next"), draw()) }, next ? "Pick the Next button again" : "This list has more pages"),
              )
            : null,
          h("div", { class: "field" }, h("label", {}, "Call it"), h("input", { type: "text", value: name, "aria-label": "Name", oninput: (e) => (name = (e.target as HTMLInputElement).value) })),
          h("div", { class: "actions" },
            h("button", { class: "btn primary", type: "button", disabled: !ready, onclick: () => ready && bringIn() }, "Bring them in"),
            f.kind === "table" ? h("button", { class: "btn", type: "button", onclick: () => ((found = null), (next = undefined), (step = "pick"), draw()) }, "Pick again") : null,
            h("button", { class: "btn ghost", type: "button", onclick: () => close() }, "Cancel"),
          ),
        );
      }
    }
  }

  function draw() {
    const chip = eventTitle ? cut(eventTitle, 28) : "Your list";
    container.replaceChildren(h("div", { class: "card", role: "dialog", "aria-label": "Bring people into Iventis" }, header(chip), body()));
  }

  draw();

  // A Google Sheet: nothing to click, its CSV is read at once.
  if (sheetUrl) {
    send<string>({ type: "own:sheet", csvUrl: sheetUrl }).then(
      (csv) => {
        const [heads = [], ...rows] = parseCsv(csv);
        const headings = heads.map((x) => squeeze(x));
        if (!rows.length) throw new Error("This sheet has no rows under its headings yet.");
        found = { kind: "sheet", csvUrl: sheetUrl, csv, headings, values: rows };
        fields = guessColumns(headings, rows);
        step = "confirm";
        draw();
      },
    ).catch((err: unknown) => {
      message = err instanceof Error ? err.message : String(err);
      step = "error";
      draw();
    });
  }
}

async function start() {
  const ctx = await send<OwnContext>({ type: "own:ready" }).catch(() => null);
  if (!ctx) {
    window.__iventisOwn = false;
    return;
  }
  if (ctx.mode === "read") await runRead(ctx.read);
  else runPick(ctx);
}

// Put in again after a page load, or twice close together: run once.
if (!window.__iventisOwn) {
  window.__iventisOwn = true;
  start().catch((err) => console.warn("[iventis] own list:", err));
}
```

Things to understand:
- It asks the service worker `own:ready` what to do: `pick`, `read`, or nothing (then it stops).
- **Catching the click:** listeners on `document` in the **capture** phase (`true` as third argument) for `mousedown`, `mouseup`, `pointerdown`, `pointerup` and `click` stop the event before the page sees it (`preventDefault`, `stopPropagation`, `stopImmediatePropagation`), but only while picking and only outside our own card (`composedPath().includes(host)`). They are all removed in `close()`.
- **The outline** is a separate fixed `<div>` with `pointer-events: none`, so it never gets in the way of the click.
- **Imports:** from `@iventis/site-pack/own-list` and `@iventis/site-pack/attendees` (zod-free modules), never from the package root, which would pull zod into a script injected into other people's pages. After building, `grep -c zod extension/dist/own.js` must print 0.
- The card is built with guide 16's `h()` and `icon()` helpers (text always as text) in a closed shadow root, with `PANEL_CSS` plus a few rules for dropdowns, the preview and the tick box. Dropdowns and the name box are 34px high with `line-height: 34px`, so their text sits in the middle.
- A column picked for one field is freed from any other field (`onchange` in `columnSelect`).

### E5. The service worker's part: `extension/src/background/own.ts`

```ts
// extension/src/background/own.ts
/**
 * The organiser's own website or form (D-73): the service worker's part.
 *
 *   teaching    "own:pick" (side panel or popup) puts the own-list script
 *               (own.js) into the organiser's page, in "pick" mode: they click
 *               their list, confirm the columns on the page, and "own:save"
 *               saves the page in Iventis and brings the people in
 *   again       "Bring in again" (side panel) opens the page in a background
 *               tab and own.js reads it in "read" mode; the tab closes after
 *   by itself   after every page load, if the address is one of the
 *               workspace's taught pages (and Iventis may read that site),
 *               own.js reads it quietly. At most once every 5 minutes per page.
 *
 * A Google Sheet is drawn on a canvas, so its CSV export is read instead;
 * the page can't fetch it (Google sends it from another address), so this
 * does, with the organiser's own Google sign-in ("own:sheet").
 *
 * The outcome of each read is kept in session storage (KEYS.own), where the
 * side panel shows it.
 */
import type { AttendeeRecord, OwnList } from "@iventis/site-pack";
import { APP_URL } from "../config.ts";
import type { OwnSource, OwnPage, SaveAttendeesResult } from "../shared/api-types.ts";
import type { OwnContext, OwnSaved } from "../shared/messages.ts";
import { KEYS, getConnection, getSettings, type Cache, type OwnPick, type OwnRead, type ReadSummary } from "../shared/state.ts";
import { ownOrigins } from "../shared/own.ts";
import { api } from "./api.ts";

const PART = 500;
const CACHE_MS = 5 * 60_000;
const AUTO_EVERY_MS = 5 * 60_000;
const appOrigin = new URL(APP_URL).origin;

async function getOwnReads(): Promise<Record<string, OwnRead>> {
  return ((await chrome.storage.session.get(KEYS.own))[KEYS.own] as Record<string, OwnRead> | undefined) ?? {};
}
async function putOwnRead(read: OwnRead) {
  const reads = await getOwnReads();
  await chrome.storage.session.set({ [KEYS.own]: { ...reads, [read.sourceId]: read } });
}
async function updateOwnInTab(tabId: number, change: (r: OwnRead) => OwnRead): Promise<OwnRead | null> {
  const reads = await getOwnReads();
  const current = Object.values(reads).find((r) => r.tabId === tabId && r.status === "reading");
  if (!current) return null;
  const next = change(current);
  await chrome.storage.session.set({ [KEYS.own]: { ...reads, [next.sourceId]: next } });
  return next;
}
async function getPicks(): Promise<Record<string, OwnPick>> {
  return ((await chrome.storage.session.get(KEYS.ownPick))[KEYS.ownPick] as Record<string, OwnPick> | undefined) ?? {};
}

const samePage = (a: string, b: string) => {
  try {
    const x = new URL(a);
    const y = new URL(b);
    return x.origin === y.origin && x.pathname.replace(/\/$/, "") === y.pathname.replace(/\/$/, "") && x.search === y.search;
  } catch {
    return false;
  }
};

async function injectOwn(tabId: number) {
  await chrome.scripting.executeScript({ target: { tabId }, files: ["own.js"] });
}

// ---------------------------------------------------------------------------
// Teaching a list
// ---------------------------------------------------------------------------

/** "own:pick": in the given tab (the popup's, with the access its click gave), or `url` opened in a new tab. */
export async function startPick(tabId: number | undefined, url: string | undefined, eventId: string | null, eventTitle: string | null) {
  let target = tabId;
  if (url) {
    if (!/^https?:\/\//.test(url)) throw new Error("Paste the page's full address, starting with https://");
    if (new URL(url).origin === appOrigin) throw new Error("That's Iventis itself. Paste the address of your own website's page, or your Google Sheet.");
    if (!(await chrome.permissions.contains({ origins: ownOrigins(url) }))) throw new Error("Allow Iventis on that site first.");
    const tab = await chrome.tabs.create({ url: "about:blank", active: true });
    if (tab.id === undefined) throw new Error("Couldn't open a tab.");
    target = tab.id;
    await chrome.storage.session.set({ [KEYS.ownPick]: { ...(await getPicks()), [target]: { eventId, eventTitle } } });
    await chrome.tabs.update(target, { url });
    return { tabId: target };
  }
  if (target === undefined) throw new Error("Open the page with your list first.");
  const tab = await chrome.tabs.get(target);
  if (tab.url && new URL(tab.url).origin === appOrigin) throw new Error("This tab is Iventis itself. Open your own website's page (or your Google Sheet) in this tab first.");
  await chrome.storage.session.set({ [KEYS.ownPick]: { ...(await getPicks()), [target]: { eventId, eventTitle } } });
  try {
    await injectOwn(target);
  } catch {
    throw new Error("Iventis can't open this page. Allow it on this site, or reload the page and try again.");
  }
  return { tabId: target };
}

/** What the own-list script in a tab should do. */
export async function ownReady(tabId: number): Promise<OwnContext> {
  const read = Object.values(await getOwnReads()).find((r) => r.tabId === tabId && r.status === "reading");
  if (read) return { mode: "read", read, appUrl: APP_URL };
  const pick = (await getPicks())[tabId];
  if (!pick) return null;
  const events = pick.eventId ? [] : (await api<Array<{ id: string; title: string }>>("/extension/events")).map((e) => ({ id: e.id, title: e.title }));
  return { mode: "pick", ...pick, events, appUrl: APP_URL };
}

/** The pick is over (saved or closed). */
export async function pickDone(tabId: number) {
  const picks = await getPicks();
  delete picks[tabId];
  await chrome.storage.session.set({ [KEYS.ownPick]: picks });
}

/** A Google Sheet's CSV with the organiser's own Google sign-in. */
export async function fetchSheet(csvUrl: string): Promise<string> {
  if (!/^https:\/\/docs\.google\.com\/spreadsheets\/d\/[\w-]+\/export\?format=csv&gid=\d+$/.test(csvUrl)) throw new Error("That isn't a Google Sheet.");
  if (!(await chrome.permissions.contains({ origins: ownOrigins(csvUrl) }))) throw new Error("Allow Iventis to read Google Sheets first (it asks when you start).");
  const res = await fetch(csvUrl, { credentials: "include" }).catch(() => null);
  if (!res || !res.ok) throw new Error("Google didn't give the sheet. Check you're signed in to Google with an account that can see it.");
  const text = await res.text();
  if (/^\s*</.test(text)) throw new Error("Google asked to sign in. Sign in to Google, then try again.");
  return text;
}

/** Sends people to an own source in parts of 500 and adds up the answers. */
async function sendPeople(eventId: string, sourceId: string, attendees: AttendeeRecord[], skipped: number, via: OwnRead["via"], method: ReadSummary["method"], pages: number): Promise<ReadSummary> {
  const total: ReadSummary = { received: 0, newGuests: 0, alreadyGuests: 0, cancelled: 0, keptOnList: 0, newContacts: 0, skipped, method, pages, guests: { attending: 0, cancelled: 0, refunded: 0, paidMinor: 0, currency: null, readAt: null } };
  for (let i = 0; i === 0 || i < attendees.length; i += PART) {
    const part = await api<SaveAttendeesResult>(`/extension/events/${eventId}/own-sources/${sourceId}/people`, {
      method: "POST",
      body: { attendees: attendees.slice(i, i + PART), skipped: i === 0 ? skipped : 0, via },
    });
    for (const k of ["received", "newGuests", "alreadyGuests", "cancelled", "keptOnList", "newContacts"] as const) total[k] += part[k];
    total.guests = part.guests;
  }
  return total;
}

/** "own:save": the page is saved in Iventis (taught again = replaced), then its people are brought in. */
export async function saveTaught(tabId: number, m: { eventId: string; eventTitle: string; name: string; url: string; reader: OwnList; attendees: AttendeeRecord[]; skipped: number }): Promise<OwnSaved> {
  const source = await api<OwnSource>(`/extension/events/${m.eventId}/own-sources`, { method: "POST", body: { name: m.name, url: m.url, reader: m.reader } });
  const summary = await sendPeople(m.eventId, source.id, m.attendees, m.skipped, "first", m.reader.kind === "sheet" ? "export" : "table", 1);
  const now = new Date().toISOString();
  await putOwnRead({
    sourceId: source.id,
    name: source.name,
    eventId: m.eventId,
    eventTitle: m.eventTitle,
    url: m.url,
    reader: m.reader,
    tabId,
    via: "first",
    openedTab: false,
    status: "done",
    startedAt: now,
    finishedAt: now,
    result: summary,
    error: null,
  });
  await pickDone(tabId);
  await forgetOwnPages();
  return { source, summary };
}

// ---------------------------------------------------------------------------
// Reading a taught page again
// ---------------------------------------------------------------------------

async function ownPages(): Promise<OwnPage[]> {
  const cache = ((await chrome.storage.session.get(KEYS.cache))[KEYS.cache] as Cache | undefined) ?? {};
  if (cache.own && Date.now() - cache.own.at < CACHE_MS) return cache.own.data;
  const data = await api<OwnPage[]>("/extension/own-pages");
  const fresh = ((await chrome.storage.session.get(KEYS.cache))[KEYS.cache] as Cache | undefined) ?? {};
  await chrome.storage.session.set({ [KEYS.cache]: { ...fresh, own: { at: Date.now(), data } } });
  return data;
}

async function forgetOwnPages() {
  const cache = ((await chrome.storage.session.get(KEYS.cache))[KEYS.cache] as Cache | undefined) ?? {};
  delete cache.own;
  await chrome.storage.session.set({ [KEYS.cache]: cache });
}

function newRead(page: OwnPage, tabId: number, via: OwnRead["via"], openedTab: boolean): OwnRead {
  return {
    sourceId: page.id,
    name: page.name,
    eventId: page.eventId,
    eventTitle: page.eventTitle,
    url: page.url,
    reader: page.reader,
    tabId,
    via,
    openedTab,
    status: "reading",
    startedAt: new Date().toISOString(),
    finishedAt: null,
    result: null,
    error: null,
  };
}

/** "Bring in again" from the side panel (which asked for the site's permission from the click). */
export async function startOwnRead(sourceId: string) {
  if ((await getOwnReads())[sourceId]?.status === "reading") throw new Error("Iventis is already reading that page.");
  await forgetOwnPages();
  const page = (await ownPages()).find((p) => p.id === sourceId);
  if (!page) throw new Error("Iventis doesn't know that page any more. Teach it the list again.");
  if (!(await chrome.permissions.contains({ origins: ownOrigins(page.url) }))) throw new Error(`Allow Iventis on ${new URL(page.url).hostname} first.`);
  const tab = await chrome.tabs.create({ url: "about:blank", active: false });
  if (tab.id === undefined) throw new Error("Couldn't open a tab.");
  await putOwnRead(newRead(page, tab.id, "button", true));
  await chrome.tabs.update(tab.id, { url: page.url });
  return { tabId: tab.id };
}

/**
 * After a page load: a tab teaching a list, or reading one, gets own.js
 * again; any other page may be a taught page worth reading quietly.
 * Returns true when the tab was ours.
 */
export async function onOwnTabLoaded(tabId: number, url: string | undefined): Promise<boolean> {
  if (!url || !/^https?:/.test(url)) return false;
  const reading = Object.values(await getOwnReads()).find((r) => r.tabId === tabId && r.status === "reading");
  if (reading || (await getPicks())[tabId]) {
    await injectOwn(tabId).catch(() => {});
    return true;
  }
  if (new URL(url).origin === appOrigin) return false;
  if (!(await getSettings()).autoRead || !(await getConnection())) return false;
  const page = (await ownPages().catch(() => [] as OwnPage[])).find((p) => samePage(p.url, url));
  if (!page || !(await chrome.permissions.contains({ origins: ownOrigins(page.url) }))) return false;
  const last = (await getOwnReads())[page.id];
  const lastAt = Math.max(last?.finishedAt ? Date.parse(last.finishedAt) : 0, page.lastReceivedAt ? Date.parse(page.lastReceivedAt) : 0);
  if (last?.status === "reading" || Date.now() - lastAt < AUTO_EVERY_MS) return false;
  await putOwnRead(newRead(page, tabId, "auto", false));
  await injectOwn(tabId).catch(() => {});
  return true;
}

/** What own.js read in "read" mode. */
export async function ownResult(tabId: number, attendees: AttendeeRecord[], skipped: number, pages: number): Promise<ReadSummary> {
  const read = Object.values(await getOwnReads()).find((r) => r.tabId === tabId && r.status === "reading");
  if (!read) throw new Error("This read was stopped.");
  try {
    const summary = await sendPeople(read.eventId, read.sourceId, attendees, skipped, read.via, read.reader.kind === "sheet" ? "export" : "table", pages);
    await updateOwnInTab(tabId, (r) => ({ ...r, status: "done", finishedAt: new Date().toISOString(), result: summary, error: null }));
    if (read.openedTab) setTimeout(() => chrome.tabs.remove(tabId).catch(() => {}), 4000);
    return summary;
  } catch (err) {
    await ownFailed(tabId, err instanceof Error ? err.message : String(err));
    throw err;
  }
}

/** The read didn't work. A tab opened in the background comes to the front (to sign in, say). */
export async function ownFailed(tabId: number, message: string) {
  const read = await updateOwnInTab(tabId, (r) => ({ ...r, status: "failed", finishedAt: new Date().toISOString(), error: message }));
  if (read?.openedTab) await chrome.tabs.update(tabId, { active: true }).catch(() => {});
}

export async function onOwnTabRemoved(tabId: number) {
  await updateOwnInTab(tabId, (r) => ({ ...r, status: "failed", finishedAt: new Date().toISOString(), error: "The tab was closed before the list was read." }));
  await pickDone(tabId);
}

export async function dismissOwn(sourceId: string) {
  const reads = await getOwnReads();
  if (reads[sourceId]?.status === "reading") return;
  delete reads[sourceId];
  await chrome.storage.session.set({ [KEYS.own]: reads });
}
```

Wire it into `extension/src/background/service-worker.ts`:

```ts
import { dismissOwn, fetchSheet, onOwnTabLoaded, onOwnTabRemoved, ownFailed, ownReady, ownResult, pickDone, saveTaught, startOwnRead, startPick } from "./own.ts";
import type { OwnSource } from "../shared/api-types.ts";
```

In `handle()`, after the `reader:ready` case:

```ts
    // --- The organiser's own website or form (D-73) ------------------------
    case "own:pick":
      return startPick(message.tabId, message.url, message.eventId, message.eventTitle);
    case "own:list":
      return api<OwnSource[]>(`/events/${message.eventId}/own-sources`);
    case "own:read":
      return startOwnRead(message.sourceId);
    case "own:dismiss":
      return dismissOwn(message.sourceId);
    case "own:ready":
      return tabId === undefined ? null : ownReady(tabId);
    case "own:sheet":
      return fetchSheet(message.csvUrl);
    case "own:save":
      if (tabId === undefined) throw new Error("No tab.");
      return saveTaught(tabId, message);
    case "own:result":
      if (tabId === undefined) throw new Error("No tab.");
      return ownResult(tabId, message.attendees, message.skipped, message.pages);
    case "own:failed":
      if (tabId !== undefined) await ownFailed(tabId, message.message);
      return null;
    case "own:done":
      if (tabId !== undefined) await pickDone(tabId);
      return null;
```

In the `chrome.tabs.onUpdated` listener, after the platform read check:

```ts
    if (await onReadTabLoaded(tabId, tab.url)) return;
    if (!(await getJobs())[tabId] && (await onOwnTabLoaded(tabId, tab.url))) return;
```

and in `chrome.tabs.onRemoved`: `onOwnTabRemoved(tabId).catch(() => {});`.

Why the service worker fetches Google Sheets: the CSV export answers with a redirect to `*.googleusercontent.com`, which a script on the sheet's page can't read (another site, no CORS permission). The service worker can, because the organiser granted those two origins, and its request carries their Google sign-in. A response that is a web page (`<`…) means Google wants them to sign in.

### E6. The build and permissions

In `extension/scripts/build.mjs`:
- add `own: "src/content/own.ts",` to the content script entry points (and to the comment at the top);
- add `"activeTab"` to `permissions`, with a comment. It shows no warning at install. It lets the **popup** put the picker into the page the organiser is on without asking for the site first (opening the popup is the organiser's action on that tab).

```js
  // activeTab: "Bring people from this page" in the toolbar popup reads the organiser's own page without asking for the site first.
  permissions: ["storage", "scripting", "sidePanel", "downloads", "activeTab"],
```

Sites are otherwise asked for with `chrome.permissions.request` from a click, as in guide 16 (`optional_host_permissions` already covers every https and http site).

### E7. The side panel: `extension/src/sidepanel/views/OwnSources.tsx`

```tsx
// extension/src/sidepanel/views/OwnSources.tsx
/**
 * "From your own website or form" on an event in the side panel (D-73).
 *
 *   Read a list on a page   the organiser's registrations already show on one
 *                           of their pages (their website's admin list, a
 *                           Google Sheet their form fills). In the tab they're
 *                           on, or at an address they paste, Iventis asks for
 *                           that site (Chrome's prompt, from the click), then
 *                           puts the list picker on the page (content/own.ts)
 *   Bring in again          a page taught before, read again in a background tab
 *   form links              made and managed in the Iventis app (event page);
 *                           shown here with how many came in, and any problem
 *
 * The outcome of each read is in session storage (KEYS.own).
 */
import { useCallback, useEffect, useState } from "react";
import { APP_URL } from "../../config.ts";
import type { ExtensionEvent, OwnSource } from "../../shared/api-types.ts";
import { send } from "../../shared/messages.ts";
import { ownOrigins } from "../../shared/own.ts";
import { summaryLines } from "../../shared/read-summary.ts";
import { KEYS, type OwnRead } from "../../shared/state.ts";
import { Button, Icon, Notice, Spinner } from "../../ui/components.tsx";
import { timeAgo, useAction, useStored } from "../../ui/runtime.ts";
import { openApp } from "../App.tsx";

const appOrigin = new URL(APP_URL).origin;
const hostOf = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
};

export function OwnSources({ event, canList }: { event: ExtensionEvent; canList: boolean }) {
  const [sources, setSources] = useState<OwnSource[] | null>(null);
  const [asking, setAsking] = useState(false);
  const [address, setAddress] = useState("");
  const reads = useStored<Record<string, OwnRead>>("session", KEYS.own, {});
  const { busy, error, setError, run } = useAction();

  const load = useCallback(() => send<OwnSource[]>({ type: "own:list", eventId: event.id }).then(setSources, () => setSources([])), [event.id]);
  // Load again when a read finishes (a page taught or read in another tab).
  const finished = Object.values(reads).filter((r) => r.eventId === event.id && r.status !== "reading").map((r) => r.finishedAt).join();
  useEffect(() => {
    load();
  }, [load, finished]);

  /** The list on the page in this window's tab; when that tab is Iventis (or can't be seen), ask for the address. */
  const readHere = () =>
    run("pick", async () => {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      const url = tab?.url;
      if (!tab?.id || !url || !/^https?:/.test(url) || new URL(url).origin === appOrigin) {
        setAsking(true);
        return;
      }
      const granted = await chrome.permissions.request({ origins: ownOrigins(url) });
      if (!granted) throw new Error(`Iventis needs your permission to read the list on ${hostOf(url)}.`);
      await send({ type: "own:pick", tabId: tab.id, eventId: event.id, eventTitle: event.title });
    });

  const openAddress = () =>
    run("open", async () => {
      let url: URL;
      try {
        url = new URL(address.trim());
      } catch {
        throw new Error("Paste the page's full address, starting with https://");
      }
      const granted = await chrome.permissions.request({ origins: ownOrigins(url.href) });
      if (!granted) throw new Error(`Iventis needs your permission to read the list on ${hostOf(url.href)}.`);
      await send({ type: "own:pick", url: url.href, eventId: event.id, eventTitle: event.title });
      setAsking(false);
      setAddress("");
    });

  const again = (s: OwnSource) =>
    run(`again:${s.id}`, async () => {
      const granted = await chrome.permissions.request({ origins: ownOrigins(s.url!) });
      if (!granted) throw new Error(`Iventis needs your permission to read ${hostOf(s.url!)}.`);
      await send({ type: "own:read", sourceId: s.id, eventId: event.id });
    });

  return (
    <section className="card">
      <p className="eyebrow">Your own website or form</p>
      {!sources && <Spinner label="Loading…" />}
      {sources?.length === 0 && (
        <p className="small muted">
          Already taking registrations on your own website or a Google Form? Bring those people in too, so everyone is in one place.
        </p>
      )}
      {sources?.map((s) => {
        const read = reads[s.id];
        return (
          <div key={s.id} className="platform">
            <div className="between">
              <span className="row">
                <Icon name={s.kind === "page" ? "page" : "link"} size={14} />
                <span className="name">{s.name}</span>
              </span>
              <span className="small muted">{s.kind === "page" ? "Page" : "Form link"}</span>
            </div>
            <p className="guests-line">
              <Icon name="users" size={14} />
              <span>
                <b>{s.guests.attending}</b> {s.guests.attending === 1 ? "person" : "people"}
                {s.guests.readAt ? ` · last ${timeAgo(s.guests.readAt)}` : s.kind === "inbox" ? " · waiting for the first" : ""}
              </span>
            </p>
            {s.lastError && <Notice tone="warn">{s.lastError}</Notice>}
            {read?.status === "reading" && <Spinner label={`Reading ${s.name}…`} />}
            {read?.status === "done" && read.result && (
              <Notice tone="good" title={read.via === "auto" ? "Brought in when you opened the page" : "Brought in"}>
                <ul className="lines">
                  {summaryLines(read.result, s.name).map((l) => (
                    <li key={l}>{l}</li>
                  ))}
                </ul>
              </Notice>
            )}
            {read?.status === "failed" && (
              <Notice tone="bad" title="Couldn't read the page">
                <p>{read.error}</p>
              </Notice>
            )}
            {s.kind === "page" ? (
              <div className="btn-row">
                {s.url && (
                  <a className="btn secondary" href={s.url} target="_blank" rel="noopener noreferrer">
                    <Icon name="external" /> Open page
                  </a>
                )}
                <Button variant="primary" icon="refresh" busy={busy === `again:${s.id}` || read?.status === "reading"} disabled={!canList || (busy !== null && busy !== `again:${s.id}`)} onClick={() => again(s)}>
                  Bring in again
                </Button>
              </div>
            ) : (
              <p className="small muted">New registrations come in by themselves. Manage the link on the event in Iventis.</p>
            )}
          </div>
        );
      })}

      {error && <Notice tone="bad">{error}</Notice>}
      {asking ? (
        <div className="platform">
          <label className="small" htmlFor="own-address">
            Paste the address of the page where your registrations show (your website's list, or your Google Sheet).
          </label>
          <input
            id="own-address"
            className="input"
            type="url"
            inputMode="url"
            placeholder="https://"
            value={address}
            onChange={(e) => {
              setAddress(e.target.value);
              setError(null);
            }}
          />
          <div className="btn-row">
            <Button variant="primary" icon="external" busy={busy === "open"} disabled={!address.trim()} onClick={openAddress}>
              Open it
            </Button>
            <Button variant="ghost" onClick={() => setAsking(false)}>
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        <div className="btn-row" style={{ marginTop: 8 }}>
          <Button icon="users" busy={busy === "pick"} disabled={!canList} onClick={readHere}>
            Read a list on a page
          </Button>
          <Button variant="ghost" icon="link" onClick={() => openApp(`/events/${event.id}#own-forms`)}>
            Form links
          </Button>
        </div>
      )}
    </section>
  );
}
```

Add it to `EventView.tsx`, right after the "List on" card:

```tsx
import { OwnSources } from "./OwnSources.tsx";
...
      </section>
      <OwnSources event={event} canList={canList} />
```

Why "paste the address": a side panel can't see the address of a tab on a site Iventis hasn't been allowed on yet, so it can't ask for that site. When the tab is Iventis itself (the organiser came from "Open the extension"), there is nothing to read there anyway. Pasting the address lets the panel ask Chrome for exactly that site (from the click), then open it with the picker.

### E8. The popup

In `extension/src/popup/main.tsx`:

```tsx
import { useState } from "react";
import { APP_URL } from "../config.ts";
import { ownOrigins } from "../shared/own.ts";
const appOrigin = new URL(APP_URL).origin;
...
  // Someone's own page: not Iventis, not a tab Iventis is filling.
  const ownPage = !!tab?.url && /^https?:/.test(tab.url) && new URL(tab.url).origin !== appOrigin && !job;
  const [problem, setProblem] = useState<string | null>(null);

  const bringFromPage = async () => {
    if (!tab?.url) return;
    try {
      // The picker goes in first (this click gave Iventis the tab), then Chrome asks to keep the site,
      // so Iventis can read the page again later. The popup may close while Chrome asks.
      await send({ type: "own:pick", tabId: tab.id, eventId: null, eventTitle: null });
      await chrome.permissions.request({ origins: ownOrigins(tab.url) }).catch(() => false);
      window.close();
    } catch (err) {
      setProblem(err instanceof Error ? err.message : String(err));
    }
  };
```

and, above "Open the Iventis panel":

```tsx
            {ownPage && (
              <section className="card">
                <p className="eyebrow">This page</p>
                <p className="small muted">Registrations on your own website or Google Sheet? Bring them into Iventis.</p>
                <Button block icon="users" onClick={bringFromPage}>
                  Bring people from this page
                </Button>
                {problem && <p className="small" style={{ color: "var(--bad-700, #A12A2A)" }}>{problem}</p>}
              </section>
            )}
```

The order matters: the picker is sent **before** asking for the site, because Chrome's permission prompt can close the popup, and anything after it might never run.

### E9. Tests: `extension/tests/own-list.test.ts`

```ts
// extension/tests/own-list.test.ts
/**
 * Learning a list on an organiser's own page (engine/own-list.ts, D-73): the
 * click finds the rows and columns, the guess says which column is which,
 * and the saved rule reads the same people again (read.ts).
 */
import { describe, expect, it } from "vitest";
import { guessColumns, toAttendees } from "@iventis/site-pack";
import { learnList, ownTableRule } from "../src/engine/own-list.ts";
import { readRows } from "../src/engine/read.ts";

describe("a table on the organiser's admin page", () => {
  it("rows without the header, a column per cell, headings from the header row", () => {
    document.body.innerHTML = `<div class="wrap"><h1>Registrations</h1>
      <table class="wp-list-table"><thead><tr><th>Name</th><th>Email address</th><th>Phone</th><th>Company</th><th>Registered</th></tr></thead>
      <tbody>
        <tr><td>Ngozi Eze</td><td><a href="mailto:ngozi@eze.ng">ngozi@eze.ng</a></td><td>+234 803 123 4567</td><td>Andela</td><td>2026-12-20 14:05</td></tr>
        <tr><td>Tunde Bakare</td><td><a href="mailto:tunde@bakare.ng">tunde@bakare.ng</a></td><td>0803 555 0101</td><td>Paystack</td><td>2026-12-21 09:30</td></tr>
        <tr><td>Halima Yusuf</td><td><a href="mailto:halima@yusuf.ng">halima@yusuf.ng</a></td><td></td><td>Kuda</td><td>2026-12-22 18:10</td></tr>
      </tbody></table></div>`;
    const list = learnList(document.querySelectorAll("td")[6]!)!;
    expect(list.rows).toHaveLength(3);
    expect(list.headings).toEqual(["Name", "Email address", "Phone", "Company", "Registered"]);
    const fields = guessColumns(list.headings, list.values);
    expect(fields).toEqual({ email: 1, name: 0, phone: 2, orderedAt: 4 });
    const rule = ownTableRule(list, fields, [3]);
    // The saved rule finds the same rows again, the header left out.
    const { attendees, skipped } = toAttendees(readRows(document, rule), {});
    expect(skipped).toEqual([]);
    expect(attendees.map((a) => [a.name, a.email, a.phone, a.answers])).toEqual([
      ["Ngozi Eze", "ngozi@eze.ng", "+234 803 123 4567", { Company: "Andela" }],
      ["Tunde Bakare", "tunde@bakare.ng", "0803 555 0101", { Company: "Paystack" }],
      ["Halima Yusuf", "halima@yusuf.ng", null, { Company: "Kuda" }],
    ]);
  });
});

describe("repeated blocks (cards)", () => {
  it("finds the card as the row, reads labelled pieces, uses the label as the heading", () => {
    const card = (n: string, e: string, t: string) => `<div class="entry card"><h3 class="who">${n}</h3>
      <p><span class="lbl">Email:</span> <span class="val">${e}</span></p>
      <p><span class="lbl">Ticket:</span> <span class="val">${t}</span></p><p class="when">Registered Dec 21, 2026</p></div>`;
    document.body.innerHTML = `<main><section id="entries">${card("Kemi Adeyemi", "kemi@adeyemi.co", "VIP")}${card("Femi Ola", "femi@ola.ng", "Regular")}${card("Ada Obi", "ada@obi.ng", "Regular")}</section></main>`;
    const list = learnList(document.querySelectorAll(".val")[2]!)!;
    expect(list.row).toBe("#entries > div.entry.card");
    // The date line has no label: its first word becomes the heading, and only the date is read.
    expect(list.headings).toEqual(["", "Email", "Ticket", "Registered"]);
    expect(list.values[0]![3]).toBe("Dec 21, 2026");
    const fields = guessColumns(list.headings, list.values);
    expect(fields).toMatchObject({ email: 1, name: 0, ticket: 2, orderedAt: 3 });
    const { attendees } = toAttendees(readRows(document, ownTableRule(list, fields, [])), {});
    expect(attendees.map((a) => [a.name, a.email, a.ticket, a.orderedAt?.slice(0, 4)])).toEqual([
      ["Kemi Adeyemi", "kemi@adeyemi.co", "VIP", "2026"],
      ["Femi Ola", "femi@ola.ng", "Regular", "2026"],
      ["Ada Obi", "ada@obi.ng", "Regular", "2026"],
    ]);
  });

  it("leaves out a header row of the same shape, and takes the address out of a longer cell", () => {
    const row = (a: string, b: string) => `<li class="r"><span>${a}</span><span>${b}</span></li>`;
    document.body.innerHTML = `<ul id="people">${row("Name", "Contact")}${row("Bisi Ade", "Email bisi@ade.ng")}${row("Chidi Okeke", "Email chidi@okeke.ng")}</ul>`;
    const list = learnList(document.querySelectorAll("span")[3]!)!;
    expect(list.rows).toHaveLength(2);
    expect(list.headings).toEqual(["Name", "Contact"]);
    const { attendees } = toAttendees(readRows(document, ownTableRule(list, guessColumns(list.headings, list.values), [])), {});
    expect(attendees.map((a) => a.email)).toEqual(["bisi@ade.ng", "chidi@okeke.ng"]);
  });

  it("a click outside anything that repeats finds nothing", () => {
    document.body.innerHTML = `<main><h1>Welcome</h1><p>Nothing here</p></main>`;
    expect(learnList(document.querySelector("h1")!)).toBeNull();
  });
});
```

```bash
cd extension && npx vitest run && npx tsc --noEmit && npm run build
grep -c zod dist/own.js   # 0
```

---

## Part F: the web app

### F1. The section on the event page: `frontend/src/components/app/own-forms.tsx`

```tsx
// frontend/src/components/app/own-forms.tsx
"use client";

/**
 * "Your own website and forms" on the event page (D-73): registrations the
 * organiser already takes elsewhere, brought into this event's guest list.
 *
 *   Form link        a private address to paste into a form tool's webhook
 *                    setting; each new registration comes in by itself
 *   Page             a list on one of their pages (their website's admin list,
 *                    a Google Sheet), taught to the extension; shown here,
 *                    read from the extension ("Open the extension")
 */
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import type { OwnSourceDto } from "@iventis/backend/schemas/own-source";
import { FormAlert } from "@/components/auth/auth-forms";
import { CopyButton, toast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";
import { OpenExtension } from "./extension";
import { INPUT } from "./people-ui";

/** How to paste the link into each tool, step by step. */
const GUIDES: Array<{ tool: string; steps: string[] }> = [
  { tool: "Jotform", steps: ["Open your form and go to Settings › Integrations.", "Search for WebHooks and open it.", "Paste the link and press Complete integration."] },
  { tool: "Typeform", steps: ["Open your form and go to Connect › Webhooks.", "Press Add a webhook, paste the link and save.", "Turn the webhook on."] },
  { tool: "Tally", steps: ["Open your form and go to Integrations.", "Next to Webhooks press Connect.", "Paste the link as the endpoint URL and press Connect."] },
  { tool: "WPForms", steps: ["In WordPress open WPForms › your form › Settings › Webhooks (the Webhooks addon).", "Add a webhook: Request URL is the link, method POST, format JSON.", "Under Request body add the form's Name and Email fields, then Save."] },
  { tool: "Google Forms", steps: ["Google Forms can't send to a link. In the form open Responses › Link to Sheets.", "Open that Google Sheet, then press Open the extension here and choose Read a list on a page.", "Iventis reads the sheet now, and again whenever you open it."] },
  { tool: "Anything else", steps: ["Any tool that can send a webhook (Zapier, Make, Gravity Forms, Fluent Forms, Formspree…) works.", "Send a POST to the link with the person's answers, as JSON or as a form.", "It needs at least their email; name, phone and other answers are kept too."] },
];

function ago(iso: string): string {
  const min = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  if (min < 1) return "just now";
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  return h < 48 ? `${h} h ago` : `${Math.round(h / 24)} days ago`;
}

const hostOf = (url: string | null) => {
  try {
    return url ? new URL(url).hostname.replace(/^www\./, "") : "";
  } catch {
    return url ?? "";
  }
};

export function OwnForms({ eventId, initial, canManage }: { eventId: string; initial: OwnSourceDto[]; canManage: boolean }) {
  const router = useRouter();
  const [sources, setSources] = useState(initial);
  const [making, setMaking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fresh, setFresh] = useState<string | null>(null);

  async function make(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const name = String(new FormData(e.currentTarget).get("name") ?? "").trim();
    setBusy(true);
    setError(null);
    try {
      const made = await api<OwnSourceDto>(`/events/${eventId}/own-sources`, { method: "POST", body: { kind: "inbox", name } });
      setSources((all) => [...all, made]);
      setFresh(made.id);
      setMaking(false);
      toast("Form link made. Paste it into your form tool.");
    } catch (err) {
      setError(err instanceof ApiError ? (Object.values(err.fieldErrors)[0] ?? err.message) : "Couldn't make the link. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function remove(s: OwnSourceDto) {
    const what = s.kind === "inbox" ? `The form link "${s.name}" will stop working at once.` : `Iventis will stop reading "${s.name}".`;
    if (!window.confirm(`${what} People it already brought in stay on your guest list.`)) return;
    try {
      await api(`/events/${eventId}/own-sources/${s.id}`, { method: "DELETE" });
      setSources((all) => all.filter((x) => x.id !== s.id));
      router.refresh();
    } catch (err) {
      toast(err instanceof ApiError ? err.message : "Couldn't remove it. Try again.");
    }
  }

  return (
    <section id="own-forms" className="mt-6 scroll-mt-40 rounded-[28px] bg-white p-6 ring-1 ring-forest-900/10 sm:p-7">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-xl">
          <h2 className="text-xl font-bold text-forest-900">Your own website and forms</h2>
          <p className="text-sm text-ink-500">
            Already taking registrations on your own website, a Google Form or a form tool? Bring those people here too, so everyone is on one guest list.
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-3">
          {canManage && (
            <button
              type="button"
              onClick={() => {
                setMaking((m) => !m);
                setError(null);
              }}
              className="inline-flex h-10 items-center gap-2 rounded-full bg-gold-400 px-4 text-sm font-semibold text-forest-950 transition hover:bg-gold-300"
            >
              <i className="fa-regular fa-link" />
              Make a form link
            </button>
          )}
          <OpenExtension eventId={eventId} />
        </div>
      </div>

      {making && (
        <form onSubmit={make} className="mt-5 rounded-2xl bg-paper p-4">
          <label htmlFor="own-name" className="mb-1.5 block text-sm font-medium text-forest-900">
            Which form is it for?
          </label>
          <div className="flex flex-wrap gap-3">
            <input id="own-name" name="name" required maxLength={80} placeholder="Typeform, Jotform, the form on our website…" className={`${INPUT} min-w-[220px] flex-1`} />
            <button type="submit" disabled={busy} className="h-12 shrink-0 rounded-xl bg-forest-900 px-5 text-sm font-semibold text-white transition hover:bg-forest-800 disabled:opacity-60">
              {busy ? "Making…" : "Make the link"}
            </button>
          </div>
          <div className="mt-3">
            <FormAlert>{error}</FormAlert>
          </div>
        </form>
      )}

      {sources.length === 0 && !making ? (
        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          <div className="rounded-2xl border border-ink-100 p-4">
            <p className="flex items-center gap-2 font-semibold text-forest-900">
              <i className="fa-regular fa-link text-brand-600" /> A form tool
            </p>
            <p className="mt-1 text-sm text-ink-500">Jotform, Typeform, Tally, WPForms… Make a form link, paste it into the tool, and each new registration comes in by itself.</p>
          </div>
          <div className="rounded-2xl border border-ink-100 p-4">
            <p className="flex items-center gap-2 font-semibold text-forest-900">
              <i className="fa-regular fa-table-list text-brand-600" /> A list on a page
            </p>
            <p className="mt-1 text-sm text-ink-500">Your website&apos;s list of sign-ups, or the Google Sheet your Google Form fills. Open it, then show the extension the list once.</p>
          </div>
        </div>
      ) : (
        <ul className="mt-5 divide-y divide-ink-100">
          {sources.map((s) => (
            <li key={s.id} className="py-4">
              <div className="flex flex-wrap items-center gap-3">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-700">
                  <i className={s.kind === "inbox" ? "fa-regular fa-link" : "fa-regular fa-table-list"} />
                </span>
                <div className="min-w-0 flex-1">
                  <b className="block truncate text-forest-900">{s.name}</b>
                  <span className="text-xs text-ink-500">
                    {s.kind === "inbox" ? "Form link" : `List on ${hostOf(s.url)}`} · {s.guests.attending} {s.guests.attending === 1 ? "person" : "people"}
                    {s.guests.readAt ? ` · last ${ago(s.guests.readAt)}` : s.kind === "inbox" ? " · waiting for the first registration" : ""}
                  </span>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {s.inboxUrl && (
                    <CopyButton text={s.inboxUrl} className="inline-flex h-9 items-center gap-2 rounded-full bg-forest-900 px-4 text-sm font-semibold text-white hover:bg-forest-800">
                      <i className="fa-regular fa-copy" /> Copy link
                    </CopyButton>
                  )}
                  {s.kind === "page" && s.url && (
                    <a href={s.url} target="_blank" rel="noopener noreferrer" className="inline-flex h-9 items-center gap-2 rounded-full px-4 text-sm font-semibold text-forest-900 ring-1 ring-forest-900/15 hover:bg-paper">
                      <i className="fa-regular fa-arrow-up-right-from-square text-xs" /> Open page
                    </a>
                  )}
                  {canManage && (
                    <button type="button" onClick={() => remove(s)} aria-label={`Remove ${s.name}`} className="grid h-9 w-9 place-items-center rounded-full text-ink-500 hover:bg-paper hover:text-[#B42318]">
                      <i className="fa-regular fa-trash-can text-sm" />
                    </button>
                  )}
                </div>
              </div>
              {s.lastError && (
                <p className="mt-3 flex items-start gap-2 rounded-xl bg-gold-100 px-3 py-2 text-sm text-gold-700">
                  <i className="fa-regular fa-triangle-exclamation mt-0.5" />
                  <span>Last time: {s.lastError}</span>
                </p>
              )}
              {s.inboxUrl && (
                <details open={fresh === s.id} className="mt-3 rounded-2xl bg-paper px-4 py-3">
                  <summary className="cursor-pointer text-sm font-semibold text-forest-900">How to connect your form</summary>
                  <p className="mt-2 break-all rounded-xl bg-white px-3 py-2 font-mono text-xs text-forest-900 ring-1 ring-ink-100">{s.inboxUrl}</p>
                  <p className="mt-2 text-xs text-ink-500">Keep this link private: anyone who has it can add people to this event. Remove it here to stop it.</p>
                  <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {GUIDES.map((g) => (
                      <div key={g.tool} className="rounded-xl bg-white p-3 ring-1 ring-ink-100">
                        <p className="text-sm font-semibold text-forest-900">{g.tool}</p>
                        <ol className="mt-1 list-decimal space-y-1 pl-4 text-xs text-ink-700">
                          {g.steps.map((step) => (
                            <li key={step}>{step}</li>
                          ))}
                        </ol>
                      </div>
                    ))}
                  </div>
                </details>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
```

What it looks like: a white rounded section **"Your own website and forms"** under the guest list, with the line "Already taking registrations on your own website, a Google Form or a form tool? Bring those people here too, so everyone is on one guest list." On the right, **one row** of two buttons: **Make a form link** (gold pill) and **Open the extension** (guide 17's button). With no sources, two small cards explain the two ways ("A form tool", "A list on a page"). Each source is a row: icon, name, "Form link · 1 person · last 5 min ago" (or "List on lagosdesignweek.com · 6 people"), and on the right **Copy link** (dark pill) or **Open page**, and a bin icon to remove (asks first). A refused delivery shows an amber line "Last time: …". A form link has "How to connect your form" (open right after making it): the link in a code box, a privacy line, and six small cards with numbered steps for Jotform, Typeform, Tally, WPForms, Google Forms (use the sheet + the extension) and "Anything else".

### F2. The event page: `frontend/src/app/(app)/events/[id]/page.tsx`

- import `listOwnSources` and the `OwnSourceDto` type, and `OwnForms`;
- load the sources with the other data: `listOwnSources(ctx, event.id)` in the `Promise.all`, passed as `own`;
- place `<OwnForms eventId={e.id} initial={own} canManage={can.import && e.status !== "archived"} />` right after `<GuestsSection … />`;
- "Booked on other platforms" becomes **"Booked elsewhere"** ("From other platforms and your own forms: …"), its "Platform" column becomes "Where", and a row with `ownSourceId` shows the source's name:

```tsx
  const name = (b: PlatformAttendeeDto) =>
    b.ownSourceId
      ? (own.find((o) => o.id === b.ownSourceId)?.name ?? "Your own form")
      : (PLATFORM_ROW[b.platform]?.name ?? listings.find((l) => l.platform === b.platform)?.platformName ?? b.platform);
```

```bash
cd frontend && npx tsc --noEmit && cd .. && npm run lint
```

---

## Part G: try it end to end

### G1. A page like an organiser's own site

The practice server (guide 16) also serves an organiser's own registrations page: `http://127.0.0.1:4600/my-website/registrations` ("Lagos Design Week · Site admin", six people as cards with "Email:", "Phone:", "Company:", "Role:" lines and "Registered Dec 18, 2026"). It is in `extension/scripts/practice-site.mjs` (`OWN_SIGNUPS` and `ownSitePage()`), deliberately made of cards rather than a table, because that is the harder case.

1. `npm run dev` (or build and `next start`), `npm run practice-site --workspace extension`, build the extension and reload it in `chrome://extensions`.
2. Open an event in Iventis, press **Open the extension**, then **Read a list on a page**. The tab is Iventis, so paste `http://127.0.0.1:4600/my-website/registrations` and press **Open it**. (Development builds may use 127.0.0.1 without a prompt.)
3. On the page, move the pointer over the cards: the gold outline surrounds all six. Click any card.
4. The card says "Found 6 people", Email = "Email · ngozi.eze@andela.com", Full name = "Column 1: Ngozi Eze", Phone = "Phone · +234 803 412 7781", Registered on (under More columns) = "Registered · Dec 18, 2026", and "Keep the other 2 columns as their answers" (Company, Role). Name it "Lagos Design Week website" and press **Bring them in**.
5. Expected: "6 new guests on your list", "6 attending from Lagos Design Week website in all". In Iventis the six are in the guest list ("Your own form") and in "Booked elsewhere" with their company and role and registration date.
6. In the panel, press **Bring in again**: a background tab opens, reads, closes after 4 seconds; the panel shows "No changes since the last read".

### G2. A Google Sheet

Any sheet you can open works (a Google Form's responses sheet is the real case). Open it, use the popup's **Bring people from this page** (or paste its address in the panel). Chrome asks for docs.google.com and googleusercontent.com once. The card says "Reading your sheet…", then shows the columns with the sheet's own headings. A sheet with no email column says "Choose the column with their email: Iventis finds people by it." and **Bring them in** stays disabled.

### G3. A form link

Part D7.

---

## What can go wrong

| What you see | Why | Fix |
|---|---|---|
| "That isn't a list Iventis can read. Click on one of the people in the list." | The click was on something that doesn't repeat (a heading, the page background). | Click inside one person's row or card. |
| "Found 1 person" on a long list | The click picked a smaller repeated thing (a line inside one card) because no candidate held emails. | Check the list shows email addresses; "Pick again" and click on an email. |
| "Choose the column with their email" | No column is mostly addresses. | Pick the email column by hand; if the list shows no emails, Iventis can't use it. |
| "Iventis couldn't find the list on this page…" on a later read | The site asked to sign in, or the page was redesigned. | Sign in and Bring in again; or teach the list again (it replaces the old one). |
| A sheet says "Google asked to sign in" | The browser isn't signed in to a Google account that can see the sheet. | Sign in to Google in that browser. |
| The form tool's webhook log shows 422 "Nothing in what the form sent is an email address…" | The form has no email question, or the tool sends only some fields (WPForms: Request body). | Add an email question / add the email field to the webhook body. |
| 404 "This Iventis form link isn't in use any more" | The link was removed, or mistyped. | Copy the link again from the event page. |
| 429 from a form link | More than 60 deliveries a minute to one link. | Normal tools never do this; check for a loop in Zapier/Make. |
| `dist/own.js` contains zod | A content-script file imported from `@iventis/site-pack` (the package root). | Import from `@iventis/site-pack/own-list` or `/attendees`; type-only imports are fine. |
| Next pages aren't read | The site loads its next page with a full page load; the reader lives in the page. | Read each page (or ask the organiser to show more rows per page). |

## Checklist

- [ ] Migration `0010_own_sources` applied; `platform_attendees.listing_id` nullable, `own_source_id` added, check constraint present.
- [ ] `own_form` guest source everywhere (`GUEST_SOURCES`, pills, icons, guest filter, seed type).
- [ ] site-pack: `own-list.ts`, `own-list-schema.ts`, exported; tests pass.
- [ ] Guide 17's tests pass unchanged after moving the steps into `applyBookings`.
- [ ] 7 endpoints, 6 route files; `backend/tests/own-sources.test.ts` passes; OpenAPI test counts them.
- [ ] Extension: `own.js` built without zod; `activeTab` permission; side panel card; popup button; 4 own-list tests pass.
- [ ] Event page: "Your own website and forms" section, "Booked elsewhere" names own sources.
- [ ] G1, G2 (if you have a sheet) and D7 tried by hand.
