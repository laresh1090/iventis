# 07. Events: tables, API and the builder's save and publish

**Goal:** organisers can create an event, have it saved as they type, publish it once it has everything a listing needs, and see their real events on the Events page and the event page. The design's eight demo events come from the seed, so the pages still look like the design.
**Time:** about 4–6 hours.
**Before you start:** guides 01–06 are done, PostgreSQL is running, `npm test` passes (in `iventis`), and `npm run db:seed` works.

## What you will build

```
Builder (/events/new, /events/{id}/edit)
   │  800 ms after the last change
   ├─ first save:  POST  /api/v1/events            ─┐
   └─ later saves: PATCH /api/v1/events/{id}        │
   Publish button: POST  /api/v1/events/{id}/publish│
                                                     ▼
              backend/src/api/endpoints/events.ts   (shape + permission + rate limit)
                                                     ▼
              backend/src/services/events.ts         (rules, one transaction per call)
                                                     ▼
              PostgreSQL: events ─┬─ ticket_types
                                  └─ agenda_items

Events page / event page (server components)
   requireWorkspace() ─► pageContext(headers) ─► services/events.ts (no HTTP hop)
```

Words used in this guide:
- **Draft / live / past / archived:** a draft is unpublished. A published event is *live* until it ends, then *past*. *Archived* events are hidden from the board and can no longer be edited. Only the status `draft`/`published`/`archived` is stored; live and past are worked out from the dates (the *phase*).
- **Readiness:** which of the builder's nine sections are complete. Five of them (basics, date, venue, tickets, description) are required before publishing.
- **Slug:** the readable part of an address, e.g. `lagos-product-summit-2026` in `lagos-founders-meetup.iventis.co/lagos-product-summit-2026`.
- **Minor units:** money stored as whole kobo/cents (`₦15,000` is stored as `1500000`), so there are never rounding errors.
- **Wall time:** the time on the clock where the event happens (6:30 PM in Lagos), as opposed to the moment in UTC.

---

## Step 1: Readable, prefixed ids

Better Auth already makes its own ids. Our own tables use a short prefix plus 20 random characters, so an id in a log or URL says what it is (`evt_…` is an event, `tkt_…` a ticket type).

Create `backend/src/lib/id.ts`:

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

export type IdPrefix = "evt" | "tkt" | "agd";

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
```

Why the "byte ≥ 252" check: 252 is the largest multiple of 36 below 256. Using `byte % 36` on bytes 252–255 would make the first four characters slightly more likely. Throwing those bytes away keeps every character equally likely.

## Step 2: The tables

Create `backend/src/db/schema/events.ts`:

```ts
/**
 * Events and what belongs to one event: ticket types and agenda items.
 *
 * Every row carries workspace_id, and every query filters by it, so one
 * workspace can never see another's events (see services/events.ts).
 *
 * Times: starts_at / ends_at are exact moments (timestamptz, stored in UTC).
 * `timezone` (e.g. "Africa/Lagos") says how to show them to people.
 * Money: price_minor is an integer in the smallest unit (kobo, cents), with
 * the event's `currency` (D-10).
 */
