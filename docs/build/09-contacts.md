# 09. Contacts: the list, segments, profiles, tags, notes, import and export

**Goal:** the Contacts page shows every person the workspace has ever met, from every event and platform, with real numbers. Organisers search and filter the list, pick a segment, open a person's profile (event history, tags, notes), tag many people at once, add one person by hand, import a CSV file of people who are not tied to an event, and download the list as a CSV file.
**Time:** about 4–5 hours.
**Before you start:** guide 08 is done, `npm test` passes (71 tests) and `npm run db:seed` ends with `... with 8 events and 1388 guests`.

## What you will build

```
Contacts page (server component loads the first page, then a client component takes over)
   numbers + segments            ── GET   /api/v1/contacts/overview
   table: search, source, event,
          segment, sort, pages   ── GET   /api/v1/contacts?q=&source=&eventId=&segment=&sort=&page=
   profile drawer                ── GET   /api/v1/contacts/{id}
      tags, notes (autosave)     ── PATCH /api/v1/contacts/{id}
   Add contact drawer            ── POST  /api/v1/contacts
   Import drawer                 ── POST  /api/v1/contacts/import   (dryRun: true, then false)
   bulk bar: Tag                 ── POST  /api/v1/contacts/tag
   bulk bar: Export              ── GET   /api/v1/contacts/export?ids=…   (text/csv)

services/people.ts    shared by guests and contacts: contact upsert, CSV reading, dry runs
services/contacts.ts  everything above
```

Words used in this guide:
- **Segment:** a saved filter with a name. This slice has five fixed ones: All contacts, Regulars (registered for 2 or more events), VIP buyers (held a ticket whose name contains "VIP"), Found us on Eventbrite (first source), Speakers & hosts (tagged speaker, speakers, host or hosts). "No-shows" needs check-in data, so it is shown greyed out until the check-in slice.
- **First source:** where we first met the person (`contacts.first_source`). It never changes after the contact is created.
- **Event count:** how many events the person is *registered* for. Cancelled places don't count.
- **Offset paging:** "page 3 of 35" (skip 50 rows, take 25). Guide 08 used cursors ("show more after this row"). See decision D-35 for why contacts use pages.
- **Subquery:** a `select` inside another query, used here to count each contact's events in the same statement that lists them.

---

## Step 1: Move the shared people code into its own module

Guide 08 put `upsertContacts`, the CSV header matching and the dry-run trick inside `services/guests.ts`. The contact import needs exactly the same code, so it moves to a new file that both services use (copying it would mean fixing every future bug twice).

Create `backend/src/services/people.ts`:

```ts
/**
 * Shared by the guest and contact services: saving people as contacts, and
 * reading people from a CSV file.
 *
 *   upsertContacts()  creates new contacts and fills in empty details of known
 *                     ones; existing details and names are never overwritten (D-30).
 *   readPeopleCsv()   finds the columns by header name, validates each row and
 *                     explains every skipped row with its spreadsheet row number.
 *   withDryRun()      runs an import in a transaction and, for a dry run, rolls
 *                     it back while still returning the result (D-32).
 */
import { sql } from "drizzle-orm";
import { db } from "../db/client.ts";
import { contacts } from "../db/schema/index.ts";
import { errors } from "../api/errors.ts";
import { parseCsv } from "../lib/csv.ts";
import { newId } from "../lib/id.ts";
import { MAX_IMPORT_ROWS, normaliseEmail, type GuestSource, type ImportColumns } from "../schemas/guest.ts";
import type { Tx } from "./events.ts";

export type ContactInput = {
  email: string;
  name: string;
  phone?: string | null;
  company?: string | null;
  jobTitle?: string | null;
  city?: string | null;
  tags?: string[];
};

/**
 * Creates the contacts that don't exist yet and fills in empty details of
 * those that do. New tags are added to existing ones. Returns email → { id, created }.
 */
export async function upsertContacts(tx: Tx, workspaceId: string, people: ContactInput[], source: GuestSource) {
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
          tags: p.tags ?? [],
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
          // Union of the old and new tags, without repeats.
          tags: sql`array(select distinct unnest(${contacts.tags} || excluded.tags))`,
          updatedAt: sql`now()`,
        },
      })
      // xmax = 0 only for a row this statement inserted (a Postgres detail).
      .returning({ id: contacts.id, email: contacts.email, created: sql<boolean>`(xmax = 0)` });
    for (const r of rows) out.set(r.email, { id: r.id, created: r.created });
  }
  return out;
}

// ---------------------------------------------------------------- reading a CSV of people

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

export type PersonRow = ContactInput & { row: number; ticket: string };
export type Skipped = { row: number; reason: string };

/**
 * Reads people from CSV text. Rows are skipped, with a reason, when the email
 * is missing or invalid, repeats an earlier row, or fails `check` (e.g. an
 * unknown ticket name). Row numbers are as a spreadsheet shows them (header = 1).
 * Throws 422 for an empty file, too many rows or no email column.
 */
export function readPeopleCsv(csv: string, check?: (person: PersonRow) => string | null) {
  const [header, ...dataRows] = parseCsv(csv);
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

  const skipped: Skipped[] = [];
  const seen = new Map<string, number>(); // email -> first row number
  const people: PersonRow[] = [];
  const cell = (row: string[], i: number) => (i >= 0 ? (row[i] ?? "").trim() : "");

  dataRows.forEach((cells, n) => {
    const row = n + 2;
    const rawEmail = cell(cells, index.email);
    const email = normaliseEmail(rawEmail);
    if (!rawEmail) return skipped.push({ row, reason: "No email" });
    if (!email) return skipped.push({ row, reason: `"${rawEmail.slice(0, 60)}" is not a valid email` });
    if (seen.has(email)) return skipped.push({ row, reason: `Same email as row ${seen.get(email)}` });
    const name =
      cell(cells, index.name) ||
      [cell(cells, index.firstName), cell(cells, index.lastName)].filter(Boolean).join(" ") ||
      email.split("@")[0]!;
    const person: PersonRow = {
      row,
      email,
      name: name.slice(0, 120),
      phone: cell(cells, index.phone).slice(0, 40) || null,
      company: cell(cells, index.company).slice(0, 120) || null,
      jobTitle: cell(cells, index.jobTitle).slice(0, 120) || null,
      city: cell(cells, index.city).slice(0, 120) || null,
      ticket: cell(cells, index.ticket),
    };
    const problem = check?.(person);
    if (problem) return skipped.push({ row, reason: problem });
    seen.set(email, row);
    people.push(person);
  });

  return { rows: dataRows.length, columns, people, skipped };
}

// ---------------------------------------------------------------- dry runs

/** Thrown inside the transaction to undo a dry run; carries the result out. */
class DryRunDone<T> {
  readonly result: T;
  constructor(result: T) {
    this.result = result;
  }
}

/**
 * Runs `work` in a transaction. For a dry run the transaction is rolled back
 * after `work` finishes, and its result is returned anyway; so a preview's
 * numbers are exactly what the real run would do.
 */
export async function withDryRun<T>(dryRun: boolean, work: (tx: Tx) => Promise<T>): Promise<T> {
  try {
    return await db.transaction(async (tx) => {
      const result = await work(tx);
      if (dryRun) throw new DryRunDone(result);
      return result;
    });
  } catch (err) {
    if (err instanceof DryRunDone) return err.result as T;
    throw err;
  }
}
```

