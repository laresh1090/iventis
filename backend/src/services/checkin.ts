/**
 * Check-in service: the door. Scans (QR or by name), walk-ins, undo, the
 * roster a phone keeps for offline use, and the live numbers.
 *
 * Rules that hold for every function here:
 *   - the event is found inside the caller's workspace (404 otherwise);
 *   - a ticket code is looked up only inside the caller's workspace, so a code
 *     from another organiser's event is simply "not valid";
 *   - the first scan wins: a guest's check-in time is the earliest scan, even
 *     when that scan was made offline and arrives later than another phone's;
 *   - every scan is logged in checkin_scans with the phone's own key, and a key
 *     already logged is answered again without changing anything, so a phone
 *     that lost its connection mid-request can simply send again;
 *   - cancelled guests are never checked in.
 */
import { createHash } from "node:crypto";
import { and, asc, count, desc, eq, gt, isNotNull, sql } from "drizzle-orm";
import { db } from "../db/client.ts";
import { checkinScans, contacts, events, registrations, ticketTypes, user } from "../db/schema/index.ts";
import type { WorkspaceContext } from "../api/context.ts";
import { errors } from "../api/errors.ts";
import { newId } from "../lib/id.ts";
import {
  ticketCodeFrom,
  type CheckinStats,
  type Roster,
  type RosterGuest,
  type ScanInput,
  type ScanMethod,
  type ScanOutcome,
  type ScanResult,
  type UndoCheckinInput,
  type WalkInInput,
} from "../schemas/checkin.ts";
import { findEventRow, type Tx } from "./events.ts";
import { addGuest } from "./guests.ts";

type EventRow = typeof events.$inferSelect;

/** SHA-256 of a ticket code, base64url: what the roster sends instead of the code. */
export function hashTicketCode(code: string): string {
  return createHash("sha256").update(code).digest("base64url");
}

// ---------------------------------------------------------------- the roster

const rosterColumns = {
  id: registrations.id,
  name: contacts.name,
  email: contacts.email,
  company: contacts.company,
  ticket: ticketTypes.name,
  status: registrations.status,
  checkedInAt: registrations.checkedInAt,
  gate: registrations.checkinGate,
  ticketCode: registrations.ticketCode,
};
type RosterRow = {
  id: string;
  name: string;
  email: string;
  company: string | null;
  ticket: string | null;
  status: string;
  checkedInAt: Date | null;
  gate: string | null;
  ticketCode: string;
};

function toRosterGuest(r: RosterRow): RosterGuest {
  return {
    id: r.id,
    name: r.name,
    email: r.email,
    company: r.company,
    ticket: r.ticket,
    status: r.status as RosterGuest["status"],
    checkedInAt: r.checkedInAt?.toISOString() ?? null,
    gate: r.gate,
    codeHash: hashTicketCode(r.ticketCode),
  };
}

function selectRoster(tx: Tx | typeof db = db) {
  return tx
    .select(rosterColumns)
    .from(registrations)
    .innerJoin(contacts, eq(contacts.id, registrations.contactId))
    .leftJoin(ticketTypes, eq(ticketTypes.id, registrations.ticketTypeId));
}

/**
 * GET /events/{id}/checkin/roster. Without `since`: every guest (cancelled ones
 * too, so the phone can say "cancelled" offline). With `since`: only guests
 * changed after it, plus a few seconds of overlap so a change committed while
 * the last roster was being read is never missed (the phone merges by id).
 */
export async function checkinRoster(ctx: WorkspaceContext, eventRef: string, since?: string): Promise<Roster> {
  const event = await findEventRow(ctx, eventRef);
  const asOf = new Date();
  const changedAfter = since ? new Date(new Date(since).getTime() - 5_000) : null;
  const rows = (await selectRoster()
    .where(
      and(
        eq(registrations.workspaceId, ctx.workspace.id),
        eq(registrations.eventId, event.id),
        changedAfter ? gt(registrations.updatedAt, changedAfter) : undefined,
      ),
    )
    .orderBy(asc(registrations.id))) as RosterRow[];
  return { asOf: asOf.toISOString(), full: !changedAfter, guests: rows.map(toRosterGuest) };
}

// ---------------------------------------------------------------- scanning

