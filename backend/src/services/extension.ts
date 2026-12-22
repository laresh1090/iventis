/**
 * The browser extension's side of the API (Phase 2):
 *
 *   connected browsers   connect (make a token), list, disconnect
 *   who am I             the extension's first call after connecting
 *   site packs           the published platforms and their packs (D-63)
 *   events + listings    which events can be listed, the listing source for one
 *                        event and platform, and what happened on the platform
 *   recordings           uploads from the recorder, for making new packs
 *
 * Every function takes the workspace context, so a token for one workspace can
 * never read or change another's events (the context pins token callers to
 * their own workspace, see api/context.ts).
 */
import { sitePackSchema, summarizePack, type ListingSource, type Recording, type SitePack } from "@iventis/site-pack";
import { and, asc, desc, eq, inArray, isNull, ne, or, sql } from "drizzle-orm";
import type { UserContext, WorkspaceContext } from "../api/context.ts";
import { AppError, errors } from "../api/errors.ts";
import { can } from "../auth/permissions.ts";
import { hashToken, newExtensionToken } from "../auth/extension-token.ts";
import { db } from "../db/client.ts";
import {
  agendaItems,
  events,
  extensionRecordings,
  extensionTokens,
  listingActivity,
  listings,
  sitePacks,
  speakers,
  ticketTypes,
  user,
  workspace,
} from "../db/schema/index.ts";
import { env, showInternalPacks } from "../env.ts";
import { newId } from "../lib/id.ts";
import type {
  BrowserDto,
  ConnectBrowserInput,
  ConnectedBrowserDto,
  ExtensionEventDto,
  ExtensionMeDto,
  ListingActivityDto,
  ListingDto,
  SaveListingInput,
  SiteSummaryDto,
} from "../schemas/extension.ts";
import { refToUrl } from "../schemas/file.ts";
import { utcToLocal } from "../shared/time.ts";
import { findEventRow, phaseOf } from "./events.ts";
import { eventPagePath } from "./pages.ts";
import { appUrl } from "./ticket-email.ts";

type ListingRow = typeof listings.$inferSelect;
type TokenRow = typeof extensionTokens.$inferSelect;

/** A browser can't hold more than this many live connections per person per workspace. */
const MAX_BROWSERS = 10;

// ---------------------------------------------------------------------------
// Connected browsers
// ---------------------------------------------------------------------------

const browserDto = (t: TokenRow): BrowserDto => ({
  id: t.id,
  label: t.label,
  connectedAt: t.createdAt.toISOString(),
  lastUsedAt: t.lastUsedAt?.toISOString() ?? null,
});

/**
 * POST /extension/browsers: makes a token for this browser. Only from the web
 * app's own login (a token can't make more tokens: the endpoint doesn't accept one).
 */
export async function connectBrowser(ctx: WorkspaceContext, input: ConnectBrowserInput): Promise<ConnectedBrowserDto> {
  const live = await db
    .select({ id: extensionTokens.id })
    .from(extensionTokens)
    .where(and(eq(extensionTokens.userId, ctx.user.id), eq(extensionTokens.workspaceId, ctx.workspace.id), isNull(extensionTokens.revokedAt)));
  if (live.length >= MAX_BROWSERS) {
    throw errors.businessRule("too_many_browsers", `You have ${MAX_BROWSERS} browsers connected. Disconnect one in Settings first.`);
  }
  const token = newExtensionToken();
  const [row] = await db
    .insert(extensionTokens)
    .values({ id: newId("ext"), userId: ctx.user.id, workspaceId: ctx.workspace.id, label: input.label, tokenHash: hashToken(token) })
    .returning();
  const [ws] = await db.select({ id: workspace.id, name: workspace.name, slug: workspace.slug }).from(workspace).where(eq(workspace.id, ctx.workspace.id));
  return { ...browserDto(row!), token, workspace: ws! };
}

