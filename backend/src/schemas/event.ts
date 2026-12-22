/**
 * Shapes of event data going in and out of the API.
 * Browser-safe: the event builder imports the option lists from here.
 */
import { z } from "zod";
import { LOCAL_DATETIME_RE, isValidTimeZone } from "../shared/time.ts";
import { FILE_REF_RE } from "./file.ts";

export const EVENT_CATEGORIES = {
  conference: "Conference",
  meetup: "Meetup / networking",
  workshop: "Workshop / class",
  concert: "Concert / performance",
  party: "Party / social",
  panel: "Panel / talk",
} as const;

export const EVENT_FORMATS = ["in_person", "online", "hybrid"] as const;
export const CURRENCIES = { NGN: "₦", USD: "$", GBP: "£", KES: "KSh" } as const;
export const PLATFORMS = ["eventbrite", "luma", "meetup", "linkedin"] as const;
export const TIME_ZONES = {
  "Africa/Lagos": "(GMT+1) West Africa Time · Lagos",
  "Europe/London": "(GMT+0) London",
  "Africa/Nairobi": "(GMT+3) Nairobi",
  "America/New_York": "(GMT-5) New York",
} as const;

/** draft → published → archived. "live" and "past" are published events before / after they end. */
export const EVENT_PHASES = ["draft", "live", "past", "archived"] as const;
export type EventPhase = (typeof EVENT_PHASES)[number];

