# 20. The Sync page, made real

**Goal:** the **Platform sync** page, the sidebar's extension card and the event page's listings table show real data, not the mock from the HTML port. The organiser sees:

1. **Where things stand** (the dark hero): how many listings are live on how many platforms, whether anything needs them, which browser has the extension connected and when it was last used, and four numbers: live listings, guests from platforms (attending), people brought in during the last 24 hours, cancellations followed.
2. **Needs your attention**: one card per problem, most urgent first, each with the button that fixes it (Open the extension, Bring in guests, See it on Eventbrite, Open the event).
3. **Where your events go**: one card per platform Iventis can list on (one per published site pack), plus "Your registration pages", "Your own website or form" and "Coming next".
4. **How your details map**: which parts of an event each platform's form takes, and whether guests come back. This is **worked out from each site pack**, so a new platform gets its own column with no code.
5. **Sync log**: everything the extension did, filtered (All, Listings, Guests, Problems) and paged back with "Load older activity".
6. **Sync everything now**: asks the extension to bring in guests from every live listing, a few tabs at a time.

Also in this guide:
- The sidebar card ("Extension connected · Chrome on Windows · v0.1.0") asks the extension in this browser, instead of showing fixed text.
- On the event page, each platform row that isn't listed yet gets a **List on Eventbrite** button (only for platforms that have a published pack), which opens the side panel on that event.
- The fake "4" badge on the sidebar's Platform sync link is removed.

**Why there is no "real sync" on the server:** Iventis never talks to the platforms (D-62). The extension does all the work in the organiser's own browser, with their own sign-in. So "sync" means: the extension filled a form, published, or read an attendee list, and told Iventis. The Sync page only shows what the extension reported. "Sync everything now" can't run on the server for the same reason: it asks the extension to do it.

**Time:** half a day.

**Before you start:** guides 15 to 19 are done (site packs, the extension, reading guests back, Eventbrite, own websites and forms).

**Decisions:** none new. It applies D-62 (no APIs), D-63 (packs as data), D-72 (reading guests back), D-73 (own forms).

---

## Part A: the backend

### A1. What the page needs, as a schema

Create `backend/src/schemas/sync.ts`. It describes:
- `FIELD_GROUPS`: the rows of the "How your details map" table, in order. Each pack is checked against them (A2).
- `syncIssueSchema` and `SYNC_ISSUES`: the kinds of problem, explained in the comment.
- `syncOverviewSchema`: everything GET /sync returns.
- `activityQuerySchema`: `?before=` (an activity id) and `?kind=` for the activity log.

```ts
// backend/src/schemas/sync.ts
/**
 * The Sync page (GET /sync): one workspace's listings on other platforms,
 * the browsers that do the work, what needs the organiser, how each
 * platform's form takes an Iventis event, and what happened lately.
 *
 * Everything here is read from what the extension reported (listings,
 * listing_activity, platform_attendees) and from the published site packs.
 * Iventis never talks to the platforms itself (D-62): "sync" means the
 * organiser's own browser filling and reading the platforms' pages.
 */
import { z } from "zod";
import { browserSchema, listingActivitySchema } from "./extension.ts";

const iso = z.string().describe("ISO 8601 date-time (UTC)");

/**
 * The parts of an event a platform's form can take, in the order the Sync
 * page shows them. Worked out from each site pack's rules (services/sync.ts),
 * so a new platform shows its own row of ticks without code.
 */
export const FIELD_GROUPS = {
  title: "Title and summary",
  when: "Date and time",
  where: "Venue or online",
  description: "Description",
  tickets: "Tickets and prices",
  category: "Category and tags",
  organiser: "Organiser",
  cover: "Cover picture",
  guests: "Guests brought back",
} as const;
export type FieldGroup = keyof typeof FIELD_GROUPS;
const fieldGroupKeys = Object.keys(FIELD_GROUPS) as [FieldGroup, ...FieldGroup[]];

/** filled: the extension fills it on the platform · read: read back from the platform · none: not yet */
export const fieldSupportSchema = z.enum(["filled", "read", "none"]);
export type FieldSupport = z.infer<typeof fieldSupportSchema>;

export const syncPlatformSchema = z.object({
  id: z.string(),
  name: z.string(),
  color: z.string().nullable(),
  version: z.string(),
  readsGuests: z.boolean(),
  /** This workspace's listings there, by status. */
  live: z.number(),
  filling: z.number(),
  failed: z.number(),
  /** People the platform shows as attending, across live listings (as last read). */
  attending: z.number(),
  cancelled: z.number(),
  /** The latest read of any of its listings' attendee lists. */
  lastReadAt: iso.nullable(),
  fields: z.record(z.enum(fieldGroupKeys), fieldSupportSchema),
});
export type SyncPlatformDto = z.infer<typeof syncPlatformSchema>;

/**
 * Something the organiser should look at, most urgent first:
 *   failed       the fill stopped (the form had changed, or the organiser stopped it)
 *   unfinished   the extension filled the form but nothing was published, for over a day
 *   to-check     published, but some boxes were left for the organiser to check
 *   not-read     live for over an hour and its guests were never brought in
 *   stale        guests last brought in over 3 days ago, and the event hasn't ended
 *   own-error    the organiser's own website or form: the last read or delivery was refused
 */
export const SYNC_ISSUES = ["failed", "unfinished", "to-check", "not-read", "stale", "own-error"] as const;

export const syncIssueSchema = z.object({
  kind: z.enum(SYNC_ISSUES),
  eventId: z.string(),
  eventTitle: z.string(),
  /** A platform id, or "own_form". */
  platform: z.string(),
  platformName: z.string(),
  /** One sentence for people. */
  message: z.string(),
  /** The listing's public address, when it has one. */
  url: z.string().nullable(),
  at: iso,
});
export type SyncIssueDto = z.infer<typeof syncIssueSchema>;

export const syncOverviewSchema = z.object({
  /** The signed-in person's connected browsers (Settings > Browser extension lists the same). */
  browsers: z.array(browserSchema),
  /** Connected browsers across the whole team. */
  teamBrowsers: z.number(),
  /** When any browser in the workspace last used Iventis. */
  extensionLastUsedAt: iso.nullable(),
  totals: z.object({
    live: z.number(),
    filling: z.number(),
    failed: z.number(),
    /** Events with at least one live listing. */
    eventsListed: z.number(),
    /** Attending people across every platform and the organiser's own forms, as last read. */
    attending: z.number(),
    /** People first seen on a platform or own form in the last 24 hours. */
    newLastDay: z.number(),
    /** People who cancelled or were refunded on a platform or own form, taken off the guest list (unless checked in). */
    cancelled: z.number(),
  }),
  platforms: z.array(syncPlatformSchema),
  /** The registration pages Iventis hosts: published events, and people who signed up there. */
  pages: z.object({ published: z.number(), registered: z.number() }),
  /** The organiser's own websites and forms (D-73). */
  own: z.object({ sources: z.number(), attending: z.number(), lastReceivedAt: iso.nullable() }),
  issues: z.array(syncIssueSchema),
  activity: z.array(listingActivitySchema),
  /** Pass as ?before= to GET /listings/activity for older activity; null when there's none. */
  activityBefore: z.string().nullable(),
});
export type SyncOverviewDto = z.infer<typeof syncOverviewSchema>;

/** GET /listings/activity?before=&kind= */
export const ACTIVITY_FILTERS = ["all", "listing", "guests", "issues"] as const;
export const activityQuerySchema = z.object({
  /** An activity id from the last page: only older activity comes back. */
  before: z
    .string()
    .regex(/^lac_[\w-]{4,64}$/)
    .optional(),
  kind: z.enum(ACTIVITY_FILTERS).default("all"),
});
```

**Why `iso` is declared again here:** every schema file in `backend/src/schemas/` declares its own `iso` (see `extension.ts`, `own-source.ts`). There's no shared `common.ts`; don't import one.

**Check:** `npx tsc --noEmit -p .` in `backend/` shows nothing.

### A2. The service

Create `backend/src/services/sync.ts`. Read it top to bottom; the main parts:

- **`fieldSupport(pack)`** goes through every rule in `pack.fields` and collects every listing-source path the rule reads (`pathsOf`):
  - its `source`;
  - its `when` condition's `source` (`when` may be one condition or a list, so `[rule.when ?? []].flat()`);
  - every `{{path}}` inside a `template` transform.
  Each path is matched against `GROUP_PATHS`. For example, Eventbrite's location rule has no `source`, but its template has `{{event.venueName}}`, so "Venue or online" is ticked. `guests` is `"read"` when the pack has an `attendees` rule.
  The paths are the keys of `ListingSource` in `packages/site-pack/src/source.ts`. If you add a key there that a platform should fill, add it to a group in `GROUP_PATHS`.
