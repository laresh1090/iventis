# 10. Check-in: QR tickets, the door phone, offline scans and live numbers

**Goal:** guests get a ticket page with a QR code. At the door, staff open the Check-in page on a phone, scan tickets with the camera (or find people by name), register walk-ins and undo mistakes. The page keeps working with no connection and sends the scans when the connection comes back. Organisers watch live numbers: arrived, per ticket, arrivals every 15 minutes, latest arrivals and who is scanning. Check-in data then fills the Contacts page's turnout and the No-shows segment.
**Time:** about 5–6 hours.
**Before you start:** guide 09 is done, `npm test` passes (82 tests) and `npm run db:seed` ends with `... with 8 events and 1388 guests`.

## What you will build

```
Guest's phone                         Door phone (Check-in page)                     Server
─────────────                         ──────────────────────────                     ──────
/t/<code>  ticket page with a QR  ──▶  camera reads "https://…/t/<code>"
                                       ticketCodeFrom() → <code>
                                       online?  ── POST /events/{id}/checkin/scans ──▶ first scan wins, logged
                                       offline? judge from the roster, queue it,
                                                send the queue later (same endpoint)
                                       roster   ── GET  /events/{id}/checkin/roster ─▶ guests + SHA-256 of codes
                                       numbers  ── GET  /events/{id}/checkin/stats  ─▶ every 5 s
                                       walk-in  ── POST /events/{id}/checkin/walk-in
                                       undo     ── POST /events/{id}/checkin/undo

Database: registrations.checked_in_at / checked_in_by / checkin_gate, and a new checkin_scans log.
```

Words used in this guide:
- **Ticket code:** the secret 24-character code every registration got in guide 08 (`registrations.ticket_code`). Whoever has it holds the ticket, like a boarding pass.
- **Ticket page:** `/t/<code>`, public (no login). The QR code on it holds the page's own address, so any phone camera opens the ticket, and our scanner pulls the code out of the address.
- **Roster:** the guest list the door phone keeps on itself: names, tickets, status, check-in time, and a **fingerprint** of each ticket code.
- **Fingerprint (hash):** SHA-256 of the code, written in base64url. The same code always gives the same fingerprint, but the fingerprint can't be turned back into the code. The phone hashes what it scans and looks the fingerprint up. A lost phone therefore never leaks usable tickets.
- **Scan key:** a random id (a UUID) the phone gives each scan. The server stores it, and a scan sent twice (say, the connection dropped before the answer came back) is saved once and gets the same answer. This property is called **idempotency**.
- **First scan wins:** a guest's check-in time is their *earliest* scan, by the phone's clock. A phone that was offline at 9:40 and syncs at 10:00 still beats another phone's online scan at 9:45.
- **Tracked event:** a finished event where at least one guest was checked in. Only tracked events say anything about who came; an event run without check-in must not make all its guests "no-shows".

Decisions for this guide: D-37 to D-42 in `DECISIONS.md`.

---

## Step 1: Database: check-in columns and the scan log

Three new columns on `registrations` say whether, when, where and by whom a guest was checked in. A new table, `checkin_scans`, keeps every scan, good or bad, from every phone. It drives "On the door" (who is scanning, how many), keeps the scan keys for idempotency, and is an audit trail ("who let this person in?").

Replace `backend/src/db/schema/guests.ts`:

```ts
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
    // page | eventbrite | luma | meetup | linkedin | manual | import | walk_in
    source: text().notNull(),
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
```

Notes:
- `checked_in_at` is the **phone's** time of the scan (clamped so it is never in the future; Step 4), not the time the server received it. An offline scan at 9:40 synced at 10:00 shows 9:40.
- The index on `(event_id, updated_at)` makes "what changed since my last roster?" fast (Step 4).
- The unique index on `(workspace_id, scan_key)` is what makes a resent scan harmless.

Add the new id prefix in `backend/src/lib/id.ts` (`"scn"`):

```ts
/**
 * Ids for our own tables: a short prefix that says what the id is, then 20
 * random characters. Example: "evt_3k9x2m7qa1b8c4d6e0fz".
 *
 * Why a prefix: an id seen in a log, URL or support message tells you at once
 * which table it belongs to. Why random (not 1, 2, 3...): nobody can guess
 * other ids or count how many events exist.
 */
import { randomBytes } from "node:crypto";

const ALPHABET = "0123456789abcdefghijklmnopqrstuvwxyz";

export type IdPrefix = "evt" | "tkt" | "agd" | "con" | "reg" | "scn";

export function newId(prefix: IdPrefix): string {
  const bytes = randomBytes(20);
  let out = "";
  // 36 does not divide 256 evenly; dropping bytes >= 252 keeps every character equally likely.
  for (const b of bytes) if (b < 252) out += ALPHABET[b % 36];
  while (out.length < 20) {
    const [b] = randomBytes(1);
    if (b! < 252) out += ALPHABET[b! % 36];
  }
  return `${prefix}_${out}`;
}

/**
 * A secret that must be unguessable, e.g. the ticket code behind a guest's QR
 * code: 18 random bytes (144 bits) as 24 URL-safe characters.
 */
export function newSecret(): string {
  return randomBytes(18).toString("base64url");
}
```

Generate the migration (in `iventis/backend`):

```
npx drizzle-kit generate --name checkin
```

Check: a new file `backend/src/db/migrations/0004_checkin.sql` that looks like this:

```sql
CREATE TABLE "checkin_scans" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"event_id" text NOT NULL,
	"scan_key" text NOT NULL,
	"registration_id" text,
	"user_id" text,
	"gate" text,
	"method" text NOT NULL,
	"result" text NOT NULL,
	"scanned_at" timestamp (3) with time zone NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "registrations" ADD COLUMN "checked_in_at" timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "registrations" ADD COLUMN "checked_in_by" text;--> statement-breakpoint
ALTER TABLE "registrations" ADD COLUMN "checkin_gate" text;--> statement-breakpoint
ALTER TABLE "checkin_scans" ADD CONSTRAINT "checkin_scans_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "checkin_scans" ADD CONSTRAINT "checkin_scans_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "checkin_scans" ADD CONSTRAINT "checkin_scans_registration_id_registrations_id_fk" FOREIGN KEY ("registration_id") REFERENCES "public"."registrations"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "checkin_scans" ADD CONSTRAINT "checkin_scans_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "checkin_scans_workspace_key_idx" ON "checkin_scans" USING btree ("workspace_id","scan_key");--> statement-breakpoint
CREATE INDEX "checkin_scans_event_scanned_idx" ON "checkin_scans" USING btree ("event_id","scanned_at");--> statement-breakpoint
ALTER TABLE "registrations" ADD CONSTRAINT "registrations_checked_in_by_user_id_fk" FOREIGN KEY ("checked_in_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "registrations_event_checked_in_idx" ON "registrations" USING btree ("event_id","checked_in_at");--> statement-breakpoint
CREATE INDEX "registrations_event_updated_idx" ON "registrations" USING btree ("event_id","updated_at");
```

Apply it to the development database: `npm run db:migrate` (in `iventis/backend`). Check: `migrations applied successfully!`. The test database gets it automatically the next time the tests run (guide 06, `tests/global-setup.ts`).

## Step 2: Permission for walk-ins

Door staff could only `checkin:scan`. Registering a walk-in creates a guest, which normally needs `guest:write`, a permission door staff must not get (they could then edit the whole list). Instead there is a narrow new action, `checkin:walk_in`, that every role has. The walk-in endpoint (Step 5) only ever adds a person with the source "Walk-in" and checks them in.

Replace `backend/src/auth/permissions.ts`:

```ts
/**
 * Workspace roles and what each one may do.
 *
 * A "statement" lists the actions possible on one kind of thing.
 * A role is a subset of those actions. Every API route checks the caller's
 * role against these lists, so permissions are defined here and nowhere else.
 *
 *   organiser   everything, including billing and deleting the workspace
 *   editor      events, guests, emails, contacts, listings; no billing or team
 *   door_staff  check-in only (can read events and guests to find people, and
 *               register walk-ins at the door)
 */
import { createAccessControl } from "better-auth/plugins/access";
import { defaultStatements } from "better-auth/plugins/organization/access";

export const statements = {
  // Built-in workspace actions (team, invitations, the workspace itself)
  ...defaultStatements,
  // Iventis actions
  event: ["read", "write", "publish", "delete"],
  guest: ["read", "write", "import", "export"],
  checkin: ["scan", "walk_in"],
  listing: ["read", "write", "publish"],
  email: ["read", "write", "send"],
  contact: ["read", "write", "export"],
  billing: ["manage"],
} as const;

export const ac = createAccessControl(statements);

export const organiser = ac.newRole({
  organization: ["update", "delete"],
  member: ["create", "update", "delete"],
  invitation: ["create", "cancel"],
  team: ["create", "update", "delete"],
  ac: ["create", "read", "update", "delete"],
  event: ["read", "write", "publish", "delete"],
  guest: ["read", "write", "import", "export"],
  checkin: ["scan", "walk_in"],
  listing: ["read", "write", "publish"],
  email: ["read", "write", "send"],
  contact: ["read", "write", "export"],
  billing: ["manage"],
});

export const editor = ac.newRole({
  event: ["read", "write", "publish"],
  guest: ["read", "write", "import", "export"],
  checkin: ["scan", "walk_in"],
  listing: ["read", "write", "publish"],
  email: ["read", "write", "send"],
  contact: ["read", "write", "export"],
});

export const doorStaff = ac.newRole({
  event: ["read"],
  guest: ["read"],
  checkin: ["scan", "walk_in"],
});

/** Role names as stored in the database. */
export const roles = { organiser, editor, door_staff: doorStaff };
export type RoleName = keyof typeof roles;

/**
 * A permission to check, e.g. { event: ["write"] } or { organization: ["update"] }.
 * Only actions listed in `statements` above are accepted (TypeScript checks it).
 */
export type Permission = {
  [K in keyof typeof statements]?: ReadonlyArray<(typeof statements)[K][number]>;
};

/**
 * Role names from a membership row. Better Auth stores several roles as
 * "editor,door_staff"; unknown names are ignored (they grant nothing).
 */
export function parseRoles(stored: string | null | undefined): RoleName[] {
  return (stored ?? "")
    .split(",")
    .map((r) => r.trim())
    .filter((r): r is RoleName => Object.hasOwn(roles, r));
}

type AnyRole = { authorize: (request: Permission) => { success: boolean } };

/** True when at least one of the roles allows every action in `permission`. */
export function can(roleNames: readonly RoleName[], permission: Permission): boolean {
  return roleNames.some((name) => (roles[name] as unknown as AnyRole).authorize(permission).success);
}

/** Everything the roles allow, merged: { event: ["read", "write"], ... }. */
export function permissionsOf(roleNames: readonly RoleName[]): Record<string, string[]> {
  const merged: Record<string, Set<string>> = {};
  for (const name of roleNames) {
    const granted = (roles[name] as unknown as { statements: Record<string, readonly string[]> }).statements;
    for (const [resource, actions] of Object.entries(granted)) {
      merged[resource] ??= new Set();
      for (const action of actions) merged[resource].add(action);
    }
  }
  return Object.fromEntries(Object.entries(merged).map(([k, v]) => [k, [...v]]));
}
```

In `backend/tests/permissions.test.ts`, the merged permissions now include the new action: `expect(merged.checkin).toEqual(["scan", "walk_in"]);`.

## Step 3: Request and response shapes

Create `backend/src/schemas/checkin.ts`. It is browser-safe (no Node imports), because the door page uses `ticketCodeFrom()` too:

```ts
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
```

Things to notice:
- `ticketCodeFrom()` accepts the full ticket address (with a trailing slash, a query string or spaces around it) or the bare code, and refuses anything else, so a restaurant-menu QR code is "not valid" instead of a database lookup.
- A scan sends **either** `code` (from a QR code) **or** `guestId` (found by name), never both (`refine`).
- At most 200 scans per request: a phone that was offline for a long time sends its queue in several batches.
- `walkInSchema` reuses guide 08's `addGuestSchema` (same name and email rules), minus `source` (always `walk_in`), plus `key` and `gate`.

The guest list on the event page now shows check-in times and links each guest's ticket, so `GuestDto` gains three fields. In `backend/src/schemas/guest.ts`, `guestSchema` ends with `checkedInAt`, `checkinGate` and `ticketCode`:

```ts
/**
 * Shapes of guest data going in and out of the API.
 * Browser-safe: the event page imports the source labels from here.
 *
 * A "guest" is a registration (one person at one event) shown together with
 * the contact's name and email.
 */
import { z } from "zod";

/** Where a guest came from, with the label the pages show. */
export const GUEST_SOURCES = {
  page: "Your page",
  eventbrite: "Eventbrite",
  luma: "Luma",
  meetup: "Meetup",
  linkedin: "LinkedIn",
  manual: "Added by you",
  import: "Imported",
  walk_in: "Walk-in",
} as const;
export type GuestSource = keyof typeof GUEST_SOURCES;
const sourceKeys = Object.keys(GUEST_SOURCES) as [GuestSource, ...GuestSource[]];

/** Sources an organiser may set when adding or importing ("page" is only for the public registration page). */
const ORGANISER_SOURCES = ["manual", "walk_in", "import", "eventbrite", "luma", "meetup", "linkedin"] as const;

/** At most this many rows per CSV import. */
export const MAX_IMPORT_ROWS = 5000;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** Lower-cases and trims; null when it is not a usable address. */
export function normaliseEmail(value: string): string | null {
  const email = value.trim().toLowerCase();
  return email.length <= 254 && EMAIL_RE.test(email) ? email : null;
}

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Use ${max} characters or fewer.`)
    .transform((v) => (v === "" ? null : v))
    .nullable()
    .optional();

export const guestParamsSchema = z.object({
  id: z.string().min(1).max(100).describe("The event id (evt_...) or its slug."),
  guestId: z.string().min(1).max(40).describe("The guest's id (reg_...)."),
});

export const addGuestSchema = z
  .object({
    email: z.string().trim().toLowerCase().max(254).regex(EMAIL_RE, "Enter a valid email address."),
    name: z.string().trim().min(1, "Enter the guest's name.").max(120),
    phone: optionalText(40),
    company: optionalText(120),
    jobTitle: optionalText(120),
    ticketTypeId: z
      .string()
      .max(40)
      .nullable()
      .optional()
      .describe("Leave out to use the event's only ticket type, if it has exactly one."),
    source: z.enum(ORGANISER_SOURCES).default("manual"),
  })
  .strict();
export type AddGuestInput = z.infer<typeof addGuestSchema>;

export const GUEST_STATUSES = ["registered", "cancelled"] as const;

export const listGuestsQuery = z.object({
  q: z.string().trim().max(100).optional().describe("Search in name, email and company."),
  source: z.enum(sourceKeys).optional(),
  status: z.enum([...GUEST_STATUSES, "all"]).default("registered"),
  ticketTypeId: z.string().max(40).optional(),
});

export const importGuestsSchema = z
  .object({
    csv: z
      .string()
      .min(1, "The file is empty.")
      .max(3_000_000, "The file is too big. Split it into files under 3 MB."),
    ticketTypeId: z
      .string()
      .max(40)
      .nullable()
      .optional()
      .describe("Ticket for rows without a ticket column. Leave out to use the event's only ticket type."),
    source: z.enum(ORGANISER_SOURCES).default("import").describe("e.g. eventbrite when the file is an Eventbrite export"),
    dryRun: z.boolean().default(false).describe("Check the file and report what would happen, without saving."),
  })
  .strict();
export type ImportGuestsInput = z.infer<typeof importGuestsSchema>;

export const guestSchema = z.object({
  id: z.string(),
  contactId: z.string(),
  name: z.string(),
  email: z.string(),
  phone: z.string().nullable(),
  company: z.string().nullable(),
  jobTitle: z.string().nullable(),
  ticket: z.object({ id: z.string(), name: z.string() }).nullable(),
  source: z.enum(sourceKeys),
  status: z.enum(GUEST_STATUSES),
  registeredAt: z.string(),
  cancelledAt: z.string().nullable(),
  checkedInAt: z.string().nullable().describe("When they arrived; null until checked in."),
  checkinGate: z.string().nullable(),
  ticketCode: z.string().describe("The secret behind their QR code. Their ticket is at /t/{ticketCode}."),
});
export type GuestDto = z.infer<typeof guestSchema>;

export const guestPageSchema = z.object({
  data: z.array(guestSchema),
  nextCursor: z.string().nullable(),
  total: z.number().describe("How many guests match the filters, across all pages."),
});

/** Which CSV column was used for each field (null = not found). */
const columnsSchema = z.object({
  email: z.string().nullable(),
  name: z.string().nullable(),
  firstName: z.string().nullable(),
  lastName: z.string().nullable(),
  phone: z.string().nullable(),
  company: z.string().nullable(),
  jobTitle: z.string().nullable(),
  city: z.string().nullable(),
  ticket: z.string().nullable(),
});
export type ImportColumns = z.infer<typeof columnsSchema>;

export const importResultSchema = z.object({
  dryRun: z.boolean(),
  rows: z.number().describe("Data rows in the file (header not counted)."),
  columns: columnsSchema,
  added: z.number().describe("Guests added (or would be added, in a dry run)."),
  alreadyRegistered: z.number(),
  newContacts: z.number(),
  skipped: z.array(z.object({ row: z.number(), reason: z.string() })).describe("The first 50 skipped rows."),
  skippedCount: z.number(),
});
export type ImportResult = z.infer<typeof importResultSchema>;
```

and `backend/src/services/guests.ts` selects them and adds a "Checked in" column to the CSV export:

```ts
/**
 * Guest service: list, add, cancel, import from CSV, export to CSV.
 *
 * Rules that hold for every function here:
 *   - the event is found inside the caller's workspace (404 otherwise), and every
 *     query filters by workspace, like the event service;
 *   - every guest is also a contact: people are matched by email (lower-case), so
 *     the same person at three events is one contact with three registrations;
 *   - existing contact details are never overwritten by a guest form or an import,
 *     only empty ones are filled in (the organiser may have corrected them);
 *   - a ticket type never ends up with more guests than its quantity: the ticket
 *     rows are locked while guests are added, so two requests can't both take the
 *     last place;
 *   - archived events take no new guests.
 */
