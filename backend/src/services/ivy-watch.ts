/**
 * Ivy watches (guide 27, D-79): a look at every upcoming event of a
 * workspace, keeping only what needs the organiser (src/insights/watch.ts).
 *
 *   watchWorkspace()   one look: load the history, run the rules, update
 *                      ivy_nudges (new ones in, found again = new numbers,
 *                      no longer found = resolved), record the look.
 *   watchAll()         every workspace, then the debrief's words for events
 *                      that ended in the last week. `npm run ivy:watch`, daily.
 *   GET /ivy/nudges    the open nudges, highest score first. If the last look
 *                      is more than an hour old, Ivy looks again first, so the
 *                      list is never stale even without the daily job.
 *   POST /ivy/nudges/{id}/dismiss   hides one until it resolves and comes back.
 *
 * Nothing here calls an AI model except the debrief's words in watchAll.
 */
import { and, asc, desc, eq, gte, inArray, isNull, lte, notInArray, sql } from "drizzle-orm";
import type { WorkspaceContext } from "../api/context.ts";
import { errors } from "../api/errors.ts";
import { can } from "../auth/permissions.ts";
import { db } from "../db/client.ts";
import { contacts, events, ivyNudges, ivyWatch, listings, orders, workspace, type NudgeAction } from "../db/schema/index.ts";
import {
  DAY,
  DEBRIEF_DAYS,
  DRAFT_SOON_DAYS,
  debriefNudge,
  draftNudge,
  driftNudge,
  endOf,
  eventNudges,
  hasEnded,
  insightsForEvent,
  refundNudge,
  type Contact,
  type NudgeCandidate,
} from "../insights/index.ts";
import { newId } from "../lib/id.ts";
import type { NudgeDto, NudgesResult } from "../schemas/ivy.ts";
import { listSites } from "./extension.ts";
import { debriefFor, debriefWords } from "./ivy-debrief.ts";
import { loadHistory } from "./insights.ts";
import { platformChecks } from "./pack-checks.ts";

/** Upcoming events further away than this aren't watched yet. */
export const WATCH_DAYS = 60;
/** GET /ivy/nudges looks again when the last look is older than this. */
export const STALE_AFTER = 60 * 60_000;
/** The most nudges the list returns. */
export const MAX_NUDGES = 8;
/** How far back a payment that must be refunded by hand is still worth saying. */
const REFUND_DAYS = 60;

/** Contacts for Guest radar's counts: who unsubscribed matters, names don't (nudges show counts only). */
async function radarContacts(workspaceId: string, ids: string[]): Promise<Map<string, Contact>> {
  if (ids.length === 0) return new Map();
  const rows = await db
    .select({ id: contacts.id, unsubscribedAt: contacts.unsubscribedAt })
    .from(contacts)
    .where(and(eq(contacts.workspaceId, workspaceId), inArray(contacts.id, ids)));
  return new Map(rows.map((c) => [c.id, { name: "", email: "", unsubscribed: c.unsubscribedAt !== null }]));
}

