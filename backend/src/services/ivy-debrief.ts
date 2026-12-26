/**
 * The 60-second debrief (guide 27, D-79): an event's story once it's over.
 *
 *   GET /events/{id}/debrief        the numbers (src/insights/debrief.ts plus
 *                                   the money from the orders table). Free,
 *                                   no AI, worked out on each request.
 *   GET /events/{id}/debrief/words  "Three changes for next time", written
 *                                   by AI from those numbers with the number
 *                                   guard, then kept in ivy_debriefs.
 *
 * When the words are written again: only when the facts changed (a late
 * sync brought in more guests, say) and the kept words are more than a day
 * old. A failed rewrite keeps the old words. The watcher (ivy-watch.ts)
 * writes them for events that ended in the last week, so they're usually
 * there before the organiser opens the debrief.
 *
 * What the AI is sent: the event's title and Iventis's numbers, never a
 * guest's name or email.
 */
import { createHash } from "node:crypto";
import { and, eq, isNotNull, isNull, ne, sql } from "drizzle-orm";
import type { WorkspaceContext } from "../api/context.ts";
import { errors } from "../api/errors.ts";
import { IvyUnavailable } from "../ai/errors.ts";
import { runTask } from "../ai/run.ts";
import { db } from "../db/client.ts";
import { ivyDebriefs, orders, registrations, type DebriefChange } from "../db/schema/index.ts";
import { DAY, debriefOf, endOf, tagFor, type HistoryEvent } from "../insights/index.ts";
import type { DebriefDto, DebriefWordsDto } from "../schemas/ivy.ts";
import { channelName } from "./channel-names.ts";
import { findEventRow } from "./events.ts";
import { loadHistory } from "./insights.ts";
import { checkNumbers, money } from "./ivy-words.ts";

type Ready = Extract<DebriefDto, { status: "ready" }>;

/** The debrief's numbers for one event of a loaded history. */
export async function debriefFor(event: HistoryEvent, all: HistoryEvent[], now: Date): Promise<DebriefDto> {
  const d = debriefOf(event, all, now);
  if (d.status !== "ready") return d;
  const rows = await db
    .select({ status: orders.status, n: sql<number>`count(*)::int`, minor: sql<number>`coalesce(sum(${orders.priceMinor}), 0)::int` })
    .from(orders)
    .where(eq(orders.eventId, event.id))
    .groupBy(orders.status);
  const of = (s: string) => rows.find((r) => r.status === s);
  const took = rows.some((r) => r.status === "paid" || r.status === "refunded" || r.status === "refund_failed");
  return {
    ...d,
    channels: d.channels.map((c) => ({ ...c, label: channelName(c.channel) })),
    money: took
      ? { currency: event.currency, paidMinor: of("paid")?.minor ?? 0, paidTickets: of("paid")?.n ?? 0, refunded: of("refunded")?.n ?? 0, refundFailed: of("refund_failed")?.n ?? 0 }
      : null,
    tags: { came: tagFor("Came", event.title), noShow: tagFor("Missed", event.title) },
  };
}

/** GET /events/{id}/debrief */
export async function eventDebrief(ctx: WorkspaceContext, idOrSlug: string, now = new Date()): Promise<DebriefDto> {
  const row = await findEventRow(ctx, idOrSlug);
  const all = await loadHistory(ctx.workspace.id, now, [row.id]);
  return debriefFor(all.find((e) => e.id === row.id)!, all, now);
}

const n = (x: number) => x.toLocaleString("en-GB");