import { and, asc, count, desc, eq, ilike, or, sql, type SQL } from "drizzle-orm";
import { db } from "../db/client.ts";
import { contacts, events, registrations, ticketTypes } from "../db/schema/index.ts";
import type { WorkspaceContext } from "../api/context.ts";
import { errors } from "../api/errors.ts";
import { beforeCursor, decodeCursor, toPage, type PageQuery } from "../api/pagination.ts";
import { toCsv } from "../lib/csv.ts";
import { newId, newSecret } from "../lib/id.ts";
import {
  GUEST_SOURCES,
  type AddGuestInput,
  type GuestDto,
  type GuestSource,
  type ImportGuestsInput,
  type ImportResult,
} from "../schemas/guest.ts";
import { findEventRow, type Tx } from "./events.ts";
import { readPeopleCsv, upsertContacts, withDryRun } from "./people.ts";

type EventRow = typeof events.$inferSelect;
type TicketRow = typeof ticketTypes.$inferSelect;

// ---------------------------------------------------------------- reading

const guestColumns = {
  id: registrations.id,
  contactId: registrations.contactId,
  name: contacts.name,
  email: contacts.email,
  phone: contacts.phone,
  company: contacts.company,
  jobTitle: contacts.jobTitle,
  ticketId: ticketTypes.id,
  ticketName: ticketTypes.name,
  source: registrations.source,
  status: registrations.status,
  createdAt: registrations.createdAt,
  cancelledAt: registrations.cancelledAt,
  checkedInAt: registrations.checkedInAt,
  checkinGate: registrations.checkinGate,
  ticketCode: registrations.ticketCode,
};
type GuestRow = { [K in keyof typeof guestColumns]: (typeof guestColumns)[K]["_"]["data"] | null } & {
  id: string;
  contactId: string;
  createdAt: Date;
  ticketCode: string;
};

function toGuest(r: GuestRow): GuestDto {
  return {
    id: r.id,
    contactId: r.contactId,
    name: r.name ?? "",
    email: r.email ?? "",
    phone: r.phone,
    company: r.company,
    jobTitle: r.jobTitle,
    ticket: r.ticketId && r.ticketName ? { id: r.ticketId, name: r.ticketName } : null,
    source: r.source as GuestSource,
    status: r.status as GuestDto["status"],
    registeredAt: r.createdAt.toISOString(),
    cancelledAt: r.cancelledAt?.toISOString() ?? null,
    checkedInAt: r.checkedInAt?.toISOString() ?? null,
    checkinGate: r.checkinGate,
    ticketCode: r.ticketCode,
  };
}

/** Guests of one event joined with their contact and ticket type. */
function selectGuests(tx: Tx | typeof db = db) {
  return tx
    .select(guestColumns)
    .from(registrations)
    .innerJoin(contacts, eq(contacts.id, registrations.contactId))
    .leftJoin(ticketTypes, eq(ticketTypes.id, registrations.ticketTypeId));
}

export type GuestFilters = {
  q?: string;
  source?: GuestSource;
  status: "registered" | "cancelled" | "all";
  ticketTypeId?: string;
};

function filtersWhere(event: EventRow, f: GuestFilters): SQL | undefined {
  const pattern = f.q ? `%${f.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%` : null;
  return and(
    eq(registrations.workspaceId, event.workspaceId),
    eq(registrations.eventId, event.id),
    f.status === "all" ? undefined : eq(registrations.status, f.status),
    f.source ? eq(registrations.source, f.source) : undefined,
    f.ticketTypeId ? eq(registrations.ticketTypeId, f.ticketTypeId) : undefined,
    pattern
      ? or(ilike(contacts.name, pattern), ilike(contacts.email, pattern), ilike(contacts.company, pattern))
      : undefined,
  );
}

/** GET /events/{id}/guests: newest first, with the total for "Showing 6 of 412". */
export async function listGuests(ctx: WorkspaceContext, eventRef: string, query: PageQuery & GuestFilters) {
  const event = await findEventRow(ctx, eventRef);
  const where = filtersWhere(event, query);
  const cursor = decodeCursor(query.cursor);
  const [rows, [totalRow]] = await Promise.all([
    selectGuests()
      .where(and(where, beforeCursor(registrations.createdAt, registrations.id, cursor)))
      .orderBy(desc(registrations.createdAt), desc(registrations.id))
      .limit(query.limit + 1),
    db
      .select({ n: count() })
      .from(registrations)
      .innerJoin(contacts, eq(contacts.id, registrations.contactId))
      .where(where),
  ]);
  const page = toPage(rows as GuestRow[], query.limit, (r) => r, toGuest);
  return { ...page, total: totalRow?.n ?? 0 };
}

async function getGuest(tx: Tx | typeof db, event: EventRow, guestId: string): Promise<GuestDto> {
  const [row] = await selectGuests(tx)
    .where(and(eq(registrations.eventId, event.id), eq(registrations.id, guestId)))
    .limit(1);
  if (!row) throw errors.notFound("guest_not_found", "Guest not found.");
  return toGuest(row as GuestRow);
}

// ---------------------------------------------------------------- shared write helpers

function assertOpen(event: EventRow) {
  if (event.status === "archived") {
    throw errors.businessRule("event_archived", "Archived events can't take new guests.");
  }
}

/** The event's ticket types, locked until the transaction ends (see the capacity rule above). */
async function lockTickets(tx: Tx, eventId: string): Promise<TicketRow[]> {
  return tx
    .select()
    .from(ticketTypes)
    .where(eq(ticketTypes.eventId, eventId))
    .orderBy(asc(ticketTypes.position))
    .for("update");
}

/** The ticket a guest gets when none is named: the event's only ticket type, if it has exactly one. */
function pickTicket(tickets: TicketRow[], ticketTypeId: string | null | undefined): TicketRow | null {
  if (ticketTypeId) {
    const ticket = tickets.find((t) => t.id === ticketTypeId);
    if (!ticket) throw errors.businessRule("ticket_not_found", "That ticket type doesn't belong to this event.");
    return ticket;
  }
  if (ticketTypeId === null) return null;
  return tickets.length === 1 ? tickets[0]! : null;
}

/** Refuses (422, rolling everything back) when a ticket type now has more guests than its quantity. */
async function assertCapacity(tx: Tx, eventId: string, tickets: TicketRow[]) {
  const limited = tickets.filter((t) => t.capacity !== null);
  if (limited.length === 0) return;
  const rows = await tx
    .select({ ticketTypeId: registrations.ticketTypeId, n: count() })
    .from(registrations)
    .where(and(eq(registrations.eventId, eventId), eq(registrations.status, "registered")))
    .groupBy(registrations.ticketTypeId);
  for (const t of limited) {
    const n = rows.find((r) => r.ticketTypeId === t.id)?.n ?? 0;
    if (n > t.capacity!) {
      throw errors.businessRule(
        "sold_out",
        n - t.capacity! === 1
          ? `"${t.name}" is sold out (${t.capacity} of ${t.capacity} taken).`
          : `Not enough places on "${t.name}": it has ${t.capacity}, and this would make ${n}.`,
        { ticketTypeId: t.id, capacity: t.capacity, wouldBe: n },
      );
    }
  }
}

/**
 * Registers contacts for the event. People already registered are left as they
 * are; people who had cancelled are registered again with the new ticket.
 * Returns the contact ids that were added (or re-added).
 */
async function register(
  tx: Tx,
  ctx: WorkspaceContext,
  event: EventRow,
  entries: { contactId: string; ticketTypeId: string | null }[],
  source: GuestSource,
): Promise<Set<string>> {
  const added = new Set<string>();
  for (let i = 0; i < entries.length; i += 500) {
    const chunk = entries.slice(i, i + 500);
    const inserted = await tx
      .insert(registrations)
      .values(
        chunk.map((e) => ({
          id: newId("reg"),
          workspaceId: ctx.workspace.id,
          eventId: event.id,
          contactId: e.contactId,
          ticketTypeId: e.ticketTypeId,
          source,
          ticketCode: newSecret(),
          addedBy: ctx.user.id,
        })),
      )
      .onConflictDoNothing({ target: [registrations.eventId, registrations.contactId] })
      .returning({ contactId: registrations.contactId });
    for (const r of inserted) added.add(r.contactId);

    // Those that were not inserted already have a row; bring back the cancelled ones.
    for (const e of chunk.filter((c) => !added.has(c.contactId))) {
      const back = await tx
        .update(registrations)
        .set({ status: "registered", cancelledAt: null, ticketTypeId: e.ticketTypeId, source, createdAt: sql`now()` })
        .where(
          and(
            eq(registrations.eventId, event.id),
            eq(registrations.contactId, e.contactId),
            eq(registrations.status, "cancelled"),
          ),
        )
        .returning({ contactId: registrations.contactId });
      if (back.length) added.add(e.contactId);
    }
  }
  return added;
}

// ---------------------------------------------------------------- add and cancel

/** POST /events/{id}/guests: add one guest (409 if already registered). */
export async function addGuest(ctx: WorkspaceContext, eventRef: string, input: AddGuestInput): Promise<GuestDto> {
  return db.transaction(async (tx) => {
    const event = await findEventRow(ctx, eventRef, tx);
    assertOpen(event);
    const tickets = await lockTickets(tx, event.id);
    const ticket = pickTicket(tickets, input.ticketTypeId);
    const people = await upsertContacts(tx, ctx.workspace.id, [input], input.source);
    const contactId = people.get(input.email)!.id;
    const added = await register(tx, ctx, event, [{ contactId, ticketTypeId: ticket?.id ?? null }], input.source);
    if (!added.has(contactId)) {
      const [existing] = await tx
        .select({ id: registrations.id })
        .from(registrations)
        .where(and(eq(registrations.eventId, event.id), eq(registrations.contactId, contactId)));
      throw errors.conflict("already_registered", `${input.email} is already on the guest list.`, {
        guestId: existing?.id,
      });
    }
    await assertCapacity(tx, event.id, tickets);
    const [row] = await tx
      .select({ id: registrations.id })
      .from(registrations)
      .where(and(eq(registrations.eventId, event.id), eq(registrations.contactId, contactId)));
    return getGuest(tx, event, row!.id);
  });
}

/** POST /events/{id}/guests/{guestId}/cancel: frees the place; the row is kept for history. */
export async function cancelGuest(ctx: WorkspaceContext, eventRef: string, guestId: string): Promise<GuestDto> {
  const event = await findEventRow(ctx, eventRef);
  await db
    .update(registrations)
    .set({ status: "cancelled", cancelledAt: new Date() })
    .where(
      and(
        eq(registrations.workspaceId, ctx.workspace.id),
        eq(registrations.eventId, event.id),
        eq(registrations.id, guestId),
        eq(registrations.status, "registered"),
      ),
    );
  return getGuest(db, event, guestId);
}

// ---------------------------------------------------------------- CSV import

/**
 * POST /events/{id}/guests/import. A dry run does the whole import inside a
 * transaction and then rolls it back, so its numbers are exactly what a real
 * import would do (including the sold-out check).
 */
export async function importGuests(ctx: WorkspaceContext, eventRef: string, input: ImportGuestsInput): Promise<ImportResult> {
  return withDryRun(input.dryRun, async (tx) => {
    const event = await findEventRow(ctx, eventRef, tx);
    assertOpen(event);
    const tickets = await lockTickets(tx, event.id);
    const fallback = pickTicket(tickets, input.ticketTypeId);
    const byName = new Map(tickets.map((t) => [t.name.trim().toLowerCase(), t]));
    const ticketOf = (name: string) => (name ? byName.get(name.toLowerCase()) : fallback) ?? null;

    const file = readPeopleCsv(input.csv, (p) =>
      p.ticket && !byName.has(p.ticket.toLowerCase()) ? `No ticket type called "${p.ticket.slice(0, 60)}"` : null,
    );
    const contactIds = await upsertContacts(tx, ctx.workspace.id, file.people, input.source);
    const added = await register(
      tx,
      ctx,
      event,
      file.people.map((p) => ({ contactId: contactIds.get(p.email)!.id, ticketTypeId: ticketOf(p.ticket)?.id ?? null })),
      input.source,
    );
    await assertCapacity(tx, event.id, tickets);
    return {
      dryRun: input.dryRun,
      rows: file.rows,
      columns: file.columns,
      added: added.size,
      alreadyRegistered: file.people.length - added.size,
      newContacts: [...contactIds.values()].filter((c) => c.created).length,
      skipped: file.skipped.slice(0, 50),
      skippedCount: file.skipped.length,
    };
  });
}

// ---------------------------------------------------------------- CSV export

/** GET /events/{id}/guests/export: every guest (cancelled ones too, marked) as CSV. */
export async function exportGuests(ctx: WorkspaceContext, eventRef: string): Promise<{ filename: string; csv: string }> {
  const event = await findEventRow(ctx, eventRef);
  const rows = (await selectGuests()
    .where(and(eq(registrations.workspaceId, ctx.workspace.id), eq(registrations.eventId, event.id)))
    .orderBy(asc(registrations.createdAt), asc(registrations.id))) as GuestRow[];
  const when = new Intl.DateTimeFormat("en-GB", {
    timeZone: event.timezone,
    dateStyle: "medium",
    timeStyle: "short",
  });
  const csv = toCsv([
    ["Name", "Email", "Phone", "Company", "Job title", "Ticket", "Source", "Registered", "Status", "Checked in"],
    ...rows.map((r) => [
      r.name,
      r.email,
      r.phone,
      r.company,
      r.jobTitle,
      r.ticketName ?? "",
      GUEST_SOURCES[r.source as GuestSource] ?? r.source,
      when.format(r.createdAt),
      r.status === "cancelled" ? "Cancelled" : "Registered",
      r.checkedInAt ? when.format(r.checkedInAt) : "",
    ]),
  ]);
  const today = new Date().toISOString().slice(0, 10);
  return { filename: `${event.slug}-guests-${today}.csv`, csv };
}

/** Registered guests per source for one event, e.g. { page: 188, eventbrite: 127 }. */
export async function guestsBySource(ctx: WorkspaceContext, eventRef: string): Promise<Partial<Record<GuestSource, number>>> {
  const event = await findEventRow(ctx, eventRef);
  const rows = await db
    .select({ source: registrations.source, n: count() })
    .from(registrations)
    .where(
      and(
        eq(registrations.workspaceId, ctx.workspace.id),
        eq(registrations.eventId, event.id),
        eq(registrations.status, "registered"),
      ),
    )
    .groupBy(registrations.source);
  return Object.fromEntries(rows.map((r) => [r.source, r.n]));
}
```

Update the export test's header line in `backend/tests/guests.test.ts` to end with `"Status", "Checked in"`.

## Step 4: The check-in service

Create `backend/src/services/checkin.ts`:

```ts
/**
 * Check-in service: the door. Scans (QR or by name), walk-ins, undo, the
 * roster a phone keeps for offline use, and the live numbers.
 *
 * Rules that hold for every function here:
 *   - the event is found inside the caller's workspace (404 otherwise);
 *   - a ticket code is looked up only inside the caller's workspace, so a code
 *     from another organiser's event is simply "not valid";
 *   - the first scan wins: a guest's check-in time is the earliest scan, even
 *     when that scan was made offline and arrives later than another phone's;
 *   - every scan is logged in checkin_scans with the phone's own key, and a key
 *     already logged is answered again without changing anything, so a phone
 *     that lost its connection mid-request can simply send again;
 *   - cancelled guests are never checked in.
 */
import { createHash } from "node:crypto";
import { and, asc, count, desc, eq, gt, isNotNull, sql } from "drizzle-orm";
import { db } from "../db/client.ts";
import { checkinScans, contacts, events, registrations, ticketTypes, user } from "../db/schema/index.ts";
import type { WorkspaceContext } from "../api/context.ts";
import { errors } from "../api/errors.ts";
import { newId } from "../lib/id.ts";
import {
  ticketCodeFrom,
  type CheckinStats,
  type Roster,
  type RosterGuest,
  type ScanInput,
  type ScanMethod,
  type ScanOutcome,
  type ScanResult,
  type UndoCheckinInput,
  type WalkInInput,
} from "../schemas/checkin.ts";
import { findEventRow, type Tx } from "./events.ts";
import { addGuest } from "./guests.ts";

type EventRow = typeof events.$inferSelect;

/** SHA-256 of a ticket code, base64url: what the roster sends instead of the code. */
export function hashTicketCode(code: string): string {
  return createHash("sha256").update(code).digest("base64url");
}

// ---------------------------------------------------------------- the roster

const rosterColumns = {
  id: registrations.id,
  name: contacts.name,
  email: contacts.email,
  company: contacts.company,
  ticket: ticketTypes.name,
  status: registrations.status,
  checkedInAt: registrations.checkedInAt,
  gate: registrations.checkinGate,
  ticketCode: registrations.ticketCode,
};
type RosterRow = {
  id: string;
  name: string;
  email: string;
  company: string | null;
  ticket: string | null;
  status: string;
  checkedInAt: Date | null;
  gate: string | null;
  ticketCode: string;
};

function toRosterGuest(r: RosterRow): RosterGuest {
  return {
    id: r.id,
    name: r.name,
    email: r.email,
    company: r.company,
    ticket: r.ticket,
    status: r.status as RosterGuest["status"],
    checkedInAt: r.checkedInAt?.toISOString() ?? null,
    gate: r.gate,
    codeHash: hashTicketCode(r.ticketCode),
  };
}

function selectRoster(tx: Tx | typeof db = db) {
  return tx
    .select(rosterColumns)
    .from(registrations)
    .innerJoin(contacts, eq(contacts.id, registrations.contactId))
    .leftJoin(ticketTypes, eq(ticketTypes.id, registrations.ticketTypeId));
}