import { sql } from "drizzle-orm";
import { boolean, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import { user, workspace } from "./auth.ts";

const timestamps = {
  createdAt: timestamp({ withTimezone: true, precision: 3 }).notNull().defaultNow(),
  updatedAt: timestamp({ withTimezone: true, precision: 3 })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
};

/** What the registration form asks, besides name and email (always asked). */
export type RegistrationForm = { phone: boolean; company: boolean };

export const events = pgTable(
  "events",
  {
    id: text().primaryKey(), // evt_...
    workspaceId: text()
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    // Basics
    title: text().notNull(),
    slug: text().notNull(), // unique inside one workspace; used in public page URLs
    category: text(), // conference | meetup | workshop | concert | party | panel
    format: text().notNull().default("in_person"), // in_person | online | hybrid
    summary: text(),
    description: text(),
    tags: text()
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    // Date and time
    startsAt: timestamp({ withTimezone: true, precision: 3 }),
    endsAt: timestamp({ withTimezone: true, precision: 3 }),
    timezone: text().notNull().default("Africa/Lagos"),
    // Location
    venueName: text(),
    address: text(),
    city: text(),
    onlineUrl: text(), // only sent to registered guests
    // Tickets
    currency: text().notNull().default("NGN"),
    showTicketsLeft: boolean().notNull().default(true),
    absorbFees: boolean().notNull().default(false),
    // Media: "library:<name>" for a picture from our library, or a file URL (uploads, later)
    cover: text(),
    registrationForm: jsonb()
      .$type<RegistrationForm>()
      .notNull()
      .default({ phone: true, company: true }),
    // Where the organiser wants it listed (the extension uses this in Phase 2)
    platforms: text()
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    // Lifecycle
    status: text().notNull().default("draft"), // draft | published | archived
    publishedAt: timestamp({ withTimezone: true, precision: 3 }),
    createdBy: text().references(() => user.id, { onDelete: "set null" }),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("events_workspace_slug_idx").on(t.workspaceId, t.slug),
    index("events_workspace_created_idx").on(t.workspaceId, t.createdAt, t.id),
    index("events_workspace_starts_idx").on(t.workspaceId, t.startsAt),
  ],
);

export const ticketTypes = pgTable(
  "ticket_types",
  {
    id: text().primaryKey(), // tkt_...
    workspaceId: text()
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    eventId: text()
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    name: text().notNull(),
    priceMinor: integer().notNull().default(0), // 0 = free
    capacity: integer(), // null = unlimited
    salesStart: timestamp({ withTimezone: true, precision: 3 }),
    salesEnd: timestamp({ withTimezone: true, precision: 3 }),
    position: integer().notNull().default(0),
    ...timestamps,
  },
  (t) => [index("ticket_types_event_idx").on(t.eventId, t.position)],
);

export const agendaItems = pgTable(
  "agenda_items",
  {
    id: text().primaryKey(), // agd_...
    workspaceId: text()
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    eventId: text()
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    time: text(), // "18:45", local to the event's time zone
    title: text().notNull(),
    position: integer().notNull().default(0),
    ...timestamps,
  },
  (t) => [index("agenda_items_event_idx").on(t.eventId, t.position)],
);
```

Points to notice:
- **Times are stored in UTC** (`timestamptz`) **plus the event's time zone name**. The builder sends local wall time (`2026-11-28T09:00`) and the zone (`Africa/Lagos`); the service converts. That way a viewer in London still sees "9:00 AM" for a Lagos event, and daylight saving in other zones is handled. See decision D-26.
- **Every child row carries `workspace_id` too**, so any query can be limited to one workspace without a join.
- **`on delete cascade`** from workspace → events → tickets/agenda: deleting a workspace removes everything under it.
- **The slug is unique per workspace**, not globally: two workspaces may both have a `meetup` event.
- `capacity` is `null` for "unlimited".

Add the export to `backend/src/db/schema/index.ts`:

```ts
/**
 * Database schema: every table, re-exported from one place.
 * Each area has its own file.
 *
 * auth.ts is GENERATED from src/auth/auth.ts by the Better Auth CLI
 * (`npm run auth:generate`). Never edit it by hand: change the auth config,
 * then regenerate.
 */
export * from "./auth.ts";
export * from "./email.ts";
export * from "./rate-limit.ts";
export * from "./events.ts";
```

Generate and apply the migration (in `iventis`):

```
npm run db:generate
npm run db:migrate
```

Check: `backend/src/db/migrations/0002_events.sql` exists and starts with `CREATE TABLE "agenda_items"`. If drizzle-kit gave the file another name (it picks a random one), rename the `.sql` file to `0002_events.sql` **and** change `"tag"` for index 2 in `migrations/meta/_journal.json` to `"0002_events"` *before* running `db:migrate`. Then `npm run db:studio` shows the three new tables.

The generated migration, for comparison:

```sql
CREATE TABLE "agenda_items" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"event_id" text NOT NULL,
	"time" text,
	"title" text NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "events" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"title" text NOT NULL,
	"slug" text NOT NULL,
	"category" text,
	"format" text DEFAULT 'in_person' NOT NULL,
	"summary" text,
	"description" text,
	"tags" text[] DEFAULT '{}'::text[] NOT NULL,
	"starts_at" timestamp (3) with time zone,
	"ends_at" timestamp (3) with time zone,
	"timezone" text DEFAULT 'Africa/Lagos' NOT NULL,
	"venue_name" text,
	"address" text,
	"city" text,
	"online_url" text,
	"currency" text DEFAULT 'NGN' NOT NULL,
	"show_tickets_left" boolean DEFAULT true NOT NULL,
	"absorb_fees" boolean DEFAULT false NOT NULL,
	"cover" text,
	"registration_form" jsonb DEFAULT '{"phone":true,"company":true}'::jsonb NOT NULL,
	"platforms" text[] DEFAULT '{}'::text[] NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"published_at" timestamp (3) with time zone,
	"created_by" text,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ticket_types" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"event_id" text NOT NULL,
	"name" text NOT NULL,
	"price_minor" integer DEFAULT 0 NOT NULL,
	"capacity" integer,
	"sales_start" timestamp (3) with time zone,
	"sales_end" timestamp (3) with time zone,
	"position" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "agenda_items" ADD CONSTRAINT "agenda_items_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agenda_items" ADD CONSTRAINT "agenda_items_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticket_types" ADD CONSTRAINT "ticket_types_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticket_types" ADD CONSTRAINT "ticket_types_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "agenda_items_event_idx" ON "agenda_items" USING btree ("event_id","position");--> statement-breakpoint
CREATE UNIQUE INDEX "events_workspace_slug_idx" ON "events" USING btree ("workspace_id","slug");--> statement-breakpoint
CREATE INDEX "events_workspace_created_idx" ON "events" USING btree ("workspace_id","created_at","id");--> statement-breakpoint
CREATE INDEX "events_workspace_starts_idx" ON "events" USING btree ("workspace_id","starts_at");--> statement-breakpoint
CREATE INDEX "ticket_types_event_idx" ON "ticket_types" USING btree ("event_id","position");
```

## Step 3: Rules the browser and the server share

Two small modules are needed on both sides: the builder shows "Listing 44% ready" while you type, and the server refuses to publish an incomplete event. If each side had its own copy, they would drift apart. They live in `backend/src/shared/`, which may only use plain TypeScript and browser-safe APIs: no database, no `node:` imports. See decision D-27.

Create `backend/src/shared/time.ts`:

```ts
/**
 * Time-zone helpers that work in Node and in the browser (they only use Intl).
 *
 * Organisers think in local wall time: "28 Nov, 9:00 AM in Lagos". The
 * database stores exact moments in UTC. These two functions convert between
 * the two for any IANA time zone ("Africa/Lagos", "Europe/London"...),
 * including daylight-saving changes.
 *
 * "Local" strings look like "2026-11-28T09:00" (no offset, no seconds).
 */

const LOCAL_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;

export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** Wall-clock parts of `date` as seen in `tz`. */
function partsIn(date: Date, tz: string) {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  const p = Object.fromEntries(fmt.formatToParts(date).map((x) => [x.type, x.value]));
  return { y: +p.year!, m: +p.month!, d: +p.day!, h: +p.hour!, min: +p.minute!, s: +p.second! };
}

/** Milliseconds `tz` is ahead of UTC at the moment `date` (e.g. +3_600_000 for Lagos). */
function offsetAt(date: Date, tz: string): number {
  const p = partsIn(date, tz);
  return Date.UTC(p.y, p.m - 1, p.d, p.h, p.min, p.s) - Math.floor(date.getTime() / 1000) * 1000;
}

/** "2026-11-28T09:00" in "Africa/Lagos" -> the exact moment (2026-11-28T08:00:00Z). */
export function localToUtc(local: string, tz: string): Date {
  const m = LOCAL_RE.exec(local);
  if (!m) throw new Error(`Not a local date-time: ${local}`);
  const asUtc = Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, +m[4]!, +m[5]!);
  // First guess with the offset at that wall time, then correct once in case
  // the guess landed on the other side of a daylight-saving change.
  let result = asUtc - offsetAt(new Date(asUtc), tz);
  result = asUtc - offsetAt(new Date(result), tz);
  return new Date(result);
}