/** The debrief as plain facts for the AI, numbers written exactly as Ivy may repeat them. */
export function debriefFacts(d: Ready): string[] {
  const t = d.turnout;
  const facts: string[] = [];
  facts.push(
    d.arrivals
      ? `turnout: ${n(t.registered)} people held a place and ${n(t.came)} of them came (${t.showRate}%); ${n(t.noShows)} didn't come.` +
          (t.walkIns ? ` ${n(t.walkIns)} walk-ins came without signing up.` : "") +
          (t.cancelled ? ` ${n(t.cancelled)} cancelled before the event.` : "")
      : `turnout: ${n(t.registered)} people held a place. Nobody was checked in, so who came isn't known.` + (t.cancelled ? ` ${n(t.cancelled)} cancelled before the event.` : ""),
  );
  if (d.forecast) {
    const where = { inside: "inside the range", above: "more than the range", below: "fewer than the range" }[d.forecast.verdict];
    facts.push(`forecast: at the start, Iventis expected ${n(d.forecast.low)} to ${n(d.forecast.high)} to come (most likely ${n(d.forecast.expected)}); ${n(t.came)} came, ${where}.`);
  }
  const a = d.arrivals;
  if (a) {
    const late = a.medianLateMinutes > 0 ? `${a.medianLateMinutes} minutes after the start` : a.medianLateMinutes < 0 ? `${-a.medianLateMinutes} minutes before the start` : "at the start";
    facts.push(
      `arrivals: ${n(a.total)} were checked in. The busiest 10 minutes were ${a.busiest.from} to ${a.busiest.to}, with ${n(a.busiest.count)} check-ins. ` +
        `The typical guest arrived ${late}; ${a.byStartShare}% were in by the start time.` +
        (a.scanners ? ` ${a.scanners} ${a.scanners === 1 ? "person" : "people"} checked guests in.` : ""),
    );
  }
  for (const c of d.channels.slice(0, 5)) {
    facts.push(a ? `channels: ${c.label} brought ${n(c.signups)} sign-ups and ${n(c.came)} of them came (${c.showRate}%).` : `channels: ${c.label} brought ${n(c.signups)} sign-ups.`);
  }
  if (d.previous) {
    facts.push(
      a
        ? `previous: "${d.previous.title}" had ${n(d.previous.registered)} holding a place and ${n(d.previous.came)} came (${d.previous.showRate}%).`
        : `previous: "${d.previous.title}" had ${n(d.previous.registered)} holding a place.`,
    );
  }
  if (d.money) {
    const m = d.money;
    facts.push(
      `money: ${money(m.paidMinor, m.currency)} in ticket prices was paid on the event page for ${n(m.paidTickets)} ${m.paidTickets === 1 ? "ticket" : "tickets"}.` +
        (m.refunded ? ` ${n(m.refunded)} ${m.refunded === 1 ? "payment was" : "payments were"} refunded because no place was left.` : "") +
        (m.refundFailed ? ` ${n(m.refundFailed)} still ${m.refundFailed === 1 ? "needs" : "need"} refunding by hand.` : ""),
    );
  }
  return facts;
}

/** The AI's answer must be exactly three short changes, with no number that isn't in the facts. */
export function checkChanges(allowed: string, out: unknown): string | null {
  const list = (out as { changes?: unknown }).changes;
  if (!Array.isArray(list) || list.length !== 3) return '"changes" must have exactly three items';
  for (const c of list as { title?: unknown; detail?: unknown }[]) {
    if (typeof c.title !== "string" || !c.title.trim() || typeof c.detail !== "string" || !c.detail.trim()) return 'every change needs a "title" and a "detail"';
    if (c.title.length > 70) return `the title "${c.title}" is longer than 70 characters`;
    if (c.detail.length > 280) return "a detail is longer than 280 characters";
  }
  const items = list as DebriefChange[];
  return checkNumbers(allowed, { headline: items.map((c) => c.title).join(" "), body: items.map((c) => c.detail).join(" ") });
}

/**
 * "Three changes for next time" for a debrief: the kept words, or new ones.
 * `scope` is who it's written for (the ledger's workspace and, when someone
 * opened the debrief, the user).
 */