/**
 * GET /events/{id}/checkin/roster. Without `since`: every guest (cancelled ones
 * too, so the phone can say "cancelled" offline). With `since`: only guests
 * changed after it, plus a few seconds of overlap so a change committed while
 * the last roster was being read is never missed (the phone merges by id).
 */
export async function checkinRoster(ctx: WorkspaceContext, eventRef: string, since?: string): Promise<Roster> {
  const event = await findEventRow(ctx, eventRef);
  const asOf = new Date();
  const changedAfter = since ? new Date(new Date(since).getTime() - 5_000) : null;
  const rows = (await selectRoster()
    .where(
      and(
        eq(registrations.workspaceId, ctx.workspace.id),
        eq(registrations.eventId, event.id),
        changedAfter ? gt(registrations.updatedAt, changedAfter) : undefined,
      ),
    )
    .orderBy(asc(registrations.id))) as RosterRow[];
  return { asOf: asOf.toISOString(), full: !changedAfter, guests: rows.map(toRosterGuest) };
}

// ---------------------------------------------------------------- scanning

/** A phone's clock can be ahead; a scan is never later than the moment the server gets it. */
const clampToNow = (iso: string) => new Date(Math.min(new Date(iso).getTime(), Date.now()));

async function rosterGuest(tx: Tx, registrationId: string): Promise<RosterGuest | null> {
  const [row] = await selectRoster(tx).where(eq(registrations.id, registrationId)).limit(1);
  return row ? toRosterGuest(row as RosterRow) : null;
}

/** For "already in": when, where and by whom the guest was first checked in. */
async function firstCheckin(tx: Tx, registrationId: string) {
  const [row] = await tx
    .select({ at: registrations.checkedInAt, gate: registrations.checkinGate, by: user.name })
    .from(registrations)
    .leftJoin(user, eq(user.id, registrations.checkedInBy))
    .where(eq(registrations.id, registrationId))
    .limit(1);
  return row?.at ? { at: row.at.toISOString(), gate: row.gate, by: row.by } : null;
}

type Found =
  | { result: "not_found" }
  | { result: "other_event"; registrationId: string; event: Pick<EventRow, "title" | "startsAt"> }
  | { result: "cancelled"; registrationId: string }
  | { result: "ok"; registrationId: string };

/** Finds the registration a scan points at, inside the workspace. */
async function findTarget(tx: Tx, ctx: WorkspaceContext, event: EventRow, scan: ScanInput): Promise<Found> {
  const code = scan.code !== undefined ? ticketCodeFrom(scan.code) : null;
  if (scan.code !== undefined && !code) return { result: "not_found" };
  const [row] = await tx
    .select({ id: registrations.id, eventId: registrations.eventId, status: registrations.status, event: events })
    .from(registrations)
    .innerJoin(events, eq(events.id, registrations.eventId))
    .where(
      and(
        eq(registrations.workspaceId, ctx.workspace.id),
        code ? eq(registrations.ticketCode, code) : eq(registrations.id, scan.guestId!),
      ),
    )
    .limit(1);
  if (!row) return { result: "not_found" };
  if (row.eventId !== event.id) {
    // A guest id from another event is just a wrong id; a real ticket for another event is worth saying.
    return code ? { result: "other_event", registrationId: row.id, event: row.event } : { result: "not_found" };
  }
  if (row.status === "cancelled") return { result: "cancelled", registrationId: row.id };
  return { result: "ok", registrationId: row.id };
}

/** Builds the answer for a scan from what is stored now. */
async function outcome(
  tx: Tx,
  key: string,
  result: ScanResult,
  registrationId: string | null,
  otherEvent: Pick<EventRow, "title" | "startsAt"> | null = null,
): Promise<ScanOutcome> {
  if (result === "other_event") {
    // Don't send the other event's guest details to this event's door.
    return {
      key,
      result,
      guest: null,
      firstCheckin: null,
      otherEvent: otherEvent ? { title: otherEvent.title, startsAt: otherEvent.startsAt?.toISOString() ?? null } : null,
    };
  }
  return {
    key,
    result,
    guest: registrationId ? await rosterGuest(tx, registrationId) : null,
    firstCheckin: result === "already_in" && registrationId ? await firstCheckin(tx, registrationId) : null,
    otherEvent: null,
  };
}

async function logScan(
  tx: Tx,
  ctx: WorkspaceContext,
  event: EventRow,
  scan: { key: string; gate?: string | null; scannedAt: Date },
  method: ScanMethod,
  result: ScanResult,
  registrationId: string | null,
) {
  await tx
    .insert(checkinScans)
    .values({
      id: newId("scn"),
      workspaceId: ctx.workspace.id,
      eventId: event.id,
      scanKey: scan.key,
      registrationId,
      userId: ctx.user.id,
      gate: scan.gate ?? null,
      method,
      result,
      scannedAt: scan.scannedAt,
    })
    .onConflictDoNothing({ target: [checkinScans.workspaceId, checkinScans.scanKey] });
}

/** The answer already given for a key, if this scan was sent before. */
async function replay(tx: Tx, ctx: WorkspaceContext, key: string): Promise<ScanOutcome | null> {
  const [seen] = await tx
    .select({ result: checkinScans.result, registrationId: checkinScans.registrationId })
    .from(checkinScans)
    .where(and(eq(checkinScans.workspaceId, ctx.workspace.id), eq(checkinScans.scanKey, key)))
    .limit(1);
  if (!seen) return null;
  let other: Pick<EventRow, "title" | "startsAt"> | null = null;
  if (seen.result === "other_event" && seen.registrationId) {
    [other = null] = await tx
      .select({ title: events.title, startsAt: events.startsAt })
      .from(registrations)
      .innerJoin(events, eq(events.id, registrations.eventId))
      .where(eq(registrations.id, seen.registrationId));
  }
  return outcome(tx, key, seen.result as ScanResult, seen.registrationId, other);
}

/** Checks one guest in (first scan wins). True when this scan is now their check-in. */
async function markArrived(tx: Tx, ctx: WorkspaceContext, registrationId: string, at: Date, gate: string | null) {
  const updated = await tx
    .update(registrations)
    .set({ checkedInAt: at, checkedInBy: ctx.user.id, checkinGate: gate })
    .where(
      and(
        eq(registrations.id, registrationId),
        eq(registrations.status, "registered"),
        sql`(${registrations.checkedInAt} is null or ${registrations.checkedInAt} > ${at})`,
      ),
    )
    .returning({ id: registrations.id });
  return updated.length > 0;
}

async function scanOne(tx: Tx, ctx: WorkspaceContext, event: EventRow, scan: ScanInput, method: ScanMethod) {
  const earlier = await replay(tx, ctx, scan.key);
  if (earlier) return earlier;

  const at = clampToNow(scan.scannedAt);
  const found = await findTarget(tx, ctx, event, scan);
  let result: ScanResult;
  let registrationId: string | null = null;
  switch (found.result) {
    case "not_found":
      result = "not_found";
      break;
    case "other_event":
    case "cancelled":
      result = found.result;
      registrationId = found.registrationId;
      break;
    case "ok":
      registrationId = found.registrationId;
      result = (await markArrived(tx, ctx, registrationId, at, scan.gate ?? null)) ? "checked_in" : "already_in";
      break;
  }
  await logScan(tx, ctx, event, { key: scan.key, gate: scan.gate, scannedAt: at }, method, result, registrationId);
  return outcome(tx, scan.key, result, registrationId, found.result === "other_event" ? found.event : null);
}

/**
 * POST /events/{id}/checkin/scans: one scan when online, or a phone's whole
 * offline queue at once. Answers each scan in the order sent. One transaction
 * per scan, so one bad scan never loses the others.
 */
export async function recordScans(ctx: WorkspaceContext, eventRef: string, scans: ScanInput[]) {
  const event = await findEventRow(ctx, eventRef);
  const results: ScanOutcome[] = [];
  for (const scan of scans) {
    results.push(await db.transaction((tx) => scanOne(tx, ctx, event, scan, scan.code !== undefined ? "qr" : "search")));
  }
  return { results };
}

/**
 * POST /events/{id}/checkin/walk-in: adds someone at the door (source "Walk-in")
 * and checks them in. Needs a connection: the ticket's quantity must be checked.
 * 409 already_registered (with guestId) when they are on the list already.
 */
export async function walkIn(ctx: WorkspaceContext, eventRef: string, input: WalkInInput): Promise<ScanOutcome> {
  const { key, gate, ...person } = input;
  const guest = await addGuest(ctx, eventRef, { ...person, source: "walk_in" });
  const event = await findEventRow(ctx, eventRef);
  return db.transaction((tx) =>
    scanOne(tx, ctx, event, { key, guestId: guest.id, scannedAt: new Date().toISOString(), gate }, "walk_in"),
  );
}

/** POST /events/{id}/checkin/undo: for a scan of the wrong person. The guest is "not yet arrived" again. */
export async function undoCheckin(ctx: WorkspaceContext, eventRef: string, input: UndoCheckinInput): Promise<ScanOutcome> {
  const event = await findEventRow(ctx, eventRef);
  return db.transaction(async (tx) => {
    const earlier = await replay(tx, ctx, input.key);
    if (earlier) return earlier;
    const updated = await tx
      .update(registrations)
      .set({ checkedInAt: null, checkedInBy: null, checkinGate: null })
      .where(
        and(
          eq(registrations.workspaceId, ctx.workspace.id),
          eq(registrations.eventId, event.id),
          eq(registrations.id, input.guestId),
        ),
      )
      .returning({ id: registrations.id });
    if (updated.length === 0) throw errors.notFound("guest_not_found", "Guest not found.");
    await logScan(tx, ctx, event, { key: input.key, gate: input.gate, scannedAt: new Date() }, "undo", "undone", input.guestId);
    return outcome(tx, input.key, "undone", input.guestId);
  });
}

// ---------------------------------------------------------------- live numbers

const BUCKET_MS = 15 * 60_000;
const MAX_BUCKETS = 16; // four hours of 15-minute bars

/** 15-minute bars from the first check-in of the last four hours to the last one (or now, if the door is still busy). */
function fillArrivals(rows: { start: Date; n: number }[], now = new Date()): CheckinStats["arrivals"] {
  if (rows.length === 0) return [];
  const counts = new Map(rows.map((r) => [r.start.getTime(), r.n]));
  const first = rows[0]!.start.getTime();
  let last = rows[rows.length - 1]!.start.getTime();
  const nowBucket = Math.floor(now.getTime() / BUCKET_MS) * BUCKET_MS;
  if (nowBucket > last && nowBucket - last <= 2 * 60 * 60_000) last = nowBucket;
  const out: CheckinStats["arrivals"] = [];
  for (let t = Math.max(first, last - (MAX_BUCKETS - 1) * BUCKET_MS); t <= last; t += BUCKET_MS) {
    out.push({ start: new Date(t).toISOString(), count: counts.get(t) ?? 0 });
  }
  return out;
}

/** GET /events/{id}/checkin/stats: what the check-in page shows next to the scanner. */
export async function checkinStats(ctx: WorkspaceContext, eventRef: string): Promise<CheckinStats> {
  const event = await findEventRow(ctx, eventRef);
  const ofEvent = and(eq(registrations.workspaceId, ctx.workspace.id), eq(registrations.eventId, event.id));
  const registered = and(ofEvent, eq(registrations.status, "registered"));
  const arrived = and(registered, isNotNull(registrations.checkedInAt));

  const [[totals], tickets, perTicket, buckets, recent, staff] = await Promise.all([
    db
      .select({
        registered: count(),
        checkedIn: sql<number>`(count(*) filter (where ${registrations.checkedInAt} is not null))::int`,
      })
      .from(registrations)
      .where(registered),
    db
      .select({ id: ticketTypes.id, name: ticketTypes.name })
      .from(ticketTypes)
      .where(eq(ticketTypes.eventId, event.id))
      .orderBy(asc(ticketTypes.position)),
    db
      .select({
        id: registrations.ticketTypeId,
        registered: count(),
        checkedIn: sql<number>`(count(*) filter (where ${registrations.checkedInAt} is not null))::int`,
      })
      .from(registrations)
      .where(registered)
      .groupBy(registrations.ticketTypeId),
    db.execute<{ start: Date; n: number }>(sql`
      select date_bin('15 minutes', ${registrations.checkedInAt}, timestamptz '2000-01-01') as start, count(*)::int as n
      from ${registrations}
      where ${arrived}
        and ${registrations.checkedInAt} > (
          select max(${registrations.checkedInAt}) - interval '4 hours' from ${registrations} where ${arrived}
        )
      group by 1
      order by 1
    `),
    db
      .select({
        guestId: registrations.id,
        name: contacts.name,
        ticket: ticketTypes.name,
        gate: registrations.checkinGate,
        checkedInAt: registrations.checkedInAt,
      })
      .from(registrations)
      .innerJoin(contacts, eq(contacts.id, registrations.contactId))
      .leftJoin(ticketTypes, eq(ticketTypes.id, registrations.ticketTypeId))
      .where(arrived)
      .orderBy(desc(registrations.checkedInAt), desc(registrations.id))
      .limit(6),
    // Everyone who scanned for this event: how many scans (undo not counted) and their latest gate.
    db.execute<{ user_id: string; name: string; image: string | null; gate: string | null; scans: number; last_scan_at: Date }>(sql`
      select distinct on (s.user_id)
        s.user_id, u.name, u.image, s.gate,
        count(*) filter (where s.method <> 'undo') over (partition by s.user_id)::int as scans,
        s.scanned_at as last_scan_at
      from ${checkinScans} s
      join ${user} u on u.id = s.user_id
      where s.event_id = ${event.id} and s.workspace_id = ${ctx.workspace.id}
      order by s.user_id, s.scanned_at desc
    `),
  ]);

  return {
    now: new Date().toISOString(),
    registered: totals?.registered ?? 0,
    checkedIn: totals?.checkedIn ?? 0,
    byTicket: tickets.map((t) => {
      const row = perTicket.find((r) => r.id === t.id);
      return { id: t.id, name: t.name, registered: row?.registered ?? 0, checkedIn: row?.checkedIn ?? 0 };
    }),
    arrivals: fillArrivals(buckets.rows.map((r) => ({ start: new Date(r.start), n: Number(r.n) }))),
    recent: recent.map((r) => ({ ...r, checkedInAt: r.checkedInAt!.toISOString() })),
    staff: staff.rows
      .map((s) => ({
        userId: s.user_id,
        name: s.name,
        image: s.image,
        gate: s.gate,
        scans: Number(s.scans),
        lastScanAt: new Date(s.last_scan_at).toISOString(),
      }))
      .sort((a, b) => b.scans - a.scans),
  };
}

// ---------------------------------------------------------------- the ticket page

/**
 * The public ticket page, /t/<code>. Anyone holding the code may see their own
 * ticket (the code is the secret, like a boarding pass). Null when unknown.
 */
export async function ticketByCode(rawCode: string) {
  const code = ticketCodeFrom(rawCode);
  if (!code) return null;
  const [row] = await db
    .select({
      guestName: contacts.name,
      ticket: ticketTypes.name,
      status: registrations.status,
      checkedInAt: registrations.checkedInAt,
      event: {
        title: events.title,
        status: events.status,
        startsAt: events.startsAt,
        endsAt: events.endsAt,
        timezone: events.timezone,
        format: events.format,
        venueName: events.venueName,
        address: events.address,
        city: events.city,
        cover: events.cover,
      },
    })
    .from(registrations)
    .innerJoin(contacts, eq(contacts.id, registrations.contactId))
    .innerJoin(events, eq(events.id, registrations.eventId))
    .leftJoin(ticketTypes, eq(ticketTypes.id, registrations.ticketTypeId))
    .where(eq(registrations.ticketCode, code))
    .limit(1);
  return row ? { code, ...row } : null;
}

// ---------------------------------------------------------------- choosing the event

export type DoorEvent = { id: string; slug: string; title: string; timezone: string; startsAt: string | null };

/**
 * Published events for the check-in page's event menu, the one to open first
 * on top: today's event, then the next ones (soonest first), then past ones
 * (latest first), so a late upload of offline scans still has a home.
 */