/** A phone's clock can be ahead; a scan is never later than the moment the server gets it. */
const clampToNow = (iso: string) => new Date(Math.min(new Date(iso).getTime(), Date.now()));

async function rosterGuest(tx: Tx, registrationId: string): Promise<RosterGuest | null> {
  const [row] = await selectRoster(tx).where(eq(registrations.id, registrationId)).limit(1);
  return row ? toRosterGuest(row as RosterRow) : null;
}

/** For "already in": when, where and by whom the guest was first checked in. */
async function firstCheckin(tx: Tx, registrationId: string) {
  const [row] = await tx
    .select({ at: registrations.checkedInAt, gate: registrations.checkinGate, by: user.name })
    .from(registrations)
    .leftJoin(user, eq(user.id, registrations.checkedInBy))
    .where(eq(registrations.id, registrationId))
    .limit(1);
  return row?.at ? { at: row.at.toISOString(), gate: row.gate, by: row.by } : null;
}

type Found =
  | { result: "not_found" }
  | { result: "other_event"; registrationId: string; event: Pick<EventRow, "title" | "startsAt"> }
  | { result: "cancelled"; registrationId: string }
  | { result: "ok"; registrationId: string };

/** Finds the registration a scan points at, inside the workspace. */
async function findTarget(tx: Tx, ctx: WorkspaceContext, event: EventRow, scan: ScanInput): Promise<Found> {
  const code = scan.code !== undefined ? ticketCodeFrom(scan.code) : null;
  if (scan.code !== undefined && !code) return { result: "not_found" };
  const [row] = await tx
    .select({ id: registrations.id, eventId: registrations.eventId, status: registrations.status, event: events })
    .from(registrations)
    .innerJoin(events, eq(events.id, registrations.eventId))
    .where(
      and(
        eq(registrations.workspaceId, ctx.workspace.id),
        code ? eq(registrations.ticketCode, code) : eq(registrations.id, scan.guestId!),
      ),
    )
    .limit(1);
  if (!row) return { result: "not_found" };
  if (row.eventId !== event.id) {
    // A guest id from another event is just a wrong id; a real ticket for another event is worth saying.
    return code ? { result: "other_event", registrationId: row.id, event: row.event } : { result: "not_found" };
  }
  if (row.status === "cancelled") return { result: "cancelled", registrationId: row.id };
  return { result: "ok", registrationId: row.id };
}

/** Builds the answer for a scan from what is stored now. */
async function outcome(
  tx: Tx,
  key: string,
  result: ScanResult,
  registrationId: string | null,
  otherEvent: Pick<EventRow, "title" | "startsAt"> | null = null,
): Promise<ScanOutcome> {
  if (result === "other_event") {
    // Don't send the other event's guest details to this event's door.
    return {
      key,
      result,
      guest: null,
      firstCheckin: null,
      otherEvent: otherEvent ? { title: otherEvent.title, startsAt: otherEvent.startsAt?.toISOString() ?? null } : null,
    };
  }
  return {
    key,
    result,
    guest: registrationId ? await rosterGuest(tx, registrationId) : null,
    firstCheckin: result === "already_in" && registrationId ? await firstCheckin(tx, registrationId) : null,
    otherEvent: null,
  };
}

async function logScan(
  tx: Tx,
  ctx: WorkspaceContext,
  event: EventRow,
  scan: { key: string; gate?: string | null; scannedAt: Date },
  method: ScanMethod,
  result: ScanResult,
  registrationId: string | null,
) {
  await tx
    .insert(checkinScans)
    .values({
      id: newId("scn"),
      workspaceId: ctx.workspace.id,
      eventId: event.id,
      scanKey: scan.key,
      registrationId,
      userId: ctx.user.id,
      gate: scan.gate ?? null,
      method,
      result,
      scannedAt: scan.scannedAt,
    })
    .onConflictDoNothing({ target: [checkinScans.workspaceId, checkinScans.scanKey] });
}