/** The exact moment `date`, as wall time in `tz`: "2026-11-28T09:00". */
export function utcToLocal(date: Date, tz: string): string {
  const p = partsIn(date, tz);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${p.y}-${two(p.m)}-${two(p.d)}T${two(p.h)}:${two(p.min)}`;
}

export const LOCAL_DATETIME_RE = LOCAL_RE;
```

How `localToUtc` works: there is no built-in "wall time in zone X → UTC" function. We first pretend the wall time is UTC, ask `Intl` what the clock in the zone shows at that moment, and shift by the difference. Doing it twice fixes the hour around a daylight-saving change.

Create `backend/src/shared/event-readiness.ts`:

```ts
/**
 * Is an event ready to publish? The same rules are used by:
 *   - the event builder (section ticks and the "Listing 72% ready" bar),
 *   - the events list ("Missing: venue, tickets"),
 *   - the server, which refuses to publish an event that is not ready.
 *
 * Pure code (no database, no Node APIs), so the browser can import it too.
 */

export type ReadinessInput = {
  title: string | null;
  category: string | null;
  summary: string | null;
  description: string | null;
  format: "in_person" | "online" | "hybrid";
  startsAt: string | Date | null;
  venueName: string | null;
  cover: string | null;
  platforms: readonly string[];
  tickets: readonly { name: string | null }[];
};

/** The builder's sections, in page order. */
export const SECTIONS = [
  { key: "basics", label: "basics", requiredToPublish: true },
  { key: "when", label: "date", requiredToPublish: true },
  { key: "where", label: "venue", requiredToPublish: true },
  { key: "tickets", label: "tickets", requiredToPublish: true },
  { key: "details", label: "description", requiredToPublish: true },
  { key: "speakers", label: "speakers", requiredToPublish: false },
  { key: "media", label: "cover", requiredToPublish: false },
  { key: "form", label: "registration form", requiredToPublish: false },
  { key: "publish", label: "platforms", requiredToPublish: false },
] as const;

export type SectionKey = (typeof SECTIONS)[number]["key"];

export type Readiness = {
  sections: Record<SectionKey, boolean>;
  /** 0–100, share of sections complete (the builder's progress bar). */
  pct: number;
  /** Labels of incomplete sections, e.g. ["venue", "tickets"]. */
  missing: string[];
  /** True when every section needed to publish is complete. */
  canPublish: boolean;
  /** Labels of incomplete sections that block publishing. */
  blocking: string[];
};

const filled = (v: string | null | undefined) => !!v && v.trim() !== "";

export function readiness(e: ReadinessInput): Readiness {
  const s = {
    basics: filled(e.title) && filled(e.category) && filled(e.summary),
    when: !!e.startsAt,
    // A venue is only needed when people come in person.
    where: e.format === "online" || filled(e.venueName),
    tickets: e.tickets.length > 0 && filled(e.tickets[0]!.name),
    details: filled(e.description),
    speakers: true, // optional
    media: filled(e.cover),
    form: true, // name and email are always asked
    publish: false,
  } as Record<SectionKey, boolean>;
  s.publish = e.platforms.length > 0 && SECTIONS.every((x) => x.key === "publish" || s[x.key]);

  const done = SECTIONS.filter((x) => s[x.key]).length;
  const missing = SECTIONS.filter((x) => !s[x.key]).map((x) => x.label);
  const blocking = SECTIONS.filter((x) => x.requiredToPublish && !s[x.key]).map((x) => x.label);
  return {
    sections: s,
    pct: Math.round((done / SECTIONS.length) * 100),
    missing,
    canPublish: blocking.length === 0,
    blocking,
  };
}
```

Let the frontend import these files: add `"./shared/*": "./src/shared/*.ts"` to `exports` in `backend/package.json`:

```json
{
  "name": "@iventis/backend",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "exports": {
    "./db": "./src/db/client.ts",
    "./db/schema": "./src/db/schema/index.ts",
    "./env": "./src/env.ts",
    "./health": "./src/health.ts",
    "./auth": "./src/auth/auth.ts",
    "./auth/client": "./src/auth/client.ts",
    "./auth/session": "./src/auth/session.ts",
    "./auth/permissions": "./src/auth/permissions.ts",
    "./email": "./src/email/index.ts",
    "./auth/next": "./src/auth/next.ts",
    "./auth/cookies": "./src/auth/cookies.ts",
    "./api": "./src/api/index.ts",
    "./api/openapi": "./src/api/openapi.ts",
    "./services/*": "./src/services/*.ts",
    "./schemas/*": "./src/schemas/*.ts",
    "./shared/*": "./src/shared/*.ts"
  },
  "scripts": {
    "typecheck": "tsc --noEmit",
    "db:setup": "node --env-file-if-exists=../.env scripts/setup-db.ts",
    "db:seed": "node --env-file-if-exists=../.env scripts/seed.ts",
    "db:generate": "drizzle-kit generate",
    "db:migrate": "drizzle-kit migrate",
    "db:studio": "drizzle-kit studio",
    "auth:generate": "node --env-file-if-exists=../.env ../node_modules/auth/dist/index.mjs generate --config src/auth/auth.ts --output src/db/schema/auth.ts --yes",
    "test": "vitest run",
    "test:watch": "vitest"
  },
  "dependencies": {
    "better-auth": "^1.7.31",
    "drizzle-orm": "^0.45.4",
    "pg": "^8.23.1",
    "zod": "^4.6.7"
  },
  "devDependencies": {
    "@types/node": "^24.19.5",
    "@types/pg": "^8.23.1",
    "auth": "^1.7.31",
    "drizzle-kit": "^0.31.11",
    "typescript": "^5.9.3",
    "vitest": "^5.1.2"
  },
  "peerDependencies": {
    "next": ">=16"
  }
}
```

## Step 4: The request and response shapes

Create `backend/src/schemas/event.ts`. It holds the option lists (categories, currencies, platforms, time zones), the input schema shared by create and update, and the response shapes used in the OpenAPI document:

```ts
/**
 * Shapes of event data going in and out of the API.
 * Browser-safe: the event builder imports the option lists from here.
 */
import { z } from "zod";
import { LOCAL_DATETIME_RE, isValidTimeZone } from "../shared/time.ts";

export const EVENT_CATEGORIES = {
  conference: "Conference",
  meetup: "Meetup / networking",
  workshop: "Workshop / class",
  concert: "Concert / performance",
  party: "Party / social",
  panel: "Panel / talk",
} as const;

export const EVENT_FORMATS = ["in_person", "online", "hybrid"] as const;
export const CURRENCIES = { NGN: "₦", USD: "$", GBP: "£", KES: "KSh" } as const;
export const PLATFORMS = ["eventbrite", "luma", "meetup", "linkedin"] as const;
export const TIME_ZONES = {
  "Africa/Lagos": "(GMT+1) West Africa Time · Lagos",
  "Europe/London": "(GMT+0) London",
  "Africa/Nairobi": "(GMT+3) Nairobi",
  "America/New_York": "(GMT-5) New York",
} as const;

/** draft → published → archived. "live" and "past" are published events before / after they end. */
export const EVENT_PHASES = ["draft", "live", "past", "archived"] as const;
export type EventPhase = (typeof EVENT_PHASES)[number];

const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Use ${max} characters or fewer.`)
    .transform((v) => (v === "" ? null : v))
    .nullable();

/** Local wall time in the event's time zone, e.g. "2026-11-28T09:00". */
const localDateTime = z
  .string()
  .regex(LOCAL_DATETIME_RE, "Use a local date and time like 2026-11-28T09:00.")
  .nullable();

const ticketInput = z.object({
  id: z.string().max(40).optional().describe("Send the id to keep an existing ticket type; leave it out for a new one."),
  name: z.string().trim().min(1, "Give the ticket a name.").max(80),
  priceMinor: z.number().int().min(0).max(1_000_000_000).describe("Price in the smallest unit (kobo, cents). 0 = free."),
  capacity: z.number().int().min(1).max(1_000_000).nullable().describe("null = unlimited"),
});

const agendaInput = z.object({
  id: z.string().max(40).optional(),
  time: z.string().regex(/^\d{2}:\d{2}$/, "Use a time like 18:45.").nullable(),
  title: z.string().trim().min(1).max(200),
});

/** Everything an organiser can set. All optional, so drafts can be saved half-done. */
export const eventFieldsSchema = z
  .object({
    title: z.string().trim().min(1, "Give the event a title.").max(75, "Use 75 characters or fewer (Eventbrite's limit)."),
    category: z.enum(Object.keys(EVENT_CATEGORIES) as [keyof typeof EVENT_CATEGORIES]).nullable(),
    format: z.enum(EVENT_FORMATS),
    summary: text(140),
    description: text(20_000),
    tags: z.array(z.string().trim().min(1).max(30)).max(20),
    startsLocal: localDateTime,
    endsLocal: localDateTime,
    timezone: z.string().refine(isValidTimeZone, "Unknown time zone."),
    venueName: text(200),
    address: text(300),
    city: text(100),
    onlineUrl: z.url("Use a full link starting with https://").max(2048).nullable(),
    currency: z.enum(Object.keys(CURRENCIES) as [keyof typeof CURRENCIES]),
    showTicketsLeft: z.boolean(),
    absorbFees: z.boolean(),
    cover: z
      .string()
      .max(2048)
      .regex(/^(library:[a-z0-9-]+|https:\/\/.+)$/, "Use a library picture or an https link.")
      .nullable(),
    registrationForm: z.object({ phone: z.boolean(), company: z.boolean() }),
    platforms: z.array(z.enum(PLATFORMS)).max(PLATFORMS.length),
    tickets: z.array(ticketInput).max(20),
    agenda: z.array(agendaInput).max(50),
  })
  .partial()
  .strict();

export const createEventSchema = eventFieldsSchema;
export const updateEventSchema = eventFieldsSchema.refine((v) => Object.keys(v).length > 0, "Send at least one field to change.");
export type EventFieldsInput = z.infer<typeof eventFieldsSchema>;

export const eventParamsSchema = z.object({
  id: z.string().min(1).max(100).describe("The event id (evt_...) or its slug."),
});

export const listEventsQuery = z.object({
  phase: z.enum(["all", ...EVENT_PHASES]).default("all").describe("all = everything except archived"),
  q: z.string().trim().max(100).optional().describe("Search in title, venue and city."),
});

const readinessSchema = z.object({
  pct: z.number(),
  missing: z.array(z.string()),
  canPublish: z.boolean(),
  blocking: z.array(z.string()),
});