- **`listingActivityPage(ctx, { before, kind })`** replaces the old `recentActivity` in `services/extension.ts`:
  - Newest first, 20 at a time.
  - `before` finds the given row's `createdAt` and returns rows strictly older than it: older time, or the same time and a smaller id. Ids are random (`lib/id.ts`), so the id alone can't page; the time comes first.
  - An id from another workspace finds no row, so the page returns nothing; it never leaks.
  - `kind` uses `ACTIVITY_KINDS`. The kinds written to `listing_activity` are the extension's events: `started`, `filled`, `blocked`, `published`, `stopped` (`saveListing` in services/extension.ts), plus `guests` (people brought in, `saveAttendees` in services/attendees.ts).
- **`syncOverview(ctx)`** runs nine queries at once (`Promise.all`), then works out:
  - **platforms**: one per published pack, plus any platform that still has listings but whose pack is gone. Platforms with listings come first.
  - **issues**: from the listings and own sources, with these rules:

| Kind | When | Why this threshold |
|---|---|---|
| `failed` | listing status `failed` | always worth knowing |
| `unfinished` | status `filling` and not updated for over a day | while the organiser is filling it, it's not a problem |
| `to-check` | live, the last fill report left boxes to check, published in the last 7 days, event not ended | older reports are history |
| `not-read` | live, the pack can read guests, never read, published over an hour ago, event not ended | gives the organiser time to open it |
| `stale` | live, last read over 3 days ago, event not ended | guests booking there are missing |
| `own-error` | an own source whose last read or delivery was refused (`lastError`) | |

  Archived events are left out everywhere. At most 20 issues are shown, most urgent first (`rank`).

```ts
// backend/src/services/sync.ts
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

/** GET /sync */
export async function syncOverview(ctx: WorkspaceContext, now = new Date()): Promise<SyncOverviewDto> {
  const ws = ctx.workspace.id;
  const packs = await loadPacks();
  const names = new Map(packs.map((p) => [p.id, p.name]));

  const [browsers, team, listingRows, people, newLastDay, pagesRow, pageGuests, ownRows, activity] = await Promise.all([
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
```

Then in `backend/src/services/extension.ts`:
- delete the function `recentActivity` (from `/** GET /listings/activity: the latest things…` to just before the "Recordings" section);
- put this line in its place: `// GET /listings/activity is services/sync.ts (listingActivityPage), with the Sync page.`
- remove the imports that are now unused: `user` from `../db/schema/index.ts`, `ListingActivityDto` from `../schemas/extension.ts`. tsc names them if you miss one.

In `backend/src/db/schema/extension.ts`, correct the comment on `listingActivity.kind` (it listed kinds that never existed):

```ts
    // started | filled | blocked | published | stopped (saveListing's events), or guests (people brought in)
    kind: text().notNull(),
```

No migration: only a comment changed.

### A3. The endpoints

Create `backend/src/api/endpoints/sync.ts`:

```ts
// backend/src/api/endpoints/sync.ts
/**
 * The Sync page: listings on other platforms, the browsers that do the work,
 * what needs the organiser, and what happened lately (services/sync.ts).
 */
import { syncOverviewSchema } from "../../schemas/sync.ts";
import { defineEndpoint } from "../endpoint.ts";

export const syncOverview = defineEndpoint({
  id: "sync.overview",
  method: "GET",
  path: "/sync",
  summary: "Everything on the Sync page",
  description:
    "This workspace's listings per platform (by status, with the people read back and the last read), your connected browsers, " +
    "the registration pages and the organiser's own forms, what needs attention, which parts of an event each platform's form takes " +
    "(worked out from its site pack), and the latest 20 activity rows.",
  tag: "Listings",
  access: "workspace",
  permission: { listing: ["read"] },
  response: syncOverviewSchema,
});
```

In `backend/src/api/endpoints/index.ts`, import it next to `health` and add it after `listingActivity`:

```ts
import { syncOverview } from "./sync.ts";
// ...
  listingActivity: extension.listingActivity,
  syncOverview,
```

In `backend/src/api/endpoints/extension.ts`, give `listingActivity` the query, a description and the import:

```ts
import { activityQuerySchema } from "../../schemas/sync.ts";
// ...
export const listingActivity = defineEndpoint({
  id: "listings.activity",
  method: "GET",
  path: "/listings/activity",
  summary: "Listing activity in this workspace, newest first",
  description: "20 rows at a time. Pass the last row's id as `before` for older rows; `kind` keeps only listing steps, guests brought in, or problems.",
  tag: "Listings",
  access: "workspace",
  permission: { listing: ["read"] },
  query: activityQuerySchema,
  response: z.array(listingActivitySchema),
});
```

The response is still a plain list, so nothing that used it breaks. The caller knows there may be more when it gets 20 rows, and passes the last row's id as `before`.

The route files (in `frontend/`, because the API runs inside Next.js):

```ts
// frontend/src/app/api/v1/sync/route.ts
/** GET /api/v1/sync */
import { endpoints, handle } from "@iventis/backend/api";
import { syncOverview } from "@iventis/backend/services/sync";

export const GET = handle(endpoints.syncOverview, ({ ctx }) => syncOverview(ctx));
```

```ts
// frontend/src/app/api/v1/listings/activity/route.ts
/** GET /api/v1/listings/activity?before=&kind= */
import { endpoints, handle } from "@iventis/backend/api";
import { listingActivityPage } from "@iventis/backend/services/sync";

export const GET = handle(endpoints.listingActivity, ({ ctx, query }) => listingActivityPage(ctx, query));
```

In `backend/tests/attendees.test.ts` and `backend/tests/extension.test.ts`, the `activity` route used `ext.recentActivity`. Change it to:

```ts
import * as sync from "../src/services/sync.ts";
// ...
  activity: handle(endpoints.listingActivity, ({ ctx, query }) => sync.listingActivityPage(ctx, query)),
```

### A4. Tests

Create `backend/tests/sync.test.ts`:

