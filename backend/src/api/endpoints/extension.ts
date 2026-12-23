/**
 * The browser extension and listings (Phase 2).
 *
 * Endpoints marked `extension: true` accept the extension's token
 * (Authorization: Bearer ivx_...) as well as the web app's login. The others
 * (connecting and disconnecting browsers) only accept the web app's login, so
 * a stolen token can't make more tokens or hide itself.
 */
import { eventParamsSchema } from "../../schemas/event.ts";
import {
  browserParamsSchema,
  browserSchema,
  connectBrowserSchema,
  connectedBrowserSchema,
  extensionEventSchema,
  extensionMeSchema,
  listingActivitySchema,
  listingParamsSchema,
  listingSchema,
  listingSourceQuerySchema,
  listingSourceSchema,
  liveListingSchema,
  liveListingsQuerySchema,
  platformAttendeeSchema,
  recordingSchema,
  saveAttendeesResultSchema,
  saveAttendeesSchema,
  saveListingSchema,
  sitePackResponseSchema,
  siteParamsSchema,
  siteSummarySchema,
  uploadRecordingResult,
} from "../../schemas/extension.ts";
import { activityQuerySchema } from "../../schemas/sync.ts";
import { z } from "zod";
import { defineEndpoint } from "../endpoint.ts";

const tag = "Extension";

export const connectBrowser = defineEndpoint({
  id: "extension.connectBrowser",
  method: "POST",
  path: "/extension/browsers",
  summary: "Connect a browser (make an extension token)",
  description:
    "Called by the /extension/connect page, which hands the token to the extension. The token is returned once; Iventis keeps only its hash. " +
    "Web app login only: a token can't be used to make another.",
  tag,
  access: "workspace",
  permission: { listing: ["write"] },
  body: connectBrowserSchema,
  response: connectedBrowserSchema,
  rateLimit: { max: 10, window: 600 },
});

export const listBrowsers = defineEndpoint({
  id: "extension.listBrowsers",
  method: "GET",
  path: "/extension/browsers",
  summary: "Your connected browsers in this workspace",
  tag,
  access: "workspace",
  permission: { listing: ["read"] },
  response: z.array(browserSchema),
});

export const disconnectBrowser = defineEndpoint({
  id: "extension.disconnectBrowser",
  method: "DELETE",
  path: "/extension/browsers/{id}",
  summary: "Disconnect one of your browsers",
  description: "Its token stops working at once.",
  tag,
  access: "workspace",
  permission: { listing: ["read"] },
  params: browserParamsSchema,
  response: null,
});

export const disconnectSelf = defineEndpoint({
  id: "extension.disconnectSelf",
  method: "DELETE",
  path: "/extension/session",
  summary: "The extension disconnects itself",
  tag,
  access: "user",
  extension: true,
  response: null,
});

export const extensionMe = defineEndpoint({
  id: "extension.me",
  method: "GET",
  path: "/extension/me",
  summary: "Who the extension is connected as",
  tag,
  access: "workspace",
  extension: true,
  response: extensionMeSchema,
});

export const listSites = defineEndpoint({
  id: "extension.listSites",
  method: "GET",
  path: "/extension/sites",
  summary: "Platforms Iventis can list on",
  description: "The published site packs, without their rules.",
  tag,
  access: "workspace",
  permission: { listing: ["read"] },
  extension: true,
  response: z.array(siteSummarySchema),
});

export const getSite = defineEndpoint({
  id: "extension.getSite",
  method: "GET",
  path: "/extension/sites/{id}",
  summary: "One platform's site pack",
  description: "Everything the extension needs to fill this platform's create-event form (see @iventis/site-pack).",
  tag,
  access: "workspace",
  permission: { listing: ["read"] },
  extension: true,
  params: siteParamsSchema,
  response: sitePackResponseSchema,
});

export const extensionEvents = defineEndpoint({
  id: "extension.events",
  method: "GET",
  path: "/extension/events",
  summary: "Events that can be listed, with their listings",
  description: "Not archived and not ended, soonest first (at most 50). `notReady` says why one can't be listed yet.",
  tag,
  access: "workspace",
  permission: { listing: ["read"] },
  extension: true,
  response: z.array(extensionEventSchema),
});

