# 13. Event pages: the public page, registering on it, page style and visits

**Goal:** every published event gets its own public web page, where guests read about it and register themselves:
- `/e/<workspace>/<event>`: the event's page (cover, date, place, countdown, agenda, speakers, how to get there) with a **registration form**. A new guest goes straight to their ticket (the QR code from guide 10) and gets it by email;
- `/e/<workspace>`: the organiser's own page listing their published events;
- the rules for guests registering themselves: sale dates (D-47), quantity, **invite-only tickets** that never show on the page, free tickets only until payments are connected, and the questions the organiser turned on;
- **Registration pages** screen (`/pages`): page style saved for the whole workspace (look, button colour, what to show), a live phone preview of the next event, and every event's page with **visits** and **signed up %**;
- "Open page" and "Copy link" on the event page, and "Open page" on the dashboard's Next up card, now work.

**Time:** about 4–5 hours.

**Before you start:** guide 12 is done, `npm test` passes (121 tests) and `npm run db:seed` works.

## What you will build

```
Guest's browser                                        Organiser (logged in)
   │ GET /e/lagos-founders-meetup/design-meetup-14         │ /pages: style editor, list
   ▼                                                        ▼
publicPage(workspaceSlug, eventSlug)               PATCH /api/v1/workspaces/current/page-settings
   │  published or archived events only (drafts: 404)    GET  /api/v1/pages (visits, sign-ups)
   │  hidden tickets, guest names, online link never sent
   ▼
Page drawn on the server ── ViewBeacon: POST /api/v1/pages/{ws}/{event}/views (once per tab session)
   │
   │ Register
   ▼
POST /api/v1/pages/{ws}/{event}/registrations      (10 per IP per 10 minutes)
   │  honeypot filled?           → pretend "already registered", save nothing
   │  event over / archived?     → 422 registration_closed
   │  asked questions empty?     → 400 (phone, company)
   │  lock the event's tickets   (same lock as guides 08 and 10)
   │  hidden ticket?             → 422 ticket_not_found
   │  paid ticket?               → 422 payment_not_available   (D-52)
   │  not on sale now?           → 422 ticket_not_on_sale / sold_out
   │  contact + registration (source "page", added by nobody)
   ▼
new guest      → { status: "registered", ticketPath: "/t/<code>" } + ticket email
already there  → { status: "already_registered", ticketPath: null } + ticket emailed again (3 per hour)
```

Words used in this guide:
- **Event page:** the public page of one event. Anyone with the link can open it; no login.
- **Organiser page:** the public page listing one workspace's published events. Only that workspace's events: Iventis has no browsing across organisers (D-12).
- **Invite-only ticket** (`hidden`): a ticket type that never appears on the event page and can't be taken there. The team gives it: adding a guest, an import, a walk-in.
- **Honeypot:** a form field people never see (moved off screen). Bots that fill every field fill it too; the server then quietly does nothing.
- **Visit:** the page opened in a browser that runs scripts. Counted once per browser tab session, so a reload doesn't count twice and link previews (which don't run scripts) don't count at all.
- **Signed up %:** guests who registered *on the page* (source `page`, still registered) ÷ visits.

Decisions for this guide: D-51 to D-56 in `DECISIONS.md`.

---

## Step 1: Tables and a column

### Page settings and visits (new file)

```ts
/**
 * Event pages: the public page of each published event, at
 * /e/<workspace slug>/<event slug>, where guests read about it and register.
 *
 *   page_settings  how a workspace's pages look (one row per workspace; no row
 *                  means the defaults). Edited on the Pages screen.
 *   page_views     visits per event per day, counted when the page opens in a
 *                  browser (see services/pages.ts). Feeds "visits" and
 *                  "signed up" on the Pages screen, and analytics later.
 */
import { boolean, date, integer, pgTable, primaryKey, text, timestamp } from "drizzle-orm/pg-core";
import { workspace } from "./auth.ts";
import { events } from "./events.ts";

export const pageSettings = pgTable("page_settings", {
  workspaceId: text()
    .primaryKey()
    .references(() => workspace.id, { onDelete: "cascade" }),
  theme: text().notNull().default("photo"), // photo | dark | light
  accent: text().notNull().default("#0E8F62"), // the button colour, one of PAGE_ACCENTS
  showCountdown: boolean().notNull().default(true),
  showGoing: boolean().notNull().default(true),
  // Both this and the event's own showTicketsLeft must be on for "Only 9 left" to show.
  showTicketsLeft: boolean().notNull().default(true),
  updatedAt: timestamp({ withTimezone: true, precision: 3 })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

export const pageViews = pgTable(
  "page_views",
  {
    workspaceId: text()
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    eventId: text()
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    day: date().notNull(), // UTC day
    views: integer().notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.eventId, t.day] })],
);
```

Add it to `backend/src/db/schema/index.ts`: `export * from "./pages.ts";`

Why one `page_settings` row per workspace and no row by default: a workspace that never opened the Pages screen simply gets the defaults (`DEFAULT_PAGE_SETTINGS`, Step 2). The first change creates the row (an "upsert").

Why visits per **day** and not one counter: the analytics screen (Phase 3) draws visits over time, and a row per event per day stays small (a busy event for a year is 365 rows).

### Invite-only tickets

In `backend/src/db/schema/events.ts`, inside `ticketTypes`, after `salesEnd`:

```ts
    // Hidden tickets never show on the event page; only the team can give them (guests, imports, walk-ins).
    hidden: boolean().notNull().default(false),
```

### The migration

From `backend/`: `npm run db:generate -- --name event_pages`. It writes:

```sql
CREATE TABLE "page_settings" (
	"workspace_id" text PRIMARY KEY NOT NULL,
	"theme" text DEFAULT 'photo' NOT NULL,
	"accent" text DEFAULT '#0E8F62' NOT NULL,
	"show_countdown" boolean DEFAULT true NOT NULL,
	"show_going" boolean DEFAULT true NOT NULL,
	"show_tickets_left" boolean DEFAULT true NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "page_views" (
	"workspace_id" text NOT NULL,
	"event_id" text NOT NULL,
	"day" date NOT NULL,
	"views" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "page_views_event_id_day_pk" PRIMARY KEY("event_id","day")
);
--> statement-breakpoint
ALTER TABLE "ticket_types" ADD COLUMN "hidden" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "page_settings" ADD CONSTRAINT "page_settings_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "page_views" ADD CONSTRAINT "page_views_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "page_views" ADD CONSTRAINT "page_views_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE cascade ON UPDATE no action;
```

Apply it: `npm run db:migrate`.

## Step 2: Request and response shapes

