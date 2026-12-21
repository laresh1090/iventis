/**
 * Shapes of contact data going in and out of the API.
 * Browser-safe: the Contacts page imports the segment and sort lists from here.
 */
import { z } from "zod";
import { GUEST_SOURCES, normaliseEmail, type GuestSource } from "./guest.ts";

const sourceKeys = Object.keys(GUEST_SOURCES) as [GuestSource, ...GuestSource[]];

/**
 * Ready-made groups on the Contacts page. "No-shows" are people who didn't
 * come to the last finished event they registered for, counting only events
 * where check-in was used (at least one guest checked in), so an event run
 * without check-in doesn't make everyone a no-show.
 */
export const CONTACT_SEGMENTS = {
  all: "All contacts",
  regulars: "Regulars",
  vip: "VIP buyers",
  eventbrite: "Found us on Eventbrite",
  speakers: "Speakers & hosts",
  no_shows: "No-shows",
} as const;
export type ContactSegment = keyof typeof CONTACT_SEGMENTS;

export const CONTACT_SORTS = {
  events: "Most events first",
  newest: "Newest first",
  name: "Name A–Z",
} as const;
export type ContactSort = keyof typeof CONTACT_SORTS;

export const CONTACT_PAGE_SIZE = 25;

/** Trims, drops empty ones and repeats (ignoring capitals), keeps the first spelling. */
export function cleanTags(tags: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of tags) {
    const tag = raw.trim().replace(/\s+/g, " ");
    if (tag && !seen.has(tag.toLowerCase())) {
      seen.add(tag.toLowerCase());
      out.push(tag);
    }
  }
  return out;
}