/** GET /extension/browsers: this person's connected browsers in this workspace. */
export async function listBrowsers(ctx: WorkspaceContext): Promise<BrowserDto[]> {
  const rows = await db
    .select()
    .from(extensionTokens)
    .where(and(eq(extensionTokens.userId, ctx.user.id), eq(extensionTokens.workspaceId, ctx.workspace.id), isNull(extensionTokens.revokedAt)))
    .orderBy(desc(extensionTokens.createdAt));
  return rows.map(browserDto);
}

/** DELETE /extension/browsers/{id}: disconnects one of your browsers. The token stops working at once. */
export async function disconnectBrowser(ctx: WorkspaceContext, id: string): Promise<void> {
  const done = await db
    .update(extensionTokens)
    .set({ revokedAt: new Date() })
    .where(and(eq(extensionTokens.id, id), eq(extensionTokens.userId, ctx.user.id), eq(extensionTokens.workspaceId, ctx.workspace.id), isNull(extensionTokens.revokedAt)))
    .returning({ id: extensionTokens.id });
  if (!done.length) throw errors.notFound("browser_not_found", "That browser isn't connected.");
}

/** DELETE /extension/session: the extension disconnects itself ("Disconnect" in its options). */
export async function disconnectSelf(ctx: UserContext): Promise<void> {
  if (ctx.via !== "extension") throw errors.invalidInput("Only the extension can disconnect itself. Use Settings to disconnect a browser.");
  await db.update(extensionTokens).set({ revokedAt: new Date() }).where(eq(extensionTokens.id, ctx.sessionId.slice(4)));
}

/** GET /extension/me */
export async function extensionMe(ctx: WorkspaceContext): Promise<ExtensionMeDto> {
  const [ws] = await db.select().from(workspace).where(eq(workspace.id, ctx.workspace.id));
  return {
    user: ctx.user,
    workspace: { id: ws!.id, name: ws!.name, slug: ws!.slug, logo: refToUrl(ws!.logo) ? appUrl(refToUrl(ws!.logo)!) : null },
    canList: can(ctx.workspace.roles, { listing: ["write"] }),
    appUrl: env.APP_URL.replace(/\/$/, ""),
  };
}

// ---------------------------------------------------------------------------
// Site packs
// ---------------------------------------------------------------------------

/** Published packs, plus internal ones (the practice platform) when SITE_PACKS_INTERNAL allows. */
async function loadPacks(): Promise<SitePack[]> {
  const rows = await db
    .select()
    .from(sitePacks)
    .where(and(eq(sitePacks.status, "published"), showInternalPacks ? undefined : eq(sitePacks.internal, false)))
    .orderBy(asc(sitePacks.name));
  // Stored packs were validated when synced; parse again so a hand-edited row can't reach the extension broken.
  return rows.flatMap((r) => {
    const parsed = sitePackSchema.safeParse(r.pack);
    if (!parsed.success) console.error(`[extension] site pack ${r.id} is invalid and was skipped`);
    return parsed.success ? [parsed.data] : [];
  });
}

async function findPack(id: string): Promise<SitePack> {
  const pack = (await loadPacks()).find((p) => p.id === id);
  if (!pack) throw errors.notFound("site_not_found", "Iventis can't list on that platform yet.");
  return pack;
}

/** GET /extension/sites */
export async function listSites(): Promise<SiteSummaryDto[]> {
  return (await loadPacks()).map(summarizePack);
}

/** GET /extension/sites/{id}: the whole pack, for the extension's engine. */
export async function getSite(id: string): Promise<SitePack> {
  return findPack(id);
}

// ---------------------------------------------------------------------------
// Listings
// ---------------------------------------------------------------------------