```ts
// backend/tests/sync.test.ts
/**
 * The Sync page (GET /sync) and the paged activity log (GET /listings/activity):
 * listings per platform, people read back, what needs the organiser, the field
 * map worked out from the site pack, and paging back through activity.
 */
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { endpoints, handle } from "../src/api/index.ts";
import { db } from "../src/db/client.ts";
import { listings } from "../src/db/schema/index.ts";
import * as attendees from "../src/services/attendees.ts";
import * as events from "../src/services/events.ts";
import * as ext from "../src/services/extension.ts";
import { readPackFiles, savePack } from "../src/services/site-packs.ts";
import * as sync from "../src/services/sync.ts";
import { addMember, createWorkspace, request, resetDatabase, signIn, signUp } from "./helpers.ts";

type Route = (r: Request, c: { params: Promise<Record<string, string>> }) => Promise<Response>;

const routes = {
  createEvent: handle(endpoints.createEvent, ({ ctx, body }) => events.createEvent(ctx, body)),
  publish: handle(endpoints.publishEvent, ({ ctx, params }) => events.publishEvent(ctx, params.id)),
  connect: handle(endpoints.connectBrowser, ({ ctx, body }) => ext.connectBrowser(ctx, body)),
  save: handle(endpoints.saveListing, ({ ctx, params, body }) => ext.saveListing(ctx, params.id, params.platform, body)),
  attendees: handle(endpoints.saveAttendees, ({ ctx, params, body }) => attendees.saveAttendees(ctx, params.id, params.platform, body)),
  overview: handle(endpoints.syncOverview, ({ ctx }) => sync.syncOverview(ctx)),
  activity: handle(endpoints.listingActivity, ({ ctx, query }) => sync.listingActivityPage(ctx, query)),
};

type Init = Parameters<typeof request>[1] & { token?: string; path?: string };
const call = (route: Route, params: Record<string, string> = {}, init: Init = {}) => {
  const { token, path = "/x", ...rest } = init;
  const headers = { ...(rest.headers ?? {}), ...(token ? { authorization: `Bearer ${token}` } : {}) };
  return route(request(path, { ...rest, headers }), { params: Promise.resolve(params) });
};
const json = async (res: Response) => ({ status: res.status, body: res.status === 204 ? null : await res.json() });

let organiser: string;
let doorStaff: string;
let token: string;
let live: string;
let failing: string;
let eventbrite: Awaited<ReturnType<typeof readPackFiles>>[number]["pack"];

async function newEvent(title: string) {
  const created = await json(
    await call(routes.createEvent, {}, {
      method: "POST",
      cookie: organiser,
      body: {
        title,
        category: "meetup",
        format: "in_person",
        summary: "An evening of short talks on shipping products in Lagos.",
        description: "Talks, then drinks.",
        startsLocal: "2030-06-01T18:00",
        timezone: "Africa/Lagos",
        venueName: "The Civic Centre",
        city: "Lagos",
        currency: "NGN",
        registrationForm: { phone: false, company: false },
        tickets: [{ name: "Regular", priceMinor: 0, capacity: null }],
      },
    }),
  );
  await call(routes.publish, { id: created.body.id }, { method: "POST", cookie: organiser });
  return created.body.id as string;
}

const save = (eventId: string, body: object) => call(routes.save, { id: eventId, platform: "practice" }, { method: "PUT", token, body }).then(json);
const overview = (auth: Init = { cookie: organiser }) => call(routes.overview, {}, auth).then(json);

beforeAll(async () => {
  await resetDatabase();
  organiser = (await signUp("Ngozi Okafor", "ngozi@example.test")).cookie;
  const workspaceId = await createWorkspace(organiser, "Product Circle", "product-circle");
  const d = await signUp("Tunde Bello", "tunde@example.test");
  await addMember(workspaceId, d.id, "door_staff");
  doorStaff = await signIn("tunde@example.test");
  const files = await readPackFiles();
  await savePack(files.find((f) => f.file === "practice.json")!.pack!);
  eventbrite = files.find((f) => f.file === "eventbrite.json")!.pack;
  token = (await json(await call(routes.connect, {}, { method: "POST", cookie: organiser, body: { label: "Chrome on Windows" } }))).body.token;

  live = await newEvent("Product Circle: Pricing Night");
  failing = await newEvent("Product Circle: Hiring Clinic");
  await save(live, { event: "started", packVersion: "2026-12-22.4" });
  await save(live, { event: "published", packVersion: "2026-12-22.4", url: "http://127.0.0.1:4600/e/200001", externalId: "200001" });
  await save(failing, { event: "started", packVersion: "2026-12-22.4" });
  await save(failing, { event: "stopped", packVersion: "2026-12-22.4" });
});

describe("the overview", () => {
  it("counts listings per platform and says what needs the organiser", async () => {
    const { status, body } = await overview();
    expect(status).toBe(200);
    expect(body.browsers).toEqual([expect.objectContaining({ label: "Chrome on Windows" })]);
    expect(body.teamBrowsers).toBe(1);
    expect(body.totals).toMatchObject({ live: 1, failed: 1, filling: 0, eventsListed: 1, attending: 0 });
    const practice = body.platforms.find((p: { id: string }) => p.id === "practice");
    expect(practice).toMatchObject({ live: 1, failed: 1, readsGuests: true, lastReadAt: null });
    expect(body.issues).toEqual([expect.objectContaining({ kind: "failed", eventId: failing, message: "Stopped before publishing." })]);
    expect(body.pages.published).toBe(2);
  });

  it("asks for guests to be brought in an hour after publishing, and stops asking once they are", async () => {
    await db.update(listings).set({ publishedAt: new Date(Date.now() - 2 * 3_600_000) }).where(eq(listings.eventId, live));
    expect((await overview()).body.issues.map((i: { kind: string }) => i.kind)).toEqual(["failed", "not-read"]);

    const people = [
      { ref: "B1", name: "Amara Eze", email: "amara@example.com", phone: null, ticket: "Regular", orderedAt: null, amountPaid: 0, currency: "NGN", status: "attending", answers: {} },
      { ref: "B2", name: "Kunle Ade", email: "kunle@example.com", phone: null, ticket: "Regular", orderedAt: null, amountPaid: 0, currency: "NGN", status: "cancelled", answers: {} },
    ];
    await call(routes.attendees, { id: live, platform: "practice" }, { method: "POST", token, body: { packVersion: "2026-12-22.4", attendees: people, via: "button" } });

    const { body } = await overview();
    expect(body.issues.map((i: { kind: string }) => i.kind)).toEqual(["failed"]);
    expect(body.totals).toMatchObject({ attending: 1, cancelled: 1, newLastDay: 2 });
    expect(body.platforms.find((p: { id: string }) => p.id === "practice").lastReadAt).not.toBeNull();
  });

  it("says when guests haven't been brought in for days", async () => {
    await db.update(listings).set({ attendeesReadAt: new Date(Date.now() - 4 * 86_400_000) }).where(eq(listings.eventId, live));
    const stale = (await overview()).body.issues.find((i: { kind: string }) => i.kind === "stale");
    expect(stale.message).toBe("Guests from Practice platform were last brought in 4 days ago.");
  });

  it("is for people who can see listings: door staff can't", async () => {
    expect((await overview({ cookie: doorStaff })).status).toBe(403);
  });
});

describe("the field map", () => {
  it("is worked out from the pack's rules", () => {
    expect(sync.fieldSupport(eventbrite!)).toEqual({
      title: "filled",
      when: "filled",
      where: "filled", // the location template and the online/venue clicks
      description: "filled",
      tickets: "filled",
      category: "filled",
      organiser: "filled",
      cover: "none",
      guests: "read",
    });
  });
});

describe("the activity log", () => {
  it("pages back with before, and filters by kind", async () => {
    const all = (await call(routes.activity, {}, { cookie: organiser }).then(json)).body;
    expect(all.map((a: { kind: string }) => a.kind)).toEqual(["guests", "stopped", "started", "published", "started"]);

    const [first, second] = all;
    const older = (await call(routes.activity, {}, { cookie: organiser, path: `/x?before=${first.id}` }).then(json)).body;
    expect(older[0].id).toBe(second.id);
    expect(older).toHaveLength(all.length - 1);

    const issues = (await call(routes.activity, {}, { cookie: organiser, path: "/x?kind=issues" }).then(json)).body;
    expect(issues.map((a: { kind: string }) => a.kind)).toEqual(["stopped"]);
    const guests = (await call(routes.activity, {}, { cookie: organiser, path: "/x?kind=guests" }).then(json)).body;
    expect(guests[0].message).toBe("Brought in from Practice platform: 1 new guest");
  });

  it("gives nothing for an unknown or another workspace's id", async () => {
    expect((await call(routes.activity, {}, { cookie: organiser, path: "/x?before=lac_doesnotexist0000" }).then(json)).body).toEqual([]);
    expect((await call(routes.activity, {}, { cookie: organiser, path: "/x?before=nope" }).then(json)).status).toBe(400);
  });

});
```

How the tests make time pass: they set `publishedAt` or `attendeesReadAt` back with a direct `db.update` instead of waiting. The practice pack's name is "Practice platform", which is why the messages say so.

**Check:** in `backend/`:

```
npx tsc --noEmit -p .
npx vitest run tests/sync.test.ts
npx vitest run
```

You should see 7 tests pass in `sync.test.ts`, and **197** tests in 18 files for the whole backend.

---

## Part B: the extension ("Sync everything now")

The web page can't open tabs on other sites or read them. The extension can. The message travels like this:

```
Sync page  --postMessage {source:"iventis-app", type:"read-all"}-->  connect.js (the extension's script on Iventis pages)
connect.js --chrome.runtime.sendMessage {type:"reads:all"}-->  service worker
service worker: startAllReads()  -> startRead() for each live listing (each opens a background tab; the reader reads it)
connect.js --postMessage {source:"iventis-extension", type:"read-all-started", started, busy, waiting, needsPermission}--> Sync page
```

### B1. `startAllReads` in `extension/src/background/reads.ts`

Add it just above the comment `After a page load with no read going on…` (it uses `sites`, `pack`, `startRead`, `getReads`, `readKey`, `hostPermissions` and `api`, which the file already has):

```ts
// extension/src/background/reads.ts (part)
/** At most this many attendee pages open at once for "Sync everything now". */
export const MAX_READS_AT_ONCE = 5;

export type AllReadsResult = {
  /** Reads started, each in a background tab. */
  started: number;
  /** Already being read. */
  busy: number;
  /** Live listings left for later (more than MAX_READS_AT_ONCE). */
  waiting: number;
  /** Platforms the organiser hasn't allowed Iventis on yet (the permission needs a click inside the extension). */
  needsPermission: string[];
};

/**
 * "Sync everything now" on the web app's Sync page: starts a read of every
 * live listing on every platform that can be read, at most
 * MAX_READS_AT_ONCE at a time. A platform Iventis isn't allowed on is skipped
 * and named (Chrome asks for that permission only from a click inside the
 * extension, not from a web page).
 */
export async function startAllReads(): Promise<AllReadsResult> {
  const result: AllReadsResult = { started: 0, busy: 0, waiting: 0, needsPermission: [] };
  const reads = await getReads();
  for (const site of (await sites()).filter((s) => s.readsGuests)) {
    // Fresh, not cached: the organiser may have just published a listing.
    const live = await api<LiveListing[]>(`/extension/listings?platform=${encodeURIComponent(site.id)}`);
    if (!live.length) continue;
    const p = await pack(site.id);
    const origins = hostPermissions({ ...p, fileHosts: p.attendees?.export?.fileHosts });
    if (!(await chrome.permissions.contains({ origins }))) {
      result.needsPermission.push(p.name);
      continue;
    }
    for (const l of live) {
      if (reads[readKey(l.eventId, p.id)]?.status === "reading") {
        result.busy += 1;
      } else if (result.started >= MAX_READS_AT_ONCE) {
        result.waiting += 1;
      } else {
        await startRead(l.eventId, l.eventTitle, p.id);
        result.started += 1;
      }
    }
  }
  return result;
}

```

