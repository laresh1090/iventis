/**
 * Event service: create, read, update, publish, archive, duplicate, delete.
 *
 * Rules that hold for every function here:
 *   - every query filters by ctx.workspace.id, so a workspace only ever sees its own events;
 *   - an event can be addressed by its id (evt_...) or its slug;
 *   - ticket types, agenda items and speakers are saved in the same transaction as
 *     the event, so a half-saved event can never exist;
 *   - "file:..." pictures (cover, speaker photos) must be uploads of the same workspace;
 *   - a published event must stay publishable: an edit that would break that is refused;
 *   - a ticket type that guests hold can't be removed, nor made smaller than what is sold.
 */
import { and, asc, count, eq, ilike, inArray, ne, or, sql, type SQL } from "drizzle-orm";
import { db } from "../db/client.ts";
import { agendaItems, events, registrations, speakers, ticketTypes, workspace } from "../db/schema/index.ts";
import type { WorkspaceContext } from "../api/context.ts";
import { errors } from "../api/errors.ts";
import { afterCursor, decodeCursor, toPage, type PageQuery } from "../api/pagination.ts";
import { newId } from "../lib/id.ts";
import type { EventDto, EventFieldsInput, EventPhase, EventSummaryDto } from "../schemas/event.ts";
import { refToUrl } from "../schemas/file.ts";
import { readiness } from "../shared/event-readiness.ts";
import { saleState } from "../shared/tickets.ts";
import { assertOwnFiles } from "./files.ts";
import { localToUtc, utcToLocal } from "../shared/time.ts";

export type EventRow = typeof events.$inferSelect;
type TicketRow = typeof ticketTypes.$inferSelect;
type AgendaRow = typeof agendaItems.$inferSelect;
type SpeakerRow = typeof speakers.$inferSelect;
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

