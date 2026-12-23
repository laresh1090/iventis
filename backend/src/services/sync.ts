/**
 * The Sync page (GET /sync): everything Iventis knows about this workspace's
 * listings on other platforms, in one call.
 *
 * Nothing here talks to a platform. The extension, in the organiser's own
 * browser, fills the platforms' forms and reads their attendee lists back
 * (D-62, D-72); this only gathers what it reported:
 *
 *   browsers     extension_tokens (the signed-in person's, and a count for the team)
 *   platforms    one card per published site pack: listings by status, people
 *                read back, the last read, and which parts of an event its
 *                form takes (worked out from the pack's rules, see fieldSupport)
 *                and the platform's latest nightly form check (pack-checks.ts)
 *   pages        the registration pages Iventis hosts itself
 *   own          the organiser's own websites and forms (D-73)
 *   issues       what needs the organiser, most urgent first (see SYNC_ISSUES)
 *   activity     listing_activity, newest first, 20 at a time
 */
import type { SitePack } from "@iventis/site-pack";
import { and, count, desc, eq, gt, inArray, isNull, lt, max, ne, or } from "drizzle-orm";
import type { WorkspaceContext } from "../api/context.ts";
import { db } from "../db/client.ts";
import { events, extensionTokens, listingActivity, listings, ownSources, platformAttendees, registrations, user } from "../db/schema/index.ts";
import type { ListingActivityDto } from "../schemas/extension.ts";
import { FIELD_GROUPS, type FieldGroup, type FieldSupport, type SyncIssueDto, type SyncOverviewDto, type SyncPlatformDto } from "../schemas/sync.ts";
import { listBrowsers } from "./extension.ts";
import { platformChecks, type PlatformCheck } from "./pack-checks.ts";
import { loadPacks } from "./packs.ts";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** Activity rows per page on the Sync page. */
export const ACTIVITY_PAGE = 20;
/** Issues shown at most (the rest wait until these are dealt with). */
const MAX_ISSUES = 20;

// ---------------------------------------------------------------------------
// Which parts of an event a platform's form takes
// ---------------------------------------------------------------------------

/** The listing source paths each group is made of (see @iventis/site-pack ListingSource). */
const GROUP_PATHS: Array<[Exclude<FieldGroup, "guests">, RegExp]> = [
  ["title", /^event\.(title|summary)$/],
  ["when", /^event\.(start|end)(Date|Time|sAt)$/],
  ["where", /^event\.(venueName|address|city|format|online)$/],
  ["description", /^event\.description(Html)?$/],
  ["tickets", /^(tickets\.|event\.(isFree|capacity|currency)$)/],
  ["category", /^event\.(category|tags)$/],
  ["organiser", /^organiser\./],
  ["cover", /^event\.coverUrl$/],
];

/** Every listing source path a rule reads: its source, its condition's source, and {{paths}} in templates. */
function pathsOf(rule: SitePack["fields"][number]): string[] {
  const out: string[] = [];
  if (rule.source) out.push(rule.source);
  for (const w of [rule.when ?? []].flat()) out.push(w.source);
  for (const t of rule.transform ?? []) {
    if ("template" in t && typeof t.template === "string") for (const m of t.template.matchAll(/\{\{\s*([\w.]+)\s*\}\}/g)) out.push(m[1]!);
  }
  return out;
}

/** For each part of an event: does this platform's pack fill it, read it back, or not yet. */
export function fieldSupport(pack: SitePack): Record<FieldGroup, FieldSupport> {
  const support = Object.fromEntries(Object.keys(FIELD_GROUPS).map((k) => [k, "none"])) as Record<FieldGroup, FieldSupport>;
  for (const rule of pack.fields) {
    for (const path of pathsOf(rule)) {
      const group = GROUP_PATHS.find(([, re]) => re.test(path));
      if (group) support[group[0]] = "filled";
    }
  }
  if (pack.attendees) support.guests = "read";
  return support;
}

// ---------------------------------------------------------------------------
// Activity
// ---------------------------------------------------------------------------

/** Which activity kinds each filter on the Sync log shows. */
const ACTIVITY_KINDS: Record<"listing" | "guests" | "issues", string[]> = {
  listing: ["started", "filled", "published"],
  guests: ["guests"],
  issues: ["blocked", "stopped"],
};

/**
 * GET /listings/activity: the latest things that happened to this workspace's
 * listings, newest first. `before` (an activity id) pages back; `kind` filters.
 */