Points to understand:
- **Live listings are fetched fresh** (`api`, not the cached `liveListings`): the organiser may have just published one.
- **Permission:** Chrome lets an extension ask for a site permission only from a click **inside the extension** (the side panel). A click on the Iventis web page doesn't count. So a platform the organiser hasn't allowed yet is skipped and named. The page then says "Open the extension once and allow Iventis on …". Normally the permission was already given when the event was listed there.
- **At most 5 tabs at once** (`MAX_READS_AT_ONCE`): an organiser with 30 live listings shouldn't get 30 tabs. The rest are counted as `waiting`; pressing again after the first ones finish does the next ones (those already being read count as `busy` and are skipped).
- Each read is a normal "Bring in guests" read (guide 17): its result shows in the side panel, and Iventis writes a `guests` activity row only when something changed.

### B2. The message type

In `extension/src/shared/messages.ts`, under `panel:open`:

```ts
  /** From the web app's "Sync everything now" (content/connect.ts): bring in guests from every live listing. */
  | { type: "reads:all" }
```

### B3. The service worker

In `extension/src/background/service-worker.ts`, import `startAllReads` from `./reads.ts`. Then add this case just before `case "app:open":`:

```ts
    case "reads:all": {
      // Only the Iventis web app's own pages ("Sync everything now" on the Sync page).
      if (!sender.url || new URL(sender.url).origin !== appOrigin) throw new Error("Not from the Iventis app.");
      if (!(await getConnection())) throw new Error("Connect the extension first.");
      return startAllReads();
    }
```

The origin check matters: any website could otherwise make the extension open attendee pages.

### B4. The bridge on Iventis pages

In `extension/src/content/connect.ts`, before the `connect` branch:

```ts
  if (data.type === "read-all") {
    send({ type: "reads:all" }).then(
      (result) => post({ type: "read-all-started", ...(result as object) }),
      (err) => post({ type: "read-all-failed", message: err instanceof Error ? err.message : "The extension couldn't start." }),
    );
    return;
  }
```

Add a sentence about it to the file's top comment (the file lists every message it passes on).

**Check:** in `extension/`: `npx tsc --noEmit -p .`, `npx vitest run` (30 tests), `npm run build`. Reload the extension at chrome://extensions.

---

## Part C: the web app

### C1. Shared platform marks: `frontend/src/lib/platforms.tsx`

The event page had its own `PLATFORM_ROW` and `timeAgo`. The Sync page needs both, so they move to one file:

```tsx
// frontend/src/lib/platforms.tsx
/**
 * How other event platforms look in the app (the event page's listings,
 * the Sync page), and "5 min ago" times. Platforms not listed here get a
 * plain two-letter mark in their site pack's colour.
 */
import type { ReactNode } from "react";

export type PlatformMark = { name: string; className: string; content: ReactNode };

export const PLATFORM_MARKS: Record<string, PlatformMark> = {
  eventbrite: { name: "Eventbrite", className: "bg-[#F05537] text-xs font-bold", content: "eb" },
  luma: { name: "Luma", className: "bg-forest-950 text-xs font-bold", content: "lu" },
  meetup: { name: "Meetup", className: "bg-[#ED1C40]", content: <i className="fa-brands fa-meetup" /> },
  linkedin: { name: "LinkedIn", className: "bg-[#0A66C2]", content: <i className="fa-brands fa-linkedin-in" /> },
  eventio: { name: "Event.io", className: "bg-[#6D28D9] text-xs font-bold", content: "ei" },
  practice: { name: "Practice platform", className: "bg-[#3B1F8E]", content: <i className="fa-regular fa-flask" /> },
};

/** A platform's mark: its own when we have one, else its first two letters. */
export function platformMark(id: string, name?: string): PlatformMark {
  return PLATFORM_MARKS[id] ?? { name: name ?? id, className: "bg-ink-500 text-xs font-bold", content: id.slice(0, 2) };
}

/** "just now", "5 min ago", "3 h ago", "2 days ago". */
export function timeAgo(iso: string, now = Date.now()): string {
  const min = Math.round((now - Date.parse(iso)) / 60_000);
  if (min < 1) return "just now";
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  return h < 48 ? `${h} h ago` : `${Math.round(h / 24)} days ago`;
}
```

In `frontend/src/app/(app)/events/[id]/page.tsx`:
- delete `PLATFORM_ROW` and `timeAgo`;
- import `{ PLATFORM_MARKS, platformMark, timeAgo }` from `@/lib/platforms`;
- replace `PLATFORM_ROW[p] ?? { … }` with `platformMark(p, listing?.platformName)`;
- replace `PLATFORM_ROW[b.platform]?.name` with `PLATFORM_MARKS[b.platform]?.name`.

### C2. "Is the extension here?" as a hook

In `frontend/src/components/app/extension.tsx`, the ping-and-wait-for-hello code inside `OpenExtension` becomes an exported hook, `useExtensionPresence()`. The Sync page and the sidebar use it too. Also export `postToExtension`, `useExtensionMessages`, `browserLabel` and the `Found` type. `OpenExtension` gets two new props:
- `label` (default "Open the extension"), for "Bring in guests" and "List on Eventbrite";
- `size` (`"sm"` for table rows: 32 px tall, small text).

```tsx
// frontend/src/components/app/extension.tsx (part)

/**
 * Is the extension installed here, and connected? Asks it ("ping") a few
 * times over about 2.5 seconds; it answers "hello". Also shows its
 * "panel-failed" message as a toast.
 */
export function useExtensionPresence(): Found {
  const [found, setFound] = useState<Found>({ state: "looking" });
  const [handler] = useState(() => (data: Record<string, unknown>) => {
    if (data.type === "hello") setFound({ state: "found", ...(data as unknown as Hello) });
    if (data.type === "panel-failed") toast(String(data.message ?? "The extension couldn’t open."));
  });
  useExtensionMessages(handler);

  useEffect(() => {
    let tries = 0;
    const timer = setInterval(() => {
      tries += 1;
      postToExtension({ type: "ping" });
      if (tries >= 6) {
        clearInterval(timer);
        setFound((f) => (f.state === "looking" ? { state: "missing" } : f));
      }
    }, 400);
    postToExtension({ type: "ping" });
    return () => clearInterval(timer);
  }, []);
  return found;
}

/**
 * One button that opens the extension's side panel on this event. The page
 * can't open an extension itself: the extension's script on this page passes
 * the click on, and Chrome opens the panel because the organiser clicked.
 */
export function OpenExtension({
  eventId,
  className = "",
  label = "Open the extension",
  size = "md",
}: {
  eventId: string;
  className?: string;
  label?: string;
  size?: "sm" | "md";
}) {
  const found = useExtensionPresence();

  const base = `inline-flex items-center gap-2 rounded-full font-semibold ${size === "sm" ? "h-8 px-3 text-xs" : "h-10 px-4 text-sm"} ${className}`;
  if (found.state === "found" && found.connected) {
    return (
      <button type="button" onClick={() => postToExtension({ type: "open-panel", eventId })} className={`${base} bg-forest-900 text-white hover:bg-forest-800`}>
        <i className="fa-solid fa-puzzle-piece text-gold-400" />
        {label}
      </button>
    );
  }
  return (
    <Link href="/extension/connect" className={`${base} bg-white text-forest-900 ring-1 ring-forest-900/15 hover:bg-paper`}>
      <i className="fa-solid fa-puzzle-piece" />
      {found.state === "found" ? "Connect the extension" : found.state === "looking" ? "Extension" : "Get the extension"}
    </Link>
  );
}
```

### C3. The Sync page's client parts: `frontend/src/components/app/sync.tsx`

This replaces the old demo components (`ConflictScope`, `Conflict`, `ResolveButton`, `AllClear` and the fake spinning button).