```ts
/**
 * Shapes of event-page data going in and out of the API.
 *
 * Two audiences:
 *   - guests (no login): read a published event's page and register on it;
 *   - organisers: set how their pages look and see each page's visits.
 */
import { z } from "zod";
import { slugSchema } from "./workspace.ts";
import { EVENT_FORMATS, EVENT_PHASES, SALE_STATES } from "./event.ts";

export const PAGE_THEMES = ["photo", "dark", "light"] as const;
export type PageTheme = (typeof PAGE_THEMES)[number];
/** The button colours offered on the Pages screen (the same five as the design). */
export const PAGE_ACCENTS = ["#0E8F62", "#E8B04B", "#C2255C", "#5F3DC4", "#1864AB"] as const;

// ---------------------------------------------------------------- style (organisers)

export const pageSettingsSchema = z.object({
  theme: z.enum(PAGE_THEMES).describe("photo (cover picture on top), dark or light"),
  accent: z.enum(PAGE_ACCENTS).describe("Colour of the Register button and icons."),
  showCountdown: z.boolean(),
  showGoing: z.boolean().describe('Show how many people are going ("412 going"). Never names.'),
  showTicketsLeft: z
    .boolean()
    .describe('Show "Only 9 left" on limited tickets. The event\'s own "Show tickets left" must be on too.'),
});
export type PageSettingsDto = z.infer<typeof pageSettingsSchema>;
export const DEFAULT_PAGE_SETTINGS: PageSettingsDto = {
  theme: "photo",
  accent: "#0E8F62",
  showCountdown: true,
  showGoing: true,
  showTicketsLeft: true,
};

export const updatePageSettingsSchema = pageSettingsSchema
  .partial()
  .strict()
  .refine((v) => Object.keys(v).length > 0, "Send at least one field to change.");
export type UpdatePageSettingsInput = z.infer<typeof updatePageSettingsSchema>;

/** One event's page on the Pages screen. */
export const pageListItemSchema = z.object({
  eventId: z.string(),
  title: z.string(),
  status: z.enum(["draft", "published", "archived"]),
  phase: z.enum(EVENT_PHASES),
  cover: z.string().nullable(),
  path: z.string().describe("The page's address on this site, e.g. /e/lagos-founders/product-summit"),
  visits: z.number().describe("Times the page was opened in a browser."),
  pageSignups: z.number().describe("Guests who registered on the page itself (source page), still registered."),
});
export type PageListItemDto = z.infer<typeof pageListItemSchema>;

// ---------------------------------------------------------------- the public page (guests)

export const pageParamsSchema = z.object({
  workspace: slugSchema,
  event: z.string().min(1).max(100).regex(/^[a-z0-9-]+$/, "Not an event address."),
});

const publicTicketSchema = z.object({
  id: z.string(),
  name: z.string(),
  priceMinor: z.number(),
  saleState: z.enum(SALE_STATES),
  salesStart: z.iso.datetime().nullable(),
  salesEnd: z.iso.datetime().nullable(),
  left: z.number().nullable().describe("Places left, only when the organiser shows it and the ticket is limited."),
});

export const publicPageSchema = z.object({
  workspace: z.object({ name: z.string(), slug: z.string(), logoUrl: z.string().nullable() }),
  style: pageSettingsSchema,
  event: z.object({
    title: z.string(),
    slug: z.string(),
    category: z.string().nullable(),
    format: z.enum(EVENT_FORMATS),
    summary: z.string().nullable(),
    description: z.string().nullable(),
    tags: z.array(z.string()),
    startsAt: z.iso.datetime().nullable(),
    endsAt: z.iso.datetime().nullable(),
    timezone: z.string(),
    venueName: z.string().nullable(),
    address: z.string().nullable(),
    city: z.string().nullable(),
    cover: z.string().nullable().describe('"library:<name>", "file:fil_..." or an https link'),
    currency: z.string(),
    registrationForm: z.object({ phone: z.boolean(), company: z.boolean() }),
  }),
  going: z.number().nullable().describe("Registered guests, or null when the organiser hides it."),
  tickets: z.array(publicTicketSchema).describe("Visible tickets only (hidden ones never leave the server)."),
  agenda: z.array(z.object({ time: z.string().nullable(), title: z.string() })),
  speakers: z.array(
    z.object({ name: z.string(), role: z.string().nullable(), bio: z.string().nullable(), photoUrl: z.string().nullable() }),
  ),
  registration: z.object({
    open: z.boolean(),
    closedReason: z.enum(["event_over", "archived"]).nullable(),
  }),
});
export type PublicPageDto = z.infer<typeof publicPageSchema>;

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Use ${max} characters or fewer.`)
    .nullish()
    .transform((v) => v || null);

export const registerOnPageSchema = z
  .object({
    ticketTypeId: z.string().min(1, "Choose a ticket.").max(40),
    name: z.string().trim().min(1, "Enter your name.").max(120, "Use 120 characters or fewer."),
    email: z.email("Enter a valid email address.").max(254).transform((v) => v.toLowerCase()),
    phone: optionalText(40),
    company: optionalText(120),
    jobTitle: optionalText(120),
    // A field people never see. Bots that fill every field fill this one too.
    website: z.string().max(500).optional(),
  })
  .strict();
export type RegisterOnPageInput = z.infer<typeof registerOnPageSchema>;

export const registerOnPageResult = z.object({
  status: z
    .enum(["registered", "already_registered"])
    .describe("already_registered: the ticket is emailed again instead of shown, so nobody can fetch someone else's ticket by typing their email."),
  ticketPath: z.string().nullable().describe("/t/<code> for a new registration; null otherwise."),
  message: z.string(),
});
export type RegisterOnPageResult = z.infer<typeof registerOnPageResult>;

// ---------------------------------------------------------------- the organiser's page (guests)

const organiserEventSchema = z.object({
  title: z.string(),
  slug: z.string(),
  summary: z.string().nullable(),
  format: z.enum(EVENT_FORMATS),
  startsAt: z.iso.datetime().nullable(),
  timezone: z.string(),
  venueName: z.string().nullable(),
  city: z.string().nullable(),
  cover: z.string().nullable(),
});

export const organiserPageSchema = z.object({
  workspace: z.object({ name: z.string(), slug: z.string(), logoUrl: z.string().nullable() }),
  style: pageSettingsSchema,
  upcoming: z.array(organiserEventSchema).describe("Published events not over yet, soonest first."),
  past: z.array(organiserEventSchema).describe("The 6 most recent events that are over."),
});
export type OrganiserPageDto = z.infer<typeof organiserPageSchema>;

export const organiserParamsSchema = z.object({ workspace: slugSchema });
```

Things to notice:
- `PAGE_ACCENTS` is a fixed list (the design's five colours), not any hex colour. A page's text colour on the button is chosen per colour (dark text on gold, white on the rest), which only works for colours we know.
- `publicPageSchema` is everything the public page needs and **nothing more**. Compare it with `eventSchema`: no `onlineUrl` (the join link is for registered guests), no ticket `capacity` or `sold`, no guest names, no hidden tickets.
- `registerOnPageSchema` lower-cases the email and turns empty optional fields into `null`. `.strict()` refuses unknown fields, so nobody can send `source` or `ticketCode`.
- `website` is the honeypot.

### Tickets in the event shapes

In `backend/src/schemas/event.ts`:
- the ticket **input** gains `hidden` (optional; left out = unchanged, like the sale dates, so older clients can't reset it):

```ts
  hidden: z
    .boolean()
    .optional()
    .describe("true = not shown on the event page; only your team can give it. Left out = unchanged (new tickets: false)."),
```

- the ticket **output** gains `hidden: z.boolean().describe("Not shown on the event page."),`

In `backend/src/services/events.ts`:
- `saveTickets()` adds `...(t.hidden !== undefined ? { hidden: t.hidden } : {}),` to `values`;
- `toDto()` adds `hidden: t.hidden,` to each ticket;
- `duplicateEvent()` copies it: `tickets: source.tickets.map(({ name, priceMinor, capacity, hidden }) => ({ name, priceMinor, capacity, hidden })),`
- `toDto` and `childrenOf` become `export`ed, so the page service can reuse them.

## Step 3: Let guests be added by nobody

`register()` in `backend/src/services/guests.ts` took the logged-in team member's context only to fill `workspace_id` and `added_by`. A guest registering themselves has no team member, so it now takes a small "who is adding" value instead:

```ts
/** Who is adding guests: a team member, or nobody (a guest registering on the event page). */
export type AddedBy = { workspaceId: string; userId: string | null };
const teamMember = (ctx: WorkspaceContext): AddedBy => ({ workspaceId: ctx.workspace.id, userId: ctx.user.id });