function listingDto(row: ListingRow, platformName: string): ListingDto {
  return {
    id: row.id,
    eventId: row.eventId,
    platform: row.platform,
    platformName,
    status: row.status as ListingDto["status"],
    url: row.url,
    externalId: row.externalId,
    packVersion: row.packVersion,
    toCheck: row.lastReport?.check.length ?? 0,
    lastReport: row.lastReport ?? null,
    lastError: row.lastError,
    publishedAt: row.publishedAt?.toISOString() ?? null,
    updatedAt: row.updatedAt.toISOString(),
  };
}

async function platformNames(): Promise<Map<string, string>> {
  const rows = await db.select({ id: sitePacks.id, name: sitePacks.name }).from(sitePacks);
  return new Map(rows.map((r) => [r.id, r.name]));
}

/** Why an event can't be listed yet, or null. */
function notReadyReason(row: typeof events.$inferSelect): string | null {
  if (row.status !== "published") return "Publish it in Iventis first, so the listing can link to its page.";
  if (!row.startsAt) return "Add a date first.";
  return null;
}

/** GET /extension/events: events that can be listed (published or draft, not ended, not archived), soonest first. */
export async function extensionEvents(ctx: WorkspaceContext, now = new Date()): Promise<ExtensionEventDto[]> {
  const rows = await db
    .select()
    .from(events)
    .where(
      and(
        eq(events.workspaceId, ctx.workspace.id),
        ne(events.status, "archived"),
        or(isNull(events.endsAt), sql`${events.endsAt} > ${now}`),
      ),
    )
    .orderBy(sql`${events.startsAt} asc nulls last`, desc(events.updatedAt))
    .limit(50);
  const listed = rows.length
    ? await db.select().from(listings).where(inArray(listings.eventId, rows.map((r) => r.id)))
    : [];
  const [names, venues] = [await platformNames(), new Map(rows.map((r) => [r.id, r.venueName ?? r.city]))];
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    status: r.status,
    phase: phaseOf(r, now),
    startsAt: r.startsAt?.toISOString() ?? null,
    timezone: r.timezone,
    venue: r.format === "online" ? "Online" : (venues.get(r.id) ?? null),
    platforms: r.platforms,
    listings: listed
      .filter((l) => l.eventId === r.id)
      .map((l) => {
        const dto = listingDto(l, names.get(l.platform) ?? l.platform);
        return { platform: dto.platform, status: dto.status, url: dto.url, toCheck: dto.toCheck };
      }),
    notReady: notReadyReason(r),
  }));
}

/** GET /events/{id}/listings: one event's listings, for the web app and the extension. */
export async function eventListings(ctx: WorkspaceContext, eventRef: string): Promise<ListingDto[]> {
  const event = await findEventRow(ctx, eventRef);
  const [rows, names] = await Promise.all([
    db.select().from(listings).where(eq(listings.eventId, event.id)).orderBy(asc(listings.createdAt)),
    platformNames(),
  ]);
  return rows.map((r) => listingDto(r, names.get(r.platform) ?? r.platform));
}

/** Plain text -> simple HTML: blank lines make paragraphs, single new lines <br>. Escaped. */
export function textToHtml(text: string): string {
  const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  return text
    .trim()
    .split(/\n\s*\n/)
    .filter((p) => p.trim())
    .map((p) => `<p>${escape(p.trim()).replace(/\n/g, "<br>")}</p>`)
    .join("");
}

/**
 * GET /extension/events/{id}/listing-source?platform=eventbrite: the event in
 * the shape site packs read (see @iventis/site-pack, source.ts). Local dates
 * and times are worked out here, in the event's own time zone.
 */
