/**
 * Loads a workspace's history for Ivy's insight engine (backend/src/insights)
 * and runs it. GET /events/{id}/insights and GET /insights.
 *
 * What is loaded: the event asked about, plus the workspace's events (not
 * drafts) that started within the last two years, at most 40, most recent
 * first. For each: its ticket types, every registration (with the price of
 * its ticket type) and its page visits. Insights then pick what they need
 * (history.ts doorHistory etc.).
 *
 * Contacts (names and emails for Guest radar) are only loaded when the caller
 * may read contacts; door staff get every insight except the radar.
 *
 * Nothing is stored: insights are computed on each request from the live
 * data, so they are never out of date. Two years of a busy workspace is a few
 * thousand rows; if it grows past that, cache per event for a few minutes.
 */
import { and, desc, eq, gte, inArray, ne, or } from "drizzle-orm";
import { db } from "../db/client.ts";
import { contacts, events, pageViews, registrations, ticketTypes } from "../db/schema/index.ts";
import type { WorkspaceContext } from "../api/context.ts";
import { can } from "../auth/permissions.ts";
import { channelTruth, insightsForEvent, type Contact, type HistoryEvent, type HistoryGuest } from "../insights/index.ts";
import { guestRadar } from "../insights/radar.ts";
import type { EventInsightsDto, WorkspaceInsightsDto } from "../schemas/insights.ts";
import { findEventRow } from "./events.ts";

const HISTORY_YEARS = 2;
const HISTORY_LIMIT = 40;

/** The workspace's history as the insight engine wants it, plus `extra` event ids (e.g. a draft being looked at). */
export async function loadHistory(workspaceId: string, now: Date, extra: string[] = []): Promise<HistoryEvent[]> {
  const since = new Date(now.getTime() - HISTORY_YEARS * 365 * 86_400_000);
  const rows = await db
    .select()
    .from(events)
    .where(
      and(
        eq(events.workspaceId, workspaceId),
        or(and(ne(events.status, "draft"), gte(events.startsAt, since)), extra.length ? inArray(events.id, extra) : undefined),
      ),
    )
    .orderBy(desc(events.startsAt))
    .limit(HISTORY_LIMIT + extra.length);
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);

  const [tickets, guests, views] = await Promise.all([
    db.select().from(ticketTypes).where(inArray(ticketTypes.eventId, ids)),
    db
      .select({
        eventId: registrations.eventId,
        contactId: registrations.contactId,
        registeredAt: registrations.createdAt,
        status: registrations.status,
        cancelledAt: registrations.cancelledAt,
        checkedInAt: registrations.checkedInAt,
        checkedInBy: registrations.checkedInBy,
        ticketTypeId: registrations.ticketTypeId,
        priceMinor: ticketTypes.priceMinor,
        source: registrations.source,
        channel: registrations.channel,
      })
      .from(registrations)
      .leftJoin(ticketTypes, eq(ticketTypes.id, registrations.ticketTypeId))
      .where(inArray(registrations.eventId, ids)),
    db
      .select({ eventId: pageViews.eventId, day: pageViews.day, channel: pageViews.channel, views: pageViews.views })
      .from(pageViews)
      .where(inArray(pageViews.eventId, ids)),
  ]);

  const group = <T extends { eventId: string }>(list: T[]) => {
    const m = new Map<string, T[]>();
    for (const x of list) m.set(x.eventId, [...(m.get(x.eventId) ?? []), x]);
    return m;
  };
  const ticketsBy = group(tickets);
  const guestsBy = group(guests);
  const viewsBy = group(views);

  return rows.map((e) => ({
    id: e.id,
    title: e.title,
    category: e.category,
    format: e.format,
    status: e.status,
    startsAt: e.startsAt,
    endsAt: e.endsAt,
    timezone: e.timezone,
    currency: e.currency,
    absorbFees: e.absorbFees,
    publishedAt: e.publishedAt,
    tickets: (ticketsBy.get(e.id) ?? []).map((t) => ({
      id: t.id,
      name: t.name,
      priceMinor: t.priceMinor,
      capacity: t.capacity,
      salesStart: t.salesStart,
      salesEnd: t.salesEnd,
      hidden: t.hidden,
    })),
    guests: (guestsBy.get(e.id) ?? []).map(
      (g): HistoryGuest => ({
        contactId: g.contactId,
        registeredAt: g.registeredAt,
        status: g.status === "cancelled" ? "cancelled" : "registered",
        cancelledAt: g.cancelledAt,
        checkedInAt: g.checkedInAt,
        checkedInBy: g.checkedInBy,
        ticketTypeId: g.ticketTypeId,
        priceMinor: g.priceMinor ?? 0,
        source: g.source,
        channel: g.channel,
      }),
    ),
    views: (viewsBy.get(e.id) ?? []).map((v) => ({ day: v.day, channel: v.channel, views: v.views })),
  }));
}

async function loadContacts(workspaceId: string, ids: string[]): Promise<Map<string, Contact>> {
  if (ids.length === 0) return new Map();
  const rows = await db
    .select({ id: contacts.id, name: contacts.name, email: contacts.email, unsubscribedAt: contacts.unsubscribedAt })
    .from(contacts)
    .where(and(eq(contacts.workspaceId, workspaceId), inArray(contacts.id, ids)));
  return new Map(rows.map((c) => [c.id, { name: c.name, email: c.email, unsubscribed: c.unsubscribedAt !== null }]));
}

/** GET /events/{id}/insights */
export async function eventInsights(ctx: WorkspaceContext, idOrSlug: string, now = new Date()): Promise<EventInsightsDto> {
  const row = await findEventRow(ctx, idOrSlug);
  const all = await loadHistory(ctx.workspace.id, now, [row.id]);
  const event = all.find((e) => e.id === row.id)!;
  const people = can(ctx.workspace.roles, { contact: ["read"] })
    ? await loadContacts(ctx.workspace.id, [...new Set(all.flatMap((e) => e.guests.map((g) => g.contactId)))])
    : null;
  return { computedAt: now.toISOString(), ...insightsForEvent(event, all, people, now) };
}

/** GET /insights: the workspace-wide ones (Channel truth). */
export async function workspaceInsights(ctx: WorkspaceContext, now = new Date()): Promise<WorkspaceInsightsDto> {
  const all = await loadHistory(ctx.workspace.id, now);
  return { computedAt: now.toISOString(), channels: channelTruth(all, now) };
}

export type RadarGroupName = "regulars" | "quiet" | "similar" | "doubtful";

/**
 * Everyone in one Guest radar group (not only the first 25 the page shows),
 * for Ask Ivy's "tag these people" action. Needs contact:read (checked by the caller's endpoint).
 */
export async function radarGroupIds(ctx: WorkspaceContext, idOrSlug: string, group: RadarGroupName, now = new Date()): Promise<string[]> {
  const row = await findEventRow(ctx, idOrSlug);
  const all = await loadHistory(ctx.workspace.id, now, [row.id]);
  const event = all.find((e) => e.id === row.id)!;
  const people = await loadContacts(ctx.workspace.id, [...new Set(all.flatMap((e) => e.guests.map((g) => g.contactId)))]);
  const radar = guestRadar(event, all, people, now, Number.MAX_SAFE_INTEGER);
  if (radar.status !== "ready") return [];
  return (radar[group]?.people ?? []).map((p) => p.contactId);
}
