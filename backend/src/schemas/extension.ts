/**
 * Request and response shapes for the browser extension and listings (Phase 2).
 * The site pack, listing source, fill report and recording formats themselves
 * live in the shared package @iventis/site-pack, so the extension uses the
 * exact same definitions.
 */
import { fillReportSchema, listingSourceSchema, recordingSchema } from "@iventis/site-pack";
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
});
export type SiteSummaryDto = z.infer<typeof siteSummarySchema>;

export const siteParamsSchema = z.object({ id: z.string().regex(/^[a-z0-9][a-z0-9-]{1,39}$/) });

/** The full pack. Checked against @iventis/site-pack's schema when it is loaded, so returned as-is here. */
export const sitePackResponseSchema = z.record(z.string(), z.unknown());

// --- Listings ----------------------------------------------------------------

export const LISTING_STATUSES = ["filling", "live", "failed"] as const;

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
  listings: z.array(listingSchema.pick({ platform: true, status: true, url: true, toCheck: true })),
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

// --- Recordings --------------------------------------------------------------

export const uploadRecordingResult = z.object({ id: z.string(), pages: z.number() });

export { listingSourceSchema, recordingSchema };