export function toDto(
  row: EventRow,
  tickets: TicketRow[],
  agenda: AgendaRow[],
  speakerRows: SpeakerRow[],
  guests: GuestCounts = NO_GUESTS,
): EventDto {
  const local = (at: Date | null) => (at ? utcToLocal(at, row.timezone) : null);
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
    tickets: tickets.map((t) => {
      const sold = guests.byTicket.get(t.id) ?? 0;
      return {
        id: t.id,
        name: t.name,
        priceMinor: t.priceMinor,
        capacity: t.capacity,
        sold,
        salesStart: t.salesStart?.toISOString() ?? null,
        salesEnd: t.salesEnd?.toISOString() ?? null,
        salesStartLocal: local(t.salesStart),
        salesEndLocal: local(t.salesEnd),
        saleState: saleState({ ...t, sold }, row.endsAt ?? row.startsAt),
        hidden: t.hidden,
      };
    }),
    agenda: agenda.map((a) => ({ id: a.id, time: a.time, title: a.title })),
    speakers: speakerRows.map((s) => ({
      id: s.id,
      name: s.name,
      role: s.role,
      bio: s.bio,
      photo: s.photo,
      photoUrl: refToUrl(s.photo),
    })),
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

/**
 * Ticket types and guest numbers of these events; with `detail`, also their
 * agenda and speakers (only one event's page needs those, lists don't).
 */
export async function childrenOf(eventIds: string[], tx: Tx | typeof db = db, detail = false) {
  if (eventIds.length === 0) {
    return {
      tickets: new Map<string, TicketRow[]>(),
      agenda: new Map<string, AgendaRow[]>(),
      speakers: new Map<string, SpeakerRow[]>(),
      guests: new Map<string, GuestCounts>(),
    };
  }
  const [ticketRows, agendaRows, speakerRows, countRows] = await Promise.all([
    tx.select().from(ticketTypes).where(inArray(ticketTypes.eventId, eventIds)).orderBy(asc(ticketTypes.position)),
    detail
      ? tx.select().from(agendaItems).where(inArray(agendaItems.eventId, eventIds)).orderBy(asc(agendaItems.position))
      : [],
    detail
      ? tx.select().from(speakers).where(inArray(speakers.eventId, eventIds)).orderBy(asc(speakers.position))
      : [],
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
  return { tickets: group(ticketRows), agenda: group(agendaRows), speakers: group(speakerRows), guests };
}

export async function getEvent(ctx: WorkspaceContext, idOrSlug: string): Promise<EventDto> {
  const row = await findEventRow(ctx, idOrSlug);
  const { tickets, agenda, speakers: people, guests } = await childrenOf([row.id], db, true);
  return toDto(row, tickets.get(row.id) ?? [], agenda.get(row.id) ?? [], people.get(row.id) ?? [], guests.get(row.id));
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
function columnsFrom(input: EventFieldsInput, current: EventRow | null, defaults = { timezone: "Africa/Lagos" }) {
  const timezone = input.timezone ?? current?.timezone ?? defaults.timezone;
  // Keep the same wall time when only the time zone changes.
  const keepLocal = (at: Date | null | undefined) => (at && current ? utcToLocal(at, current.timezone) : null);
  const startsLocal = input.startsLocal !== undefined ? input.startsLocal : keepLocal(current?.startsAt);
  const endsLocal = input.endsLocal !== undefined ? input.endsLocal : keepLocal(current?.endsAt);
  const startsAt = startsLocal ? localToUtc(startsLocal, timezone) : null;
  const endsAt = endsLocal ? localToUtc(endsLocal, timezone) : null;
  if (startsAt && endsAt && endsAt <= startsAt) {
    throw errors.businessRule("ends_before_start", "The event must end after it starts.");
  }

  const { tickets: _t, agenda: _a, speakers: _p, startsLocal: _s, endsLocal: _e, ...plain } = input;
  return { ...plain, timezone, startsAt, endsAt };
}

/**
 * Saves the ticket list: keeps rows whose id is sent, adds new ones, deletes the rest.
 * Refuses (422) to delete a ticket type guests hold, or to make one smaller than
 * what is already sold: guests would silently lose their ticket otherwise.
 */
async function saveTickets(
  tx: Tx,
  ctx: WorkspaceContext,
  eventId: string,
  timezone: string,
  list: NonNullable<EventFieldsInput["tickets"]>,
) {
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
    // Sale dates: local wall time in the event's time zone -> exact moments. Left out = unchanged.
    const at = (v: string | null | undefined) => (v === undefined ? undefined : v === null ? null : localToUtc(v, timezone));
    const salesStart = at(t.salesStartLocal);
    const salesEnd = at(t.salesEndLocal);
    if (salesStart && salesEnd && salesEnd <= salesStart) {
      throw errors.businessRule("sales_end_before_start", `"${t.name}": sales must end after they start.`, {
        ticket: t.name,
      });
    }
    const values = {
      name: t.name,
      priceMinor: t.priceMinor,
      capacity: t.capacity,
      position,
      ...(salesStart !== undefined ? { salesStart } : {}),
      ...(salesEnd !== undefined ? { salesEnd } : {}),
      ...(t.hidden !== undefined ? { hidden: t.hidden } : {}),
    };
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

/** Replaces the speaker list (kept ids stay the same, so links to a speaker keep working). */
async function saveSpeakers(tx: Tx, ctx: WorkspaceContext, eventId: string, list: NonNullable<EventFieldsInput["speakers"]>) {
  await assertOwnFiles(tx, ctx.workspace.id, list.map((s) => s.photo));
  const removed = await tx.delete(speakers).where(eq(speakers.eventId, eventId)).returning({ id: speakers.id });
  if (list.length === 0) return;
  const reuse = keepIds(removed, "spk");
  await tx.insert(speakers).values(
    list.map((s, position) => ({
      id: reuse(s.id),
      workspaceId: ctx.workspace.id,
      eventId,
      name: s.name,
      role: s.role,
      bio: s.bio,
      photo: s.photo,
      position,
    })),
  );
}

/**
 * For lists saved by "delete all, insert again": a sent id is reused only if
 * it was one of this event's rows (and only once); anything else gets a new
 * id. So a made-up id, or one from another event, can never clash.
 */
function keepIds(removed: { id: string }[], prefix: "spk" | "agd") {
  const mine = new Set(removed.map((r) => r.id));
  return (id: string | undefined) => {
    if (id && mine.delete(id)) return id;
    return newId(prefix);
  };
}

async function saveAgenda(tx: Tx, ctx: WorkspaceContext, eventId: string, list: NonNullable<EventFieldsInput["agenda"]>) {
  const removed = await tx.delete(agendaItems).where(eq(agendaItems.eventId, eventId)).returning({ id: agendaItems.id });
  if (list.length === 0) return;
  const reuse = keepIds(removed, "agd");
  await tx.insert(agendaItems).values(
    list.map((a, position) => ({
      id: reuse(a.id),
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
  const { tickets, agenda, speakers: people, guests } = await childrenOf([eventId], tx, true);
  const dto = toDto(row, tickets.get(eventId) ?? [], agenda.get(eventId) ?? [], people.get(eventId) ?? [], guests.get(eventId));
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
    await assertOwnFiles(tx, ctx.workspace.id, [input.cover]);
    // New events start in the workspace's time zone and currency unless the input says otherwise.
    const [defaults] = await tx
      .select({ timezone: workspace.timezone, currency: workspace.currency })
      .from(workspace)
      .where(eq(workspace.id, ctx.workspace.id));
    const timezone = input.timezone ?? defaults?.timezone ?? "Africa/Lagos";
    await tx.insert(events).values({
      cover: "library:ballroom-setup", // the builder's default picture
      currency: defaults?.currency ?? "NGN",
      ...columnsFrom({ ...input, title }, null, { timezone }),
      id,
      workspaceId: ctx.workspace.id,
      slug: await uniqueSlug(tx, ctx.workspace.id, title),
      title,
      status: "draft",
      createdBy: ctx.user.id,
    });
    if (input.tickets) await saveTickets(tx, ctx, id, timezone, input.tickets);
    if (input.agenda) await saveAgenda(tx, ctx, id, input.agenda);
    if (input.speakers) await saveSpeakers(tx, ctx, id, input.speakers);
    return finish(tx, ctx, id);
  });
}

export async function updateEvent(ctx: WorkspaceContext, idOrSlug: string, input: EventFieldsInput): Promise<EventDto> {
  return db.transaction(async (tx) => {
    const current = await findEventRow(ctx, idOrSlug, tx);
    if (current.status === "archived") {
      throw errors.businessRule("event_archived", "Archived events can't be edited.");
    }
    if (input.cover !== undefined) await assertOwnFiles(tx, ctx.workspace.id, [input.cover]);
    const values: Partial<typeof events.$inferInsert> = columnsFrom(input, current);
    // While an event is a draft its web address follows the title. Once it is
    // published, the address stays fixed so shared links keep working.
    if (input.title && current.status === "draft" && input.title !== current.title) {
      values.slug = await uniqueSlug(tx, ctx.workspace.id, input.title, current.id);
    }
    await tx.update(events).set(values).where(eq(events.id, current.id));
    if (input.tickets) await saveTickets(tx, ctx, current.id, values.timezone ?? current.timezone, input.tickets);
    if (input.agenda) await saveAgenda(tx, ctx, current.id, input.agenda);
    if (input.speakers) await saveSpeakers(tx, ctx, current.id, input.speakers);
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

/** A new draft with the same details, tickets, agenda and speakers; dates (and ticket sale dates) are cleared. */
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
    tickets: source.tickets.map(({ name, priceMinor, capacity, hidden }) => ({ name, priceMinor, capacity, hidden })),
    agenda: source.agenda.map(({ time, title }) => ({ time, title })),
    speakers: source.speakers.map(({ name, role, bio, photo }) => ({ name, role, bio, photo })),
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

