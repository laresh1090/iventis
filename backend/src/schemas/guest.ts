/**
 * Shapes of guest data going in and out of the API.
 * Browser-safe: the event page imports the source labels from here.
 *
 * A "guest" is a registration (one person at one event) shown together with
 * the contact's name and email.
 */
import { z } from "zod";

/** Where a guest came from, with the label the pages show. */
export const GUEST_SOURCES = {
  page: "Your page",
  // The organiser's own website or form, brought in by the extension or the form link (D-73)
  own_form: "Your own form",
  eventbrite: "Eventbrite",
  luma: "Luma",
  meetup: "Meetup",
  linkedin: "LinkedIn",
  eventio: "Event.io",
  // The practice platform used to try the extension (D-71); never seen in production
  practice: "Practice platform",
  manual: "Added by you",
  import: "Imported",
  walk_in: "Walk-in",
} as const;
export type GuestSource = keyof typeof GUEST_SOURCES;
const sourceKeys = Object.keys(GUEST_SOURCES) as [GuestSource, ...GuestSource[]];

/** Sources an organiser may set when adding or importing ("page" is only for the public registration page). */
const ORGANISER_SOURCES = ["manual", "walk_in", "import", "eventbrite", "luma", "meetup", "linkedin", "eventio"] as const;

/** A site pack's platform id as a guest source, or null when Iventis has no source for it yet (add it to GUEST_SOURCES). */
export function platformSource(platform: string): GuestSource | null {
  return Object.hasOwn(GUEST_SOURCES, platform) && !["page", "own_form", "manual", "import", "walk_in"].includes(platform) ? (platform as GuestSource) : null;
}

/** At most this many rows per CSV import. */
export const MAX_IMPORT_ROWS = 5000;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** Lower-cases and trims; null when it is not a usable address. */
export function normaliseEmail(value: string): string | null {
  const email = value.trim().toLowerCase();
  return email.length <= 254 && EMAIL_RE.test(email) ? email : null;
}

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Use ${max} characters or fewer.`)
    .transform((v) => (v === "" ? null : v))
    .nullable()
    .optional();

export const guestParamsSchema = z.object({
  id: z.string().min(1).max(100).describe("The event id (evt_...) or its slug."),
  guestId: z.string().min(1).max(40).describe("The guest's id (reg_...)."),
});

export const addGuestSchema = z
  .object({
    email: z.string().trim().toLowerCase().max(254).regex(EMAIL_RE, "Enter a valid email address."),
    name: z.string().trim().min(1, "Enter the guest's name.").max(120),
    phone: optionalText(40),
    company: optionalText(120),
    jobTitle: optionalText(120),
    ticketTypeId: z
      .string()
      .max(40)
      .nullable()
      .optional()
      .describe("Leave out to use the event's only ticket type, if it has exactly one."),
    source: z.enum(ORGANISER_SOURCES).default("manual"),
  })
  .strict();
export type AddGuestInput = z.infer<typeof addGuestSchema>;

/** PATCH /events/{id}/guests/{guestId}: move a guest to another ticket type (null = no ticket). */
export const updateGuestSchema = z
  .object({
    ticketTypeId: z.string().max(40).nullable().describe("The new ticket type, or null for no ticket."),
  })
  .strict();
export type UpdateGuestInput = z.infer<typeof updateGuestSchema>;

export const GUEST_STATUSES = ["registered", "cancelled"] as const;

export const listGuestsQuery = z.object({
  q: z.string().trim().max(100).optional().describe("Search in name, email and company."),
  source: z.enum(sourceKeys).optional(),
  status: z.enum([...GUEST_STATUSES, "all"]).default("registered"),
  ticketTypeId: z.string().max(40).optional(),
});

export const importGuestsSchema = z
  .object({
    csv: z
      .string()
      .min(1, "The file is empty.")
      .max(3_000_000, "The file is too big. Split it into files under 3 MB."),
    ticketTypeId: z
      .string()
      .max(40)
      .nullable()
      .optional()
      .describe("Ticket for rows without a ticket column. Leave out to use the event's only ticket type."),
    source: z.enum(ORGANISER_SOURCES).default("import").describe("e.g. eventbrite when the file is an Eventbrite export"),
    dryRun: z.boolean().default(false).describe("Check the file and report what would happen, without saving."),
  })
  .strict();
export type ImportGuestsInput = z.infer<typeof importGuestsSchema>;

export const guestSchema = z.object({
  id: z.string(),
  contactId: z.string(),
  name: z.string(),
  email: z.string(),
  phone: z.string().nullable(),
  company: z.string().nullable(),
  jobTitle: z.string().nullable(),
  ticket: z.object({ id: z.string(), name: z.string() }).nullable(),
  source: z.enum(sourceKeys),
  status: z.enum(GUEST_STATUSES),
  registeredAt: z.string(),
  cancelledAt: z.string().nullable(),
  checkedInAt: z.string().nullable().describe("When they arrived; null until checked in."),
  checkinGate: z.string().nullable(),
  ticketCode: z.string().describe("The secret behind their QR code. Their ticket is at /t/{ticketCode}."),
});
export type GuestDto = z.infer<typeof guestSchema>;

export const guestPageSchema = z.object({
  data: z.array(guestSchema),
  nextCursor: z.string().nullable(),
  total: z.number().describe("How many guests match the filters, across all pages."),
});

/** Which CSV column was used for each field (null = not found). */
const columnsSchema = z.object({
  email: z.string().nullable(),
  name: z.string().nullable(),
  firstName: z.string().nullable(),
  lastName: z.string().nullable(),
  phone: z.string().nullable(),
  company: z.string().nullable(),
  jobTitle: z.string().nullable(),
  city: z.string().nullable(),
  ticket: z.string().nullable(),
});
export type ImportColumns = z.infer<typeof columnsSchema>;

export const importResultSchema = z.object({
  dryRun: z.boolean(),
  rows: z.number().describe("Data rows in the file (header not counted)."),
  columns: columnsSchema,
  added: z.number().describe("Guests added (or would be added, in a dry run)."),
  alreadyRegistered: z.number(),
  newContacts: z.number(),
  skipped: z.array(z.object({ row: z.number(), reason: z.string() })).describe("The first 50 skipped rows."),
  skippedCount: z.number(),
});
export type ImportResult = z.infer<typeof importResultSchema>;
