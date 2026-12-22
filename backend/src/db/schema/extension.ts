/**
 * The browser extension and listings on other event platforms (Phase 2).
 *
 *   extension_tokens      one row per browser connected to Iventis. The extension
 *                         sends the token as "Authorization: Bearer <token>"; we
 *                         keep only its SHA-256 hash, so a database copy can't be
 *                         used to act as anyone. A token belongs to one user in
 *                         one workspace, and can be revoked ("Disconnect").
 *   site_packs            the published site pack of each platform (Eventbrite...),
 *                         loaded from backend/site-packs/*.json by `npm run packs:sync`
 *                         and served to the extension as data (D-63).
 *   listings              one event on one platform: its status, its address there,
 *                         and the last fill report.
 *   listing_activity      what happened to listings, newest first on the Sync page
 *                         ("Filled 9 boxes on Eventbrite", "Published", ...).
 *   extension_recordings  recordings of platforms' create-event forms, uploaded by
 *                         the recorder, used to make new site packs.
 *
 * Listing status:
 *   filling   the extension opened the platform's form and is filling it; the organiser hasn't published yet
 *   live      published on the platform; `url` is the public listing
 *   failed    the organiser stopped, or the form had changed too much to fill (drift)
 */
import type { FillReport, Recording, SitePack } from "@iventis/site-pack";
import { boolean, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import { user, workspace } from "./auth.ts";
import { events } from "./events.ts";

const timestamps = {
  createdAt: timestamp({ withTimezone: true, precision: 3 }).notNull().defaultNow(),
  updatedAt: timestamp({ withTimezone: true, precision: 3 })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
};

export const extensionTokens = pgTable(
  "extension_tokens",
  {
    id: text().primaryKey(), // ext_...
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    workspaceId: text()
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    // Which browser, as the organiser will recognise it: "Chrome on Windows"
    label: text().notNull(),
    tokenHash: text().notNull(), // sha256 of the token, hex
    lastUsedAt: timestamp({ withTimezone: true, precision: 3 }),
    revokedAt: timestamp({ withTimezone: true, precision: 3 }),
    ...timestamps,
  },
  (t) => [uniqueIndex("extension_tokens_hash_idx").on(t.tokenHash), index("extension_tokens_user_idx").on(t.userId, t.workspaceId)],
);

export const sitePacks = pgTable("site_packs", {
  id: text().primaryKey(), // the platform id: "eventbrite"
  name: text().notNull(),
  version: text().notNull(),
  status: text().notNull(), // published | retired (drafts are never stored here)
  internal: boolean().notNull().default(false), // served only outside production (the practice platform)
  pack: jsonb().$type<SitePack>().notNull(),
  ...timestamps,
});

export const listings = pgTable(
  "listings",
  {
    id: text().primaryKey(), // lst_...
    workspaceId: text()
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    eventId: text()
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    platform: text().notNull(), // a site pack id
    status: text().notNull(), // filling | live | failed
    url: text(), // the public listing on the platform
    externalId: text(), // the platform's own id for the event
    packVersion: text(),
    // The last page's fill report, so the Sync page can show what needed checking
    lastReport: jsonb().$type<FillReport>(),
    lastError: text(),
    publishedAt: timestamp({ withTimezone: true, precision: 3 }),
    updatedBy: text().references(() => user.id, { onDelete: "set null" }),
    ...timestamps,
  },
  (t) => [uniqueIndex("listings_event_platform_idx").on(t.eventId, t.platform), index("listings_workspace_updated_idx").on(t.workspaceId, t.updatedAt)],
);

export const listingActivity = pgTable(
  "listing_activity",
  {
    id: text().primaryKey(), // lac_...
    workspaceId: text()
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    listingId: text()
      .notNull()
      .references(() => listings.id, { onDelete: "cascade" }),
    eventId: text()
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    platform: text().notNull(),
    // started | filled | drift_blocked | published | failed
    kind: text().notNull(),
    // One line for people: "Filled 9 boxes on Basic info, 2 to check"
    message: text().notNull(),
    actorId: text().references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp({ withTimezone: true, precision: 3 }).notNull().defaultNow(),
  },
  (t) => [index("listing_activity_workspace_idx").on(t.workspaceId, t.createdAt), index("listing_activity_listing_idx").on(t.listingId, t.createdAt)],
);

export const extensionRecordings = pgTable(
  "extension_recordings",
  {
    id: text().primaryKey(), // rec_...
    workspaceId: text()
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    userId: text().references(() => user.id, { onDelete: "set null" }),
    host: text().notNull(),
    pageCount: integer().notNull(),
    recording: jsonb().$type<Recording>().notNull(),
    createdAt: timestamp({ withTimezone: true, precision: 3 }).notNull().defaultNow(),
  },
  (t) => [index("extension_recordings_host_idx").on(t.host, t.createdAt)],
);

