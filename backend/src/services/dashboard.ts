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