export async function doorEvents(ctx: WorkspaceContext): Promise<DoorEvent[]> {
  const rows = await db
    .select({
      id: events.id,
      slug: events.slug,
      title: events.title,
      timezone: events.timezone,
      startsAt: events.startsAt,
      endsAt: events.endsAt,
    })
    .from(events)
    .where(and(eq(events.workspaceId, ctx.workspace.id), eq(events.status, "published")));
  const now = Date.now();
  const startOfToday = now - 12 * 60 * 60_000; // an event that ended in the last 12 hours still counts as "today"
  const rank = (r: (typeof rows)[number]) => {
    const start = r.startsAt?.getTime() ?? Infinity;
    const end = (r.endsAt ?? r.startsAt)?.getTime() ?? Infinity;
    if (start <= now + 12 * 60 * 60_000 && end >= startOfToday) return [0, start]; // on now, or within half a day
    if (start > now) return [1, start];
    return [2, -start];
  };
  return rows
    .map((r) => ({ row: r, rank: rank(r) }))
    .sort((a, b) => a.rank[0]! - b.rank[0]! || a.rank[1]! - b.rank[1]!)
    .map(({ row }) => ({
      id: row.id,
      slug: row.slug,
      title: row.title,
      timezone: row.timezone,
      startsAt: row.startsAt?.toISOString() ?? null,
    }));
}
```

Walk through it in this order:

1. **`hashTicketCode()`**: SHA-256, base64url. The browser computes exactly the same string with Web Crypto (Step 8). Test it: the roster test compares it with Node's own `createHash`.
2. **`checkinRoster()`**: without `since`, every guest of the event, cancelled ones included (so the phone can say "cancelled" offline). With `since`, only rows whose `updated_at` is later, **minus 5 seconds**. Why the overlap: a scan that commits a moment after the last roster was read, but whose `updated_at` is slightly earlier than that roster's `asOf`, would otherwise be skipped forever. Sending a row twice is harmless (the phone replaces by id); missing one is not. `asOf` is taken *before* the query for the same reason.
3. **`findTarget()`**: looks the code (or guest id) up **inside the caller's workspace only**. A code from another organiser's event is "not found", never "that's for Xena's party": that would leak another workspace's events. A real ticket for *another of your own* events is "wrong event", with that event's title but none of the guest's details.
4. **`markArrived()`**: one `UPDATE … WHERE checked_in_at IS NULL OR checked_in_at > :scan_time`. If it changes a row, this scan is now the guest's check-in (first time, or an earlier offline scan); if not, the answer is "already in". No separate "read, then write", so two phones scanning the same ticket at the same instant can't both win.
5. **`scanOne()`**: first `replay()`: if the key is in the log, answer from what is stored now and change nothing. Otherwise find, mark, log, answer.
6. **`recordScans()`**: one transaction **per scan**, so one bad scan in a queue of 150 doesn't throw away the other 149.
7. **`clampToNow()`**: a phone with a clock 10 minutes fast must not record arrivals in the future.
8. **`walkIn()`**: reuses `addGuest()` from guide 08 (so ticket limits, duplicate detection and "only fill empty contact details" all hold), then scans the new guest in with method `walk_in`.
9. **`undoCheckin()`**: clears the three columns and logs an `undone` scan. Undo has its own key too, so a resent undo is harmless.
10. **`checkinStats()`**: totals, per ticket type, the arrivals chart, the six latest arrivals and the staff list, all in parallel. The arrivals query uses `date_bin('15 minutes', …)` to put every check-in in its 15-minute slot, looks only at the four hours before the latest arrival, and `fillArrivals()` adds the empty slots in between (and up to "now" while the door is busy), at most 16 bars. The staff query uses `distinct on (user_id)` to get each person's latest gate and a window `count(*) over (partition by user_id)` for their number of scans (undo not counted). `now` is the server's clock, so the page can say "active" or "just now" without trusting the phone's.
11. **`ticketByCode()`**: for the public ticket page. Returns only what the ticket shows.
12. **`doorEvents()`**: the event menu, best first: an event on now (or within 12 hours either side), then upcoming soonest first, then past latest first (late offline uploads still have a home).

## Step 5: Endpoints and routes

Create `backend/src/api/endpoints/checkin.ts`:

```ts
import {
  checkinStatsSchema,
  recordScansResultSchema,
  recordScansSchema,
  rosterQuery,
  rosterSchema,
  scanOutcomeSchema,
  undoCheckinSchema,
  walkInSchema,
} from "../../schemas/checkin.ts";
import { eventParamsSchema } from "../../schemas/event.ts";
import { defineEndpoint } from "../endpoint.ts";

const tag = "Check-in";

export const checkinRoster = defineEndpoint({
  id: "checkin.roster",
  method: "GET",
  path: "/events/{id}/checkin/roster",
  summary: "The guest list a door phone keeps for offline check-in",
  description:
    "Every guest with a SHA-256 fingerprint (`codeHash`) of their ticket code, never the code itself. " +
    "Send the last `asOf` as `since` to get only what changed.",
  tag,
  access: "workspace",
  permission: { checkin: ["scan"] },
  params: eventParamsSchema,
  query: rosterQuery,
  response: rosterSchema,
  rateLimit: { max: 60, window: 60 },
});

export const recordScans = defineEndpoint({
  id: "checkin.scans",
  method: "POST",
  path: "/events/{id}/checkin/scans",
  summary: "Record scans (one, or a phone's offline queue)",
  description:
    "Each scan has the phone's own `key`; a key sent again gets the same answer and changes nothing. " +
    "The earliest scan of a guest is their check-in time.",
  tag,
  access: "workspace",
  permission: { checkin: ["scan"] },
  params: eventParamsSchema,
  body: recordScansSchema,
  response: recordScansResultSchema,
  successStatus: 200,
  rateLimit: { max: 600, window: 60 },
});

export const walkIn = defineEndpoint({
  id: "checkin.walk_in",
  method: "POST",
  path: "/events/{id}/checkin/walk-in",
  summary: "Register someone at the door and check them in",
  description:
    "409 `already_registered` (with `guestId`) if they are on the list already; 422 `sold_out` if the ticket is full.",
  tag,
  access: "workspace",
  permission: { checkin: ["walk_in"] },
  params: eventParamsSchema,
  body: walkInSchema,
  response: scanOutcomeSchema,
  rateLimit: { max: 120, window: 60 },
});

export const undoCheckin = defineEndpoint({
  id: "checkin.undo",
  method: "POST",
  path: "/events/{id}/checkin/undo",
  summary: "Undo a check-in",
  tag,
  access: "workspace",
  permission: { checkin: ["scan"] },
  params: eventParamsSchema,
  body: undoCheckinSchema,
  response: scanOutcomeSchema,
  successStatus: 200,
});

export const checkinStats = defineEndpoint({
  id: "checkin.stats",
  method: "GET",
  path: "/events/{id}/checkin/stats",
  summary: "Live check-in numbers",
  description: "Arrived, per ticket, arrivals per 15 minutes, latest arrivals and who is scanning.",
  tag,
  access: "workspace",
  permission: { checkin: ["scan"] },
  params: eventParamsSchema,
  response: checkinStatsSchema,
  rateLimit: { max: 240, window: 60 },
});
```

Rate limits: a busy door phone scans maybe 10 people a minute and polls stats 12 times a minute, so 600 scans and 240 stats requests per minute leave plenty of room while still stopping a runaway script.

Add the five endpoints to `backend/src/api/endpoints/index.ts`:

```ts
/**
 * Every API endpoint, in one list. The OpenAPI document is built from it,
 * so an endpoint missing here is missing from the docs.
 */
import * as checkin from "./checkin.ts";
import * as contacts from "./contacts.ts";
import * as events from "./events.ts";
import * as guests from "./guests.ts";
import { getMe } from "./me.ts";
import { health } from "./system.ts";
import { getCurrentWorkspace, listWorkspaces, updateCurrentWorkspace } from "./workspaces.ts";

export const endpoints = {
  health,
  getMe,
  listWorkspaces,
  getCurrentWorkspace,
  updateCurrentWorkspace,
  listEvents: events.listEvents,
  createEvent: events.createEvent,
  getEvent: events.getEvent,
  updateEvent: events.updateEvent,
  publishEvent: events.publishEvent,
  archiveEvent: events.archiveEvent,
  duplicateEvent: events.duplicateEvent,
  deleteEvent: events.deleteEvent,
  listGuests: guests.listGuests,
  addGuest: guests.addGuest,
  cancelGuest: guests.cancelGuest,
  importGuests: guests.importGuests,
  exportGuests: guests.exportGuests,
  contactsOverview: contacts.contactsOverview,
  listContacts: contacts.listContacts,
  getContact: contacts.getContact,
  createContact: contacts.createContact,
  updateContact: contacts.updateContact,
  tagContacts: contacts.tagContacts,
  importContacts: contacts.importContacts,
  exportContacts: contacts.exportContacts,
  checkinRoster: checkin.checkinRoster,
  recordScans: checkin.recordScans,
  walkIn: checkin.walkIn,
  undoCheckin: checkin.undoCheckin,
  checkinStats: checkin.checkinStats,
};
```

Create the route files under `frontend/src/app/api/v1/events/[id]/checkin/` (each folder name is part of the address):

`roster/route.ts`:

```ts
/** GET /api/v1/events/{id}/checkin/roster */
import { endpoints, handle } from "@iventis/backend/api";
import { checkinRoster } from "@iventis/backend/services/checkin";

export const GET = handle(endpoints.checkinRoster, ({ ctx, params, query }) => checkinRoster(ctx, params.id, query.since));
```

`scans/route.ts`:

```ts
/** POST /api/v1/events/{id}/checkin/scans */
import { endpoints, handle } from "@iventis/backend/api";
import { recordScans } from "@iventis/backend/services/checkin";

export const POST = handle(endpoints.recordScans, ({ ctx, params, body }) => recordScans(ctx, params.id, body.scans));
```

`walk-in/route.ts`:

```ts
/** POST /api/v1/events/{id}/checkin/walk-in */
import { endpoints, handle } from "@iventis/backend/api";
import { walkIn } from "@iventis/backend/services/checkin";

export const POST = handle(endpoints.walkIn, ({ ctx, params, body }) => walkIn(ctx, params.id, body));
```

`undo/route.ts`:

```ts
/** POST /api/v1/events/{id}/checkin/undo */
import { endpoints, handle } from "@iventis/backend/api";
import { undoCheckin } from "@iventis/backend/services/checkin";

export const POST = handle(endpoints.undoCheckin, ({ ctx, params, body }) => undoCheckin(ctx, params.id, body));
```

`stats/route.ts`:

```ts
/** GET /api/v1/events/{id}/checkin/stats */
import { endpoints, handle } from "@iventis/backend/api";
import { checkinStats } from "@iventis/backend/services/checkin";

export const GET = handle(endpoints.checkinStats, ({ ctx, params }) => checkinStats(ctx, params.id));
```

Try it (server running, logged in as door staff with a cookie jar as in guide 05; get a real code with `select ticket_code from registrations limit 1` in `npm run db:studio` or psql):

```
curl -s -b jar.txt "localhost:3000/api/v1/events/design-meetup-14/checkin/roster" | head -c 300
curl -s -b jar.txt -H "content-type: application/json" -H "origin: http://localhost:3000" \
  -d '{"scans":[{"key":"try-1","code":"http://localhost:3000/t/<CODE>","scannedAt":"2026-12-21T19:00:00Z","gate":"Gate A"}]}' \
  localhost:3000/api/v1/events/design-meetup-14/checkin/scans
```

Check: the roster has `"full":true` and a `codeHash` per guest (no `ticketCode`); the scan answers `"result":"checked_in"`. Send it again with `"key":"try-2"`: `"already_in"` with `firstCheckin` (time, gate, who). Send `"key":"try-1"` again: the same `checked_in` answer as the first time, and nothing changes.

## Step 6: Contacts: turnout, No-shows and attendance

Check-in data answers questions the Contacts page could not answer before:
- **Avg. turnout:** over all tracked events, checked-in guests ÷ registered guests.
- **No-shows segment:** people who didn't come to the **last** tracked event they registered for. "Last" matters: someone who missed one event two years ago but comes every month isn't a no-show.
- **A person's turnout:** "came to 1 of 2" over their tracked events, and each event in their history says Attended or Didn't come.

All three share one SQL fragment, `trackedEvent`, so they can't disagree about which events count.

Replace `backend/src/schemas/contact.ts` (new segment `no_shows`, `turnout` in the overview and the profile, `checkedInAt` and `tracked` in the history):

```ts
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
```

Replace `backend/src/services/contacts.ts`:

```ts
/**
 * Contact service: the Contacts page. Overview numbers and segments, the list
 * (search, filters, sort, page numbers), one contact with their event history,
 * add, edit, bulk tag, CSV import and export.
 *
 * Every query filters by ctx.workspace.id. Contacts are created here or, more
 * often, by the guest service when someone registers (services/people.ts).
 *
 * The list uses page numbers (offset) instead of cursors because the page
 * offers "1 2 3" and several sort orders (decision D-35). A workspace's
 * contacts are thousands, not millions, so the offset stays cheap.
 */
import { and, asc, desc, eq, ilike, inArray, or, sql, type SQL } from "drizzle-orm";
import { db } from "../db/client.ts";
import { contacts, events, registrations, ticketTypes } from "../db/schema/index.ts";
import type { WorkspaceContext } from "../api/context.ts";
import { errors } from "../api/errors.ts";
import { toCsv } from "../lib/csv.ts";
import { newId } from "../lib/id.ts";
import {
  CONTACT_SEGMENTS,
  type ContactDto,
  type ContactPage,
  type ContactRow,
  type ContactSegment,
  type ContactsOverview,
  type CreateContactInput,
  type ExportContactsQuery,
  type ImportContactsInput,
  type ImportContactsResult,
  type ListContactsQuery,
  type UpdateContactInput,
} from "../schemas/contact.ts";
import { GUEST_SOURCES, type GuestSource } from "../schemas/guest.ts";
import { phaseOf } from "./events.ts";
import { readPeopleCsv, upsertContacts, withDryRun } from "./people.ts";

// ---------------------------------------------------------------- SQL building blocks

/**
 * The outer query's contact id, always written with its table name. (In a
 * select list Drizzle writes a column without it, and inside the subqueries
 * below a bare "id" would mean the subquery's own table.)
 */
const contactId = sql`"contacts"."id"`;

/** How many events the contact is registered for (cancelled ones don't count). */
const eventCount = sql<number>`(
  select count(*)::int from ${registrations} r
  where r.contact_id = ${contactId} and r.status = 'registered'
)`;

/**
 * An event "used check-in" once it is over and at least one guest was checked
 * in. Only those events say anything about who came (see CONTACT_SEGMENTS).
 * `e` is the events table's alias in the query around it.
 */
const trackedEvent = sql.raw(`(coalesce(e.ends_at, e.starts_at) < now()
  and exists (select 1 from registrations x where x.event_id = e.id and x.checked_in_at is not null))`);

/** True when the contact didn't come to the last finished event (that used check-in) they registered for. */
const missedLastEvent = sql`coalesce((
  select r.checked_in_at is null
  from ${registrations} r join ${events} e on e.id = r.event_id
  where r.contact_id = ${contactId} and r.status = 'registered' and ${trackedEvent}
  order by e.starts_at desc
  limit 1
), false)`;

/** WHERE condition for a segment. */
function segmentWhere(segment: ContactSegment): SQL | undefined {
  switch (segment) {
    case "all":
      return undefined;
    case "regulars":
      return sql`${eventCount} >= 2`;
    case "vip":
      return sql`exists (
        select 1 from ${registrations} r join ${ticketTypes} t on t.id = r.ticket_type_id
        where r.contact_id = ${contactId} and r.status = 'registered' and t.name ilike '%vip%'
      )`;
    case "eventbrite":
      return eq(contacts.firstSource, "eventbrite");
    case "speakers":
      return sql`exists (select 1 from unnest(${contacts.tags}) tag where lower(tag) in ('speaker', 'speakers', 'host', 'hosts'))`;
    case "no_shows":
      return missedLastEvent;
  }
}

type Filters = Pick<ListContactsQuery, "q" | "source" | "eventId" | "segment"> & { ids?: string[] };

function filtersWhere(ctx: WorkspaceContext, f: Filters): SQL | undefined {
  const pattern = f.q ? `%${f.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%` : null;
  return and(
    eq(contacts.workspaceId, ctx.workspace.id),
    f.ids ? inArray(contacts.id, f.ids) : undefined,
    pattern
      ? or(ilike(contacts.name, pattern), ilike(contacts.email, pattern), ilike(contacts.company, pattern))
      : undefined,
    f.source ? eq(contacts.firstSource, f.source) : undefined,
    f.eventId
      ? sql`exists (select 1 from ${registrations} r where r.contact_id = ${contactId}
          and r.event_id = ${f.eventId} and r.status = 'registered')`
      : undefined,
    segmentWhere(f.segment),
  );
}

const rowColumns = {
  id: contacts.id,
  name: contacts.name,
  email: contacts.email,
  company: contacts.company,
  jobTitle: contacts.jobTitle,
  tags: contacts.tags,
  firstSource: contacts.firstSource,
  events: eventCount,
  unsubscribedAt: contacts.unsubscribedAt,
  createdAt: contacts.createdAt,
};
type Row = { [K in keyof typeof rowColumns]: unknown } & {
  id: string;
  name: string;
  email: string;
  company: string | null;
  jobTitle: string | null;
  tags: string[];
  firstSource: string;
  events: number;
  unsubscribedAt: Date | null;
  createdAt: Date;
};

function toRow(r: Row): ContactRow {
  return {
    id: r.id,
    name: r.name,
    email: r.email,
    company: r.company,
    jobTitle: r.jobTitle,
    tags: r.tags,
    firstSource: r.firstSource as GuestSource,
    events: r.events,
    unsubscribed: r.unsubscribedAt !== null,
    createdAt: r.createdAt.toISOString(),
  };
}

const pct = (part: number, whole: number) => (whole ? Math.round((part / whole) * 1000) / 10 : 0);
const initialsOf = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0]!.toUpperCase())
    .filter((_, i, all) => i === 0 || i === all.length - 1)
    .join("");

// ---------------------------------------------------------------- reading

/** GET /contacts/overview: the five numbers at the top and the segment cards. */
export async function contactsOverview(ctx: WorkspaceContext): Promise<ContactsOverview> {
  const mine = eq(contacts.workspaceId, ctx.workspace.id);
  const [[turnout], [totals], ...segmentRows] = await Promise.all([
    db.execute<{ registered: number; arrived: number; events: number }>(sql`
      select count(*)::int as registered,
             (count(*) filter (where r.checked_in_at is not null))::int as arrived,
             count(distinct e.id)::int as events
      from ${registrations} r join ${events} e on e.id = r.event_id
      where r.workspace_id = ${ctx.workspace.id} and r.status = 'registered' and ${trackedEvent}
    `).then((r) => r.rows),
    db
      .select({
        total: sql<number>`count(*)::int`,
        newThisMonth: sql<number>`(count(*) filter (where ${contacts.createdAt} >= date_trunc('month', now())))::int`,
        cameBack: sql<number>`(count(*) filter (where ${eventCount} >= 2))::int`,
        unsubscribed: sql<number>`(count(*) filter (where ${contacts.unsubscribedAt} is not null))::int`,
      })
      .from(contacts)
      .where(mine),
    ...(Object.keys(CONTACT_SEGMENTS) as ContactSegment[]).map(async (key) => {
      const where = and(mine, segmentWhere(key));
      const [[c], sample] = await Promise.all([
        db.select({ n: sql<number>`count(*)::int` }).from(contacts).where(where),
        db.select({ name: contacts.name }).from(contacts).where(where).orderBy(desc(eventCount), asc(contacts.id)).limit(3),
      ]);
      return { key, label: CONTACT_SEGMENTS[key], count: c?.n ?? 0, initials: sample.map((s) => initialsOf(s.name)) };
    }),
  ]);
  const total = totals?.total ?? 0;
  return {
    total,
    newThisMonth: totals?.newThisMonth ?? 0,
    cameBack: { count: totals?.cameBack ?? 0, pct: pct(totals?.cameBack ?? 0, total) },
    unsubscribed: { count: totals?.unsubscribed ?? 0, pct: pct(totals?.unsubscribed ?? 0, total) },
    turnout: turnout?.events ? { pct: pct(turnout.arrived, turnout.registered), events: turnout.events } : null,
    segments: segmentRows,
  };
}

