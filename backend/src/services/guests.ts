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
