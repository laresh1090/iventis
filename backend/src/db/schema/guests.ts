/**
 * People: contacts and their registrations for events.
 *
 *   contacts       one person in one workspace, found by email (unique per
 *                  workspace, stored lower-case). Every guest is a contact, so
 *                  the Contacts page shows everyone across all events.
 *   registrations  a contact's place at one event ("a guest"): which ticket,
 *                  where they signed up (source), and a ticket code for the QR
 *                  code used at check-in.
 *
 *   checkin_scans  every scan at the door, good or bad, from every phone: the
 *                  log behind "On the door" and the way offline phones sync
 *                  (each scan carries the phone's own key, so sending it twice
 *                  saves it once).
 *
 * A person can be registered for an event only once (unique event + contact).
 * Cancelling keeps the row (status "cancelled") so history and counts stay true.
 * A guest is "checked in" when registrations.checked_in_at is set; the first
 * scan wins (see services/checkin.ts).
 */
import { sql } from "drizzle-orm";
import { index, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import { user, workspace } from "./auth.ts";
import { events, ticketTypes } from "./events.ts";

const timestamps = {
  createdAt: timestamp({ withTimezone: true, precision: 3 }).notNull().defaultNow(),
  updatedAt: timestamp({ withTimezone: true, precision: 3 })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
};

export const contacts = pgTable(
  "contacts",
  {
    id: text().primaryKey(), // con_...
    workspaceId: text()
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    email: text().notNull(), // always lower-case
    name: text().notNull(),
    phone: text(),
    company: text(),
    jobTitle: text(),
    city: text(),
    notes: text(),
    tags: text()
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    // Where we first met this person (a registration source, see registrations.source)
    firstSource: text().notNull(),
    unsubscribedAt: timestamp({ withTimezone: true, precision: 3 }),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("contacts_workspace_email_idx").on(t.workspaceId, t.email),
    index("contacts_workspace_created_idx").on(t.workspaceId, t.createdAt, t.id),
  ],
);

export const registrations = pgTable(
  "registrations",
  {
    id: text().primaryKey(), // reg_...
    workspaceId: text()
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    eventId: text()
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    contactId: text()
      .notNull()
      .references(() => contacts.id, { onDelete: "cascade" }),
    // A ticket type can't be deleted while guests hold it (services/events.ts),
    // so "set null" only happens when the whole event is deleted anyway.
    ticketTypeId: text().references(() => ticketTypes.id, { onDelete: "set null" }),
    // page | eventbrite | luma | meetup | linkedin | eventio | practice | manual | import | walk_in
    // (a platform id = read back from that platform by the extension, or imported from its CSV by hand)
    source: text().notNull(),
    // For source "page": the ?src= of the link the guest came by ("eventbrite" = from the Eventbrite listing), else null
    channel: text(),
    status: text().notNull().default("registered"), // registered | cancelled
    // Secret code printed as the QR code on the ticket (services/checkin.ts)
    ticketCode: text().notNull(),
    cancelledAt: timestamp({ withTimezone: true, precision: 3 }),
    // Check-in: when they arrived (the phone's clock at the scan), who scanned them, at which gate
    checkedInAt: timestamp({ withTimezone: true, precision: 3 }),
    checkedInBy: text().references(() => user.id, { onDelete: "set null" }),
    checkinGate: text(),
    addedBy: text().references(() => user.id, { onDelete: "set null" }),
    ...timestamps, // createdAt = when they registered
  },
  (t) => [
    uniqueIndex("registrations_event_contact_idx").on(t.eventId, t.contactId),
    uniqueIndex("registrations_ticket_code_idx").on(t.ticketCode),
    index("registrations_event_created_idx").on(t.eventId, t.createdAt, t.id),
    index("registrations_contact_idx").on(t.contactId),
    index("registrations_ticket_type_idx").on(t.ticketTypeId),
    index("registrations_event_checked_in_idx").on(t.eventId, t.checkedInAt),
    index("registrations_event_updated_idx").on(t.eventId, t.updatedAt),
  ],
);

export const checkinScans = pgTable(
  "checkin_scans",
  {
    id: text().primaryKey(), // scn_...
    workspaceId: text()
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    eventId: text()
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    // The phone's own id for this scan (a UUID). Unique, so a resent scan is saved once.
    scanKey: text().notNull(),
    registrationId: text().references(() => registrations.id, { onDelete: "set null" }),
    userId: text().references(() => user.id, { onDelete: "set null" }),
    gate: text(),
    method: text().notNull(), // qr | search | walk_in | undo
    // checked_in | already_in | not_found | other_event | cancelled | undone
    result: text().notNull(),
    scannedAt: timestamp({ withTimezone: true, precision: 3 }).notNull(), // the phone's clock
    createdAt: timestamp({ withTimezone: true, precision: 3 }).notNull().defaultNow(), // when the server got it
  },
  (t) => [
    uniqueIndex("checkin_scans_workspace_key_idx").on(t.workspaceId, t.scanKey),
    index("checkin_scans_event_scanned_idx").on(t.eventId, t.scannedAt),
  ],
);