export async function listingActivityPage(
  ctx: WorkspaceContext,
  opts: { before?: string; kind?: "all" | "listing" | "guests" | "issues"; limit?: number } = {},
): Promise<ListingActivityDto[]> {
  const limit = opts.limit ?? ACTIVITY_PAGE;
  const where = [eq(listingActivity.workspaceId, ctx.workspace.id)];
  if (opts.kind && opts.kind !== "all") where.push(inArray(listingActivity.kind, ACTIVITY_KINDS[opts.kind]));
  if (opts.before) {
    // Older than the given row: by time, and by id among rows with the same time. An unknown id gives nothing older.
    const [ref] = await db
      .select({ at: listingActivity.createdAt, id: listingActivity.id })
      .from(listingActivity)
      .where(and(eq(listingActivity.id, opts.before), eq(listingActivity.workspaceId, ctx.workspace.id)));
    if (!ref) return [];
    where.push(or(lt(listingActivity.createdAt, ref.at), and(eq(listingActivity.createdAt, ref.at), lt(listingActivity.id, ref.id)))!);
  }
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
    .where(and(...where))
    .orderBy(desc(listingActivity.createdAt), desc(listingActivity.id))
    .limit(limit);
  return rows.map((r) => ({ ...r, at: r.at.toISOString() }));
}

// ---------------------------------------------------------------------------
// The overview
// ---------------------------------------------------------------------------

/** The event hasn't ended (or has no date yet): reading its guests still matters. */
const notEnded = (e: { startsAt: Date | null; endsAt: Date | null }, now: Date) => {
  const end = e.endsAt ?? e.startsAt;
  return !end || end > now;
};

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function checkDto(check: PlatformCheck | undefined): SyncPlatformDto["check"] {
  if (!check) return null;
  return {
    at: check.at.toISOString(),
    outcome: check.outcome,
    changed: check.changed.map((c) => ({ ...c, since: c.since.toISOString() })),
  };
}

