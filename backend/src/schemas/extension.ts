/**
 * Request and response shapes for the browser extension and listings (Phase 2).
 * The site pack, listing source, fill report and recording formats themselves
 * live in the shared package @iventis/site-pack, so the extension uses the
 * exact same definitions.
 */
import { attendeeRecordSchema, fillReportSchema, listingSourceSchema, recordingSchema } from "@iventis/site-pack";
import { z } from "zod";

const iso = z.string().describe("ISO 8601 date-time (UTC)");

// --- Connected browsers (extension tokens) ---------------------------------

export const connectBrowserSchema = z
  .object({
    label: z.string().trim().min(1).max(80).describe('Which browser, e.g. "Chrome on Windows"'),
  })
  .strict();
export type ConnectBrowserInput = z.infer<typeof connectBrowserSchema>;

export const browserSchema = z.object({
  id: z.string(),
  label: z.string(),
  connectedAt: iso,
  lastUsedAt: iso.nullable(),
});
export type BrowserDto = z.infer<typeof browserSchema>;

export const connectedBrowserSchema = browserSchema.extend({
  token: z.string().describe("Shown once. The extension keeps it; Iventis keeps only its hash."),
  workspace: z.object({ id: z.string(), name: z.string(), slug: z.string() }),
});
export type ConnectedBrowserDto = z.infer<typeof connectedBrowserSchema>;

export const browserParamsSchema = z.object({ id: z.string().min(1).max(40) });

// --- What the extension asks first ------------------------------------------

export const extensionMeSchema = z.object({
  user: z.object({ id: z.string(), name: z.string(), email: z.string(), image: z.string().nullable() }),
  workspace: z.object({ id: z.string(), name: z.string(), slug: z.string(), logo: z.string().nullable() }),
  /** Whether this person may create listings (door staff can't). */
  canList: z.boolean(),
  /** The web app's address, for "Open in Iventis" links. */
  appUrl: z.string(),
});
export type ExtensionMeDto = z.infer<typeof extensionMeSchema>;

// --- Site packs --------------------------------------------------------------

export const siteSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  version: z.string(),
  hosts: z.array(z.string()),
  startUrl: z.string(),
  color: z.string().optional(),
  tips: z.array(z.string()).optional(),
  internal: z.boolean(),
  /** The platform's attendee list can be read back ("Bring in guests"). */
  readsGuests: z.boolean(),
  /** Other hosts the extension needs for reading guests (where the platform keeps export files). */
  fileHosts: z.array(z.string()),
});
export type SiteSummaryDto = z.infer<typeof siteSummarySchema>;

export const siteParamsSchema = z.object({ id: z.string().regex(/^[a-z0-9][a-z0-9-]{1,39}$/) });

/** The full pack. Checked against @iventis/site-pack's schema when it is loaded, so returned as-is here. */
export const sitePackResponseSchema = z.record(z.string(), z.unknown());

// --- Listings ----------------------------------------------------------------

export const LISTING_STATUSES = ["filling", "live", "failed"] as const;

/** The people read back from one listing, as the platform last showed them. */
export const listingGuestsSchema = z.object({
  attending: z.number(),
  cancelled: z.number(),
  refunded: z.number(),
  /** What attending guests paid on the platform, in the smallest unit of `currency`. */
  paidMinor: z.number(),
  currency: z.string().nullable(),
  /** When the extension last read the platform's attendee list; null = never. */
  readAt: iso.nullable(),
});
export type ListingGuestsDto = z.infer<typeof listingGuestsSchema>;

export const listingSchema = z.object({
  id: z.string(),
  eventId: z.string(),
  platform: z.string(),
  platformName: z.string(),
  status: z.enum(LISTING_STATUSES),
  url: z.string().nullable(),
  externalId: z.string().nullable(),
  packVersion: z.string().nullable(),
  /** Boxes the organiser should look at, from the last page filled. */
  toCheck: z.number(),
  lastReport: fillReportSchema.nullable(),
  lastError: z.string().nullable(),
  publishedAt: iso.nullable(),
  updatedAt: iso,
  guests: listingGuestsSchema,
});
export type ListingDto = z.infer<typeof listingSchema>;

export const listingParamsSchema = z.object({
  id: z.string().min(1).max(200),
  platform: siteParamsSchema.shape.id,
});

