/**
 * Shapes of check-in data going in and out of the API.
 * Browser-safe: the check-in page imports ticketCodeFrom and the result labels.
 *
 * How check-in works (details in services/checkin.ts):
 *   - every guest's ticket has a secret code; the QR code holds the ticket's
 *     web address, /t/<code>, so any phone camera also opens the ticket;
 *   - the door phone downloads the guest list ("roster") with a fingerprint
 *     (SHA-256) of each code, never the codes themselves, so it can tell a
 *     good ticket from a bad one with no connection;
 *   - each scan gets its own key on the phone and is sent in a batch; sending
 *     the same scan twice saves it once, so a phone can safely retry.
 */
import { z } from "zod";
import { addGuestSchema } from "./guest.ts";

/** What a scan found, with the words the door phone shows. */
export const SCAN_RESULTS = {
  checked_in: "Checked in",
  already_in: "Already in",
  not_found: "Not valid",
  other_event: "Wrong event",
  cancelled: "Cancelled",
  undone: "Check-in undone",
} as const;
export type ScanResult = keyof typeof SCAN_RESULTS;
const resultKeys = Object.keys(SCAN_RESULTS) as [ScanResult, ...ScanResult[]];

export const SCAN_METHODS = ["qr", "search", "walk_in", "undo"] as const;
export type ScanMethod = (typeof SCAN_METHODS)[number];

/** Ticket codes are 24 URL-safe characters (lib/id.ts newSecret). */
const CODE_RE = /^[A-Za-z0-9_-]{16,64}$/;

/**
 * The ticket code inside whatever a scanner read: the ticket's web address
 * (https://iventis.app/t/<code>, with or without a trailing slash or query)
 * or the bare code. Null when it can't be a ticket code.
 */
export function ticketCodeFrom(raw: string): string | null {
  const text = raw.trim();
  const fromUrl = /\/t\/([A-Za-z0-9_-]+)\/?(?:[?#].*)?$/.exec(text)?.[1];
  const code = fromUrl ?? text;
  return CODE_RE.test(code) ? code : null;
}

/** A gate name like "Gate A". Optional everywhere: one-door events don't need it. */
const gate = z.string().trim().max(30).nullable().optional();

export const scanSchema = z
  .object({
    key: z.string().min(8).max(64).describe("The phone's own id for this scan (a UUID). Resending a key is safe."),
    code: z.string().max(500).optional().describe("What the QR code held: the ticket URL or the bare code."),
    guestId: z.string().max(40).optional().describe("For a guest found by name instead of a QR code."),
    scannedAt: z.iso.datetime({ offset: true }).describe("When it was scanned, by the phone's clock."),
    gate,
  })
  .strict()
  .refine((s) => (s.code === undefined) !== (s.guestId === undefined), {
    message: "Send either code or guestId.",
  });
export type ScanInput = z.infer<typeof scanSchema>;

export const recordScansSchema = z
  .object({ scans: z.array(scanSchema).min(1).max(200) })
  .strict();

export const walkInSchema = addGuestSchema
  .omit({ source: true })
  .extend({ key: z.string().min(8).max(64), gate })
  .strict();
export type WalkInInput = z.infer<typeof walkInSchema>;

export const undoCheckinSchema = z
  .object({ guestId: z.string().min(1).max(40), key: z.string().min(8).max(64), gate })
  .strict();
export type UndoCheckinInput = z.infer<typeof undoCheckinSchema>;

export const rosterQuery = z.object({
  since: z.iso
    .datetime({ offset: true })
    .optional()
    .describe("Only guests changed after this time (the `asOf` of the last roster)."),
});

// ---------------------------------------------------------------- responses

export const rosterGuestSchema = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string(),
  company: z.string().nullable(),
  ticket: z.string().nullable(),
  status: z.enum(["registered", "cancelled"]),
  checkedInAt: z.string().nullable(),
  gate: z.string().nullable(),
  codeHash: z.string().describe("SHA-256 of the ticket code, base64url. Never the code itself."),
});
export type RosterGuest = z.infer<typeof rosterGuestSchema>;

export const rosterSchema = z.object({
  asOf: z.string().describe("Send back as `since` to get only what changed."),
  full: z.boolean().describe("True when this is the whole list, false for changes only."),
  guests: z.array(rosterGuestSchema),
});
export type Roster = z.infer<typeof rosterSchema>;

const firstCheckinSchema = z.object({
  at: z.string(),
  gate: z.string().nullable(),
  by: z.string().nullable().describe("Name of the person who scanned them."),
});

export const scanOutcomeSchema = z.object({
  key: z.string(),
  result: z.enum(resultKeys),
  guest: rosterGuestSchema.nullable(),
  firstCheckin: firstCheckinSchema.nullable().describe("For already_in: the check-in that came first."),
  otherEvent: z.object({ title: z.string(), startsAt: z.string().nullable() }).nullable(),
});
export type ScanOutcome = z.infer<typeof scanOutcomeSchema>;

export const recordScansResultSchema = z.object({ results: z.array(scanOutcomeSchema) });

export const checkinStatsSchema = z.object({
  now: z.string().describe("The server's time, to judge 'just now' and 'active' without trusting the phone's clock."),
  registered: z.number(),
  checkedIn: z.number(),
  byTicket: z.array(z.object({ id: z.string(), name: z.string(), registered: z.number(), checkedIn: z.number() })),
  arrivals: z
    .array(z.object({ start: z.string(), count: z.number() }))
    .describe("Check-ins per 15 minutes, over the last four hours that had any."),
  recent: z.array(
    z.object({
      guestId: z.string(),
      name: z.string(),
      ticket: z.string().nullable(),
      gate: z.string().nullable(),
      checkedInAt: z.string(),
    }),
  ),
  staff: z.array(
    z.object({
      userId: z.string(),
      name: z.string(),
      image: z.string().nullable(),
      gate: z.string().nullable(),
      scans: z.number(),
      lastScanAt: z.string(),
    }),
  ),
});
export type CheckinStats = z.infer<typeof checkinStatsSchema>;
