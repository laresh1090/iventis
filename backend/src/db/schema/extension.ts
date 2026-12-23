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
 *   platform_attendees    the people who booked on a platform, read back by the
 *                         extension from the platform's attendee list (two-way,
 *                         D-72). One row per person per listing, as the platform
 *                         last showed them; each is also a contact, and while
 *                         attending, a guest (registrations.source = the platform).
 *                         Also the people from an organiser's own website or
 *                         form (own_source_id set instead of listing_id).
 *   pack_checks           the nightly checks of each platform's form: one row per
 *                         step per night, as the checker found it (same, minor,
 *                         major, not-recognised, signed-out, unreachable,
 *                         not-checked). Not per workspace: platforms are the same
 *                         for everyone. See @iventis/site-pack checks.ts.
 *   own_sources           registrations the organiser already takes on their own
 *                         website or form, brought in without code (D-73): a list
 *                         on one of their pages the extension learned to read
 *                         (kind "page"), or a private link their form tool sends
 *                         each new registration to (kind "inbox").
 *
 * Listing status:
 *   filling   the extension opened the platform's form and is filling it; the organiser hasn't published yet
 *   live      published on the platform; `url` is the public listing
 *   failed    the organiser stopped, or the form had changed too much to fill (drift)
 */
import type { CheckProblem, FillReport, OwnList, Recording, SitePack } from "@iventis/site-pack";
import { sql } from "drizzle-orm";
import { boolean, check, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import { user, workspace } from "./auth.ts";
import { events } from "./events.ts";
import { contacts, registrations } from "./guests.ts";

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
    // When the extension last read the platform's attendee list ("Bring in guests")
    attendeesReadAt: timestamp({ withTimezone: true, precision: 3 }),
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
    // started | filled | blocked | published | stopped (saveListing's events), or guests (people brought in)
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

export const ownSources = pgTable(
  "own_sources",
  {
    id: text().primaryKey(), // own_...
    workspaceId: text()
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    eventId: text()
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    // page: a list on one of the organiser's pages, read by the extension | inbox: a link their form tool sends to
    kind: text().notNull(),
    // What the organiser calls it: "lagosdesignweek.com", "Typeform"
    name: text().notNull(),
    // page: the address of the list
    url: text(),
    // page: how to read the list (rows and columns the organiser confirmed)
    reader: jsonb().$type<OwnList>(),
    // inbox: sha256 of the link's secret part (looked up on every delivery) ...
    tokenHash: text(),
    // ... and the secret itself, encrypted (lib/secrets.ts), so the link can be shown and copied again
    tokenEnc: text(),
    // When people last came in (a read, or a delivery to the inbox)
    lastReceivedAt: timestamp({ withTimezone: true, precision: 3 }),
    // Why the last delivery or read was refused ("No email address in what the form sent"); null when it worked
    lastError: text(),
    createdBy: text().references(() => user.id, { onDelete: "set null" }),
    ...timestamps,
  },
  (t) => [index("own_sources_event_idx").on(t.eventId), uniqueIndex("own_sources_token_idx").on(t.tokenHash)],
);

export const platformAttendees = pgTable(
  "platform_attendees",
  {
    id: text().primaryKey(), // pat_...
    workspaceId: text()
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    // The listing they booked on; null for people from the organiser's own website or form (ownSourceId)
    listingId: text().references(() => listings.id, { onDelete: "cascade" }),
    ownSourceId: text().references(() => ownSources.id, { onDelete: "cascade" }),
    eventId: text()
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    // The platform (a site pack id), or "own_form" for the organiser's own website or form
    platform: text().notNull(),
    // The platform's id for this attendee, or "<order>:<email>", or the email (see @iventis/site-pack attendees.ts)
    ref: text().notNull(),
    contactId: text()
      .notNull()
      .references(() => contacts.id, { onDelete: "cascade" }),
    // The guest this booking made (or matched). Null when they were never attending, or the guest was deleted.
    registrationId: text().references(() => registrations.id, { onDelete: "set null" }),
    email: text().notNull(),
    name: text().notNull(),
    phone: text(),
    ticketName: text(),
    // attending | cancelled | refunded (as the platform last showed it)
    status: text().notNull(),
    amountPaidMinor: integer(),
    currency: text(),
    orderedAt: timestamp({ withTimezone: true, precision: 3 }),
    // The organiser's own questions on the platform: { "Company": "Paystack" }
    answers: jsonb().$type<Record<string, string>>().notNull().default({}),
    firstSeenAt: timestamp({ withTimezone: true, precision: 3 }).notNull().defaultNow(),
    lastSeenAt: timestamp({ withTimezone: true, precision: 3 }).notNull().defaultNow(),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("platform_attendees_listing_ref_idx").on(t.listingId, t.ref),
    uniqueIndex("platform_attendees_own_source_ref_idx").on(t.ownSourceId, t.ref),
    // A booking belongs to one listing or to one own source, never both or neither.
    check("platform_attendees_one_owner", sql`(${t.listingId} is null) <> (${t.ownSourceId} is null)`),
    index("platform_attendees_event_idx").on(t.eventId, t.platform, t.status),
    index("platform_attendees_registration_idx").on(t.registrationId),
    index("platform_attendees_contact_idx").on(t.contactId),
  ],
);

export const packChecks = pgTable(
  "pack_checks",
  {
    id: text().primaryKey(), // pck_...
    runId: text().notNull(), // pcr_...: every step checked in one night's run
    site: text().notNull(), // a site pack id (no foreign key: the history stays if a pack is removed)
    packVersion: text().notNull(),
    page: text().notNull(),
    pageName: text().notNull(),
    // same | minor | major | not-recognised | signed-out | unreachable | not-checked
    outcome: text().notNull(),
    summary: text().notNull(),
    problems: jsonb().$type<CheckProblem[]>().notNull().default([]),
    url: text(),
    browser: text().notNull(),
    checkedAt: timestamp({ withTimezone: true, precision: 3 }).notNull(),
    createdAt: timestamp({ withTimezone: true, precision: 3 }).notNull().defaultNow(),
  },
  (t) => [index("pack_checks_site_page_idx").on(t.site, t.page, t.checkedAt)],
);