function orderOf(sort: ListContactsQuery["sort"]) {
  switch (sort) {
    case "events":
      return [desc(eventCount), asc(sql`lower(${contacts.name})`), asc(contacts.id)];
    case "newest":
      return [desc(contacts.createdAt), desc(contacts.id)];
    case "name":
      return [asc(sql`lower(${contacts.name})`), asc(contacts.id)];
  }
}

/** GET /contacts */
export async function listContacts(ctx: WorkspaceContext, query: ListContactsQuery): Promise<ContactPage> {
  const where = filtersWhere(ctx, query);
  const [rows, [count]] = await Promise.all([
    db
      .select(rowColumns)
      .from(contacts)
      .where(where)
      .orderBy(...orderOf(query.sort))
      .limit(query.limit)
      .offset((query.page - 1) * query.limit),
    db.select({ n: sql<number>`count(*)::int` }).from(contacts).where(where),
  ]);
  const total = count?.n ?? 0;
  return {
    data: (rows as Row[]).map(toRow),
    total,
    page: query.page,
    pageCount: Math.max(1, Math.ceil(total / query.limit)),
  };
}

async function findContact(ctx: WorkspaceContext, id: string) {
  const [row] = await db
    .select({ ...rowColumns, phone: contacts.phone, city: contacts.city, notes: contacts.notes })
    .from(contacts)
    .where(and(eq(contacts.workspaceId, ctx.workspace.id), eq(contacts.id, id)))
    .limit(1);
  if (!row) throw errors.notFound("contact_not_found", "Contact not found.");
  return row as Row & { phone: string | null; city: string | null; notes: string | null };
}

/** GET /contacts/{id}: the profile and every event they registered for, newest event first. */
export async function getContact(ctx: WorkspaceContext, id: string): Promise<ContactDto> {
  const row = await findContact(ctx, id);
  const history = await db
    .select({
      guestId: registrations.id,
      source: registrations.source,
      status: registrations.status,
      checkedInAt: registrations.checkedInAt,
      tracked: sql<boolean>`coalesce((select ${trackedEvent} from ${events} e where e.id = ${registrations.eventId}), false)`,
      ticket: ticketTypes.name,
      event: events,
    })
    .from(registrations)
    .innerJoin(events, eq(events.id, registrations.eventId))
    .leftJoin(ticketTypes, eq(ticketTypes.id, registrations.ticketTypeId))
    .where(and(eq(registrations.workspaceId, ctx.workspace.id), eq(registrations.contactId, id)))
    .orderBy(sql`${events.startsAt} desc nulls last`, desc(registrations.createdAt));
  return {
    ...toRow(row),
    phone: row.phone,
    city: row.city,
    notes: row.notes,
    unsubscribedAt: row.unsubscribedAt?.toISOString() ?? null,
    turnout: {
      attended: history.filter((h) => h.tracked && h.status === "registered" && h.checkedInAt).length,
      of: history.filter((h) => h.tracked && h.status === "registered").length,
    },
    history: history.map((h) => ({
      guestId: h.guestId,
      event: {
        id: h.event.id,
        slug: h.event.slug,
        title: h.event.title,
        cover: h.event.cover,
        startsAt: h.event.startsAt?.toISOString() ?? null,
        timezone: h.event.timezone,
        phase: phaseOf(h.event),
      },
      ticket: h.ticket,
      source: h.source as GuestSource,
      status: h.status as "registered" | "cancelled",
      checkedInAt: h.checkedInAt?.toISOString() ?? null,
      tracked: h.tracked,
    })),
  };
}

// ---------------------------------------------------------------- writing

/** POST /contacts: 409 if the email is already a contact (with its id, to open it instead). */
export async function createContact(ctx: WorkspaceContext, input: CreateContactInput): Promise<ContactDto> {
  const [created] = await db
    .insert(contacts)
    .values({
      id: newId("con"),
      workspaceId: ctx.workspace.id,
      email: input.email,
      name: input.name,
      phone: input.phone ?? null,
      company: input.company ?? null,
      jobTitle: input.jobTitle ?? null,
      city: input.city ?? null,
      notes: input.notes ?? null,
      tags: input.tags ?? [],
      firstSource: "manual",
    })
    .onConflictDoNothing({ target: [contacts.workspaceId, contacts.email] })
    .returning({ id: contacts.id });
  if (!created) {
    const [existing] = await db
      .select({ id: contacts.id })
      .from(contacts)
      .where(and(eq(contacts.workspaceId, ctx.workspace.id), eq(contacts.email, input.email)));
    throw errors.conflict("contact_exists", `${input.email} is already in your contacts.`, { contactId: existing?.id });
  }
  return getContact(ctx, created.id);
}

/** PATCH /contacts/{id}: change details, tags (the whole list) or notes. The email can't change. */
export async function updateContact(ctx: WorkspaceContext, id: string, input: UpdateContactInput): Promise<ContactDto> {
  const updated = await db
    .update(contacts)
    .set(input)
    .where(and(eq(contacts.workspaceId, ctx.workspace.id), eq(contacts.id, id)))
    .returning({ id: contacts.id });
  if (updated.length === 0) throw errors.notFound("contact_not_found", "Contact not found.");
  return getContact(ctx, id);
}

/** A Postgres text[] from strings, one parameter each (Drizzle would turn a JS array into a row). */
const textArray = (values: string[]) => sql`array[${sql.join(values.map((v) => sql`${v}`), sql`, `)}]::text[]`;

/** POST /contacts/tag: adds tags to many contacts at once (tags they already have are kept once). */
export async function tagContacts(ctx: WorkspaceContext, input: { ids: string[]; add: string[] }) {
  const rows = await db
    .update(contacts)
    .set({
      // Keep the existing tags, then add the new ones not already there (ignoring capitals).
      tags: sql`${contacts.tags} || array(
        select t from unnest(${textArray(input.add)}) with ordinality as n(t, i)
        where lower(t) <> all (select lower(x) from unnest(${contacts.tags}) x)
        order by i
      )`,
    })
    .where(and(eq(contacts.workspaceId, ctx.workspace.id), inArray(contacts.id, input.ids)))
    .returning({ id: contacts.id });
  return { updated: rows.length };
}

/** POST /contacts/import: adds new people, fills in empty details of known ones. Dry run = preview. */
export async function importContacts(ctx: WorkspaceContext, input: ImportContactsInput): Promise<ImportContactsResult> {
  return withDryRun(input.dryRun, async (tx) => {
    const file = readPeopleCsv(input.csv);
    const people = file.people.map((p) => ({ ...p, tags: input.tags ?? [] }));
    const saved = await upsertContacts(tx, ctx.workspace.id, people, "import");
    const added = [...saved.values()].filter((c) => c.created).length;
    const { ticket: _ticket, ...columns } = file.columns;
    return {
      dryRun: input.dryRun,
      rows: file.rows,
      columns,
      added,
      updated: saved.size - added,
      skipped: file.skipped.slice(0, 50),
      skippedCount: file.skipped.length,
    };
  });
}

/** GET /contacts/export: the filtered list (or the chosen ids) as CSV. */
export async function exportContacts(ctx: WorkspaceContext, query: ExportContactsQuery) {
  const rows = (await db
    .select({ ...rowColumns, phone: contacts.phone, city: contacts.city })
    .from(contacts)
    .where(filtersWhere(ctx, query))
    .orderBy(...orderOf(query.sort))) as (Row & { phone: string | null; city: string | null })[];
  const day = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium" });
  const csv = toCsv([
    ["Name", "Email", "Phone", "Company", "Job title", "City", "Tags", "Events", "First found via", "Added", "Unsubscribed"],
    ...rows.map((r) => [
      r.name,
      r.email,
      r.phone,
      r.company,
      r.jobTitle,
      r.city,
      r.tags.join(", "),
      r.events,
      GUEST_SOURCES[r.firstSource as GuestSource] ?? r.firstSource,
      day.format(r.createdAt),
      r.unsubscribedAt ? "Yes" : "",
    ]),
  ]);
  return { filename: `contacts-${new Date().toISOString().slice(0, 10)}.csv`, csv, count: rows.length };
}
```

Notes:
- `trackedEvent` uses `sql.raw` with the fixed alias `e`. It contains no user input, so `sql.raw` is safe here; never put user input in `sql.raw`.
- The overview test in `backend/tests/contacts.test.ts` now expects `no_shows: 0` among the segments.

## Step 7: Tests

Create `backend/tests/checkin.test.ts`:

```ts
/**
 * Check-in API end to end: QR and name scans, the "first scan wins" rule for
 * offline phones, resending the same scan, wrong and cancelled tickets,
 * walk-ins, undo, the offline roster, live numbers, who may do what, and the
 * contact numbers that check-in feeds (turnout, No-shows).
 */
import { createHash } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { endpoints, handle } from "../src/api/index.ts";
import { ticketCodeFrom } from "../src/schemas/checkin.ts";
import * as checkin from "../src/services/checkin.ts";
import * as contacts from "../src/services/contacts.ts";
import * as events from "../src/services/events.ts";
import * as guests from "../src/services/guests.ts";
import { addMember, createWorkspace, request, resetDatabase, signIn, signUp } from "./helpers.ts";

const routes = {
  createEvent: handle(endpoints.createEvent, ({ ctx, body }) => events.createEvent(ctx, body)),
  add: handle(endpoints.addGuest, ({ ctx, params, body }) => guests.addGuest(ctx, params.id, body)),
  cancel: handle(endpoints.cancelGuest, ({ ctx, params }) => guests.cancelGuest(ctx, params.id, params.guestId)),
  roster: handle(endpoints.checkinRoster, ({ ctx, params, query }) => checkin.checkinRoster(ctx, params.id, query.since)),
  scans: handle(endpoints.recordScans, ({ ctx, params, body }) => checkin.recordScans(ctx, params.id, body.scans)),
  walkIn: handle(endpoints.walkIn, ({ ctx, params, body }) => checkin.walkIn(ctx, params.id, body)),
  undo: handle(endpoints.undoCheckin, ({ ctx, params, body }) => checkin.undoCheckin(ctx, params.id, body)),
  stats: handle(endpoints.checkinStats, ({ ctx, params }) => checkin.checkinStats(ctx, params.id)),
  overview: handle(endpoints.contactsOverview, ({ ctx }) => contacts.contactsOverview(ctx)),
  listContacts: handle(endpoints.listContacts, ({ ctx, query }) => contacts.listContacts(ctx, query)),
  getContact: handle(endpoints.getContact, ({ ctx, params }) => contacts.getContact(ctx, params.id)),
};

type Route = (r: Request, c: { params: Promise<Record<string, string>> }) => Promise<Response>;
const call = (route: Route, params: Record<string, string>, init: Parameters<typeof request>[1] = {}, query = "") =>
  route(request(`/x${query}`, init), { params: Promise.resolve(params) }).then(async (res) => ({
    status: res.status,
    body: await res.json(),
  }));

let organiser: string;
let doorStaff: string;
let outsider: string;
let keyNo = 0;
const key = () => `test-scan-${++keyNo}-${Date.now()}`;

beforeAll(async () => {
  await resetDatabase();
  const o = await signUp("Ola Organiser", "ola@checkin.test");
  const ws = await createWorkspace(o.cookie, "Ola Events", "ola-checkin");
  organiser = o.cookie;
  const d = await signUp("Dayo Door", "dayo@checkin.test");
  await addMember(ws, d.id, "door_staff");
  doorStaff = await signIn("dayo@checkin.test");
  const x = await signUp("Xena Outsider", "xena@checkin.test");
  await createWorkspace(x.cookie, "Xena Events", "xena-checkin");
  outsider = x.cookie;
});

type Guest = { id: string; contactId: string; ticketCode: string };

async function newEvent(cookie = organiser, extra: object = {}) {
  const res = await routes.createEvent(
    request("/events", {
      method: "POST",
      cookie,
      body: { title: "Door test", tickets: [{ name: "General", priceMinor: 0, capacity: 100 }, { name: "VIP", priceMinor: 0, capacity: 2 }], ...extra },
    }),
  );
  const body = await res.json();
  expect(res.status).toBe(201);
  return { id: body.id as string, tickets: (body.tickets as { id: string }[]).map((t) => t.id) };
}

async function addGuest(eventId: string, email: string, name: string, ticketTypeId?: string, cookie = organiser): Promise<Guest> {
  const res = await call(routes.add, { id: eventId }, { method: "POST", cookie, body: { email, name, ticketTypeId } });
  expect(res.status).toBe(201);
  return res.body;
}

const scan = (eventId: string, scans: object[], cookie = doorStaff) =>
  call(routes.scans, { id: eventId }, { method: "POST", cookie, body: { scans } });
const now = () => new Date().toISOString();

describe("reading a QR code", () => {
  it("finds the code in the ticket's web address or on its own", () => {
    const code = "AbCdEfGhIjKlMnOpQrStUv_-";
    expect(ticketCodeFrom(code)).toBe(code);
    expect(ticketCodeFrom(`https://iventis.app/t/${code}`)).toBe(code);
    expect(ticketCodeFrom(`  http://localhost:3000/t/${code}/?utm=x `)).toBe(code);
    expect(ticketCodeFrom("https://example.com/hello world")).toBeNull();
    expect(ticketCodeFrom("short")).toBeNull();
  });
});

describe("scanning", () => {
  it("checks a guest in once; a second scan says who checked them in, where and when", async () => {
    const e = await newEvent();
    const g = await addGuest(e.id, "ada@checkin.test", "Ada Obi");
    const first = await scan(e.id, [{ key: key(), code: `http://localhost:3000/t/${g.ticketCode}`, scannedAt: now(), gate: "Gate A" }]);
    expect(first.status).toBe(200);
    expect(first.body.results[0]).toMatchObject({ result: "checked_in", guest: { id: g.id, name: "Ada Obi", gate: "Gate A" } });
    expect(first.body.results[0].guest.checkedInAt).not.toBeNull();

    const again = await scan(e.id, [{ key: key(), code: g.ticketCode, scannedAt: now(), gate: "Gate B" }], organiser);
    expect(again.body.results[0]).toMatchObject({
      result: "already_in",
      firstCheckin: { gate: "Gate A", by: "Dayo Door" },
    });
  });

  it("answers a resent scan the same way and saves it once", async () => {
    const e = await newEvent();
    const g = await addGuest(e.id, "resend@checkin.test", "Re Send");
    const s = { key: key(), code: g.ticketCode, scannedAt: now(), gate: "Gate A" };
    const a = await scan(e.id, [s]);
    const b = await scan(e.id, [s]);
    expect(a.body.results[0].result).toBe("checked_in");
    expect(b.body.results[0].result).toBe("checked_in");
    const stats = await call(routes.stats, { id: e.id }, { cookie: doorStaff });
    expect(stats.body.staff).toEqual([expect.objectContaining({ name: "Dayo Door", scans: 1, gate: "Gate A" })]);
  });

  it("keeps the earliest scan when an offline phone sends an older one later", async () => {
    const e = await newEvent();
    const g = await addGuest(e.id, "early@checkin.test", "Early Bird");
    const later = new Date(Date.now() - 60_000).toISOString();
    const earlier = new Date(Date.now() - 10 * 60_000).toISOString();
    expect((await scan(e.id, [{ key: key(), code: g.ticketCode, scannedAt: later, gate: "Gate B" }])).body.results[0].result).toBe("checked_in");
    const offline = await scan(e.id, [{ key: key(), code: g.ticketCode, scannedAt: earlier, gate: "Gate A" }], organiser);
    expect(offline.body.results[0].result).toBe("checked_in");
    expect(offline.body.results[0].guest).toMatchObject({ checkedInAt: earlier, gate: "Gate A" });
  });

  it("never records a scan in the future (a phone's clock can be fast)", async () => {
    const e = await newEvent();
    const g = await addGuest(e.id, "future@checkin.test", "Fu Ture");
    const res = await scan(e.id, [{ key: key(), code: g.ticketCode, scannedAt: new Date(Date.now() + 3_600_000).toISOString() }]);
    expect(new Date(res.body.results[0].guest.checkedInAt).getTime()).toBeLessThanOrEqual(Date.now());
  });

  it("refuses cancelled tickets, tickets for another event, other workspaces' tickets and nonsense", async () => {
    const e = await newEvent();
    const other = await newEvent(organiser, { title: "The other one" });
    const cancelled = await addGuest(e.id, "gone@checkin.test", "Gone Away");
    expect((await call(routes.cancel, { id: e.id, guestId: cancelled.id }, { method: "POST", cookie: organiser })).status).toBe(200);
    const elsewhere = await addGuest(other.id, "else@checkin.test", "Else Where");
    const theirs = await newEvent(outsider);
    const foreign = await addGuest(theirs.id, "foreign@checkin.test", "For Eign", undefined, outsider);

    const res = await scan(e.id, [
      { key: key(), code: cancelled.ticketCode, scannedAt: now() },
      { key: key(), code: elsewhere.ticketCode, scannedAt: now() },
      { key: key(), code: foreign.ticketCode, scannedAt: now() },
      { key: key(), code: "https://example.com/menu", scannedAt: now() },
      { key: key(), guestId: elsewhere.id, scannedAt: now() },
    ]);
    expect(res.body.results.map((r: { result: string }) => r.result)).toEqual([
      "cancelled",
      "other_event",
      "not_found",
      "not_found",
      "not_found",
    ]);
    expect(res.body.results[1]).toMatchObject({ guest: null, otherEvent: { title: "The other one" } });
  });

  it("checks in a guest found by name, and accepts a whole offline queue at once", async () => {
    const e = await newEvent();
    const a = await addGuest(e.id, "q1@checkin.test", "Queue One");
    const b = await addGuest(e.id, "q2@checkin.test", "Queue Two");
    const res = await scan(e.id, [
      { key: key(), guestId: a.id, scannedAt: now() },
      { key: key(), code: b.ticketCode, scannedAt: now() },
      { key: key(), code: b.ticketCode, scannedAt: now() },
    ]);
    expect(res.body.results.map((r: { result: string }) => r.result)).toEqual(["checked_in", "checked_in", "already_in"]);
  });

  it("checks the input: one of code or guestId, at most 200 scans", async () => {
    const e = await newEvent();
    expect((await scan(e.id, [{ key: key(), scannedAt: now() }])).status).toBe(400);
    const many = Array.from({ length: 201 }, () => ({ key: key(), code: "x".repeat(24), scannedAt: now() }));
    expect((await scan(e.id, many)).status).toBe(400);
  });
});