export async function register(
  tx: Tx,
  by: AddedBy,
  event: EventRow,
  entries: { contactId: string; ticketTypeId: string | null }[],
  source: GuestSource,
): Promise<Set<string>> {
  …
          workspaceId: by.workspaceId,
  …
          addedBy: by.userId,
```

The two existing callers (`addGuest`, `importGuests`) pass `teamMember(ctx)`. `lockTickets` and `assertCapacity` become `export`ed too. Nothing else in the guest service changes, so the quantity rule (two people can never both take the last place) covers the event page as well.

Add `"ticket"` to `EmailKind` in `backend/src/email/index.ts`:

```ts
export type EmailKind = "magic_link" | "reset_password" | "invitation" | "ticket";
```

## Step 4: The pages service

```ts
/**
 * Event pages: the public page of a published event, and registering on it.
 *
 * Address: /e/<workspace slug>/<event slug>. Both slugs are fixed once the
 * event is published (services/events.ts), so shared links keep working.
 *
 * Rules for guests registering themselves (organisers are not held to the
 * sale-date rules, D-47):
 *   - only published events take registrations, and only until the event ends;
 *   - only visible tickets (hidden ones are for the team to give);
 *   - only tickets on sale now: inside their sale dates and not sold out;
 *   - only free tickets until online payments are connected (D-52);
 *   - the questions the organiser turned on (phone, company) must be answered;
 *   - a person already registered gets their ticket by email, never on screen,
 *     so nobody can fetch someone else's ticket by typing their email (D-53).
 *
 * Everything here works without a login. Nothing private leaves the server:
 * no guest names, no online link (that goes to registered guests only), no
 * hidden tickets.
 */
import { and, asc, count, desc, eq, inArray, sql, sum } from "drizzle-orm";
import { db } from "../db/client.ts";
import { events, pageSettings, pageViews, registrations, workspace } from "../db/schema/index.ts";
import type { WorkspaceContext } from "../api/context.ts";
import { errors } from "../api/errors.ts";
import { consume } from "../api/rate-limit.ts";
import { sendEmail } from "../email/index.ts";
import { env } from "../env.ts";
import { refToUrl } from "../schemas/file.ts";
import {
  DEFAULT_PAGE_SETTINGS,
  type OrganiserPageDto,
  type PageListItemDto,
  type PageSettingsDto,
  type PublicPageDto,
  type RegisterOnPageInput,
  type RegisterOnPageResult,
  type UpdatePageSettingsInput,
} from "../schemas/page.ts";
import { saleState } from "../shared/tickets.ts";
import { childrenOf, phaseOf } from "./events.ts";
import { assertCapacity, lockTickets, register } from "./guests.ts";
import { upsertContacts } from "./people.ts";

type EventRow = typeof events.$inferSelect;
type WorkspaceRow = typeof workspace.$inferSelect;

/** The page's address on this site. */
export const eventPagePath = (workspaceSlug: string, eventSlug: string) => `/e/${workspaceSlug}/${eventSlug}`;

// ---------------------------------------------------------------- style

function toSettings(row: typeof pageSettings.$inferSelect | undefined): PageSettingsDto {
  if (!row) return { ...DEFAULT_PAGE_SETTINGS };
  return {
    theme: row.theme as PageSettingsDto["theme"],
    accent: row.accent as PageSettingsDto["accent"],
    showCountdown: row.showCountdown,
    showGoing: row.showGoing,
    showTicketsLeft: row.showTicketsLeft,
  };
}

async function settingsOf(workspaceId: string): Promise<PageSettingsDto> {
  const [row] = await db.select().from(pageSettings).where(eq(pageSettings.workspaceId, workspaceId)).limit(1);
  return toSettings(row);
}

/** GET /workspaces/current/page-settings */
export async function getPageSettings(ctx: WorkspaceContext): Promise<PageSettingsDto> {
  return settingsOf(ctx.workspace.id);
}

/** PATCH /workspaces/current/page-settings: changes only the fields sent. */
export async function updatePageSettings(ctx: WorkspaceContext, input: UpdatePageSettingsInput): Promise<PageSettingsDto> {
  const [row] = await db
    .insert(pageSettings)
    .values({ workspaceId: ctx.workspace.id, ...DEFAULT_PAGE_SETTINGS, ...input })
    .onConflictDoUpdate({ target: pageSettings.workspaceId, set: { ...input, updatedAt: sql`now()` } })
    .returning();
  return toSettings(row);
}

/**
 * GET /pages: every event's page with its visits and sign-ups. Live events
 * first (soonest first), then drafts, then past ones; archived events are left out.
 */
export async function listPages(ctx: WorkspaceContext): Promise<PageListItemDto[]> {
  const [ws] = await db.select({ slug: workspace.slug }).from(workspace).where(eq(workspace.id, ctx.workspace.id));
  const rows = await db
    .select()
    .from(events)
    .where(and(eq(events.workspaceId, ctx.workspace.id), inArray(events.status, ["draft", "published"])));
  const ids = rows.map((r) => r.id);
  const [visits, signups] = ids.length
    ? await Promise.all([
        db
          .select({ eventId: pageViews.eventId, n: sum(pageViews.views).mapWith(Number) })
          .from(pageViews)
          .where(inArray(pageViews.eventId, ids))
          .groupBy(pageViews.eventId),
        db
          .select({ eventId: registrations.eventId, n: count() })
          .from(registrations)
          .where(
            and(
              inArray(registrations.eventId, ids),
              eq(registrations.source, "page"),
              eq(registrations.status, "registered"),
            ),
          )
          .groupBy(registrations.eventId),
      ])
    : [[], []];
  const visitsOf = new Map(visits.map((v) => [v.eventId, v.n]));
  const signupsOf = new Map(signups.map((v) => [v.eventId, v.n]));
  const order = { live: 0, draft: 1, past: 2, archived: 3 } as const;
  const time = (r: EventRow) => r.startsAt?.getTime() ?? Number.MAX_SAFE_INTEGER;
  return rows
    .map((r) => ({ row: r, phase: phaseOf(r) }))
    .sort((a, b) =>
      order[a.phase] - order[b.phase] ||
      (a.phase === "past" ? time(b.row) - time(a.row) : time(a.row) - time(b.row)),
    )
    .map(({ row, phase }) => ({
      eventId: row.id,
      title: row.title,
      status: row.status as PageListItemDto["status"],
      phase,
      cover: row.cover,
      path: eventPagePath(ws!.slug, row.slug),
      visits: visitsOf.get(row.id) ?? 0,
      pageSignups: signupsOf.get(row.id) ?? 0,
    }));
}

// ---------------------------------------------------------------- the public page

/** A published (or archived) event by its two slugs. Drafts don't exist for the public. */
async function findPageEvent(workspaceSlug: string, eventSlug: string): Promise<{ event: EventRow; ws: WorkspaceRow }> {
  const [row] = await db
    .select({ event: events, ws: workspace })
    .from(events)
    .innerJoin(workspace, eq(workspace.id, events.workspaceId))
    .where(
      and(
        eq(workspace.slug, workspaceSlug),
        eq(events.slug, eventSlug),
        inArray(events.status, ["published", "archived"]),
      ),
    )
    .limit(1);
  if (!row) throw errors.notFound("page_not_found", "This event page doesn't exist, or isn't published yet.");
  return row;
}

/** Why registration is closed, or null while it is open. */
function closedReason(event: EventRow, now: Date): PublicPageDto["registration"]["closedReason"] {
  if (event.status === "archived") return "archived";
  const end = event.endsAt ?? event.startsAt;
  return end && now >= end ? "event_over" : null;
}

/** GET /pages/{workspace}/{event}: everything the public page shows. */
export async function publicPage(workspaceSlug: string, eventSlug: string, now = new Date()): Promise<PublicPageDto> {
  const { event, ws } = await findPageEvent(workspaceSlug, eventSlug);
  const [style, children] = await Promise.all([settingsOf(ws.id), childrenOf([event.id], db, true)]);
  const tickets = children.tickets.get(event.id) ?? [];
  const guests = children.guests.get(event.id);
  const sold = (id: string) => guests?.byTicket.get(id) ?? 0;
  const showLeft = style.showTicketsLeft && event.showTicketsLeft;
  const reason = closedReason(event, now);
  return {
    workspace: { name: ws.name, slug: ws.slug, logoUrl: ws.logo },
    style,
    event: {
      title: event.title,
      slug: event.slug,
      category: event.category,
      format: event.format as PublicPageDto["event"]["format"],
      summary: event.summary,
      description: event.description,
      tags: event.tags,
      startsAt: event.startsAt?.toISOString() ?? null,
      endsAt: event.endsAt?.toISOString() ?? null,
      timezone: event.timezone,
      venueName: event.venueName,
      address: event.address,
      city: event.city,
      cover: event.cover,
      currency: event.currency,
      registrationForm: event.registrationForm,
    },
    going: style.showGoing ? (guests?.total ?? 0) : null,
    tickets: tickets
      .filter((t) => !t.hidden)
      .map((t) => ({
        id: t.id,
        name: t.name,
        priceMinor: t.priceMinor,
        saleState: saleState({ ...t, sold: sold(t.id) }, event.endsAt ?? event.startsAt, now),
        salesStart: t.salesStart?.toISOString() ?? null,
        salesEnd: t.salesEnd?.toISOString() ?? null,
        left: showLeft && t.capacity !== null ? Math.max(0, t.capacity - sold(t.id)) : null,
      })),
    agenda: (children.agenda.get(event.id) ?? []).map((a) => ({ time: a.time, title: a.title })),
    speakers: (children.speakers.get(event.id) ?? []).map((s) => ({
      name: s.name,
      role: s.role,
      bio: s.bio,
      photoUrl: refToUrl(s.photo),
    })),
    registration: { open: reason === null, closedReason: reason },
  };
}

/**
 * POST /pages/{workspace}/{event}/views: counts one visit. The page calls it
 * once per browser tab session, from the browser, so link previews and most
 * bots (which don't run scripts) aren't counted.
 */
export async function recordView(workspaceSlug: string, eventSlug: string): Promise<void> {
  const { event } = await findPageEvent(workspaceSlug, eventSlug);
  await db
    .insert(pageViews)
    .values({ workspaceId: event.workspaceId, eventId: event.id, day: sql`(now() at time zone 'utc')::date`, views: 1 })
    .onConflictDoUpdate({ target: [pageViews.eventId, pageViews.day], set: { views: sql`${pageViews.views} + 1` } });
}

/**
 * GET /pages/{workspace}: the organiser's own page, with their published events.
 * Only their events: Iventis has no browsing across organisers (D-12).
 */
export async function organiserPage(workspaceSlug: string, now = new Date()): Promise<OrganiserPageDto> {
  const [ws] = await db.select().from(workspace).where(eq(workspace.slug, workspaceSlug)).limit(1);
  if (!ws) throw errors.notFound("page_not_found", "This organiser page doesn't exist.");
  const end = sql`coalesce(${events.endsAt}, ${events.startsAt})`;
  const published = and(eq(events.workspaceId, ws.id), eq(events.status, "published"));
  const [style, upcoming, past] = await Promise.all([
    settingsOf(ws.id),
    db.select().from(events).where(and(published, sql`(${end} is null or ${end} > ${now})`)).orderBy(asc(events.startsAt)).limit(50),
    db.select().from(events).where(and(published, sql`${end} <= ${now}`)).orderBy(desc(events.startsAt)).limit(6),
  ]);
  const card = (e: EventRow) => ({
    title: e.title,
    slug: e.slug,
    summary: e.summary,
    format: e.format as OrganiserPageDto["upcoming"][number]["format"],
    startsAt: e.startsAt?.toISOString() ?? null,
    timezone: e.timezone,
    venueName: e.venueName,
    city: e.city,
    cover: e.cover,
  });
  return {
    workspace: { name: ws.name, slug: ws.slug, logoUrl: ws.logo },
    style,
    upcoming: upcoming.map(card),
    past: past.map(card),
  };
}

// ---------------------------------------------------------------- registering

const dateFmt = (at: Date, timeZone: string) =>
  new Intl.DateTimeFormat("en-GB", { timeZone, weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(at);

function notOnSale(name: string, state: ReturnType<typeof saleState>, salesStart: Date | null, timeZone: string) {
  if (state === "scheduled" && salesStart) {
    return errors.businessRule("ticket_not_on_sale", `"${name}" goes on sale ${dateFmt(salesStart, timeZone)}.`, { saleState: state });
  }
  if (state === "sold_out") return errors.businessRule("sold_out", `"${name}" is sold out.`, { saleState: state });
  return errors.businessRule("ticket_not_on_sale", `Sales for "${name}" have ended.`, { saleState: state });
}

const ticketUrl = (code: string) => `${env.APP_URL.replace(/\/$/, "")}/t/${code}`;

async function emailTicket(to: string, name: string, event: EventRow, code: string, again: boolean) {
  const when = event.startsAt ? dateFmt(event.startsAt, event.timezone) : null;
  const where = event.format === "online" ? "Online" : [event.venueName, event.city].filter(Boolean).join(", ") || null;
  const first = name.split(/\s+/)[0] || name;
  await sendEmail({
    kind: "ticket",
    to,
    subject: `Your ticket: ${event.title}`,
    text: [
      again
        ? `Hi ${first}, you asked for your ticket to ${event.title} again. Here it is.`
        : `Hi ${first}, you're registered for ${event.title}.`,
      [when, where].filter(Boolean).join("\n"),
      event.onlineUrl && event.format !== "in_person" ? `Join online: ${event.onlineUrl}` : "",
      event.format === "online"
        ? "Keep this email: the link above is only for registered guests."
        : "Show the QR code on your ticket at the door. Keep the link private: anyone with it can use the ticket.",
      again ? "If this wasn't you, you can ignore this email." : "",
    ]
      .filter(Boolean)
      .join("\n\n"),
    action: { label: "View your ticket", url: ticketUrl(code) },
  });
}

/** POST /pages/{workspace}/{event}/registrations: a guest registers themselves. */
export async function registerOnPage(
  workspaceSlug: string,
  eventSlug: string,
  input: RegisterOnPageInput,
  now = new Date(),
): Promise<RegisterOnPageResult> {
  const checkEmail: RegisterOnPageResult = {
    status: "already_registered",
    ticketPath: null,
    message: `You're already registered. We've emailed your ticket to ${input.email}.`,
  };
  // Honeypot filled in: a bot. Answer like a normal repeat so it learns nothing.
  if (input.website) return checkEmail;

  const { event } = await findPageEvent(workspaceSlug, eventSlug);
  if (closedReason(event, now)) {
    throw errors.businessRule("registration_closed", "Registration for this event has closed.");
  }
  const missing = [
    event.registrationForm.phone && !input.phone ? { path: "phone", message: "Enter your phone number." } : null,
    event.registrationForm.company && !input.company ? { path: "company", message: "Enter your company." } : null,
  ].filter((m) => m !== null);
  if (missing.length) throw errors.invalidInput("Some fields are not valid.", { in: "body", issues: missing });

  const outcome = await db.transaction(async (tx) => {
    const tickets = await lockTickets(tx, event.id);
    const ticket = tickets.find((t) => t.id === input.ticketTypeId && !t.hidden);
    if (!ticket) throw errors.businessRule("ticket_not_found", "That ticket isn't available. Refresh the page and pick again.");
    if (ticket.priceMinor > 0) {
      throw errors.businessRule(
        "payment_not_available",
        `"${ticket.name}" can't be bought online yet. Contact the organiser to get a place.`,
      );
    }
    const [taken] = await tx
      .select({ n: count() })
      .from(registrations)
      .where(and(eq(registrations.ticketTypeId, ticket.id), eq(registrations.status, "registered")));
    const state = saleState({ ...ticket, sold: taken?.n ?? 0 }, event.endsAt ?? event.startsAt, now);
    if (state !== "on_sale") throw notOnSale(ticket.name, state, ticket.salesStart, event.timezone);

    const people = await upsertContacts(
      tx,
      event.workspaceId,
      [{ email: input.email, name: input.name, phone: input.phone, company: input.company, jobTitle: input.jobTitle }],
      "page",
    );
    const contactId = people.get(input.email)!.id;
    const added = await register(tx, { workspaceId: event.workspaceId, userId: null }, event, [
      { contactId, ticketTypeId: ticket.id },
    ], "page");
    if (added.size) await assertCapacity(tx, event.id, tickets);
    const [reg] = await tx
      .select({ code: registrations.ticketCode, status: registrations.status })
      .from(registrations)
      .where(and(eq(registrations.eventId, event.id), eq(registrations.contactId, contactId)));
    return { added: added.size > 0, code: reg!.code };
  });

  if (!outcome.added) {
    // Re-sending is limited per address, so the form can't be used to flood someone's inbox.
    const resend = await consume(`page:resend:${event.id}:${input.email}`, { max: 3, window: 3600 });
    if (resend.allowed) {
      await emailTicket(input.email, input.name, event, outcome.code, true).catch((err) =>
        console.error("[pages] could not email ticket again:", err),
      );
    }
    return checkEmail;
  }
  // The registration is saved; a failed email must not undo it (the ticket is on screen).
  await emailTicket(input.email, input.name, event, outcome.code, false).catch((err) =>
    console.error("[pages] could not email ticket:", err),
  );
  return {
    status: "registered",
    ticketPath: `/t/${outcome.code}`,
    message: `You're in! We've also emailed your ticket to ${input.email}.`,
  };
}
```

Walk through `registerOnPage()` once:
1. **Honeypot first.** A filled `website` returns the same answer as a repeat registration. A bot learns nothing and nothing is saved.
2. **Closed?** Archived, or the event's end (or start, if it has no end) has passed: 422 `registration_closed`.
3. **Questions.** If the organiser turned on phone or company in the builder, they must be answered: 400 with `issues`, the same shape as every other validation error, so the form shows the message under the field.
4. **Inside one transaction**, with the event's ticket rows locked: the ticket must be visible, free and on sale *now* (`saleState` from guide 12, with the count of places taken read inside the lock).
5. **Contact and registration** through the same `upsertContacts` and `register` as the team uses, with `source: "page"` and `userId: null`. Existing contact details are never overwritten by a form (guide 08's rule), so a stranger can't change someone's name by registering with their email.
6. **Already registered?** The ticket is emailed to the address again and the answer has **no ticket link** (D-53). Otherwise anyone could type someone else's email and get their ticket. Re-sending is limited to 3 per address per hour (with the guide 05 rate limiter), so the form can't flood an inbox.
7. **New guest:** the ticket email goes out *after* the transaction, and a failed email is logged but doesn't undo the registration: the ticket is already on the guest's screen.

For online and hybrid events the email carries the join link ("Join online: …"); the public page never shows it.

`recordView()` adds one to today's row with a single statement (`insert … on conflict do update set views = views + 1`), so two visits at the same moment are both counted.

`listPages()` sorts live events first (soonest first), then drafts, then past events (most recent first), and leaves archived ones out.

## Step 5: The endpoints and routes

```ts
import { z } from "zod";
import {
  organiserPageSchema,
  organiserParamsSchema,
  pageListItemSchema,
  pageParamsSchema,
  pageSettingsSchema,
  publicPageSchema,
  registerOnPageResult,
  registerOnPageSchema,
  updatePageSettingsSchema,
} from "../../schemas/page.ts";
import { defineEndpoint } from "../endpoint.ts";

const tag = "Event pages";

// ---------------------------------------------------------------- organisers

export const listPages = defineEndpoint({
  id: "pages.list",
  method: "GET",
  path: "/pages",
  summary: "Every event's page, with visits and sign-ups",
  description: "Live events first (soonest first), then drafts, then past ones. Archived events are left out.",
  tag,
  access: "workspace",
  permission: { event: ["read"] },
  response: z.object({ data: z.array(pageListItemSchema) }),
});

export const getPageSettings = defineEndpoint({
  id: "pages.getSettings",
  method: "GET",
  path: "/workspaces/current/page-settings",
  summary: "How the workspace's event pages look",
  tag,
  access: "workspace",
  permission: { event: ["read"] },
  response: pageSettingsSchema,
});

export const updatePageSettings = defineEndpoint({
  id: "pages.updateSettings",
  method: "PATCH",
  path: "/workspaces/current/page-settings",
  summary: "Change how the workspace's event pages look",
  description: "Send only the fields to change. Applies to every event page at once.",
  tag,
  access: "workspace",
  permission: { organization: ["update"] },
  body: updatePageSettingsSchema,
  response: pageSettingsSchema,
});

// ---------------------------------------------------------------- guests (no login)

export const getPublicPage = defineEndpoint({
  id: "pages.getPublic",
  method: "GET",
  path: "/pages/{workspace}/{event}",
  summary: "A published event's page",
  description:
    "Public. 404 page_not_found for drafts and unknown addresses. Hidden tickets, guest names and the online link are never included.",
  tag,
  access: "public",
  params: pageParamsSchema,
  response: publicPageSchema,
});

export const registerOnPage = defineEndpoint({
  id: "pages.register",
  method: "POST",
  path: "/pages/{workspace}/{event}/registrations",
  summary: "Register on an event page",
  description:
    "Public. A new registration returns the ticket's path (/t/<code>) and emails the ticket. " +
    "Someone already registered gets status already_registered and the ticket by email only. " +
    "422: registration_closed, ticket_not_found, ticket_not_on_sale, sold_out, payment_not_available (paid tickets until payments are connected). " +
    "400 when a question the organiser turned on (phone, company) is left empty.",
  tag,
  access: "public",
  params: pageParamsSchema,
  body: registerOnPageSchema,
  response: registerOnPageResult,
  successStatus: 200,
  // Per IP: a family or an office can register a few people; a script can't register thousands.
  rateLimit: { max: 10, window: 600 },
});

export const recordPageView = defineEndpoint({
  id: "pages.view",
  method: "POST",
  path: "/pages/{workspace}/{event}/views",
  summary: "Count a visit to an event page",
  description: "Public. The page calls this once per browser tab session.",
  tag,
  access: "public",
  params: pageParamsSchema,
  response: null,
  rateLimit: { max: 30, window: 60 },
});

export const getOrganiserPage = defineEndpoint({
  id: "pages.getOrganiser",
  method: "GET",
  path: "/pages/{workspace}",
  summary: "An organiser's page: their published events",
  description: "Public. Upcoming events soonest first, and the 6 most recent past ones. Drafts and archived events are left out.",
  tag,
  access: "public",
  params: organiserParamsSchema,
  response: organiserPageSchema,
});
```

Register all seven in `backend/src/api/endpoints/index.ts`: `import * as pages from "./pages.ts";` and

```ts
  listPages: pages.listPages,
  getPageSettings: pages.getPageSettings,
  updatePageSettings: pages.updatePageSettings,
  getOrganiserPage: pages.getOrganiserPage,
  getPublicPage: pages.getPublicPage,
  registerOnPage: pages.registerOnPage,
  recordPageView: pages.recordPageView,
```

Permissions: everyone in the workspace can read the settings and the list (door staff see the Pages screen read-only); only organisers can change the style (`organization: ["update"]`, like the logo). The public endpoints have their own limits: registering 10 per IP per 10 minutes (a family or an office can register a few people; a script can't register thousands), visits 30 per IP per minute.

The route files (in `frontend/src/app/api/v1/`):

```ts
/** GET /api/v1/pages */
import { endpoints, handle } from "@iventis/backend/api";
import { listPages } from "@iventis/backend/services/pages";

export const GET = handle(endpoints.listPages, async ({ ctx }) => ({ data: await listPages(ctx) }));
```

```ts
/** GET /api/v1/pages/{workspace} */
import { endpoints, handle } from "@iventis/backend/api";
import { organiserPage } from "@iventis/backend/services/pages";

export const GET = handle(endpoints.getOrganiserPage, ({ params }) => organiserPage(params.workspace));
```

```ts
/** GET /api/v1/pages/{workspace}/{event} */
import { endpoints, handle } from "@iventis/backend/api";
import { publicPage } from "@iventis/backend/services/pages";

export const GET = handle(endpoints.getPublicPage, ({ params }) => publicPage(params.workspace, params.event));
```

```ts
/** POST /api/v1/pages/{workspace}/{event}/registrations */
import { endpoints, handle } from "@iventis/backend/api";
import { registerOnPage } from "@iventis/backend/services/pages";

export const POST = handle(endpoints.registerOnPage, ({ params, body }) =>
  registerOnPage(params.workspace, params.event, body),
);
```

```ts
/** POST /api/v1/pages/{workspace}/{event}/views */
import { endpoints, handle } from "@iventis/backend/api";
import { recordView } from "@iventis/backend/services/pages";

export const POST = handle(endpoints.recordPageView, ({ params }) => recordView(params.workspace, params.event));
```

```ts
/** GET and PATCH /api/v1/workspaces/current/page-settings */
import { endpoints, handle } from "@iventis/backend/api";
import { getPageSettings, updatePageSettings } from "@iventis/backend/services/pages";

export const GET = handle(endpoints.getPageSettings, ({ ctx }) => getPageSettings(ctx));

export const PATCH = handle(endpoints.updatePageSettings, ({ ctx, body }) => updatePageSettings(ctx, body));
```

Try it (any terminal; the demo data has a free event):

```bash
B=http://localhost:3000/api/v1/pages/lagos-founders-meetup/design-meetup-14
T=$(curl -s $B | node -e "process.stdin.on('data',d=>console.log(JSON.parse(d).tickets[0].id))")
curl -s -X POST -H 'content-type: application/json' $B/registrations \
  -d '{"ticketTypeId":"'$T'","name":"Test Guest","email":"test.guest@example.test","phone":"+234 801 234 5678","company":"Acme"}'
# → {"status":"registered","ticketPath":"/t/…","message":"You're in! We've also emailed your ticket to test.guest@example.test."}
```

Send it again: `already_registered`, no `ticketPath`. Open `http://localhost:3000/dev/outbox`: two "Your ticket: Design Meetup #14" emails.

## Step 6: Tests

```ts
/**
 * Event pages end to end: what the public sees, registering on the page (and
 * every rule that can refuse it), visits, and the organiser's page settings.
 */
import { and, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { endpoints, handle } from "../src/api/index.ts";
import { db } from "../src/db/client.ts";
import { contacts, emailOutbox, registrations } from "../src/db/schema/index.ts";
import * as events from "../src/services/events.ts";
import * as pages from "../src/services/pages.ts";
import { addMember, createWorkspace, request, resetDatabase, signIn, signUp } from "./helpers.ts";

type Route = (r: Request, c: { params: Promise<Record<string, string>> }) => Promise<Response>;

const routes = {
  createEvent: handle(endpoints.createEvent, ({ ctx, body }) => events.createEvent(ctx, body)),
  updateEvent: handle(endpoints.updateEvent, ({ ctx, params, body }) => events.updateEvent(ctx, params.id, body)),
  publish: handle(endpoints.publishEvent, ({ ctx, params }) => events.publishEvent(ctx, params.id)),
  archive: handle(endpoints.archiveEvent, ({ ctx, params }) => events.archiveEvent(ctx, params.id)),
  page: handle(endpoints.getPublicPage, ({ params }) => pages.publicPage(params.workspace, params.event)),
  register: handle(endpoints.registerOnPage, ({ params, body }) => pages.registerOnPage(params.workspace, params.event, body)),
  view: handle(endpoints.recordPageView, ({ params }) => pages.recordView(params.workspace, params.event)),
  list: handle(endpoints.listPages, async ({ ctx }) => ({ data: await pages.listPages(ctx) })),
  getSettings: handle(endpoints.getPageSettings, ({ ctx }) => pages.getPageSettings(ctx)),
  updateSettings: handle(endpoints.updatePageSettings, ({ ctx, body }) => pages.updatePageSettings(ctx, body)),
};

const call = (route: Route, params: Record<string, string>, init: Parameters<typeof request>[1] = {}) =>
  route(request("/x", init), { params: Promise.resolve(params) });
const json = async (res: Response) => ({ status: res.status, body: await res.json() });

let organiser: string;
let doorStaff: string;
let ipCounter = 0;
/** Each registration comes from its own IP unless a test says otherwise, so the per-IP limit stays out of the way. */
const freshIp = () => `10.0.0.${++ipCounter}`;

const EVENT = {
  title: "Open Day",
  category: "meetup",
  format: "hybrid",
  summary: "Come and see.",
  description: "Doors at nine.",
  startsLocal: "2030-06-01T09:00",
  endsLocal: "2030-06-01T17:00",
  timezone: "Africa/Lagos",
  venueName: "The Hall",
  city: "Lagos",
  onlineUrl: "https://meet.example.test/secret-room",
  registrationForm: { phone: true, company: false },
  tickets: [
    { name: "Free", priceMinor: 0, capacity: 2 },
    { name: "Paid", priceMinor: 500_000, capacity: 10 },
    { name: "Crew", priceMinor: 0, capacity: 5, hidden: true },
    { name: "Later", priceMinor: 0, capacity: null, salesStartLocal: "2030-05-01T09:00" },
    { name: "Gone", priceMinor: 0, capacity: null, salesEndLocal: "2020-01-01T00:00" },
  ],
} as const;

let eventId: string;
let ticket: Record<string, string>;
const where = { workspace: "open-house", event: "open-day" };

const registerAs = (body: object, ip = freshIp()) =>
  call(routes.register, where, { method: "POST", body, headers: { "x-real-ip": ip } }).then(json);
const person = (n: string, extra: object = {}) => ({
  ticketTypeId: ticket.Free,
  name: `Guest ${n}`,
  email: `guest-${n}@example.test`,
  phone: "+234 800 000 0000",
  ...extra,
});

beforeAll(async () => {
  await resetDatabase();
  const o = await signUp("Ola Organiser", "ola@example.test");
  const ws = await createWorkspace(o.cookie, "Open House", "open-house");
  organiser = o.cookie;
  const d = await signUp("Dayo Door", "dayo@example.test");
  await addMember(ws, d.id, "door_staff");
  doorStaff = await signIn("dayo@example.test");
  const created = await json(await routes.createEvent(request("/events", { method: "POST", cookie: organiser, body: EVENT })));
  expect(created.status).toBe(201);
  eventId = created.body.id;
  ticket = Object.fromEntries((created.body.tickets as { id: string; name: string }[]).map((t) => [t.name, t.id]));
});

describe("the public page", () => {
  it("doesn't exist while the event is a draft", async () => {
    const { status, body } = await json(await call(routes.page, where));
    expect(status).toBe(404);
    expect(body.error.code).toBe("page_not_found");
  });

  it("shows a published event without anything private", async () => {
    expect((await call(routes.publish, { id: eventId }, { method: "POST", cookie: organiser })).status).toBe(200);
    const { status, body } = await json(await call(routes.page, where));
    expect(status).toBe(200);
    expect(body.event.title).toBe("Open Day");
    expect(body.workspace).toMatchObject({ name: "Open House", slug: "open-house" });
    expect(JSON.stringify(body)).not.toContain("secret-room"); // the online link is for registered guests only
    expect(body.tickets.map((t: { name: string }) => t.name)).toEqual(["Free", "Paid", "Later", "Gone"]); // no hidden "Crew"
    expect(body.tickets.find((t: { name: string }) => t.name === "Later").saleState).toBe("scheduled");
    expect(body.tickets.find((t: { name: string }) => t.name === "Gone").saleState).toBe("ended");
    expect(body.tickets[0].left).toBe(2);
    expect(body.going).toBe(0);
    expect(body.registration).toEqual({ open: true, closedReason: null });
  });

  it("is found only under its own workspace's address", async () => {
    expect((await call(routes.page, { workspace: "someone-else", event: "open-day" })).status).toBe(404);
  });
});

describe("registering on the page", () => {
  it("registers a guest, shows the ticket and emails it", async () => {
    const { status, body } = await registerAs(person("1"));
    expect(status).toBe(200);
    expect(body.status).toBe("registered");
    expect(body.ticketPath).toMatch(/^\/t\/[A-Za-z0-9_-]{24}$/);

    const [reg] = await db
      .select({ source: registrations.source, addedBy: registrations.addedBy, code: registrations.ticketCode })
      .from(registrations)
      .innerJoin(contacts, eq(contacts.id, registrations.contactId))
      .where(eq(contacts.email, "guest-1@example.test"));
    expect(reg).toMatchObject({ source: "page", addedBy: null });
    expect(body.ticketPath).toBe(`/t/${reg!.code}`);

    const mail = await db.select().from(emailOutbox).where(eq(emailOutbox.to, "guest-1@example.test"));
    expect(mail).toHaveLength(1);
    expect(mail[0]).toMatchObject({ kind: "ticket", subject: "Your ticket: Open Day" });
    expect(mail[0]!.actionUrl).toContain(body.ticketPath);
    expect(mail[0]!.text).toContain("Join online: https://meet.example.test/secret-room"); // hybrid: guests get the link
  });

  it("never shows an existing guest's ticket: it emails it again instead", async () => {
    const { status, body } = await registerAs(person("1", { email: "GUEST-1@example.test", name: "Somebody Else" }));
    expect(status).toBe(200);
    expect(body).toMatchObject({ status: "already_registered", ticketPath: null });
    const mail = await db.select().from(emailOutbox).where(eq(emailOutbox.to, "guest-1@example.test"));
    expect(mail).toHaveLength(2);
    // The guest's details are never overwritten by the form.
    const [c] = await db.select({ name: contacts.name }).from(contacts).where(eq(contacts.email, "guest-1@example.test"));
    expect(c!.name).toBe("Guest 1");
  });

  it("asks for the questions the organiser turned on", async () => {
    const { status, body } = await registerAs(person("2", { phone: "  " }));
    expect(status).toBe(400);
    expect(body.error.details.issues).toEqual([{ path: "phone", message: "Enter your phone number." }]);
  });

  it("refuses paid, hidden, not-yet-on-sale and ended tickets", async () => {
    const paid = await registerAs(person("3", { ticketTypeId: ticket.Paid }));
    expect(paid.status).toBe(422);
    expect(paid.body.error.code).toBe("payment_not_available");

    const hidden = await registerAs(person("3", { ticketTypeId: ticket.Crew }));
    expect(hidden.body.error.code).toBe("ticket_not_found");

    const later = await registerAs(person("3", { ticketTypeId: ticket.Later }));
    expect(later.body.error.code).toBe("ticket_not_on_sale");
    expect(later.body.error.message).toContain("goes on sale");

    const gone = await registerAs(person("3", { ticketTypeId: ticket.Gone }));
    expect(gone.body.error.message).toBe('Sales for "Gone" have ended.');
  });

  it("stops at the ticket's quantity", async () => {
    expect((await registerAs(person("4"))).body.status).toBe("registered"); // 2 of 2
    const full = await registerAs(person("5"));
    expect(full.status).toBe(422);
    expect(full.body.error.code).toBe("sold_out");
    const page = await json(await call(routes.page, where));
    expect(page.body.tickets[0]).toMatchObject({ saleState: "sold_out", left: 0 });
    expect(page.body.going).toBe(2);
  });

  it("quietly ignores bots that fill the hidden field", async () => {
    const { body } = await registerAs(person("6", { ticketTypeId: ticket.Later, website: "http://spam.example" }));
    expect(body.status).toBe("already_registered");
    const found = await db.select().from(contacts).where(eq(contacts.email, "guest-6@example.test"));
    expect(found).toHaveLength(0);
  });

  it("closes when the event is over", async () => {
    await expect(
      pages.registerOnPage("open-house", "open-day", { ...person("7"), company: null, jobTitle: null }, new Date("2031-01-01T00:00:00Z")),
    ).rejects.toMatchObject({ code: "registration_closed" });
    const page = await pages.publicPage("open-house", "open-day", new Date("2031-01-01T00:00:00Z"));
    expect(page.registration).toEqual({ open: false, closedReason: "event_over" });
  });

  it("limits how many registrations one IP can send", async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 11; i++) statuses.push((await registerAs({ ...person(`rl${i}`), ticketTypeId: "nope" }, "10.9.9.9")).status);
    expect(statuses.slice(0, 10).every((s) => s === 422)).toBe(true);
    expect(statuses[10]).toBe(429);
  });
});

describe("visits and the Pages screen", () => {
  it("counts visits and page sign-ups", async () => {
    for (let i = 0; i < 3; i++) {
      expect((await call(routes.view, where, { method: "POST", headers: { "x-real-ip": freshIp() } })).status).toBe(204);
    }
    const { status, body } = await json(await routes.list(request("/pages", { cookie: organiser }), { params: Promise.resolve({}) }));
    expect(status).toBe(200);
    expect(body.data).toEqual([
      expect.objectContaining({ eventId, path: "/e/open-house/open-day", visits: 3, pageSignups: 2, phase: "live" }),
    ]);
  });

  it("doesn't count visits to drafts", async () => {
    await routes.createEvent(request("/events", { method: "POST", cookie: organiser, body: { title: "Secret plan" } }));
    expect((await call(routes.view, { workspace: "open-house", event: "secret-plan" }, { method: "POST" })).status).toBe(404);
  });

  it("lets organisers change the page style, and the page follows", async () => {
    const empty = { params: Promise.resolve({}) };
    const before = await json(await routes.getSettings(request("/x", { cookie: doorStaff }), empty));
    expect(before.body).toEqual({ theme: "photo", accent: "#0E8F62", showCountdown: true, showGoing: true, showTicketsLeft: true });

    const refused = await routes.updateSettings(request("/x", { method: "PATCH", cookie: doorStaff, body: { theme: "dark" } }), empty);
    expect(refused.status).toBe(403);

    const bad = await routes.updateSettings(request("/x", { method: "PATCH", cookie: organiser, body: { accent: "#123456" } }), empty);
    expect(bad.status).toBe(400);

    const saved = await json(
      await routes.updateSettings(
        request("/x", { method: "PATCH", cookie: organiser, body: { theme: "dark", showGoing: false, showTicketsLeft: false } }),
        empty,
      ),
    );
    expect(saved.body).toMatchObject({ theme: "dark", accent: "#0E8F62", showGoing: false, showTicketsLeft: false });

    const page = await json(await call(routes.page, where));
    expect(page.body.style.theme).toBe("dark");
    expect(page.body.going).toBeNull();
    expect(page.body.tickets.every((t: { left: number | null }) => t.left === null)).toBe(true);
  });

  it("keeps archived pages up, closed", async () => {
    expect((await call(routes.archive, { id: eventId }, { method: "POST", cookie: organiser })).status).toBe(200);
    const page = await json(await call(routes.page, where));
    expect(page.body.registration).toEqual({ open: false, closedReason: "archived" });
    const late = await registerAs(person("8"));
    expect(late.body.error.code).toBe("registration_closed");
    const rows = await db
      .select()
      .from(registrations)
      .where(and(eq(registrations.eventId, eventId), eq(registrations.status, "registered")));
    expect(rows).toHaveLength(2);
  });
});

describe("the organiser's page", () => {
  it("lists only published events, upcoming first, and past ones apart", async () => {
    const next = await json(
      await routes.createEvent(request("/events", { method: "POST", cookie: organiser, body: { ...EVENT, title: "Next Thing", onlineUrl: null } })),
    );
    expect((await call(routes.publish, { id: next.body.id }, { method: "POST", cookie: organiser })).status).toBe(200);
    const page = await pages.organiserPage("open-house");
    expect(page.workspace.name).toBe("Open House");
    expect(page.upcoming.map((e) => e.title)).toEqual(["Next Thing"]); // not the draft, not the archived one
    expect(page.past).toEqual([]);
    const later = await pages.organiserPage("open-house", new Date("2031-01-01T00:00:00Z"));
    expect(later.upcoming).toEqual([]);
    expect(later.past.map((e) => e.slug)).toEqual(["next-thing"]);
    await expect(pages.organiserPage("nobody-here")).rejects.toMatchObject({ status: 404 });
  });
});
```

Every registration in the tests sends its own `x-real-ip`, so the per-IP limit doesn't get in the way; one test sends 11 from the same IP and expects the 11th to be 429.

Run `npm test`: 13 files, 137 tests.

## Step 7: Frontend wiring (summary)

The frontend is not documented line by line (see README), but these parts are worth knowing:

- **The event page** (`frontend/src/app/e/[workspace]/[event]/page.tsx`): drawn on the server for every request (so "Only 9 left" and sale dates are always current), inside `<Suspense>` because it reads `params`. `generateMetadata` and the page share one database read through React's `cache()`. The metadata gives search engines and link previews the title, summary and cover (`openGraph`, `twitter`, `canonical`). The look follows the page settings: `photo` puts the cover behind the title; `dark` and `light` show it as a picture under the header. The button colour is a CSS variable (`--accent`, with `--on-accent` for the text on it), so Tailwind classes like `bg-[var(--accent)]` follow it. On phones the ticket card comes first; on wide screens it sits on the right and follows the reader (`lg:sticky`).
- **Interactive parts** (`frontend/src/components/page/event-page.tsx`): `RegisterPanel` (ticket choice, then name, email and the asked questions; a new registration goes to `/t/<code>` with `router.push`; a repeat shows "Check your email"; field errors from the 400 show under each field; a ticket that can't be picked says why: "Sales ended", "On sale 12 Nov", "Sold out", "Not sold online yet"), `PageCountdown` and `ViewBeacon` (one visit per tab session via `sessionStorage`, sent with `keepalive`).
- **The organiser page** (`frontend/src/app/e/[workspace]/page.tsx`): upcoming events as cards, past ones below.
- **Not found** (`frontend/src/app/e/[workspace]/not-found.tsx`): one friendly page for both addresses. Because the page streams (Partial Prerendering), the status is 200 with a `noindex` robots tag, not a 404 status; search engines still don't index it.
- **Registration pages screen** (`frontend/src/app/(app)/pages/page.tsx` and `frontend/src/components/app/pages.tsx`): "Where your pages live" shows the Iventis link as the one in use and subdomain / own domain as "Coming later" (Phase 5). The style editor saves each change at once (PATCH with only that field) and shows "Saved · every page updated"; door staff and editors see it locked. The phone preview uses the first live event's real page data. "Your pages" lists every event with visits, signed up %, Live / Draft / Ended, copy and open; drafts get "Finish event".
- **Event builder**: each ticket's sale-dates panel has an **Invite only** checkbox; the folded line then reads "Invite only: not on the event page".
- **Event page** (organiser): "Open page" opens `/e/<workspace>/<event>` in a new tab and "Copy link" copies the full address; both are greyed out for drafts. The Listings table shows the real address.
- **Dashboard**: the Next up card shows "Open page" before the event starts and "Check-in" once it has started.

## Step 8: Seed

In `backend/scripts/seed.ts`:
- the summit's "Speakers & guests" ticket is invite only (`hidden: true`), so its public page shows Early bird, Standard and VIP;
- `createDemoPageViews()` spreads visits over the 30 days before each published event (or before today), more of them close to the date, so that sign-ups ÷ visits is about 7.1% for the summit (as in the design) and 5–8% for the others.

Page views are deleted with their event (`on delete cascade`), so `removeDemoData()` needs no change.

## Verify the whole guide

- [ ] `npx tsc --noEmit -p backend`, `npm run typecheck`, `npm run lint` and `npm test` (137 tests) pass
- [ ] `npm run build` lists `/e/[workspace]`, `/e/[workspace]/[event]` and the six new `/api/v1/pages…` and `/api/v1/workspaces/current/page-settings` routes
- [ ] Logged out, `/e/lagos-founders-meetup/lagos-product-summit-2026` shows the summit: 412 going, a countdown, Early bird "Sales ended", Standard and VIP "Not sold online yet" and the line "Tickets aren't sold online right now…". "Speakers & guests" is not there.
- [ ] `/e/lagos-founders-meetup/design-meetup-14` at 390 px: fill in the form and press Register → your ticket with a QR code opens. `/dev/outbox` has the ticket email. Register again with the same email → "Check your email".
- [ ] `/e/lagos-founders-meetup/afro-nights-live` (a draft) shows "We couldn't find this page".
- [ ] `/e/lagos-founders-meetup` lists the upcoming events and the past ones.
- [ ] As Amara, `/pages`: pick Night → toast "Saved · every page updated", the preview turns dark, and an event page in another tab is dark after a reload. Pick Photo hero again.
- [ ] `/pages` lists the summit with about 2,650 visits and 7.1% signed up; your visit to Design Meetup added one.
- [ ] The summit's builder: "Speakers & guests" says "Invite only: not on the event page".
- [ ] The summit's event page: "Open page" opens the public page; "Copy link" copies `http://localhost:3000/e/lagos-founders-meetup/lagos-product-summit-2026`.
- [ ] As Tunde, `/pages` shows the style editor locked with "Only organisers can change how pages look".
- [ ] Your push's GitHub Actions run is green.

## Troubleshooting

- **Every registration in the tests answers 429:** the tests share the IP `unknown`; give each request its own `x-real-ip` header (see `registerAs` in the test).
- **A registration answers 400 with `phone`:** the event asks for the phone number (builder › Registration form). Send it, or turn the question off.
- **`payment_not_available` for every summit ticket:** expected until payments are connected (D-52). Use a free event, or add a free ticket.
- **The page shows old numbers after an edit:** it doesn't cache, so reload. If it still does, the server is running an old build: stop it, `npm run build`, start again.
- **The not-found page answers status 200:** see Step 7 (streamed pages); it carries `noindex`.
- **ESLint: "Do not use an `<a>` element to navigate to `/`":** links to our own pages use `next/link`'s `<Link>`.
- **`/pages` shows "Publish an event to see its page here":** the workspace has no live (published, not over) event yet.

## Versions used

No new packages. Everything as in guide 12.