What changed on the way:
- `ContactInput` gained `tags`. On conflict the tags become the union of the old and new ones (`array(select distinct unnest(contacts.tags || excluded.tags))`), so importing a file "tagged newsletter" never removes a tag someone already has.
- `readPeopleCsv()` does the parsing, header matching, email checks and repeat detection, and returns the rows plus the skipped ones. It takes an optional `check` function so the guest import can add its own rule (the ticket name must exist) without the contact import knowing about tickets.
- `withDryRun()` wraps the "do it, then roll back" trick from decision D-32 so any service can use it in one line.

Then update `backend/src/services/guests.ts` to use it. The import function becomes much shorter; everything else is unchanged:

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
import { toCsv } from "../lib/csv.ts";
import { newId, newSecret } from "../lib/id.ts";
import {
  GUEST_SOURCES,
  type AddGuestInput,
  type GuestDto,
  type GuestSource,
  type ImportGuestsInput,
  type ImportResult,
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

Finally, turn on unused-variable checks for the backend in `backend/tsconfig.json` (`"noUnusedLocals": true`). Moving code leaves unused imports behind, and the backend has no ESLint, so the compiler is what catches them:

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "allowImportingTsExtensions": true,
    "strict": true,
    "noUnusedLocals": true,
    "noEmit": true,
    "skipLibCheck": true,
    "esModuleInterop": true,
    "resolveJsonModule": true,
    "isolatedModules": true,
    "erasableSyntaxOnly": true,
    "verbatimModuleSyntax": true,
    "types": ["node"]
  },
  "include": ["src", "scripts", "tests", "drizzle.config.ts", "vitest.config.ts"]
}
```

Run (in `iventis`): `npx tsc --noEmit -p backend` and `npm test`. Both must pass before you go on: the 17 guest tests prove the move changed nothing.

## Step 2: Request and response shapes

Create `backend/src/schemas/contact.ts`:

```ts
/**
 * Shapes of contact data going in and out of the API.
 * Browser-safe: the Contacts page imports the segment and sort lists from here.
 */
import { z } from "zod";
import { GUEST_SOURCES, normaliseEmail, type GuestSource } from "./guest.ts";

const sourceKeys = Object.keys(GUEST_SOURCES) as [GuestSource, ...GuestSource[]];

/**
 * Ready-made groups on the Contacts page. "No-shows" needs check-in data and
 * arrives with the check-in slice, so it isn't a filter yet.
 */
export const CONTACT_SEGMENTS = {
  all: "All contacts",
  regulars: "Regulars",
  vip: "VIP buyers",
  eventbrite: "Found us on Eventbrite",
  speakers: "Speakers & hosts",
} as const;
export type ContactSegment = keyof typeof CONTACT_SEGMENTS;

export const CONTACT_SORTS = {
  events: "Most events first",
  newest: "Newest first",
  name: "Name A–Z",
} as const;
export type ContactSort = keyof typeof CONTACT_SORTS;

export const CONTACT_PAGE_SIZE = 25;

/** Trims, drops empty ones and repeats (ignoring capitals), keeps the first spelling. */
export function cleanTags(tags: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of tags) {
    const tag = raw.trim().replace(/\s+/g, " ");
    if (tag && !seen.has(tag.toLowerCase())) {
      seen.add(tag.toLowerCase());
      out.push(tag);
    }
  }
  return out;
}

const tag = z.string().trim().min(1).max(30, "Keep tags to 30 characters or fewer.");
const tags = z.array(tag).max(20, "Use at most 20 tags.").transform(cleanTags);

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Use ${max} characters or fewer.`)
    .transform((v) => (v === "" ? null : v))
    .nullable()
    .optional();

export const contactParamsSchema = z.object({
  id: z.string().min(1).max(40).describe("The contact's id (con_...)."),
});

export const createContactSchema = z
  .object({
    email: z.string().trim().toLowerCase().max(254).refine((v) => normaliseEmail(v) !== null, "Enter a valid email address."),
    name: z.string().trim().min(1, "Enter a name.").max(120),
    phone: optionalText(40),
    company: optionalText(120),
    jobTitle: optionalText(120),
    city: optionalText(120),
    notes: optionalText(2000),
    tags: tags.optional(),
  })
  .strict();
export type CreateContactInput = z.infer<typeof createContactSchema>;

export const updateContactSchema = createContactSchema
  .omit({ email: true })
  .partial()
  .strict()
  .refine((v) => Object.keys(v).length > 0, "Send at least one field to change.");
export type UpdateContactInput = z.infer<typeof updateContactSchema>;

/** Filters shared by the list and the export. */
const filters = {
  q: z.string().trim().max(100).optional().describe("Search in name, email and company."),
  source: z.enum(sourceKeys).optional().describe("Where we first met them."),
  eventId: z.string().max(40).optional().describe("Only people registered for this event."),
  segment: z.enum(Object.keys(CONTACT_SEGMENTS) as [ContactSegment, ...ContactSegment[]]).default("all"),
  sort: z.enum(Object.keys(CONTACT_SORTS) as [ContactSort, ...ContactSort[]]).default("events"),
};

export const listContactsQuery = z.object({
  ...filters,
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(CONTACT_PAGE_SIZE),
});
export type ListContactsQuery = z.infer<typeof listContactsQuery>;

export const exportContactsQuery = z.object({
  ...filters,
  ids: z
    .string()
    .max(25_000)
    .optional()
    .transform((v) => (v ? v.split(",").filter(Boolean).slice(0, 500) : undefined))
    .describe("Comma-separated contact ids: export only these (at most 500)."),
});
export type ExportContactsQuery = z.infer<typeof exportContactsQuery>;

export const tagContactsSchema = z
  .object({
    ids: z.array(z.string().max(40)).min(1, "Choose at least one contact.").max(500),
    add: z.array(tag).min(1, "Enter a tag.").max(10).transform(cleanTags),
  })
  .strict();

export const importContactsSchema = z
  .object({
    csv: z.string().min(1, "The file is empty.").max(3_000_000, "The file is too big. Split it into files under 3 MB."),
    tags: z.array(tag).max(10).transform(cleanTags).optional().describe("Tags to add to everyone in the file."),
    dryRun: z.boolean().default(false),
  })
  .strict();
export type ImportContactsInput = z.infer<typeof importContactsSchema>;

// ---------------------------------------------------------------- responses

export const contactRowSchema = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string(),
  company: z.string().nullable(),
  jobTitle: z.string().nullable(),
  tags: z.array(z.string()),
  firstSource: z.enum(sourceKeys),
  events: z.number().describe("Events they are (or were) registered for, cancelled ones not counted."),
  unsubscribed: z.boolean(),
  createdAt: z.string(),
});
export type ContactRow = z.infer<typeof contactRowSchema>;

export const contactPageSchema = z.object({
  data: z.array(contactRowSchema),
  total: z.number(),
  page: z.number(),
  pageCount: z.number(),
});
export type ContactPage = z.infer<typeof contactPageSchema>;

export const contactSchema = contactRowSchema.extend({
  phone: z.string().nullable(),
  city: z.string().nullable(),
  notes: z.string().nullable(),
  unsubscribedAt: z.string().nullable(),
  history: z.array(
    z.object({
      guestId: z.string(),
      event: z.object({
        id: z.string(),
        slug: z.string(),
        title: z.string(),
        cover: z.string().nullable(),
        startsAt: z.string().nullable(),
        timezone: z.string(),
        phase: z.enum(["draft", "live", "past", "archived"]),
      }),
      ticket: z.string().nullable(),
      source: z.enum(sourceKeys),
      status: z.enum(["registered", "cancelled"]),
    }),
  ),
});
export type ContactDto = z.infer<typeof contactSchema>;

const share = z.object({ count: z.number(), pct: z.number().describe("0–100, one decimal") });

export const contactsOverviewSchema = z.object({
  total: z.number(),
  newThisMonth: z.number(),
  cameBack: share.describe("Registered for 2 or more events."),
  unsubscribed: share,
  segments: z.array(
    z.object({
      key: z.enum(Object.keys(CONTACT_SEGMENTS) as [ContactSegment, ...ContactSegment[]]),
      label: z.string(),
      count: z.number(),
      initials: z.array(z.string()).describe("Up to three people in it, for the avatar stack."),
    }),
  ),
});
export type ContactsOverview = z.infer<typeof contactsOverviewSchema>;

export const importContactsResultSchema = z.object({
  dryRun: z.boolean(),
  rows: z.number(),
  columns: z.record(z.string(), z.string().nullable()),
  added: z.number().describe("New contacts."),
  updated: z.number().describe("Known contacts whose empty details were filled in."),
  skipped: z.array(z.object({ row: z.number(), reason: z.string() })),
  skippedCount: z.number(),
});
export type ImportContactsResult = z.infer<typeof importContactsResultSchema>;

export const tagContactsResultSchema = z.object({ updated: z.number() });
```