const ticketSchema = z.object({
  id: z.string(),
  name: z.string(),
  priceMinor: z.number(),
  capacity: z.number().nullable(),
  sold: z.number(),
});

/** One event in a list. */
export const eventSummarySchema = z.object({
  id: z.string(),
  title: z.string(),
  slug: z.string(),
  format: z.enum(EVENT_FORMATS),
  status: z.enum(["draft", "published", "archived"]),
  phase: z.enum(EVENT_PHASES),
  startsAt: z.iso.datetime().nullable(),
  endsAt: z.iso.datetime().nullable(),
  startsLocal: z.string().nullable(),
  timezone: z.string(),
  venueName: z.string().nullable(),
  city: z.string().nullable(),
  cover: z.string().nullable(),
  currency: z.string(),
  platforms: z.array(z.string()),
  capacity: z.number().nullable().describe("Sum of ticket capacities; null if any ticket is unlimited."),
  registered: z.number(),
  minPriceMinor: z.number().nullable(),
  readiness: readinessSchema,
  updatedAt: z.iso.datetime(),
});
export type EventSummaryDto = z.infer<typeof eventSummarySchema>;

/** One event with everything in it. */
export const eventSchema = eventSummarySchema.extend({
  category: z.string().nullable(),
  summary: z.string().nullable(),
  description: z.string().nullable(),
  tags: z.array(z.string()),
  endsLocal: z.string().nullable(),
  address: z.string().nullable(),
  onlineUrl: z.string().nullable(),
  showTicketsLeft: z.boolean(),
  absorbFees: z.boolean(),
  registrationForm: z.object({ phone: z.boolean(), company: z.boolean() }),
  publishedAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
  tickets: z.array(ticketSchema),
  agenda: z.array(z.object({ id: z.string(), time: z.string().nullable(), title: z.string() })),
});
export type EventDto = z.infer<typeof eventSchema>;
```

Why it is built like this:
- **One `eventFieldsSchema` for create and update.** Every field is optional (`.partial()`), because autosave sends whatever the organiser has typed so far. `.strict()` rejects unknown keys, so a typo like `titel` is a 400 error, not silently ignored.
- **Tickets and agenda are sent whole.** The builder sends the full list each time. Items with an `id` are updated, items without one are created, and anything missing is deleted.
- **Covers** are either `library:<key>` (the built-in photos) or an `https://` link. File uploads come in a later slice.

## Step 5: Errors can carry details

The publish error must tell the builder *which* sections are missing. Change `businessRule` in `backend/src/api/errors.ts` so it accepts `details`:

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
  conflict: (code: string, message: string) => new AppError(409, code, message),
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

## Step 6: The events service

Create `backend/src/services/events.ts`. This is where every rule lives; the endpoints and pages only call it.

```ts
/**
 * Event service: create, read, update, publish, archive, duplicate, delete.
 *
 * Rules that hold for every function here:
 *   - every query filters by ctx.workspace.id, so a workspace only ever sees its own events;
 *   - an event can be addressed by its id (evt_...) or its slug;
 *   - ticket types and agenda items are saved in the same transaction as the event,
 *     so a half-saved event can never exist;
 *   - a published event must stay publishable: an edit that would break that is refused.
 */
import { and, asc, eq, ilike, inArray, ne, or, sql, type SQL } from "drizzle-orm";
import { db } from "../db/client.ts";
import { agendaItems, events, ticketTypes } from "../db/schema/index.ts";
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
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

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

function toSummary(row: EventRow, tickets: TicketRow[]): EventSummaryDto {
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
    registered: 0, // guests arrive in the next slice of Phase 1
    minPriceMinor: tickets.length ? Math.min(...tickets.map((t) => t.priceMinor)) : null,
    readiness: (({ pct, missing, canPublish, blocking }) => ({ pct, missing, canPublish, blocking }))(
      readinessOf(row, tickets),
    ),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toDto(row: EventRow, tickets: TicketRow[], agenda: AgendaRow[]): EventDto {
  return {
    ...toSummary(row, tickets),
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
    tickets: tickets.map((t) => ({ id: t.id, name: t.name, priceMinor: t.priceMinor, capacity: t.capacity, sold: 0 })),
    agenda: agenda.map((a) => ({ id: a.id, time: a.time, title: a.title })),
  };
}

/** Finds an event of this workspace by id or slug, or throws 404. */
async function findRow(ctx: WorkspaceContext, idOrSlug: string, tx: Tx | typeof db = db): Promise<EventRow> {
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
  if (eventIds.length === 0) return { tickets: new Map<string, TicketRow[]>(), agenda: new Map<string, AgendaRow[]>() };
  const [ticketRows, agendaRows] = await Promise.all([
    tx.select().from(ticketTypes).where(inArray(ticketTypes.eventId, eventIds)).orderBy(asc(ticketTypes.position)),
    tx.select().from(agendaItems).where(inArray(agendaItems.eventId, eventIds)).orderBy(asc(agendaItems.position)),
  ]);
  const group = <T extends { eventId: string }>(rows: T[]) => {
    const map = new Map<string, T[]>();
    for (const r of rows) map.set(r.eventId, [...(map.get(r.eventId) ?? []), r]);
    return map;
  };
  return { tickets: group(ticketRows), agenda: group(agendaRows) };
}

export async function getEvent(ctx: WorkspaceContext, idOrSlug: string): Promise<EventDto> {
  const row = await findRow(ctx, idOrSlug);
  const { tickets, agenda } = await childrenOf([row.id]);
  return toDto(row, tickets.get(row.id) ?? [], agenda.get(row.id) ?? []);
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
  const { tickets } = await childrenOf(rows.slice(0, query.limit).map((r) => r.id));
  return toPage(rows, query.limit, (r) => r, (r) => toSummary(r, tickets.get(r.id) ?? []));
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
  const { tickets } = await childrenOf(rows.map((r) => r.id));
  const items = rows.map((r) => toSummary(r, tickets.get(r.id) ?? []));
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

/** Saves the ticket list: keeps rows whose id is sent, adds new ones, deletes the rest. */
async function saveTickets(tx: Tx, ctx: WorkspaceContext, eventId: string, list: NonNullable<EventFieldsInput["tickets"]>) {
  const existing = await tx.select({ id: ticketTypes.id }).from(ticketTypes).where(eq(ticketTypes.eventId, eventId));
  const existingIds = new Set(existing.map((t) => t.id));
  const keep = new Set<string>();
  for (const [position, t] of list.entries()) {
    const values = { name: t.name, priceMinor: t.priceMinor, capacity: t.capacity, position };
    if (t.id && existingIds.has(t.id)) {
      keep.add(t.id);
      await tx.update(ticketTypes).set(values).where(eq(ticketTypes.id, t.id));
    } else {
      await tx.insert(ticketTypes).values({ id: newId("tkt"), workspaceId: ctx.workspace.id, eventId, ...values });
    }
  }
  const remove = [...existingIds].filter((id) => !keep.has(id));
  if (remove.length) await tx.delete(ticketTypes).where(inArray(ticketTypes.id, remove));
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
  const row = await findRow(ctx, eventId, tx);
  const { tickets, agenda } = await childrenOf([eventId], tx);
  const dto = toDto(row, tickets.get(eventId) ?? [], agenda.get(eventId) ?? []);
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
    const current = await findRow(ctx, idOrSlug, tx);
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
  const row = await findRow(ctx, idOrSlug);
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
  const row = await findRow(ctx, idOrSlug);
  if (row.status !== "draft") {
    throw errors.businessRule("archive_instead", "Only drafts can be deleted. Archive this event instead.");
  }
  await db.delete(events).where(and(eq(events.id, row.id), eq(events.workspaceId, ctx.workspace.id)));
}
```