/** GET /sync */
export async function syncOverview(ctx: WorkspaceContext, now = new Date()): Promise<SyncOverviewDto> {
  const ws = ctx.workspace.id;
  const packs = await loadPacks();
  const names = new Map(packs.map((p) => [p.id, p.name]));

  const [checks, browsers, team, listingRows, people, newLastDay, pagesRow, pageGuests, ownRows, activity] = await Promise.all([
    platformChecks(),
    listBrowsers(ctx),
    db
      .select({ n: count(), last: max(extensionTokens.lastUsedAt) })
      .from(extensionTokens)
      .where(and(eq(extensionTokens.workspaceId, ws), isNull(extensionTokens.revokedAt))),
    db
      .select({
        listing: listings,
        eventTitle: events.title,
        eventStatus: events.status,
        startsAt: events.startsAt,
        endsAt: events.endsAt,
      })
      .from(listings)
      .innerJoin(events, eq(events.id, listings.eventId))
      .where(and(eq(listings.workspaceId, ws), ne(events.status, "archived"))),
    // People read back, by platform and status (listings and own forms alike)
    db
      .select({ platform: platformAttendees.platform, status: platformAttendees.status, n: count() })
      .from(platformAttendees)
      .innerJoin(events, eq(events.id, platformAttendees.eventId))
      .where(and(eq(platformAttendees.workspaceId, ws), ne(events.status, "archived")))
      .groupBy(platformAttendees.platform, platformAttendees.status),
    db
      .select({ n: count() })
      .from(platformAttendees)
      .where(and(eq(platformAttendees.workspaceId, ws), gt(platformAttendees.firstSeenAt, new Date(now.getTime() - DAY)))),
    db
      .select({ n: count() })
      .from(events)
      .where(and(eq(events.workspaceId, ws), eq(events.status, "published"))),
    db
      .select({ n: count() })
      .from(registrations)
      .innerJoin(events, eq(events.id, registrations.eventId))
      .where(and(eq(registrations.workspaceId, ws), eq(registrations.source, "page"), eq(registrations.status, "registered"), ne(events.status, "archived"))),
    db
      .select({ source: ownSources, eventTitle: events.title })
      .from(ownSources)
      .innerJoin(events, eq(events.id, ownSources.eventId))
      .where(and(eq(ownSources.workspaceId, ws), ne(events.status, "archived"))),
    listingActivityPage(ctx, { limit: ACTIVITY_PAGE }),
  ]);

  // People per platform
  const peopleBy = new Map<string, { attending: number; cancelled: number }>();
  for (const r of people) {
    const p = peopleBy.get(r.platform) ?? { attending: 0, cancelled: 0 };
    if (r.status === "attending") p.attending += r.n;
    else p.cancelled += r.n;
    peopleBy.set(r.platform, p);
  }

  // One card per published platform; a platform with listings but no pack any more still shows, without its field map
  const ids = [...new Set([...packs.map((p) => p.id), ...listingRows.map((r) => r.listing.platform)])];
  const platforms: SyncPlatformDto[] = ids.map((id) => {
    const pack = packs.find((p) => p.id === id);
    const mine = listingRows.filter((r) => r.listing.platform === id).map((r) => r.listing);
    const reads = mine.map((l) => l.attendeesReadAt?.getTime() ?? 0).filter(Boolean);
    const p = peopleBy.get(id) ?? { attending: 0, cancelled: 0 };
    return {
      id,
      name: pack?.name ?? id,
      color: pack?.color ?? null,
      version: pack?.version ?? "",
      readsGuests: !!pack?.attendees,
      live: mine.filter((l) => l.status === "live").length,
      filling: mine.filter((l) => l.status === "filling").length,
      failed: mine.filter((l) => l.status === "failed").length,
      attending: p.attending,
      cancelled: p.cancelled,
      lastReadAt: reads.length ? new Date(Math.max(...reads)).toISOString() : null,
      fields: pack ? fieldSupport(pack) : (Object.fromEntries(Object.keys(FIELD_GROUPS).map((k) => [k, "none"])) as SyncPlatformDto["fields"]),
      check: checkDto(checks.get(id)),
    };
  });
  // Platforms with listings first (most live first), then the rest by name
  platforms.sort((a, b) => b.live + b.filling + b.failed - (a.live + a.filling + a.failed) || a.name.localeCompare(b.name));

  // What needs the organiser
  const issues: SyncIssueDto[] = [];
  for (const { listing: l, eventTitle, startsAt, endsAt } of listingRows) {
    const name = names.get(l.platform) ?? l.platform;
    const base = { eventId: l.eventId, eventTitle, platform: l.platform, platformName: name, url: l.url };
    const pending = notEnded({ startsAt, endsAt }, now);
    if (l.status === "failed") {
      issues.push({ ...base, kind: "failed", message: l.lastError ?? `Listing on ${name} stopped before it was published.`, at: l.updatedAt.toISOString() });
    } else if (l.status === "filling" && now.getTime() - l.updatedAt.getTime() > DAY) {
      issues.push({ ...base, kind: "unfinished", message: `The ${name} form was filled but not published. Open the extension to finish it or start again.`, at: l.updatedAt.toISOString() });
    } else if (l.status === "live") {
      const toCheck = l.lastReport?.check.length ?? 0;
      const published = l.publishedAt ?? l.updatedAt;
      if (toCheck && pending && now.getTime() - published.getTime() < 7 * DAY) {
        issues.push({ ...base, kind: "to-check", message: `${plural(toCheck, "box", "boxes")} on ${name} were left for you to check. Make sure the listing looks right.`, at: published.toISOString() });
      }
      if (packs.find((p) => p.id === l.platform)?.attendees && pending) {
        if (!l.attendeesReadAt && now.getTime() - published.getTime() > HOUR) {
          issues.push({ ...base, kind: "not-read", message: `Guests who book on ${name} haven't been brought in yet.`, at: published.toISOString() });
        } else if (l.attendeesReadAt && now.getTime() - l.attendeesReadAt.getTime() > 3 * DAY) {
          issues.push({ ...base, kind: "stale", message: `Guests from ${name} were last brought in ${Math.floor((now.getTime() - l.attendeesReadAt.getTime()) / DAY)} days ago.`, at: l.attendeesReadAt.toISOString() });
        }
      }
    }
  }
  for (const { source: s, eventTitle } of ownRows) {
    if (!s.lastError) continue;
    issues.push({
      kind: "own-error",
      eventId: s.eventId,
      eventTitle,
      platform: "own_form",
      platformName: s.name,
      message: s.lastError,
      url: s.url,
      at: s.updatedAt.toISOString(),
    });
  }
  const rank = (k: SyncIssueDto["kind"]) => ["failed", "own-error", "unfinished", "not-read", "to-check", "stale"].indexOf(k);
  issues.sort((a, b) => rank(a.kind) - rank(b.kind) || b.at.localeCompare(a.at));

  const lives = listingRows.filter((r) => r.listing.status === "live");
  const own = peopleBy.get("own_form") ?? { attending: 0, cancelled: 0 };
  const ownReceived = ownRows.map((r) => r.source.lastReceivedAt?.getTime() ?? 0).filter(Boolean);
  const allPeople = [...peopleBy.values()];

  return {
    browsers,
    teamBrowsers: team[0]?.n ?? 0,
    extensionLastUsedAt: team[0]?.last?.toISOString() ?? null,
    totals: {
      live: lives.length,
      filling: listingRows.filter((r) => r.listing.status === "filling").length,
      failed: listingRows.filter((r) => r.listing.status === "failed").length,
      eventsListed: new Set(lives.map((r) => r.listing.eventId)).size,
      attending: allPeople.reduce((n, p) => n + p.attending, 0),
      newLastDay: newLastDay[0]?.n ?? 0,
      cancelled: allPeople.reduce((n, p) => n + p.cancelled, 0),
    },
    platforms,
    pages: { published: pagesRow[0]?.n ?? 0, registered: pageGuests[0]?.n ?? 0 },
    own: { sources: ownRows.length, attending: own.attending, lastReceivedAt: ownReceived.length ? new Date(Math.max(...ownReceived)).toISOString() : null },
    issues: issues.slice(0, MAX_ISSUES),
    activity,
    activityBefore: activity.length === ACTIVITY_PAGE ? activity[activity.length - 1]!.id : null,
  };
}