describe("walk-ins and undo", () => {
  it("door staff register a walk-in, who is checked in at once; someone already on the list is pointed to", async () => {
    const e = await newEvent();
    const res = await call(routes.walkIn, { id: e.id }, {
      method: "POST",
      cookie: doorStaff,
      body: { key: key(), name: "Walk In", email: "walk@checkin.test", ticketTypeId: e.tickets[0], gate: "Gate A" },
    });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ result: "checked_in", guest: { name: "Walk In", ticket: "General", gate: "Gate A" } });

    const again = await call(routes.walkIn, { id: e.id }, {
      method: "POST",
      cookie: doorStaff,
      body: { key: key(), name: "Walk In", email: "walk@checkin.test", ticketTypeId: e.tickets[0] },
    });
    expect(again.status).toBe(409);
    expect(again.body.error).toMatchObject({ code: "already_registered", details: { guestId: res.body.guest.id } });
  });

  it("a walk-in can't take a sold-out ticket", async () => {
    const e = await newEvent();
    await addGuest(e.id, "v1@checkin.test", "V One", e.tickets[1]);
    await addGuest(e.id, "v2@checkin.test", "V Two", e.tickets[1]);
    const res = await call(routes.walkIn, { id: e.id }, {
      method: "POST",
      cookie: doorStaff,
      body: { key: key(), name: "V Three", email: "v3@checkin.test", ticketTypeId: e.tickets[1] },
    });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("sold_out");
  });

  it("undo makes the guest 'not arrived' again, and they can be scanned again", async () => {
    const e = await newEvent();
    const g = await addGuest(e.id, "oops@checkin.test", "Oops Wrong");
    await scan(e.id, [{ key: key(), code: g.ticketCode, scannedAt: now() }]);
    const undone = await call(routes.undo, { id: e.id }, { method: "POST", cookie: doorStaff, body: { key: key(), guestId: g.id } });
    expect(undone.status).toBe(200);
    expect(undone.body).toMatchObject({ result: "undone", guest: { checkedInAt: null } });
    expect((await scan(e.id, [{ key: key(), code: g.ticketCode, scannedAt: now() }])).body.results[0].result).toBe("checked_in");
  });
});

describe("the offline roster", () => {
  it("has a fingerprint of each ticket code, never the code, and later only what changed", async () => {
    const e = await newEvent();
    const a = await addGuest(e.id, "r1@checkin.test", "Ro One");
    const b = await addGuest(e.id, "r2@checkin.test", "Ro Two");
    // A change made up to 5 seconds before a roster is sent again next time (the overlap), so wait past it.
    await new Promise((r) => setTimeout(r, 5_200));
    const full = await call(routes.roster, { id: e.id }, { cookie: doorStaff });
    expect(full.status).toBe(200);
    expect(full.body.full).toBe(true);
    expect(full.body.guests).toHaveLength(2);
    const ro = full.body.guests.find((x: { id: string }) => x.id === a.id);
    expect(ro.codeHash).toBe(createHash("sha256").update(a.ticketCode).digest("base64url"));
    expect(JSON.stringify(full.body)).not.toContain(a.ticketCode);

    await scan(e.id, [{ key: key(), code: b.ticketCode, scannedAt: now() }]);
    const changes = await call(routes.roster, { id: e.id }, { cookie: doorStaff }, `?since=${encodeURIComponent(full.body.asOf)}`);
    expect(changes.body.full).toBe(false);
    expect(changes.body.guests.map((x: { id: string }) => x.id)).toEqual([b.id]);
  }, 15_000);
});

describe("live numbers", () => {
  it("counts arrivals per ticket and per 15 minutes, newest arrivals first", async () => {
    const e = await newEvent();
    const a = await addGuest(e.id, "s1@checkin.test", "Stat One", e.tickets[0]);
    const b = await addGuest(e.id, "s2@checkin.test", "Stat Two", e.tickets[1]);
    await addGuest(e.id, "s3@checkin.test", "Stat Three", e.tickets[0]);
    await scan(e.id, [
      { key: key(), code: a.ticketCode, scannedAt: new Date(Date.now() - 40 * 60_000).toISOString(), gate: "Gate A" },
      { key: key(), code: b.ticketCode, scannedAt: now(), gate: "Gate B" },
    ]);
    const { status, body } = await call(routes.stats, { id: e.id }, { cookie: doorStaff });
    expect(status).toBe(200);
    expect(body).toMatchObject({ registered: 3, checkedIn: 2 });
    expect(body.byTicket).toEqual([
      expect.objectContaining({ name: "General", registered: 2, checkedIn: 1 }),
      expect.objectContaining({ name: "VIP", registered: 1, checkedIn: 1 }),
    ]);
    expect(body.recent.map((r: { name: string }) => r.name)).toEqual(["Stat Two", "Stat One"]);
    expect(body.arrivals.length).toBeGreaterThanOrEqual(3);
    expect(body.arrivals.reduce((n: number, x: { count: number }) => n + x.count, 0)).toBe(2);
  });
});

describe("who may do what", () => {
  it("other workspaces can't see or scan an event", async () => {
    const e = await newEvent();
    const g = await addGuest(e.id, "private@checkin.test", "Pri Vate");
    expect((await call(routes.roster, { id: e.id }, { cookie: outsider })).status).toBe(404);
    expect((await call(routes.stats, { id: e.id }, { cookie: outsider })).status).toBe(404);
    expect((await scan(e.id, [{ key: key(), code: g.ticketCode, scannedAt: now() }], outsider)).status).toBe(404);
  });
});

describe("what check-in tells the Contacts page", () => {
  it("turnout and No-shows count only finished events that used check-in", async () => {
    const past = await newEvent(organiser, { title: "Last month", startsLocal: "2026-01-10T18:00", endsLocal: "2026-01-10T21:00" });
    const came = await addGuest(past.id, "came@checkin.test", "Came Along");
    const missed = await addGuest(past.id, "missed@checkin.test", "Missed It");
    // An earlier finished event nobody scanned at says nothing about anyone.
    const untracked = await newEvent(organiser, { title: "No scanner", startsLocal: "2026-01-03T18:00", endsLocal: "2026-01-03T21:00" });
    await addGuest(untracked.id, "came@checkin.test", "Came Along");
    await scan(past.id, [{ key: key(), code: came.ticketCode, scannedAt: "2026-01-10T18:30:00Z" }]);

    const overview = await call(routes.overview, {}, { cookie: organiser });
    expect(overview.body.turnout).toEqual({ pct: 50, events: 1 });
    expect(overview.body.segments.find((s: { key: string }) => s.key === "no_shows").count).toBe(1);

    const list = await call(routes.listContacts, {}, { cookie: organiser }, "?segment=no_shows");
    expect(list.body.data.map((c: { name: string }) => c.name)).toEqual(["Missed It"]);

    const profile = await call(routes.getContact, { id: came.contactId }, { cookie: organiser });
    expect(profile.body.turnout).toEqual({ attended: 1, of: 1 });
    const visits = profile.body.history.map((h: { event: { title: string }; tracked: boolean; checkedInAt: string | null }) => [
      h.event.title,
      h.tracked,
      h.checkedInAt !== null,
    ]);
    expect(visits).toEqual([
      ["Last month", true, true],
      ["No scanner", false, false],
    ]);
    expect((await call(routes.getContact, { id: missed.contactId }, { cookie: organiser })).body.turnout).toEqual({ attended: 0, of: 1 });
  });
});
```

What each group proves:
- **reading a QR code:** addresses with slashes, queries and spaces, bare codes, and junk.
- **scanning:** check in once, then "already in" with who, where and when; a resent key changes nothing (and counts as one scan for the staff list); an older offline scan replaces a newer one (first scan wins); a future time is clamped; cancelled, other-event, other-workspace and junk codes; a mixed queue in one request; input limits.
- **walk-ins and undo:** door staff can add a walk-in; a second walk-in with the same email gets 409 with the existing guest id; walk-ins respect sold-out tickets; undo, then scan again.
- **the offline roster:** fingerprints match Node's SHA-256 and the codes never appear; `since` returns only what changed. The test waits 5.2 seconds *before* taking the first roster, so the guests it just added fall outside the 5-second overlap.
- **live numbers:** totals, per ticket, chart total, newest arrivals first.
- **who may do what:** another workspace gets 404 for everything.
- **Contacts:** an event with check-ins counts and one without doesn't; turnout 50%, one no-show, and the profile's history and turnout.

Run (in `iventis`): `npm test`. Check: `Test Files 9 passed`, `Tests 97 passed`. The roster test takes about 6 seconds because of the wait.

## Step 8: The phone side: offline storage and the camera

Two frontend files hold the phone's half of the sync protocol. They are described here because the server's rules only work if the phone follows them.

`frontend/src/lib/door-store.ts` keeps the roster and the queue in IndexedDB (they survive closing the page), merges roster replies, makes scan keys and computes fingerprints:

```ts
/**
 * What a door phone keeps on itself, so check-in carries on without a
 * connection and nothing is lost if the page is closed:
 *   roster:<eventId>  the guest list with ticket fingerprints, and its asOf
 *   queue:<eventId>   scans not yet confirmed by the server, oldest first
 *
 * Stored in IndexedDB (one small key/value store). When IndexedDB isn't
 * available (some private-browsing modes), everything still works in memory
 * for as long as the page stays open.
 */
import type { Roster, RosterGuest } from "@iventis/backend/schemas/checkin";

const DB = "iventis-door";
const STORE = "kv";

let opening: Promise<IDBDatabase | null> | null = null;

function open(): Promise<IDBDatabase | null> {
  opening ??= new Promise((resolve) => {
    if (typeof indexedDB === "undefined") return resolve(null);
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
  });
  return opening;
}

const memory = new Map<string, unknown>();

export async function load<T>(key: string): Promise<T | undefined> {
  const db = await open();
  if (!db) return memory.get(key) as T | undefined;
  return new Promise((resolve) => {
    const req = db.transaction(STORE).objectStore(STORE).get(key);
    req.onsuccess = () => resolve(req.result as T | undefined);
    req.onerror = () => resolve(memory.get(key) as T | undefined);
  });
}

export async function save(key: string, value: unknown): Promise<void> {
  memory.set(key, value);
  const db = await open();
  if (!db) return;
  await new Promise<void>((resolve) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  });
}

/** A scan waiting to be sent. `local` is what the phone showed, to compare with the server's answer. */
export type QueuedScan = {
  key: string;
  code?: string;
  guestId?: string;
  scannedAt: string;
  gate: string | null;
  local: "checked_in" | "already_in" | "cancelled" | "unknown";
  name: string | null;
};

export type StoredRoster = { asOf: string; guests: RosterGuest[] };

/** Merges a roster reply into what is stored: a full list replaces it, changes update by id. */
export function mergeRoster(stored: StoredRoster | undefined, reply: Roster): StoredRoster {
  if (reply.full || !stored) return { asOf: reply.asOf, guests: reply.guests };
  const byId = new Map(stored.guests.map((g) => [g.id, g]));
  for (const g of reply.guests) byId.set(g.id, g);
  return { asOf: reply.asOf, guests: [...byId.values()] };
}

/** SHA-256 of a ticket code as base64url, the same fingerprint the roster carries. Null without Web Crypto (plain http). */
export async function fingerprint(code: string): Promise<string | null> {
  if (typeof crypto === "undefined" || !crypto.subtle) return null;
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(code)));
  let binary = "";
  for (const b of digest) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** A unique key for a scan (crypto.randomUUID needs https; fall back to random digits). */
export function scanKey(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    try {
      return crypto.randomUUID();
    } catch {
      // not a secure context
    }
  }
  return `k${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
}
```

- `fingerprint()` must produce exactly what `hashTicketCode()` produces: SHA-256 of the UTF-8 code, base64url without `=` padding.
- Web Crypto (`crypto.subtle`) and `crypto.randomUUID` only exist on **secure pages**: `https://`, or `http://localhost`. On a plain `http://192.168.x.x` address the phone can't fingerprint codes, so offline QR scans are queued as "unknown" and checked when the connection returns; scan keys fall back to random letters.

`frontend/src/components/app/qr-camera.tsx` turns the camera into a QR reader:

```tsx
"use client";

/**
 * The phone camera as a QR scanner. Calls onCode with the text of every QR
 * code it sees (the caller ignores repeats).
 *
 * Reading the code: the browser's own BarcodeDetector where it exists (Chrome
 * on Android, Safari 17+ on Mac), otherwise the jsQR library, loaded only then.
 * The camera needs a secure page (https, or localhost while developing).
 */
import { useCallback, useEffect, useRef, useState } from "react";

export type CameraState = "off" | "starting" | "on" | "blocked" | "unavailable";

type Detector = { detect: (source: HTMLVideoElement) => Promise<{ rawValue: string }[]> };
type DetectorClass = { new (opts: { formats: string[] }): Detector; getSupportedFormats?: () => Promise<string[]> };

/** Everything that can read one video frame; null means "not this time". */
async function makeReader(video: HTMLVideoElement): Promise<() => Promise<string | null>> {
  const Native = (globalThis as { BarcodeDetector?: DetectorClass }).BarcodeDetector;
  if (Native && (await Native.getSupportedFormats?.())?.includes("qr_code")) {
    const detector = new Native({ formats: ["qr_code"] });
    return async () => (await detector.detect(video))[0]?.rawValue ?? null;
  }
  const { default: jsQR } = await import("jsqr");
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  return async () => {
    if (!video.videoWidth) return null;
    // Smaller frames decode faster; 640px wide is plenty for a ticket held up to the phone.
    const scale = Math.min(1, 640 / video.videoWidth);
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const frame = ctx.getImageData(0, 0, canvas.width, canvas.height);
    return jsQR(frame.data, frame.width, frame.height, { inversionAttempts: "dontInvert" })?.data ?? null;
  };
}

export function useQrCamera(onCode: (text: string) => void) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [state, setState] = useState<CameraState>("off");
  const stopRef = useRef<() => void>(() => {});
  const onCodeRef = useRef(onCode);
  useEffect(() => {
    onCodeRef.current = onCode;
  }, [onCode]);

  const stop = useCallback(() => {
    stopRef.current();
    stopRef.current = () => {};
    setState("off");
  }, []);

  const start = useCallback(async () => {
    if (!navigator.mediaDevices?.getUserMedia || !window.isSecureContext) {
      setState("unavailable");
      return;
    }
    setState("starting");
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 } },
        audio: false,
      });
    } catch (err) {
      setState(err instanceof DOMException && err.name === "NotAllowedError" ? "blocked" : "unavailable");
      return;
    }
    const video = videoRef.current;
    if (!video) {
      stream.getTracks().forEach((t) => t.stop());
      return;
    }
    video.srcObject = stream;
    await video.play().catch(() => {});
    const read = await makeReader(video);
    let running = true;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      if (!running) return;
      try {
        const text = await read();
        if (text && running) onCodeRef.current(text);
      } catch {
        // a frame that can't be read; try the next one
      }
      timer = setTimeout(tick, 120);
    };
    stopRef.current = () => {
      running = false;
      clearTimeout(timer);
      stream.getTracks().forEach((t) => t.stop());
      video.srcObject = null;
    };
    setState("on");
    void tick();
  }, []);

  useEffect(() => () => stopRef.current(), []);

  return { videoRef, state, start, stop };
}
```

- It uses the browser's own `BarcodeDetector` where it exists (Chrome on Android) and otherwise loads the `jsqr` library, only then. It reads about 8 frames a second, scaled to 640 px wide.
- The camera also needs a secure page. Testing on a real phone therefore needs `https` (a tunnel or a certificate), not the computer's LAN address. On the computer itself, `http://localhost:3000` works with a webcam.

The rules the check-in page (`frontend/src/components/app/checkin.tsx`) follows:
- **Online:** every scan goes to `POST …/scans` straight away, and the server's answer is shown.
- **Offline, or the request fails on the network:**
  - the roster decides: known and not in → "Checked in", known and in → "Already in", cancelled → "Cancelled", unknown → "Not on the list";
  - the scan goes to the queue, and the roster is updated on the phone.
- **The queue is sent:** every 10 seconds when it isn't empty, and at once when the browser says it's online again. The server's answers replace the phone's guesses. Anything that came out differently is listed under "Needs a look after syncing":
  - a ticket used first at another gate;
  - a code that wasn't valid;
  - a ticket for another event.
- **Polling:**
  - stats every 5 seconds;
  - roster changes every 30 seconds (with `since`);
  - only while the page is visible.