/** The answer already given for a key, if this scan was sent before. */
async function replay(tx: Tx, ctx: WorkspaceContext, key: string): Promise<ScanOutcome | null> {
  const [seen] = await tx
    .select({ result: checkinScans.result, registrationId: checkinScans.registrationId })
    .from(checkinScans)
    .where(and(eq(checkinScans.workspaceId, ctx.workspace.id), eq(checkinScans.scanKey, key)))
    .limit(1);
  if (!seen) return null;
  let other: Pick<EventRow, "title" | "startsAt"> | null = null;
  if (seen.result === "other_event" && seen.registrationId) {
    [other = null] = await tx
      .select({ title: events.title, startsAt: events.startsAt })
      .from(registrations)
      .innerJoin(events, eq(events.id, registrations.eventId))
      .where(eq(registrations.id, seen.registrationId));
  }
  return outcome(tx, key, seen.result as ScanResult, seen.registrationId, other);
}

/** Checks one guest in (first scan wins). True when this scan is now their check-in. */
async function markArrived(tx: Tx, ctx: WorkspaceContext, registrationId: string, at: Date, gate: string | null) {
  const updated = await tx
    .update(registrations)
    .set({ checkedInAt: at, checkedInBy: ctx.user.id, checkinGate: gate })
    .where(
      and(
        eq(registrations.id, registrationId),
        eq(registrations.status, "registered"),
        sql`(${registrations.checkedInAt} is null or ${registrations.checkedInAt} > ${at})`,
      ),
    )
    .returning({ id: registrations.id });
  return updated.length > 0;
}

async function scanOne(tx: Tx, ctx: WorkspaceContext, event: EventRow, scan: ScanInput, method: ScanMethod) {
  const earlier = await replay(tx, ctx, scan.key);
  if (earlier) return earlier;

  const at = clampToNow(scan.scannedAt);
  const found = await findTarget(tx, ctx, event, scan);
  let result: ScanResult;
  let registrationId: string | null = null;
  switch (found.result) {
    case "not_found":
      result = "not_found";
      break;
    case "other_event":
    case "cancelled":
      result = found.result;
      registrationId = found.registrationId;
      break;
    case "ok":
      registrationId = found.registrationId;
      result = (await markArrived(tx, ctx, registrationId, at, scan.gate ?? null)) ? "checked_in" : "already_in";
      break;
  }
  await logScan(tx, ctx, event, { key: scan.key, gate: scan.gate, scannedAt: at }, method, result, registrationId);
  return outcome(tx, scan.key, result, registrationId, found.result === "other_event" ? found.event : null);
}

/**
 * POST /events/{id}/checkin/scans: one scan when online, or a phone's whole
 * offline queue at once. Answers each scan in the order sent. One transaction
 * per scan, so one bad scan never loses the others.
 */
export async function recordScans(ctx: WorkspaceContext, eventRef: string, scans: ScanInput[]) {
  const event = await findEventRow(ctx, eventRef);
  const results: ScanOutcome[] = [];
  for (const scan of scans) {
    results.push(await db.transaction((tx) => scanOne(tx, ctx, event, scan, scan.code !== undefined ? "qr" : "search")));
  }
  return { results };
}

/**
 * POST /events/{id}/checkin/walk-in: adds someone at the door (source "Walk-in")
 * and checks them in. Needs a connection: the ticket's quantity must be checked.
 * 409 already_registered (with guestId) when they are on the list already.
 */
export async function walkIn(ctx: WorkspaceContext, eventRef: string, input: WalkInInput): Promise<ScanOutcome> {
  const { key, gate, ...person } = input;
  const guest = await addGuest(ctx, eventRef, { ...person, source: "walk_in" });
  const event = await findEventRow(ctx, eventRef);
  return db.transaction((tx) =>
    scanOne(tx, ctx, event, { key, guestId: guest.id, scannedAt: new Date().toISOString(), gate }, "walk_in"),
  );
}

/** POST /events/{id}/checkin/undo: for a scan of the wrong person. The guest is "not yet arrived" again. */
export async function undoCheckin(ctx: WorkspaceContext, eventRef: string, input: UndoCheckinInput): Promise<ScanOutcome> {
  const event = await findEventRow(ctx, eventRef);
  return db.transaction(async (tx) => {
    const earlier = await replay(tx, ctx, input.key);
    if (earlier) return earlier;
    const updated = await tx
      .update(registrations)
      .set({ checkedInAt: null, checkedInBy: null, checkinGate: null })
      .where(
        and(
          eq(registrations.workspaceId, ctx.workspace.id),
          eq(registrations.eventId, event.id),
          eq(registrations.id, input.guestId),
        ),
      )
      .returning({ id: registrations.id });
    if (updated.length === 0) throw errors.notFound("guest_not_found", "Guest not found.");
    await logScan(tx, ctx, event, { key: input.key, gate: input.gate, scannedAt: new Date() }, "undo", "undone", input.guestId);
    return outcome(tx, input.key, "undone", input.guestId);
  });
}