export async function debriefWords(scope: { workspaceId: string; userId: string | null }, d: Ready, now = new Date()): Promise<DebriefWordsDto> {
  const facts = debriefFacts(d);
  if (facts.length < 2 || d.turnout.registered === 0) {
    return { status: "unavailable", reason: "not_enough", message: "Ivy writes changes for next time once an event has guests to learn from." };
  }
  const factsText = facts.map((f) => `- ${f}`).join("\n");
  const hash = createHash("sha256").update(factsText).digest("hex");
  const [kept] = await db.select().from(ivyDebriefs).where(eq(ivyDebriefs.eventId, d.eventId)).limit(1);
  const keptDto = kept ? ({ status: "ready", changes: kept.changes, writtenAt: kept.writtenAt.toISOString() } as const) : null;
  if (kept && (kept.factsHash === hash || now.getTime() - kept.writtenAt.getTime() < DAY)) return keptDto!;

  // The title goes into the guard too, so "Design Meetup #15" may be named.
  const allowed = `${d.title}\n${factsText}`;
  try {
    const result = await runTask<{ changes: DebriefChange[] }>(
      "debrief_changes",
      { title: d.title, facts: factsText },
      { workspaceId: scope.workspaceId, userId: scope.userId, check: (out) => checkChanges(allowed, out) },
    );
    const changes = result.output.changes.map((c) => ({ title: c.title.trim(), detail: c.detail.trim() }));
    await db
      .insert(ivyDebriefs)
      .values({ eventId: d.eventId, workspaceId: scope.workspaceId, factsHash: hash, changes, writtenAt: now })
      .onConflictDoUpdate({ target: ivyDebriefs.eventId, set: { factsHash: hash, changes, writtenAt: now } });
    return { status: "ready", changes, writtenAt: now.toISOString() };
  } catch (error) {
    if (error instanceof IvyUnavailable) return keptDto ?? { status: "unavailable", reason: error.reason, message: error.message };
    throw error;
  }
}

/** GET /events/{id}/debrief/words */
export async function eventDebriefWords(ctx: WorkspaceContext, idOrSlug: string, now = new Date()): Promise<DebriefWordsDto> {
  const d = await eventDebrief(ctx, idOrSlug, now);
  if (d.status !== "ready") return { status: "unavailable", reason: "not_enough", message: d.reason };
  return debriefWords({ workspaceId: ctx.workspace.id, userId: ctx.user.id }, d, now);
}

/**
 * Everyone in one of the debrief's groups, for the "Tag who came" and "Tag
 * who didn't come" buttons (POST /ivy/act). Only once the event is over.
 *   came     checked in and didn't cancel (walk-ins too)
 *   no_show  held a place (signed up, not cancelled) and wasn't checked in
 */
export async function debriefGroupIds(ctx: WorkspaceContext, idOrSlug: string, group: "came" | "no_show", now = new Date()): Promise<string[]> {
  const row = await findEventRow(ctx, idOrSlug);
  const end = endOf(row);
  if (!end || end.getTime() > now.getTime()) throw errors.businessRule("event_not_over", "Who came is known once the event is over.");
  if (group === "no_show") {
    const [door] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(registrations)
      .where(and(eq(registrations.eventId, row.id), isNotNull(registrations.checkedInAt)));
    // Nobody scanned in = no door record: that isn't "everyone stayed away".
    if (!door || door.n === 0) throw errors.businessRule("no_door_record", "Nobody was checked in at this event, so Iventis can't tell who didn't come.");
  }
  const rows = await db
    .select({ contactId: registrations.contactId })
    .from(registrations)
    .where(
      group === "came"
        ? and(eq(registrations.eventId, row.id), eq(registrations.status, "registered"), isNotNull(registrations.checkedInAt))
        : and(eq(registrations.eventId, row.id), eq(registrations.status, "registered"), ne(registrations.source, "walk_in"), isNull(registrations.checkedInAt)),
    );
  return rows.map((r) => r.contactId);
}