- **`SyncAllButton`**:
  - Without the extension, it's a link to /extension/connect ("Get the extension" or "Connect the extension").
  - With it, a click posts `read-all` and shows what came back under the button (a `role="status"` line, not a toast, because it's too long for 1.8 seconds).
  - When reads started, the page refreshes its server data three times (after 12, 35 and 70 seconds), because a read takes from a few seconds to a minute.
- **`ActivityLog`**:
  - Starts with the 20 rows the server gave.
  - The filter tabs fetch `/listings/activity?kind=`; "Load older activity" fetches with `before=` the last row's id. The button shows only while the last page was full (20 rows).
  - When the page refreshes, new rows replace the list. This uses React's "adjust state while rendering" pattern (compare `initial` with the copy in state), not an effect: the lint rule `react-hooks/set-state-in-effect` forbids setting state inside an effect.
  - Times are formatted in the browser's time zone, so `<time>` has `suppressHydrationWarning` (the server may be in another zone).

```tsx
// frontend/src/components/app/sync.tsx
"use client";

/**
 * The Sync page's moving parts:
 *
 *   <SyncAllButton />   "Sync everything now": asks the extension (window.postMessage
 *                       "read-all", passed on by its script on this page) to bring
 *                       in guests from every live listing, a few tabs at a time
 *                       (extension/src/background/reads.ts startAllReads). Iventis
 *                       can't read the platforms itself: the extension reads them
 *                       with the organiser's own sign-in. The page reloads its
 *                       numbers a little later.
 *   <ActivityLog />     the activity, filtered (All, Listings, Guests, Problems)
 *                       and paged back with "Load older activity"
 *                       (GET /listings/activity?kind=&before=).
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { ListingActivityDto } from "@iventis/backend/schemas/extension";
import { postToExtension, useExtensionMessages, useExtensionPresence } from "@/components/app/extension";
import { ApiError, api } from "@/lib/api";
import { platformMark } from "@/lib/platforms";

type ReadAll = { started: number; busy: number; waiting: number; needsPermission: string[] };

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** What the organiser reads after pressing "Sync everything now". */
function readAllMessage(r: ReadAll): string {
  const parts: string[] = [];
  if (r.started) parts.push(`Bringing in guests from ${plural(r.started, "listing")} in background tabs. The numbers here update when they're in.`);
  else if (r.busy) parts.push("Guests are already being brought in.");
  if (r.waiting) parts.push(`${plural(r.waiting, "more listing")} ${r.waiting === 1 ? "waits" : "wait"}: press again when these finish.`);
  if (r.needsPermission.length) parts.push(`Open the extension once and allow Iventis on ${r.needsPermission.join(" and ")}.`);
  if (!parts.length) parts.push("There are no live listings to bring guests from yet.");
  return parts.join(" ");
}

