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
const checkOutcomeSchema = z.enum(["same", "minor", "major", "not-recognised"]);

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
  /**
   * The latest nightly check of the platform's form (extension/scripts/check-packs.ts);
   * null until it has been checked. outcome is the worst step:
   *   same            every step took the sample event
   *   minor           a box was missing or refused; the extension still fills the rest
   *   major           a box changed: the extension won't fill that step until Iventis updates it
   *   not-recognised  a step looks different: the extension won't recognise it
   */
  check: z
    .object({
      at: iso,
      outcome: checkOutcomeSchema,
      changed: z.array(z.object({ page: z.string(), name: z.string(), outcome: checkOutcomeSchema, summary: z.string(), since: iso })),
    })
    .nullable(),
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