export const listingSource = defineEndpoint({
  id: "extension.listingSource",
  method: "GET",
  path: "/extension/events/{id}/listing-source",
  summary: "One event, in the shape site packs read",
  description: "Local dates and times in the event's time zone; pageUrl carries ?src=<platform>. 422 event_not_ready for drafts and events without a date.",
  tag,
  access: "workspace",
  permission: { listing: ["write"] },
  extension: true,
  params: eventParamsSchema,
  query: listingSourceQuerySchema,
  response: listingSourceSchema,
});

export const saveListing = defineEndpoint({
  id: "extension.saveListing",
  method: "PUT",
  path: "/extension/events/{id}/listings/{platform}",
  summary: "Report what happened on a platform",
  description: "started, filled (with the fill report), blocked (form changed), published (with url or id), stopped. Each is also written to the activity log.",
  tag,
  access: "workspace",
  permission: { listing: ["write"] },
  extension: true,
  params: listingParamsSchema,
  body: saveListingSchema,
  response: listingSchema,
});

export const eventListings = defineEndpoint({
  id: "listings.forEvent",
  method: "GET",
  path: "/events/{id}/listings",
  summary: "One event's listings on other platforms",
  tag: "Listings",
  access: "workspace",
  permission: { listing: ["read"] },
  extension: true,
  params: eventParamsSchema,
  response: z.array(listingSchema),
});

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

export const uploadRecording = defineEndpoint({
  id: "extension.uploadRecording",
  method: "POST",
  path: "/extension/recordings",
  summary: "Upload a recording of a platform's form",
  description: "From the extension's recorder, for making a new site pack (npm run packs:draft -- rec_...). Values are already redacted by the recorder.",
  tag,
  access: "workspace",
  permission: { listing: ["write"] },
  extension: true,
  body: recordingSchema,
  response: uploadRecordingResult,
  rateLimit: { max: 20, window: 3600 },
});

// --- Reading guests back (two-way, D-72) -------------------------------------

export const saveAttendees = defineEndpoint({
  id: "extension.saveAttendees",
  method: "POST",
  path: "/extension/events/{id}/listings/{platform}/attendees",
  summary: "Bring in the people who booked on a platform",
  description:
    "The extension reads the event's attendee list on the platform (while the organiser is signed in there) and sends up to 500 people per request. " +
    "Each becomes a contact; attending ones join the guest list with the platform as source (no ticket email: the platform sent theirs); " +
    "a booking that changes to cancelled or refunded takes the guest off the list unless they were checked in or came another way. " +
    "422 listing_not_live when the event isn't published on that platform through the extension.",
  tag,
  access: "workspace",
  permission: { listing: ["write"], guest: ["write"] },
  extension: true,
  params: listingParamsSchema,
  body: saveAttendeesSchema,
  response: saveAttendeesResultSchema,
  successStatus: 200, // nothing new is created at an address of its own
  rateLimit: { max: 240, window: 3600 },
});

export const liveListings = defineEndpoint({
  id: "extension.liveListings",
  method: "GET",
  path: "/extension/listings",
  summary: "Live listings on one platform, with the platform's id for each",
  description: "Lets the extension recognise an attendee page the organiser opens on the platform, and bring that event's guests in.",
  tag,
  access: "workspace",
  permission: { listing: ["read"] },
  extension: true,
  query: liveListingsQuerySchema,
  response: z.array(liveListingSchema),
});

export const platformAttendees = defineEndpoint({
  id: "listings.attendees",
  method: "GET",
  path: "/events/{id}/platform-attendees",
  summary: "People read back from the platforms for one event",
  description: "As each platform last showed them: ticket, status, amount paid, order date and answers to the organiser's questions. Newest booking first, at most 2000.",
  tag: "Listings",
  access: "workspace",
  permission: { guest: ["read"] },
  params: eventParamsSchema,
  query: z.object({ platform: siteParamsSchema.shape.id.optional() }),
  response: z.array(platformAttendeeSchema),
});

