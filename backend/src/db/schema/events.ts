/**
 * Events and what belongs to one event: ticket types and agenda items.
 *
 * Every row carries workspace_id, and every query filters by it, so one
 * workspace can never see another's events (see services/events.ts).
 *
 * Times: starts_at / ends_at are exact moments (timestamptz, stored in UTC).
 * `timezone` (e.g. "Africa/Lagos") says how to show them to people.
 * Money: price_minor is an integer in the smallest unit (kobo, cents), with
 * the event's `currency` (D-10).
 */
import { sql } from "drizzle-orm";
import { boolean, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import { user, workspace } from "./auth.ts";

const timestamps = {
  createdAt: timestamp({ withTimezone: true, precision: 3 }).notNull().defaultNow(),
  updatedAt: timestamp({ withTimezone: true, precision: 3 })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
};

/** What the registration form asks, besides name and email (always asked). */
export type RegistrationForm = { phone: boolean; company: boolean };

export const events = pgTable(
  "events",
  {
    id: text().primaryKey(), // evt_...
    workspaceId: text()
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    // Basics
    title: text().notNull(),
    slug: text().notNull(), // unique inside one workspace; used in public page URLs
    category: text(), // conference | meetup | workshop | concert | party | panel
    format: text().notNull().default("in_person"), // in_person | online | hybrid
    summary: text(),
    description: text(),
    tags: text()
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    // Date and time
    startsAt: timestamp({ withTimezone: true, precision: 3 }),
    endsAt: timestamp({ withTimezone: true, precision: 3 }),
    timezone: text().notNull().default("Africa/Lagos"),
    // Location
    venueName: text(),
    address: text(),
    city: text(),
    onlineUrl: text(), // only sent to registered guests
    // Tickets
    currency: text().notNull().default("NGN"),
    showTicketsLeft: boolean().notNull().default(true),
    absorbFees: boolean().notNull().default(false),
    // Media: "library:<name>" for a picture from our library, or "file:<fil_id>" for an upload
    cover: text(),
    registrationForm: jsonb()
      .$type<RegistrationForm>()
      .notNull()
      .default({ phone: true, company: true }),
    // Where the organiser wants it listed (the extension uses this in Phase 2)
    platforms: text()
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    // Lifecycle
    status: text().notNull().default("draft"), // draft | published | archived
    publishedAt: timestamp({ withTimezone: true, precision: 3 }),
    createdBy: text().references(() => user.id, { onDelete: "set null" }),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("events_workspace_slug_idx").on(t.workspaceId, t.slug),
    index("events_workspace_created_idx").on(t.workspaceId, t.createdAt, t.id),
    index("events_workspace_starts_idx").on(t.workspaceId, t.startsAt),
  ],
);

export const ticketTypes = pgTable(
  "ticket_types",
  {
    id: text().primaryKey(), // tkt_...
    workspaceId: text()
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    eventId: text()
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    name: text().notNull(),
    priceMinor: integer().notNull().default(0), // 0 = free
    capacity: integer(), // null = unlimited
    salesStart: timestamp({ withTimezone: true, precision: 3 }),
    salesEnd: timestamp({ withTimezone: true, precision: 3 }),
    // Hidden tickets never show on the event page; only the team can give them (guests, imports, walk-ins).
    hidden: boolean().notNull().default(false),
    position: integer().notNull().default(0),
    ...timestamps,
  },
  (t) => [index("ticket_types_event_idx").on(t.eventId, t.position)],
);

export const agendaItems = pgTable(
  "agenda_items",
  {
    id: text().primaryKey(), // agd_...
    workspaceId: text()
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    eventId: text()
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    time: text(), // "18:45", local to the event's time zone
    title: text().notNull(),
    position: integer().notNull().default(0),
    ...timestamps,
  },
  (t) => [index("agenda_items_event_idx").on(t.eventId, t.position)],
);

/**
 * Speakers and hosts shown on the event page ("Speakers & hosts" in the builder).
 * `photo` is "file:<fil_id>" (an uploaded picture of this workspace) or null.
 */
export const speakers = pgTable(
  "speakers",
  {
    id: text().primaryKey(), // spk_...
    workspaceId: text()
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    eventId: text()
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    name: text().notNull(),
    role: text(), // "VP Product, Paystack" or "Host · Lagos Founders"
    bio: text(),
    photo: text(),
    position: integer().notNull().default(0),
    ...timestamps,
  },
  (t) => [index("speakers_event_idx").on(t.eventId, t.position)],
);
