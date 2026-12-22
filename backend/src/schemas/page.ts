/**
 * Shapes of event-page data going in and out of the API.
 *
 * Two audiences:
 *   - guests (no login): read a published event's page and register on it;
 *   - organisers: set how their pages look and see each page's visits.
 */
import { z } from "zod";
import { slugSchema } from "./workspace.ts";
import { EVENT_FORMATS, EVENT_PHASES, SALE_STATES } from "./event.ts";

export const PAGE_THEMES = ["photo", "dark", "light"] as const;
export type PageTheme = (typeof PAGE_THEMES)[number];
/** The button colours offered on the Pages screen (the same five as the design). */
export const PAGE_ACCENTS = ["#0E8F62", "#E8B04B", "#C2255C", "#5F3DC4", "#1864AB"] as const;

// ---------------------------------------------------------------- style (organisers)

export const pageSettingsSchema = z.object({
  theme: z.enum(PAGE_THEMES).describe("photo (cover picture on top), dark or light"),
  accent: z.enum(PAGE_ACCENTS).describe("Colour of the Register button and icons."),
  showCountdown: z.boolean(),
  showGoing: z.boolean().describe('Show how many people are going ("412 going"). Never names.'),
  showTicketsLeft: z
    .boolean()
    .describe('Show "Only 9 left" on limited tickets. The event\'s own "Show tickets left" must be on too.'),
});
export type PageSettingsDto = z.infer<typeof pageSettingsSchema>;
export const DEFAULT_PAGE_SETTINGS: PageSettingsDto = {
  theme: "photo",
  accent: "#0E8F62",
  showCountdown: true,
  showGoing: true,
  showTicketsLeft: true,
};

export const updatePageSettingsSchema = pageSettingsSchema
  .partial()
  .strict()
  .refine((v) => Object.keys(v).length > 0, "Send at least one field to change.");
export type UpdatePageSettingsInput = z.infer<typeof updatePageSettingsSchema>;

/** One event's page on the Pages screen. */
export const pageListItemSchema = z.object({
  eventId: z.string(),
  title: z.string(),
  status: z.enum(["draft", "published", "archived"]),
  phase: z.enum(EVENT_PHASES),
  cover: z.string().nullable(),
  path: z.string().describe("The page's address on this site, e.g. /e/lagos-founders/product-summit"),
  visits: z.number().describe("Times the page was opened in a browser."),
  pageSignups: z.number().describe("Guests who registered on the page itself (source page), still registered."),
});
export type PageListItemDto = z.infer<typeof pageListItemSchema>;

// ---------------------------------------------------------------- the public page (guests)

/**
 * The ?src= of the link a visitor followed ("eventbrite" for the Eventbrite
 * listing's link). Anything that isn't a plain platform id becomes null: a
 * mangled link must never stop someone registering.
 */
export const channelSchema = z
  .unknown()
  .optional()
  .transform((v) => (typeof v === "string" && /^[a-z0-9][a-z0-9-]{0,39}$/.test(v.trim().toLowerCase()) ? v.trim().toLowerCase() : null));

export const viewQuerySchema = z.object({ src: channelSchema });

export const pageParamsSchema = z.object({
  workspace: slugSchema,
  event: z.string().min(1).max(100).regex(/^[a-z0-9-]+$/, "Not an event address."),
});

const publicTicketSchema = z.object({
  id: z.string(),
  name: z.string(),
  priceMinor: z.number(),
  saleState: z.enum(SALE_STATES),
  salesStart: z.iso.datetime().nullable(),
  salesEnd: z.iso.datetime().nullable(),
  left: z.number().nullable().describe("Places left, only when the organiser shows it and the ticket is limited."),
  feeMinor: z.number().describe("Payment fee added for the guest (0 when the organiser absorbs it, or for free tickets)."),
});