// ---------------------------------------------------------------- live numbers

const BUCKET_MS = 15 * 60_000;
const MAX_BUCKETS = 16; // four hours of 15-minute bars

/** 15-minute bars from the first check-in of the last four hours to the last one (or now, if the door is still busy). */
function fillArrivals(rows: { start: Date; n: number }[], now = new Date()): CheckinStats["arrivals"] {
  if (rows.length === 0) return [];
  const counts = new Map(rows.map((r) => [r.start.getTime(), r.n]));
  const first = rows[0]!.start.getTime();
  let last = rows[rows.length - 1]!.start.getTime();
  const nowBucket = Math.floor(now.getTime() / BUCKET_MS) * BUCKET_MS;
  if (nowBucket > last && nowBucket - last <= 2 * 60 * 60_000) last = nowBucket;
  const out: CheckinStats["arrivals"] = [];
  for (let t = Math.max(first, last - (MAX_BUCKETS - 1) * BUCKET_MS); t <= last; t += BUCKET_MS) {
    out.push({ start: new Date(t).toISOString(), count: counts.get(t) ?? 0 });
  }
  return out;
}

/** GET /events/{id}/checkin/stats: what the check-in page shows next to the scanner. */
export async function checkinStats(ctx: WorkspaceContext, eventRef: string): Promise<CheckinStats> {
  const event = await findEventRow(ctx, eventRef);
  const ofEvent = and(eq(registrations.workspaceId, ctx.workspace.id), eq(registrations.eventId, event.id));
  const registered = and(ofEvent, eq(registrations.status, "registered"));
  const arrived = and(registered, isNotNull(registrations.checkedInAt));

  const [[totals], tickets, perTicket, buckets, recent, staff] = await Promise.all([
    db
      .select({
        registered: count(),
        checkedIn: sql<number>`(count(*) filter (where ${registrations.checkedInAt} is not null))::int`,
      })
      .from(registrations)
      .where(registered),
    db
      .select({ id: ticketTypes.id, name: ticketTypes.name })
      .from(ticketTypes)
      .where(eq(ticketTypes.eventId, event.id))
      .orderBy(asc(ticketTypes.position)),
    db
      .select({
        id: registrations.ticketTypeId,
        registered: count(),
        checkedIn: sql<number>`(count(*) filter (where ${registrations.checkedInAt} is not null))::int`,
      })
      .from(registrations)
      .where(registered)
      .groupBy(registrations.ticketTypeId),
    db.execute<{ start: Date; n: number }>(sql`
      select date_bin('15 minutes', ${registrations.checkedInAt}, timestamptz '2000-01-01') as start, count(*)::int as n
      from ${registrations}
      where ${arrived}
        and ${registrations.checkedInAt} > (
          select max(${registrations.checkedInAt}) - interval '4 hours' from ${registrations} where ${arrived}
        )
      group by 1
      order by 1
    `),
    db
      .select({
        guestId: registrations.id,
        name: contacts.name,
        ticket: ticketTypes.name,
        gate: registrations.checkinGate,
        checkedInAt: registrations.checkedInAt,
      })
      .from(registrations)
      .innerJoin(contacts, eq(contacts.id, registrations.contactId))
      .leftJoin(ticketTypes, eq(ticketTypes.id, registrations.ticketTypeId))
      .where(arrived)
      .orderBy(desc(registrations.checkedInAt), desc(registrations.id))
      .limit(6),
    // Everyone who scanned for this event: how many scans (undo not counted) and their latest gate.
    db.execute<{ user_id: string; name: string; image: string | null; gate: string | null; scans: number; last_scan_at: Date }>(sql`
      select distinct on (s.user_id)
        s.user_id, u.name, u.image, s.gate,
        count(*) filter (where s.method <> 'undo') over (partition by s.user_id)::int as scans,
        s.scanned_at as last_scan_at
      from ${checkinScans} s
      join ${user} u on u.id = s.user_id
      where s.event_id = ${event.id} and s.workspace_id = ${ctx.workspace.id}
      order by s.user_id, s.scanned_at desc
    `),
  ]);

  return {
    now: new Date().toISOString(),
    registered: totals?.registered ?? 0,
    checkedIn: totals?.checkedIn ?? 0,
    byTicket: tickets.map((t) => {
      const row = perTicket.find((r) => r.id === t.id);
      return { id: t.id, name: t.name, registered: row?.registered ?? 0, checkedIn: row?.checkedIn ?? 0 };
    }),
    arrivals: fillArrivals(buckets.rows.map((r) => ({ start: new Date(r.start), n: Number(r.n) }))),
    recent: recent.map((r) => ({ ...r, checkedInAt: r.checkedInAt!.toISOString() })),
    staff: staff.rows
      .map((s) => ({
        userId: s.user_id,
        name: s.name,
        image: s.image,
        gate: s.gate,
        scans: Number(s.scans),
        lastScanAt: new Date(s.last_scan_at).toISOString(),
      }))
      .sort((a, b) => b.scans - a.scans),
  };
}