export function SyncAllButton() {
  const router = useRouter();
  const found = useExtensionPresence();
  const [state, setState] = useState<"idle" | "busy" | "done">("idle");
  const [note, setNote] = useState<string | null>(null);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const [handler] = useState(() => (data: Record<string, unknown>) => {
    if (data.type === "read-all-started") {
      const r = data as unknown as ReadAll;
      setState("done");
      setNote(readAllMessage(r));
      // Reads take from a few seconds to a minute (an export is made, then downloaded).
      if (r.started) for (const ms of [12_000, 35_000, 70_000]) timers.current.push(setTimeout(() => router.refresh(), ms));
    }
    if (data.type === "read-all-failed") {
      setState("idle");
      setNote(String(data.message ?? "The extension couldn’t start."));
    }
  });
  useExtensionMessages(handler);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  const base = "inline-flex items-center justify-center gap-2 rounded-full px-6 py-3 font-semibold transition";
  if (found.state !== "found" || !found.connected) {
    return (
      <Link href="/extension/connect" className={`${base} bg-forest-900 text-white hover:bg-forest-800`}>
        <i className="fa-solid fa-puzzle-piece text-gold-400" />
        {found.state === "found" ? "Connect the extension" : found.state === "looking" ? "Looking for the extension…" : "Get the extension"}
      </Link>
    );
  }
  return (
    <div className="flex max-w-md flex-col items-start gap-2 sm:items-end">
      <button
        type="button"
        data-busy={state === "busy" ? "true" : undefined}
        disabled={state === "busy"}
        onClick={() => {
          setState("busy");
          setNote(null);
          postToExtension({ type: "read-all" });
        }}
        className={`group ${base} bg-forest-900 text-white hover:bg-forest-800 disabled:opacity-70`}
      >
        <i className="fa-regular fa-arrows-rotate text-gold-400 group-data-[busy=true]:animate-spin" />
        <span>{state === "busy" ? "Starting…" : "Sync everything now"}</span>
      </button>
      {note && (
        <p role="status" className="text-sm text-ink-500 sm:text-right">
          {note}
        </p>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// The activity log
// ---------------------------------------------------------------------------

const FILTERS = [
  { value: "all", label: "All" },
  { value: "listing", label: "Listings" },
  { value: "guests", label: "Guests" },
  { value: "issues", label: "Problems" },
] as const;
type Filter = (typeof FILTERS)[number]["value"];

/** Icon and colours per activity kind (services/sync.ts ACTIVITY_KINDS). */
const KIND_LOOK: Record<string, { icon: string; className: string; label: string }> = {
  started: { icon: "fa-regular fa-pen-to-square", className: "bg-paper text-forest-900", label: "Listing started" },
  filled: { icon: "fa-regular fa-wand-magic-sparkles", className: "bg-paper text-forest-900", label: "Form filled" },
  published: { icon: "fa-regular fa-arrow-up-from-bracket", className: "bg-forest-900 text-gold-400", label: "Published" },
  guests: { icon: "fa-regular fa-arrow-down-to-bracket", className: "bg-brand-50 text-brand-600", label: "Guests brought in" },
  blocked: { icon: "fa-regular fa-triangle-exclamation", className: "bg-gold-100 text-gold-700", label: "Form had changed" },
  stopped: { icon: "fa-regular fa-circle-stop", className: "bg-gold-100 text-gold-700", label: "Stopped" },
};
const OTHER = { icon: "fa-regular fa-circle-info", className: "bg-paper text-ink-500", label: "Activity" };

/** "14:05" today, "22 Dec" this year, "22 Dec 2025" before. */
function when(iso: string): string {
  const d = new Date(iso);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" }).format(d);
  return new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", ...(d.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }) }).format(d);
}

export function ActivityLog({ initial, initialBefore, names }: { initial: ListingActivityDto[]; initialBefore: string | null; names: Record<string, string> }) {
  const [filter, setFilter] = useState<Filter>("all");
  const [items, setItems] = useState(initial);
  const [before, setBefore] = useState(initialBefore);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // A refresh of the page (after "Sync everything now") brings new rows: show them when on All.
  const [shown, setShown] = useState(initial);
  if (shown !== initial) {
    setShown(initial);
    if (filter === "all") {
      setItems(initial);
      setBefore(initialBefore);
    }
  }

  async function load(kind: Filter, from: string | null) {
    setBusy(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ kind, ...(from ? { before: from } : {}) });
      const page = await api<ListingActivityDto[]>(`/listings/activity?${qs}`);
      setItems((old) => (from ? [...old, ...page] : page));
      setBefore(page.length === 20 ? page[page.length - 1]!.id : null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Couldn’t load the activity. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mt-10 rounded-[28px] bg-white p-6 ring-1 ring-forest-900/10 sm:p-8">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h2 className="text-xl font-bold text-forest-900">Sync log</h2>
          <p className="text-sm text-ink-500">Everything the extension did on your platforms, newest first.</p>
        </div>
        <div role="tablist" aria-label="Filter the log" className="iv-noscroll -mx-6 flex gap-1 overflow-x-auto px-6 text-sm font-semibold sm:mx-0 sm:px-0">
          {FILTERS.map((f) => (
            <button
              key={f.value}
              type="button"
              role="tab"
              aria-selected={filter === f.value}
              onClick={() => {
                if (f.value === filter) return;
                setFilter(f.value);
                void load(f.value, null);
              }}
              className="shrink-0 rounded-full px-4 py-2 text-ink-500 transition aria-selected:bg-forest-900 aria-selected:text-white"
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>
      {items.length === 0 ? (
        <p className="mt-6 rounded-2xl bg-paper p-6 text-sm text-ink-500">
          {busy
            ? "Loading…"
            : filter === "all"
              ? "Nothing yet. When you list an event with the extension, or bring guests in, it shows here."
              : "Nothing of this kind yet."}
        </p>
      ) : (
        <ol className="mt-6 divide-y divide-ink-100" aria-busy={busy}>
          {items.map((a) => {
            const look = KIND_LOOK[a.kind] ?? OTHER;
            return (
              <li key={a.id} className="flex items-start gap-4 py-4">
                <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${look.className}`} aria-label={look.label}>
                  <i className={look.icon} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm text-forest-900">{a.message}</p>
                  <p className="text-xs text-ink-500">
                    <Link href={`/events/${a.eventId}`} className="hover:text-forest-900 hover:underline">
                      {a.eventTitle}
                    </Link>
                    {" · "}
                    {names[a.platform] ?? platformMark(a.platform).name}
                    {a.actor ? ` · ${a.actor}` : ""}
                  </p>
                </div>
                <time dateTime={a.at} suppressHydrationWarning className="shrink-0 text-xs text-ink-500">
                  {when(a.at)}
                </time>
              </li>
            );
          })}
        </ol>
      )}
      {error && (
        <p role="alert" className="mt-3 text-sm text-[#B42318]">
          {error}
        </p>
      )}
      {before && (
        <button
          type="button"
          disabled={busy}
          onClick={() => void load(filter, before)}
          className="mt-2 w-full rounded-full py-3 text-sm font-semibold text-forest-900 ring-1 ring-forest-900/10 hover:ring-forest-900/30 disabled:opacity-60"
        >
          {busy ? "Loading…" : "Load older activity"}
        </button>
      )}
    </section>
  );
}
```

### C4. The page: `frontend/src/app/(app)/sync/page.tsx`

A server component:
- The header and the button render at once.
- Everything else waits for `requireWorkspace()` and `syncOverview(ctx)` inside `<Suspense>`, as every app page does with cacheComponents (see `lib/workspace.ts`).
- The sections are small functions in the same file: `Hero`, `NeedsAttention`, `Connections`, `FieldMap`, then the `ActivityLog` from C3.

Things to notice:
- **Needs your attention** is not shown at all when there's nothing; the hero then says "Nothing needs you".
- **Coming next** lists Event.io, Luma and Meetup only while they have no published pack. Once a pack is published, the platform gets its own card automatically.
- The old mock had "Pull registrations" and "Push listing updates" switches and "Connect" buttons. They are gone: nothing behind them existed. Listing happens per event, from the extension.

```tsx
// frontend/src/app/(app)/sync/page.tsx
import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { Suspense } from "react";
import { FIELD_GROUPS, type FieldGroup, type FieldSupport, type SyncIssueDto, type SyncOverviewDto } from "@iventis/backend/schemas/sync";
import { syncOverview } from "@iventis/backend/services/sync";
import hallCrowdImg from "@/assets/images/hall-crowd.jpg";
import { OpenExtension } from "@/components/app/extension";
import { ActivityLog, SyncAllButton } from "@/components/app/sync";
import { platformMark, timeAgo } from "@/lib/platforms";
import { requireWorkspace } from "@/lib/workspace";

export const metadata: Metadata = {
  title: { absolute: "Platform sync · Iventis" },
};

/**
 * The Sync page: this workspace's listings on other platforms, as the
 * extension reported them (services/sync.ts). Iventis is the source of truth;
 * the extension, in the organiser's own browser, lists events on the
 * platforms and brings their guests back.
 */
export default function SyncPage() {
  return (
    <main className="px-4 py-8 sm:px-6 lg:px-8 lg:py-10">
      <div className="mx-auto max-w-[1320px]">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="text-[32px] font-bold leading-tight tracking-tight text-forest-900 sm:text-4xl">Platform sync</h1>
            <p className="mt-1 text-ink-500">Iventis is the source of truth. Events go out to every platform, and guests come back in.</p>
          </div>
          <SyncAllButton />
        </div>
        <Suspense fallback={<div aria-hidden="true" className="mt-8 h-[300px] animate-pulse rounded-[32px] bg-forest-950/10" />}>
          <SyncBody />
        </Suspense>
      </div>
    </main>
  );
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

async function SyncBody() {
  const ctx = await requireWorkspace();
  const data = await syncOverview(ctx);
  const names = Object.fromEntries(data.platforms.map((p) => [p.id, p.name]));
  return (
    <>
      <Hero data={data} />
      <NeedsAttention issues={data.issues} />
      <Connections data={data} />
      <FieldMap platforms={data.platforms} />
      <ActivityLog initial={data.activity} initialBefore={data.activityBefore} names={names} />
    </>
  );
}

// ---------------------------------------------------------------------------
// Hero: where things stand
// ---------------------------------------------------------------------------

function Hero({ data }: { data: SyncOverviewDto }) {
  const { totals, issues, browsers } = data;
  const onPlatforms = data.platforms.filter((p) => p.live > 0).length;
  const headline =
    totals.live === 0
      ? "Nothing listed on other platforms yet"
      : `${plural(totals.live, "listing")} live on ${plural(onPlatforms, "platform")}`;
  const browser = browsers[0];
  return (
    <section className="relative isolate mt-8 overflow-hidden rounded-[32px] bg-forest-900 p-6 text-white sm:p-8">
      <Image preload src={hallCrowdImg} alt="" className="absolute inset-0 -z-20 h-full w-full object-cover opacity-20" sizes="100vw" />
      <div aria-hidden="true" className="absolute inset-0 -z-10 bg-gradient-to-r from-forest-950 via-forest-900/95 to-forest-900/70" />
      <div className="grid gap-8 lg:grid-cols-[1.2fr_2fr] lg:items-center">
        <div>
          {issues.length ? (
            <span className="inline-flex items-center gap-2 rounded-full bg-gold-400/15 px-3 py-1 text-xs font-semibold text-gold-300 ring-1 ring-gold-400/30">
              <i className="fa-regular fa-triangle-exclamation" />
              {issues.length === 1 ? "1 thing needs you" : `${issues.length} things need you`}
            </span>
          ) : (
            <span className="inline-flex items-center gap-2 rounded-full bg-brand-400/15 px-3 py-1 text-xs font-semibold text-brand-200 ring-1 ring-brand-300/30">
              <i className="fa-solid fa-circle-check" />
              Nothing needs you
            </span>
          )}
          <p className="mt-4 font-display text-3xl font-bold leading-tight sm:text-4xl">{headline}</p>
          <p className="mt-2 text-sm text-white/60">
            {totals.eventsListed ? `${plural(totals.eventsListed, "event")} listed` : "List an event from its page with the extension"}
            {totals.filling ? ` · ${totals.filling} being filled` : ""}
          </p>
          <p className="mt-4 flex items-center gap-2 text-sm text-white/70">
            {browser ? (
              <>
                <span className="iv-ping relative h-2 w-2 rounded-full bg-brand-300" />
                Extension connected in {browser.label}
                {browser.lastUsedAt ? ` · used ${timeAgo(browser.lastUsedAt)}` : ""}
                {browsers.length > 1 ? ` · +${browsers.length - 1} more` : ""}
              </>
            ) : (
              <>
                <span className="h-2 w-2 rounded-full bg-white/40" />
                No browser connected.{" "}
                <Link href="/extension/connect" className="font-semibold text-gold-300 hover:text-gold-200">
                  Connect one
                </Link>
              </>
            )}
          </p>
        </div>
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Stat label="Live" value={totals.live} unit={totals.live === 1 ? "listing" : "listings"} />
          <Stat label="Guests from platforms" value={totals.attending} unit="attending" />
          <Stat label="Brought in" value={totals.newLastDay} unit="in the last 24 hours" />
          <Stat label="Cancellations" value={totals.cancelled} unit="followed" />
        </dl>
      </div>
    </section>
  );
}

function Stat({ label, value, unit }: { label: string; value: number; unit: string }) {
  return (
    <div className="rounded-2xl bg-white/[.07] p-4 ring-1 ring-white/10">
      <dt className="text-xs text-white/55">{label}</dt>
      <dd className="mt-2 font-display text-3xl font-bold">{value.toLocaleString("en")}</dd>
      <dd className="text-xs text-white/45">{unit}</dd>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Needs your attention
// ---------------------------------------------------------------------------

const ISSUE_LOOK: Record<SyncIssueDto["kind"], { title: string; icon: string }> = {
  failed: { title: "Not listed", icon: "fa-regular fa-circle-exclamation" },
  unfinished: { title: "Filled, not published", icon: "fa-regular fa-hourglass-half" },
  "to-check": { title: "Boxes to check", icon: "fa-regular fa-list-check" },
  "not-read": { title: "Guests not brought in", icon: "fa-regular fa-arrow-down-to-bracket" },
  stale: { title: "Guests not brought in lately", icon: "fa-regular fa-clock-rotate-left" },
  "own-error": { title: "Your own form", icon: "fa-regular fa-globe" },
};

function NeedsAttention({ issues }: { issues: SyncIssueDto[] }) {
  if (!issues.length) return null;
  return (
    <section className="mt-8">
      <h2 className="text-xl font-bold text-forest-900">Needs your attention</h2>
      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        {issues.map((i) => {
          const look = ISSUE_LOOK[i.kind];
          const mark = i.platform === "own_form" ? null : platformMark(i.platform, i.platformName);
          return (
            <article key={`${i.kind}-${i.eventId}-${i.platform}`} className="flex flex-col rounded-[28px] bg-white p-6 ring-1 ring-gold-300">
              <div className="flex items-start gap-4">
                {mark ? (
                  <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl text-white ${mark.className}`}>{mark.content}</span>
                ) : (
                  <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-gold-400 text-forest-950">
                    <i className="fa-regular fa-globe" />
                  </span>
                )}
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-bold uppercase tracking-wider text-gold-700">
                    <i className={`${look.icon} mr-1`} />
                    {look.title} · {i.platformName}
                  </p>
                  <h3 className="mt-1 font-display text-lg font-bold text-forest-900">{i.eventTitle}</h3>
                  <p className="mt-1 text-sm text-ink-500">{i.message}</p>
                </div>
              </div>
              <div className="mt-5 flex flex-wrap items-center gap-2">
                {i.kind === "own-error" ? (
                  <Link href={`/events/${i.eventId}#own-forms`} className="inline-flex h-10 items-center gap-2 rounded-full bg-forest-900 px-4 text-sm font-semibold text-white hover:bg-forest-800">
                    Open the event
                  </Link>
                ) : (
                  <OpenExtension eventId={i.eventId} label={i.kind === "not-read" || i.kind === "stale" ? "Bring in guests" : "Open the extension"} />
                )}
                {i.url && i.platform !== "own_form" && (
                  <a href={i.url} target="_blank" rel="noopener noreferrer" className="inline-flex h-10 items-center gap-2 rounded-full px-4 text-sm font-semibold text-forest-900 ring-1 ring-forest-900/15 hover:ring-forest-900/40">
                    See it on {i.platformName}
                    <i className="fa-regular fa-arrow-up-right-from-square text-xs" />
                  </a>
                )}
                {i.kind !== "own-error" && (
                  <Link href={`/events/${i.eventId}`} className="rounded-full px-3 py-2.5 text-sm font-medium text-ink-500 hover:text-forest-900">
                    Event page
                  </Link>
                )}
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Connections: one card per platform, your pages, your own forms, what's next
// ---------------------------------------------------------------------------

/** Platforms being recorded next (the owner provides the accounts; D-62, PLAN.md Phase 2). */
const COMING = [
  { id: "eventio", name: "Event.io" },
  { id: "luma", name: "Luma" },
  { id: "meetup", name: "Meetup" },
];

function Connections({ data }: { data: SyncOverviewDto }) {
  const coming = COMING.filter((c) => !data.platforms.some((p) => p.id === c.id));
  return (
    <section className="mt-10">
      <h2 className="text-xl font-bold text-forest-900">Where your events go</h2>
      <p className="text-sm text-ink-500">Each platform is filled and read by the extension, with your own sign-in there.</p>
      <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {data.platforms.map((p) => {
          const mark = platformMark(p.id, p.name);
          const listed = p.live + p.filling + p.failed;
          return (
            <article key={p.id} className="flex flex-col rounded-[28px] bg-white p-6 ring-1 ring-forest-900/10">
              <div className="flex items-center gap-3">
                <span className={`grid h-12 w-12 place-items-center rounded-2xl text-white ${mark.className}`}>{mark.content}</span>
                <div className="min-w-0 flex-1">
                  <h3 className="font-display text-lg font-bold text-forest-900">{p.name}</h3>
                  <p className="truncate text-xs text-ink-500">{p.readsGuests ? "Lists events and brings guests back" : "Lists events"}</p>
                </div>
                {p.live > 0 ? (
                  <span className="flex items-center gap-1 rounded-full bg-brand-50 px-2.5 py-1 text-xs font-semibold text-brand-700">
                    <i className="fa-solid fa-circle-check" />
                    In use
                  </span>
                ) : (
                  <span className="rounded-full bg-paper px-2.5 py-1 text-xs font-semibold text-ink-500">Ready</span>
                )}
              </div>
              <dl className="mt-5 grid grid-cols-3 gap-2 text-center">
                <Mini label={p.live === 1 ? "live listing" : "live listings"} value={String(p.live)} />
                <Mini label="attending" value={p.readsGuests ? p.attending.toLocaleString("en") : "–"} />
                <Mini label="last read" value={p.lastReadAt ? shortAgo(p.lastReadAt) : "–"} />
              </dl>
              <p className="mt-4 text-sm text-ink-500">
                {listed === 0
                  ? `Open an event and choose ${p.name} in the extension.`
                  : [p.filling ? `${p.filling} being filled` : null, p.failed ? `${p.failed} not finished` : null, p.cancelled ? `${p.cancelled} cancelled there` : null]
                      .filter(Boolean)
                      .join(" · ") || "Everything listed here is live."}
              </p>
            </article>
          );
        })}
        {/* Iventis's own pages */}
        <article className="flex flex-col rounded-[28px] bg-forest-900 p-6 text-white">
          <div className="flex items-center gap-3">
            <span className="grid h-12 w-12 place-items-center rounded-2xl bg-gold-400 text-xl text-forest-950">
              <i className="fa-regular fa-globe" />
            </span>
            <div className="min-w-0 flex-1">
              <h3 className="font-display text-lg font-bold">Your registration pages</h3>
              <p className="truncate text-xs text-white/55">Hosted by Iventis</p>
            </div>
          </div>
          <dl className="mt-5 grid grid-cols-2 gap-2 text-center">
            <div className="rounded-xl bg-white/[.07] py-2.5">
              <dd className="font-display text-xl font-bold">{data.pages.published}</dd>
              <dt className="text-[11px] text-white/55">{data.pages.published === 1 ? "page" : "pages"}</dt>
            </div>
            <div className="rounded-xl bg-white/[.07] py-2.5">
              <dd className="font-display text-xl font-bold">{data.pages.registered.toLocaleString("en")}</dd>
              <dt className="text-[11px] text-white/55">signed up</dt>
            </div>
          </dl>
          <p className="mt-5 text-sm text-white/65">Built into Iventis, so it&apos;s always in sync. No extension needed.</p>
          <div className="mt-auto flex items-center justify-between border-t border-dashed border-white/15 pt-4 [margin-top:1.25rem]">
            <span className="text-xs text-white/55">Source of truth</span>
            <Link href="/pages" className="text-sm font-semibold text-gold-300 hover:text-gold-200">
              Manage pages
            </Link>
          </div>
        </article>
        {/* The organiser's own websites and forms (D-73) */}
        <article className="flex flex-col rounded-[28px] bg-white p-6 ring-1 ring-forest-900/10">
          <div className="flex items-center gap-3">
            <span className="grid h-12 w-12 place-items-center rounded-2xl bg-paper text-xl text-forest-900">
              <i className="fa-regular fa-file-lines" />
            </span>
            <div className="min-w-0 flex-1">
              <h3 className="font-display text-lg font-bold text-forest-900">Your own website or form</h3>
              <p className="truncate text-xs text-ink-500">Registrations you already take elsewhere</p>
            </div>
          </div>
          <dl className="mt-5 grid grid-cols-3 gap-2 text-center">
            <Mini label={data.own.sources === 1 ? "source" : "sources"} value={String(data.own.sources)} />
            <Mini label="attending" value={data.own.attending.toLocaleString("en")} />
            <Mini label="last in" value={data.own.lastReceivedAt ? shortAgo(data.own.lastReceivedAt) : "–"} />
          </dl>
          <p className="mt-4 text-sm text-ink-500">
            {data.own.sources ? "Added per event, under “Registrations you take elsewhere”." : "Open an event and use “Registrations you take elsewhere” to bring them in."}
          </p>
        </article>
        {coming.length > 0 && (
          <article className="flex flex-col rounded-[28px] border-2 border-dashed border-forest-900/15 p-6">
            <h3 className="font-display text-lg font-bold text-forest-900">Coming next</h3>
            <p className="text-sm text-ink-500">More platforms, added without an app update.</p>
            <ul className="mt-4 space-y-2">
              {coming.map((c) => {
                const mark = platformMark(c.id, c.name);
                return (
                  <li key={c.id} className="flex items-center gap-3 rounded-2xl bg-white p-3 ring-1 ring-forest-900/10">
                    <span className={`grid h-9 w-9 place-items-center rounded-xl text-white ${mark.className}`}>{mark.content}</span>
                    <span className="flex-1 text-sm font-medium text-forest-900">{c.name}</span>
                    <span className="rounded-full bg-paper px-3 py-1.5 text-xs font-medium text-ink-500">Soon</span>
                  </li>
                );
              })}
            </ul>
          </article>
        )}
      </div>
    </section>
  );
}

function Mini({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-paper py-2.5">
      <dd className="font-display text-xl font-bold text-forest-900">{value}</dd>
      <dt className="text-[11px] text-ink-500">{label}</dt>
    </div>
  );
}

/** "5m", "3h", "2d": short enough for a stat tile. */
function shortAgo(iso: string): string {
  const min = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60_000));
  if (min < 1) return "now";
  if (min < 60) return `${min}m`;
  const h = Math.round(min / 60);
  return h < 48 ? `${h}h` : `${Math.round(h / 24)}d`;
}

// ---------------------------------------------------------------------------
// How your details map (from each platform's site pack)
// ---------------------------------------------------------------------------

const SUPPORT_LOOK: Record<FieldSupport, { icon: string; label: string }> = {
  filled: { icon: "fa-regular fa-arrow-up text-forest-900", label: "Filled in by the extension" },
  read: { icon: "fa-regular fa-arrow-down text-brand-600", label: "Brought back to Iventis" },
  none: { icon: "fa-regular fa-minus text-ink-300", label: "Not yet" },
};

function FieldMap({ platforms }: { platforms: SyncOverviewDto["platforms"] }) {
  if (!platforms.length) return null;
  return (
    <section className="mt-10 rounded-[28px] bg-white p-6 ring-1 ring-forest-900/10 sm:p-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-forest-900">How your details map</h2>
          <p className="text-sm text-ink-500">What each platform receives from one Iventis event, and what comes back.</p>
        </div>
        <p className="flex flex-wrap gap-4 text-xs text-ink-500">
          {(Object.keys(SUPPORT_LOOK) as FieldSupport[]).map((k) => (
            <span key={k}>
              <i className={`${SUPPORT_LOOK[k].icon} mr-1`} />
              {SUPPORT_LOOK[k].label}
            </span>
          ))}
        </p>
      </div>
      <div className="iv-scroll -mx-6 mt-6 overflow-x-auto px-6 sm:mx-0 sm:px-0">
        <table className="w-full min-w-[520px] text-left text-sm">
          <thead className="text-xs uppercase tracking-wider text-ink-500">
            <tr className="border-b border-ink-100">
              <th className="py-3 pr-4 font-medium">Iventis</th>
              {platforms.map((p) => (
                <th key={p.id} className="px-3 py-3 text-center font-medium">
                  {p.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-ink-100 text-forest-900">
            {(Object.keys(FIELD_GROUPS) as FieldGroup[]).map((g) => (
              <tr key={g}>
                <td className="py-3 pr-4 font-medium">{FIELD_GROUPS[g]}</td>
                {platforms.map((p) => {
                  const look = SUPPORT_LOOK[p.fields[g]];
                  return (
                    <td key={p.id} className="text-center">
                      <i className={look.icon} aria-label={look.label} title={look.label} />
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
```

### C5. The sidebar card: `frontend/src/components/app/AppShell.tsx`

- Remove `badge: "4"` from the Platform sync link.
- Replace the whole `{/* extension status */}` block with `<ExtensionCard onNavigate={() => setOpen(false)} />`.
- Add the `ExtensionCard` component at the end of the file, and import `browserLabel` and `useExtensionPresence` from `@/components/app/extension`.

```tsx
// frontend/src/components/app/AppShell.tsx (part)

/**
 * The sidebar's extension card. Asks the extension in this browser whether
 * it's installed and connected (components/app/extension.tsx); leads to the
 * Sync page when it is, and to /extension/connect when it isn't.
 */
function ExtensionCard({ onNavigate }: { onNavigate: () => void }) {
  const found = useExtensionPresence();
  const connected = found.state === "found" && found.connected;
  const title = connected ? "Extension connected" : found.state === "found" ? "Connect the extension" : found.state === "looking" ? "Extension" : "Get the extension";
  const line = connected
    ? `${browserLabel()} · v${found.version}`
    : found.state === "looking"
      ? "Checking this browser…"
      : "List events on other platforms and bring their guests back.";
  return (
    <Link href={connected ? "/sync" : "/extension/connect"} onClick={onNavigate} className="relative mx-4 mb-3 mt-4 block overflow-hidden rounded-2xl">
      <Image src={confettiImg} alt="" className="absolute inset-0 h-full w-full object-cover opacity-40" sizes="240px" />
      <div className="relative bg-gradient-to-t from-forest-950/90 to-forest-950/40 p-4">
        <p className="font-display font-bold leading-tight">{title}</p>
        <p className="mt-1 text-xs text-white/60">{line}</p>
        {connected ? (
          <div className="mt-3 flex items-center gap-1.5 text-xs font-medium text-brand-300">
            <span className="iv-ping relative h-2 w-2 rounded-full bg-brand-300" />
            Live
          </div>
        ) : found.state !== "looking" ? (
          <div className="mt-3 flex items-center gap-1.5 text-xs font-semibold text-gold-300">
            {found.state === "found" ? "Connect" : "Install"}
            <i className="fa-regular fa-arrow-right" />
          </div>
        ) : null}
      </div>
    </Link>
  );
}
```

It asks the extension **in this browser** (the server can't know which browser you're in). It links to the Sync page when connected, and to /extension/connect otherwise.

### C6. "List on …" on the event page

In `frontend/src/app/(app)/events/[id]/page.tsx`:

1. Import `listSites` with `eventListings` from `@iventis/backend/services/extension`.
2. After the `Promise.all` in `EventDetail`:
   ```ts
   // Platforms the extension can list on (published site packs)
   const listable = new Set((await listSites()).map((s) => s.id));
   ```
3. Add `list: roleCan(roles, { listing: ["write"] })` to `can`. In `DetailProps`, `can` gains `list: boolean`, and there's a new prop `listable: Set<string>`. Pass `listable={listable}` and take it in `Detail`. A `Set` can be passed here because `Detail` is a server component in the same file. It couldn't be passed to a client component.
4. In the listings table's last cell:
   ```tsx
   {!listing && can.list && listable.has(p) && <OpenExtension eventId={e.id} size="sm" label={`List on ${row.name}`} />}
   ```
   A platform the organiser ticked but that has no pack yet (Luma, say) shows no button. It still says "Not listed yet".

**Check:** in `frontend/`: `npx tsc --noEmit -p .` and `npm run lint` show nothing; `npx next build` succeeds.

---

## Part D: try it

1. Stop the running app, then `npx next build` and `npx next start -p 3000` in `frontend/`. A running build doesn't pick up new code.
2. Reload the extension at chrome://extensions.
3. Open http://localhost:3000/sync, signed in as the demo organiser. You should see:
   - the hero with the real counts and "Extension connected in Chrome on Windows · used … ago";
   - a card for Practice platform ("In use", its live listing, attending, last read) and for Eventbrite ("Ready");
   - your registration pages and your own forms with real numbers;
   - "Coming next" with Event.io, Luma, Meetup;
   - the field map: Eventbrite ticks Organiser, the practice platform doesn't; Cover picture is "Not yet" for both; Guests brought back is an arrow down for both;
   - the log with the guests brought in earlier. Click **Guests**, then **Problems** ("Nothing of this kind yet." when there are none).
4. The sidebar card says "Extension connected · Chrome on Windows · v0.1.0 · Live". With the extension turned off it says "Get the extension".
5. Press **Sync everything now**. The line under it says "Bringing in guests from 1 listing in background tabs…". A background tab opens on the practice platform's attendee page and closes.
   - If the practice server was restarted since the event was listed, it no longer knows the event (it keeps events in memory). The side panel then shows "This isn't Practice platform's attendee list for the event…". This is correct: list the event on the practice platform again first.
6. Open an event that has Eventbrite ticked but no Eventbrite listing (`/events/design-meetup-14`). The Eventbrite row has **List on Eventbrite**; it opens the side panel on that event.

## Troubleshooting

| You see | Why | Fix |
|---|---|---|
| The Sync page still shows the old mock numbers | the running app is an old build | rebuild and restart (Part D, step 1) |
| "Sync everything now" stays "Starting…" | the extension was reloaded and this tab still has the old script | reload the page |
| "Open the extension once and allow Iventis on Eventbrite" | the site permission was never given (it needs a click inside the extension) | open the side panel, press Bring in guests once on an Eventbrite listing |
| A platform card has no field-map ticks | its pack is gone (retired) but listings remain | expected; publish the pack again or ignore |
| `400` from /listings/activity?before=… | `before` isn't an activity id (`lac_…`) | pass the last row's `id` |
| Lint: "Avoid calling setState() directly within an effect" | updating the log in a `useEffect` | use the render-time comparison in `ActivityLog` |

## Checklist

- [ ] `schemas/sync.ts`, `services/sync.ts`, `endpoints/sync.ts` and the two routes exist; `recentActivity` is gone
- [ ] `tests/sync.test.ts` passes; the whole backend passes (197)
- [ ] the extension has `startAllReads`, `reads:all` and the `read-all` bridge; 30 tests pass; it builds
- [ ] `lib/platforms.tsx` is used by the event page and the Sync page
- [ ] the Sync page, the sidebar card and the "List on …" buttons show real data
- [ ] tsc, lint and `next build` are clean in `frontend/`
