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

/**
 * An event "used check-in" once it is over and at least one guest was checked
 * in. Only those events say anything about who came (see CONTACT_SEGMENTS).
 * `e` is the events table's alias in the query around it.
 */
export const trackedEvent = sql.raw(`(coalesce(e.ends_at, e.starts_at) < now()
  and exists (select 1 from registrations x where x.event_id = e.id and x.checked_in_at is not null))`);

/** True when the contact didn't come to the last finished event (that used check-in) they registered for. */
const missedLastEvent = sql`coalesce((
  select r.checked_in_at is null
  from ${registrations} r join ${events} e on e.id = r.event_id
  where r.contact_id = ${contactId} and r.status = 'registered' and ${trackedEvent}
  order by e.starts_at desc
  limit 1
), false)`;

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
    case "no_shows":
      return missedLastEvent;
  }
}

type Filters = Pick<ListContactsQuery, "q" | "source" | "eventId" | "segment"> & { ids?: string[] };

function filtersWhere(ctx: WorkspaceContext, f: Filters): SQL | undefined {
  const pattern = f.q ? `%${f.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%` : null;
  return and(
    eq(contacts.workspaceId, ctx.workspace.id),
    f.ids ? inArray(contacts.id, f.ids) : undefined,
    pattern
      ? or(
          ilike(contacts.name, pattern),
          ilike(contacts.email, pattern),
          ilike(contacts.company, pattern),
          // A tag, written in full (any capitals): /contacts?q=Summit invite lists everyone Ask Ivy tagged.
          sql`exists (select 1 from unnest(${contacts.tags}) t where lower(t) = lower(${f.q}))`,
        )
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
  const [[turnout], [totals], ...segmentRows] = await Promise.all([
    db.execute<{ registered: number; arrived: number; events: number }>(sql`
      select count(*)::int as registered,
             (count(*) filter (where r.checked_in_at is not null))::int as arrived,
             count(distinct e.id)::int as events
      from ${registrations} r join ${events} e on e.id = r.event_id
      where r.workspace_id = ${ctx.workspace.id} and r.status = 'registered' and ${trackedEvent}
    `).then((r) => r.rows),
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
    turnout: turnout?.events ? { pct: pct(turnout.arrived, turnout.registered), events: turnout.events } : null,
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
      checkedInAt: registrations.checkedInAt,
      tracked: sql<boolean>`coalesce((select ${trackedEvent} from ${events} e where e.id = ${registrations.eventId}), false)`,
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
    turnout: {
      attended: history.filter((h) => h.tracked && h.status === "registered" && h.checkedInAt).length,
      of: history.filter((h) => h.tracked && h.status === "registered").length,
    },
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
      checkedInAt: h.checkedInAt?.toISOString() ?? null,
      tracked: h.tracked,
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
