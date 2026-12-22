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
import { heldPlaces } from "./payments.ts";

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
export async function lockTickets(tx: Tx, eventId: string): Promise<TicketRow[]> {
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

/**
 * Refuses (422, rolling everything back) when a ticket type now has more guests
 * than its quantity. Places held by people paying right now (pending orders,
 * services/payments.ts) count as taken, so they can't be given away under them.
 */
export async function assertCapacity(tx: Tx, eventId: string, tickets: TicketRow[]) {
  const limited = tickets.filter((t) => t.capacity !== null);
  if (limited.length === 0) return;
  const [rows, holds] = await Promise.all([
    tx
      .select({ ticketTypeId: registrations.ticketTypeId, n: count() })
      .from(registrations)
      .where(and(eq(registrations.eventId, eventId), eq(registrations.status, "registered")))
      .groupBy(registrations.ticketTypeId),
    heldPlaces(tx, eventId),
  ]);
  for (const t of limited) {
    const held = holds.get(t.id) ?? 0;
    const n = (rows.find((r) => r.ticketTypeId === t.id)?.n ?? 0) + held;
    if (n > t.capacity!) {
      const holding = held ? ` (${held} held for people paying now)` : "";
      throw errors.businessRule(
        "sold_out",
        n - t.capacity! === 1
          ? `"${t.name}" is sold out (${t.capacity} of ${t.capacity} taken${holding}).`
          : `Not enough places on "${t.name}": it has ${t.capacity}, and this would make ${n}${holding}.`,
        { ticketTypeId: t.id, capacity: t.capacity, wouldBe: n, held },
      );
    }
  }
}

/** Who is adding guests: a team member, or nobody (a guest registering on the event page). */
export type AddedBy = { workspaceId: string; userId: string | null };
const teamMember = (ctx: WorkspaceContext): AddedBy => ({ workspaceId: ctx.workspace.id, userId: ctx.user.id });

/**
 * Registers contacts for the event. People already registered are left as they
 * are; people who had cancelled are registered again with the new ticket.
 * Returns the contact ids that were added (or re-added).
 */
export async function register(
  tx: Tx,
  by: AddedBy,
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
          workspaceId: by.workspaceId,
          eventId: event.id,
          contactId: e.contactId,
          ticketTypeId: e.ticketTypeId,
          source,
          ticketCode: newSecret(),
          addedBy: by.userId,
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
    const added = await register(tx, teamMember(ctx), event, [{ contactId, ticketTypeId: ticket?.id ?? null }], input.source);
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
      teamMember(ctx),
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