const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Use ${max} characters or fewer.`)
    .transform((v) => (v === "" ? null : v))
    .nullable();

/** Local wall time in the event's time zone, e.g. "2026-11-28T09:00". */
const localDateTime = z
  .string()
  .regex(LOCAL_DATETIME_RE, "Use a local date and time like 2026-11-28T09:00.")
  .nullable();

const ticketInput = z.object({
  id: z.string().max(40).optional().describe("Send the id to keep an existing ticket type; leave it out for a new one."),
  name: z.string().trim().min(1, "Give the ticket a name.").max(80),
  priceMinor: z.number().int().min(0).max(1_000_000_000).describe("Price in the smallest unit (kobo, cents). 0 = free."),
  capacity: z.number().int().min(1).max(1_000_000).nullable().describe("null = unlimited"),
  salesStartLocal: localDateTime
    .optional()
    .describe("When this ticket goes on sale, local to the event's time zone. null = on sale from publishing. Left out = unchanged."),
  salesEndLocal: localDateTime
    .optional()
    .describe("When its sales stop. null = when the event ends. Left out = unchanged."),
  hidden: z
    .boolean()
    .optional()
    .describe("true = not shown on the event page; only your team can give it. Left out = unchanged (new tickets: false)."),
});

const agendaInput = z.object({
  id: z.string().max(40).optional(),
  time: z.string().regex(/^\d{2}:\d{2}$/, "Use a time like 18:45.").nullable(),
  title: z.string().trim().min(1).max(200),
});

const speakerInput = z.object({
  id: z.string().max(40).optional().describe("Send the id to keep an existing speaker; leave it out for a new one."),
  name: z.string().trim().min(1, "Give the speaker a name.").max(80, "Use 80 characters or fewer."),
  role: text(120).describe('e.g. "VP Product, Paystack"'),
  bio: text(1000),
  photo: z.string().regex(FILE_REF_RE, "Upload the photo first (POST /files?purpose=speaker).").nullable(),
});

/** Everything an organiser can set. All optional, so drafts can be saved half-done. */
export const eventFieldsSchema = z
  .object({
    title: z.string().trim().min(1, "Give the event a title.").max(75, "Use 75 characters or fewer (Eventbrite's limit)."),
    category: z.enum(Object.keys(EVENT_CATEGORIES) as [keyof typeof EVENT_CATEGORIES]).nullable(),
    format: z.enum(EVENT_FORMATS),
    summary: text(140),
    description: text(20_000),
    tags: z.array(z.string().trim().min(1).max(30)).max(20),
    startsLocal: localDateTime,
    endsLocal: localDateTime,
    timezone: z.string().refine(isValidTimeZone, "Unknown time zone."),
    venueName: text(200),
    address: text(300),
    city: text(100),
    onlineUrl: z.url("Use a full link starting with https://").max(2048).nullable(),
    currency: z.enum(Object.keys(CURRENCIES) as [keyof typeof CURRENCIES]),
    showTicketsLeft: z.boolean(),
    absorbFees: z.boolean(),
    cover: z
      .string()
      .max(2048)
      .regex(/^(library:[a-z0-9-]+|file:fil_[a-z0-9]{20}|https:\/\/.+)$/, "Use a library picture, an uploaded file or an https link.")
      .nullable(),
    registrationForm: z.object({ phone: z.boolean(), company: z.boolean() }),
    platforms: z.array(z.enum(PLATFORMS)).max(PLATFORMS.length),
    tickets: z.array(ticketInput).max(20),
    agenda: z.array(agendaInput).max(50),
    speakers: z.array(speakerInput).max(30, "Use 30 speakers or fewer."),
  })
  .partial()
  .strict();

export const createEventSchema = eventFieldsSchema;
export const updateEventSchema = eventFieldsSchema.refine((v) => Object.keys(v).length > 0, "Send at least one field to change.");
export type EventFieldsInput = z.infer<typeof eventFieldsSchema>;

export const eventParamsSchema = z.object({
  id: z.string().min(1).max(100).describe("The event id (evt_...) or its slug."),
});

export const listEventsQuery = z.object({
  phase: z.enum(["all", ...EVENT_PHASES]).default("all").describe("all = everything except archived"),
  q: z.string().trim().max(100).optional().describe("Search in title, venue and city."),
});

const readinessSchema = z.object({
  pct: z.number(),
  missing: z.array(z.string()),
  canPublish: z.boolean(),
  blocking: z.array(z.string()),
});

export const SALE_STATES = ["scheduled", "on_sale", "sold_out", "ended"] as const;
export type SaleState = (typeof SALE_STATES)[number];

const ticketSchema = z.object({
  id: z.string(),
  name: z.string(),
  priceMinor: z.number(),
  capacity: z.number().nullable(),
  sold: z.number(),
  salesStart: z.iso.datetime().nullable(),
  salesEnd: z.iso.datetime().nullable(),
  salesStartLocal: z.string().nullable(),
  salesEndLocal: z.string().nullable(),
  saleState: z.enum(SALE_STATES).describe("scheduled (sales not open yet), on_sale, sold_out or ended."),
  hidden: z.boolean().describe("Not shown on the event page."),
});

/** One event in a list. */
export const eventSummarySchema = z.object({
  id: z.string(),
  title: z.string(),
  slug: z.string(),
  format: z.enum(EVENT_FORMATS),
  status: z.enum(["draft", "published", "archived"]),
  phase: z.enum(EVENT_PHASES),
  startsAt: z.iso.datetime().nullable(),
  endsAt: z.iso.datetime().nullable(),
  startsLocal: z.string().nullable(),
  timezone: z.string(),
  venueName: z.string().nullable(),
  city: z.string().nullable(),
  cover: z.string().nullable(),
  currency: z.string(),
  platforms: z.array(z.string()),
  capacity: z.number().nullable().describe("Sum of ticket capacities; null if any ticket is unlimited."),
  registered: z.number(),
  checkedIn: z.number().describe("Registered guests who have arrived (checked in)."),
  minPriceMinor: z.number().nullable(),
  readiness: readinessSchema,
  updatedAt: z.iso.datetime(),
});
export type EventSummaryDto = z.infer<typeof eventSummarySchema>;

/** One event with everything in it. */
export const eventSchema = eventSummarySchema.extend({
  category: z.string().nullable(),
  summary: z.string().nullable(),
  description: z.string().nullable(),
  tags: z.array(z.string()),
  endsLocal: z.string().nullable(),
  address: z.string().nullable(),
  onlineUrl: z.string().nullable(),
  showTicketsLeft: z.boolean(),
  absorbFees: z.boolean(),
  registrationForm: z.object({ phone: z.boolean(), company: z.boolean() }),
  publishedAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
  tickets: z.array(ticketSchema),
  agenda: z.array(z.object({ id: z.string(), time: z.string().nullable(), title: z.string() })),
  speakers: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      role: z.string().nullable(),
      bio: z.string().nullable(),
      photo: z.string().nullable().describe('"file:fil_..." or null'),
      photoUrl: z.string().nullable().describe("Where the photo is served, relative to the site."),
    }),
  ),
});
export type EventDto = z.infer<typeof eventSchema>;