The rules, in plain words:
- **Every query is limited to `ctx.workspace.id`.** An event in another workspace is "not found" (404), never "forbidden", so ids from other workspaces reveal nothing.
- **An id or a slug** both work in `/events/{id}`: `evt_…` is looked up by id, anything else by slug.
- **The slug follows the title while the event is a draft** and is fixed once published, because by then the address has been shared (decision D-29). Clashes get `-2`, `-3`, ….
- **Changing only the time zone keeps the wall time.** 6 PM in Lagos becomes 6 PM in London, not 5 PM.
- **A published event may not become incomplete.** `finish()` checks readiness inside the same transaction; if an edit removes something required, it throws `422 event_not_ready` and the whole edit is rolled back.
- **Deleting is for drafts only.** A published event has registrations and listings pointing at it, so the answer is `422 archive_instead`.
- **Duplicate** copies everything except the dates, and the copy is always a draft.
- **The events board** (`eventBoard`) returns live events soonest first, then drafts most recently edited first, then past events newest first, plus the count per tab.

## Step 7: The endpoints

Create `backend/src/api/endpoints/events.ts`:

```ts
import {
  createEventSchema,
  eventParamsSchema,
  eventSchema,
  eventSummarySchema,
  listEventsQuery,
  updateEventSchema,
} from "../../schemas/event.ts";
import { defineEndpoint } from "../endpoint.ts";
import { pageOf, pageQuery } from "../pagination.ts";

const tag = "Events";

export const listEvents = defineEndpoint({
  id: "events.list",
  method: "GET",
  path: "/events",
  summary: "Events of the current workspace",
  tag,
  access: "workspace",
  permission: { event: ["read"] },
  query: pageQuery.extend(listEventsQuery.shape),
  response: pageOf(eventSummarySchema),
});

export const createEvent = defineEndpoint({
  id: "events.create",
  method: "POST",
  path: "/events",
  summary: "Create an event (saved as a draft)",
  description:
    "Every field is optional, so the builder can save as soon as the organiser starts typing. " +
    "Times are local to `timezone` (\"2026-11-28T09:00\").",
  tag,
  access: "workspace",
  permission: { event: ["write"] },
  body: createEventSchema,
  response: eventSchema,
  rateLimit: { max: 60, window: 60 },
});

export const getEvent = defineEndpoint({
  id: "events.get",
  method: "GET",
  path: "/events/{id}",
  summary: "One event with tickets and agenda",
  tag,
  access: "workspace",
  permission: { event: ["read"] },
  params: eventParamsSchema,
  response: eventSchema,
});

export const updateEvent = defineEndpoint({
  id: "events.update",
  method: "PATCH",
  path: "/events/{id}",
  summary: "Change an event",
  description:
    "Send only the fields that changed. `tickets` and `agenda`, when sent, replace the whole list " +
    "(keep a ticket by sending its id). A published event must stay complete: edits that would make it " +
    "incomplete are refused with 422 event_not_ready.",
  tag,
  access: "workspace",
  permission: { event: ["write"] },
  params: eventParamsSchema,
  body: updateEventSchema,
  response: eventSchema,
  rateLimit: { max: 240, window: 60 }, // autosave
});

export const publishEvent = defineEndpoint({
  id: "events.publish",
  method: "POST",
  path: "/events/{id}/publish",
  summary: "Publish an event",
  description: "422 event_not_ready with `details.missing` when required sections are incomplete.",
  tag,
  access: "workspace",
  permission: { event: ["publish"] },
  params: eventParamsSchema,
  response: eventSchema,
  successStatus: 200,
});

export const archiveEvent = defineEndpoint({
  id: "events.archive",
  method: "POST",
  path: "/events/{id}/archive",
  summary: "Archive an event (hidden from lists, kept for history)",
  tag,
  access: "workspace",
  permission: { event: ["write"] },
  params: eventParamsSchema,
  response: eventSchema,
  successStatus: 200,
});

export const duplicateEvent = defineEndpoint({
  id: "events.duplicate",
  method: "POST",
  path: "/events/{id}/duplicate",
  summary: "Copy an event into a new draft (dates cleared)",
  tag,
  access: "workspace",
  permission: { event: ["write"] },
  params: eventParamsSchema,
  response: eventSchema,
});

export const deleteEvent = defineEndpoint({
  id: "events.delete",
  method: "DELETE",
  path: "/events/{id}",
  summary: "Delete a draft",
  description: "Published events can't be deleted (422 archive_instead); archive them instead.",
  tag,
  access: "workspace",
  permission: { event: ["delete"] },
  params: eventParamsSchema,
  response: null,
});
```