export const publicPageSchema = z.object({
  workspace: z.object({ name: z.string(), slug: z.string(), logoUrl: z.string().nullable() }),
  style: pageSettingsSchema,
  event: z.object({
    title: z.string(),
    slug: z.string(),
    category: z.string().nullable(),
    format: z.enum(EVENT_FORMATS),
    summary: z.string().nullable(),
    description: z.string().nullable(),
    tags: z.array(z.string()),
    startsAt: z.iso.datetime().nullable(),
    endsAt: z.iso.datetime().nullable(),
    timezone: z.string(),
    venueName: z.string().nullable(),
    address: z.string().nullable(),
    city: z.string().nullable(),
    cover: z.string().nullable().describe('"library:<name>", "file:fil_..." or an https link'),
    currency: z.string(),
    registrationForm: z.object({ phone: z.boolean(), company: z.boolean() }),
  }),
  payments: z.boolean().describe("Paid tickets can be bought here (the organiser's Paystack is connected and takes this currency)."),
  going: z.number().nullable().describe("Registered guests, or null when the organiser hides it."),
  tickets: z.array(publicTicketSchema).describe("Visible tickets only (hidden ones never leave the server)."),
  agenda: z.array(z.object({ time: z.string().nullable(), title: z.string() })),
  speakers: z.array(
    z.object({ name: z.string(), role: z.string().nullable(), bio: z.string().nullable(), photoUrl: z.string().nullable() }),
  ),
  registration: z.object({
    open: z.boolean(),
    closedReason: z.enum(["event_over", "archived"]).nullable(),
  }),
});
export type PublicPageDto = z.infer<typeof publicPageSchema>;

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Use ${max} characters or fewer.`)
    .nullish()
    .transform((v) => v || null);

export const registerOnPageSchema = z
  .object({
    ticketTypeId: z.string().min(1, "Choose a ticket.").max(40),
    name: z.string().trim().min(1, "Enter your name.").max(120, "Use 120 characters or fewer."),
    email: z.email("Enter a valid email address.").max(254).transform((v) => v.toLowerCase()),
    phone: optionalText(40),
    company: optionalText(120),
    jobTitle: optionalText(120),
    // A field people never see. Bots that fill every field fill this one too.
    website: z.string().max(500).optional(),
    // The ?src= of the link they came by (see channelSchema).
    src: channelSchema.optional(),
  })
  .strict();
export type RegisterOnPageInput = z.infer<typeof registerOnPageSchema>;

export const registerOnPageResult = z.object({
  status: z
    .enum(["registered", "already_registered", "payment_required"])
    .describe(
      "already_registered: the ticket is emailed again instead of shown, so nobody can fetch someone else's ticket by typing their email. " +
        "payment_required: send the guest to paymentUrl (Paystack); the place is held while they pay.",
    ),
  ticketPath: z.string().nullable().describe("/t/<code> for a new registration; null otherwise."),
  paymentUrl: z.string().nullable().describe("Paystack's checkout page, for payment_required; null otherwise."),
  message: z.string(),
});
export type RegisterOnPageResult = z.infer<typeof registerOnPageResult>;

// ---------------------------------------------------------------- the organiser's page (guests)

const organiserEventSchema = z.object({
  title: z.string(),
  slug: z.string(),
  summary: z.string().nullable(),
  format: z.enum(EVENT_FORMATS),
  startsAt: z.iso.datetime().nullable(),
  timezone: z.string(),
  venueName: z.string().nullable(),
  city: z.string().nullable(),
  cover: z.string().nullable(),
});

export const organiserPageSchema = z.object({
  workspace: z.object({ name: z.string(), slug: z.string(), logoUrl: z.string().nullable() }),
  style: pageSettingsSchema,
  upcoming: z.array(organiserEventSchema).describe("Published events not over yet, soonest first."),
  past: z.array(organiserEventSchema).describe("The 6 most recent events that are over."),
});
export type OrganiserPageDto = z.infer<typeof organiserPageSchema>;

export const organiserParamsSchema = z.object({ workspace: slugSchema });
