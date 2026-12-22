/**
 * Event pages: the public page of each published event, at
 * /e/<workspace slug>/<event slug>, where guests read about it and register.
 *
 *   page_settings  how a workspace's pages look (one row per workspace; no row
 *                  means the defaults). Edited on the Pages screen.
 *   page_views     visits per event per day and channel, counted when the page
 *                  opens in a browser (see services/pages.ts). Feeds "visits"
 *                  and "signed up" on the Pages screen, and analytics later.
 *                  `channel` is the link's ?src= value ("eventbrite" for a
 *                  visit from the Eventbrite listing), "" for a direct visit.
 */
import { boolean, date, integer, pgTable, primaryKey, text, timestamp } from "drizzle-orm/pg-core";
import { workspace } from "./auth.ts";
import { events } from "./events.ts";

export const pageSettings = pgTable("page_settings", {
  workspaceId: text()
    .primaryKey()
    .references(() => workspace.id, { onDelete: "cascade" }),
  theme: text().notNull().default("photo"), // photo | dark | light
  accent: text().notNull().default("#0E8F62"), // the button colour, one of PAGE_ACCENTS
  showCountdown: boolean().notNull().default(true),
  showGoing: boolean().notNull().default(true),
  // Both this and the event's own showTicketsLeft must be on for "Only 9 left" to show.
  showTicketsLeft: boolean().notNull().default(true),
  updatedAt: timestamp({ withTimezone: true, precision: 3 })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

export const pageViews = pgTable(
  "page_views",
  {
    workspaceId: text()
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    eventId: text()
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    day: date().notNull(), // UTC day
    channel: text().notNull().default(""), // ?src= of the link followed ("" = direct)
    views: integer().notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.eventId, t.day, t.channel] })],
);