export async function listingSource(ctx: WorkspaceContext, eventRef: string, platform: string): Promise<ListingSource> {
  const pack = await findPack(platform);
  const event = await findEventRow(ctx, eventRef);
  const reason = notReadyReason(event);
  if (reason) throw errors.businessRule("event_not_ready", reason);

  const [[ws], tickets, agenda, people] = await Promise.all([
    db.select({ name: workspace.name, slug: workspace.slug }).from(workspace).where(eq(workspace.id, event.workspaceId)),
    db.select().from(ticketTypes).where(and(eq(ticketTypes.eventId, event.id), eq(ticketTypes.hidden, false))).orderBy(asc(ticketTypes.position)),
    db.select().from(agendaItems).where(eq(agendaItems.eventId, event.id)).orderBy(asc(agendaItems.position)),
    db.select().from(speakers).where(eq(speakers.eventId, event.id)).orderBy(asc(speakers.position)),
  ]);
  const split = (at: Date | null) => {
    if (!at) return { date: null, time: null };
    const local = utcToLocal(at, event.timezone); // "2030-06-01T20:00"
    return { date: local.slice(0, 10), time: local.slice(11, 16) };
  };
  const start = split(event.startsAt);
  const end = split(event.endsAt);
  const description = event.description ?? "";
  const cover = refToUrl(event.cover) ? appUrl(refToUrl(event.cover)!) : event.cover?.startsWith("https://") ? event.cover : null;
  const capacity = tickets.some((t) => t.capacity === null) ? null : tickets.reduce((n, t) => n + (t.capacity ?? 0), 0);

  return {
    platform: pack.id,
    event: {
      id: event.id,
      title: event.title,
      summary: event.summary ?? "",
      description,
      descriptionHtml: textToHtml(description),
      category: event.category,
      format: event.format,
      tags: event.tags,
      timezone: event.timezone,
      startDate: start.date,
      startTime: start.time,
      endDate: end.date,
      endTime: end.time,
      startsAt: event.startsAt?.toISOString() ?? null,
      endsAt: event.endsAt?.toISOString() ?? null,
      venueName: event.venueName,
      address: event.address,
      city: event.city,
      online: event.format !== "in_person",
      coverUrl: cover,
      // Tagged with the platform, so visits and sign-ups from this listing are counted (Channel truth, D-66).
      pageUrl: `${appUrl(eventPagePath(ws!.slug, event.slug))}?src=${pack.id}`,
      currency: event.currency,
      isFree: tickets.every((t) => t.priceMinor === 0),
      capacity,
    },
    organiser: { name: ctx.user.name, workspace: ws!.name },
    tickets: tickets.map((t) => {
      const from = split(t.salesStart);
      const to = split(t.salesEnd);
      return {
        name: t.name,
        price: t.priceMinor / 100,
        priceMinor: t.priceMinor,
        free: t.priceMinor === 0,
        currency: event.currency,
        capacity: t.capacity,
        salesStartDate: from.date,
        salesStartTime: from.time,
        salesEndDate: to.date,
        salesEndTime: to.time,
      };
    }),
    agenda: agenda.map((a) => ({ time: a.time, title: a.title })),
    speakers: people.map((s) => ({ name: s.name, role: s.role })),
  };
}

/** One line for the activity log. */
function activityMessage(input: SaveListingInput, platformName: string): string {
  const r = input.report;
  switch (input.event) {
    case "started":
      return `Opened ${platformName} to list the event`;
    case "filled": {
      const check = r!.check.length;
      return `Filled ${r!.filled.length} box${r!.filled.length === 1 ? "" : "es"} on ${r!.pageName}${check ? `, ${check} to check` : ""}`;
    }
    case "blocked":
      return `Didn't fill ${r!.pageName}: ${platformName} changed this step (${r!.driftSummary})`;
    case "published":
      return `Published on ${platformName}`;
    case "stopped":
      return `Stopped before publishing on ${platformName}`;
  }
}

/**
 * PUT /extension/events/{id}/listings/{platform}: what happened on the platform.
 * Creates the listing on "started". A live listing stays live when it is
 * opened and filled again (the organiser editing it on the platform).
 */