/** What the extension reports about one listing. */
export const saveListingSchema = z
  .object({
    /**
     * started:   the platform's form was opened (status becomes "filling")
     * filled:    a page was filled; send its report
     * blocked:   a page had changed too much to fill (drift); send its report
     * published: the platform shows the event as published; send url and/or externalId
     * stopped:   the organiser stopped before publishing
     */
    event: z.enum(["started", "filled", "blocked", "published", "stopped"]),
    packVersion: z.string().max(40),
    report: fillReportSchema.optional(),
    url: z
      .string()
      .url()
      .max(2000)
      .refine((u) => /^https?:\/\//.test(u), "Use an http(s) address.")
      .optional(),
    externalId: z.string().trim().min(1).max(200).optional(),
  })
  .strict()
  .refine((b) => !["filled", "blocked"].includes(b.event) || b.report, { message: "Send the fill report.", path: ["report"] })
  .refine((b) => b.event !== "published" || b.url || b.externalId, { message: "Send the listing's url or id.", path: ["url"] });
export type SaveListingInput = z.infer<typeof saveListingSchema>;

export const extensionEventSchema = z.object({
  id: z.string(),
  title: z.string(),
  status: z.string(),
  phase: z.string(),
  startsAt: iso.nullable(),
  timezone: z.string(),
  venue: z.string().nullable(),
  /** Platforms the organiser ticked in the builder ("List on"). */
  platforms: z.array(z.string()),
  listings: z.array(listingSchema.pick({ platform: true, status: true, url: true, toCheck: true, externalId: true, guests: true })),
  /** Why it can't be listed yet (drafts missing a date, ...), or null. */
  notReady: z.string().nullable(),
});
export type ExtensionEventDto = z.infer<typeof extensionEventSchema>;

export const listingSourceQuerySchema = z.object({ platform: siteParamsSchema.shape.id });

export const listingActivitySchema = z.object({
  id: z.string(),
  eventId: z.string(),
  eventTitle: z.string(),
  platform: z.string(),
  kind: z.string(),
  message: z.string(),
  actor: z.string().nullable(),
  at: iso,
});
export type ListingActivityDto = z.infer<typeof listingActivitySchema>;

// --- Reading guests back (two-way, D-72) ---------------------------------------

/** At most this many attendees per request; the extension sends bigger lists in parts. */
export const MAX_ATTENDEES_PER_REQUEST = 500;

export const saveAttendeesSchema = z
  .object({
    packVersion: z.string().max(40),
    attendees: z.array(attendeeRecordSchema).max(MAX_ATTENDEES_PER_REQUEST),
    /** Rows the reader couldn't use (no email...), for the activity log. */
    skipped: z.int().min(0).max(100_000).optional(),
    /** button: the organiser pressed "Bring in guests"; auto: they opened the platform's attendee page themselves. */
    via: z.enum(["button", "auto"]).optional(),
    /**
     * Sent with the last part when the platform's export is complete and lists only attending people
     * (the pack says absentMeansCancelled): every attending ref in it. Anyone Iventis saw attending on
     * this platform who is not here has cancelled there. Never empty (an empty file cancels no one).
     */
    attendingRefs: z.array(z.string().min(1).max(200)).min(1).max(50_000).optional(),
  })
  .strict();
export type SaveAttendeesInput = z.infer<typeof saveAttendeesSchema>;

export const saveAttendeesResultSchema = z.object({
  /** People in this request (after removing repeats). */
  received: z.number(),
  /** Added to the guest list now. */
  newGuests: z.number(),
  /** Already on the guest list some other way (e.g. registered on your page too); not added twice. */
  alreadyGuests: z.number(),
  /** Guests whose platform booking was cancelled or refunded, and who were taken off the guest list. */
  cancelled: z.number(),
  /** Cancelled on the platform, but kept on the list: checked in already, or also registered another way. */
  keptOnList: z.number(),
  /** New contacts (people Iventis didn't know). */
  newContacts: z.number(),
  guests: listingGuestsSchema,
});
export type SaveAttendeesResult = z.infer<typeof saveAttendeesResultSchema>;

export const liveListingsQuerySchema = z.object({ platform: siteParamsSchema.shape.id });

/** A live listing the extension can read guests from: the event's id on the platform finds it. */
export const liveListingSchema = z.object({
  id: z.string(),
  eventId: z.string(),
  eventTitle: z.string(),
  platform: z.string(),
  externalId: z.string(),
  url: z.string().nullable(),
  attendeesReadAt: iso.nullable(),
});
export type LiveListingDto = z.infer<typeof liveListingSchema>;

/** One person read back from a platform, for the event page. */
export const platformAttendeeSchema = z.object({
  id: z.string(),
  /** A site pack id, or "own_form" for the organiser's own website or form (then ownSourceId says which). */
  platform: z.string(),
  ownSourceId: z.string().nullable(),
  name: z.string(),
  email: z.string(),
  phone: z.string().nullable(),
  ticket: z.string().nullable(),
  status: z.enum(["attending", "cancelled", "refunded"]),
  amountPaidMinor: z.number().nullable(),
  currency: z.string().nullable(),
  orderedAt: iso.nullable(),
  answers: z.record(z.string(), z.string()),
  guestId: z.string().nullable(),
  lastSeenAt: iso,
});
export type PlatformAttendeeDto = z.infer<typeof platformAttendeeSchema>;

// --- Recordings --------------------------------------------------------------

export const uploadRecordingResult = z.object({ id: z.string(), pages: z.number() });

export { listingSourceSchema, recordingSchema };
