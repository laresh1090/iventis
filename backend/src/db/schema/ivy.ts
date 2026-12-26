/**
 * Ivy watches and the 60-second debrief (guide 27, D-79).
 *
 *   ivy_nudges    what Ivy's daily look found worth saying, one row per thing
 *                 (key = kind plus what it is about, e.g. "pace:evt_…" or
 *                 "tier:tkt_…"). A look that finds it again updates the row
 *                 (new numbers, last_seen_at); a look that no longer finds it
 *                 marks it resolved. Dismissed by the organiser = hidden until
 *                 it resolves and comes back.
 *   ivy_watch     when each workspace was last looked at, so the app knows
 *                 whether today's look has happened.
 *   ivy_debriefs  the AI-written "three changes for next time" of an event's
 *                 debrief, written once and kept (the debrief's numbers are
 *                 worked out again each time; only the AI's words are stored).
 */
import { index, integer, jsonb, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import { user, workspace } from "./auth.ts";
import { events } from "./events.ts";

/** The one thing a nudge offers to do (D-79: one action each). */
export type NudgeAction =
  | { kind: "open"; label: string; href: string }
  | { kind: "tag_people"; label: string; eventId: string; group: "regulars" | "quiet" | "similar" | "doubtful"; tag: string; count: number };

export type DebriefChange = { title: string; detail: string };

export const ivyNudges = pgTable(
  "ivy_nudges",
  {
    id: text().primaryKey(), // ivn_...
    workspaceId: text()
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    eventId: text().references(() => events.id, { onDelete: "cascade" }), // null for a nudge about a platform
    kind: text().notNull(), // see NUDGE_KINDS in src/insights/watch.ts
    key: text().notNull(),
    score: integer().notNull(), // 0-100: how much it matters now; the list is sorted by it
    title: text().notNull(),
    body: text().notNull(),
    action: jsonb().$type<NudgeAction>().notNull(),
    firstSeenAt: timestamp({ withTimezone: true, precision: 3 }).notNull().defaultNow(),
    lastSeenAt: timestamp({ withTimezone: true, precision: 3 }).notNull().defaultNow(),
    dismissedAt: timestamp({ withTimezone: true, precision: 3 }),
    dismissedBy: text().references(() => user.id, { onDelete: "set null" }),
    resolvedAt: timestamp({ withTimezone: true, precision: 3 }),
  },
  (t) => [uniqueIndex("ivy_nudges_workspace_key_idx").on(t.workspaceId, t.key), index("ivy_nudges_open_idx").on(t.workspaceId, t.resolvedAt, t.score)],
);

export const ivyWatch = pgTable("ivy_watch", {
  workspaceId: text()
    .primaryKey()
    .references(() => workspace.id, { onDelete: "cascade" }),
  lookedAt: timestamp({ withTimezone: true, precision: 3 }).notNull(),
  events: integer().notNull(), // upcoming events looked at
  found: integer().notNull(), // nudges open after the look
});

export const ivyDebriefs = pgTable("ivy_debriefs", {
  eventId: text()
    .primaryKey()
    .references(() => events.id, { onDelete: "cascade" }),
  workspaceId: text()
    .notNull()
    .references(() => workspace.id, { onDelete: "cascade" }),
  factsHash: text().notNull(), // sha256 of the facts the words were written from
  changes: jsonb().$type<DebriefChange[]>().notNull(),
  writtenAt: timestamp({ withTimezone: true, precision: 3 }).notNull().defaultNow(),
});