/** What one look finds, before it is stored. Exported for tests. */
export async function findNudges(workspaceId: string, now: Date): Promise<{ candidates: NudgeCandidate[]; upcoming: number }> {
  // Drafts that start soon are loaded too (loadHistory leaves drafts out unless asked).
  const drafts = await db
    .select({ id: events.id })
    .from(events)
    .where(and(eq(events.workspaceId, workspaceId), eq(events.status, "draft"), gte(events.startsAt, now), lte(events.startsAt, new Date(now.getTime() + (DRAFT_SOON_DAYS + 1) * DAY))));
  const all = await loadHistory(workspaceId, now, drafts.map((d) => d.id));
  const people = await radarContacts(workspaceId, [...new Set(all.flatMap((e) => e.guests.map((g) => g.contactId)))]);

  const horizon = now.getTime() + WATCH_DAYS * DAY;
  const upcoming = all.filter((e) => e.status === "published" && e.startsAt && !hasEnded(e, now) && e.startsAt.getTime() <= horizon);
  const candidates: NudgeCandidate[] = [];
  for (const e of upcoming) candidates.push(...eventNudges(e, insightsForEvent(e, all, people, now), now));
  for (const e of all) {
    const draft = draftNudge(e, now);
    if (draft) candidates.push(draft);
    const debrief = debriefNudge(e, now);
    if (debrief) candidates.push(debrief);
  }

  // Payments to refund by hand.
  const refunds = await db
    .select({ eventId: orders.eventId, title: events.title, n: sql<number>`count(*)::int` })
    .from(orders)
    .innerJoin(events, eq(events.id, orders.eventId))
    .where(and(eq(orders.workspaceId, workspaceId), eq(orders.status, "refund_failed"), gte(orders.updatedAt, new Date(now.getTime() - REFUND_DAYS * DAY))))
    .groupBy(orders.eventId, events.title);
  for (const r of refunds) {
    const c = refundNudge(r.eventId, r.title, r.n);
    if (c) candidates.push(c);
  }

  // Platforms whose form changed, where the workspace has upcoming events listed.
  const listed = await db
    .select({ platform: listings.platform, eventId: listings.eventId })
    .from(listings)
    .where(and(eq(listings.workspaceId, workspaceId), inArray(listings.status, ["live", "filling"])));
  const upcomingIds = new Set(upcoming.map((e) => e.id));
  const perPlatform = new Map<string, number>();
  for (const l of listed) if (upcomingIds.has(l.eventId)) perPlatform.set(l.platform, (perPlatform.get(l.platform) ?? 0) + 1);
  if (perPlatform.size) {
    const [checks, sites] = await Promise.all([platformChecks(), listSites()]);
    for (const [platform, count] of perPlatform) {
      const check = checks.get(platform);
      if (!check || (check.outcome !== "major" && check.outcome !== "not-recognised")) continue;
      const name = sites.find((s) => s.id === platform)?.name ?? platform;
      const c = driftNudge(platform, name, check.changed.filter((x) => x.outcome !== "minor").map((x) => x.name), count);
      if (c) candidates.push(c);
    }
  }

  return { candidates, upcoming: upcoming.length };
}

/** One look at a workspace: store what it found, resolve what it no longer finds. */
export async function watchWorkspace(workspaceId: string, now = new Date()): Promise<{ events: number; open: number }> {
  const { candidates, upcoming } = await findNudges(workspaceId, now);
  await db.transaction(async (tx) => {
    for (const c of candidates) {
      await tx
        .insert(ivyNudges)
        .values({ id: newId("ivn"), workspaceId, eventId: c.eventId, kind: c.kind, key: c.key, score: c.score, title: c.title, body: c.body, action: c.action, firstSeenAt: now, lastSeenAt: now })
        .onConflictDoUpdate({
          target: [ivyNudges.workspaceId, ivyNudges.key],
          set: {
            score: c.score,
            title: c.title,
            body: c.body,
            action: c.action,
            lastSeenAt: now,
            // A nudge that had resolved and is found again is new: it shows again, even if it was dismissed before.
            firstSeenAt: sql`case when ${ivyNudges.resolvedAt} is null then ${ivyNudges.firstSeenAt} else ${now.toISOString()}::timestamptz end`,
            dismissedAt: sql`case when ${ivyNudges.resolvedAt} is null then ${ivyNudges.dismissedAt} else null end`,
            dismissedBy: sql`case when ${ivyNudges.resolvedAt} is null then ${ivyNudges.dismissedBy} else null end`,
            resolvedAt: null,
          },
        });
    }
    const keys = candidates.map((c) => c.key);
    await tx
      .update(ivyNudges)
      .set({ resolvedAt: now })
      .where(and(eq(ivyNudges.workspaceId, workspaceId), isNull(ivyNudges.resolvedAt), keys.length ? notInArray(ivyNudges.key, keys) : undefined));
  });
  const [open] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(ivyNudges)
    .where(and(eq(ivyNudges.workspaceId, workspaceId), isNull(ivyNudges.resolvedAt), isNull(ivyNudges.dismissedAt)));
  const found = open?.n ?? 0;
  await db
    .insert(ivyWatch)
    .values({ workspaceId, lookedAt: now, events: upcoming, found })
    .onConflictDoUpdate({ target: ivyWatch.workspaceId, set: { lookedAt: now, events: upcoming, found } });
  return { events: upcoming, open: found };
}

