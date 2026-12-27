# 11. Dashboard numbers, and cancelling, restoring and moving guests

**Goal:** the dashboard shows the workspace's real numbers instead of the design's sample ones:
- registrations for 7, 14 or 30 days against the days before, per day and per source;
- upcoming events with a countdown to the next one, and how its tickets sell;
- check-ins and average turnout, contacts, the next four events, and the latest activity.

Organisers can also cancel a guest, restore a cancelled guest, and move a guest to another ticket from the event page. Past event cards show who attended.

**Time:** about 3–4 hours.

**Before you start:** guide 10 is done, `npm test` passes (97 tests) and `npm run db:seed` ends with `... 6xx checked in`.

## What you will build

```
Dashboard page (server)  ── dashboard(ctx, range) ──▶ one call, nine queries in parallel
   ?range=7 | 14 | 30                                  (also served as GET /api/v1/dashboard)

Event page, guest table  ── ⋮ button ──▶ "Manage guest" drawer
                                         PATCH /events/{id}/guests/{guestId}          move to another ticket
                                         POST  /events/{id}/guests/{guestId}/cancel   (existed since guide 08)
                                         POST  /events/{id}/guests/{guestId}/restore  give the place back
```

Words used in this guide:
- **Range:** how many days the registration numbers cover, chosen with the 7d / 14d / 30d tabs. The tabs are links (`/dashboard?range=7`), so a range can be bookmarked and the page stays a server page.
- **Previous range:** the same number of days just before the range. "−8% vs previous 14 days" compares the two.
- **Workspace time zone:** the workspace has no time zone setting yet, so days are counted in the time zone of its most recently created event (Africa/Lagos if it has none). A sign-up at 23:30 in Lagos counts on that Lagos day even though it is already the next day in UTC.
- **Registrations:** guests who signed up in the range *and still hold a place*. A sign-up that was later cancelled doesn't count, so the dashboard and the guest lists always agree.
- **Restore:** undo a cancel. The guest gets their place back on the same ticket, keeps their registration date and their QR code.

Decisions for this guide: D-43 to D-45 in `DECISIONS.md`.

---

## Step 1: Event summaries count arrivals

Every event summary (the events list, the event page, the dashboard) gains `checkedIn`: how many registered guests have arrived. It is counted in the same query that already counted guests per ticket, with a `filter` clause, so it costs nothing extra.

In `backend/src/services/events.ts`:
- `GuestCounts` gains `arrived`;
- `childrenOf()` selects `(count(*) filter (where checked_in_at is not null))::int` per event and ticket and adds it up;
- `toSummary()` returns `checkedIn: guests.arrived`.

In `backend/src/schemas/event.ts`, `eventSummarySchema` gains `checkedIn: z.number()`.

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