// ---------------------------------------------------------------- the ticket page

/**
 * The public ticket page, /t/<code>. Anyone holding the code may see their own
 * ticket (the code is the secret, like a boarding pass). Null when unknown.
 */
export async function ticketByCode(rawCode: string) {
  const code = ticketCodeFrom(rawCode);
  if (!code) return null;
  const [row] = await db
    .select({
      guestName: contacts.name,
      ticket: ticketTypes.name,
      status: registrations.status,
      checkedInAt: registrations.checkedInAt,
      event: {
        title: events.title,
        status: events.status,
        startsAt: events.startsAt,
        endsAt: events.endsAt,
        timezone: events.timezone,
        format: events.format,
        venueName: events.venueName,
        address: events.address,
        city: events.city,
        cover: events.cover,
      },
    })
    .from(registrations)
    .innerJoin(contacts, eq(contacts.id, registrations.contactId))
    .innerJoin(events, eq(events.id, registrations.eventId))
    .leftJoin(ticketTypes, eq(ticketTypes.id, registrations.ticketTypeId))
    .where(eq(registrations.ticketCode, code))
    .limit(1);
  return row ? { code, ...row } : null;
}

// ---------------------------------------------------------------- choosing the event

export type DoorEvent = { id: string; slug: string; title: string; timezone: string; startsAt: string | null };

/**
 * Published events for the check-in page's event menu, the one to open first
 * on top: today's event, then the next ones (soonest first), then past ones
 * (latest first), so a late upload of offline scans still has a home.
 */
export async function doorEvents(ctx: WorkspaceContext): Promise<DoorEvent[]> {
  const rows = await db
    .select({
      id: events.id,
      slug: events.slug,
      title: events.title,
      timezone: events.timezone,
      startsAt: events.startsAt,
      endsAt: events.endsAt,
    })
    .from(events)
    .where(and(eq(events.workspaceId, ctx.workspace.id), eq(events.status, "published")));
  const now = Date.now();
  const startOfToday = now - 12 * 60 * 60_000; // an event that ended in the last 12 hours still counts as "today"
  const rank = (r: (typeof rows)[number]) => {
    const start = r.startsAt?.getTime() ?? Infinity;
    const end = (r.endsAt ?? r.startsAt)?.getTime() ?? Infinity;
    if (start <= now + 12 * 60 * 60_000 && end >= startOfToday) return [0, start]; // on now, or within half a day
    if (start > now) return [1, start];
    return [2, -start];
  };
  return rows
    .map((r) => ({ row: r, rank: rank(r) }))
    .sort((a, b) => a.rank[0]! - b.rank[0]! || a.rank[1]! - b.rank[1]!)
    .map(({ row }) => ({
      id: row.id,
      slug: row.slug,
      title: row.title,
      timezone: row.timezone,
      startsAt: row.startsAt?.toISOString() ?? null,
    }));
}
