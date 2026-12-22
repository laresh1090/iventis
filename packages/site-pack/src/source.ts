/**
 * The listing source: one Iventis event, in the shape site packs read.
 *
 * The server builds it (GET /api/v1/extension/events/{id}/listing-source) and
 * the extension fills forms from it. Field rules point into it with dotted
 * paths: "event.title", "event.startDate", "tickets.0.price".
 *
 * Dates and times are already worked out in the event's own time zone
 * ("2030-06-01", "20:00"), so the extension never does time-zone maths: a
 * platform always receives the local time the organiser typed.
 */
import { z } from "zod";

const localDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const localTime = z.string().regex(/^\d{2}:\d{2}$/);

export const listingTicketSchema = z.object({
  name: z.string(),
  /** In the main unit, e.g. 4500 for ₦4,500. 0 when free. */
  price: z.number(),
  /** In the smallest unit (kobo, cents), for the "money" transform. */
  priceMinor: z.int(),
  free: z.boolean(),
  currency: z.string(),
  /** null = unlimited. */
  capacity: z.int().nullable(),
  salesStartDate: localDate.nullable(),
  salesStartTime: localTime.nullable(),
  salesEndDate: localDate.nullable(),
  salesEndTime: localTime.nullable(),
});
export type ListingTicket = z.infer<typeof listingTicketSchema>;

export const listingSourceSchema = z.object({
  /** The platform this source was made for: its pack id. */
  platform: z.string(),
  event: z.object({
    id: z.string(),
    title: z.string(),
    summary: z.string(),
    /** Plain text, paragraphs separated by a blank line. */
    description: z.string(),
    /** The same as simple HTML (<p>, <br>), for platforms whose editor keeps formatting. */
    descriptionHtml: z.string(),
    category: z.string().nullable(),
    /** in_person | online | hybrid */
    format: z.string(),
    tags: z.array(z.string()),
    timezone: z.string(),
    startDate: localDate.nullable(),
    startTime: localTime.nullable(),
    endDate: localDate.nullable(),
    endTime: localTime.nullable(),
    /** Exact moments (ISO 8601, UTC), for platforms that take them. */
    startsAt: z.string().nullable(),
    endsAt: z.string().nullable(),
    venueName: z.string().nullable(),
    address: z.string().nullable(),
    city: z.string().nullable(),
    /** The event's online link is only for registered guests, so it is never sent to platforms. */
    online: z.boolean(),
    /** The cover picture, as an address the extension can download. */
    coverUrl: z.string().nullable(),
    /** The Iventis event page, tagged with ?src=<platform> so visits and sign-ups from this listing are counted. */
    pageUrl: z.string().nullable(),
    currency: z.string(),
    /** True when every ticket on sale is free. */
    isFree: z.boolean(),
    /** All on-sale tickets' capacities added up; null when any is unlimited. */
    capacity: z.int().nullable(),
  }),
  organiser: z.object({ name: z.string(), workspace: z.string() }),
  /** Tickets the public can buy (hidden, invite-only tickets are left out). */
  tickets: z.array(listingTicketSchema),
  agenda: z.array(z.object({ time: z.string().nullable(), title: z.string() })),
  speakers: z.array(z.object({ name: z.string(), role: z.string().nullable() })),
});
export type ListingSource = z.infer<typeof listingSourceSchema>;

export { isEmpty, readPath } from "./path.ts";
