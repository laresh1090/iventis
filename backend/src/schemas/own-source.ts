/**
 * Registrations an organiser already takes on their own website or form,
 * brought into Iventis without code (D-73). Two kinds of "own source":
 *
 *   page    a list on one of their pages (a website's admin list, a Google
 *           Sheet their form fills): the extension learned to read it when the
 *           organiser clicked it, and reads it again on "Bring in again" or
 *           when they open that page
 *   inbox   a private link their form tool (Jotform, Typeform, Tally,
 *           WPForms, Zapier...) sends each new registration to, as it happens
 */
import { attendeeRecordSchema, ownListSchema } from "@iventis/site-pack";
import { z } from "zod";
import { listingGuestsSchema, MAX_ATTENDEES_PER_REQUEST } from "./extension.ts";

const iso = z.string().describe("ISO 8601 date-time (UTC)");

export const OWN_SOURCE_KINDS = ["page", "inbox"] as const;
/** At most this many own sources per event. */
export const MAX_OWN_SOURCES = 10;

const name = z.string().trim().min(1, "Give it a name.").max(80, "Use 80 characters or fewer.");

export const ownSourceSchema = z.object({
  id: z.string(),
  eventId: z.string(),
  kind: z.enum(OWN_SOURCE_KINDS),
  name: z.string(),
  /** page: the address of the list. */
  url: z.string().nullable(),
  /** inbox: the link to paste into the form tool's webhook setting. */
  inboxUrl: z.string().nullable(),
  /** How many people came in this way, and when the last ones did (guests.readAt). */
  guests: listingGuestsSchema,
  /** Why the last delivery or read didn't work, or null. */
  lastError: z.string().nullable(),
  createdAt: iso,
});
export type OwnSourceDto = z.infer<typeof ownSourceSchema>;

export const ownSourceParamsSchema = z.object({
  id: z.string().min(1).max(100).describe("The event id (evt_...) or its slug."),
  sourceId: z.string().min(1).max(40).describe("The own source's id (own_...)."),
});

/** POST /events/{id}/own-sources: a form link (the web app). Pages are added by the extension. */
export const createInboxSchema = z
  .object({
    kind: z.literal("inbox"),
    name: name.describe('Which form tool, as you call it: "Typeform", "Registration form on our website"'),
  })
  .strict();
export type CreateInboxInput = z.infer<typeof createInboxSchema>;

/** POST /extension/events/{id}/own-sources: a list the organiser confirmed on one of their pages. */
export const createOwnPageSchema = z
  .object({
    name,
    url: z
      .string()
      .url()
      .max(2000)
      .refine((u) => /^https?:\/\//.test(u), "Use an http(s) address."),
    reader: ownListSchema,
  })
  .strict();
export type CreateOwnPageInput = z.infer<typeof createOwnPageSchema>;

/** POST /extension/events/{id}/own-sources/{sourceId}/people: what the extension read from that page. */
export const saveOwnPeopleSchema = z
  .object({
    attendees: z.array(attendeeRecordSchema).max(MAX_ATTENDEES_PER_REQUEST),
    skipped: z.int().min(0).max(100_000).optional(),
    via: z.enum(["button", "auto", "first"]).optional(),
  })
  .strict();
export type SaveOwnPeopleInput = z.infer<typeof saveOwnPeopleSchema>;

/** A page the extension reads by itself when the organiser opens it (and on "Bring in again"). */
export const ownPageSchema = z.object({
  id: z.string(),
  eventId: z.string(),
  eventTitle: z.string(),
  name: z.string(),
  url: z.string(),
  reader: ownListSchema,
  lastReceivedAt: iso.nullable(),
});
export type OwnPageDto = z.infer<typeof ownPageSchema>;

export const inboxParamsSchema = z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{20,80}$/) });

export const inboxResultSchema = z.object({
  ok: z.literal(true),
  /** People in this delivery (forms send one; some tools send a few at once). */
  received: z.number(),
  newGuests: z.number(),
});
export type InboxResult = z.infer<typeof inboxResultSchema>;