const tag = z.string().trim().min(1).max(30, "Keep tags to 30 characters or fewer.");
const tags = z.array(tag).max(20, "Use at most 20 tags.").transform(cleanTags);

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Use ${max} characters or fewer.`)
    .transform((v) => (v === "" ? null : v))
    .nullable()
    .optional();

export const contactParamsSchema = z.object({
  id: z.string().min(1).max(40).describe("The contact's id (con_...)."),
});

export const createContactSchema = z
  .object({
    email: z.string().trim().toLowerCase().max(254).refine((v) => normaliseEmail(v) !== null, "Enter a valid email address."),
    name: z.string().trim().min(1, "Enter a name.").max(120),
    phone: optionalText(40),
    company: optionalText(120),
    jobTitle: optionalText(120),
    city: optionalText(120),
    notes: optionalText(2000),
    tags: tags.optional(),
  })
  .strict();
export type CreateContactInput = z.infer<typeof createContactSchema>;

export const updateContactSchema = createContactSchema
  .omit({ email: true })
  .partial()
  .strict()
  .refine((v) => Object.keys(v).length > 0, "Send at least one field to change.");
export type UpdateContactInput = z.infer<typeof updateContactSchema>;

/** Filters shared by the list and the export. */
const filters = {
  q: z.string().trim().max(100).optional().describe("Search in name, email and company."),
  source: z.enum(sourceKeys).optional().describe("Where we first met them."),
  eventId: z.string().max(40).optional().describe("Only people registered for this event."),
  segment: z.enum(Object.keys(CONTACT_SEGMENTS) as [ContactSegment, ...ContactSegment[]]).default("all"),
  sort: z.enum(Object.keys(CONTACT_SORTS) as [ContactSort, ...ContactSort[]]).default("events"),
};

export const listContactsQuery = z.object({
  ...filters,
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(CONTACT_PAGE_SIZE),
});
export type ListContactsQuery = z.infer<typeof listContactsQuery>;

export const exportContactsQuery = z.object({
  ...filters,
  ids: z
    .string()
    .max(25_000)
    .optional()
    .transform((v) => (v ? v.split(",").filter(Boolean).slice(0, 500) : undefined))
    .describe("Comma-separated contact ids: export only these (at most 500)."),
});
export type ExportContactsQuery = z.infer<typeof exportContactsQuery>;

export const tagContactsSchema = z
  .object({
    ids: z.array(z.string().max(40)).min(1, "Choose at least one contact.").max(500),
    add: z.array(tag).min(1, "Enter a tag.").max(10).transform(cleanTags),
  })
  .strict();

export const importContactsSchema = z
  .object({
    csv: z.string().min(1, "The file is empty.").max(3_000_000, "The file is too big. Split it into files under 3 MB."),
    tags: z.array(tag).max(10).transform(cleanTags).optional().describe("Tags to add to everyone in the file."),
    dryRun: z.boolean().default(false),
  })
  .strict();
export type ImportContactsInput = z.infer<typeof importContactsSchema>;

// ---------------------------------------------------------------- responses

export const contactRowSchema = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string(),
  company: z.string().nullable(),
  jobTitle: z.string().nullable(),
  tags: z.array(z.string()),
  firstSource: z.enum(sourceKeys),
  events: z.number().describe("Events they are (or were) registered for, cancelled ones not counted."),
  unsubscribed: z.boolean(),
  createdAt: z.string(),
});
export type ContactRow = z.infer<typeof contactRowSchema>;

export const contactPageSchema = z.object({
  data: z.array(contactRowSchema),
  total: z.number(),
  page: z.number(),
  pageCount: z.number(),
});
export type ContactPage = z.infer<typeof contactPageSchema>;

export const contactSchema = contactRowSchema.extend({
  phone: z.string().nullable(),
  city: z.string().nullable(),
  notes: z.string().nullable(),
  unsubscribedAt: z.string().nullable(),
  turnout: z
    .object({ attended: z.number(), of: z.number() })
    .describe("Of their finished events that used check-in, how many they came to."),
  history: z.array(
    z.object({
      guestId: z.string(),
      event: z.object({
        id: z.string(),
        slug: z.string(),
        title: z.string(),
        cover: z.string().nullable(),
        startsAt: z.string().nullable(),
        timezone: z.string(),
        phase: z.enum(["draft", "live", "past", "archived"]),
      }),
      ticket: z.string().nullable(),
      source: z.enum(sourceKeys),
      status: z.enum(["registered", "cancelled"]),
      checkedInAt: z.string().nullable(),
      tracked: z.boolean().describe("The event is over and used check-in, so not checked in means they didn't come."),
    }),
  ),
});
export type ContactDto = z.infer<typeof contactSchema>;

const share = z.object({ count: z.number(), pct: z.number().describe("0–100, one decimal") });

export const contactsOverviewSchema = z.object({
  total: z.number(),
  newThisMonth: z.number(),
  cameBack: share.describe("Registered for 2 or more events."),
  turnout: z
    .object({ pct: z.number(), events: z.number() })
    .nullable()
    .describe("Checked in ÷ registered, over finished events that used check-in. Null before any."),
  unsubscribed: share,
  segments: z.array(
    z.object({
      key: z.enum(Object.keys(CONTACT_SEGMENTS) as [ContactSegment, ...ContactSegment[]]),
      label: z.string(),
      count: z.number(),
      initials: z.array(z.string()).describe("Up to three people in it, for the avatar stack."),
    }),
  ),
});
export type ContactsOverview = z.infer<typeof contactsOverviewSchema>;

export const importContactsResultSchema = z.object({
  dryRun: z.boolean(),
  rows: z.number(),
  columns: z.record(z.string(), z.string().nullable()),
  added: z.number().describe("New contacts."),
  updated: z.number().describe("Known contacts whose empty details were filled in."),
  skipped: z.array(z.object({ row: z.number(), reason: z.string() })),
  skippedCount: z.number(),
});
export type ImportContactsResult = z.infer<typeof importContactsResultSchema>;

export const tagContactsResultSchema = z.object({ updated: z.number() });