Notes:
- `createContactSchema` is `.strict()`: an unknown field is a `400`, not silently ignored. That catches typos like `jobtitle`.
- `updateContactSchema` has **no email**. The email is how we find the same person again across imports and platforms, so changing it would quietly split one person into two. A request with `email` is a `400`.
- `cleanTags` trims tags, squeezes repeated spaces and removes repeats ignoring case (`VIP` and `vip` are one tag, the first spelling wins). The schema around it allows at most 20 tags per contact (10 per bulk tag or import) of 30 characters each.
- `exportContactsQuery.ids` is a comma-separated string, not an array, because it travels in a download link's query string. At most 500 ids, which keeps the link under the URL length limits of browsers and proxies.

## Step 3: The contact service

Create `backend/src/services/contacts.ts`:

```ts
/**
 * Contact service: the Contacts page. Overview numbers and segments, the list
 * (search, filters, sort, page numbers), one contact with their event history,
 * add, edit, bulk tag, CSV import and export.
 *
 * Every query filters by ctx.workspace.id. Contacts are created here or, more
 * often, by the guest service when someone registers (services/people.ts).
 *
 * The list uses page numbers (offset) instead of cursors because the page
 * offers "1 2 3" and several sort orders (decision D-35). A workspace's
 * contacts are thousands, not millions, so the offset stays cheap.
 */
import { and, asc, desc, eq, ilike, inArray, or, sql, type SQL } from "drizzle-orm";
import { db } from "../db/client.ts";
import { contacts, events, registrations, ticketTypes } from "../db/schema/index.ts";
import type { WorkspaceContext } from "../api/context.ts";
import { errors } from "../api/errors.ts";
import { toCsv } from "../lib/csv.ts";
import { newId } from "../lib/id.ts";
import {
  CONTACT_SEGMENTS,
  type ContactDto,
  type ContactPage,
  type ContactRow,
  type ContactSegment,
  type ContactsOverview,
  type CreateContactInput,
  type ExportContactsQuery,
  type ImportContactsInput,
  type ImportContactsResult,
  type ListContactsQuery,
  type UpdateContactInput,
} from "../schemas/contact.ts";
import { GUEST_SOURCES, type GuestSource } from "../schemas/guest.ts";
import { phaseOf } from "./events.ts";
import { readPeopleCsv, upsertContacts, withDryRun } from "./people.ts";

// ---------------------------------------------------------------- SQL building blocks

/**
 * The outer query's contact id, always written with its table name. (In a
 * select list Drizzle writes a column without it, and inside the subqueries
 * below a bare "id" would mean the subquery's own table.)
 */
const contactId = sql`"contacts"."id"`;

/** How many events the contact is registered for (cancelled ones don't count). */
const eventCount = sql<number>`(
  select count(*)::int from ${registrations} r
  where r.contact_id = ${contactId} and r.status = 'registered'
)`;

/** WHERE condition for a segment. */
function segmentWhere(segment: ContactSegment): SQL | undefined {
  switch (segment) {
    case "all":
      return undefined;
    case "regulars":
      return sql`${eventCount} >= 2`;
    case "vip":
      return sql`exists (
        select 1 from ${registrations} r join ${ticketTypes} t on t.id = r.ticket_type_id
        where r.contact_id = ${contactId} and r.status = 'registered' and t.name ilike '%vip%'
      )`;
    case "eventbrite":
      return eq(contacts.firstSource, "eventbrite");
    case "speakers":
      return sql`exists (select 1 from unnest(${contacts.tags}) tag where lower(tag) in ('speaker', 'speakers', 'host', 'hosts'))`;
  }
}

type Filters = Pick<ListContactsQuery, "q" | "source" | "eventId" | "segment"> & { ids?: string[] };

function filtersWhere(ctx: WorkspaceContext, f: Filters): SQL | undefined {
  const pattern = f.q ? `%${f.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%` : null;
  return and(
    eq(contacts.workspaceId, ctx.workspace.id),
    f.ids ? inArray(contacts.id, f.ids) : undefined,
    pattern
      ? or(ilike(contacts.name, pattern), ilike(contacts.email, pattern), ilike(contacts.company, pattern))
      : undefined,
    f.source ? eq(contacts.firstSource, f.source) : undefined,
    f.eventId
      ? sql`exists (select 1 from ${registrations} r where r.contact_id = ${contactId}
          and r.event_id = ${f.eventId} and r.status = 'registered')`
      : undefined,
    segmentWhere(f.segment),
  );
}

const rowColumns = {
  id: contacts.id,
  name: contacts.name,
  email: contacts.email,
  company: contacts.company,
  jobTitle: contacts.jobTitle,
  tags: contacts.tags,
  firstSource: contacts.firstSource,
  events: eventCount,
  unsubscribedAt: contacts.unsubscribedAt,
  createdAt: contacts.createdAt,
};
type Row = { [K in keyof typeof rowColumns]: unknown } & {
  id: string;
  name: string;
  email: string;
  company: string | null;
  jobTitle: string | null;
  tags: string[];
  firstSource: string;
  events: number;
  unsubscribedAt: Date | null;
  createdAt: Date;
};

function toRow(r: Row): ContactRow {
  return {
    id: r.id,
    name: r.name,
    email: r.email,
    company: r.company,
    jobTitle: r.jobTitle,
    tags: r.tags,
    firstSource: r.firstSource as GuestSource,
    events: r.events,
    unsubscribed: r.unsubscribedAt !== null,
    createdAt: r.createdAt.toISOString(),
  };
}

const pct = (part: number, whole: number) => (whole ? Math.round((part / whole) * 1000) / 10 : 0);
const initialsOf = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0]!.toUpperCase())
    .filter((_, i, all) => i === 0 || i === all.length - 1)
    .join("");

// ---------------------------------------------------------------- reading

/** GET /contacts/overview: the five numbers at the top and the segment cards. */
export async function contactsOverview(ctx: WorkspaceContext): Promise<ContactsOverview> {
  const mine = eq(contacts.workspaceId, ctx.workspace.id);
  const [[totals], ...segmentRows] = await Promise.all([
    db
      .select({
        total: sql<number>`count(*)::int`,
        newThisMonth: sql<number>`(count(*) filter (where ${contacts.createdAt} >= date_trunc('month', now())))::int`,
        cameBack: sql<number>`(count(*) filter (where ${eventCount} >= 2))::int`,
        unsubscribed: sql<number>`(count(*) filter (where ${contacts.unsubscribedAt} is not null))::int`,
      })
      .from(contacts)
      .where(mine),
    ...(Object.keys(CONTACT_SEGMENTS) as ContactSegment[]).map(async (key) => {
      const where = and(mine, segmentWhere(key));
      const [[c], sample] = await Promise.all([
        db.select({ n: sql<number>`count(*)::int` }).from(contacts).where(where),
        db.select({ name: contacts.name }).from(contacts).where(where).orderBy(desc(eventCount), asc(contacts.id)).limit(3),
      ]);
      return { key, label: CONTACT_SEGMENTS[key], count: c?.n ?? 0, initials: sample.map((s) => initialsOf(s.name)) };
    }),
  ]);
  const total = totals?.total ?? 0;
  return {
    total,
    newThisMonth: totals?.newThisMonth ?? 0,
    cameBack: { count: totals?.cameBack ?? 0, pct: pct(totals?.cameBack ?? 0, total) },
    unsubscribed: { count: totals?.unsubscribed ?? 0, pct: pct(totals?.unsubscribed ?? 0, total) },
    segments: segmentRows,
  };
}

function orderOf(sort: ListContactsQuery["sort"]) {
  switch (sort) {
    case "events":
      return [desc(eventCount), asc(sql`lower(${contacts.name})`), asc(contacts.id)];
    case "newest":
      return [desc(contacts.createdAt), desc(contacts.id)];
    case "name":
      return [asc(sql`lower(${contacts.name})`), asc(contacts.id)];
  }
}

/** GET /contacts */
export async function listContacts(ctx: WorkspaceContext, query: ListContactsQuery): Promise<ContactPage> {
  const where = filtersWhere(ctx, query);
  const [rows, [count]] = await Promise.all([
    db
      .select(rowColumns)
      .from(contacts)
      .where(where)
      .orderBy(...orderOf(query.sort))
      .limit(query.limit)
      .offset((query.page - 1) * query.limit),
    db.select({ n: sql<number>`count(*)::int` }).from(contacts).where(where),
  ]);
  const total = count?.n ?? 0;
  return {
    data: (rows as Row[]).map(toRow),
    total,
    page: query.page,
    pageCount: Math.max(1, Math.ceil(total / query.limit)),
  };
}

async function findContact(ctx: WorkspaceContext, id: string) {
  const [row] = await db
    .select({ ...rowColumns, phone: contacts.phone, city: contacts.city, notes: contacts.notes })
    .from(contacts)
    .where(and(eq(contacts.workspaceId, ctx.workspace.id), eq(contacts.id, id)))
    .limit(1);
  if (!row) throw errors.notFound("contact_not_found", "Contact not found.");
  return row as Row & { phone: string | null; city: string | null; notes: string | null };
}

/** GET /contacts/{id}: the profile and every event they registered for, newest event first. */
export async function getContact(ctx: WorkspaceContext, id: string): Promise<ContactDto> {
  const row = await findContact(ctx, id);
  const history = await db
    .select({
      guestId: registrations.id,
      source: registrations.source,
      status: registrations.status,
      ticket: ticketTypes.name,
      event: events,
    })
    .from(registrations)
    .innerJoin(events, eq(events.id, registrations.eventId))
    .leftJoin(ticketTypes, eq(ticketTypes.id, registrations.ticketTypeId))
    .where(and(eq(registrations.workspaceId, ctx.workspace.id), eq(registrations.contactId, id)))
    .orderBy(sql`${events.startsAt} desc nulls last`, desc(registrations.createdAt));
  return {
    ...toRow(row),
    phone: row.phone,
    city: row.city,
    notes: row.notes,
    unsubscribedAt: row.unsubscribedAt?.toISOString() ?? null,
    history: history.map((h) => ({
      guestId: h.guestId,
      event: {
        id: h.event.id,
        slug: h.event.slug,
        title: h.event.title,
        cover: h.event.cover,
        startsAt: h.event.startsAt?.toISOString() ?? null,
        timezone: h.event.timezone,
        phase: phaseOf(h.event),
      },
      ticket: h.ticket,
      source: h.source as GuestSource,
      status: h.status as "registered" | "cancelled",
    })),
  };
}

// ---------------------------------------------------------------- writing

/** POST /contacts: 409 if the email is already a contact (with its id, to open it instead). */
export async function createContact(ctx: WorkspaceContext, input: CreateContactInput): Promise<ContactDto> {
  const [created] = await db
    .insert(contacts)
    .values({
      id: newId("con"),
      workspaceId: ctx.workspace.id,
      email: input.email,
      name: input.name,
      phone: input.phone ?? null,
      company: input.company ?? null,
      jobTitle: input.jobTitle ?? null,
      city: input.city ?? null,
      notes: input.notes ?? null,
      tags: input.tags ?? [],
      firstSource: "manual",
    })
    .onConflictDoNothing({ target: [contacts.workspaceId, contacts.email] })
    .returning({ id: contacts.id });
  if (!created) {
    const [existing] = await db
      .select({ id: contacts.id })
      .from(contacts)
      .where(and(eq(contacts.workspaceId, ctx.workspace.id), eq(contacts.email, input.email)));
    throw errors.conflict("contact_exists", `${input.email} is already in your contacts.`, { contactId: existing?.id });
  }
  return getContact(ctx, created.id);
}

/** PATCH /contacts/{id}: change details, tags (the whole list) or notes. The email can't change. */
export async function updateContact(ctx: WorkspaceContext, id: string, input: UpdateContactInput): Promise<ContactDto> {
  const updated = await db
    .update(contacts)
    .set(input)
    .where(and(eq(contacts.workspaceId, ctx.workspace.id), eq(contacts.id, id)))
    .returning({ id: contacts.id });
  if (updated.length === 0) throw errors.notFound("contact_not_found", "Contact not found.");
  return getContact(ctx, id);
}

/** A Postgres text[] from strings, one parameter each (Drizzle would turn a JS array into a row). */
const textArray = (values: string[]) => sql`array[${sql.join(values.map((v) => sql`${v}`), sql`, `)}]::text[]`;

/** POST /contacts/tag: adds tags to many contacts at once (tags they already have are kept once). */
export async function tagContacts(ctx: WorkspaceContext, input: { ids: string[]; add: string[] }) {
  const rows = await db
    .update(contacts)
    .set({
      // Keep the existing tags, then add the new ones not already there (ignoring capitals).
      tags: sql`${contacts.tags} || array(
        select t from unnest(${textArray(input.add)}) with ordinality as n(t, i)
        where lower(t) <> all (select lower(x) from unnest(${contacts.tags}) x)
        order by i
      )`,
    })
    .where(and(eq(contacts.workspaceId, ctx.workspace.id), inArray(contacts.id, input.ids)))
    .returning({ id: contacts.id });
  return { updated: rows.length };
}

/** POST /contacts/import: adds new people, fills in empty details of known ones. Dry run = preview. */
export async function importContacts(ctx: WorkspaceContext, input: ImportContactsInput): Promise<ImportContactsResult> {
  return withDryRun(input.dryRun, async (tx) => {
    const file = readPeopleCsv(input.csv);
    const people = file.people.map((p) => ({ ...p, tags: input.tags ?? [] }));
    const saved = await upsertContacts(tx, ctx.workspace.id, people, "import");
    const added = [...saved.values()].filter((c) => c.created).length;
    const { ticket: _ticket, ...columns } = file.columns;
    return {
      dryRun: input.dryRun,
      rows: file.rows,
      columns,
      added,
      updated: saved.size - added,
      skipped: file.skipped.slice(0, 50),
      skippedCount: file.skipped.length,
    };
  });
}

/** GET /contacts/export: the filtered list (or the chosen ids) as CSV. */
export async function exportContacts(ctx: WorkspaceContext, query: ExportContactsQuery) {
  const rows = (await db
    .select({ ...rowColumns, phone: contacts.phone, city: contacts.city })
    .from(contacts)
    .where(filtersWhere(ctx, query))
    .orderBy(...orderOf(query.sort))) as (Row & { phone: string | null; city: string | null })[];
  const day = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium" });
  const csv = toCsv([
    ["Name", "Email", "Phone", "Company", "Job title", "City", "Tags", "Events", "First found via", "Added", "Unsubscribed"],
    ...rows.map((r) => [
      r.name,
      r.email,
      r.phone,
      r.company,
      r.jobTitle,
      r.city,
      r.tags.join(", "),
      r.events,
      GUEST_SOURCES[r.firstSource as GuestSource] ?? r.firstSource,
      day.format(r.createdAt),
      r.unsubscribedAt ? "Yes" : "",
    ]),
  ]);
  return { filename: `contacts-${new Date().toISOString().slice(0, 10)}.csv`, csv, count: rows.length };
}
```

How the important parts work:

**Counting events per contact in the same query.** `eventCount` is a subquery: `(select count(*) from registrations r where r.contact_id = "contacts"."id" and r.status = 'registered')`. Write the outer column as `` sql`"contacts"."id"` `` (the `contactId` constant), **not** `${contacts.id}`. Inside a `select` list Drizzle prints `${contacts.id}` as a bare `"id"`, and inside the subquery a bare `"id"` means `r.id`, the registration's own id. The query still runs, but every count is 0. This bit us during the build.

**Segments are just `where` clauses** (`segmentWhere`). That keeps the overview's counts and the filtered table using the exact same rule. If they used different code, the card could say "40 VIP buyers" while the list showed 39.

**Pages, not cursors (decision D-35).** The design shows page numbers, and people jump around a contact list ("Name A–Z", page 12). The list is also sorted by things that change (event count), which makes cursors fragile. `listContacts` returns `{ data, total, page, pageCount }`. A page number past the end returns an empty `data` list; the page only offers numbers up to `pageCount`.

**Ties are broken by id.** Every sort ends with `contacts.id`, so two contacts with the same event count never swap places between page 1 and page 2.

**Passing a JS array to Postgres.** `` sql`${["a","b"]}` `` becomes a *row* `("a","b")`, not an array, and Postgres answers "cannot cast type record to text[]". The `textArray()` helper builds `array['a','b']::text[]` instead. `tagContacts` uses it to add tags to many contacts in one statement, skipping tags a contact already has (case-insensitive).

**Adding a contact that exists** returns `409 contact_exists` with `details.contactId`, so the page can offer "Open their profile" instead of a dead end. The insert uses `onConflictDoNothing()` and then checks whether a row came back, so two people adding the same email at the same moment can't both succeed.

**Import** uses `readPeopleCsv` and `upsertContacts` from Step 1 with `firstSource: "import"`, plus the optional "tag everyone in this file" tags. Like the guest import, existing details are never overwritten; empty ones are filled in (decision D-30).

**Export** writes Name, Email, Phone, Company, Job title, City, Tags, Events, First found via, Added and Unsubscribed, through `toCsv()` from guide 08 (byte-order mark and formula protection included). With `ids` it exports only those people; without, everyone matching the filters.

## Step 4: Endpoints and route files

Create `backend/src/api/endpoints/contacts.ts`:

```ts
import { z } from "zod";
import {
  contactPageSchema,
  contactParamsSchema,
  contactSchema,
  contactsOverviewSchema,
  createContactSchema,
  exportContactsQuery,
  importContactsResultSchema,
  importContactsSchema,
  listContactsQuery,
  tagContactsResultSchema,
  tagContactsSchema,
  updateContactSchema,
} from "../../schemas/contact.ts";
import { defineEndpoint } from "../endpoint.ts";

const tag = "Contacts";

export const contactsOverview = defineEndpoint({
  id: "contacts.overview",
  method: "GET",
  path: "/contacts/overview",
  summary: "Totals and segment counts for the Contacts page",
  tag,
  access: "workspace",
  permission: { contact: ["read"] },
  response: contactsOverviewSchema,
});

export const listContacts = defineEndpoint({
  id: "contacts.list",
  method: "GET",
  path: "/contacts",
  summary: "Contacts, filtered and sorted, by page number",
  description: "Uses `page` (1, 2, 3...) rather than a cursor, so the page can offer numbered pages and several sort orders.",
  tag,
  access: "workspace",
  permission: { contact: ["read"] },
  query: listContactsQuery,
  response: contactPageSchema,
});

export const getContact = defineEndpoint({
  id: "contacts.get",
  method: "GET",
  path: "/contacts/{id}",
  summary: "One contact with their event history",
  tag,
  access: "workspace",
  permission: { contact: ["read"] },
  params: contactParamsSchema,
  response: contactSchema,
});

export const createContact = defineEndpoint({
  id: "contacts.create",
  method: "POST",
  path: "/contacts",
  summary: "Add a contact",
  description: "409 `contact_exists` (with `details.contactId`) when the email is already a contact.",
  tag,
  access: "workspace",
  permission: { contact: ["write"] },
  body: createContactSchema,
  response: contactSchema,
  rateLimit: { max: 120, window: 60 },
});

export const updateContact = defineEndpoint({
  id: "contacts.update",
  method: "PATCH",
  path: "/contacts/{id}",
  summary: "Change a contact's details, tags or notes",
  description: "`tags`, when sent, replaces the whole list. The email can't be changed.",
  tag,
  access: "workspace",
  permission: { contact: ["write"] },
  params: contactParamsSchema,
  body: updateContactSchema,
  response: contactSchema,
  rateLimit: { max: 240, window: 60 },
});

export const tagContacts = defineEndpoint({
  id: "contacts.tag",
  method: "POST",
  path: "/contacts/tag",
  summary: "Add tags to many contacts",
  tag,
  access: "workspace",
  permission: { contact: ["write"] },
  body: tagContactsSchema,
  response: tagContactsResultSchema,
  successStatus: 200,
});

export const importContacts = defineEndpoint({
  id: "contacts.import",
  method: "POST",
  path: "/contacts/import",
  summary: "Import contacts from a CSV file",
  description: "Same columns as the guest import. Known people only get their empty details filled in. `dryRun: true` previews.",
  tag,
  access: "workspace",
  permission: { contact: ["write"] },
  body: importContactsSchema,
  response: importContactsResultSchema,
  successStatus: 200,
  rateLimit: { max: 20, window: 60 },
});

export const exportContacts = defineEndpoint({
  id: "contacts.export",
  method: "GET",
  path: "/contacts/export",
  summary: "Download contacts as a CSV file",
  description: "Takes the list's filters, or `ids` for chosen contacts.",
  tag,
  access: "workspace",
  permission: { contact: ["export"] },
  query: exportContactsQuery,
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
import * as contacts from "./contacts.ts";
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
  contactsOverview: contacts.contactsOverview,
  listContacts: contacts.listContacts,
  getContact: contacts.getContact,
  createContact: contacts.createContact,
  updateContact: contacts.updateContact,
  tagContacts: contacts.tagContacts,
  importContacts: contacts.importContacts,
  exportContacts: contacts.exportContacts,
};
```

Who may do what:

| Endpoint | Permission | Organiser | Editor | Door staff |
|---|---|---|---|---|
| overview, list, get | `contact:read` | yes | yes | no |
| create, update, tag, import | `contact:write` | yes | yes | no |
| export | `contact:export` | yes | yes | no |

Door staff can't see contacts at all: they need the guest list on the door, not the organiser's whole address book.

The route files, in `frontend/src/app/api/v1/contacts/`. Order matters for one reason: `overview`, `tag`, `import` and `export` are folders next to `[id]`. Next.js always prefers a fixed folder name over `[id]`, so `/contacts/overview` never reaches the profile route.

`route.ts`:

```ts
/** GET and POST /api/v1/contacts */
import { endpoints, handle } from "@iventis/backend/api";
import { createContact, listContacts } from "@iventis/backend/services/contacts";

export const GET = handle(endpoints.listContacts, ({ ctx, query }) => listContacts(ctx, query));

export const POST = handle(endpoints.createContact, ({ ctx, body }) => createContact(ctx, body));
```

`overview/route.ts`:

```ts
/** GET /api/v1/contacts/overview */
import { endpoints, handle } from "@iventis/backend/api";
import { contactsOverview } from "@iventis/backend/services/contacts";

export const GET = handle(endpoints.contactsOverview, ({ ctx }) => contactsOverview(ctx));
```

`[id]/route.ts`:

```ts
/** GET and PATCH /api/v1/contacts/{id} */
import { endpoints, handle } from "@iventis/backend/api";
import { getContact, updateContact } from "@iventis/backend/services/contacts";

export const GET = handle(endpoints.getContact, ({ ctx, params }) => getContact(ctx, params.id));

export const PATCH = handle(endpoints.updateContact, ({ ctx, params, body }) => updateContact(ctx, params.id, body));
```

`tag/route.ts`:

```ts
/** POST /api/v1/contacts/tag */
import { endpoints, handle } from "@iventis/backend/api";
import { tagContacts } from "@iventis/backend/services/contacts";

export const POST = handle(endpoints.tagContacts, ({ ctx, body }) => tagContacts(ctx, body));
```

`import/route.ts`:

```ts
/** POST /api/v1/contacts/import */
import { endpoints, handle } from "@iventis/backend/api";
import { importContacts } from "@iventis/backend/services/contacts";

export const POST = handle(endpoints.importContacts, ({ ctx, body }) => importContacts(ctx, body));
```

`export/route.ts` (sets the download file name):

```ts
/** GET /api/v1/contacts/export (a CSV download) */
import { endpoints, handle } from "@iventis/backend/api";
import { exportContacts } from "@iventis/backend/services/contacts";

export const GET = handle(endpoints.exportContacts, async ({ ctx, query, response }) => {
  const { filename, csv } = await exportContacts(ctx, query);
  response.headers.set("Content-Disposition", `attachment; filename="${filename}"`);
  return csv;
});
```

Check with curl (logged-in cookie jar from guide 05):

```
curl -s -b jar.txt "localhost:3000/api/v1/contacts/overview"
curl -s -b jar.txt "localhost:3000/api/v1/contacts?segment=vip&limit=2"
curl -s -b jar.txt -X POST localhost:3000/api/v1/contacts -H "content-type: application/json" -d '{"email":"Marco.Bianchi@guests.demo.iventis.test","name":"Marco"}'
curl -s -b jar.txt "localhost:3000/api/v1/contacts/export" -D - -o contacts.csv
```

The first shows `"total":866` and five segments; the second `"total":40`; the third `409 contact_exists` with a `contactId`; the fourth `Content-Type: text/csv; charset=utf-8` and `filename="contacts-YYYY-MM-DD.csv"`.

## Step 5: Tests

Create `backend/tests/contacts.test.ts`:

```ts
/**
 * Contacts API end to end: overview numbers, segments, list filters and
 * sorting, profile with event history, add, edit, bulk tag, import, export,
 * and who may do what.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { endpoints, handle } from "../src/api/index.ts";
import { parseCsv } from "../src/lib/csv.ts";
import * as contacts from "../src/services/contacts.ts";
import * as events from "../src/services/events.ts";
import * as guests from "../src/services/guests.ts";
import { addMember, createWorkspace, request, resetDatabase, signIn, signUp } from "./helpers.ts";

const routes = {
  createEvent: handle(endpoints.createEvent, ({ ctx, body }) => events.createEvent(ctx, body)),
  addGuest: handle(endpoints.addGuest, ({ ctx, params, body }) => guests.addGuest(ctx, params.id, body)),
  cancelGuest: handle(endpoints.cancelGuest, ({ ctx, params }) => guests.cancelGuest(ctx, params.id, params.guestId)),
  overview: handle(endpoints.contactsOverview, ({ ctx }) => contacts.contactsOverview(ctx)),
  list: handle(endpoints.listContacts, ({ ctx, query }) => contacts.listContacts(ctx, query)),
  get: handle(endpoints.getContact, ({ ctx, params }) => contacts.getContact(ctx, params.id)),
  create: handle(endpoints.createContact, ({ ctx, body }) => contacts.createContact(ctx, body)),
  update: handle(endpoints.updateContact, ({ ctx, params, body }) => contacts.updateContact(ctx, params.id, body)),
  tag: handle(endpoints.tagContacts, ({ ctx, body }) => contacts.tagContacts(ctx, body)),
  import: handle(endpoints.importContacts, ({ ctx, body }) => contacts.importContacts(ctx, body)),
  export: handle(endpoints.exportContacts, async ({ ctx, query }) => (await contacts.exportContacts(ctx, query)).csv),
};

type Route = (r: Request, c: { params: Promise<Record<string, string>> }) => Promise<Response>;
const call = (route: Route, init: Parameters<typeof request>[1] = {}, query = "", params: Record<string, string> = {}) =>
  route(request(`/x${query}`, init), { params: Promise.resolve(params) });
const json = async (res: Response) => ({ status: res.status, body: await res.json() });

let organiser: string;
let doorStaff: string;
let outsider: string;
let summit: { id: string; vip: string; standard: string };
let meetup: string;
const ids: Record<string, string> = {};

/** Who is registered where (built in beforeAll). */
async function guest(eventId: string, email: string, name: string, extra: object = {}) {
  const res = await json(await call(routes.addGuest, { method: "POST", cookie: organiser, body: { email, name, ...extra } }, "", { id: eventId }));
  expect(res.status).toBe(201);
  ids[email] = res.body.contactId;
  return res.body;
}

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

  const s = await json(
    await routes.createEvent(
      request("/events", {
        method: "POST",
        cookie: organiser,
        body: { title: "Summit", startsLocal: "2030-03-01T09:00", tickets: [{ name: "VIP", priceMinor: 0, capacity: null }, { name: "Standard", priceMinor: 0, capacity: null }] },
      }),
    ),
  );
  summit = { id: s.body.id, vip: s.body.tickets[0].id, standard: s.body.tickets[1].id };
  const m = await json(
    await routes.createEvent(request("/events", { method: "POST", cookie: organiser, body: { title: "Meetup", startsLocal: "2030-01-01T18:00" } })),
  );
  meetup = m.body.id;

  // Amara: both events, VIP at the summit (a regular and a VIP buyer).
  await guest(summit.id, "amara@example.test", "Amara Okafor", { ticketTypeId: summit.vip, source: "eventbrite", company: "Paystack" });
  await guest(meetup, "amara@example.test", "Amara Okafor");
  // Bola: summit only, standard.
  await guest(summit.id, "bola@example.test", "Bola Adeyemi", { ticketTypeId: summit.standard, source: "luma" });
  // Chidi: both events, but cancelled the meetup, so one event counts.
  await guest(summit.id, "chidi@example.test", "Chidi Eze", { ticketTypeId: summit.standard });
  const c = await guest(meetup, "chidi@example.test", "Chidi Eze");
  await call(routes.cancelGuest, { method: "POST", cookie: organiser }, "", { id: meetup, guestId: c.id });
});

describe("overview and segments", () => {
  it("counts contacts, regulars, VIP buyers and sources", async () => {
    const res = await json(await call(routes.overview, { cookie: organiser }));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ total: 3, newThisMonth: 3, cameBack: { count: 1, pct: 33.3 }, unsubscribed: { count: 0, pct: 0 } });
    const seg = Object.fromEntries(res.body.segments.map((s: { key: string; count: number }) => [s.key, s.count]));
    expect(seg).toEqual({ all: 3, regulars: 1, vip: 1, eventbrite: 1, speakers: 0 });
    expect(res.body.segments.find((s: { key: string }) => s.key === "regulars").initials).toEqual(["AO"]);
  });
});

describe("listing contacts", () => {
  const names = (body: { data: { name: string }[] }) => body.data.map((c) => c.name);

  it("sorts by most events, then name; cancelled registrations don't count", async () => {
    const res = await json(await call(routes.list, { cookie: organiser }));
    expect(names(res.body)).toEqual(["Amara Okafor", "Bola Adeyemi", "Chidi Eze"]);
    expect(res.body.data.map((c: { events: number }) => c.events)).toEqual([2, 1, 1]);
    expect(res.body).toMatchObject({ total: 3, page: 1, pageCount: 1 });
  });

  it("filters by search, first source, event and segment", async () => {
    const q = async (query: string) => names((await json(await call(routes.list, { cookie: organiser }, query))).body);
    expect(await q("?q=paystack")).toEqual(["Amara Okafor"]);
    expect(await q("?source=luma")).toEqual(["Bola Adeyemi"]);
    expect(await q(`?eventId=${meetup}`)).toEqual(["Amara Okafor"]); // Chidi cancelled
    expect(await q("?segment=vip")).toEqual(["Amara Okafor"]);
    expect(await q("?sort=name")).toEqual(["Amara Okafor", "Bola Adeyemi", "Chidi Eze"]);
  });

  it("pages with page numbers", async () => {
    const p2 = await json(await call(routes.list, { cookie: organiser }, "?limit=2&page=2"));
    expect(p2.body).toMatchObject({ total: 3, page: 2, pageCount: 2 });
    expect(names(p2.body)).toEqual(["Chidi Eze"]);
  });
});

describe("one contact", () => {
  it("shows the event history, latest event first, with ticket, source and status", async () => {
    const res = await json(await call(routes.get, { cookie: organiser }, "", { id: ids["chidi@example.test"]! }));
    expect(res.status).toBe(200);
    expect(res.body.history.map((h: { event: { title: string }; status: string; ticket: string | null }) => [h.event.title, h.status, h.ticket])).toEqual([
      ["Summit", "registered", "Standard"],
      ["Meetup", "cancelled", null],
    ]);
  });

  it("adds a contact, and refuses an email that is already a contact", async () => {
    const res = await json(
      await call(routes.create, { method: "POST", cookie: organiser, body: { email: "New@Example.test", name: "New Person", tags: ["VIP", " vip ", "speaker"] } }),
    );
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ email: "new@example.test", firstSource: "manual", events: 0, tags: ["VIP", "speaker"] });
    const again = await json(await call(routes.create, { method: "POST", cookie: organiser, body: { email: "amara@example.test", name: "X" } }));
    expect(again.status).toBe(409);
    expect(again.body.error).toMatchObject({ code: "contact_exists", details: { contactId: ids["amara@example.test"] } });
  });

  it("edits details, tags and notes, but never the email", async () => {
    const id = ids["bola@example.test"]!;
    const res = await json(
      await call(routes.update, { method: "PATCH", cookie: organiser, body: { notes: "Prefers WhatsApp.", tags: ["Speaker"], phone: "+234 1" } }, "", { id }),
    );
    expect(res.body).toMatchObject({ notes: "Prefers WhatsApp.", tags: ["Speaker"], phone: "+234 1" });
    const email = await call(routes.update, { method: "PATCH", cookie: organiser, body: { email: "other@example.test" } }, "", { id });
    expect(email.status).toBe(400);
    const overview = await json(await call(routes.overview, { cookie: organiser }));
    // "Speaker" (Bola) and "speaker" (New Person) both count as speakers.
    expect(overview.body.segments.find((s: { key: string }) => s.key === "speakers").count).toBe(2);
  });

  it("tags many contacts without repeating a tag they already have", async () => {
    const res = await json(
      await call(routes.tag, { method: "POST", cookie: organiser, body: { ids: [ids["amara@example.test"], ids["bola@example.test"]], add: ["fintech", "SPEAKER"] } }),
    );
    expect(res.body).toEqual({ updated: 2 });
    const bola = await json(await call(routes.get, { cookie: organiser }, "", { id: ids["bola@example.test"]! }));
    expect(bola.body.tags).toEqual(["Speaker", "fintech"]);
    const amara = await json(await call(routes.get, { cookie: organiser }, "", { id: ids["amara@example.test"]! }));
    expect(amara.body.tags).toEqual(["fintech", "SPEAKER"]);
  });
});

describe("import and export", () => {
  it("previews, then adds new people and only fills in empty details of known ones", async () => {
    const csv = "Name,Email,Company,Phone\nAmara Changed,amara@example.test,Other Co,+234 9\nDayo New,dayo.new@example.test,Acme,\nBad,nope,,";
    const preview = await json(await call(routes.import, { method: "POST", cookie: organiser, body: { csv, tags: ["lagos"], dryRun: true } }));
    expect(preview.body).toMatchObject({ dryRun: true, rows: 3, added: 1, updated: 1, skippedCount: 1 });
    expect((await json(await call(routes.list, { cookie: organiser }, "?q=dayo.new"))).body.total).toBe(0);

    const real = await json(await call(routes.import, { method: "POST", cookie: organiser, body: { csv, tags: ["lagos"] } }));
    expect(real.body).toMatchObject({ added: 1, updated: 1 });
    const amara = await json(await call(routes.get, { cookie: organiser }, "", { id: ids["amara@example.test"]! }));
    expect(amara.body).toMatchObject({ name: "Amara Okafor", company: "Paystack", phone: "+234 9" });
    expect(amara.body.tags).toContain("lagos");
  });

  it("exports the filtered list or chosen ids as CSV", async () => {
    const all = parseCsv(await (await call(routes.export, { cookie: organiser }, "?sort=name")).text());
    expect(all[0]).toEqual(["Name", "Email", "Phone", "Company", "Job title", "City", "Tags", "Events", "First found via", "Added", "Unsubscribed"]);
    expect(all.slice(1).map((r) => r[0])).toEqual(["Amara Okafor", "Bola Adeyemi", "Chidi Eze", "Dayo New", "New Person"]);
    const chosen = parseCsv(await (await call(routes.export, { cookie: organiser }, `?ids=${ids["bola@example.test"]}`)).text());
    expect(chosen.slice(1).map((r) => [r[0], r[7], r[8]])).toEqual([["Bola Adeyemi", "1", "Luma"]]);
  });
});

describe("who may do what", () => {
  it("door staff can't open contacts; other workspaces see nothing", async () => {
    expect((await call(routes.list, { cookie: doorStaff })).status).toBe(403);
    expect((await call(routes.get, { cookie: outsider }, "", { id: ids["amara@example.test"]! })).status).toBe(404);
    const tagged = await json(await call(routes.tag, { method: "POST", cookie: outsider, body: { ids: [ids["amara@example.test"]], add: ["x"] } }));
    expect(tagged.body).toEqual({ updated: 0 });
  });
});
```

The tests build their own small workspace (a handful of contacts across two events), so the expected numbers don't depend on the seed. Run (in `iventis`): `npm test`. Check: `Test Files 8 passed`, `Tests 82 passed`.

## Step 6: Finish the demo contacts in the seed

The seed already creates 866 contacts through the guest imports (guide 08). `finishDemoContacts()` makes them look lived-in:
- the people named in the design get tags (Amara: VIP, fintech; Marco: speaker, VIP; and so on), through `tagContacts`, the same service the page uses;
- everyone holding a "Speakers & guests" ticket is tagged `speaker`, which fills the Speakers & hosts segment;
- each contact's `created_at` becomes their first registration time, so "N this month" and "Newest first" are realistic instead of "everyone joined during the seed";
- about 1.2% are unsubscribed, picked by `abs(hashtext(email)) % 1000 < 12`, so the same people are picked on every run.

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
import { contacts, emailOutbox, events, invitation, rateLimit, registrations, ticketTypes, user, workspace } from "../src/db/schema/index.ts";
import { env } from "../src/env.ts";
import type { WorkspaceContext } from "../src/api/context.ts";
import type { EventFieldsInput } from "../src/schemas/event.ts";
import { createEvent, publishEvent } from "../src/services/events.ts";
import { addGuest, importGuests } from "../src/services/guests.ts";
import { tagContacts } from "../src/services/contacts.ts";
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

/** Tags from the design's Contacts page, contact dates and a few unsubscribes. */
async function finishDemoContacts(ctx: WorkspaceContext) {
  const idOf = async (email: string) =>
    (await db.select({ id: contacts.id }).from(contacts).where(eq(contacts.email, email)))[0]!.id;
  const tagged: [string, string[]][] = [
    ["amara.okafor@guests.demo.iventis.test", ["VIP", "fintech"]],
    ["daniel.reyes@guests.demo.iventis.test", ["product"]],
    ["chloe.martin@guests.demo.iventis.test", ["design"]],
    ["marco.bianchi@guests.demo.iventis.test", ["speaker", "VIP"]],
    ["tunde.bakare@guests.demo.iventis.test", ["door staff"]],
  ];
  for (const [email, add] of tagged) await tagContacts(ctx, { ids: [await idOf(email)], add });

  // Everyone holding a speaker ticket is tagged "speaker" (the "Speakers & hosts" segment).
  const speakers = await db
    .select({ id: registrations.contactId })
    .from(registrations)
    .innerJoin(ticketTypes, eq(ticketTypes.id, registrations.ticketTypeId))
    .where(eq(ticketTypes.name, "Speakers & guests"));
  if (speakers.length) await tagContacts(ctx, { ids: speakers.map((s) => s.id), add: ["speaker"] });

  // A contact exists since their first registration; about 1.2% have unsubscribed (as in the design).
  await db.execute(sql`
    update ${contacts} c
    set created_at = coalesce((select min(r.created_at) from ${registrations} r where r.contact_id = c.id), c.created_at),
        unsubscribed_at = case when abs(hashtext(c.email)) % 1000 < 12 then now() - interval '3 days' end
    where c.workspace_id = ${ctx.workspace.id}
  `);
}

async function main() {
  refuseOutsideDevelopment();
  console.log(`Seeding ${new URL(env.DATABASE_URL).pathname.slice(1)} ...`);
  await removeDemoData();
  const seed = await createDemoData();
  const { ctx, created } = await createDemoEvents(seed);
  const guestCount = await createDemoGuests(ctx, created);
  await finishDemoContacts(ctx);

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

## Step 7: Frontend files touched in this slice (for reference)

- `frontend/src/components/app/people-ui.tsx` (new): source pill colours, initials, input and label styles, tabs and the tag chip (VIP in gold), shared by guests and contacts
- `frontend/src/components/app/guests.tsx`: imports those from `people-ui.tsx` instead of defining its own
- `frontend/src/components/app/contacts.tsx` (new): the whole Contacts page after the first load: numbers, segments, table, pages, bulk bar and the three drawers
- `frontend/src/app/(app)/contacts/page.tsx`: checks `contact:read` (door staff get a "no access" panel), loads the overview, page 1 and the event list, then renders `ContactsBoard`
- `frontend/src/app/globals.css`: `.iv-scroll { position: relative; }`. A table's visually hidden header label (`sr-only`) is absolutely positioned. Without a positioned scroll box around the table, it escapes the box's clipping and makes the whole page scroll sideways.
- `dashboard`, `analytics` and `checkin` pages: their header button groups no longer wrap onto a second line

## Verify the whole guide
- [ ] `npx tsc --noEmit -p backend`, `npm run typecheck`, `npm run lint` and `npm test` (82 tests) pass
- [ ] `npm run db:seed` ends with `... with 8 events and 1388 guests`
- [ ] Logged in as `amara@demo.iventis.test`, Contacts shows 866 total, Came back 40%, Unsubscribed 2% (17 people), and the segments Regulars 342, VIP buyers 40, Found us on Eventbrite 324, Speakers & hosts 12
- [ ] Searching "marco" shows one contact (Paystack, tags speaker and VIP); clicking it opens the profile with the summit in the event history
- [ ] Typing a note shows "Saved" a moment later and is still there after a page reload; adding a tag shows it on the table row at once
- [ ] Add contact with an email that exists (any capitals) says "already in your contacts" and offers "Open their profile"
- [ ] Import: a file with one new person, one bad email and one existing person previews "1 new contact, 1 already in your contacts, 1 skipped"; Import adds one and the total goes up by one
- [ ] Ticking rows shows the bulk bar; Tag adds the tag to all of them; Export downloads only them
- [ ] The header buttons stay on one row at every width (beside the title from 1280px, under it below that, icons only on a phone) and the page never scrolls sideways
- [ ] Logged in as `tunde@demo.iventis.test` (door staff), Contacts shows "Contacts are for organisers and editors"
- [ ] Your push's GitHub Actions run is green

## Troubleshooting
- **Every contact shows 0 events:** a subquery compares with `${contacts.id}`, which Drizzle prints as a bare `"id"`. Use the `contactId` constant (`"contacts"."id"`). See Step 3.
- **`cannot cast type record to text[]`:** a JS array went into a `sql` template directly. Use `textArray()`.
- **`/api/v1/contacts/overview` returns `404 not_found`:** the `overview` folder is missing or misspelled, so the request reached `[id]` with the id "overview".
- **The page scrolls sideways at some widths:** a scroll box with an absolutely positioned child is missing `position: relative`. Check the element is inside `.iv-scroll`.
- **The VIP segment is empty after a reseed:** it matches ticket *names* containing "vip" (any case). Check that the summit still has its "VIP" ticket type.
- **Tags appear twice with different capitals:** tags must go through `cleanTags()` (create, update) or the case-insensitive check in `tagContacts()`.

## Versions used
- Same as guide 07. No new packages.
