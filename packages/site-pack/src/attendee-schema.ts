/**
 * The attendee record as the API checks it (POST /extension/events/{id}/listings/{platform}/attendees).
 * The extension builds records with toAttendees() (attendees.ts), which
 * already keeps to these limits; the API checks again because it trusts no
 * client.
 */
import { z } from "zod";
import { ATTENDEE_LIMITS, ATTENDEE_STATUSES } from "./attendees.ts";

export const attendeeRecordSchema = z
  .object({
    ref: z.string().trim().min(1).max(ATTENDEE_LIMITS.ref),
    name: z.string().trim().min(1).max(ATTENDEE_LIMITS.name),
    email: z.string().trim().toLowerCase().max(254).regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, "Not an email address."),
    phone: z.string().trim().max(ATTENDEE_LIMITS.phone).nullable(),
    ticket: z.string().trim().max(ATTENDEE_LIMITS.ticket).nullable(),
    orderedAt: z.iso.datetime({ offset: true }).nullable(),
    amountPaid: z.int().min(0).max(1_000_000_000_00).nullable(),
    currency: z.string().regex(/^[A-Z]{3}$/).nullable(),
    status: z.enum(ATTENDEE_STATUSES),
    answers: z
      .record(z.string().max(ATTENDEE_LIMITS.answerLabel), z.string().max(ATTENDEE_LIMITS.answerValue))
      .refine((a) => Object.keys(a).length <= ATTENDEE_LIMITS.answers, `At most ${ATTENDEE_LIMITS.answers} answers.`),
  })
  .strict();
export type AttendeeRecordInput = z.infer<typeof attendeeRecordSchema>;