/** Registered (not cancelled) guests per event, in total and per ticket type, and how many arrived. */
type GuestCounts = { total: number; arrived: number; byTicket: Map<string, number> };
const NO_GUESTS: GuestCounts = { total: 0, arrived: 0, byTicket: new Map() };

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
    checkedIn: guests.arrived,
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
      .select({
        eventId: registrations.eventId,
        ticketTypeId: registrations.ticketTypeId,
        n: count(),
        arrived: sql<number>`(count(*) filter (where ${registrations.checkedInAt} is not null))::int`,
      })
      .from(registrations)
      .where(and(inArray(registrations.eventId, eventIds), eq(registrations.status, "registered")))
      .groupBy(registrations.eventId, registrations.ticketTypeId),
  ]);
  const guests = new Map<string, GuestCounts>();
  for (const c of countRows) {
    const g = guests.get(c.eventId) ?? { total: 0, arrived: 0, byTicket: new Map<string, number>() };
    g.total += c.n;
    g.arrived += c.arrived;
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

The past event cards on the Events page use it: `frontend/src/components/app/EventCard.tsx` → `PastStats` shows `checkedIn` as "attended" and `checkedIn / registered` as turnout. If nobody was checked in, turnout shows "—", because the door may not have used check-in (the same rule as guide 10's tracked events).

## Step 2: Restore and move guests (service)

Two new functions in `backend/src/services/guests.ts`, both inside one transaction:

1. `lockGuest(tx, event, guestId)`: reads the guest's row with `for update`, or throws 404 `guest_not_found`. The lock stops two people changing the same guest at the same moment.
2. `restoreGuest()`:
   - refuses archived events (`assertOpen`, same as adding guests);
   - locks the event's ticket types first (`lockTickets`), then the guest;
   - if the guest is cancelled, sets `status = 'registered'` and `cancelled_at = null`;
   - then runs `assertCapacity`. If the ticket filled up while they were cancelled, it throws 422 `sold_out`, and the whole transaction is rolled back, so the guest stays cancelled.
   - Restoring someone who is already registered changes nothing. That makes a double click harmless.
3. `updateGuest()` (move):
   - refuses cancelled guests (422 `guest_cancelled`: restore them first);
   - `pickTicket()` (from guide 08) checks the new ticket belongs to this event (422 `ticket_not_found`). `null` means "no ticket";
   - updates `ticket_type_id`, then `assertCapacity` (422 `sold_out` if the new ticket is now over its quantity). The old ticket's place is free as soon as the transaction commits.

Why tickets are locked before the guest: every function that changes places locks in the same order (tickets, then guests). Two transactions that lock in different orders can wait for each other forever (a **deadlock**).

The request shape, in `backend/src/schemas/guest.ts`:

```ts
export const updateGuestSchema = z
  .object({
    ticketTypeId: z.string().max(40).nullable().describe("The new ticket type, or null for no ticket."),
  })
  .strict();
```

```ts
/**
 * Guest service: list, add, cancel, restore, move to another ticket, import
 * from CSV, export to CSV.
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
import { toCsv } from "../lib/csv.ts";
import { newId, newSecret } from "../lib/id.ts";
import {
  GUEST_SOURCES,
  type AddGuestInput,
  type GuestDto,
  type GuestSource,
  type ImportGuestsInput,
  type ImportResult,
  type UpdateGuestInput,
} from "../schemas/guest.ts";
import { findEventRow, type Tx } from "./events.ts";
import { readPeopleCsv, upsertContacts, withDryRun } from "./people.ts";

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
  checkedInAt: registrations.checkedInAt,
  checkinGate: registrations.checkinGate,
  ticketCode: registrations.ticketCode,
};
type GuestRow = { [K in keyof typeof guestColumns]: (typeof guestColumns)[K]["_"]["data"] | null } & {
  id: string;
  contactId: string;
  createdAt: Date;
  ticketCode: string;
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
    checkedInAt: r.checkedInAt?.toISOString() ?? null,
    checkinGate: r.checkinGate,
    ticketCode: r.ticketCode,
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

/** The guest's row, locked until the transaction ends, or 404. */
async function lockGuest(tx: Tx, event: EventRow, guestId: string) {
  const [row] = await tx
    .select({ id: registrations.id, status: registrations.status, ticketTypeId: registrations.ticketTypeId })
    .from(registrations)
    .where(
      and(
        eq(registrations.workspaceId, event.workspaceId),
        eq(registrations.eventId, event.id),
        eq(registrations.id, guestId),
      ),
    )
    .for("update");
  if (!row) throw errors.notFound("guest_not_found", "Guest not found.");
  return row;
}

/**
 * POST /events/{id}/guests/{guestId}/restore: undoes a cancel. The guest gets
 * their place back on the same ticket, if it still has room (422 sold_out
 * otherwise); their registration date and check-in are kept.
 */
export async function restoreGuest(ctx: WorkspaceContext, eventRef: string, guestId: string): Promise<GuestDto> {
  return db.transaction(async (tx) => {
    const event = await findEventRow(ctx, eventRef, tx);
    assertOpen(event);
    const tickets = await lockTickets(tx, event.id);
    const guest = await lockGuest(tx, event, guestId);
    if (guest.status === "cancelled") {
      await tx
        .update(registrations)
        .set({ status: "registered", cancelledAt: null })
        .where(eq(registrations.id, guest.id));
      await assertCapacity(tx, event.id, tickets);
    }
    return getGuest(tx, event, guest.id);
  });
}

/**
 * PATCH /events/{id}/guests/{guestId}: moves a registered guest to another
 * ticket type of the same event (or to no ticket). The new ticket must have a
 * place left; the old one gets its place back.
 */
export async function updateGuest(
  ctx: WorkspaceContext,
  eventRef: string,
  guestId: string,
  input: UpdateGuestInput,
): Promise<GuestDto> {
  return db.transaction(async (tx) => {
    const event = await findEventRow(ctx, eventRef, tx);
    const tickets = await lockTickets(tx, event.id);
    const guest = await lockGuest(tx, event, guestId);
    if (guest.status !== "registered") {
      throw errors.businessRule("guest_cancelled", "This guest has cancelled. Restore them before changing their ticket.");
    }
    const ticket = pickTicket(tickets, input.ticketTypeId);
    const ticketTypeId = ticket?.id ?? null;
    if (ticketTypeId !== guest.ticketTypeId) {
      await tx.update(registrations).set({ ticketTypeId }).where(eq(registrations.id, guest.id));
      await assertCapacity(tx, event.id, tickets);
    }
    return getGuest(tx, event, guest.id);
  });
}

// ---------------------------------------------------------------- CSV import

/**
 * POST /events/{id}/guests/import. A dry run does the whole import inside a
 * transaction and then rolls it back, so its numbers are exactly what a real
 * import would do (including the sold-out check).
 */
export async function importGuests(ctx: WorkspaceContext, eventRef: string, input: ImportGuestsInput): Promise<ImportResult> {
  return withDryRun(input.dryRun, async (tx) => {
    const event = await findEventRow(ctx, eventRef, tx);
    assertOpen(event);
    const tickets = await lockTickets(tx, event.id);
    const fallback = pickTicket(tickets, input.ticketTypeId);
    const byName = new Map(tickets.map((t) => [t.name.trim().toLowerCase(), t]));
    const ticketOf = (name: string) => (name ? byName.get(name.toLowerCase()) : fallback) ?? null;

    const file = readPeopleCsv(input.csv, (p) =>
      p.ticket && !byName.has(p.ticket.toLowerCase()) ? `No ticket type called "${p.ticket.slice(0, 60)}"` : null,
    );
    const contactIds = await upsertContacts(tx, ctx.workspace.id, file.people, input.source);
    const added = await register(
      tx,
      ctx,
      event,
      file.people.map((p) => ({ contactId: contactIds.get(p.email)!.id, ticketTypeId: ticketOf(p.ticket)?.id ?? null })),
      input.source,
    );
    await assertCapacity(tx, event.id, tickets);
    return {
      dryRun: input.dryRun,
      rows: file.rows,
      columns: file.columns,
      added: added.size,
      alreadyRegistered: file.people.length - added.size,
      newContacts: [...contactIds.values()].filter((c) => c.created).length,
      skipped: file.skipped.slice(0, 50),
      skippedCount: file.skipped.length,
    };
  });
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
    ["Name", "Email", "Phone", "Company", "Job title", "Ticket", "Source", "Registered", "Status", "Checked in"],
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
      r.checkedInAt ? when.format(r.checkedInAt) : "",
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

## Step 3: Endpoints and routes for guests

In `backend/src/api/endpoints/guests.ts`, add `restoreGuest` (`POST /events/{id}/guests/{guestId}/restore`, success 200) and `updateGuest` (`PATCH /events/{id}/guests/{guestId}`). Both need `guest:write`, so door staff get 403. Register both in `backend/src/api/endpoints/index.ts`.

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
  updateGuestSchema,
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

export const restoreGuest = defineEndpoint({
  id: "guests.restore",
  method: "POST",
  path: "/events/{id}/guests/{guestId}/restore",
  summary: "Restore a cancelled guest",
  description:
    "Gives the place back on the same ticket. 422 `sold_out` if that ticket has filled up since; " +
    "422 `event_archived` for archived events. Restoring a registered guest changes nothing.",
  tag,
  access: "workspace",
  permission: { guest: ["write"] },
  params: guestParamsSchema,
  response: guestSchema,
  successStatus: 200,
});

export const updateGuest = defineEndpoint({
  id: "guests.update",
  method: "PATCH",
  path: "/events/{id}/guests/{guestId}",
  summary: "Move a guest to another ticket",
  description:
    "Changes the guest's ticket type (null = no ticket). 422 `sold_out` if the new ticket is full, " +
    "`ticket_not_found` if it belongs to another event, `guest_cancelled` if the guest has cancelled.",
  tag,
  access: "workspace",
  permission: { guest: ["write"] },
  params: guestParamsSchema,
  body: updateGuestSchema,
  response: guestSchema,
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

Two route files (Next.js folders map to the URL):

`frontend/src/app/api/v1/events/[id]/guests/[guestId]/route.ts`:
```ts
/** PATCH /api/v1/events/{id}/guests/{guestId} */
import { endpoints, handle } from "@iventis/backend/api";
import { updateGuest } from "@iventis/backend/services/guests";

export const PATCH = handle(endpoints.updateGuest, ({ ctx, params, body }) => updateGuest(ctx, params.id, params.guestId, body));
```

`frontend/src/app/api/v1/events/[id]/guests/[guestId]/restore/route.ts`:
```ts
/** POST /api/v1/events/{id}/guests/{guestId}/restore */
import { endpoints, handle } from "@iventis/backend/api";
import { restoreGuest } from "@iventis/backend/services/guests";

export const POST = handle(endpoints.restoreGuest, ({ ctx, params }) => restoreGuest(ctx, params.id, params.guestId));
```

Check (logged in as the demo organiser, with the server running; take any guest id from the event page's guest list):

```bash
curl -s -X PATCH http://localhost:3000/api/v1/events/lagos-product-summit-2026/guests/<reg_id> \
  -H "content-type: application/json" -H "cookie: <your session cookie>" \
  -d '{"ticketTypeId":null}'
```

The answer is the guest with `"ticket": null`.

## Step 4: The dashboard's data shapes

`backend/src/schemas/dashboard.ts` (new, browser-safe) defines:
- `DASHBOARD_RANGES = [7, 14, 30]` and `dashboardQuery`: `range` is read from the query string (`z.coerce.number()`), must be one of the three (400 otherwise), and defaults to 14;
- `dashboardSchema`, the whole answer. It reuses `eventSchema` (next event, with per-ticket `sold`) and `eventSummarySchema` (the "Coming up" list);
- `ACTIVITY_KINDS`: registered, cancelled, checked_in, published, joined.

`contacts` is `null` for roles that can't read contacts (door staff), so the API never sends numbers a role isn't allowed to see.

```ts
/**
 * Shapes of the dashboard data (GET /dashboard). Browser-safe.
 *
 * Every number is for the caller's workspace. Days are counted in the
 * workspace's time zone (see services/dashboard.ts), so "today" on the chart
 * is the organiser's today, not the server's.
 */
import { z } from "zod";
import { GUEST_SOURCES, type GuestSource } from "./guest.ts";
import { eventSchema, eventSummarySchema } from "./event.ts";

/** The date ranges the dashboard offers, in days. */
export const DASHBOARD_RANGES = [7, 14, 30] as const;
export type DashboardRange = (typeof DASHBOARD_RANGES)[number];

export const dashboardQuery = z.object({
  range: z.coerce
    .number()
    .refine((n): n is DashboardRange => (DASHBOARD_RANGES as readonly number[]).includes(n), "Use 7, 14 or 30.")
    .default(14)
    .describe("How many days the registration numbers cover: 7, 14 or 30."),
});

const sourceKeys = Object.keys(GUEST_SOURCES) as [GuestSource, ...GuestSource[]];

export const ACTIVITY_KINDS = ["registered", "cancelled", "checked_in", "published", "joined"] as const;
export type ActivityKind = (typeof ACTIVITY_KINDS)[number];

export const dashboardSchema = z.object({
  now: z.iso.datetime().describe("The server's time when the numbers were taken."),
  timezone: z.string().describe("Days are counted in this time zone (the workspace's latest event's)."),
  range: z.number(),
  registrations: z.object({
    total: z.number().describe("Guests who signed up in the range (and haven't cancelled)."),
    previous: z.number().describe("The same, for the range before it."),
    changePct: z.number().nullable().describe("Change against the previous range; null when that was 0."),
    sinceMonday: z.number(),
  }),
  upcoming: z.object({
    count: z.number().describe("Published events that haven't ended."),
    nextStartsAt: z.iso.datetime().nullable(),
  }),
  checkins: z.object({
    total: z.number().describe("Guests checked in during the range."),
    turnout: z.object({ pct: z.number(), events: z.number() }).nullable(),
  }),
  contacts: z
    .object({ total: z.number(), newThisMonth: z.number() })
    .nullable()
    .describe("Null for roles that can't read contacts (door staff)."),
  nextEvent: eventSchema.nullable().describe("The next published event that hasn't ended."),
  perDay: z.array(z.object({ day: z.string().describe("YYYY-MM-DD"), count: z.number() })),
  sources: z.array(z.object({ source: z.enum(sourceKeys), count: z.number() })),
  comingUp: z.array(eventSummarySchema).describe("Up to 4: upcoming published events by date, then drafts."),
  activity: z.array(
    z.object({
      kind: z.enum(ACTIVITY_KINDS),
      at: z.iso.datetime(),
      name: z.string().nullable().describe("The guest (registered, cancelled) or team member (joined)."),
      event: z.string().nullable(),
      source: z.enum(sourceKeys).nullable(),
      count: z.number().nullable().describe("checked_in: how many arrived that day."),
      role: z.string().nullable().describe("joined: their role."),
    }),
  ),
});
export type DashboardDto = z.infer<typeof dashboardSchema>;
export type ActivityItem = DashboardDto["activity"][number];
```

## Step 5: The dashboard service

`backend/src/services/dashboard.ts` (new). Read it top to bottom; the important parts:

1. **Time zone.** `workspaceTimezone()` picks the newest event's time zone (see "Words" above).
2. **Boundaries in SQL.** `now() at time zone 'Africa/Lagos'` gives the local wall-clock time. `date_trunc('day', …)` cuts it to local midnight. `… at time zone 'Africa/Lagos'` turns that local midnight back into an exact moment to compare with `created_at`. The range start is midnight `range − 1` days ago (so "14 days" means today plus the 13 days before). Monday and the 1st of the month work the same way, with `date_trunc('week')` and `date_trunc('month')`.
   - Numbers sent as query parameters arrive as text, so `${range - 1}::int` needs the cast. Without it, Postgres can't decide which `*` operator to use.
3. **Nine queries at once** with `Promise.all`:
   - the clock;
   - the range, previous range and since-Monday counts in one pass (`count(*) filter (where …)`);
   - sign-ups per local day;
   - sign-ups per source;
   - check-ins in the range;
   - turnout over tracked events (reuses `trackedEvent`, now exported from `contacts.ts`);
   - contacts (skipped for door staff);
   - the events board (from guide 07);
   - recent activity.
4. **`fillDays()`** turns "days that had sign-ups" into every day of the range, with zeros, so the chart always has exactly 7, 14 or 30 bars. It is exported and tested on its own.
5. **Change %:** `(total − previous) / previous`, rounded. It is `null` when the previous range had none, because "+∞%" says nothing useful.
6. **Next event and Coming up** come from `eventBoard()`:
   - "live" events (published, not ended) in date order;
   - then drafts, the ones with a date first.
   - The next event is loaded in full with `getEvent()`, for its per-ticket numbers.
7. **Activity** is one SQL `union all` of five small queries, each newest first and limited to 6, then sorted together and cut to 6:
   - sign-ups;
   - cancellations;
   - check-ins, one line per event per local day ("37 guests checked in at …"), not one per guest;
   - publishes;
   - people who joined the team. The workspace's creator is left out (their membership is the oldest), because "Amara joined the team" on her own dashboard is noise.

```ts
/**
 * Dashboard numbers (GET /dashboard), all for the caller's workspace.
 *
 * Days: the workspace has no time zone of its own yet, so days are counted in
 * the time zone of its most recently created event (Africa/Lagos when it has
 * none). A registration at 23:30 in Lagos belongs to that Lagos day, whatever
 * the server's clock says.
 *
 * "Registrations" count guests who signed up in the range and still hold a
 * place: a cancelled sign-up doesn't count, so the numbers match the guest
 * lists.
 */
import { and, count, desc, eq, gte, sql } from "drizzle-orm";
import { db } from "../db/client.ts";
import { contacts, events, registrations } from "../db/schema/index.ts";
import type { WorkspaceContext } from "../api/context.ts";
import { can } from "../auth/permissions.ts";
import type { ActivityItem, DashboardDto, DashboardRange } from "../schemas/dashboard.ts";
import type { GuestSource } from "../schemas/guest.ts";
import { trackedEvent } from "./contacts.ts";
import { eventBoard, getEvent } from "./events.ts";

const pct = (part: number, whole: number) => (whole ? Math.round((part / whole) * 1000) / 10 : 0);

/** The time zone days are counted in (see the top of this file). */
async function workspaceTimezone(workspaceId: string): Promise<string> {
  const [row] = await db
    .select({ timezone: events.timezone })
    .from(events)
    .where(eq(events.workspaceId, workspaceId))
    .orderBy(desc(events.createdAt))
    .limit(1);
  return row?.timezone ?? "Africa/Lagos";
}

/** Every day of the range, oldest first, with 0 where nobody signed up. */
export function fillDays(rows: { day: string; count: number }[], lastDay: string, range: number) {
  const byDay = new Map(rows.map((r) => [r.day, r.count]));
  const last = Date.parse(`${lastDay}T00:00:00Z`);
  return Array.from({ length: range }, (_, i) => {
    const day = new Date(last - (range - 1 - i) * 86_400_000).toISOString().slice(0, 10);
    return { day, count: byDay.get(day) ?? 0 };
  });
}

export async function dashboard(ctx: WorkspaceContext, range: DashboardRange): Promise<DashboardDto> {
  const ws = ctx.workspace.id;
  const tz = await workspaceTimezone(ws);
  // Midnight (in tz) at the start of the range, of the range before it, of this week and of this month.
  const local = sql`(now() at time zone ${tz})`;
  const from = sql`(date_trunc('day', ${local}) - ${range - 1}::int * interval '1 day') at time zone ${tz}`;
  const before = sql`(date_trunc('day', ${local}) - ${2 * range - 1}::int * interval '1 day') at time zone ${tz}`;
  const monday = sql`date_trunc('week', ${local}) at time zone ${tz}`;
  const monthStart = sql`date_trunc('month', ${local}) at time zone ${tz}`;
  const signedUp = and(eq(registrations.workspaceId, ws), eq(registrations.status, "registered"));
  const canReadContacts = can(ctx.workspace.roles, { contact: ["read"] });

  const [[clock], [regs], perDayRows, sourceRows, [arrivals], [turnout], contactTotals, board, activity] =
    await Promise.all([
      db.execute<{ now: string; today: string }>(sql`
        select to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as now,
               to_char(${local}, 'YYYY-MM-DD') as today
      `).then((r) => r.rows),
      db
        .select({
          total: sql<number>`(count(*) filter (where ${registrations.createdAt} >= ${from}))::int`,
          previous: sql<number>`(count(*) filter (where ${registrations.createdAt} >= ${before} and ${registrations.createdAt} < ${from}))::int`,
          sinceMonday: sql<number>`(count(*) filter (where ${registrations.createdAt} >= ${monday}))::int`,
        })
        .from(registrations)
        .where(and(signedUp, gte(registrations.createdAt, sql`least(${before}, ${monday})`))),
      db
        .select({
          day: sql<string>`to_char(${registrations.createdAt} at time zone ${tz}, 'YYYY-MM-DD')`,
          count: count(),
        })
        .from(registrations)
        .where(and(signedUp, gte(registrations.createdAt, from)))
        .groupBy(sql`1`),
      db
        .select({ source: registrations.source, count: count() })
        .from(registrations)
        .where(and(signedUp, gte(registrations.createdAt, from)))
        .groupBy(registrations.source)
        .orderBy(desc(count())),
      db
        .select({ total: count() })
        .from(registrations)
        .where(and(eq(registrations.workspaceId, ws), gte(registrations.checkedInAt, from))),
      db.execute<{ registered: number; arrived: number; events: number }>(sql`
        select count(*)::int as registered,
               (count(*) filter (where r.checked_in_at is not null))::int as arrived,
               count(distinct r.event_id)::int as events
        from registrations r join events e on e.id = r.event_id
        where r.workspace_id = ${ws} and r.status = 'registered' and ${trackedEvent}
      `).then((r) => r.rows),
      canReadContacts
        ? db
            .select({
              total: count(),
              newThisMonth: sql<number>`(count(*) filter (where ${contacts.createdAt} >= ${monthStart}))::int`,
            })
            .from(contacts)
            .where(eq(contacts.workspaceId, ws))
        : Promise.resolve([]),
      eventBoard(ctx),
      recentActivity(ws),
    ]);

  const live = board.events.filter((e) => e.phase === "live");
  const drafts = board.events
    .filter((e) => e.phase === "draft")
    .sort((a, b) => (a.startsAt ? Date.parse(a.startsAt) : Infinity) - (b.startsAt ? Date.parse(b.startsAt) : Infinity));
  const next = live[0] ?? null;
  const total = regs?.total ?? 0;
  const previous = regs?.previous ?? 0;

  return {
    now: clock!.now,
    timezone: tz,
    range,
    registrations: {
      total,
      previous,
      changePct: previous ? Math.round(((total - previous) / previous) * 100) : null,
      sinceMonday: regs?.sinceMonday ?? 0,
    },
    upcoming: { count: live.length, nextStartsAt: next?.startsAt ?? null },
    checkins: {
      total: arrivals?.total ?? 0,
      turnout: turnout?.events ? { pct: pct(turnout.arrived, turnout.registered), events: turnout.events } : null,
    },
    contacts: contactTotals[0] ?? null,
    nextEvent: next ? await getEvent(ctx, next.id) : null,
    perDay: fillDays(perDayRows, clock!.today, range),
    sources: sourceRows.map((r) => ({ source: r.source as GuestSource, count: r.count })),
    comingUp: [...live, ...drafts].slice(0, 4),
    activity,
  };
}

/**
 * The 6 latest things that happened: sign-ups, cancellations, arrivals (one
 * line per event per day, not one per guest), publishes and new team members
 * (everyone but the person who created the workspace).
 */
async function recentActivity(ws: string): Promise<ActivityItem[]> {
  const { rows } = await db.execute<{
    kind: ActivityItem["kind"];
    at: string;
    name: string | null;
    event: string | null;
    source: string | null;
    count: number | null;
    role: string | null;
  }>(sql`
    select * from (
      (select 'registered' as kind, r.created_at as at, c.name, e.title as event, r.source, null::int as count, null as role
       from registrations r join contacts c on c.id = r.contact_id join events e on e.id = r.event_id
       where r.workspace_id = ${ws} and r.status = 'registered'
       order by r.created_at desc limit 6)
      union all
      (select 'cancelled', r.cancelled_at, c.name, e.title, null, null, null
       from registrations r join contacts c on c.id = r.contact_id join events e on e.id = r.event_id
       where r.workspace_id = ${ws} and r.status = 'cancelled' and r.cancelled_at is not null
       order by r.cancelled_at desc limit 6)
      union all
      (select 'checked_in', max(r.checked_in_at), null, e.title, null, count(*)::int, null
       from registrations r join events e on e.id = r.event_id
       where r.workspace_id = ${ws} and r.checked_in_at is not null
       group by e.id, e.title, (r.checked_in_at at time zone e.timezone)::date
       order by 2 desc limit 6)
      union all
      (select 'published', e.published_at, null, e.title, null, null, null
       from events e
       where e.workspace_id = ${ws} and e.published_at is not null and e.status <> 'archived'
       order by e.published_at desc limit 6)
      union all
      (select 'joined', m.created_at, u.name, null, null, null, m.role
       from membership m join "user" u on u.id = m.user_id
       where m.organization_id = ${ws}
         and m.created_at > (select min(f.created_at) from membership f where f.organization_id = ${ws})
       order by m.created_at desc limit 6)
    ) a
    order by at desc
    limit 6
  `);
  return rows.map((r) => ({
    kind: r.kind,
    at: new Date(r.at).toISOString(),
    name: r.name,
    event: r.event,
    source: r.source as GuestSource | null,
    count: r.count,
    role: r.role,
  }));
}
```

## Step 6: Dashboard endpoint and route

`backend/src/api/endpoints/dashboard.ts` (new). It needs `event:read` and `guest:read`; every role has both, so door staff see their dashboard too (without contacts). Register it as `getDashboard` in `endpoints/index.ts`, under the Dashboard tag.

```ts
import { dashboardQuery, dashboardSchema } from "../../schemas/dashboard.ts";
import { defineEndpoint } from "../endpoint.ts";

export const getDashboard = defineEndpoint({
  id: "dashboard.get",
  method: "GET",
  path: "/dashboard",
  summary: "The numbers on the dashboard",
  description:
    "Registrations per day for the last `range` days (and the range before, for the change), upcoming events, " +
    "check-ins and turnout, contacts, where sign-ups came from, the next 4 events and the latest activity. " +
    "Days are counted in the time zone given in `timezone`.",
  tag: "Dashboard",
  access: "workspace",
  permission: { event: ["read"], guest: ["read"] },
  query: dashboardQuery,
  response: dashboardSchema,
});
```

`frontend/src/app/api/v1/dashboard/route.ts`:
```ts
/** GET /api/v1/dashboard */
import { endpoints, handle } from "@iventis/backend/api";
import { dashboard } from "@iventis/backend/services/dashboard";

export const GET = handle(endpoints.getDashboard, ({ ctx, query }) => dashboard(ctx, query.range));
```

Check: `GET /api/v1/dashboard?range=9` answers 400; `?range=7` answers 200 with `perDay` of length 7.

## Step 7: Tests

Add to `backend/tests/guests.test.ts` a `describe("cancelling, restoring and moving guests")` block. It covers:
- restore keeps the ticket and the registration date, and restoring twice is harmless;
- no restore onto a ticket that filled up meanwhile (`sold_out`), and the guest is still in the Cancelled filter;
- moving frees the old place; a full ticket refuses (`sold_out`); moving to the current ticket or to "no ticket" works;
- refusals: another event's ticket (`ticket_not_found`), a cancelled guest (`guest_cancelled`), unknown guests (404);
- door staff get 403, other workspaces 404.

New file `backend/tests/dashboard.test.ts`:
- `fillDays` fills gaps with zeros;
- an empty workspace has zeros everywhere, 14 days of zeros, and "Dayo joined as door_staff" as its only activity;
- three events (two published, one draft) and four guests, one cancelled, one moved back 10 days with SQL, one checked in. It then checks:
  - every number;
  - the 7-day view: 2 now and 1 before, so +100%;
  - `range=9` gives 400.
- Door staff get `contacts: null`; another workspace sees none of it.

```ts
/**
 * Dashboard numbers end to end: registrations in a range against the range
 * before, per day and per source; upcoming events and the next one; check-ins;
 * contacts; activity; and what door staff and other workspaces see.
 */
import { sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { endpoints, handle } from "../src/api/index.ts";
import { db } from "../src/db/client.ts";
import * as checkin from "../src/services/checkin.ts";
import * as dashboard from "../src/services/dashboard.ts";
import * as events from "../src/services/events.ts";
import * as guests from "../src/services/guests.ts";
import { addMember, createWorkspace, request, resetDatabase, signIn, signUp } from "./helpers.ts";

const routes = {
  createEvent: handle(endpoints.createEvent, ({ ctx, body }) => events.createEvent(ctx, body)),
  publish: handle(endpoints.publishEvent, ({ ctx, params }) => events.publishEvent(ctx, params.id)),
  add: handle(endpoints.addGuest, ({ ctx, params, body }) => guests.addGuest(ctx, params.id, body)),
  cancel: handle(endpoints.cancelGuest, ({ ctx, params }) => guests.cancelGuest(ctx, params.id, params.guestId)),
  scans: handle(endpoints.recordScans, ({ ctx, params, body }) => checkin.recordScans(ctx, params.id, body.scans)),
  dashboard: handle(endpoints.getDashboard, ({ ctx, query }) => dashboard.dashboard(ctx, query.range)),
};

type Route = (r: Request, c: { params: Promise<Record<string, string>> }) => Promise<Response>;
const call = (route: Route, params: Record<string, string>, init: Parameters<typeof request>[1] = {}, query = "") =>
  route(request(`/x${query}`, init), { params: Promise.resolve(params) }).then(async (res) => ({
    status: res.status,
    body: await res.json(),
  }));

const READY = {
  category: "conference",
  format: "in_person",
  summary: "A day of sharp talks.",
  description: "Talks, panels and good people.",
  timezone: "Africa/Lagos",
  venueName: "Landmark Centre",
  city: "Lagos",
  tickets: [{ name: "General", priceMinor: 0, capacity: 50 }],
} as const;

let organiser: string;
let doorStaff: string;
let outsider: string;

beforeAll(async () => {
  await resetDatabase();
  const o = await signUp("Ola Organiser", "ola@dash.test");
  const ws = await createWorkspace(o.cookie, "Ola Events", "ola-dash");
  organiser = o.cookie;
  const d = await signUp("Dayo Door", "dayo@dash.test");
  await addMember(ws, d.id, "door_staff");
  doorStaff = await signIn("dayo@dash.test");
  const x = await signUp("Xena Outsider", "xena@dash.test");
  await createWorkspace(x.cookie, "Xena Events", "xena-dash");
  outsider = x.cookie;
});

async function newEvent(title: string, startsLocal: string | null, publish: boolean) {
  const body = startsLocal ? { ...READY, title, startsLocal } : { title };
  const created = await call(routes.createEvent, {}, { method: "POST", cookie: organiser, body });
  expect(created.status).toBe(201);
  if (publish) expect((await call(routes.publish, { id: created.body.id }, { method: "POST", cookie: organiser })).status).toBe(200);
  return created.body.id as string;
}

const add = async (id: string, email: string, source = "manual") => {
  const res = await call(routes.add, { id }, { method: "POST", cookie: organiser, body: { email, name: email.split("@")[0], source } });
  expect(res.status).toBe(201);
  return res.body as { id: string; ticketCode: string };
};

const get = (cookie = organiser, query = "") => call(routes.dashboard, {}, { cookie }, query);

describe("the dashboard", () => {
  it("counts every day of the range, with zeros, in the workspace's time zone", () => {
    expect(dashboard.fillDays([{ day: "2030-03-01", count: 4 }], "2030-03-02", 3)).toEqual([
      { day: "2030-02-28", count: 0 },
      { day: "2030-03-01", count: 4 },
      { day: "2030-03-02", count: 0 },
    ]);
  });

  it("starts empty, with the team member who joined as the only activity", async () => {
    const { status, body } = await get();
    expect(status).toBe(200);
    expect(body).toMatchObject({
      range: 14,
      timezone: "Africa/Lagos",
      registrations: { total: 0, previous: 0, changePct: null, sinceMonday: 0 },
      upcoming: { count: 0, nextStartsAt: null },
      checkins: { total: 0, turnout: null },
      contacts: { total: 0, newThisMonth: 0 },
      nextEvent: null,
      sources: [],
      comingUp: [],
    });
    expect(body.perDay).toHaveLength(14);
    expect(body.perDay.every((d: { count: number }) => d.count === 0)).toBe(true);
    expect(body.activity).toEqual([expect.objectContaining({ kind: "joined", name: "Dayo Door", role: "door_staff" })]);
  });

  it("adds up registrations, sources, events, check-ins and activity", async () => {
    const first = await newEvent("First Summit", "2030-05-01T09:00", true);
    const second = await newEvent("Second Summit", "2031-05-01T09:00", true);
    await newEvent("Rough Idea", null, false);
    const a = await add(first, "a@dash.test");
    await add(first, "b@dash.test", "eventbrite");
    const c = await add(first, "c@dash.test");
    const d = await add(second, "d@dash.test", "eventbrite");
    await call(routes.cancel, { id: first, guestId: c.id }, { method: "POST", cookie: organiser });
    // d signed up 10 days ago: inside 14 days, outside 7 (and in the 7 days before those).
    await db.execute(sql`update registrations set created_at = now() - interval '10 days' where id = ${d.id}`);
    const scanned = await call(routes.scans, { id: first }, {
      method: "POST",
      cookie: doorStaff,
      body: { scans: [{ key: "dash-scan-1", code: a.ticketCode, scannedAt: new Date().toISOString(), gate: "Gate A" }] },
    });
    expect(scanned.body.results[0].result).toBe("checked_in");

    const { body } = await get();
    expect(body.registrations).toMatchObject({ total: 3, previous: 0, changePct: null });
    expect(body.perDay.at(-1).count).toBe(2);
    expect(body.perDay.reduce((n: number, d: { count: number }) => n + d.count, 0)).toBe(3);
    expect(body.sources).toEqual([
      { source: "eventbrite", count: 2 },
      { source: "manual", count: 1 },
    ]);
    expect(body.upcoming).toMatchObject({ count: 2, nextStartsAt: "2030-05-01T08:00:00.000Z" });
    expect(body.nextEvent).toMatchObject({ title: "First Summit", registered: 2, checkedIn: 1 });
    expect(body.comingUp.map((e: { title: string }) => e.title)).toEqual(["First Summit", "Second Summit", "Rough Idea"]);
    expect(body.checkins).toEqual({ total: 1, turnout: null });
    expect(body.contacts.total).toBe(4);
    expect(body.activity[0]).toMatchObject({ kind: "checked_in", event: "First Summit", count: 1 });
    expect(body.activity.map((x: { kind: string }) => x.kind)).toEqual(
      expect.arrayContaining(["cancelled", "registered", "published"]),
    );

    const week = await get(organiser, "?range=7");
    expect(week.body.registrations).toMatchObject({ total: 2, previous: 1, changePct: 100 });
    expect(week.body.perDay).toHaveLength(7);
    expect((await get(organiser, "?range=9")).status).toBe(400);
  });

  it("shows door staff the event numbers but not contacts, and other workspaces nothing of ours", async () => {
    const door = await get(doorStaff);
    expect(door.status).toBe(200);
    expect(door.body.contacts).toBeNull();
    expect(door.body.registrations.total).toBe(3);
    const other = await get(outsider);
    expect(other.body).toMatchObject({ registrations: { total: 0 }, comingUp: [], nextEvent: null, activity: [] });
  });
});
```

Run `npm test`: 10 files, 106 tests.

## Step 8: The dashboard page

`frontend/src/app/(app)/dashboard/page.tsx` is rewritten. It keeps the design's layout and classes, filled from `dashboard()`:
- The page reads `searchParams` and the login cookie, so the data part sits inside `<Suspense>` with a loading outline (Next.js `cacheComponents`, as on every data page).
- An unknown `range` falls back to 14 instead of failing.
- **Header:** the date and greeting (morning / afternoon / evening) are computed in the workspace time zone from the data's `now`. Pages may not call `Date.now()` while rendering (lint rule `react-hooks/purity`). The range tabs are `<Link>`s with `role="tab"` and `aria-selected`. "Sync all" links to the Sync page; it does nothing else until Phase 2. The tabs and Sync all stay on one row (`flex-nowrap`).
- **Four cards:**
  - Registrations, with the change against the previous range;
  - Upcoming events, with "Next in N days" counted in calendar days;
  - Checked in, with average turnout. This replaces the design's "Emails sent", because email arrives in Phase 3;
  - Contacts, with new this month. Door staff see an "Open check-in" card here instead.
- **Next up:** the next event's cover, date, place, countdown, registered / capacity and buttons. "Open page" became "Check-in", since hosted pages come later. While the event is on, it shows "Happening now" and the arrivals instead of a countdown. With no event it says so and offers "Create an event".
- **Tickets** (replaces the design's "Sync health", which needs Phase 2 listings): each ticket of the next event, with sold / quantity, places left (gold when nearly or fully sold), then Registered, Places left and Ticket sales.
- **Registrations per day:**
  - one bar per day; today is lighter ("so far");
  - the axis top is a round number just above the busiest day (`axisTop()`: 54 → 60);
  - the busiest day is labelled;
  - each bar has a tooltip;
  - "View as table" lists days for 7d and weeks otherwise.
- **Where sign-ups come from:** sources in the range with share bars. The tip below is a plain rule written from the numbers (no AI), labelled "Tip".
- **Coming up:** up to four events, with "Live", "N left", "Sold out" or "Now", and drafts with "listing N% ready" and Finish.
- **Activity:** the six latest items with "8 min ago", "Yesterday" and so on.

`frontend/src/components/app/countdown.tsx` (new) is the only client part. Its first render uses the server's `now`, so the server HTML and the browser agree (no hydration warning). After that it follows the browser clock every 20 seconds.

```tsx
"use client";

/**
 * Days, hours and minutes until an event starts, for the dashboard's "Next up"
 * card. The first render uses the server's clock (`now`), so the server and the
 * browser draw the same numbers; after that it follows the browser's clock and
 * updates every 20 seconds.
 */
import { useEffect, useState } from "react";

const BOX = "w-[68px] rounded-2xl bg-white/10 py-3 text-center ring-1 ring-white/10 backdrop-blur";

export function Countdown({ startsAt, now }: { startsAt: string; now: string }) {
  const start = Date.parse(startsAt);
  const [left, setLeft] = useState(() => Math.max(0, start - Date.parse(now)));
  useEffect(() => {
    const tick = () => setLeft(Math.max(0, start - Date.now()));
    const timer = setInterval(tick, 20_000);
    return () => clearInterval(timer);
  }, [start]);

  const minutes = Math.floor(left / 60_000);
  const parts: [number, string][] = [
    [Math.floor(minutes / 1440), "days"],
    [Math.floor(minutes / 60) % 24, "hours"],
    [minutes % 60, "mins"],
  ];
  return (
    <div className="mt-7 flex gap-2 sm:gap-3" role="timer" aria-label={`Starts in ${parts.map(([n, u]) => `${n} ${u}`).join(", ")}`}>
      {parts.map(([n, unit], i) => (
        <div key={unit} className={BOX}>
          <p className="font-display text-3xl font-bold">{i === 0 ? n : String(n).padStart(2, "0")}</p>
          <p className="text-[11px] uppercase tracking-wider text-white/50">{unit}</p>
        </div>
      ))}
    </div>
  );
}
```

Each of the three two-column rows has `[&>*]:min-w-0`. Without it, a long event title in "Coming up" made the phone page 15 px wider than the screen. A grid column is at least as wide as its content unless told otherwise.

## Step 9: The Manage guest drawer

In `frontend/src/components/app/guests.tsx`:
- **Status filter** next to the source filter: Registered (default), Cancelled, Everyone. It sets `status` in the list request.
- **A ⋮ button** on every row (only with `guest:write`) opens the `manage-guest` drawer with the guest's id as payload.
- **`ManageGuestDrawer`** finds the guest among the rows on screen and shows:
  - the facts: status, ticket, signed up, check-in, a link to their QR code;
  - "Move to another ticket": a select with places left per ticket. Full tickets can't be picked, but the current one can. Move stays disabled until the choice changes;
  - "Cancel registration", which asks first ("Their place goes back on sale and their QR code stops working at the door…") and mentions it if they already checked in;
  - "Restore registration" for cancelled guests.
- After each action, the row is replaced in place (it doesn't jump away, so a mistaken cancel can be undone right there), a toast confirms it, and `router.refresh()` updates the server-drawn counts (Guests 411, ticket bars).
- Cancelled rows are greyed and show a "Cancelled" pill in the Check-in column.
- Both drawers share one dark backdrop (`DrawerScrim`). Two backdrops stacked made the page twice as dark.

## Step 10: Seed tweaks

In `backend/scripts/seed.ts`:
- sign-up times use `power(random(), 1.6) * 28 days` instead of `random() * 28 days`. More sign-ups land close to the end, which is how real sign-ups pick up as an event nears, and the chart shows that;
- each published event's `published_at` is set to the day before its first sign-up. Otherwise every event says "published 2 min ago" after a reseed and fills the Activity list.

Run `npm run db:seed`.

## Verify the whole guide
- [ ] `npx tsc --noEmit -p backend`, `npm run typecheck`, `npm run lint` and `npm test` (106 tests) pass
- [ ] `npm run build` lists `/api/v1/dashboard`, `/api/v1/events/[id]/guests/[guestId]` and `.../restore`
- [ ] As Amara, the dashboard shows the greeting with her name and today's date. You should also see:
  - "4 events coming up";
  - about 300–400 registrations for 14 days, with a change %;
  - Upcoming 4, "Next in N days";
  - Contacts 866;
  - Design Meetup #14 as Next up, with a countdown and 96 / 150;
  - its General ticket with 54 left.
- [ ] 7d and 30d change the numbers, the chart's bar count and the URL; the tabs stay on one row with Sync all.
- [ ] The chart's busiest day has its number above its bar; hovering a bar shows a tooltip; "View as table" adds up to the total.
- [ ] Activity shows recent sign-ups with "N min ago".
- [ ] On the Events page, a past event's card shows attended and turnout (Lagos Tech Mixer around 78%).
- [ ] On an event page, ⋮ on a guest opens Manage guest:
  - Move them to another ticket: a toast appears, and the ticket bars change by one;
  - Cancel: it asks first, then the row shows Cancelled and Guests drops by one;
  - Restore: Guests goes back up.
- [ ] The Cancelled status filter lists cancelled guests.
- [ ] At 390 px wide, the dashboard doesn't scroll sideways (`document.documentElement.scrollWidth` is 390).
- [ ] As Tunde (door staff), the dashboard loads, the 4th card is "Open check-in", and guest rows have no ⋮ button.
- [ ] Your push's GitHub Actions run is green.

## Troubleshooting
- **`operator is not unique: unknown * interval`:** a number was sent as a query parameter without a cast. Write `${n}::int * interval '1 day'`.
- **The chart's "today" has fewer sign-ups than you expect, or a day looks shifted:** the days are counted in the workspace time zone (the newest event's). An event created with another time zone changes it.
- **The dashboard page scrolls sideways on a phone:** a grid column without `min-w-0` (see Step 8).
- **The backdrop is darker with the Manage drawer than with Add guests:** two `DrawerScrim`s are rendered; keep exactly one per `DrawerScope`.
- **Restore says "sold out":** correct. Someone took the place while the guest was cancelled. Move them to another ticket first (restore, then move, needs a free place), or raise the ticket's quantity in the builder.
- **`npm run build` prints "Failed to build /_global-error/page … took more than 60 seconds. Retrying":** the computer was busy. It retries by itself. If it keeps happening, close other heavy programs and build again.
- **After `npm run db:seed` the browser shows the login page:** the seed recreates the demo users, so old sessions end. Log in again.

## Versions used
- Same as guide 10. No new packages.