- **Repeat reads:** the camera ignores the same code for 3 seconds, so one ticket held up isn't scanned ten times.
- **Undo:** a scan still in the queue is simply removed. Otherwise it calls `…/undo`, which needs a connection.
- **The search box:**
  - finds guests by name, email or company in the roster, so it works offline;
  - pasting a ticket link into it scans that ticket, which is handy for testing without a camera.

## Step 9: The ticket page

Install the two QR packages (in `iventis`):

```
npm i qrcode-generator jsqr -w frontend
```

Both have no dependencies of their own (decision D-41: the popular `qrcode` package pulls in about 25 command-line packages, and installing it broke Vitest).

Create `frontend/src/app/t/[code]/page.tsx`:

```tsx
/**
 * A guest's ticket: /t/<code>. Public, like a boarding pass: whoever holds the
 * link holds the ticket. The QR code holds this page's own address, so a
 * normal phone camera opens the ticket and the door scanner reads the code.
 * Never indexed by search engines.
 */
import type { Metadata } from "next";
import Image from "next/image";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import qrcode from "qrcode-generator";
import { env } from "@iventis/backend/env";
import { ticketByCode } from "@iventis/backend/services/checkin";
import { coverImage } from "@/lib/covers";
import { placeLine, whenLine } from "@/lib/event-format";

export const metadata: Metadata = {
  title: { absolute: "Your ticket · Iventis" },
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

type Params = { params: Promise<{ code: string }> };

export default function TicketPage({ params }: Params) {
  return (
    <main className="min-h-dvh bg-forest-950 px-4 py-8 sm:py-14">
      <Suspense fallback={<div aria-hidden="true" className="mx-auto h-[640px] max-w-[420px] animate-pulse rounded-[32px] bg-white/10" />}>
        <Ticket params={params} />
      </Suspense>
    </main>
  );
}

/** A QR code as one SVG path: a 1×1 square per dark module. Error correction M survives a cracked screen. */
function qrPath(text: string) {
  const qr = qrcode(0, "M");
  qr.addData(text);
  qr.make();
  const size = qr.getModuleCount();
  let d = "";
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) if (qr.isDark(row, col)) d += `M${col} ${row}h1v1h-1z`;
  }
  return { size, d };
}

async function Ticket({ params }: Params) {
  const { code } = await params;
  const t = await ticketByCode(code);
  if (!t || t.event.status === "draft") notFound();
  const url = `${env.APP_URL.replace(/\/$/, "")}/t/${t.code}`;
  const qr = qrPath(url);
  const e = t.event;
  const when = whenLine({ startsAt: e.startsAt?.toISOString() ?? null, timezone: e.timezone });
  const where = placeLine(e);
  const arrived = t.checkedInAt
    ? new Intl.DateTimeFormat("en-US", { timeZone: e.timezone, hour: "numeric", minute: "2-digit" }).format(t.checkedInAt)
    : null;
  const cancelled = t.status === "cancelled";

  return (
    <article className="mx-auto max-w-[420px] overflow-hidden rounded-[32px] bg-white shadow-2xl">
      <div className="relative h-36">
        <Image src={coverImage(e.cover)} alt="" fill priority className="object-cover" sizes="420px" />
        <div className="absolute inset-0 bg-gradient-to-t from-forest-950/80 to-transparent" />
        <p className="absolute bottom-4 left-6 flex items-center gap-2 text-sm font-semibold text-white">
          <span className="grid h-7 w-7 place-items-center rounded-full bg-gold-400 text-forest-950">
            <i className="fa-solid fa-ticket-simple -rotate-12 text-xs" />
          </span>
          Your ticket
        </p>
      </div>
      <div className="p-6">
        <h1 className="font-display text-2xl font-bold leading-tight text-forest-900">{e.title}</h1>
        <dl className="mt-4 space-y-2 text-sm">
          {when && (
            <div className="flex gap-3">
              <dt className="w-5 text-center text-ink-300"><i className="fa-regular fa-calendar" /><span className="sr-only">When</span></dt>
              <dd className="text-forest-900">{when}</dd>
            </div>
          )}
          {where && (
            <div className="flex gap-3">
              <dt className="w-5 text-center text-ink-300"><i className="fa-regular fa-location-dot" /><span className="sr-only">Where</span></dt>
              <dd className="text-forest-900">{[where, e.format === "online" ? null : e.address].filter(Boolean).join(" · ")}</dd>
            </div>
          )}
        </dl>
      </div>
      {/* tear line */}
      <div aria-hidden="true" className="relative mx-6 border-t-2 border-dashed border-ink-100">
        <span className="absolute -left-10 -top-4 h-8 w-8 rounded-full bg-forest-950" />
        <span className="absolute -right-10 -top-4 h-8 w-8 rounded-full bg-forest-950" />
      </div>
      <div className="p-6">
        <div className="flex items-end justify-between gap-4">
          <div className="min-w-0">
            <p className="text-xs uppercase tracking-wider text-ink-500">Guest</p>
            <p className="truncate font-display text-xl font-bold text-forest-900">{t.guestName}</p>
          </div>
          {t.ticket && (
            <span className="shrink-0 rounded-full bg-gold-100 px-3 py-1 text-sm font-semibold text-gold-700">{t.ticket}</span>
          )}
        </div>
        {cancelled ? (
          <div className="mt-6 rounded-2xl bg-[#FDECEC] p-6 text-center">
            <i className="fa-regular fa-ban text-3xl text-[#B42318]" />
            <p className="mt-2 font-semibold text-[#B42318]">This registration was cancelled</p>
            <p className="mt-1 text-sm text-ink-500">The ticket can&apos;t be used. Contact the organiser if this is a mistake.</p>
          </div>
        ) : (
          <>
            <div className="mx-auto mt-6 w-full max-w-[260px] rounded-2xl bg-white p-3 ring-1 ring-ink-100">
              <svg viewBox={`0 0 ${qr.size} ${qr.size}`} role="img" aria-label="QR code for this ticket" shapeRendering="crispEdges" className="h-auto w-full">
                <path d={qr.d} fill="#06201F" />
              </svg>
            </div>
            <p className="mt-4 text-center text-sm text-ink-500">
              {arrived ? (
                <span className="font-semibold text-brand-700">
                  <i className="fa-solid fa-circle-check mr-1.5" />
                  Checked in at {arrived}
                </span>
              ) : (
                "Show this at the door. Turn your screen brightness up."
              )}
            </p>
          </>
        )}
      </div>
      <p className="bg-paper px-6 py-4 text-center text-xs text-ink-500">
        Keep this link private: anyone with it can use the ticket.
      </p>
    </article>
  );
}
```

- The QR code is drawn as one SVG path (one 1×1 square per dark module) in the page's own colours. The white padding around it is the "quiet zone" scanners need.
- Error correction level M: the code still reads with about 15% of it damaged (a cracked screen, a thumb).
- `robots: noindex` and `referrer: no-referrer`: search engines don't list tickets, and the ticket's address isn't sent to other sites.
- The QR code holds `APP_URL` + `/t/<code>`. In development that is `http://localhost:3000`; the scanner only needs the code at the end, so it works anyway.
- `/t` is not in `proxy.ts`'s list of app pages, so no login is needed.

## Step 10: Demo check-ins in the seed

The two past events get arrivals, so turnout, No-shows and the scan log have data:
- Lagos Tech Mixer: 78% of guests came.
- Community Awards Night: 71% came.
- Who: picked by a hash of the registration id, so the same people come on every run.
- When: from 30 minutes before the start to about 2½ hours after, most of them early. `power(x, 1.8)` bunches the arrivals near the start.
- Where: odd ones at Gate A (scanned by Tunde), even ones at Gate B (scanned by Chloe).
- Every arrival also gets a row in `checkin_scans`.

Replace `backend/scripts/seed.ts`:

```ts
/**
 * Loads demo data into the DEVELOPMENT database, matching the people and
 * workspace shown in the frontend design (Settings → Team).
 *
 *   npm run db:seed            (in iventis or backend)
 *
 * Safe to run again: it first deletes the previous demo data (users with an
 * @demo.iventis.test email and the demo workspace), then creates it fresh.
 * It also empties the rate_limit table, so you can log in straight away.
 * Nothing else in the database is touched.
 *
 * It refuses to run when NODE_ENV is "production" or APP_URL is not localhost.
 *
 * Events: the eight events from the design's Events page (four live, two
 * drafts, two past), dated relative to today so "live" events stay upcoming.
 *
 * Guests: the design's numbers (412 for the summit, 96 for the design meetup,
 * ...), added through the same services as the API: the six people named in
 * the design one by one, everyone else through the CSV import. Every guest
 * email ends in .test, a domain that can never receive mail, so later email
 * features can't reach a real person by mistake.
 *
 * Check-in: the two past events have arrivals (about 78% and 71% came),
 * scanned by Tunde at Gate A and Chloe at Gate B, so turnout, No-shows and the
 * door's numbers have something to show. Upcoming events have none yet.
 * Email demo data is added in the slice that creates those tables.
 */
import { eq, inArray, like, sql } from "drizzle-orm";
import { auth } from "../src/auth/auth.ts";
import type { RoleName } from "../src/auth/permissions.ts";
import { db, pool } from "../src/db/client.ts";
import { checkinScans, contacts, emailOutbox, events, invitation, rateLimit, registrations, ticketTypes, user, workspace } from "../src/db/schema/index.ts";
import { env } from "../src/env.ts";
import type { WorkspaceContext } from "../src/api/context.ts";
import type { EventFieldsInput } from "../src/schemas/event.ts";
import { createEvent, publishEvent } from "../src/services/events.ts";
import { addGuest, importGuests } from "../src/services/guests.ts";
import { tagContacts } from "../src/services/contacts.ts";
import type { GuestSource } from "../src/schemas/guest.ts";
import { toCsv } from "../src/lib/csv.ts";
import { utcToLocal } from "../src/shared/time.ts";

/** Every demo account uses this password. It is only ever used on your own computer. */
export const DEMO_PASSWORD = "iventis-demo-2026";
export const DEMO_DOMAIN = "demo.iventis.test"; // ".test" is reserved: it can never be a real address

const DEMO_WORKSPACE = { name: "Lagos Founders Meetup", slug: "lagos-founders-meetup", brandColor: "#0E8F62" };

const DEMO_PEOPLE: { name: string; email: string; role: RoleName }[] = [
  { name: "Amara Okafor", email: `amara@${DEMO_DOMAIN}`, role: "organiser" }, // creates the workspace
  { name: "Daniel Reyes", email: `daniel@${DEMO_DOMAIN}`, role: "organiser" },
  { name: "Chloe Martin", email: `chloe@${DEMO_DOMAIN}`, role: "editor" },
  { name: "Tunde Bakare", email: `tunde@${DEMO_DOMAIN}`, role: "door_staff" },
];

function refuseOutsideDevelopment() {
  const host = new URL(env.APP_URL).hostname;
  if (env.NODE_ENV === "production" || !["localhost", "127.0.0.1"].includes(host)) {
    throw new Error(`Seed refused: NODE_ENV=${env.NODE_ENV}, APP_URL=${env.APP_URL}. Demo data is for local development only.`);
  }
}

/** Removes the demo data from a previous run. Memberships, sessions and accounts go with their user (cascade). */
async function removeDemoData() {
  await db.delete(workspace).where(eq(workspace.slug, DEMO_WORKSPACE.slug));
  await db.delete(invitation).where(like(invitation.email, `%@${DEMO_DOMAIN}`));
  await db.delete(user).where(like(user.email, `%@${DEMO_DOMAIN}`));
  await db.delete(emailOutbox).where(like(emailOutbox.to, `%@${DEMO_DOMAIN}`));
  await db.delete(rateLimit);
}

async function createDemoData() {
  // 1. Accounts (Better Auth hashes the passwords, exactly as on the sign-up page)
  const ids = new Map<string, string>();
  for (const person of DEMO_PEOPLE) {
    const result = await auth.api.signUpEmail({
      body: { name: person.name, email: person.email, password: DEMO_PASSWORD },
    });
    ids.set(person.email, result.user.id);
  }
  // The demo addresses cannot receive email, so mark them as verified.
  await db.update(user).set({ emailVerified: true }).where(inArray(user.id, [...ids.values()]));

  // 2. The workspace, created by the first person (who becomes its organiser)
  const [owner, ...team] = DEMO_PEOPLE;
  const created = await auth.api.createOrganization({
    body: { ...DEMO_WORKSPACE, userId: ids.get(owner!.email)! },
  });
  if (!created) throw new Error("Could not create the demo workspace.");

  // 3. Everyone else joins with their role
  for (const person of team) {
    await auth.api.addMember({
      body: { userId: ids.get(person.email)!, organizationId: created.id, role: person.role },
    });
  }
  return { workspaceId: created.id, ownerId: ids.get(owner!.email)!, owner: owner! };
}

/** "YYYY-MM-DDTHH:mm" in Lagos, `days` from today at `time`. */
function day(days: number, time: string): string {
  const date = utcToLocal(new Date(Date.now() + days * 86_400_000), "Africa/Lagos").slice(0, 10);
  return `${date}T${time}`;
}

const naira = (n: number) => n * 100;

type DemoEvent = EventFieldsInput & { publish: boolean };

const BASE: EventFieldsInput = {
  timezone: "Africa/Lagos",
  currency: "NGN",
  city: "Lagos",
  registrationForm: { phone: true, company: true },
};

const DEMO_EVENTS: DemoEvent[] = [
  {
    ...BASE,
    publish: true,
    title: "Design Meetup #14",
    category: "meetup",
    format: "in_person",
    summary: "Show-and-tell from designers shipping real products in Lagos.",
    description: "Three short talks, portfolio reviews and plenty of time to meet people.",
    tags: ["design", "community"],
    startsLocal: day(9, "18:30"),
    endsLocal: day(9, "21:00"),
    venueName: "CcHub",
    city: "Yaba",
    cover: "library:meetup-audience",
    platforms: ["eventbrite", "luma", "meetup"],
    tickets: [{ name: "General", priceMinor: 0, capacity: 150 }],
    agenda: [
      { time: "18:30", title: "Doors open & networking" },
      { time: "19:00", title: "Lightning talks" },
    ],
  },
  {
    ...BASE,
    publish: true,
    title: "Lagos Product Summit 2026",
    category: "conference",
    format: "in_person",
    summary: "A day of sharp talks and real conversations with the people building African products.",
    description: "Keynotes, panels and workshops on building, launching and growing products across Africa.",
    tags: ["product", "startups"],
    startsLocal: day(17, "09:00"),
    endsLocal: day(17, "17:00"),
    venueName: "Landmark Centre",
    address: "Water Corporation Dr",
    city: "Victoria Island",
    cover: "library:keynote-screen",
    platforms: ["eventbrite", "luma", "meetup", "linkedin"],
    tickets: [
      { name: "Early bird", priceMinor: naira(15_000), capacity: 100 },
      { name: "Standard", priceMinor: naira(25_000), capacity: 350 },
      { name: "VIP", priceMinor: naira(60_000), capacity: 50 },
      { name: "Speakers & guests", priceMinor: 0, capacity: 20 },
    ],
    agenda: [
      { time: "09:00", title: "Registration & breakfast" },
      { time: "10:00", title: "Opening keynote" },
      { time: "13:00", title: "Lunch" },
      { time: "14:00", title: "Panels and workshops" },
    ],
  },
  {
    ...BASE,
    publish: true,
    title: "Founders Supper Club",
    category: "party",
    format: "in_person",
    summary: "An intimate dinner for founders. Good food, honest conversations.",
    description: "Seated dinner for 48 founders, with a short fireside chat.",
    tags: ["founders"],
    startsLocal: day(24, "19:00"),
    endsLocal: day(24, "22:00"),
    venueName: "The Wheatbaker",
    city: "Ikoyi",
    cover: "library:dinner-social",
    platforms: ["luma"],
    tickets: [{ name: "Dinner seat", priceMinor: naira(45_000), capacity: 48 }],
    agenda: [],
  },
  {
    ...BASE,
    publish: true,
    title: "UX Workshop: Research Sprints",
    category: "workshop",
    format: "online",
    summary: "Plan and run a one-week user research sprint, hands on.",
    description: "A practical, small-group workshop. Bring a product question; leave with a research plan.",
    tags: ["design", "research"],
    startsLocal: day(31, "10:00"),
    endsLocal: day(31, "13:00"),
    city: null,
    onlineUrl: "https://zoom.us/j/1234567890",
    cover: "library:workshop-loft",
    platforms: ["luma", "eventbrite"],
    tickets: [{ name: "Workshop seat", priceMinor: naira(10_000), capacity: 30 }],
    agenda: [],
  },
  {
    ...BASE,
    publish: false,
    title: "Afro Nights Live",
    category: "concert",
    format: "in_person",
    summary: "A night of live Afrobeats and highlife.",
    startsLocal: day(38, "20:00"),
    venueName: "Eko Convention Centre",
    cover: "library:festival-phones",
    platforms: ["eventbrite"],
    tickets: [],
  },
  {
    ...BASE,
    publish: false,
    title: "Product Leaders Panel",
    category: "panel",
    format: "in_person",
    startsLocal: day(65, "17:00"),
    cover: "library:panel-gallery",
    tickets: [],
  },
  {
    ...BASE,
    publish: true,
    title: "Lagos Tech Mixer",
    category: "meetup",
    format: "in_person",
    summary: "Meet builders from across the Lagos tech scene.",
    description: "Drinks, demos and good conversation.",
    startsLocal: day(-18, "18:00"),
    endsLocal: day(-18, "22:00"),
    venueName: "Muson Centre",
    cover: "library:hall-crowd",
    platforms: ["eventbrite", "meetup"],
    tickets: [{ name: "Free entry", priceMinor: 0, capacity: 380 }],
  },
  {
    ...BASE,
    publish: true,
    title: "Community Awards Night",
    category: "party",
    format: "in_person",
    summary: "Celebrating the people who make the community work.",
    description: "Awards, dinner and dancing.",
    startsLocal: day(-42, "18:00"),
    endsLocal: day(-42, "23:00"),
    venueName: "Eko Hotel",
    cover: "library:confetti",
    platforms: ["eventbrite"],
    tickets: [{ name: "Guest", priceMinor: naira(20_000), capacity: 640 }],
  },
];

async function createDemoEvents(seed: Awaited<ReturnType<typeof createDemoData>>) {
  // The same context the API would build for Amara, so events go through the normal service rules.
  const ctx: WorkspaceContext = {
    requestId: "seed",
    user: { id: seed.ownerId, email: seed.owner.email, name: seed.owner.name, image: null },
    sessionId: "seed",
    activeWorkspaceId: seed.workspaceId,
    workspace: { id: seed.workspaceId, roles: ["organiser"] },
  };
  const created = new Map<string, Awaited<ReturnType<typeof createEvent>>>();
  for (const { publish, ...input } of DEMO_EVENTS) {
    const event = await createEvent(ctx, input);
    if (publish) await publishEvent(ctx, event.id);
    created.set(event.title, event);
  }
  return { ctx, created };
}

// ---------------------------------------------------------------- guests

/** A small seeded random generator (mulberry32), so every seed run makes the same people. */
function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const FIRST = ["Adaeze", "Bola", "Chidi", "Damilola", "Emeka", "Funmi", "Gbenga", "Halima", "Ifeoma", "Jide", "Kemi", "Lanre", "Musa", "Ngozi", "Obinna", "Precious", "Rotimi", "Sade", "Tolu", "Uche", "Wale", "Yemi", "Zainab", "Kofi", "Ama", "Wanjiru", "Otieno", "Thandi", "Sipho", "Fatou", "Moussa", "Leila", "Omar", "Sarah", "James", "Grace", "David", "Mary", "Peter", "Ruth"];
const LAST = ["Adeyemi", "Balogun", "Chukwu", "Danjuma", "Eze", "Fashola", "Garba", "Hassan", "Ibrahim", "Johnson", "Kalu", "Lawal", "Mohammed", "Nwosu", "Obi", "Okeke", "Olawale", "Onyeka", "Salami", "Tijani", "Udoh", "Yusuf", "Mensah", "Asante", "Kamau", "Ndlovu", "Diallo", "Traore", "Mwangi", "Owusu"];
const COMPANIES = ["Paystack", "Flutterwave", "Andela", "Kuda", "Moniepoint", "Piggyvest", "Interswitch", "Cowrywise", "Konga", "Jumia", "Studio Nine", "Bloom Design", "Helium Health", "54gene", ""];

/** A pool of 900 made-up people; events pick from it, so some people come to several events. */
const POOL = (() => {
  const rnd = random(2026);
  const people: { name: string; email: string; company: string }[] = [];
  for (let i = 0; people.length < 900; i++) {
    const first = FIRST[Math.floor(rnd() * FIRST.length)]!;
    const last = LAST[Math.floor(rnd() * LAST.length)]!;
    people.push({
      name: `${first} ${last}`,
      email: `${first}.${last}.${i}@guests.demo.iventis.test`.toLowerCase(),
      company: COMPANIES[Math.floor(rnd() * COMPANIES.length)]!,
    });
  }
  return people;
})();

/** The six guests the design shows by name in the summit's guest table. */
const NAMED_GUESTS: { name: string; email: string; company: string; ticket: string; source: GuestSource }[] = [
  { name: "Amara Okafor", email: "amara.okafor@guests.demo.iventis.test", company: "Paystack", ticket: "VIP", source: "eventbrite" },
  { name: "Daniel Reyes", email: "daniel.reyes@guests.demo.iventis.test", company: "Flutterwave", ticket: "Standard", source: "page" },
  { name: "Chloe Martin", email: "chloe.martin@guests.demo.iventis.test", company: "Studio Nine", ticket: "Early bird", source: "luma" },
  { name: "Tunde Bakare", email: "tunde.bakare@guests.demo.iventis.test", company: "", ticket: "Standard", source: "meetup" },
  { name: "Marco Bianchi", email: "marco.bianchi@guests.demo.iventis.test", company: "Paystack", ticket: "Speakers & guests", source: "manual" },
  { name: "Siobhan Kelly", email: "siobhan.kelly@guests.demo.iventis.test", company: "", ticket: "Standard", source: "linkedin" },
];

/** How many guests each event gets, per ticket type, and where they came from. */
const GUEST_PLAN: Record<string, { tickets: Record<string, number>; offset: number }> = {
  "Lagos Product Summit 2026": { tickets: { "Early bird": 100, Standard: 260, VIP: 40, "Speakers & guests": 12 }, offset: 0 },
  "Design Meetup #14": { tickets: { General: 96 }, offset: 380 },
  "Founders Supper Club": { tickets: { "Dinner seat": 42 }, offset: 120 },
  "UX Workshop: Research Sprints": { tickets: { "Workshop seat": 18 }, offset: 470 },
  "Lagos Tech Mixer": { tickets: { "Free entry": 300 }, offset: 200 },
  "Community Awards Night": { tickets: { Guest: 520 }, offset: 340 },
};

/** Share of sign-ups per source, as on the dashboard ("Where sign-ups come from"). */
const SOURCE_MIX: [GuestSource, number][] = [["page", 0.46], ["eventbrite", 0.31], ["luma", 0.15], ["meetup", 0.08]];

/**
 * Guests who signed up on the organiser's own page. That page arrives in a
 * later phase and the API doesn't let organisers set "page" themselves, so the
 * seed adds them another way and then changes the source here.
 */
async function markFromPage(where: ReturnType<typeof sql>) {
  await db.update(registrations).set({ source: "page" }).where(where);
}

async function createDemoGuests(ctx: WorkspaceContext, created: Map<string, Awaited<ReturnType<typeof createEvent>>>) {
  let total = 0;
  for (const [title, plan] of Object.entries(GUEST_PLAN)) {
    const event = created.get(title)!;
    const rows: { person: (typeof POOL)[number]; ticket: string }[] = [];
    const named = title === "Lagos Product Summit 2026" ? NAMED_GUESTS : [];
    let next = plan.offset;
    for (const [ticket, n] of Object.entries(plan.tickets)) {
      const own = named.filter((g) => g.ticket === ticket).length;
      for (let i = 0; i < n - own; i++) rows.push({ person: POOL[next++ % POOL.length]!, ticket });
    }

    // The named guests first, one by one (like "Add guest" in the app).
    for (const g of named) {
      const guest = await addGuest(ctx, event.id, {
        email: g.email,
        name: g.name,
        company: g.company || null,
        ticketTypeId: event.tickets.find((t) => t.name === g.ticket)!.id,
        source: g.source === "page" ? "manual" : g.source,
      });
      if (g.source === "page") await markFromPage(sql`${registrations.id} = ${guest.id}`);
    }

    // Everyone else through the CSV import, one file per source.
    let start = 0;
    for (const [i, [source, share]] of SOURCE_MIX.entries()) {
      const end = i === SOURCE_MIX.length - 1 ? rows.length : start + Math.round(rows.length * share);
      const part = rows.slice(start, end);
      start = end;
      if (part.length === 0) continue;
      const csv = toCsv([["Name", "Email", "Company", "Ticket"], ...part.map((r) => [r.person.name, r.person.email, r.person.company, r.ticket])]);
      await importGuests(ctx, event.id, { csv, source: source === "page" ? "import" : source, dryRun: false });
      if (source === "page") {
        await markFromPage(sql`${registrations.eventId} = ${event.id} and ${registrations.source} = 'import'`);
      }
    }
    total += rows.length + named.length;
  }

  // Spread registration times over the four weeks before each event (or before today).
  await db.execute(sql`
    update ${registrations} r
    set created_at = least(now(), coalesce(e.starts_at, now())) - (random() * interval '28 days') - interval '1 hour'
    from ${events} e
    where e.id = r.event_id and e.workspace_id = ${ctx.workspace.id}
  `);
  return total;
}

/** Tags from the design's Contacts page, contact dates and a few unsubscribes. */
async function finishDemoContacts(ctx: WorkspaceContext) {
  const idOf = async (email: string) =>
    (await db.select({ id: contacts.id }).from(contacts).where(eq(contacts.email, email)))[0]!.id;
  const tagged: [string, string[]][] = [
    ["amara.okafor@guests.demo.iventis.test", ["VIP", "fintech"]],
    ["daniel.reyes@guests.demo.iventis.test", ["product"]],
    ["chloe.martin@guests.demo.iventis.test", ["design"]],
    ["marco.bianchi@guests.demo.iventis.test", ["speaker", "VIP"]],
    ["tunde.bakare@guests.demo.iventis.test", ["door staff"]],
  ];
  for (const [email, add] of tagged) await tagContacts(ctx, { ids: [await idOf(email)], add });

  // Everyone holding a speaker ticket is tagged "speaker" (the "Speakers & hosts" segment).
  const speakers = await db
    .select({ id: registrations.contactId })
    .from(registrations)
    .innerJoin(ticketTypes, eq(ticketTypes.id, registrations.ticketTypeId))
    .where(eq(ticketTypes.name, "Speakers & guests"));
  if (speakers.length) await tagContacts(ctx, { ids: speakers.map((s) => s.id), add: ["speaker"] });

  // A contact exists since their first registration; about 1.2% have unsubscribed (as in the design).
  await db.execute(sql`
    update ${contacts} c
    set created_at = coalesce((select min(r.created_at) from ${registrations} r where r.contact_id = c.id), c.created_at),
        unsubscribed_at = case when abs(hashtext(c.email)) % 1000 < 12 then now() - interval '3 days' end
    where c.workspace_id = ${ctx.workspace.id}
  `);
}

/** Share of guests who came, per past event. */
const TURNOUT: Record<string, number> = { "Lagos Tech Mixer": 78, "Community Awards Night": 71 };

/**
 * Arrivals for the past events: a fixed share of guests (picked by a hash of
 * their id, so the same people every run), arriving from 30 minutes before the
 * start to about two hours after, most in the first hour. Odd ones at Gate A
 * by Tunde, even ones at Gate B by Chloe; each arrival is also in the scan log.
 */
async function createDemoCheckins(ctx: WorkspaceContext, created: Map<string, Awaited<ReturnType<typeof createEvent>>>) {
  const staff = await db
    .select({ id: user.id, email: user.email })
    .from(user)
    .where(inArray(user.email, [`tunde@${DEMO_DOMAIN}`, `chloe@${DEMO_DOMAIN}`]));
  const tunde = staff.find((u) => u.email.startsWith("tunde"))!.id;
  const chloe = staff.find((u) => u.email.startsWith("chloe"))!.id;
  let total = 0;
  for (const [title, pct] of Object.entries(TURNOUT)) {
    const event = created.get(title)!;
    const came = await db.execute(sql`
      update ${registrations} r
      set checked_in_at = e.starts_at - interval '30 minutes'
            + (power((abs(hashtext(r.id || 'when')) % 1000) / 1000.0, 1.8) * interval '150 minutes'),
          checkin_gate = case when abs(hashtext(r.id)) % 2 = 1 then 'Gate A' else 'Gate B' end,
          checked_in_by = case when abs(hashtext(r.id)) % 2 = 1 then ${tunde} else ${chloe} end
      from ${events} e
      where e.id = r.event_id and r.event_id = ${event.id} and r.status = 'registered'
        and abs(hashtext(r.id || 'came')) % 100 < ${pct}
    `);
    total += came.rowCount ?? 0;
  }
  await db.execute(sql`
    insert into ${checkinScans} (id, workspace_id, event_id, scan_key, registration_id, user_id, gate, method, result, scanned_at)
    select 'scn_' || substr(md5(r.id || 'scan'), 1, 20), r.workspace_id, r.event_id, 'seed-' || r.id, r.id,
           r.checked_in_by, r.checkin_gate, 'qr', 'checked_in', r.checked_in_at
    from ${registrations} r
    where r.workspace_id = ${ctx.workspace.id} and r.checked_in_at is not null
  `);
  return total;
}

async function main() {
  refuseOutsideDevelopment();
  console.log(`Seeding ${new URL(env.DATABASE_URL).pathname.slice(1)} ...`);
  await removeDemoData();
  const seed = await createDemoData();
  const { ctx, created } = await createDemoEvents(seed);
  const guestCount = await createDemoGuests(ctx, created);
  await finishDemoContacts(ctx);
  const arrived = await createDemoCheckins(ctx, created);

  console.log(
    `\nDemo workspace "${DEMO_WORKSPACE.name}" (${seed.workspaceId}) with ${created.size} events, ${guestCount} guests, ${arrived} checked in`,
  );
  console.table(DEMO_PEOPLE.map((p) => ({ name: p.name, email: p.email, role: p.role })));
  console.log(`Password for every demo account: ${DEMO_PASSWORD}`);
  console.log(`Log in at ${env.APP_URL}/login`);
}

main()
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
```

Run (in `iventis`): `npm run db:seed`. Check: `... with 8 events, 1388 guests, 6xx checked in`. The exact number varies by a few between runs, because the registration ids are random.

## Step 11: Frontend files touched in this slice (for reference)

- `frontend/src/components/app/checkin.tsx`: the whole check-in desk (replaces the demo). It contains:
  - the scanner and gate picker;
  - the result card with Undo;
  - Find the guest and the walk-in form;
  - "Needs a look after syncing";
  - the arrived ring, the arrivals chart, Just arrived, By ticket, and On the door;
  - Door mode (full screen, scanner only).
- `frontend/src/app/(app)/checkin/[eventId]/page.tsx`: loads the event, the event menu and the first numbers; passes the walk-in and add-staff permissions.
- `frontend/src/app/(app)/checkin/page.tsx` (new): `/checkin` opens the best event from `doorEvents()`, or says there are no published events.
- `frontend/src/app/(app)/checkin/loading-shell.tsx` (new): the outline shown while loading.
- `frontend/src/components/app/AppShell.tsx`: the Check-in menu item goes to `/checkin` instead of the demo event.
- `frontend/src/components/app/guests.tsx`: the Check-in column shows the time and gate, and each row has a ticket link (`/t/<code>`, new tab).
- `frontend/src/components/app/contacts.tsx`:
  - Avg. turnout is real;
  - the No-shows card is a working segment;
  - the profile shows turnout, and Attended or Didn't come per event.

## Verify the whole guide
- [ ] `npx tsc --noEmit -p backend`, `npm run typecheck`, `npm run lint` and `npm test` (97 tests) pass
- [ ] `npm run build` lists `/checkin`, `/checkin/[eventId]`, `/t/[code]` and the five `/api/v1/events/[id]/checkin/...` routes
- [ ] `npm run db:seed` ends with `... 6xx checked in`
- [ ] As `tunde@demo.iventis.test` (door staff), the Check-in menu item opens the next event (Design Meetup #14). The page shows:
  - "Coming up · <date>";
  - 0 / 96 arrived;
  - "No arrivals yet".
- [ ] From the event page's guest list (as Amara), a ticket icon opens `/t/<code>` with the QR code.
- [ ] Pasting that ticket's address into "No QR code? Find the guest" and pressing Check:
  - shows "Checked in" with the guest's name;
  - the ring, Just arrived, By ticket and On the door update within 5 seconds.
- [ ] Doing it again shows "Already in" with the time and gate. Undo after a fresh check-in shows "Check-in undone".
- [ ] With the browser's DevTools set to Offline:
  - a scan shows "Saved on this phone · will sync" and the counter shows "1 waiting to sync";
  - back online, the counter returns to 0 within 10 seconds, and the guest list shows them checked in.
- [ ] Register a walk-in:
  - a new email adds and checks them in, with source "Walk-in" on the event page;
  - an email already on the list says so and offers "Check them in instead".
- [ ] Logged in as Amara, Contacts shows Avg. turnout ~76% "across 2 past events" and a No-shows segment of about 150. A person in it has "Didn't come" on their last past event.
- [ ] The ticket page for an unknown code says the page could not be found.
- [ ] Your push's GitHub Actions run is green.

## Troubleshooting
- **Every test file fails with "Vitest failed to find the runner" or "Cannot read properties of undefined (reading 'config')":**
  - Cause: a newly installed package changed which copies of shared packages sit in the root `node_modules`, and Vitest ended up loading itself twice. It happened here with the `qrcode` package.
  - Fix: restore the previous `package-lock.json` and `frontend/package.json` from Git, run `npm ci`, and install a dependency-free alternative instead.
  - Confirm the cause: run one test file (`npx vitest run tests/permissions.test.ts`) before and after the install.
- **The camera button says "No camera (it needs a secure https page)":** you opened the page by the computer's LAN address over plain http. Use `localhost` on the computer, or https on a phone.
- **Offline scans of real tickets say "Not on the list":**
  - the roster hasn't loaded yet (open the page once while online), or
  - the page isn't secure (no Web Crypto, see Step 8).
  - Either way, the scans are kept and checked when the connection returns.
- **The roster test fails with one guest too many:** the 5-second overlap. The test must wait before taking the first roster, not after.
- **A walk-in returns 201, not 200:** that is correct. A walk-in creates a guest, and POST endpoints that create return 201.
- **`react-hooks/purity` or `react-hooks/refs` lint errors on the check-in page:**
  - never call `Date.now()` while rendering; use the stats' `now`;
  - unpack the camera hook's values instead of reading `camera.state`.
- **A long name or email makes the check-in page scroll sideways on a phone:** a grid column won't shrink below its content unless it has `min-w-0`. Both columns of the desk have it, so `truncate` can work.
- **Header buttons on two lines on a phone:** the button group must be `flex-nowrap`; Door mode shows only its icon below 640 px (`sr-only sm:not-sr-only` on the label).
- **No-shows is empty after a reseed:** it needs a *finished* event with at least one check-in. Check that the seed printed a non-zero "checked in".

## Versions used
- Same as guide 07, plus `qrcode-generator` 2.0.4 and `jsqr` 1.4.0 (frontend).