/**
 * A nudge's action as this person may use it: tagging people needs
 * contact:write, so without it the action opens Guest radar instead.
 */
function actionFor(ctx: WorkspaceContext, a: NudgeAction): NudgeAction {
  if (a.kind !== "tag_people" || can(ctx.workspace.roles, { contact: ["read", "write"] })) return a;
  return { kind: "open", label: "Open Guest radar", href: `/events/${a.eventId}#ivy-radar` };
}

/** GET /ivy/nudges */
export async function listNudges(ctx: WorkspaceContext, query: { eventId?: string } = {}, now = new Date()): Promise<NudgesResult> {
  const wsId = ctx.workspace.id;
  let [last] = await db.select().from(ivyWatch).where(eq(ivyWatch.workspaceId, wsId)).limit(1);
  if (!last || now.getTime() - last.lookedAt.getTime() > STALE_AFTER) {
    await watchWorkspace(wsId, now);
    [last] = await db.select().from(ivyWatch).where(eq(ivyWatch.workspaceId, wsId)).limit(1);
  }
  const rows = await db
    .select()
    .from(ivyNudges)
    .where(
      and(
        eq(ivyNudges.workspaceId, wsId),
        isNull(ivyNudges.resolvedAt),
        isNull(ivyNudges.dismissedAt),
        query.eventId ? eq(ivyNudges.eventId, query.eventId) : undefined,
      ),
    )
    .orderBy(desc(ivyNudges.score), asc(ivyNudges.firstSeenAt))
    .limit(MAX_NUDGES);
  return {
    lookedAt: last ? last.lookedAt.toISOString() : null,
    events: last?.events ?? 0,
    nudges: rows.map(
      (r): NudgeDto => ({
        id: r.id,
        kind: r.kind as NudgeDto["kind"],
        eventId: r.eventId,
        score: r.score,
        title: r.title,
        body: r.body,
        action: actionFor(ctx, r.action),
        firstSeenAt: r.firstSeenAt.toISOString(),
      }),
    ),
  };
}

/** POST /ivy/nudges/{id}/dismiss */
export async function dismissNudge(ctx: WorkspaceContext, id: string, now = new Date()): Promise<{ dismissed: true }> {
  const [row] = await db
    .update(ivyNudges)
    .set({ dismissedAt: now, dismissedBy: ctx.user.id })
    .where(and(eq(ivyNudges.id, id), eq(ivyNudges.workspaceId, ctx.workspace.id)))
    .returning({ id: ivyNudges.id });
  if (!row) throw errors.notFound("nudge_not_found", "That nudge doesn't exist in this workspace.");
  return { dismissed: true };
}

/**
 * The daily job (`npm run ivy:watch`): every workspace, then the debrief's
 * words for its events that ended in the last week. One workspace failing
 * doesn't stop the others.
 */
export async function watchAll(now = new Date(), log: (line: string) => void = () => {}): Promise<{ workspaces: number; nudges: number; debriefs: number; failed: number }> {
  const all = await db.select({ id: workspace.id, name: workspace.name }).from(workspace).orderBy(asc(workspace.createdAt));
  let nudges = 0;
  let debriefs = 0;
  let failed = 0;
  for (const ws of all) {
    try {
      const r = await watchWorkspace(ws.id, now);
      nudges += r.open;
      const history = await loadHistory(ws.id, now);
      for (const e of history) {
        const end = e.startsAt ? endOf(e) : null;
        if (!end || end.getTime() > now.getTime() || now.getTime() - end.getTime() > DEBRIEF_DAYS * DAY) continue;
        const d = await debriefFor(e, history, now);
        if (d.status !== "ready" || d.turnout.registered === 0) continue;
        const words = await debriefWords({ workspaceId: ws.id, userId: null }, d, now);
        if (words.status === "ready") debriefs++;
      }
      log(`${ws.name}: ${r.events} upcoming, ${r.open} open nudges`);
    } catch (error) {
      failed++;
      log(`${ws.name}: failed (${error instanceof Error ? error.message : String(error)})`);
    }
  }
  return { workspaces: all.length, nudges, debriefs, failed };
}