Who may do what (from guide 04's permission table):

| Endpoint | Permission | Organiser | Editor | Door staff |
|---|---|---|---|---|
| list, get | `event:read` | yes | yes | yes |
| create, update, archive, duplicate | `event:write` | yes | yes | no |
| publish | `event:publish` | yes | yes | no |
| delete | `event:delete` | yes | no | no |

Register them in `backend/src/api/endpoints/index.ts`:

```ts
/**
 * Every API endpoint, in one list. The OpenAPI document is built from it,
 * so an endpoint missing here is missing from the docs.
 */
import * as events from "./events.ts";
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
};
```

## Step 8: The route files

Next.js finds API routes by folder. Each file only connects an endpoint to its service function; `handle()` (guide 05) does the rest.

`frontend/src/app/api/v1/events/route.ts`:

```ts
/** GET and POST /api/v1/events */
import { endpoints, handle } from "@iventis/backend/api";
import { createEvent, listEvents } from "@iventis/backend/services/events";

export const GET = handle(endpoints.listEvents, ({ ctx, query }) => listEvents(ctx, query));

export const POST = handle(endpoints.createEvent, ({ ctx, body }) => createEvent(ctx, body));
```

`frontend/src/app/api/v1/events/[id]/route.ts`:

```ts
/** GET, PATCH and DELETE /api/v1/events/{id} */
import { endpoints, handle } from "@iventis/backend/api";
import { deleteEvent, getEvent, updateEvent } from "@iventis/backend/services/events";

export const GET = handle(endpoints.getEvent, ({ ctx, params }) => getEvent(ctx, params.id));

export const PATCH = handle(endpoints.updateEvent, ({ ctx, params, body }) => updateEvent(ctx, params.id, body));

export const DELETE = handle(endpoints.deleteEvent, ({ ctx, params }) => deleteEvent(ctx, params.id));
```

`frontend/src/app/api/v1/events/[id]/publish/route.ts`:

```ts
/** POST /api/v1/events/{id}/publish */
import { endpoints, handle } from "@iventis/backend/api";
import { publishEvent } from "@iventis/backend/services/events";

export const POST = handle(endpoints.publishEvent, ({ ctx, params }) => publishEvent(ctx, params.id));
```

`frontend/src/app/api/v1/events/[id]/archive/route.ts`:

```ts
/** POST /api/v1/events/{id}/archive */
import { endpoints, handle } from "@iventis/backend/api";
import { archiveEvent } from "@iventis/backend/services/events";

export const POST = handle(endpoints.archiveEvent, ({ ctx, params }) => archiveEvent(ctx, params.id));
```

`frontend/src/app/api/v1/events/[id]/duplicate/route.ts`:

```ts
/** POST /api/v1/events/{id}/duplicate */
import { endpoints, handle } from "@iventis/backend/api";
import { duplicateEvent } from "@iventis/backend/services/events";

export const POST = handle(endpoints.duplicateEvent, ({ ctx, params }) => duplicateEvent(ctx, params.id));
```

Check (with the app running and a logged-in cookie jar from guide 05):

```
curl -s -b jar.txt -X POST localhost:3000/api/v1/events -H "content-type: application/json" -d '{"title":"Curl test"}'
```

returns `201` with `"slug":"curl-test"`, `"status":"draft"` and a `readiness` object. Then `POST .../events/{id}/publish` returns `422` with `"code":"event_not_ready"` and `details.missing`.

## Step 9: Pages read the service directly

The Events page and the event page are server components. Calling our own API over HTTP from the server would add a network hop for nothing, so they call the service functions directly. They need the same `WorkspaceContext` an API call would get.

Add `pageContext` at the end of `backend/src/api/context.ts` (the whole file is shown):

```ts
/**
 * Who is calling, and in which workspace.
 *
 * Every API route gets a context ("ctx") built from the request:
 *   - PublicContext     anyone; `user` may be null
 *   - UserContext       a logged-in user
 *   - WorkspaceContext  a logged-in user acting inside one workspace they belong to
 *
 * Services take a context as their first argument. Because the context is a
 * plain object, scripts (seed data) and tests can build one by hand without
 * any HTTP request.
 */
import { and, eq } from "drizzle-orm";
import { db } from "../db/client.ts";
import { membership } from "../db/schema/index.ts";
import { getSession } from "../auth/session.ts";
import { can, parseRoles, type Permission, type RoleName } from "../auth/permissions.ts";
import { errors } from "./errors.ts";

export type Access = "public" | "user" | "workspace";

export type ContextUser = { id: string; email: string; name: string; image: string | null };

export type PublicContext = {
  requestId: string;
  user: ContextUser | null;
  sessionId: string | null;
  /** The workspace saved in the login session ("current workspace"), if any. */
  activeWorkspaceId: string | null;
};
export type UserContext = PublicContext & { user: ContextUser; sessionId: string };
export type WorkspaceContext = UserContext & { workspace: { id: string; roles: RoleName[] } };

export type ContextFor<A extends Access> = A extends "workspace"
  ? WorkspaceContext
  : A extends "user"
    ? UserContext
    : PublicContext;

/** Header a client can send to pick a workspace other than the current one. */
export const WORKSPACE_HEADER = "x-workspace-id";

/** Reads the login session from the request headers (cookie). */
export async function resolveCaller(headers: Headers, requestId: string): Promise<PublicContext> {
  // Bearer tokens (extension, API clients) arrive with the extension in Phase 2.
  // Until then, refuse them clearly instead of silently ignoring them.
  if (headers.get("authorization")?.toLowerCase().startsWith("bearer ")) {
    throw errors.unauthorized("API tokens are not supported yet. Use the web app's login session.");
  }
  const result = await getSession(headers);
  if (!result) return { requestId, user: null, sessionId: null, activeWorkspaceId: null };
  return {
    requestId,
    user: {
      id: result.user.id,
      email: result.user.email,
      name: result.user.name,
      image: result.user.image ?? null,
    },
    sessionId: result.session.id,
    activeWorkspaceId: result.session.activeOrganizationId ?? null,
  };
}

/**
 * Picks the workspace for this request (header first, then the session's
 * current workspace) and checks the user is a member of it.
 */
export async function resolveWorkspace(ctx: UserContext, headers: Headers): Promise<WorkspaceContext> {
  const workspaceId = headers.get(WORKSPACE_HEADER)?.trim() || ctx.activeWorkspaceId;
  if (!workspaceId) {
    throw errors.invalidInput("Choose a workspace first.", { reason: "workspace_required" });
  }
  const [row] = await db
    .select({ role: membership.role })
    .from(membership)
    .where(and(eq(membership.organizationId, workspaceId), eq(membership.userId, ctx.user.id)))
    .limit(1);
  const roleNames = parseRoles(row?.role);
  // Same answer whether the workspace does not exist or the user is not in it,
  // so nobody can probe for other people's workspace ids.
  if (roleNames.length === 0) throw errors.forbidden("You are not a member of this workspace.");
  return { ...ctx, workspace: { id: workspaceId, roles: roleNames } };
}

/** Stops the request with 403 unless the caller's role allows `permission`. */
export function assertCan(ctx: WorkspaceContext, permission: Permission): void {
  if (!can(ctx.workspace.roles, permission)) throw errors.forbidden();
}

/**
 * For server-rendered pages: the workspace context from the request headers,
 * or why there is none ("login" / "onboarding"), so the page can redirect.
 */
export async function pageContext(
  headers: Headers,
): Promise<{ ctx: WorkspaceContext } | { redirect: "login" | "onboarding" }> {
  const caller = await resolveCaller(headers, "page");
  if (!caller.user) return { redirect: "login" };
  try {
    return { ctx: await resolveWorkspace(caller as UserContext, headers) };
  } catch {
    return { redirect: "onboarding" };
  }
}
```

Export it from `backend/src/api/index.ts`:

```ts
/** Everything an API route file needs. */
export { handle } from "./handler.ts";
export { endpoints } from "./endpoints/index.ts";
export { AppError, errors } from "./errors.ts";
export { assertCan, pageContext } from "./context.ts";
export type { PublicContext, UserContext, WorkspaceContext } from "./context.ts";
```

Install `server-only` in the frontend (in `iventis`): `npm install server-only@0.0.1 --workspace frontend`. Importing it makes the build fail if this file ever ends up in browser code.

Create `frontend/src/lib/workspace.ts`:

```ts
import "server-only";
/**
 * Server pages that show workspace data call `requireWorkspace()`.
 * It reads the login cookie, finds the current workspace and returns the
 * context that backend services expect. Without a login it redirects to
 * /login; without a workspace, to /onboarding.
 *
 * It reads request headers, so it must run inside a <Suspense> boundary
 * (Next.js cacheComponents).
 */
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { pageContext } from "@iventis/backend/api";

export async function requireWorkspace() {
  const result = await pageContext(await headers());
  if ("redirect" in result) redirect(result.redirect === "login" ? "/login" : "/onboarding");
  return result.ctx;
}
```

Because `headers()` makes a page depend on the request, every page that calls `requireWorkspace()` must call it inside a `<Suspense>` boundary (the app uses `cacheComponents`). The static frame of the page is then served instantly and the event data streams in.

The page and component changes themselves (EventCard, the builder's autosave, the event page) are frontend work and not covered step by step; see the file list in Step 12.

## Step 10: Tests

Create `backend/tests/events.test.ts`:

```ts
/**
 * Events API end to end: real route handlers, sessions and test database.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { endpoints, handle } from "../src/api/index.ts";
import * as service from "../src/services/events.ts";
import { localToUtc, utcToLocal } from "../src/shared/time.ts";
import { addMember, createWorkspace, request, resetDatabase, signIn, signUp } from "./helpers.ts";

const routes = {
  list: handle(endpoints.listEvents, ({ ctx, query }) => service.listEvents(ctx, query)),
  create: handle(endpoints.createEvent, ({ ctx, body }) => service.createEvent(ctx, body)),
  get: handle(endpoints.getEvent, ({ ctx, params }) => service.getEvent(ctx, params.id)),
  update: handle(endpoints.updateEvent, ({ ctx, params, body }) => service.updateEvent(ctx, params.id, body)),
  publish: handle(endpoints.publishEvent, ({ ctx, params }) => service.publishEvent(ctx, params.id)),
  archive: handle(endpoints.archiveEvent, ({ ctx, params }) => service.archiveEvent(ctx, params.id)),
  duplicate: handle(endpoints.duplicateEvent, ({ ctx, params }) => service.duplicateEvent(ctx, params.id)),
  remove: handle(endpoints.deleteEvent, ({ ctx, params }) => service.deleteEvent(ctx, params.id)),
};

/** Calls a route with path params, as Next.js would. */
const call = (route: (r: Request, c: { params: Promise<Record<string, string>> }) => Promise<Response>, id: string, init: Parameters<typeof request>[1]) =>
  route(request(`/events/${id}`, init), { params: Promise.resolve({ id }) });

const json = async (res: Response) => ({ status: res.status, body: await res.json() });

/** Everything needed to publish. */
const COMPLETE = {
  title: "Lagos Product Summit",
  category: "conference",
  format: "in_person",
  summary: "A day of sharp talks.",
  description: "Talks, panels and good people.",
  startsLocal: "2030-11-28T09:00",
  endsLocal: "2030-11-28T17:00",
  timezone: "Africa/Lagos",
  venueName: "Landmark Centre",
  city: "Lagos",
  tickets: [{ name: "Early bird", priceMinor: 1_500_000, capacity: 100 }],
} as const;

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

async function create(body: object, cookie = organiser) {
  return json(await routes.create(request("/events", { method: "POST", cookie, body })));
}

describe("time zones", () => {
  it("converts wall time in a zone to UTC and back, across daylight saving", () => {
    expect(localToUtc("2030-11-28T09:00", "Africa/Lagos").toISOString()).toBe("2030-11-28T08:00:00.000Z");
    expect(localToUtc("2030-07-01T09:00", "Europe/London").toISOString()).toBe("2030-07-01T08:00:00.000Z"); // summer, UTC+1
    expect(localToUtc("2030-01-01T09:00", "Europe/London").toISOString()).toBe("2030-01-01T09:00:00.000Z");
    expect(utcToLocal(new Date("2030-11-28T08:00:00Z"), "Africa/Lagos")).toBe("2030-11-28T09:00");
  });
});

describe("create and read", () => {
  it("creates a draft from almost nothing", async () => {
    const { status, body } = await create({});
    expect(status).toBe(201);
    expect(body).toMatchObject({ title: "Untitled event", status: "draft", phase: "draft", cover: "library:ballroom-setup" });
    expect(body.id).toMatch(/^evt_[0-9a-z]{20}$/);
    expect(body.readiness.canPublish).toBe(false);
  });

  it("stores local times as UTC and returns both", async () => {
    const { body } = await create(COMPLETE);
    expect(body.startsAt).toBe("2030-11-28T08:00:00.000Z");
    expect(body.startsLocal).toBe("2030-11-28T09:00");
    expect(body.capacity).toBe(100);
    expect(body.minPriceMinor).toBe(1_500_000);
    expect(body.readiness.canPublish).toBe(true);
  });

  it("gives each event a unique slug and finds it by slug", async () => {
    const a = await create({ title: "Design Meetup" });
    const b = await create({ title: "Design Meetup" });
    expect(a.body.slug).toBe("design-meetup");
    expect(b.body.slug).toBe("design-meetup-2");
    const bySlug = await json(await call(routes.get, "design-meetup-2", { cookie: organiser }));
    expect(bySlug.body.id).toBe(b.body.id);
  });

  it("rejects bad input with field-level errors", async () => {
    const { status, body } = await create({ title: "x".repeat(80), currency: "EUR", startsLocal: "28/11/2030" });
    expect(status).toBe(400);
    expect(body.error.details.issues.map((i: { path: string }) => i.path).sort()).toEqual(["currency", "startsLocal", "title"]);
  });

  it("refuses an end before the start", async () => {
    const { status, body } = await create({ startsLocal: "2030-11-28T09:00", endsLocal: "2030-11-28T08:00" });
    expect(status).toBe(422);
    expect(body.error.code).toBe("ends_before_start");
  });
});

describe("update", () => {
  it("keeps ticket ids when sent back, adds and removes others", async () => {
    const { body: e } = await create({ tickets: [{ name: "A", priceMinor: 0, capacity: 10 }, { name: "B", priceMinor: 0, capacity: 10 }] });
    const [a] = e.tickets;
    const { body } = await json(
      await call(routes.update, e.id, {
        method: "PATCH",
        cookie: organiser,
        body: { tickets: [{ id: a.id, name: "A renamed", priceMinor: 500, capacity: 20 }, { name: "C", priceMinor: 0, capacity: null }] },
      }),
    );
    expect(body.tickets.map((t: { name: string }) => t.name)).toEqual(["A renamed", "C"]);
    expect(body.tickets[0].id).toBe(a.id);
    expect(body.capacity).toBeNull(); // one ticket is unlimited
  });

  it("keeps the wall time when only the time zone changes", async () => {
    const { body: e } = await create({ startsLocal: "2030-11-28T09:00", timezone: "Africa/Lagos" });
    const { body } = await json(await call(routes.update, e.id, { method: "PATCH", cookie: organiser, body: { timezone: "Europe/London" } }));
    expect(body.startsLocal).toBe("2030-11-28T09:00");
    expect(body.startsAt).toBe("2030-11-28T09:00:00.000Z");
  });

  it("lets the slug follow the title while a draft", async () => {
    const { body: e } = await create({ title: "Old name" });
    const { body } = await json(await call(routes.update, e.id, { method: "PATCH", cookie: organiser, body: { title: "New name" } }));
    expect(body.slug).toBe("new-name");
  });
});

describe("publish", () => {
  it("422 lists what is missing", async () => {
    const { body: e } = await create({ title: "Half done" });
    const { status, body } = await json(await call(routes.publish, e.id, { method: "POST", cookie: organiser }));
    expect(status).toBe(422);
    expect(body.error.code).toBe("event_not_ready");
    expect(body.error.details.missing).toEqual(["basics", "date", "venue", "tickets", "description"]);
  });

  it("publishes a complete event, then fixes its slug and refuses edits that break it", async () => {
    const { body: e } = await create({ ...COMPLETE, title: "Ready Summit" });
    const published = await json(await call(routes.publish, e.id, { method: "POST", cookie: organiser }));
    expect(published.status).toBe(200);
    expect(published.body).toMatchObject({ status: "published", phase: "live" });

    const renamed = await json(await call(routes.update, e.id, { method: "PATCH", cookie: organiser, body: { title: "Renamed Summit" } }));
    expect(renamed.body.slug).toBe("ready-summit");

    const broken = await json(await call(routes.update, e.id, { method: "PATCH", cookie: organiser, body: { venueName: "", tickets: [] } }));
    expect(broken.status).toBe(422);
    expect(broken.body.error.details.missing).toEqual(["venue", "tickets"]);
    // The refused edit was rolled back completely.
    const after = await json(await call(routes.get, e.id, { cookie: organiser }));
    expect(after.body.venueName).toBe("Landmark Centre");
    expect(after.body.tickets).toHaveLength(1);
  });

  it("only drafts can be deleted; published ones are archived", async () => {
    const { body: draft } = await create({ title: "Throwaway" });
    expect((await call(routes.remove, draft.id, { method: "DELETE", cookie: organiser })).status).toBe(204);
    expect((await call(routes.get, draft.id, { cookie: organiser })).status).toBe(404);

    const { body: e } = await create({ ...COMPLETE, title: "Keep Me" });
    await call(routes.publish, e.id, { method: "POST", cookie: organiser });
    const refused = await json(await call(routes.remove, e.id, { method: "DELETE", cookie: organiser }));
    expect(refused.body.error.code).toBe("archive_instead");
    const archived = await json(await call(routes.archive, e.id, { method: "POST", cookie: organiser }));
    expect(archived.body.phase).toBe("archived");
  });

  it("duplicates into a dateless draft with the same tickets", async () => {
    const { body: e } = await create({ ...COMPLETE, title: "Tech Mixer" });
    const { status, body } = await json(await call(routes.duplicate, e.id, { method: "POST", cookie: organiser }));
    expect(status).toBe(201);
    expect(body).toMatchObject({ title: "Tech Mixer (copy)", status: "draft", startsAt: null, venueName: "Landmark Centre" });
    expect(body.tickets.map((t: { name: string }) => t.name)).toEqual(["Early bird"]);
    expect(body.tickets[0].id).not.toBe(e.tickets[0].id);
  });
});

describe("lists", () => {
  it("filters by phase and search, with pagination", async () => {
    const past = await create({ ...COMPLETE, title: "Old Awards", startsLocal: "2020-01-10T18:00", endsLocal: "2020-01-10T22:00" });
    await call(routes.publish, past.body.id, { method: "POST", cookie: organiser });

    const phase = async (p: string) =>
      (await json(await routes.list(request(`/events?phase=${p}&limit=100`, { cookie: organiser })))).body.data.map((e: { title: string }) => e.title);
    expect(await phase("past")).toEqual(["Old Awards"]);
    expect(await phase("live")).toEqual(["Renamed Summit"]); // renamed in the publish test
    expect(await phase("archived")).toEqual(["Keep Me"]);
    expect(await phase("all")).not.toContain("Keep Me");

    const search = await json(await routes.list(request("/events?q=landmark&limit=100", { cookie: organiser })));
    expect(search.body.data.length).toBeGreaterThan(1);

    const page1 = await json(await routes.list(request("/events?limit=2", { cookie: organiser })));
    const page2 = await json(await routes.list(request(`/events?limit=2&cursor=${page1.body.nextCursor}`, { cookie: organiser })));
    const ids = [...page1.body.data, ...page2.body.data].map((e: { id: string }) => e.id);
    expect(new Set(ids).size).toBe(4);
  });
});

describe("access", () => {
  it("other workspaces can't see or change an event, by id or slug", async () => {
    const { body: e } = await create({ title: "Private Party" });
    expect((await call(routes.get, e.id, { cookie: outsider })).status).toBe(404);
    expect((await call(routes.get, e.slug, { cookie: outsider })).status).toBe(404);
    const patch = await call(routes.update, e.id, { method: "PATCH", cookie: outsider, body: { title: "Hacked" } });
    expect(patch.status).toBe(404);
    const list = await json(await routes.list(request("/events?limit=100", { cookie: outsider })));
    expect(list.body.data).toEqual([]);
  });

  it("door staff can read events but not create, change or publish them", async () => {
    const { body: e } = await create({ title: "Door Test" });
    expect((await call(routes.get, e.id, { cookie: doorStaff })).status).toBe(200);
    expect((await create({ title: "Nope" }, doorStaff)).status).toBe(403);
    expect((await call(routes.update, e.id, { method: "PATCH", cookie: doorStaff, body: { title: "Nope" } })).status).toBe(403);
    expect((await call(routes.publish, e.id, { method: "POST", cookie: doorStaff })).status).toBe(403);
  });
});
```

Run (in `iventis`): `npm test`

Check: `Test Files 6 passed`, `Tests 54 passed`.

## Step 11: Demo events in the seed

The seed now also creates the eight events from the design. It goes through the same service functions as the API, with a context built for Amara, so the demo data obeys every rule. Dates are counted from the day you run the seed, so the four "live" events always lie in the future.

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
 * Guest and email demo data is added in the slices that create those tables.
 */
import { eq, inArray, like } from "drizzle-orm";
import { auth } from "../src/auth/auth.ts";
import type { RoleName } from "../src/auth/permissions.ts";
import { db, pool } from "../src/db/client.ts";
import { emailOutbox, invitation, rateLimit, user, workspace } from "../src/db/schema/index.ts";
import { env } from "../src/env.ts";
import type { WorkspaceContext } from "../src/api/context.ts";
import type { EventFieldsInput } from "../src/schemas/event.ts";
import { createEvent, publishEvent } from "../src/services/events.ts";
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
  for (const { publish, ...input } of DEMO_EVENTS) {
    const event = await createEvent(ctx, input);
    if (publish) await publishEvent(ctx, event.id);
  }
  return DEMO_EVENTS.length;
}

async function main() {
  refuseOutsideDevelopment();
  console.log(`Seeding ${new URL(env.DATABASE_URL).pathname.slice(1)} ...`);
  await removeDemoData();
  const seed = await createDemoData();
  const eventCount = await createDemoEvents(seed);

  console.log(`\nDemo workspace "${DEMO_WORKSPACE.name}" (${seed.workspaceId}) with ${eventCount} events`);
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

Run (in `iventis`): `npm run db:seed`

Check: the last line reads `Demo workspace "Lagos Founders Meetup" (...) with 8 events`. Log in as Amara and open `/events`: tabs show **All 8, Live 4, Drafts 2, Past 2**, and the Lagos Product Summit card links to `/events/lagos-product-summit-2026`.

## Step 12: Frontend files touched in this slice (for reference)

- `frontend/src/lib/covers.ts`: cover keys → bundled images
- `frontend/src/lib/event-format.ts`: date chips, "when" and "where" lines, money, days to go
- `frontend/src/components/app/EventCard.tsx`, `event-board.tsx`: cards and the Duplicate button
- `frontend/src/app/(app)/events/page.tsx`: the events board
- `frontend/src/app/(app)/events/[id]/page.tsx`: the event page
- `frontend/src/app/(app)/events/[id]/edit/page.tsx`: loads an event into the builder
- `frontend/src/components/app/EventBuilder.tsx`: autosave, Save draft, Publish

## Verify the whole guide
- [ ] `npm run typecheck`, `npm run lint` and `npm test` (54 tests) pass
- [ ] `npm run db:seed` ends with `... with 8 events`
- [ ] `/events` shows 8 cards with the right tabs; "Next up" is on the first live event
- [ ] `/events/new`: type a title, wait a second; the address changes to `/events/evt_…/edit` and the header says "All changes saved"
- [ ] Reload that page: everything you typed is still there
- [ ] Publish with no date: the message under the button lists what is missing
- [ ] Fill date, venue and description, Publish: you land on the event page, which shows "Live" and the right date
- [ ] Duplicate on a past card opens a copy called "… (copy)" with no dates
- [ ] Your push's GitHub Actions run is green

## Troubleshooting
- **`relation "events" does not exist`:** the migration did not run; `npm run db:migrate` (and for tests, `global-setup.ts` migrates `iventis_test` automatically).
- **`422 ends_before_start`:** the end time is before the start time in the event's time zone.
- **Publishing says "date" is missing although you picked one:** the date field sends nothing until both the date and the time are filled.
- **Online events stay "venue missing":** the online link is only saved once it is a complete link such as `https://zoom.us/j/123`; a half-typed one is skipped.
- **The page throws "Uncached data was accessed outside of `<Suspense>`":** a component calls `requireWorkspace()` without a `<Suspense>` around it (Step 9).
- **`Module not found: @iventis/backend/shared/...`:** the `./shared/*` export is missing from `backend/package.json` (Step 3).
- **Disk full during `next build` ("There is not enough space on the disk"):** the build itself may still finish; free space and delete `frontend/.next/cache`. `npm cache verify` removes stale downloads from npm's cache safely.

## Versions used
- Next.js 16.5.3, React 19.3.1, drizzle-orm 0.45.4, drizzle-kit 0.31.11, zod 4.6.7, vitest 5.1.2
- server-only 0.0.1