export async function saveListing(ctx: WorkspaceContext, eventRef: string, platform: string, input: SaveListingInput): Promise<ListingDto> {
  const pack = await findPack(platform);
  const event = await findEventRow(ctx, eventRef);
  if (input.event === "started") {
    const reason = notReadyReason(event);
    if (reason) throw errors.businessRule("event_not_ready", reason);
  }
  const now = new Date();

  return db.transaction(async (tx) => {
    const [current] = await tx
      .select()
      .from(listings)
      .where(and(eq(listings.eventId, event.id), eq(listings.platform, pack.id)))
      .for("update");
    if (!current && input.event !== "started") {
      throw errors.businessRule("listing_not_started", `Start listing on ${pack.name} from the extension first.`);
    }
    const live = current?.status === "live";
    const changes: Partial<typeof listings.$inferInsert> = { packVersion: input.packVersion, updatedBy: ctx.user.id };
    if (input.event === "started") Object.assign(changes, { status: live ? "live" : "filling", lastError: null });
    if (input.event === "filled") Object.assign(changes, { lastReport: input.report, lastError: null });
    if (input.event === "blocked") Object.assign(changes, { lastReport: input.report, lastError: input.report!.driftSummary, status: live ? "live" : "failed" });
    if (input.event === "stopped" && !live) Object.assign(changes, { status: "failed", lastError: "Stopped before publishing." });
    if (input.event === "published") {
      Object.assign(changes, {
        status: "live",
        url: input.url ?? current!.url,
        externalId: input.externalId ?? current!.externalId,
        publishedAt: current?.publishedAt ?? now,
        lastError: null,
      });
    }

    let row: ListingRow;
    if (current) {
      [row] = (await tx.update(listings).set(changes).where(eq(listings.id, current.id)).returning()) as [ListingRow];
    } else {
      [row] = (await tx
        .insert(listings)
        .values({ id: newId("lst"), workspaceId: ctx.workspace.id, eventId: event.id, platform: pack.id, status: "filling", ...changes })
        .returning()) as [ListingRow];
    }
    await tx.insert(listingActivity).values({
      id: newId("lac"),
      workspaceId: ctx.workspace.id,
      listingId: row.id,
      eventId: event.id,
      platform: pack.id,
      kind: input.event,
      message: activityMessage(input, pack.name),
      actorId: ctx.user.id,
    });
    return listingDto(row, pack.name);
  });
}

/** GET /listings/activity: the latest things that happened to this workspace's listings (the Sync page). */
export async function recentActivity(ctx: WorkspaceContext, limit = 30): Promise<ListingActivityDto[]> {
  const rows = await db
    .select({
      id: listingActivity.id,
      eventId: listingActivity.eventId,
      eventTitle: events.title,
      platform: listingActivity.platform,
      kind: listingActivity.kind,
      message: listingActivity.message,
      actor: user.name,
      at: listingActivity.createdAt,
    })
    .from(listingActivity)
    .innerJoin(events, eq(events.id, listingActivity.eventId))
    .leftJoin(user, eq(user.id, listingActivity.actorId))
    .where(eq(listingActivity.workspaceId, ctx.workspace.id))
    .orderBy(desc(listingActivity.createdAt))
    .limit(limit);
  return rows.map((r) => ({ ...r, at: r.at.toISOString() }));
}

// ---------------------------------------------------------------------------
// Recordings
// ---------------------------------------------------------------------------

/** POST /extension/recordings: keeps a recording for making a site pack (npm run packs:draft -- rec_...). */
export async function uploadRecording(ctx: WorkspaceContext, recording: Recording): Promise<{ id: string; pages: number }> {
  const size = JSON.stringify(recording).length;
  if (size > 3_000_000) throw new AppError(413, "recording_too_large", "This recording is too large. Record fewer pages at a time.");
  const id = newId("rec");
  await db.insert(extensionRecordings).values({
    id,
    workspaceId: ctx.workspace.id,
    userId: ctx.user.id,
    host: recording.host,
    pageCount: recording.pages.length,
    recording,
  });
  return { id, pages: recording.pages.length };
}
