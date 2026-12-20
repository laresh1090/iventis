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
 * A person can be registered for an event only once (unique event + contact).
 * Cancelling keeps the row (status "cancelled") so history and counts stay true.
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
    // page | eventbrite | luma | meetup | linkedin | manual | import | walk_in
    source: text().notNull(),
    status: text().notNull().default("registered"), // registered | cancelled
    // Secret code printed as the QR code on the ticket (check-in, next slice)
    ticketCode: text().notNull(),
    cancelledAt: timestamp({ withTimezone: true, precision: 3 }),
    addedBy: text().references(() => user.id, { onDelete: "set null" }),
    ...timestamps, // createdAt = when they registered
  },
  (t) => [
    uniqueIndex("registrations_event_contact_idx").on(t.eventId, t.contactId),
    uniqueIndex("registrations_ticket_code_idx").on(t.ticketCode),
    index("registrations_event_created_idx").on(t.eventId, t.createdAt, t.id),
    index("registrations_contact_idx").on(t.contactId),
    index("registrations_ticket_type_idx").on(t.ticketTypeId),
  ],
);
