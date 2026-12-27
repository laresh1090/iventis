# 28. Sending email: Brevo, the job queue and unsubscribes

**Goal:** Iventis sends real email, and every later email feature (templates, reminders, thank-yous, one-off emails, Ivy's daily email) has a safe place to plug in. After this guide:

1. **Iventis's own emails** (login links, password resets, team invitations, alerts to the Iventis team) go out through **Iventis's own Brevo account**.
2. **Each organiser links their own Brevo account** in **Settings › Email sending**: they paste an API key, pick one of their verified senders, and from then on emails to their guests come from *their* address, on *their* Brevo plan (Brevo's free plan sends 300 a day). Until they link one, a guest's ticket and refund notice still arrive, sent as **"Lagos Founders Meetup via Iventis"** from Iventis's account.
3. **Every email is recorded first** in `email_outbox`, the delivery log. Settings shows the workspace's latest emails and what happened to each one: *Sent, Delivered, Opened, Clicked, Bounced, Marked as spam, Not sent (and why), Retrying*.
4. **A background worker** runs jobs from a `jobs` table in our own Postgres: it retries emails Brevo couldn't take (Brevo down, busy, unreachable), pulls **delivery reports** from Brevo every 10 minutes, and runs Ivy's daily look.
5. **Bad addresses and complaints are respected**: an address that bounced for good is never written to again; a person who marked an email as spam never gets that sender's email again.
6. **Unsubscribe links** exist and work, including the **one-click unsubscribe** button Gmail and Yahoo show at the top of an email. The reminders and marketing emails of slices 23–24 will carry them; tickets never do (a guest always gets their ticket).

**Where it sits in Phase 3:**

| Slice | Guide | What |
|---|---|---|
| **21** | **28 (this one)** | Sending foundation: Brevo (Iventis's and each organiser's), the job queue and worker, delivery log, delivery reports, bounces, complaints, unsubscribe links |
| 22 | 29 | Designed templates (Bold, Minimal, Ticket) and the email editor saving for real, merge tags, Send test, "Rewrite with Ivy" |
| 23 | 30 | Sequences: confirmation, reminders (7 days, 1 day, 2 hours), thank-you, "we missed you", next-event invite, on schedule |
| 24 | 31 | One-off emails to segments; email numbers in Analytics, Contacts, the debrief and the dashboard; Ivy's daily nudge email |

**Decisions:** D-81 (who sends what: Brevo for Iventis and for each organiser, email categories) and D-82 (background jobs in our own Postgres). D-17's "Resend" is replaced by D-81. Both were chosen by the owner on 2026-12-27.

**How it fits together:**

```
 sendEmail(email)  ─ now ─┐                 queueEmail(email, { runAt })  ─ later ─┐   (slices 23–24)
                          ▼                                                         ▼
               email/index.ts  record():
                 1. category of the kind (email/kinds.ts): account | transactional | reminder | marketing
                 2. plan(): who sends   organiser's Brevo (email_accounts, status ok)
                                        else Iventis's Brevo ("<Workspace> via Iventis") for account/transactional
                                        else skipped: no_sender (reminder/marketing need the organiser's own)
                 3. blockedReason(): bounced (any account) · complained (this account) · unsubscribed (reminder/marketing)
                 4. INSERT email_outbox (status outbox | queued | skipped)
                          │
     EMAIL_TRANSPORT=outbox: stop here (read it at /dev/outbox)
     EMAIL_TRANSPORT=brevo:  deliver(id) ──► integrations/brevo.ts send()  POST /smtp/email
                                  ok ─► status sent, provider_message_id
                                  Brevo down/busy ─► jobs: email.send (retry 1, 5, 30, 120, 360 min)
                                  organiser's key refused ─► email_accounts.status = broken; tickets fall back to Iventis
                                  address rejected ─► status failed, last_error

 scripts/worker.ts  (npm run worker; every 5 s)  ─►  jobs/worker.ts tick()
       enqueueSchedules(): email.events every 10 min · ivy.watch 01:00 UTC · jobs.cleanup 03:30 UTC   (dedupe key per slot)
       runDue(): claim due jobs (FOR UPDATE SKIP LOCKED) ─► HANDLERS
             email.send    ─► deliverJob
             email.events  ─► email/events.ts pullEvents(): GET /smtp/statistics/events per account
                                 ─► email_events · outbox delivered/opened/clicked · email_suppressions · contacts.unsubscribed_at
             ivy.watch     ─► services/ivy-watch.ts watchAll()
             jobs.cleanup  ─► delete finished jobs older than a week

 Settings › Email sending (components/app/email-settings.tsx)
       GET/PATCH /workspaces/current/email · PUT/DELETE /workspaces/current/email/brevo · GET …/brevo/senders
       POST /workspaces/current/email/test · GET /workspaces/current/email/log

 Unsubscribe:  /u/<token> page (button) · POST /api/v1/email/unsubscribe/<token> (also mail apps' one-click) · …/undo
```

**Time:** one day.

**Before you start:** guides 01–27 are done. In particular guide 14 (Paystack: the connect pattern and `lib/secrets.ts`, which this guide reuses for Brevo keys) and guide 04 (login emails, which now go through Brevo).

**Not in this guide (and why):**

- **Designed email templates and the editor.** Slice 22 (guide 29). Emails keep the simple branded layout from guide 04 until then.
- **Reminders, thank-yous, one-off emails.** Slices 23–24. This guide builds what they need (the `reminder` and `marketing` categories, `queueEmail`, unsubscribe headers, the "needs the organiser's own Brevo" rule), but no such email exists yet.
- **Brevo webhooks.** We *pull* delivery reports instead (D-81): it works on a laptop with no public address and needs no setup in each organiser's Brevo account. Webhooks can be added later for speed; the pull stays as the safety net.
- **Email verification on sign-up** (PLAN §8). Now possible, but it changes the sign-up flow; it is decided separately.
- **A real send.** Everything here is tested against a stand-in Brevo. The first real round trip happens when the owner provides a Brevo test key (Part I, step 6).

---

## Part A: settings and Iventis's own Brevo account

### A1. What Brevo is, and the two kinds of account

[Brevo](https://www.brevo.com) (formerly Sendinblue) is an email service. We use its **transactional email API**: one HTTP call per email. Two kinds of Brevo account are involved:

| Account | Whose | Key lives in | Sends |
|---|---|---|---|
| Iventis's own | the Iventis company | `.env` → `BREVO_API_KEY` | account emails always; tickets and refund notices of organisers without their own Brevo |
| The organiser's | each organiser | `email_accounts.api_key`, encrypted | everything to *their* guests, from *their* sender |

Why each organiser brings their own (decided 2026-12-22, D-81): their guests see the organiser's own address, the sending reputation is theirs (one spammy organiser can't get every Iventis email blocked), and Brevo's free plan (300 emails a day) costs nobody anything.

### A2. Set up Iventis's own Brevo account (once per environment)

You only need this to send real email. Development normally uses `EMAIL_TRANSPORT=outbox`, which sends nothing.

1. Create an account at <https://www.brevo.com> (free plan) with the company's address.
2. **Verify a sender.** Brevo › top-right menu › **Senders, Domains & Dedicated IPs** › **Senders** › **Add a sender**: name `Iventis`, address e.g. `hello@iventis.app`. Brevo emails that address a link; open it. Only *verified* ("active") senders can send. (For production, also authenticate the domain under **Domains** so emails pass SPF/DKIM checks; Brevo shows the DNS records to add.)
3. **Create an API key.** Brevo › **SMTP & API** › **API keys** › **Generate a new API key**. It starts with `xkeysib-`. Copy it once; Brevo won't show it again. (An `xsmtpsib-` key is an *SMTP* key: it does not work with the API.)
4. **Authorised IPs.** New Brevo accounts may block API calls from unknown IP addresses (Brevo › **Security** › **Authorised IPs**). Either add the server's IP, or switch the check off. A blocked call answers 401 "unrecognised IP address".
5. Put it in `.env` (never on the command line, never in Git):

   ```
   EMAIL_TRANSPORT=brevo
   EMAIL_FROM=Iventis <hello@iventis.app>
   EMAIL_REPLY_TO=
   BREVO_API_KEY=xkeysib-…
   ```

   `EMAIL_FROM` must be the verified sender from step 2.

### A3. The settings in code

In `backend/src/env.ts`, `EMAIL_TRANSPORT` now takes `outbox` or `brevo` (the unused `resend` is gone), and three settings are new. A rule at the end refuses to start with `brevo` but no key:

```ts
// backend/src/env.ts (part)
  // Email: "outbox" saves emails to the database and shows them at /dev/outbox
  // (no email leaves the machine); "brevo" sends real email through Brevo:
  // Iventis's own account (BREVO_API_KEY) for login emails and for guests of
  // organisers who haven't linked their own Brevo (D-81).
  EMAIL_TRANSPORT: z.enum(["outbox", "brevo"]).default("outbox"),
  // Iventis's sender, "Name <address>". With brevo it must be a verified sender
  // of Iventis's Brevo account.
  EMAIL_FROM: z.string().default("Iventis <hello@iventis.local>"),
  // Where replies to Iventis's own emails go. Empty = the EMAIL_FROM address.
  EMAIL_REPLY_TO: z.preprocess((v) => (v === "" ? undefined : v), z.email().optional()),
  // Iventis's own Brevo API key (Brevo › SMTP & API › API keys). Needed when EMAIL_TRANSPORT=brevo.
  BREVO_API_KEY: optional,
  // Brevo's API. Only tests change it (they point it at a stand-in server).
  BREVO_API_URL: z.string().url().default("https://api.brevo.com/v3"),
```

```ts
// backend/src/env.ts (part)
const parsed = schema
  .superRefine((v, ctx) => {
    if (v.EMAIL_TRANSPORT === "brevo" && !v.BREVO_API_KEY) {
      ctx.addIssue({ code: "custom", path: ["BREVO_API_KEY"], message: "is needed when EMAIL_TRANSPORT=brevo" });
    }
  })
  .safeParse(process.env);
```

`.env.example` (copy the same lines into your `.env`):

```
# Email: "outbox" saves emails to the database and shows them at /dev/outbox
# (nothing is sent); "brevo" sends real email through Brevo.
EMAIL_TRANSPORT=outbox
# Iventis's own sender, "Name <address>": with brevo, a verified sender of Iventis's Brevo account.
EMAIL_FROM=Iventis <hello@iventis.local>
# Where replies to Iventis's own emails go (optional; empty = the EMAIL_FROM address).
EMAIL_REPLY_TO=
# Iventis's own Brevo API key (Brevo > SMTP & API > API keys). Needed when EMAIL_TRANSPORT=brevo.
# Organisers' own Brevo keys are not set here: they connect them in Settings > Email sending.
BREVO_API_KEY=
```

`ENCRYPTION_KEY` (guide 14) must be set: organisers' Brevo keys are encrypted with it, like Paystack keys.

---

## Part B: the tables

### B1. Email tables

Replace `backend/src/db/schema/email.ts` (it held only `email_outbox`) with:

```ts
// backend/src/db/schema/email.ts
/**
 * Email: every email the app sends, the Brevo accounts that send them, what
 * Brevo told us happened to each one, and the addresses we must not write to.
 *
 *   email_outbox        every email, recorded before it is sent: the delivery
 *                       log. With EMAIL_TRANSPORT=outbox nothing leaves the
 *                       machine (status "outbox") and developers read the
 *                       emails at /dev/outbox.
 *   email_accounts      one organiser's own Brevo account per workspace (D-81):
 *                       the API key (encrypted) and the verified sender their
 *                       guests see. Without one, a workspace's guest emails
 *                       that must go (tickets, refunds) are sent from Iventis's
 *                       own Brevo account.
 *   email_events        what Brevo reports about a sent email (delivered,
 *                       opened, clicked, bounced, marked as spam...), pulled
 *                       from Brevo every 10 minutes (email/events.ts).
 *   email_suppressions  addresses that bounced for good or complained: never
 *                       written to again from that account. Unsubscribes are
 *                       kept on the contact (contacts.unsubscribed_at), because
 *                       they belong to one organiser's guest list.
 *
 * Outbox status:
 *   outbox     EMAIL_TRANSPORT=outbox: saved only, nothing was sent
 *   queued     waiting for the worker (scheduled, or a retry after a failure)
 *   sent       Brevo accepted it (provider_message_id is set)
 *   delivered  Brevo says the receiving server took it
 *   bounced    the address doesn't exist or refused it for good
 *   complained the person marked it as spam
 *   failed     could not be sent after every try (last_error says why)
 *   skipped    deliberately not sent (skip_reason: unsubscribed, suppressed,
 *              no_sender...)
 */
import { index, integer, pgTable, primaryKey, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import { user, workspace } from "./auth.ts";

const at = () => timestamp({ withTimezone: true, precision: 3 });

export const emailOutbox = pgTable(
  "email_outbox",
  {
    id: text().primaryKey(),
    kind: text().notNull(), // e.g. "magic_link", "ticket", "refund" (email/kinds.ts)
    // account | transactional | reminder | marketing (email/kinds.ts): decides who may be skipped
    category: text().notNull().default("account"),
    // The workspace the email is about; null for Iventis's own emails (login, team alerts)
    workspaceId: text().references(() => workspace.id, { onDelete: "cascade" }),
    eventId: text(), // the event it is about, if any (no foreign key: the log outlives a deleted event)
    to: text().notNull(),
    from: text().notNull(),
    replyTo: text(),
    subject: text().notNull(),
    text: text().notNull(),
    html: text().notNull(),
    // The main link in the email, shown as a button on /dev/outbox
    actionUrl: text(),
    // outbox | iventis (Iventis's Brevo) | workspace (the organiser's own Brevo)
    via: text().notNull().default("outbox"),
    status: text().notNull().default("queued"),
    skipReason: text(),
    providerMessageId: text(),
    attempts: integer().notNull().default(0),
    lastError: text(),
    sentAt: at(),
    deliveredAt: at(),
    openedAt: at(),
    clickedAt: at(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("email_outbox_to_idx").on(t.to),
    index("email_outbox_created_at_idx").on(t.createdAt),
    index("email_outbox_workspace_idx").on(t.workspaceId, t.createdAt),
    uniqueIndex("email_outbox_message_idx").on(t.providerMessageId),
  ],
);

export const emailAccounts = pgTable("email_accounts", {
  workspaceId: text()
    .primaryKey()
    .references(() => workspace.id, { onDelete: "cascade" }),
  provider: text().notNull().default("brevo"),
  apiKey: text().notNull(), // encrypted, "v1.<iv>.<tag>.<data>" (lib/secrets.ts)
  keyLast4: text().notNull(),
  // The Brevo login the key belongs to, so the organiser can tell accounts apart
  accountEmail: text().notNull(),
  // The verified Brevo sender guests see in "From"
  senderName: text().notNull(),
  senderEmail: text().notNull(),
  replyTo: text(),
  // ok | broken (Brevo refused the key when we last used it; problem says why)
  status: text().notNull().default("ok"),
  problem: text(),
  // Brevo events are pulled up to here (email/events.ts)
  eventsPulledTo: at(),
  connectedBy: text().references(() => user.id, { onDelete: "set null" }),
  createdAt: at().notNull().defaultNow(),
  updatedAt: at()
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

/** Iventis's own Brevo account has no row in email_accounts; this keeps its events cursor. */
export const emailCursors = pgTable("email_cursors", {
  account: text().primaryKey(), // "iventis"
  eventsPulledTo: at().notNull(),
});

export const emailEvents = pgTable(
  "email_events",
  {
    outboxId: text()
      .notNull()
      .references(() => emailOutbox.id, { onDelete: "cascade" }),
    // delivered | opened | clicked | soft_bounce | hard_bounce | blocked | invalid | complained | unsubscribed | deferred | error
    type: text().notNull(),
    at: at().notNull(),
    // The link clicked, or Brevo's reason for a bounce
    detail: text().notNull().default(""),
  },
  (t) => [primaryKey({ columns: [t.outboxId, t.type, t.at, t.detail] }), index("email_events_type_idx").on(t.type, t.at)],
);

export const emailSuppressions = pgTable(
  "email_suppressions",
  {
    // "iventis" for Iventis's own Brevo account, else the workspace id
    scope: text().notNull(),
    email: text().notNull(), // lower-case
    reason: text().notNull(), // bounced | complained
    detail: text(),
    createdAt: at().notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.scope, t.email] }), index("email_suppressions_email_idx").on(t.email)],
);

export const EMAIL_SCOPE_IVENTIS = "iventis";
```

What changed in `email_outbox`, and why:

| Column | Why |
|---|---|
| `category` | `account`, `transactional`, `reminder` or `marketing` (Part E1): decides who may be skipped and which account may send |
| `workspace_id`, `event_id` | which organiser (and event) an email is about: the delivery log per workspace, and later the numbers per event. `workspace_id` cascades: deleting a workspace deletes its log. `event_id` has no foreign key, so the log outlives a deleted event |
| `via` | `outbox`, `iventis`, `workspace`, or `none` (skipped because no account may send it) |
| `status` | now a real life cycle (see the comment at the top of the file) |
| `skip_reason` | `unsubscribed`, `bounced`, `complained`, `no_sender`, `sender_broken` |
| `provider_message_id` | Brevo's id for the email; delivery reports point at it. Unique |
| `attempts`, `last_error` | how many times we asked Brevo, and its last answer |
| `sent_at`, `delivered_at`, `opened_at`, `clicked_at` | the first time each happened: quick numbers without scanning `email_events` |

The new tables:

- **`email_accounts`**: one row per workspace that linked Brevo. Same pattern as `payment_accounts` (guide 14): the key encrypted, its last 4 characters for display, plus the Brevo login (`account_email`) so the organiser can tell accounts apart, and the chosen sender. `status = broken` when Brevo stopped accepting the key, with Brevo's words in `problem`. `events_pulled_to` is where the delivery reports were last read up to.
- **`email_cursors`**: the same "pulled up to" for Iventis's own account, which has no `email_accounts` row.
- **`email_events`**: one row per thing Brevo reports. The primary key `(outbox_id, type, at, detail)` makes a repeated report a no-op, so pulling the same day twice is harmless.
- **`email_suppressions`**: addresses never to write to again, per account (`scope` = `iventis` or the workspace id). Unsubscribes are **not** here: they already have a home on the contact (`contacts.unsubscribed_at`, guide 09), shown in Contacts.

### B2. The jobs table

Create `backend/src/db/schema/jobs.ts`:

```ts
// backend/src/db/schema/jobs.ts
/**
 * jobs: work done in the background by the worker (scripts/worker.ts), kept
 * in our own database (D-82: no outside job service).
 *
 * A job is a kind ("email.send"), a JSON payload, and when to run it. The
 * worker claims due jobs with FOR UPDATE SKIP LOCKED, so two workers never run
 * the same job; a job whose worker died is taken again once its lock expires.
 * A failed job is tried again later (1, 5, 30, 120 minutes...) until
 * max_attempts, then left as "failed" with the error, for a person to read.
 *
 * dedupe_key: at most one job with the same key ever exists. Used for
 * schedules ("email.events at 10:20" is enqueued by every worker tick, but
 * only once) and for "send this reminder once".
 *
 * Status: queued → running → done | failed (and back to queued for a retry).
 */
import { index, integer, jsonb, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";

const at = () => timestamp({ withTimezone: true, precision: 3 });

export const jobs = pgTable(
  "jobs",
  {
    id: text().primaryKey(), // job_...
    kind: text().notNull(),
    payload: jsonb().$type<Record<string, unknown>>().notNull().default({}),
    status: text().notNull().default("queued"),
    runAt: at().notNull().defaultNow(),
    attempts: integer().notNull().default(0),
    maxAttempts: integer().notNull().default(5),
    lockedUntil: at(),
    lastError: text(),
    dedupeKey: text(),
    createdAt: at().notNull().defaultNow(),
    finishedAt: at(),
  },
  (t) => [uniqueIndex("jobs_dedupe_idx").on(t.dedupeKey), index("jobs_due_idx").on(t.status, t.runAt)],
);
```

Add it to `backend/src/db/schema/index.ts`:

```ts
export * from "./jobs.ts";
```

Add the id prefix `"job"` to `IdPrefix` in `backend/src/lib/id.ts`:

```ts
export type IdPrefix = "evt" | "tkt" | … | "ivn" | "job";
```

### B3. The migration

```
cd backend
npx drizzle-kit generate --name email_sending
```

This writes `src/db/migrations/0014_email_sending.sql`. **Add three lines at the end by hand**: emails saved before this migration have status `queued` but were never meant to be sent, so they get the new `outbox` status:

```sql
--> statement-breakpoint
-- Emails saved before this migration were never sent (EMAIL_TRANSPORT=outbox): give them the new "outbox" status.
UPDATE "email_outbox" SET "status" = 'outbox' WHERE "status" = 'queued';
```

The whole file:

```sql
-- backend/src/db/migrations/0014_email_sending.sql
CREATE TABLE "email_accounts" (
	"workspace_id" text PRIMARY KEY NOT NULL,
	"provider" text DEFAULT 'brevo' NOT NULL,
	"api_key" text NOT NULL,
	"key_last4" text NOT NULL,
	"account_email" text NOT NULL,
	"sender_name" text NOT NULL,
	"sender_email" text NOT NULL,
	"reply_to" text,
	"status" text DEFAULT 'ok' NOT NULL,
	"problem" text,
	"events_pulled_to" timestamp (3) with time zone,
	"connected_by" text,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "email_cursors" (
	"account" text PRIMARY KEY NOT NULL,
	"events_pulled_to" timestamp (3) with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "email_events" (
	"outbox_id" text NOT NULL,
	"type" text NOT NULL,
	"at" timestamp (3) with time zone NOT NULL,
	"detail" text DEFAULT '' NOT NULL,
	CONSTRAINT "email_events_outbox_id_type_at_detail_pk" PRIMARY KEY("outbox_id","type","at","detail")
);
--> statement-breakpoint
CREATE TABLE "email_suppressions" (
	"scope" text NOT NULL,
	"email" text NOT NULL,
	"reason" text NOT NULL,
	"detail" text,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "email_suppressions_scope_email_pk" PRIMARY KEY("scope","email")
);
--> statement-breakpoint
CREATE TABLE "jobs" (
	"id" text PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"run_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"max_attempts" integer DEFAULT 5 NOT NULL,
	"locked_until" timestamp (3) with time zone,
	"last_error" text,
	"dedupe_key" text,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp (3) with time zone
);
--> statement-breakpoint
ALTER TABLE "email_outbox" ADD COLUMN "category" text DEFAULT 'account' NOT NULL;--> statement-breakpoint
ALTER TABLE "email_outbox" ADD COLUMN "workspace_id" text;--> statement-breakpoint
ALTER TABLE "email_outbox" ADD COLUMN "event_id" text;--> statement-breakpoint
ALTER TABLE "email_outbox" ADD COLUMN "reply_to" text;--> statement-breakpoint
ALTER TABLE "email_outbox" ADD COLUMN "via" text DEFAULT 'outbox' NOT NULL;--> statement-breakpoint
ALTER TABLE "email_outbox" ADD COLUMN "skip_reason" text;--> statement-breakpoint
ALTER TABLE "email_outbox" ADD COLUMN "provider_message_id" text;--> statement-breakpoint
ALTER TABLE "email_outbox" ADD COLUMN "attempts" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "email_outbox" ADD COLUMN "last_error" text;--> statement-breakpoint
ALTER TABLE "email_outbox" ADD COLUMN "sent_at" timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "email_outbox" ADD COLUMN "delivered_at" timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "email_outbox" ADD COLUMN "opened_at" timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "email_outbox" ADD COLUMN "clicked_at" timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "email_accounts" ADD CONSTRAINT "email_accounts_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "email_accounts" ADD CONSTRAINT "email_accounts_connected_by_user_id_fk" FOREIGN KEY ("connected_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "email_events" ADD CONSTRAINT "email_events_outbox_id_email_outbox_id_fk" FOREIGN KEY ("outbox_id") REFERENCES "public"."email_outbox"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "email_events_type_idx" ON "email_events" USING btree ("type","at");--> statement-breakpoint
CREATE INDEX "email_suppressions_email_idx" ON "email_suppressions" USING btree ("email");--> statement-breakpoint
CREATE UNIQUE INDEX "jobs_dedupe_idx" ON "jobs" USING btree ("dedupe_key");--> statement-breakpoint
CREATE INDEX "jobs_due_idx" ON "jobs" USING btree ("status","run_at");--> statement-breakpoint
ALTER TABLE "email_outbox" ADD CONSTRAINT "email_outbox_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "email_outbox_workspace_idx" ON "email_outbox" USING btree ("workspace_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "email_outbox_message_idx" ON "email_outbox" USING btree ("provider_message_id");--> statement-breakpoint
-- Emails saved before this migration were never sent (EMAIL_TRANSPORT=outbox): give them the new "outbox" status.
UPDATE "email_outbox" SET "status" = 'outbox' WHERE "status" = 'queued';
```

Apply it: `npm run db:migrate` (in `backend/`). The test database is migrated automatically by the tests (guide 06).

---

## Part C: the job queue and the worker (D-82)

### C1. Why our own queue

The owner chose (2026-12-27) to keep background jobs in our own Postgres rather than a hosted job service: nothing external to sign up for or pay, it works the same on a laptop and in production, and jobs can be added **in the same database transaction** as the data they're about (a reminder is scheduled in the same transaction that registers the guest). The cost is one small module and one extra process (the worker).

### C2. `jobs/queue.ts`

Create `backend/src/jobs/queue.ts`:

```ts
// backend/src/jobs/queue.ts
/**
 * The job queue, in our own Postgres (table jobs, db/schema/jobs.ts).
 *
 *   enqueue(kind, payload, options)  add a job (optionally later, optionally once per dedupe key)
 *   runDue(handlers, options)        claim the jobs that are due and run them (the worker calls this)
 *
 * Claiming uses UPDATE ... WHERE id IN (SELECT ... FOR UPDATE SKIP LOCKED):
 * each due job is taken by exactly one worker, and a worker that dies mid-job
 * only holds it until locked_until, after which another worker retries it.
 *
 * A handler that throws is retried after RETRY_MINUTES[attempt] (then the
 * last value) until max_attempts; a PermanentJobError fails it at once
 * (retrying would give the same answer, e.g. "this email has no sender").
 */
import { and, eq, inArray, lt, sql } from "drizzle-orm";
import { db } from "../db/client.ts";
import { jobs } from "../db/schema/index.ts";
import { newId } from "../lib/id.ts";
import type { Tx } from "../services/events.ts";

export type JobRow = typeof jobs.$inferSelect;
export type JobHandler = (payload: Record<string, unknown>, job: JobRow) => Promise<void>;
export type Handlers = Record<string, JobHandler>;

/** Minutes to wait before try 2, 3, 4, 5, then every 6 hours. */
export const RETRY_MINUTES = [1, 5, 30, 120, 360];
/** How long a claimed job stays locked before another worker may take it. */
export const LOCK_MINUTES = 10;

/** A failure that a retry can't fix. */
export class PermanentJobError extends Error {}

export type EnqueueOptions = {
  runAt?: Date;
  /** At most one job with this key ever exists; a second enqueue does nothing. */
  dedupeKey?: string;
  maxAttempts?: number;
};

/** Adds a job. Returns its id, or null when a job with the same dedupe key already exists. */
export async function enqueue(kind: string, payload: Record<string, unknown> = {}, options: EnqueueOptions = {}, tx: Tx | typeof db = db): Promise<string | null> {
  const [row] = await tx
    .insert(jobs)
    .values({
      id: newId("job"),
      kind,
      payload,
      runAt: options.runAt ?? new Date(),
      dedupeKey: options.dedupeKey ?? null,
      maxAttempts: options.maxAttempts ?? 5,
    })
    .onConflictDoNothing({ target: jobs.dedupeKey })
    .returning({ id: jobs.id });
  return row?.id ?? null;
}

/** Takes up to `limit` due jobs for this worker. */
export async function claim(limit: number, now = new Date()): Promise<JobRow[]> {
  const result = await db.execute<Record<string, unknown>>(sql`
    update jobs set status = 'running', attempts = attempts + 1,
      locked_until = ${now}::timestamptz + make_interval(mins => ${LOCK_MINUTES})
    where id in (
      select id from jobs
      where (status = 'queued' and run_at <= ${now}::timestamptz)
         or (status = 'running' and locked_until < ${now}::timestamptz)
      order by run_at
      limit ${limit}
      for update skip locked
    )
    returning id`);
  const ids = result.rows.map((r) => String(r.id));
  if (!ids.length) return [];
  return db.select().from(jobs).where(inArray(jobs.id, ids));
}

function retryAt(attempts: number, now: Date): Date {
  const minutes = RETRY_MINUTES[Math.min(attempts - 1, RETRY_MINUTES.length - 1)]!;
  return new Date(now.getTime() + minutes * 60_000);
}

/** Runs one claimed job and records how it went. */
export async function runJob(job: JobRow, handlers: Handlers, now = () => new Date()): Promise<"done" | "retry" | "failed"> {
  const handler = handlers[job.kind];
  try {
    if (!handler) throw new PermanentJobError(`No handler for job kind "${job.kind}"`);
    await handler(job.payload, job);
    await db.update(jobs).set({ status: "done", lockedUntil: null, lastError: null, finishedAt: now() }).where(eq(jobs.id, job.id));
    return "done";
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const permanent = err instanceof PermanentJobError || job.attempts >= job.maxAttempts;
    if (permanent) {
      await db.update(jobs).set({ status: "failed", lockedUntil: null, lastError: message, finishedAt: now() }).where(eq(jobs.id, job.id));
      console.error(`[jobs] ${job.kind} ${job.id} failed for good: ${message}`);
      return "failed";
    }
    await db.update(jobs).set({ status: "queued", lockedUntil: null, lastError: message, runAt: retryAt(job.attempts, now()) }).where(eq(jobs.id, job.id));
    console.warn(`[jobs] ${job.kind} ${job.id} try ${job.attempts} failed, will retry: ${message}`);
    return "retry";
  }
}

/** Claims and runs every due job, up to `limit` per round, until none are due. Returns how many ran. */
export async function runDue(handlers: Handlers, options: { limit?: number; now?: () => Date; maxRounds?: number } = {}): Promise<number> {
  const now = options.now ?? (() => new Date());
  let ran = 0;
  for (let round = 0; round < (options.maxRounds ?? 20); round++) {
    const batch = await claim(options.limit ?? 10, now());
    if (!batch.length) break;
    for (const job of batch) {
      await runJob(job, handlers, now);
      ran++;
    }
  }
  return ran;
}

/** Deletes finished jobs older than `days` (failed ones are kept twice as long, for reading). */
export async function cleanUp(days = 7, now = new Date()): Promise<number> {
  const done = new Date(now.getTime() - days * 86_400_000);
  const failed = new Date(now.getTime() - 2 * days * 86_400_000);
  const a = await db.delete(jobs).where(and(eq(jobs.status, "done"), lt(jobs.finishedAt, done))).returning({ id: jobs.id });
  const b = await db.delete(jobs).where(and(eq(jobs.status, "failed"), lt(jobs.finishedAt, failed))).returning({ id: jobs.id });
  return a.length + b.length;
}
```

How it works, step by step:

1. **`enqueue(kind, payload, options)`** inserts a row. With a `dedupeKey`, `ON CONFLICT (dedupe_key) DO NOTHING` makes a second enqueue with the same key a no-op and returns `null`. Pass a transaction (`tx`) to enqueue together with other changes.
2. **`claim(limit, now)`** is one SQL statement:

   ```sql
   update jobs set status = 'running', attempts = attempts + 1, locked_until = now + 10 minutes
   where id in (
     select id from jobs
     where (status = 'queued' and run_at <= now)          -- due
        or (status = 'running' and locked_until < now)    -- its worker died
     order by run_at limit 10
     for update skip locked                               -- rows another worker is claiming are skipped, not waited for
   )
   returning id
   ```

   `FOR UPDATE SKIP LOCKED` is what lets any number of workers run safely: each due row is locked by exactly one claim. A worker that crashes mid-job leaves `status = running`; after `LOCK_MINUTES` the row counts as due again.
3. **`runJob(job)`** calls the handler for `job.kind`. Success → `done`. A thrown error → back to `queued` with `run_at` = now + `RETRY_MINUTES[attempts − 1]` (1, 5, 30, 120, then every 360 minutes), until `max_attempts`; then `failed` with the error kept in `last_error`. A `PermanentJobError` (or an unknown kind) fails at once: retrying couldn't help.
4. **`runDue()`** claims and runs batches until nothing is due (at most 20 rounds, so one tick can't run forever).
5. **`cleanUp()`** deletes `done` jobs older than 7 days and `failed` ones older than 14.

All times come from a `now` argument, so tests can move the clock (Part H).

### C3. `jobs/worker.ts`: what each job does, and the timetable

Create `backend/src/jobs/worker.ts`:

```ts
// backend/src/jobs/worker.ts
/**
 * The worker's job kinds and timetable. scripts/worker.ts calls tick() every
 * few seconds; tests call it with a fixed clock.
 *
 * Job kinds (HANDLERS):
 *   email.send     send one recorded email (email/index.ts deliverJob)
 *   email.events   pull delivery reports from Brevo (email/events.ts)
 *   ivy.watch      Ivy's daily look at every workspace (services/ivy-watch.ts)
 *   jobs.cleanup   delete finished jobs older than a week
 *
 * Timetable (SCHEDULES): each entry is due once per slot. A tick enqueues the
 * current slot's job with the dedupe key "<kind>@<slot start>", so however many
 * workers tick, and however often, each slot runs once. A worker that was off
 * for a while runs the current slot when it starts (missed earlier slots are
 * not run twice over: only the latest counts).
 */
import { pullEvents } from "../email/events.ts";
import { deliverJob } from "../email/index.ts";
import { watchAll } from "../services/ivy-watch.ts";
import { cleanUp, enqueue, type Handlers, runDue } from "./queue.ts";

export const HANDLERS: Handlers = {
  "email.send": deliverJob,
  "email.events": async () => {
    const r = await pullEvents(new Date(), (line) => console.warn(`[email.events] ${line}`));
    if (r.events || r.failed) console.info(`[email.events] ${r.accounts} accounts, ${r.events} new events, ${r.failed} failed`);
  },
  "ivy.watch": async () => {
    const r = await watchAll(new Date(), (line) => console.info(`[ivy.watch] ${line}`));
    console.info(`[ivy.watch] ${r.workspaces} workspaces, ${r.nudges} nudges, ${r.debriefs} debriefs, ${r.failed} failed`);
  },
  "jobs.cleanup": async () => {
    await cleanUp();
  },
};

export type Schedule =
  /** Every N minutes, on the clock (10 → :00, :10, :20...). */
  | { kind: string; everyMinutes: number }
  /** Once a day at this UTC hour and minute. */
  | { kind: string; dailyAtUtc: { hour: number; minute: number } };

export const SCHEDULES: Schedule[] = [
  { kind: "email.events", everyMinutes: 10 },
  // 01:00 UTC = 02:00 in Lagos, after the nightly form checks have started
  { kind: "ivy.watch", dailyAtUtc: { hour: 1, minute: 0 } },
  { kind: "jobs.cleanup", dailyAtUtc: { hour: 3, minute: 30 } },
];

/** The start of the slot `now` falls in (the latest time the schedule was due). */
export function slotStart(s: Schedule, now: Date): Date {
  if ("everyMinutes" in s) {
    const ms = s.everyMinutes * 60_000;
    return new Date(Math.floor(now.getTime() / ms) * ms);
  }
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), s.dailyAtUtc.hour, s.dailyAtUtc.minute);
  return new Date(today <= now.getTime() ? today : today - 86_400_000);
}

/** Enqueues each schedule's current slot (once ever, thanks to the dedupe key). */
export async function enqueueSchedules(now = new Date(), schedules = SCHEDULES): Promise<number> {
  let added = 0;
  for (const s of schedules) {
    const slot = slotStart(s, now);
    if (await enqueue(s.kind, {}, { runAt: slot, dedupeKey: `${s.kind}@${slot.toISOString()}`, maxAttempts: 2 })) added++;
  }
  return added;
}

/** One round of the worker: the timetable, then every due job. */
export async function tick(now = () => new Date(), handlers = HANDLERS): Promise<number> {
  await enqueueSchedules(now());
  return runDue(handlers, { now });
}
```

The timetable trick: every tick computes the **current slot** of each schedule (`slotStart`: 10:27 → 10:20 for "every 10 minutes"; the last 01:00 UTC for "daily at 01:00") and enqueues it with the dedupe key `"<kind>@<slot start>"`. Ten workers ticking every 5 seconds still create one job per slot. A worker that was stopped for two days runs today's slot when it starts, not every missed one.

| Kind | When | Does |
|---|---|---|
| `email.send` | enqueued when Brevo couldn't take an email | `deliverJob` (Part E3) |
| `email.events` | every 10 minutes | pulls delivery reports (Part E5) |
| `ivy.watch` | daily, 01:00 UTC (02:00 in Lagos) | Ivy's daily look (guide 27) |
| `jobs.cleanup` | daily, 03:30 UTC | deletes old finished jobs |

Scheduled jobs get `maxAttempts: 2`: if a slot fails twice, the next slot comes soon anyway.

### C4. The worker process

Create `backend/scripts/worker.ts`:

```ts
// backend/scripts/worker.ts
/**
 * The background worker: runs due jobs (sending emails, retries, Brevo's
 * delivery reports, Ivy's daily look) from the jobs table.
 *
 *   npm run worker            keep running (Ctrl+C to stop)
 *   npm run worker -- --once  one round, then exit (scheduled tasks, checks)
 *
 * Run exactly as many as you like: jobs are claimed with SKIP LOCKED, so two
 * workers never run the same job. In production, run one next to the app.
 */
import { pool } from "../src/db/client.ts";
import { tick } from "../src/jobs/worker.ts";

const EVERY_MS = 5_000;
const once = process.argv.includes("--once");

let stopping = false;
const stop = () => {
  if (!stopping) console.info("[worker] stopping after this round…");
  stopping = true;
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);

console.info(`[worker] started${once ? " (one round)" : `, every ${EVERY_MS / 1000}s`}`);
let code = 0;
try {
  while (!stopping) {
    try {
      const ran = await tick();
      if (ran) console.info(`[worker] ran ${ran} job${ran === 1 ? "" : "s"}`);
    } catch (err) {
      // A database hiccup must not kill the worker: log it and try again next round.
      console.error("[worker] round failed:", err);
      if (once) code = 1;
    }
    if (once) break;
    await new Promise((r) => setTimeout(r, EVERY_MS));
  }
} finally {
  await pool.end();
  process.exitCode = code;
}
```

Add the scripts. In `backend/package.json`, next to `ivy:watch`:

```json
"worker": "node --env-file-if-exists=../.env scripts/worker.ts",
```

In the root `package.json`, **with the trailing `--`** (without it npm keeps `--once` for itself and the worker never sees it: the same trap as `packs:check` in guide 22):

```json
"worker": "npm run worker --workspace backend --",
```

Run it:

```
npm run worker            # keeps running; Ctrl+C stops it after the current round
npm run worker -- --once  # one round, then exits (used by the nightly task)
```

**Locally**, run `npm run worker` in a second terminal next to the app whenever you work on email. The nightly task (guide 22's `C:\Users\<you>\.iventis-checks\run-nightly.cmd`) now ends with one worker round instead of `npm run ivy:watch`, so Ivy's look, delivery reports and retries happen nightly even with no worker left running:

```bat
rem One round of the background worker (guide 28): Ivy watches (its 01:00 UTC slot, after the form checks so drift
rem is fresh), Brevo delivery reports, retries of failed emails and the jobs clean-up. A worker left running does the same.
call npm run worker -- --once >> "%USERPROFILE%\.iventis-checks\checks.log" 2>&1
```

(`npm run ivy:watch` still exists for running the look by hand.)

**In production**, run one worker process next to the app, restarted if it stops (a second service on the same host, or a container). More than one is safe.

---

## Part D: the Brevo client

Create `backend/src/integrations/brevo.ts`:

```ts
// backend/src/integrations/brevo.ts
/**
 * The few Brevo API calls Iventis makes. Docs: https://developers.brevo.com/reference
 * Each call takes the API key of the account it acts for: Iventis's own
 * (BREVO_API_KEY) or an organiser's (email_accounts, decrypted).
 *
 *   account   GET  /account                      is the key valid, whose account is it?
 *   senders   GET  /senders                      the account's senders (only active = verified ones can send)
 *   send      POST /smtp/email                   send one transactional email; returns Brevo's messageId
 *   events    GET  /smtp/statistics/events       what happened to sent emails (delivered, opened, bounced...)
 *
 * BREVO_API_URL is https://api.brevo.com/v3 except in tests, which point it at
 * a stand-in server (tests/fake-brevo.ts).
 */
import { AppError } from "../api/errors.ts";
import { env } from "../env.ts";

/** Brevo refused or couldn't be reached. 502: the problem is upstream, not in the request. */
export class BrevoError extends AppError {
  readonly httpStatus: number;
  readonly brevoCode: string | null;
  constructor(message: string, httpStatus: number, brevoCode: string | null = null) {
    super(502, "email_provider_error", message, { provider: "brevo", status: httpStatus, code: brevoCode });
    this.httpStatus = httpStatus;
    this.brevoCode = brevoCode;
  }
  /** The key itself is wrong, revoked, or blocked for this server's IP address: retrying won't help. */
  get keyProblem(): boolean {
    return this.httpStatus === 401 || this.httpStatus === 403;
  }
  /** Worth trying again later: Brevo was down, busy or unreachable. */
  get temporary(): boolean {
    return this.httpStatus === 0 || this.httpStatus === 429 || this.httpStatus >= 500;
  }
}

async function call<T>(apiKey: string, method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${env.BREVO_API_URL}${path}`, {
      method,
      headers: { "api-key": apiKey, accept: "application/json", ...(body ? { "content-type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new BrevoError("We couldn't reach Brevo. Please try again in a moment.", 0);
  }
  if (res.status === 204) return undefined as T;
  const json = (await res.json().catch(() => null)) as (T & { code?: string; message?: string }) | null;
  if (!res.ok) {
    throw new BrevoError(json?.message ?? `Brevo answered ${res.status}.`, res.status, json?.code ?? null);
  }
  return json as T;
}

export type BrevoAccount = { email: string; companyName: string | null; plan: string | null; credits: number | null };

export async function account(apiKey: string): Promise<BrevoAccount> {
  const d = await call<{ email: string; companyName?: string; plan?: { type: string; credits?: number; creditsType?: string }[] }>(apiKey, "GET", "/account");
  const plan = d.plan?.find((p) => p.creditsType === "sendLimit") ?? d.plan?.[0];
  return { email: d.email, companyName: d.companyName ?? null, plan: plan?.type ?? null, credits: plan?.credits ?? null };
}

export type BrevoSender = { id: number; name: string; email: string; active: boolean };

export async function senders(apiKey: string): Promise<BrevoSender[]> {
  const d = await call<{ senders?: { id: number; name: string; email: string; active: boolean }[] }>(apiKey, "GET", "/senders");
  return (d.senders ?? []).map((s) => ({ id: s.id, name: s.name, email: s.email.toLowerCase(), active: s.active }));
}

export type OutgoingEmail = {
  from: { name: string; email: string };
  to: { email: string; name?: string };
  replyTo?: { email: string; name?: string } | null;
  subject: string;
  html: string;
  text: string;
  headers?: Record<string, string>;
  /** Shown in Brevo's own logs, e.g. ["iventis", "ticket"] */
  tags?: string[];
};

export async function send(apiKey: string, email: OutgoingEmail): Promise<{ messageId: string }> {
  const d = await call<{ messageId: string }>(apiKey, "POST", "/smtp/email", {
    sender: email.from,
    to: [email.to],
    ...(email.replyTo ? { replyTo: email.replyTo } : {}),
    subject: email.subject,
    htmlContent: email.html,
    textContent: email.text,
    ...(email.headers ? { headers: email.headers } : {}),
    ...(email.tags?.length ? { tags: email.tags } : {}),
  });
  return { messageId: d.messageId };
}

/** Brevo's event names, mapped to ours (email_events.type). Brevo events not listed are ignored. */
export const EVENT_TYPES: Record<string, string> = {
  delivered: "delivered",
  opened: "opened",
  uniqueOpened: "opened",
  clicks: "clicked",
  softBounces: "soft_bounce",
  hardBounces: "hard_bounce",
  blocked: "blocked",
  invalid: "invalid",
  spam: "complained",
  unsubscribed: "unsubscribed",
  deferred: "deferred",
  error: "error",
};

export type BrevoEvent = { messageId: string; email: string; event: string; date: string; reason?: string; link?: string };

/**
 * Events between two days (Brevo filters by whole days, in its account's time
 * zone), oldest first, up to 2,500 at a time: call again with a larger offset
 * while a full page comes back.
 */
export async function events(apiKey: string, query: { startDate: string; endDate: string; offset: number; limit: number }): Promise<BrevoEvent[]> {
  const qs = new URLSearchParams({
    startDate: query.startDate,
    endDate: query.endDate,
    offset: String(query.offset),
    limit: String(query.limit),
    sort: "asc",
  });
  const d = await call<{ events?: BrevoEvent[] }>(apiKey, "GET", `/smtp/statistics/events?${qs}`);
  return d.events ?? [];
}
```

Notes:

- Brevo authenticates with an **`api-key` header** (not `Authorization: Bearer`).
- `BrevoError` says what kind of failure it was, because the sender reacts differently: **`keyProblem`** (401/403: wrong, deleted or IP-blocked key → retrying won't help), **`temporary`** (unreachable, 429 rate limit, 5xx → retry later), anything else (400: e.g. an invalid recipient → fail this one email).
- `send()` posts to `/smtp/email` with `sender`, `to`, optional `replyTo`, `subject`, `htmlContent`, `textContent`, our `headers` (the unsubscribe headers) and `tags` (`["iventis", "<kind>"]`, which show up in Brevo's own logs, handy for support). Brevo answers `201 { messageId: "<…@smtp-relay.mailin.fr>" }`.
- `events()` reads `/smtp/statistics/events` with `startDate`/`endDate` (whole days), `offset`, `limit` (max 2,500) and `sort=asc`. `EVENT_TYPES` maps Brevo's names to ours:

| Brevo | Ours | Effect (Part E5) |
|---|---|---|
| `delivered` | `delivered` | `sent` → `delivered`, `delivered_at` |
| `opened`, `uniqueOpened` | `opened` | `opened_at` (first time) |
| `clicks` | `clicked` | `clicked_at`, and `opened_at` if still empty |
| `hardBounces`, `invalid`, `blocked` | `hard_bounce`, `invalid`, `blocked` | `bounced`, address suppressed |
| `spam` | `complained` | `complained`, address suppressed for that account |
| `unsubscribed` | `unsubscribed` | contact unsubscribed |
| `softBounces`, `deferred`, `error` | same | recorded only (Brevo retries soft bounces itself) |

`BREVO_API_URL` is the real API except in tests, which point it at a stand-in (Part H).

---

## Part E: sending

### E1. Kinds and categories

Create `backend/src/email/kinds.ts`:

```ts
// backend/src/email/kinds.ts
/**
 * Every kind of email the app sends, and its category. The category decides
 * who may skip it and which account sends it (D-81):
 *
 *   account        Iventis's own emails to people using Iventis (login links,
 *                  password resets, team invitations, alerts to the Iventis
 *                  team). Always from Iventis's Brevo; never skipped.
 *   transactional  what a guest must get because of something they did (their
 *                  ticket, a refund notice) and the organiser's test email.
 *                  From the organiser's Brevo when linked, else from Iventis's
 *                  ("<Workspace> via Iventis"). Skipped only for an address
 *                  that bounced for good or complained.
 *   reminder       automatic emails about an event the guest registered for
 *                  (confirmation, 7 days, 1 day, 2 hours before). Organiser's
 *                  Brevo only; skipped if the guest unsubscribed.
 *   marketing      everything else to guests (thank-you, "we missed you",
 *                  next-event invites, one-off emails). Organiser's Brevo only;
 *                  skipped if the guest unsubscribed.
 *
 * Reminder and marketing emails carry an unsubscribe link and the one-click
 * unsubscribe headers (RFC 8058) that Gmail and Yahoo require of bulk senders.
 */
export const EMAIL_CATEGORIES = ["account", "transactional", "reminder", "marketing"] as const;
export type EmailCategory = (typeof EMAIL_CATEGORIES)[number];

export const EMAIL_KINDS = {
  magic_link: "account",
  reset_password: "account",
  invitation: "account",
  pack_check: "account", // to TEAM_ALERT_EMAIL
  ai_spend: "account", // to TEAM_ALERT_EMAIL
  ticket: "transactional",
  refund: "transactional",
  test: "transactional", // Settings › Email sending › Send a test email
} as const satisfies Record<string, EmailCategory>;

export type EmailKind = keyof typeof EMAIL_KINDS;

export const categoryOf = (kind: EmailKind): EmailCategory => EMAIL_KINDS[kind];

/** Categories that only an organiser's own Brevo account may send. */
export const needsOwnSender = (c: EmailCategory) => c === "reminder" || c === "marketing";

/** Categories a guest can unsubscribe from. */
export const unsubscribable = (c: EmailCategory) => c === "reminder" || c === "marketing";
```

The four categories are the core rule of D-81:

| Category | Kinds now | Sent by | Skipped when |
|---|---|---|---|
| `account` | `magic_link`, `reset_password`, `invitation`, `pack_check`, `ai_spend` | Iventis's Brevo, always | never |
| `transactional` | `ticket`, `refund`, `test` | the organiser's Brevo, else Iventis's as "<Workspace> via Iventis" | the address bounced for good (any account) or complained (this account) |
| `reminder` | (slice 23) | the organiser's Brevo **only** | as transactional, or the guest unsubscribed, or no working organiser account (`no_sender`, `sender_broken`) |
| `marketing` | (slices 23–24) | the organiser's Brevo **only** | as reminder |

A new kind is one line in `EMAIL_KINDS`; TypeScript then accepts it everywhere `EmailKind` is used.

### E2. Unsubscribe links

Create `backend/src/email/unsubscribe.ts`:

```ts
// backend/src/email/unsubscribe.ts
/**
 * Unsubscribe links. A link carries who unsubscribes from whom
 * ("<workspace id>|<email>") and a signature, so nobody can unsubscribe
 * another person by editing the link, and no database row is needed per email.
 *
 *   token = base64url("<workspace id>|<email>") + "." + base64url(HMAC-SHA256(...)), first 16 bytes
 *
 * The key is derived from BETTER_AUTH_SECRET with a label, so it differs from
 * every other use of that secret. Links never expire: an old email's link must
 * keep working.
 *
 * Unsubscribing sets contacts.unsubscribed_at for that workspace only: the
 * person still hears from other organisers, and still gets their ticket.
 */
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { db } from "../db/client.ts";
import { contacts, workspace } from "../db/schema/index.ts";
import { env } from "../env.ts";

const key = () => createHash("sha256").update(`${env.BETTER_AUTH_SECRET}:email-unsubscribe:v1`).digest();
const sign = (payload: string) => createHmac("sha256", key()).update(payload).digest().subarray(0, 16);

export function unsubscribeToken(workspaceId: string, email: string): string {
  const payload = `${workspaceId}|${email.toLowerCase()}`;
  return `${Buffer.from(payload).toString("base64url")}.${sign(payload).toString("base64url")}`;
}

/** The workspace and address a token is for, or null when it was changed or made up. */
export function readUnsubscribeToken(token: string): { workspaceId: string; email: string } | null {
  const [p, s] = token.split(".");
  if (!p || !s) return null;
  const payload = Buffer.from(p, "base64url").toString("utf8");
  const given = Buffer.from(s, "base64url");
  const expected = sign(payload);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  const bar = payload.indexOf("|");
  if (bar < 1) return null;
  return { workspaceId: payload.slice(0, bar), email: payload.slice(bar + 1) };
}

const base = () => env.APP_URL.replace(/\/$/, "");
/** The page a person opens from the link in the email. */
export const unsubscribePageUrl = (token: string) => `${base()}/u/${token}`;
/** Where mail apps POST "List-Unsubscribe=One-Click" (RFC 8058). */
export const unsubscribePostUrl = (token: string) => `${base()}/api/v1/email/unsubscribe/${token}`;

export type UnsubscribeState = { workspaceName: string; email: string; unsubscribed: boolean };

/** Hides most of the address on the public page: "am***@example.com". */
export const maskEmail = (email: string) => {
  const [user = "", domain = ""] = email.split("@");
  return `${user.slice(0, 2)}${"*".repeat(Math.max(1, Math.min(user.length - 2, 5)))}@${domain}`;
};

/** Sets or clears the contact's unsubscribe. null when the token is invalid or the workspace is gone. */
export async function setUnsubscribed(token: string, unsubscribed: boolean, now = new Date()): Promise<UnsubscribeState | null> {
  const who = readUnsubscribeToken(token);
  if (!who) return null;
  const [ws] = await db.select({ name: workspace.name }).from(workspace).where(eq(workspace.id, who.workspaceId)).limit(1);
  if (!ws) return null;
  await db
    .update(contacts)
    .set({ unsubscribedAt: unsubscribed ? now : null })
    .where(and(eq(contacts.workspaceId, who.workspaceId), eq(contacts.email, who.email)));
  return { workspaceName: ws.name, email: maskEmail(who.email), unsubscribed };
}

/** What the page shows before any click. */
export async function unsubscribeState(token: string): Promise<UnsubscribeState | null> {
  const who = readUnsubscribeToken(token);
  if (!who) return null;
  const [ws] = await db.select({ name: workspace.name }).from(workspace).where(eq(workspace.id, who.workspaceId)).limit(1);
  if (!ws) return null;
  const [c] = await db
    .select({ at: contacts.unsubscribedAt })
    .from(contacts)
    .where(and(eq(contacts.workspaceId, who.workspaceId), eq(contacts.email, who.email)))
    .limit(1);
  return { workspaceName: ws.name, email: maskEmail(who.email), unsubscribed: !!c?.at };
}
```

The token is `base64url("<workspace id>|<email>")` + `.` + the first 16 bytes of an HMAC-SHA256 of the same text. Nothing is stored per email, links never expire, and changing the address or workspace in a link breaks the signature (`readUnsubscribeToken` returns `null`, compared with `timingSafeEqual`). The HMAC key is derived from `BETTER_AUTH_SECRET` with a label (`:email-unsubscribe:v1`), so it never equals any other use of that secret.

Two addresses per token:

- `unsubscribePageUrl` → `/u/<token>`: the link at the bottom of the email; a page with a button (Part G3).
- `unsubscribePostUrl` → `/api/v1/email/unsubscribe/<token>`: what mail apps POST when the person presses their built-in "Unsubscribe" (RFC 8058). It goes in the `List-Unsubscribe` header, with `List-Unsubscribe-Post: List-Unsubscribe=One-Click`. Gmail and Yahoo require this of bulk senders since 2024.

Unsubscribing sets `contacts.unsubscribed_at` for **that workspace only**.

### E3. `email/index.ts`: the sender

Replace `backend/src/email/index.ts`:

```ts
// backend/src/email/index.ts
/**
 * Sending email (D-81). Every email goes through sendEmail() or queueEmail():
 *
 *   1. who sends it: the organiser's own Brevo account when the workspace has
 *      linked one (email_accounts), else Iventis's own Brevo account, which
 *      only sends account and transactional emails (email/kinds.ts);
 *   2. whether it may go: an address that bounced for good or marked us as
 *      spam is skipped, and a guest who unsubscribed gets no reminder or
 *      marketing email;
 *   3. it is saved in email_outbox (the delivery log) before anything is sent;
 *   4. delivery: with EMAIL_TRANSPORT=outbox nothing leaves the machine
 *      (status "outbox"); with "brevo" it is sent at once (sendEmail) or by
 *      the worker at runAt (queueEmail). A failure Brevo may get over (down,
 *      busy, unreachable) is retried by the worker; one it won't (a rejected
 *      address) is "failed" with Brevo's reason.
 *
 * An organiser's key that Brevo stops accepting marks their account "broken"
 * (shown in Settings); their tickets and refunds then go from Iventis's
 * account so guests still get them.
 */
import { randomUUID } from "node:crypto";
import { and, desc, eq, inArray, isNotNull, or } from "drizzle-orm";
import { db } from "../db/client.ts";
import { contacts, EMAIL_SCOPE_IVENTIS, emailAccounts, emailOutbox, emailSuppressions, workspace } from "../db/schema/index.ts";
import { env } from "../env.ts";
import * as brevo from "../integrations/brevo.ts";
import { enqueue, PermanentJobError } from "../jobs/queue.ts";
import { decryptSecret } from "../lib/secrets.ts";
import { categoryOf, type EmailCategory, type EmailKind, needsOwnSender, unsubscribable } from "./kinds.ts";
import { unsubscribePageUrl, unsubscribePostUrl, unsubscribeToken } from "./unsubscribe.ts";

export type { EmailKind } from "./kinds.ts";

export type Email = {
  kind: EmailKind;
  to: string;
  subject: string;
  /** Plain-text body */
  text: string;
  /** The main button: label and link */
  action?: { label: string; url: string };
  /** The workspace the email is about (guests' emails). Omit for Iventis's own emails. */
  workspaceId?: string;
  eventId?: string;
};

type OutboxRow = typeof emailOutbox.$inferSelect;
type AccountRow = typeof emailAccounts.$inferSelect;

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** "Name <address>" → parts. A bare address is its own name. */
export function parseAddress(value: string): { name: string; email: string } {
  const m = /^\s*(.*?)\s*<\s*([^>]+?)\s*>\s*$/.exec(value);
  if (m) return { name: m[1]!.replace(/^"|"$/g, "") || m[2]!, email: m[2]!.toLowerCase() };
  return { name: value.trim(), email: value.trim().toLowerCase() };
}
export const formatAddress = (a: { name: string; email: string }) => `${a.name.replace(/[<>"]/g, "")} <${a.email}>`;

/** A simple branded HTML version of the email. Designed templates arrive in slice 22. */
function toHtml(email: Email, brand: string, unsubscribeUrl: string | null): string {
  const paragraphs = email.text
    .split("\n\n")
    .map((p) => `<p style="margin:0 0 16px;line-height:1.6;color:#3d4a47">${escape(p).replace(/\n/g, "<br>")}</p>`)
    .join("");
  const button = email.action
    ? `<p style="margin:24px 0"><a href="${escape(email.action.url)}" style="display:inline-block;background:#06201F;color:#fff;text-decoration:none;font-weight:600;padding:14px 24px;border-radius:999px">${escape(email.action.label)}</a></p>`
    : "";
  const footer = unsubscribeUrl
    ? `<p style="margin:16px 0 0;font-size:12px;line-height:1.5;color:#8a948f;text-align:center">You're getting this because you registered for an event by ${escape(brand)}. <a href="${escape(unsubscribeUrl)}" style="color:#8a948f">Unsubscribe</a></p>`
    : "";
  return `<!doctype html><html><body style="margin:0;background:#F5F1E8;font-family:Arial,sans-serif"><div style="max-width:560px;margin:0 auto;padding:32px 24px"><p style="font-weight:700;font-size:20px;color:#06201F;margin:0 0 24px">${escape(brand)}</p><div style="background:#fff;border-radius:24px;padding:32px">${paragraphs}${button}</div>${footer}</div></body></html>`;
}

// ---------------------------------------------------------------- who sends, and may it go

async function accountOf(workspaceId: string): Promise<AccountRow | null> {
  const [row] = await db.select().from(emailAccounts).where(eq(emailAccounts.workspaceId, workspaceId)).limit(1);
  return row ?? null;
}

const iventisSender = () => parseAddress(env.EMAIL_FROM);

type Plan =
  | { via: "workspace" | "iventis"; from: { name: string; email: string }; replyTo: string | null; brand: string }
  | { via: "none"; skipReason: string; from: { name: string; email: string }; replyTo: null; brand: string };

/** Which account sends an email of this category for this workspace. */
async function plan(category: EmailCategory, workspaceId: string | undefined): Promise<Plan> {
  const iventis = iventisSender();
  if (!workspaceId || category === "account") {
    return { via: "iventis", from: iventis, replyTo: env.EMAIL_REPLY_TO ?? null, brand: "iventis" };
  }
  const [ws] = await db.select({ name: workspace.name }).from(workspace).where(eq(workspace.id, workspaceId)).limit(1);
  const brand = ws?.name ?? "iventis";
  const own = await accountOf(workspaceId);
  if (own && own.status === "ok") {
    return { via: "workspace", from: { name: own.senderName, email: own.senderEmail }, replyTo: own.replyTo, brand };
  }
  if (needsOwnSender(category)) {
    return { via: "none", skipReason: own ? "sender_broken" : "no_sender", from: iventis, replyTo: null, brand };
  }
  return { via: "iventis", from: { name: `${brand} via Iventis`, email: iventis.email }, replyTo: env.EMAIL_REPLY_TO ?? null, brand };
}

/** Why this address must not get this email, or null. */
async function blockedReason(category: EmailCategory, to: string, workspaceId: string | undefined, scope: string): Promise<string | null> {
  if (category === "account") return null;
  const [s] = await db
    .select({ reason: emailSuppressions.reason })
    .from(emailSuppressions)
    .where(and(eq(emailSuppressions.email, to), or(eq(emailSuppressions.reason, "bounced"), eq(emailSuppressions.scope, scope))))
    .limit(1);
  if (s) return s.reason === "bounced" ? "bounced" : "complained";
  if (unsubscribable(category) && workspaceId) {
    const [c] = await db
      .select({ id: contacts.id })
      .from(contacts)
      .where(and(eq(contacts.workspaceId, workspaceId), eq(contacts.email, to), isNotNull(contacts.unsubscribedAt)))
      .limit(1);
    if (c) return "unsubscribed";
  }
  return null;
}

// ---------------------------------------------------------------- recording

async function record(email: Email): Promise<OutboxRow> {
  const category = categoryOf(email.kind);
  const to = email.to.toLowerCase();
  const p = await plan(category, email.workspaceId);
  const scope = p.via === "workspace" ? email.workspaceId! : EMAIL_SCOPE_IVENTIS;
  const blocked = p.via === "none" ? p.skipReason : await blockedReason(category, to, email.workspaceId, scope);
  const token = unsubscribable(category) && email.workspaceId ? unsubscribeToken(email.workspaceId, to) : null;
  const pageUrl = token ? unsubscribePageUrl(token) : null;
  const text0 = email.action ? `${email.text}\n\n${email.action.label}: ${email.action.url}` : email.text;
  const text = pageUrl ? `${text0}\n\nUnsubscribe: ${pageUrl}` : text0;
  const row = {
    id: randomUUID(),
    kind: email.kind,
    category,
    workspaceId: email.workspaceId ?? null,
    eventId: email.eventId ?? null,
    to,
    from: formatAddress(p.from),
    replyTo: p.replyTo,
    subject: email.subject,
    text,
    html: toHtml(email, p.brand, pageUrl),
    actionUrl: email.action?.url ?? null,
    // "none" only on a skipped email that no account may send
    via: env.EMAIL_TRANSPORT === "outbox" ? "outbox" : p.via,
    status: blocked ? "skipped" : env.EMAIL_TRANSPORT === "outbox" ? "outbox" : "queued",
    skipReason: blocked,
  };
  const [saved] = await db.insert(emailOutbox).values(row).returning();
  if (blocked) console.info(`[email] ${row.kind} → ${row.to} skipped: ${blocked}`);
  else if (row.status === "outbox") console.info(`[email:outbox] ${row.kind} → ${row.to}: ${row.subject}`);
  return saved!;
}

// ---------------------------------------------------------------- delivery

type Delivery = "sent" | "retry" | "failed" | "skipped" | "nothing";

/** Marks a workspace's Brevo account as broken, with Brevo's words. */
async function markBroken(workspaceId: string, problem: string) {
  await db.update(emailAccounts).set({ status: "broken", problem }).where(eq(emailAccounts.workspaceId, workspaceId));
  console.warn(`[email] Brevo key of workspace ${workspaceId} stopped working: ${problem}`);
}

function headersFor(row: OutboxRow): Record<string, string> | undefined {
  if (!row.workspaceId || !unsubscribable(row.category as EmailCategory)) return undefined;
  const token = unsubscribeToken(row.workspaceId, row.to);
  return {
    "List-Unsubscribe": `<${unsubscribePostUrl(token)}>`,
    "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
  };
}

/**
 * Sends one recorded email through Brevo, once. Safe to call again: only a
 * "queued" email is sent. "retry" means Brevo may accept it later.
 */
export async function deliver(outboxId: string, now = () => new Date()): Promise<Delivery> {
  const [row] = await db.select().from(emailOutbox).where(eq(emailOutbox.id, outboxId)).limit(1);
  if (!row || row.status !== "queued") return "nothing";
  if (env.EMAIL_TRANSPORT === "outbox") {
    await db.update(emailOutbox).set({ status: "outbox", via: "outbox" }).where(eq(emailOutbox.id, row.id));
    return "nothing";
  }

  let via = row.via as "workspace" | "iventis";
  let from = parseAddress(row.from);
  let apiKey: string | undefined;
  if (via === "workspace") {
    const own = row.workspaceId ? await accountOf(row.workspaceId) : null;
    if (own && own.status === "ok") {
      apiKey = decryptSecret(own.apiKey);
      from = { name: own.senderName, email: own.senderEmail };
    } else if (needsOwnSender(row.category as EmailCategory)) {
      await db.update(emailOutbox).set({ status: "skipped", skipReason: own ? "sender_broken" : "no_sender" }).where(eq(emailOutbox.id, row.id));
      return "skipped";
    } else {
      via = "iventis";
    }
  }
  if (via === "iventis") {
    apiKey = env.BREVO_API_KEY;
    if (row.via === "workspace") {
      // Fallen back from a broken organiser account: send as "<Workspace> via Iventis".
      const [ws] = row.workspaceId ? await db.select({ name: workspace.name }).from(workspace).where(eq(workspace.id, row.workspaceId)).limit(1) : [];
      from = { name: `${ws?.name ?? "Iventis"} via Iventis`, email: iventisSender().email };
    }
  }
  if (!apiKey) {
    await db.update(emailOutbox).set({ status: "failed", lastError: "BREVO_API_KEY is not set" }).where(eq(emailOutbox.id, row.id));
    console.error("[email] EMAIL_TRANSPORT=brevo but BREVO_API_KEY is empty");
    return "failed";
  }

  const replyTo = via === "workspace" ? row.replyTo : (env.EMAIL_REPLY_TO ?? null);
  try {
    const { messageId } = await brevo.send(apiKey, {
      from,
      to: { email: row.to },
      replyTo: replyTo ? { email: replyTo } : null,
      subject: row.subject,
      html: row.html,
      text: row.text,
      headers: headersFor(row),
      tags: ["iventis", row.kind],
    });
    await db
      .update(emailOutbox)
      .set({ status: "sent", via, from: formatAddress(from), providerMessageId: messageId, sentAt: now(), attempts: row.attempts + 1, lastError: null })
      .where(eq(emailOutbox.id, row.id));
    return "sent";
  } catch (err) {
    const e = err instanceof brevo.BrevoError ? err : new brevo.BrevoError(err instanceof Error ? err.message : String(err), 0);
    const attempts = row.attempts + 1;
    if (e.keyProblem && via === "workspace" && row.workspaceId) {
      await markBroken(row.workspaceId, e.message);
      // Try again at once: deliver() sees the broken account and falls back (or skips).
      await db.update(emailOutbox).set({ attempts, lastError: e.message }).where(eq(emailOutbox.id, row.id));
      return deliver(outboxId, now);
    }
    if (e.temporary) {
      await db.update(emailOutbox).set({ attempts, lastError: e.message, via }).where(eq(emailOutbox.id, row.id));
      return "retry";
    }
    await db.update(emailOutbox).set({ status: "failed", attempts, lastError: e.message, via }).where(eq(emailOutbox.id, row.id));
    console.error(`[email] ${row.kind} → ${row.to} failed: ${e.message}`);
    return "failed";
  }
}

/** The worker's "email.send" job: throws to be retried while Brevo may still accept it. */
export async function deliverJob(payload: Record<string, unknown>): Promise<void> {
  const id = String(payload.outboxId ?? "");
  if (!id) throw new PermanentJobError("email.send without outboxId");
  const result = await deliver(id);
  if (result === "retry") throw new Error("Brevo did not take the email yet");
}

/**
 * Records an email and sends it now. When Brevo can't take it right now, the
 * worker tries again (1, 5, 30 minutes...). Never throws because of Brevo.
 * Returns the outbox id.
 */
export async function sendEmail(email: Email): Promise<string> {
  const row = await record(email);
  if (row.status !== "queued") return row.id;
  const result = await deliver(row.id);
  if (result === "retry") await enqueue("email.send", { outboxId: row.id }, { runAt: new Date(Date.now() + 60_000), dedupeKey: `email.send:${row.id}` });
  return row.id;
}

/** Records an email for the worker to send at runAt (sequences, one-off emails). Returns the outbox id. */
export async function queueEmail(email: Email, options: { runAt?: Date; dedupeKey?: string } = {}): Promise<string> {
  const row = await record(email);
  if (row.status === "queued") {
    await enqueue("email.send", { outboxId: row.id }, { runAt: options.runAt, dedupeKey: options.dedupeKey ?? `email.send:${row.id}` });
  }
  return row.id;
}

/** Latest emails, newest first. Only used by the development outbox page. */
export async function listOutbox(limit = 50) {
  return db.select().from(emailOutbox).orderBy(desc(emailOutbox.createdAt)).limit(limit);
}

/** Outbox rows by Brevo message id (events pulled from Brevo point at these). */
export async function outboxByMessageIds(ids: string[]) {
  if (!ids.length) return [];
  return db.select().from(emailOutbox).where(inArray(emailOutbox.providerMessageId, ids));
}
```

Reading it in order:

1. **`Email`** gained `workspaceId` and `eventId`. Iventis's own emails leave them out.
2. **`plan(category, workspaceId)`** decides the sending account:
   - no workspace, or category `account` → Iventis (`EMAIL_FROM`, reply-to `EMAIL_REPLY_TO`);
   - the workspace has an `email_accounts` row with `status = ok` → the organiser's sender and reply-to;
   - else `reminder`/`marketing` → **none** (`no_sender`, or `sender_broken` when the account exists but is broken);
   - else → Iventis's address with the name **"<Workspace> via Iventis"**, so a guest recognises the organiser.
3. **`blockedReason()`**: account emails are never blocked. Otherwise a suppression with reason `bounced` in **any** scope blocks (a dead address is dead for everyone), a `complained` only in **this** scope (a complaint is about one sender), and for reminder/marketing an unsubscribed contact blocks.
4. **`record()`** builds the text and HTML (adding the unsubscribe link for reminder/marketing), and inserts the outbox row: `skipped` with the reason, or `outbox` (transport outbox), or `queued`.
5. **`deliver(id)`** sends one `queued` row through Brevo, once:
   - it reads the organiser's account again at send time (it may have changed since the email was queued). Broken or gone → reminder/marketing are skipped, transactional falls back to Iventis's account and name;
   - success → `sent`, `provider_message_id`, `sent_at`, `attempts + 1`;
   - **key refused** on the organiser's account → `markBroken()` (Settings then shows it) and `deliver()` again at once, which now falls back (or skips);
   - **temporary** → the row stays `queued` with `last_error`, and `deliver` returns `"retry"`;
   - anything else → `failed` with Brevo's message.
6. **`sendEmail(email)`** records and delivers now; on `"retry"` it enqueues an `email.send` job a minute later. It returns the outbox id and never throws because of Brevo: a login link must not fail the login request because Brevo hiccuped.
7. **`queueEmail(email, { runAt, dedupeKey })`** records and leaves sending to the worker at `runAt` (sequences use it in slice 23).
8. **`deliverJob`** is the `email.send` handler: it throws while Brevo might still accept the email, so the queue retries it.

### E4. Emails about a workspace say so

The ticket email (`backend/src/services/ticket-email.ts`) and the refund notice (`backend/src/services/payments.ts`) now pass the workspace and event, so they go from the organiser's sender:

```ts
// services/ticket-email.ts, in emailTicket()
  await sendEmail({
    kind: "ticket",
    workspaceId: event.workspaceId,
    eventId: event.id,
    to,
    …

// services/payments.ts, in refundOrder()
  await sendEmail({
    kind: "refund",
    workspaceId: order.workspaceId,
    eventId: order.eventId,
    to: order.email,
    …
```

Login emails (`auth/auth.ts`), invitations and the team alerts don't change: no workspace means Iventis's account.

### E5. Delivery reports: `email/events.ts`

Create `backend/src/email/events.ts`:

```ts
// backend/src/email/events.ts
/**
 * What happened to sent emails, pulled from Brevo (job "email.events", every
 * 10 minutes). Pulling, not webhooks: it works on a laptop with no public
 * address, needs no setup in each organiser's Brevo account, and a missed run
 * is caught up by the next one.
 *
 * For each account (Iventis's own, and every linked organiser account that
 * works) we ask for events from the day before the last pull to today (Brevo
 * filters by whole days in the account's time zone, so a day of overlap makes
 * sure nothing falls between two pulls; repeats are ignored by the primary
 * key of email_events).
 *
 * Each event that belongs to one of our emails (matched by Brevo's message id):
 *   - is saved in email_events (the numbers in slice 24 come from here);
 *   - moves the email on: sent → delivered, and sets opened_at / clicked_at
 *     the first time;
 *   - a hard bounce, invalid address or block marks the email "bounced" and
 *     suppresses the address for that account; a spam complaint marks it
 *     "complained" and suppresses it; an unsubscribe through Brevo's own link
 *     unsubscribes the contact, like our link does.
 */
import { and, eq, isNull, sql } from "drizzle-orm";
import { db } from "../db/client.ts";
import { contacts, EMAIL_SCOPE_IVENTIS, emailAccounts, emailCursors, emailEvents, emailOutbox, emailSuppressions } from "../db/schema/index.ts";
import { env } from "../env.ts";
import * as brevo from "../integrations/brevo.ts";
import { decryptSecret } from "../lib/secrets.ts";
import { outboxByMessageIds } from "./index.ts";

const PAGE = 2500;
const MAX_PAGES = 20;

const day = (d: Date) => d.toISOString().slice(0, 10);

type OutboxRow = typeof emailOutbox.$inferSelect;

/** Applies Brevo events to our emails. Returns how many were new. */
export async function applyEvents(scope: string, events: brevo.BrevoEvent[], rows: Map<string, OutboxRow>): Promise<number> {
  let fresh = 0;
  for (const ev of events) {
    const type = brevo.EVENT_TYPES[ev.event];
    const row = rows.get(ev.messageId);
    if (!type || !row) continue;
    const at = new Date(ev.date);
    if (Number.isNaN(at.getTime())) continue;
    const inserted = await db
      .insert(emailEvents)
      .values({ outboxId: row.id, type, at, detail: (type === "clicked" ? ev.link : ev.reason)?.slice(0, 500) ?? "" })
      .onConflictDoNothing()
      .returning({ id: emailEvents.outboxId });
    if (!inserted.length) continue;
    fresh++;

    const id = eq(emailOutbox.id, row.id);
    if (type === "delivered") {
      await db.update(emailOutbox).set({ deliveredAt: sql`coalesce(${emailOutbox.deliveredAt}, ${at})` }).where(id);
      await db.update(emailOutbox).set({ status: "delivered" }).where(and(id, eq(emailOutbox.status, "sent")));
    } else if (type === "opened") {
      await db.update(emailOutbox).set({ openedAt: at }).where(and(id, isNull(emailOutbox.openedAt)));
    } else if (type === "clicked") {
      await db.update(emailOutbox).set({ clickedAt: at }).where(and(id, isNull(emailOutbox.clickedAt)));
      // A click means it was opened, even if images were blocked.
      await db.update(emailOutbox).set({ openedAt: at }).where(and(id, isNull(emailOutbox.openedAt)));
    } else if (type === "hard_bounce" || type === "invalid" || type === "blocked") {
      await db.update(emailOutbox).set({ status: "bounced" }).where(id);
      await suppress(scope, row.to, "bounced", ev.reason ?? type);
    } else if (type === "complained") {
      await db.update(emailOutbox).set({ status: "complained" }).where(id);
      await suppress(scope, row.to, "complained", ev.reason ?? null);
    } else if (type === "unsubscribed" && row.workspaceId) {
      await db
        .update(contacts)
        .set({ unsubscribedAt: at })
        .where(and(eq(contacts.workspaceId, row.workspaceId), eq(contacts.email, row.to), isNull(contacts.unsubscribedAt)));
    }
  }
  return fresh;
}

async function suppress(scope: string, email: string, reason: "bounced" | "complained", detail: string | null) {
  await db
    .insert(emailSuppressions)
    .values({ scope, email, reason, detail })
    // A complaint outranks a bounce: keep the stronger reason.
    .onConflictDoUpdate({
      target: [emailSuppressions.scope, emailSuppressions.email],
      set: { reason: sql`case when ${emailSuppressions.reason} = 'complained' then 'complained' else excluded.reason end`, detail },
    });
}

/** Pulls one account's events since `from`. Returns how many were new. */
async function pullAccount(apiKey: string, scope: string, from: Date, now: Date): Promise<number> {
  const start = day(new Date(from.getTime() - 86_400_000));
  const end = day(now);
  let fresh = 0;
  for (let page = 0; page < MAX_PAGES; page++) {
    const events = await brevo.events(apiKey, { startDate: start, endDate: end, offset: page * PAGE, limit: PAGE });
    const ids = [...new Set(events.map((e) => e.messageId).filter(Boolean))];
    const rows = new Map((await outboxByMessageIds(ids)).map((r) => [r.providerMessageId!, r]));
    fresh += await applyEvents(scope, events, rows);
    if (events.length < PAGE) break;
  }
  return fresh;
}

export type PullResult = { accounts: number; events: number; failed: number };

/** The "email.events" job: every account that can send. */
export async function pullEvents(now = new Date(), log: (line: string) => void = () => {}): Promise<PullResult> {
  const result: PullResult = { accounts: 0, events: 0, failed: 0 };
  if (env.EMAIL_TRANSPORT !== "brevo") return result;
  const firstLook = new Date(now.getTime() - 86_400_000);

  if (env.BREVO_API_KEY) {
    const [cursor] = await db.select().from(emailCursors).where(eq(emailCursors.account, EMAIL_SCOPE_IVENTIS)).limit(1);
    try {
      result.events += await pullAccount(env.BREVO_API_KEY, EMAIL_SCOPE_IVENTIS, cursor?.eventsPulledTo ?? firstLook, now);
      result.accounts++;
      await db
        .insert(emailCursors)
        .values({ account: EMAIL_SCOPE_IVENTIS, eventsPulledTo: now })
        .onConflictDoUpdate({ target: emailCursors.account, set: { eventsPulledTo: now } });
    } catch (err) {
      result.failed++;
      log(`iventis: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  const accounts = await db.select().from(emailAccounts).where(eq(emailAccounts.status, "ok"));
  for (const acc of accounts) {
    try {
      result.events += await pullAccount(decryptSecret(acc.apiKey), acc.workspaceId, acc.eventsPulledTo ?? firstLook, now);
      result.accounts++;
      await db.update(emailAccounts).set({ eventsPulledTo: now }).where(eq(emailAccounts.workspaceId, acc.workspaceId));
    } catch (err) {
      result.failed++;
      if (err instanceof brevo.BrevoError && err.keyProblem) {
        await db.update(emailAccounts).set({ status: "broken", problem: err.message }).where(eq(emailAccounts.workspaceId, acc.workspaceId));
      }
      log(`${acc.workspaceId}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  return result;
}
```

- It only runs with `EMAIL_TRANSPORT=brevo` (there is nothing to report otherwise).
- For each account (Iventis's, then every organiser account with `status = ok`) it reads events from **the day before the last pull** to today. Brevo filters by whole days in the account's own time zone, so the extra day guarantees nothing falls between pulls; repeats are dropped by `email_events`' primary key, and only **new** rows have effects (so a bounce is suppressed once, an open sets `opened_at` once).
- Events are matched to our emails by `provider_message_id`; events for emails we didn't send (the organiser also uses Brevo for other things) are ignored.
- A key refused while pulling marks the organiser's account broken, like a refused send.

---

## Part F: settings service, endpoints and routes

### F1. Shapes: `schemas/email.ts`

Create `backend/src/schemas/email.ts`:

```ts
// backend/src/schemas/email.ts
/**
 * Shapes of email settings: linking an organiser's own Brevo account, the
 * delivery log, the test email, and the public unsubscribe page.
 */
import { z } from "zod";

const optionalEmail = z.preprocess((v) => (v === "" ? null : v), z.email().max(254).nullable().optional());

export const connectBrevoSchema = z
  .object({
    apiKey: z
      .string()
      .trim()
      .refine((k) => !k.startsWith("xsmtpsib-"), "That's an SMTP key. Create an API key instead: Brevo › SMTP & API › API keys.")
      .refine((k) => k.startsWith("xsmtpsib-") || /^xkeysib-[A-Za-z0-9-]{20,200}$/.test(k), "Paste the API key: it starts with xkeysib-."),
    senderEmail: z.email().max(254).optional().describe("A verified sender of the Brevo account. Empty = the first verified one."),
    replyTo: optionalEmail.describe("Where guests' replies go. Empty = the sender's address."),
  })
  .strict();
export type ConnectBrevoInput = z.infer<typeof connectBrevoSchema>;

export const updateEmailSenderSchema = z
  .object({
    senderEmail: z.email().max(254),
    replyTo: optionalEmail,
  })
  .strict();
export type UpdateEmailSenderInput = z.infer<typeof updateEmailSenderSchema>;

export const brevoSenderSchema = z.object({ name: z.string(), email: z.string() });

export const emailSettingsSchema = z.object({
  transport: z.enum(["outbox", "brevo"]).describe("outbox: this server sends nothing (development); brevo: real email"),
  brevo: z
    .object({
      keyLast4: z.string(),
      accountEmail: z.string().describe("The Brevo login the key belongs to"),
      sender: brevoSenderSchema.describe("What guests see in From"),
      replyTo: z.string().nullable(),
      status: z.enum(["ok", "broken"]).describe("broken: Brevo stopped accepting the key (problem says why)"),
      problem: z.string().nullable(),
      connectedAt: z.iso.datetime(),
    })
    .nullable()
    .describe("null when the workspace hasn't linked its own Brevo account"),
  fallbackFrom: z.string().describe("Who tickets and refunds come from while no Brevo account is linked (or it is broken)"),
});
export type EmailSettingsDto = z.infer<typeof emailSettingsSchema>;

export const brevoSendersSchema = z.object({ senders: z.array(brevoSenderSchema).describe("Verified senders only") });
export type BrevoSendersDto = z.infer<typeof brevoSendersSchema>;

export const EMAIL_STATUSES = ["outbox", "queued", "sent", "delivered", "bounced", "complained", "failed", "skipped"] as const;

export const emailLogItemSchema = z.object({
  id: z.string(),
  kind: z.string(),
  category: z.string(),
  to: z.string(),
  from: z.string(),
  subject: z.string(),
  status: z.enum(EMAIL_STATUSES),
  via: z.string().describe("outbox | iventis | workspace | none"),
  skipReason: z.string().nullable().describe("unsubscribed | bounced | complained | no_sender | sender_broken"),
  lastError: z.string().nullable(),
  createdAt: z.iso.datetime(),
  sentAt: z.iso.datetime().nullable(),
  deliveredAt: z.iso.datetime().nullable(),
  openedAt: z.iso.datetime().nullable(),
  clickedAt: z.iso.datetime().nullable(),
});
export type EmailLogItem = z.infer<typeof emailLogItemSchema>;

export const emailLogSchema = z.object({ emails: z.array(emailLogItemSchema) });
export type EmailLogDto = z.infer<typeof emailLogSchema>;

export const emailLogQuerySchema = z.object({ limit: z.coerce.number().int().min(1).max(100).default(20) });

export const testEmailResultSchema = z.object({ email: emailLogItemSchema });
export type TestEmailResultDto = z.infer<typeof testEmailResultSchema>;

export const unsubscribeParamsSchema = z.object({ token: z.string().min(10).max(600) });

export const unsubscribeStateSchema = z.object({
  workspaceName: z.string(),
  email: z.string().describe("Partly hidden, e.g. am***@example.com"),
  unsubscribed: z.boolean(),
});
export type UnsubscribeStateDto = z.infer<typeof unsubscribeStateSchema>;
```

`connectBrevoSchema` rejects an SMTP key (`xsmtpsib-`) with a message saying what to create instead, and anything not starting `xkeysib-`.

Note the second check starts with `k.startsWith("xsmtpsib-") ||`. Zod runs **both** `.refine` checks even after the first one fails, so without that guard an SMTP key would get two messages, and the form (which shows one message per field) would show the general "starts with xkeysib-" one instead of the helpful one. The guard makes an SMTP key fail only the first check.

### F2. `services/email-settings.ts`

Create `backend/src/services/email-settings.ts`:

```ts
// backend/src/services/email-settings.ts
/**
 * Settings › Email sending: an organiser links their own Brevo account (their
 * own free plan and sender) so emails to their guests come from them (D-81).
 *
 * Linking checks the key with Brevo (GET /account), reads the account's
 * senders (GET /senders) and keeps one that Brevo has verified, then stores
 * the key encrypted like a Paystack key (lib/secrets.ts). The key is never
 * shown again, only its last 4 characters.
 */
import { desc, eq, sql } from "drizzle-orm";
import { db } from "../db/client.ts";
import { emailAccounts, emailOutbox, workspace } from "../db/schema/index.ts";
import type { WorkspaceContext } from "../api/context.ts";
import { errors } from "../api/errors.ts";
import { formatAddress, parseAddress, sendEmail } from "../email/index.ts";
import { env } from "../env.ts";
import * as brevo from "../integrations/brevo.ts";
import { decryptSecret, encryptSecret } from "../lib/secrets.ts";
import type {
  BrevoSendersDto,
  ConnectBrevoInput,
  EmailLogDto,
  EmailLogItem,
  EmailSettingsDto,
  TestEmailResultDto,
  UpdateEmailSenderInput,
} from "../schemas/email.ts";

type AccountRow = typeof emailAccounts.$inferSelect;
type OutboxRow = typeof emailOutbox.$inferSelect;

const NO_SENDER =
  "This Brevo account has no verified sender yet. In Brevo, open Senders, Domains & Dedicated IPs › Senders, add the address guests should see, confirm it from its inbox, then connect again.";

async function workspaceName(id: string): Promise<string> {
  const [ws] = await db.select({ name: workspace.name }).from(workspace).where(eq(workspace.id, id)).limit(1);
  return ws?.name ?? "Iventis";
}

async function toSettings(ws: WorkspaceContext["workspace"], row: AccountRow | null): Promise<EmailSettingsDto> {
  return {
    transport: env.EMAIL_TRANSPORT,
    brevo: row
      ? {
          keyLast4: row.keyLast4,
          accountEmail: row.accountEmail,
          sender: { name: row.senderName, email: row.senderEmail },
          replyTo: row.replyTo,
          status: row.status as "ok" | "broken",
          problem: row.problem,
          connectedAt: row.createdAt.toISOString(),
        }
      : null,
    fallbackFrom: formatAddress({ name: `${await workspaceName(ws.id)} via Iventis`, email: parseAddress(env.EMAIL_FROM).email }),
  };
}

async function accountRow(workspaceId: string): Promise<AccountRow | null> {
  const [row] = await db.select().from(emailAccounts).where(eq(emailAccounts.workspaceId, workspaceId)).limit(1);
  return row ?? null;
}

/** Brevo's answer as a message the organiser can act on. */
function brevoProblem(err: unknown): never {
  if (err instanceof brevo.BrevoError) {
    if (/ip address/i.test(err.message)) {
      throw errors.businessRule(
        "brevo_ip_blocked",
        "Brevo blocked this server's address. In Brevo › Security › Authorised IPs, allow it (or switch the IP check off), then connect again.",
      );
    }
    if (err.keyProblem) {
      throw errors.businessRule("brevo_key_rejected", "Brevo didn't accept that key. Create a new API key in Brevo › SMTP & API › API keys and paste it here.");
    }
  }
  throw err;
}

async function verifiedSenders(apiKey: string): Promise<brevo.BrevoSender[]> {
  return (await brevo.senders(apiKey)).filter((s) => s.active);
}

function pickSender(list: brevo.BrevoSender[], wanted: string | undefined): brevo.BrevoSender {
  if (!list.length) throw errors.businessRule("brevo_no_sender", NO_SENDER);
  if (!wanted) return list[0]!;
  const found = list.find((s) => s.email === wanted.toLowerCase());
  if (!found) throw errors.businessRule("brevo_sender_not_verified", `${wanted} isn't a verified sender in this Brevo account. Pick one of: ${list.map((s) => s.email).join(", ")}.`);
  return found;
}

/** GET /workspaces/current/email */
export async function getEmailSettings(ctx: WorkspaceContext): Promise<EmailSettingsDto> {
  return toSettings(ctx.workspace, await accountRow(ctx.workspace.id));
}

/** PUT /workspaces/current/email/brevo: checks the key and the sender with Brevo, then saves the key encrypted. */
export async function connectBrevo(ctx: WorkspaceContext, input: ConnectBrevoInput): Promise<EmailSettingsDto> {
  let account: brevo.BrevoAccount;
  let senders: brevo.BrevoSender[];
  try {
    account = await brevo.account(input.apiKey);
    senders = await verifiedSenders(input.apiKey);
  } catch (err) {
    brevoProblem(err);
  }
  const sender = pickSender(senders, input.senderEmail);
  const values = {
    apiKey: encryptSecret(input.apiKey),
    keyLast4: input.apiKey.slice(-4),
    accountEmail: account.email.toLowerCase(),
    senderName: sender.name,
    senderEmail: sender.email,
    replyTo: input.replyTo ?? null,
    status: "ok",
    problem: null,
    connectedBy: ctx.user.id,
  };
  const [row] = await db
    .insert(emailAccounts)
    .values({ workspaceId: ctx.workspace.id, ...values })
    // A new key (maybe another Brevo account) starts its delivery reports from now.
    .onConflictDoUpdate({ target: emailAccounts.workspaceId, set: { ...values, eventsPulledTo: null, createdAt: sql`now()` } })
    .returning();
  return toSettings(ctx.workspace, row!);
}

function requireAccount(row: AccountRow | null): AccountRow {
  if (!row) throw errors.businessRule("brevo_not_connected", "Connect your Brevo account first.");
  return row;
}

/** GET /workspaces/current/email/brevo/senders: the verified senders to choose from. */
export async function listBrevoSenders(ctx: WorkspaceContext): Promise<BrevoSendersDto> {
  const row = requireAccount(await accountRow(ctx.workspace.id));
  try {
    const list = await verifiedSenders(decryptSecret(row.apiKey));
    return { senders: list.map((s) => ({ name: s.name, email: s.email })) };
  } catch (err) {
    brevoProblem(err);
  }
}

/** PATCH /workspaces/current/email: another verified sender, or a reply-to address. */
export async function updateEmailSender(ctx: WorkspaceContext, input: UpdateEmailSenderInput): Promise<EmailSettingsDto> {
  const row = requireAccount(await accountRow(ctx.workspace.id));
  let list: brevo.BrevoSender[];
  try {
    list = await verifiedSenders(decryptSecret(row.apiKey));
  } catch (err) {
    brevoProblem(err);
  }
  const sender = pickSender(list, input.senderEmail);
  const [saved] = await db
    .update(emailAccounts)
    .set({
      senderName: sender.name,
      senderEmail: sender.email,
      ...(input.replyTo !== undefined ? { replyTo: input.replyTo } : {}),
      // Brevo answered with this key just now, so it works again.
      status: "ok",
      problem: null,
    })
    .where(eq(emailAccounts.workspaceId, ctx.workspace.id))
    .returning();
  return toSettings(ctx.workspace, saved!);
}

/** DELETE /workspaces/current/email/brevo: tickets and refunds go from Iventis again; automatic emails stop. */
export async function disconnectBrevo(ctx: WorkspaceContext): Promise<EmailSettingsDto> {
  await db.delete(emailAccounts).where(eq(emailAccounts.workspaceId, ctx.workspace.id));
  return toSettings(ctx.workspace, null);
}

export function toLogItem(r: OutboxRow): EmailLogItem {
  return {
    id: r.id,
    kind: r.kind,
    category: r.category,
    to: r.to,
    from: r.from,
    subject: r.subject,
    status: r.status as EmailLogItem["status"],
    via: r.via,
    skipReason: r.skipReason,
    lastError: r.lastError,
    createdAt: r.createdAt.toISOString(),
    sentAt: r.sentAt?.toISOString() ?? null,
    deliveredAt: r.deliveredAt?.toISOString() ?? null,
    openedAt: r.openedAt?.toISOString() ?? null,
    clickedAt: r.clickedAt?.toISOString() ?? null,
  };
}

/** POST /workspaces/current/email/test: a test email to the person asking, from the workspace's sender. */
export async function sendTestEmail(ctx: WorkspaceContext): Promise<TestEmailResultDto> {
  const id = await sendEmail({
    kind: "test",
    workspaceId: ctx.workspace.id,
    to: ctx.user.email,
    subject: `Test email from ${await workspaceName(ctx.workspace.id)}`,
    text: `Hi ${ctx.user.name.split(/\s+/)[0] || "there"},\n\nThis is a test from Iventis. If you can read it, emails to your guests will arrive the same way, from the sender shown above.\n\nNothing else to do.`,
  });
  const [row] = await db.select().from(emailOutbox).where(eq(emailOutbox.id, id)).limit(1);
  return { email: toLogItem(row!) };
}

/** GET /workspaces/current/email/log: the workspace's latest emails, newest first. */
export async function emailLog(ctx: WorkspaceContext, limit: number): Promise<EmailLogDto> {
  const rows = await db.select().from(emailOutbox).where(eq(emailOutbox.workspaceId, ctx.workspace.id)).orderBy(desc(emailOutbox.createdAt)).limit(limit);
  return { emails: rows.map(toLogItem) };
}
```

- **Linking** asks Brevo `GET /account` (is the key valid? whose account?) and `GET /senders`, keeps only **active** (verified) senders, picks the requested one or the first, and stores the key encrypted. Brevo's refusals become messages the organiser can act on: `brevo_key_rejected`, `brevo_ip_blocked` (with where to fix it in Brevo), `brevo_no_sender` (with the exact Brevo menu path), `brevo_sender_not_verified` (listing the verified ones).
- Relinking resets `events_pulled_to`: a new key may be a different Brevo account.
- **Changing the sender** re-reads the senders with the stored key; success also sets the account back to `ok` (Brevo just accepted the key).
- **The test email** is a `test` kind (transactional) to the logged-in person, through the same `sendEmail()` as a guest's ticket, and returns its log entry, so the organiser sees exactly what happened ("Sent", or "Not sent" and why).
- The workspace in the request context only has `id` and `roles`, so `workspaceName()` looks the name up.

### F3. The public unsubscribe service

Create `backend/src/services/unsubscribe.ts` (routes import services; `email/` is not exported from the backend package):

```ts
// backend/src/services/unsubscribe.ts
/**
 * The public unsubscribe page and one-click unsubscribe (email/unsubscribe.ts
 * does the work). An invalid or changed link answers 404.
 */
import { errors } from "../api/errors.ts";
import { setUnsubscribed, unsubscribeState, type UnsubscribeState } from "../email/unsubscribe.ts";

const gone = () => errors.notFound("unsubscribe_link_invalid", "This unsubscribe link doesn't work any more.");

async function orGone(p: Promise<UnsubscribeState | null>): Promise<UnsubscribeState> {
  const state = await p;
  if (!state) throw gone();
  return state;
}

/** GET /email/unsubscribe/{token} */
export const getUnsubscribe = (token: string) => orGone(unsubscribeState(token));
/** POST /email/unsubscribe/{token} (the page's button, and mail apps' one-click) */
export const unsubscribe = (token: string) => orGone(setUnsubscribed(token, true));
/** POST /email/unsubscribe/{token}/undo */
export const resubscribe = (token: string) => orGone(setUnsubscribed(token, false));
```

### F4. Endpoints

Create `backend/src/api/endpoints/email.ts`:

```ts
// backend/src/api/endpoints/email.ts
import {
  brevoSendersSchema,
  connectBrevoSchema,
  emailLogQuerySchema,
  emailLogSchema,
  emailSettingsSchema,
  testEmailResultSchema,
  unsubscribeParamsSchema,
  unsubscribeStateSchema,
  updateEmailSenderSchema,
} from "../../schemas/email.ts";
import { defineEndpoint } from "../endpoint.ts";

const tag = "Email";

export const getEmailSettings = defineEndpoint({
  id: "email.getSettings",
  method: "GET",
  path: "/workspaces/current/email",
  summary: "Who your guests' emails come from",
  description: "Your linked Brevo account and sender (never the key itself, only its last 4 characters), or who sends while none is linked.",
  tag,
  access: "workspace",
  permission: { event: ["read"] },
  response: emailSettingsSchema,
});

export const connectBrevo = defineEndpoint({
  id: "email.connectBrevo",
  method: "PUT",
  path: "/workspaces/current/email/brevo",
  summary: "Link your own Brevo account",
  description:
    "Send an API key (Brevo › SMTP & API › API keys). It is checked with Brevo, then stored encrypted. Emails to your guests then come from your " +
    "verified Brevo sender, on your own Brevo plan. 422 brevo_key_rejected, brevo_ip_blocked, brevo_no_sender (verify a sender in Brevo first), " +
    "brevo_sender_not_verified.",
  tag,
  access: "workspace",
  permission: { organization: ["update"] },
  body: connectBrevoSchema,
  response: emailSettingsSchema,
  rateLimit: { max: 10, window: 600 },
});

export const listBrevoSenders = defineEndpoint({
  id: "email.listBrevoSenders",
  method: "GET",
  path: "/workspaces/current/email/brevo/senders",
  summary: "Your Brevo account's verified senders",
  description: "Asks Brevo each time. 422 brevo_not_connected, brevo_key_rejected.",
  tag,
  access: "workspace",
  permission: { organization: ["update"] },
  response: brevoSendersSchema,
});

export const updateEmailSender = defineEndpoint({
  id: "email.updateSender",
  method: "PATCH",
  path: "/workspaces/current/email",
  summary: "Choose the sender and reply-to address",
  description: "The sender must be verified in your Brevo account. 422 brevo_not_connected, brevo_sender_not_verified.",
  tag,
  access: "workspace",
  permission: { organization: ["update"] },
  body: updateEmailSenderSchema,
  response: emailSettingsSchema,
});

export const disconnectBrevo = defineEndpoint({
  id: "email.disconnectBrevo",
  method: "DELETE",
  path: "/workspaces/current/email/brevo",
  summary: "Unlink Brevo",
  description: "Deletes the stored key. Tickets and refund notices are sent from Iventis again; automatic emails (reminders, thank-yous) stop.",
  tag,
  access: "workspace",
  permission: { organization: ["update"] },
  response: emailSettingsSchema,
  successStatus: 200,
});

export const sendTestEmail = defineEndpoint({
  id: "email.sendTest",
  method: "POST",
  path: "/workspaces/current/email/test",
  summary: "Send yourself a test email",
  description: "Sent to your own login address, from the sender your guests would see. Returns the email as the delivery log shows it.",
  tag,
  access: "workspace",
  permission: { organization: ["update"] },
  response: testEmailResultSchema,
  successStatus: 200,
  rateLimit: { max: 5, window: 600 },
});

export const emailLog = defineEndpoint({
  id: "email.log",
  method: "GET",
  path: "/workspaces/current/email/log",
  summary: "Latest emails sent to your guests",
  description: "Newest first, with what happened to each (sent, delivered, opened, bounced, skipped and why).",
  tag,
  access: "workspace",
  permission: { guest: ["read"] },
  query: emailLogQuerySchema,
  response: emailLogSchema,
});

export const getUnsubscribe = defineEndpoint({
  id: "email.unsubscribeState",
  method: "GET",
  path: "/email/unsubscribe/{token}",
  summary: "Whether an unsubscribe link's person is unsubscribed",
  description: "The token comes from the link in an email. 404 when the link was changed or the organiser's workspace is gone.",
  tag,
  access: "public",
  params: unsubscribeParamsSchema,
  response: unsubscribeStateSchema,
});

export const unsubscribe = defineEndpoint({
  id: "email.unsubscribe",
  method: "POST",
  path: "/email/unsubscribe/{token}",
  summary: "Unsubscribe from an organiser's emails",
  description:
    "Called by the unsubscribe page and by mail apps' one-click unsubscribe (RFC 8058: they POST List-Unsubscribe=One-Click, which is accepted " +
    "and ignored). Stops that organiser's reminders and marketing emails; tickets still arrive.",
  tag,
  access: "public",
  params: unsubscribeParamsSchema,
  response: unsubscribeStateSchema,
  successStatus: 200,
  rateLimit: { max: 30, window: 60 },
});

export const resubscribe = defineEndpoint({
  id: "email.resubscribe",
  method: "POST",
  path: "/email/unsubscribe/{token}/undo",
  summary: "Undo an unsubscribe",
  tag,
  access: "public",
  params: unsubscribeParamsSchema,
  response: unsubscribeStateSchema,
  successStatus: 200,
  rateLimit: { max: 30, window: 60 },
});
```

Register them in `backend/src/api/endpoints/index.ts` (import at the top, entries after the payments ones):

```ts
import * as email from "./email.ts";
…
  getEmailSettings: email.getEmailSettings,
  connectBrevo: email.connectBrevo,
  listBrevoSenders: email.listBrevoSenders,
  updateEmailSender: email.updateEmailSender,
  disconnectBrevo: email.disconnectBrevo,
  sendTestEmail: email.sendTestEmail,
  emailLog: email.emailLog,
  getUnsubscribe: email.getUnsubscribe,
  unsubscribe: email.unsubscribe,
  resubscribe: email.resubscribe,
```

| Method and path | Who | Does |
|---|---|---|
| `GET /workspaces/current/email` | anyone who can read events | the linked account (never the key) and the fallback sender |
| `PUT /workspaces/current/email/brevo` | organisers (`organization: update`) | link or replace the key; 10 per 10 minutes |
| `GET /workspaces/current/email/brevo/senders` | organisers | verified senders, asked from Brevo |
| `PATCH /workspaces/current/email` | organisers | sender and reply-to |
| `DELETE /workspaces/current/email/brevo` | organisers | unlink |
| `POST /workspaces/current/email/test` | organisers | test email to yourself; 5 per 10 minutes |
| `GET /workspaces/current/email/log?limit=20` | anyone who can read guests | the latest emails (guests' addresses, so not door staff without guest access) |
| `GET /email/unsubscribe/{token}` | public | is this person unsubscribed? |
| `POST /email/unsubscribe/{token}` | public | unsubscribe (the page's button, and mail apps' one-click) |
| `POST /email/unsubscribe/{token}/undo` | public | subscribe again |

The one-click POST arrives as a **form** (`List-Unsubscribe=One-Click`), not JSON. That works because the endpoint has no `body` schema: the route wrapper (guide 05) only reads a body when a schema is given.

### F5. Routes

In `frontend/src/app/api/v1/`:

`workspaces/current/email/route.ts`:

```ts
// frontend/src/app/api/v1/workspaces/current/email/route.ts
/** GET and PATCH /api/v1/workspaces/current/email */
import { endpoints, handle } from "@iventis/backend/api";
import { getEmailSettings, updateEmailSender } from "@iventis/backend/services/email-settings";

export const GET = handle(endpoints.getEmailSettings, ({ ctx }) => getEmailSettings(ctx));

export const PATCH = handle(endpoints.updateEmailSender, ({ ctx, body }) => updateEmailSender(ctx, body));
```

`workspaces/current/email/brevo/route.ts`:

```ts
// frontend/src/app/api/v1/workspaces/current/email/brevo/route.ts
/** PUT and DELETE /api/v1/workspaces/current/email/brevo */
import { endpoints, handle } from "@iventis/backend/api";
import { connectBrevo, disconnectBrevo } from "@iventis/backend/services/email-settings";

export const PUT = handle(endpoints.connectBrevo, ({ ctx, body }) => connectBrevo(ctx, body));

export const DELETE = handle(endpoints.disconnectBrevo, ({ ctx }) => disconnectBrevo(ctx));
```

`workspaces/current/email/brevo/senders/route.ts`:

```ts
// frontend/src/app/api/v1/workspaces/current/email/brevo/senders/route.ts
/** GET /api/v1/workspaces/current/email/brevo/senders */
import { endpoints, handle } from "@iventis/backend/api";
import { listBrevoSenders } from "@iventis/backend/services/email-settings";

export const GET = handle(endpoints.listBrevoSenders, ({ ctx }) => listBrevoSenders(ctx));
```

`workspaces/current/email/test/route.ts`:

```ts
// frontend/src/app/api/v1/workspaces/current/email/test/route.ts
/** POST /api/v1/workspaces/current/email/test */
import { endpoints, handle } from "@iventis/backend/api";
import { sendTestEmail } from "@iventis/backend/services/email-settings";

export const POST = handle(endpoints.sendTestEmail, ({ ctx }) => sendTestEmail(ctx));
```

`workspaces/current/email/log/route.ts`:

```ts
// frontend/src/app/api/v1/workspaces/current/email/log/route.ts
/** GET /api/v1/workspaces/current/email/log */
import { endpoints, handle } from "@iventis/backend/api";
import { emailLog } from "@iventis/backend/services/email-settings";

export const GET = handle(endpoints.emailLog, ({ ctx, query }) => emailLog(ctx, query.limit));
```

`email/unsubscribe/[token]/route.ts`:

```ts
// frontend/src/app/api/v1/email/unsubscribe/[token]/route.ts
/**
 * GET and POST /api/v1/email/unsubscribe/{token}
 * POST is also what mail apps call for one-click unsubscribe (RFC 8058); its
 * body ("List-Unsubscribe=One-Click") is not read.
 */
import { endpoints, handle } from "@iventis/backend/api";
import { getUnsubscribe, unsubscribe } from "@iventis/backend/services/unsubscribe";

export const GET = handle(endpoints.getUnsubscribe, ({ params }) => getUnsubscribe(params.token));

export const POST = handle(endpoints.unsubscribe, ({ params }) => unsubscribe(params.token));
```

`email/unsubscribe/[token]/undo/route.ts`:

```ts
// frontend/src/app/api/v1/email/unsubscribe/[token]/undo/route.ts
/** POST /api/v1/email/unsubscribe/{token}/undo */
import { endpoints, handle } from "@iventis/backend/api";
import { resubscribe } from "@iventis/backend/services/unsubscribe";

export const POST = handle(endpoints.resubscribe, ({ params }) => resubscribe(params.token));
```

---

## Part G: the screens

### G1. Settings › Email sending (how the UI is built)

A new section under **Payments & tools**, with its own item **Email sending** (envelope icon) in Settings' side menu, linking to `#email`. It reuses the Paystack card's look (guide 14) so the two "link your account" cards feel like one family:

- **Card header:** a green `B` badge (`#0B996E`, Brevo's colour) · "Brevo" · under it the Brevo login and "key ending XXXX" (or what linking gives you) · a chip on the right: **Linked** (brand green), **Needs attention** (red, when `status = broken`), **Not linked** (grey).
- **Details** (two columns on wide screens): when linked, *Guests see* (sender) and *Replies go to*; when not, *Tickets and refund notices: From "<Workspace> via Iventis" <…>* and *Reminders, thank-yous, invites: Need your own Brevo account*. This answers "what happens if I don't link it?" without a help page.
- **Broken account:** a red note with Brevo's own words, what is still sent meanwhile, and the fix.
- **Forms open in place**, under a hairline, never in a popup: *Link Brevo* (API key as a password field, optional reply-to, the three Brevo steps as a numbered list on `bg-paper`, "We check it with Brevo, store it encrypted and never show it again") and *Change sender* (a select of verified senders, reply-to).
- **Buttons in one row** (`flex flex-wrap gap-2`; the owner's rule): primary dark pill for the main action, outlined pills for the rest, a red outlined *Unlink* last. Each form ends with its own row: *Link Brevo / Replace key / Save sender* + *Cancel*.
- **Development banner:** with `EMAIL_TRANSPORT=outbox`, a gold note says nothing reaches an inbox.
- **Latest emails:** the last 10 of the workspace, each row a status chip · subject · "To …" · time, and a *Refresh* link. The chip's tooltip (`data-tip`, the shared tooltip) says why: e.g. *Not sent* → "They unsubscribed from your emails." The chip shows the most telling fact: *Clicked* over *Opened* over *Delivered* over *Sent*; red for *Bounced*, *Marked as spam*, *Failed*; gold for *Waiting/Retrying* and *Saved only* (outbox); grey for *Not sent*.
- **Messages:** `message(err)` prefers the first field message the server sent (`err.fieldErrors`) over the general "Some fields are not valid.", so pasting an SMTP key shows "That's an SMTP key. Create an API key instead…" right under the form.
- **Long addresses wrap** (`[overflow-wrap:anywhere]`, not `truncate`): "Lagos Founders Meetup via Iventis <hello@…>" must be readable in full, since it is exactly what guests will see.
- People who can't change the workspace see the card without buttons and "Only organisers can link Brevo or change the sender"; people who can't read guests don't get the log at all (the server doesn't send it).

Create `frontend/src/components/app/email-settings.tsx`:

```tsx
// frontend/src/components/app/email-settings.tsx
"use client";

/**
 * Settings › Email sending: link the workspace's own Brevo account, choose the
 * sender guests see, send yourself a test, and see the latest emails with
 * what happened to each (slice 21, D-81).
 */
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import type { EmailLogItem, EmailSettingsDto, BrevoSendersDto, TestEmailResultDto, EmailLogDto } from "@iventis/backend/schemas/email";
import { FormAlert } from "@/components/auth/auth-forms";
import { toast } from "@/components/ui/toast";
import { ApiError, api } from "@/lib/api";

/** Brevo's or our own words; for a field that didn't pass, that field's message (e.g. "That's an SMTP key..."). */
const message = (err: unknown) =>
  err instanceof ApiError ? (Object.values(err.fieldErrors)[0] ?? err.message) : "Something went wrong. Please try again.";

const FIELD =
  "h-11 w-full rounded-xl border border-ink-100 bg-white px-3.5 text-sm text-forest-900 outline-none focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15";
const PRIMARY = "rounded-full bg-forest-900 px-4 py-2 text-sm font-semibold text-white hover:bg-forest-800 disabled:opacity-60";
const SECONDARY = "rounded-full px-4 py-2 text-sm font-semibold text-forest-900 ring-1 ring-forest-900/15 hover:ring-forest-900/30 disabled:opacity-60";
const DANGER = "rounded-full px-4 py-2 text-sm font-semibold text-[#B42318] ring-1 ring-[#B42318]/30 hover:ring-[#B42318]/60 disabled:opacity-60";

/** What the log shows for each email, most telling first. */
function statusOf(e: EmailLogItem): { label: string; tone: string; tip?: string } {
  const red = "bg-[#FEE4E2] text-[#B42318]";
  const green = "bg-brand-50 text-brand-700";
  const gold = "bg-gold-100 text-gold-700";
  const grey = "bg-paper text-ink-500";
  switch (e.status) {
    case "bounced":
      return { label: "Bounced", tone: red, tip: "The address doesn't exist or refused it. We won't write to it again." };
    case "complained":
      return { label: "Marked as spam", tone: red, tip: "They marked it as spam. We won't email them again from this account." };
    case "failed":
      return { label: "Failed", tone: red, tip: e.lastError ?? undefined };
    case "skipped":
      return { label: "Not sent", tone: grey, tip: SKIP[e.skipReason ?? ""] ?? e.skipReason ?? undefined };
    case "queued":
      return { label: e.lastError ? "Retrying" : "Waiting", tone: gold, tip: e.lastError ?? "Waiting to be sent" };
    case "outbox":
      return { label: "Saved only", tone: gold, tip: "This server saves emails instead of sending them (development)." };
    default:
      if (e.clickedAt) return { label: "Clicked", tone: green };
      if (e.openedAt) return { label: "Opened", tone: green };
      if (e.status === "delivered") return { label: "Delivered", tone: green };
      return { label: "Sent", tone: green };
  }
}

const SKIP: Record<string, string> = {
  unsubscribed: "They unsubscribed from your emails.",
  bounced: "This address bounced before, so it is no longer written to.",
  complained: "They marked an earlier email as spam.",
  no_sender: "Needs your own Brevo account (link it above).",
  sender_broken: "Your Brevo key stopped working (see above).",
};

const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

export function EmailSettings({ initial, log, canEdit }: { initial: EmailSettingsDto; log: EmailLogItem[] | null; canEdit: boolean }) {
  const router = useRouter();
  const [settings, setSettings] = useState(initial);
  const [emails, setEmails] = useState(log);
  const [mode, setMode] = useState<"idle" | "connect" | "sender">("idle");
  const [key, setKey] = useState("");
  const [replyTo, setReplyTo] = useState(initial.brevo?.replyTo ?? "");
  const [senders, setSenders] = useState<BrevoSendersDto["senders"] | null>(null);
  const [senderEmail, setSenderEmail] = useState(initial.brevo?.sender.email ?? "");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const b = settings.brevo;

  async function run(work: () => Promise<void>) {
    setBusy(true);
    setProblem(null);
    try {
      await work();
    } catch (err) {
      setProblem(message(err));
    } finally {
      setBusy(false);
    }
  }

  const refreshLog = async () => {
    if (emails) setEmails((await api<EmailLogDto>("/workspaces/current/email/log?limit=10")).emails);
  };

  const connect = (e: FormEvent) => {
    e.preventDefault();
    return run(async () => {
      const next = await api<EmailSettingsDto>("/workspaces/current/email/brevo", { method: "PUT", body: { apiKey: key.trim(), replyTo: replyTo.trim() } });
      setSettings(next);
      setSenderEmail(next.brevo?.sender.email ?? "");
      setKey("");
      setMode("idle");
      toast("Brevo linked");
      router.refresh();
    });
  };

  const openSender = () =>
    run(async () => {
      const list = await api<BrevoSendersDto>("/workspaces/current/email/brevo/senders");
      setSenders(list.senders);
      setMode("sender");
    });

  const saveSender = (e: FormEvent) => {
    e.preventDefault();
    return run(async () => {
      setSettings(await api<EmailSettingsDto>("/workspaces/current/email", { method: "PATCH", body: { senderEmail, replyTo: replyTo.trim() } }));
      setMode("idle");
      toast("Sender saved");
    });
  };

  const sendTest = () =>
    run(async () => {
      const r = await api<TestEmailResultDto>("/workspaces/current/email/test", { method: "POST" });
      const s = statusOf(r.email);
      toast(r.email.status === "sent" ? `Test sent to ${r.email.to}` : `${s.label}: ${s.tip ?? r.email.status}`);
      await refreshLog();
    });

  const disconnect = () => {
    if (!confirm("Unlink Brevo? Tickets will be sent from Iventis again, and automatic emails (reminders, thank-yous) stop.")) return;
    return run(async () => {
      setSettings(await api<EmailSettingsDto>("/workspaces/current/email/brevo", { method: "DELETE" }));
      toast("Brevo unlinked");
      router.refresh();
    });
  };

  return (
    <section id="email" className="scroll-mt-28 rounded-[28px] bg-white p-6 ring-1 ring-forest-900/10 sm:p-8">
      <h2 className="text-xl font-bold text-forest-900">Email sending</h2>
      <p className="text-sm text-ink-500">
        Emails to your guests come from your own Brevo account: your sender, your own Brevo plan (the free one sends 300 a day).
      </p>

      {settings.transport === "outbox" && (
        <p className="mt-4 rounded-xl bg-gold-100 px-3 py-2 text-xs text-gold-700">
          This server saves emails instead of sending them (development). Everything below works; nothing reaches an inbox.
        </p>
      )}

      <div className="mt-5 rounded-2xl p-4 ring-1 ring-forest-900/10 sm:p-5">
        <div className="flex flex-wrap items-center gap-3">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-[#0B996E] font-bold text-white">B</span>
          <span className="min-w-0 flex-1">
            <b className="block text-forest-900">Brevo</b>
            <span className="block truncate text-xs text-ink-500">
              {b ? `${b.accountEmail} · key ending ${b.keyLast4}` : "Send reminders, thank-yous and invites from your own address"}
            </span>
          </span>
          {b ? (
            b.status === "ok" ? (
              <span className="shrink-0 rounded-full bg-brand-50 px-2.5 py-1 text-xs font-semibold text-brand-700">Linked</span>
            ) : (
              <span className="shrink-0 rounded-full bg-[#FEE4E2] px-2.5 py-1 text-xs font-semibold text-[#B42318]">Needs attention</span>
            )
          ) : (
            <span className="shrink-0 rounded-full bg-ink-100/60 px-2.5 py-1 text-xs font-semibold text-ink-500">Not linked</span>
          )}
        </div>

        <dl className="mt-4 grid gap-3 border-t border-ink-100 pt-4 text-sm sm:grid-cols-2">
          {b ? (
            <>
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wide text-ink-500">Guests see</dt>
                <dd className="mt-0.5 truncate text-forest-900">
                  {b.sender.name} &lt;{b.sender.email}&gt;
                </dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wide text-ink-500">Replies go to</dt>
                <dd className="mt-0.5 truncate text-forest-900">{b.replyTo ?? b.sender.email}</dd>
              </div>
            </>
          ) : (
            <>
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wide text-ink-500">Tickets and refund notices</dt>
                <dd className="mt-0.5 text-forest-900 [overflow-wrap:anywhere]">From {settings.fallbackFrom}</dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wide text-ink-500">Reminders, thank-yous, invites</dt>
                <dd className="mt-0.5 text-forest-900">Need your own Brevo account</dd>
              </div>
            </>
          )}
        </dl>

        {b?.status === "broken" && (
          <p className="mt-4 rounded-xl bg-[#FEE4E2] px-3 py-2 text-xs text-[#B42318]">
            Brevo stopped accepting your key{b.problem ? ` (“${b.problem}”)` : ""}. Tickets are going from {settings.fallbackFrom} meanwhile; reminders and
            thank-yous are paused. Replace the key to fix it.
          </p>
        )}

        {canEdit && mode === "connect" && (
          <form onSubmit={connect} className="mt-4 space-y-3 border-t border-ink-100 pt-4">
            <div>
              <label htmlFor="brevo-key" className="block text-sm font-semibold text-forest-900">
                Brevo API key
              </label>
              <input id="brevo-key" type="password" autoComplete="off" spellCheck={false} value={key} onChange={(e) => setKey(e.target.value)} placeholder="xkeysib-…" className={`mt-1 ${FIELD}`} required />
            </div>
            <div>
              <label htmlFor="brevo-reply" className="block text-sm font-semibold text-forest-900">
                Replies go to <span className="font-normal text-ink-500">(optional)</span>
              </label>
              <input id="brevo-reply" type="email" value={replyTo} onChange={(e) => setReplyTo(e.target.value)} placeholder="Empty = your sender's address" className={`mt-1 ${FIELD}`} />
            </div>
            <ol className="list-decimal space-y-1 rounded-xl bg-paper py-3 pl-8 pr-3 text-xs text-ink-700">
              <li>
                Create a free account at{" "}
                <a href="https://www.brevo.com" target="_blank" rel="noreferrer" className="font-semibold text-brand-600">
                  brevo.com
                </a>
                .
              </li>
              <li>Senders, Domains &amp; Dedicated IPs › Senders: add the address guests should see, and confirm it from its inbox.</li>
              <li>SMTP &amp; API › API keys › Generate a new API key, and paste it above.</li>
            </ol>
            <p className="text-xs text-ink-500">We check it with Brevo, store it encrypted and never show it again.</p>
            <div className="flex flex-wrap gap-2">
              <button type="submit" disabled={busy || !key.trim()} className={PRIMARY}>
                {busy ? "Checking…" : b ? "Replace key" : "Link Brevo"}
              </button>
              <button type="button" onClick={() => setMode("idle")} className={SECONDARY}>
                Cancel
              </button>
            </div>
          </form>
        )}

        {canEdit && mode === "sender" && senders && (
          <form onSubmit={saveSender} className="mt-4 space-y-3 border-t border-ink-100 pt-4">
            <div>
              <label htmlFor="brevo-sender" className="block text-sm font-semibold text-forest-900">
                Sender guests see
              </label>
              <select id="brevo-sender" value={senderEmail} onChange={(e) => setSenderEmail(e.target.value)} className={`mt-1 ${FIELD}`}>
                {senders.map((s) => (
                  <option key={s.email} value={s.email}>
                    {s.name} &lt;{s.email}&gt;
                  </option>
                ))}
              </select>
              <p className="mt-1 text-xs text-ink-500">Only senders you have verified in Brevo are listed.</p>
            </div>
            <div>
              <label htmlFor="brevo-reply2" className="block text-sm font-semibold text-forest-900">
                Replies go to <span className="font-normal text-ink-500">(optional)</span>
              </label>
              <input id="brevo-reply2" type="email" value={replyTo} onChange={(e) => setReplyTo(e.target.value)} placeholder="Empty = the sender's address" className={`mt-1 ${FIELD}`} />
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="submit" disabled={busy} className={PRIMARY}>
                {busy ? "Saving…" : "Save sender"}
              </button>
              <button type="button" onClick={() => setMode("idle")} className={SECONDARY}>
                Cancel
              </button>
            </div>
          </form>
        )}

        {canEdit && mode === "idle" && (
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" onClick={() => setMode("connect")} className={b ? SECONDARY : PRIMARY}>
              {b ? "Replace key" : "Link Brevo"}
            </button>
            {b && (
              <button type="button" disabled={busy} onClick={openSender} className={SECONDARY}>
                Change sender
              </button>
            )}
            <button type="button" disabled={busy} onClick={sendTest} className={SECONDARY}>
              <i className="fa-regular fa-paper-plane-top mr-1.5" />
              Send me a test
            </button>
            {b && (
              <button type="button" disabled={busy} onClick={disconnect} className={DANGER}>
                Unlink
              </button>
            )}
          </div>
        )}
        {!canEdit && <p className="mt-3 text-xs text-ink-500">Only organisers can link Brevo or change the sender.</p>}
        {problem && (
          <div className="mt-3">
            <FormAlert>{problem}</FormAlert>
          </div>
        )}
      </div>

      {emails && (
        <div className="mt-6">
          <div className="flex items-center justify-between">
            <h3 className="font-semibold text-forest-900">Latest emails</h3>
            <button type="button" onClick={() => run(refreshLog)} className="text-sm font-semibold text-brand-600 hover:text-brand-700">
              <i className="fa-regular fa-rotate-right mr-1" />
              Refresh
            </button>
          </div>
          {emails.length === 0 ? (
            <p className="mt-2 rounded-2xl bg-paper px-4 py-3 text-sm text-ink-500">No emails to your guests yet.</p>
          ) : (
            <ul className="mt-2 divide-y divide-ink-100 rounded-2xl ring-1 ring-forest-900/10">
              {emails.map((e) => {
                const s = statusOf(e);
                return (
                  <li key={e.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 text-sm">
                    <span data-tip={s.tip} className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${s.tone}`}>
                      {s.label}
                    </span>
                    <span className="min-w-0 flex-1">
                      <b className="block truncate font-medium text-forest-900">{e.subject}</b>
                      <span className="block truncate text-xs text-ink-500">To {e.to}</span>
                    </span>
                    <time dateTime={e.createdAt} className="shrink-0 text-xs text-ink-500">
                      {when(e.createdAt)}
                    </time>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
```

### G2. The Settings page

In `frontend/src/app/(app)/settings/page.tsx`: import the service and the component, add the menu item, render the section after Payments inside `Suspense` (with a pulse placeholder the same height), and load it on the server:

```tsx
import { emailLog, getEmailSettings } from "@iventis/backend/services/email-settings";
import { EmailSettings } from "@/components/app/email-settings";

// side menu, before "Browser extension"
<a href="#email" className="flex shrink-0 items-center gap-3 rounded-xl px-3 py-2.5 text-ink-500 hover:bg-white hover:text-forest-900">
  <i className="fa-regular fa-envelope w-4" />
  Email sending
</a>

// after <LivePayments />
<Suspense fallback={<div aria-hidden="true" className="h-[320px] animate-pulse rounded-[28px] bg-white ring-1 ring-forest-900/10" />}>
  <LiveEmail />
</Suspense>

async function LiveEmail() {
  const ctx = await requireWorkspace();
  const settings = await getEmailSettings(ctx);
  // The log shows guests' addresses: only for people who may see guests.
  const log = can(ctx.workspace.roles, { guest: ["read"] }) ? (await emailLog(ctx, 10)).emails : null;
  return <EmailSettings initial={settings} log={log} canEdit={can(ctx.workspace.roles, { organization: ["update"] })} />;
}
```

Also in `frontend/src/components/app/settings.tsx` (the **Workspace** section): the old greyed-out "Emails come from" field said "You'll set up your sending address when email arrives." Replace it with a link to the new section, styled like a field so the grid keeps its shape:

```tsx
<div>
  <p className="mb-1.5 block text-sm font-medium text-forest-900">Emails come from</p>
  <a href="#email" className="flex h-11 w-full items-center justify-between rounded-xl border border-ink-100 bg-white px-3.5 text-sm text-forest-900 hover:border-brand-500">
    Your sender, set in Email sending
    <i className="fa-regular fa-arrow-down text-xs text-ink-500" />
  </a>
  <p className="mt-1.5 text-xs text-ink-500">Link your own Brevo account below to email guests from your own address.</p>
</div>
```

### G3. The unsubscribe page

A public page at `/u/<token>` (no login; `proxy.ts` only guards the app's paths, so nothing to change there). **Opening it changes nothing**: mail security scanners open every link in an email, so unsubscribing on open would unsubscribe people who never clicked. The person presses a button; the page then offers *Subscribe again*. It says plainly that tickets still arrive. The address is shown partly hidden (`ke**@example.com`), and the page is never indexed.

`frontend/src/app/u/[token]/page.tsx`:

```tsx
// frontend/src/app/u/[token]/page.tsx
/**
 * The unsubscribe page: /u/<token>, opened from the link at the bottom of an
 * organiser's reminder or marketing email. Opening it changes nothing (mail
 * security scanners open every link); the person clicks the button. Mail
 * apps' own one-click unsubscribe POSTs to the API instead (RFC 8058).
 */
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { getUnsubscribe } from "@iventis/backend/services/unsubscribe";
import { UnsubscribeButtons } from "./buttons";

export const metadata: Metadata = {
  title: { absolute: "Email preferences · Iventis" },
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

type Params = { params: Promise<{ token: string }> };

export default function UnsubscribePage({ params }: Params) {
  return (
    <main className="grid min-h-dvh place-items-center bg-paper px-4 py-10">
      <Suspense fallback={<div aria-hidden="true" className="h-[300px] w-full max-w-md animate-pulse rounded-[28px] bg-white ring-1 ring-forest-900/10" />}>
        <Preferences params={params} />
      </Suspense>
    </main>
  );
}

async function Preferences({ params }: Params) {
  const { token } = await params;
  const state = await getUnsubscribe(token).catch(() => null);
  if (!state) notFound();
  return <UnsubscribeButtons token={token} initial={state} />;
}
```

`frontend/src/app/u/[token]/buttons.tsx`:

```tsx
// frontend/src/app/u/[token]/buttons.tsx
"use client";

import { useState } from "react";
import type { UnsubscribeStateDto } from "@iventis/backend/schemas/email";
import { api } from "@/lib/api";

export function UnsubscribeButtons({ token, initial }: { token: string; initial: UnsubscribeStateDto }) {
  const [state, setState] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(false);

  async function change(path: string) {
    setBusy(true);
    setProblem(false);
    try {
      setState(await api<UnsubscribeStateDto>(path, { method: "POST" }));
    } catch {
      setProblem(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div role="status" className="w-full max-w-md rounded-[28px] bg-white p-8 text-center ring-1 ring-forest-900/10">
      <span className={`mx-auto grid h-14 w-14 place-items-center rounded-full text-2xl ${state.unsubscribed ? "bg-paper text-ink-500" : "bg-brand-50 text-brand-600"}`}>
        <i className={`fa-regular ${state.unsubscribed ? "fa-envelope-circle-check" : "fa-envelope"}`} />
      </span>
      <h1 className="mt-4 font-display text-2xl font-bold text-forest-900">
        {state.unsubscribed ? "You're unsubscribed" : `Emails from ${state.workspaceName}`}
      </h1>
      <p className="mt-2 text-ink-500">
        {state.unsubscribed
          ? `${state.email} won't get reminders or news from ${state.workspaceName} any more. Tickets you book still arrive by email.`
          : `Stop reminders and news from ${state.workspaceName} to ${state.email}? Tickets you book will still arrive by email.`}
      </p>
      <div className="mt-6 flex flex-wrap justify-center gap-2">
        {state.unsubscribed ? (
          <button type="button" disabled={busy} onClick={() => change(`/email/unsubscribe/${token}/undo`)} className="rounded-full px-5 py-3 text-sm font-semibold text-forest-900 ring-1 ring-forest-900/15 hover:ring-forest-900/30 disabled:opacity-60">
            {busy ? "Saving…" : "Subscribe again"}
          </button>
        ) : (
          <button type="button" disabled={busy} onClick={() => change(`/email/unsubscribe/${token}`)} className="rounded-full bg-forest-900 px-5 py-3 text-sm font-semibold text-white hover:bg-forest-800 disabled:opacity-60">
            {busy ? "Saving…" : "Unsubscribe"}
          </button>
        )}
      </div>
      {problem && <p className="mt-4 text-sm text-[#B42318]">That didn&apos;t work. Please try again in a moment.</p>}
      <p className="mt-6 text-xs text-ink-300">Sent with Iventis</p>
    </div>
  );
}
```

### G4. The developer outbox

`/dev/outbox` (guide 04) also shows who each email would come from, and why it wasn't sent:

```tsx
<p className="text-sm text-ink-500">To: {e.to}</p>
<p className="text-sm text-ink-500">
  From: {e.from}
  {e.status === "skipped" ? ` · not sent (${e.skipReason})` : ""}
</p>
```

---

## Part H: tests

### H1. A stand-in Brevo

Create `backend/tests/fake-brevo.ts`: a small HTTP server on port 4598 that answers the four calls like Brevo, keeps every "sent" email in `sent`, and lets a test refuse keys, be down for N sends, reject sends, block an IP, and `report()` events:

```ts
// backend/tests/fake-brevo.ts
/**
 * A stand-in for Brevo's API, for tests only. It answers the four calls
 * Iventis makes (account, senders, send, events) like Brevo does, keeps every
 * email "sent", and lets a test decide what happens: refuse a key, be down for
 * a while, report events (delivered, opened, bounced...).
 * The tests point BREVO_API_URL at it (vitest.config.ts).
 */
import { createServer, type IncomingMessage, type Server } from "node:http";

/** The organiser's key, and Iventis's own key (each is its own "account"). */
export const ORGANISER_KEY = `xkeysib-${"0a1b2c3d".repeat(8)}-Org0rganiser0Key`;
export const IVENTIS_KEY = `xkeysib-${"9f8e7d6c".repeat(8)}-Iventis0Own0Key0`;

export type SentEmail = {
  key: string;
  messageId: string;
  sender: { name: string; email: string };
  to: { email: string }[];
  replyTo?: { email: string };
  subject: string;
  htmlContent: string;
  textContent: string;
  headers?: Record<string, string>;
  tags?: string[];
};

type Ev = { messageId: string; email: string; event: string; date: string; reason?: string; link?: string };

export function fakeBrevo(port = 4598) {
  const sent: SentEmail[] = [];
  const events = new Map<string, Ev[]>(); // per key
  const options = {
    /** Keys Brevo accepts. */
    keys: new Set([ORGANISER_KEY, IVENTIS_KEY]),
    /** Senders per key. */
    senders: new Map<string, { id: number; name: string; email: string; active: boolean }[]>([
      [
        ORGANISER_KEY,
        [
          { id: 1, name: "Lagos Founders", email: "hello@lagosfounders.example", active: true },
          { id: 2, name: "Unverified", email: "new@lagosfounders.example", active: false },
        ],
      ],
      [IVENTIS_KEY, [{ id: 9, name: "Iventis", email: "hello@iventis.example", active: true }]],
    ]),
    /** While > 0, sends answer 503 (and the count goes down). */
    downFor: 0,
    /** Answer every send with this 400 message instead. */
    rejectSend: null as string | null,
    /** Answer 401 "unrecognised IP address" for this key. */
    ipBlocked: null as string | null,
  };
  let server: Server;
  let n = 0;

  const read = (req: IncomingMessage) =>
    new Promise<Record<string, unknown>>((resolve) => {
      let data = "";
      req.on("data", (c) => (data += c));
      req.on("end", () => resolve(data ? JSON.parse(data) : {}));
    });

  const handler = async (req: IncomingMessage, send: (status: number, body: unknown) => void) => {
    const key = String(req.headers["api-key"] ?? "");
    if (options.ipBlocked === key) return send(401, { code: "unauthorized", message: "We have detected you are using an unrecognised IP address 127.0.0.1." });
    if (!options.keys.has(key)) return send(401, { code: "unauthorized", message: "Key not found" });
    const url = new URL(req.url ?? "/", "http://x");
    if (req.method === "GET" && url.pathname === "/account") {
      return send(200, {
        email: key === ORGANISER_KEY ? "ngozi@lagosfounders.example" : "tech@iventis.example",
        companyName: key === ORGANISER_KEY ? "Lagos Founders Meetup" : "Iventis",
        plan: [{ type: "free", creditsType: "sendLimit", credits: 300 }],
      });
    }
    if (req.method === "GET" && url.pathname === "/senders") {
      return send(200, { senders: options.senders.get(key) ?? [] });
    }
    if (req.method === "POST" && url.pathname === "/smtp/email") {
      const body = (await read(req)) as unknown as Omit<SentEmail, "key" | "messageId">;
      if (options.downFor > 0) {
        options.downFor--;
        return send(503, { code: "service_unavailable", message: "Service temporarily unavailable" });
      }
      if (options.rejectSend) return send(400, { code: "invalid_parameter", message: options.rejectSend });
      const sender = (options.senders.get(key) ?? []).find((s) => s.email === body.sender.email && s.active);
      if (!sender) return send(400, { code: "invalid_parameter", message: "Sender is not valid" });
      const messageId = `<20261227.${++n}@smtp-relay.fake>`;
      sent.push({ key, messageId, ...body });
      return send(201, { messageId });
    }
    if (req.method === "GET" && url.pathname === "/smtp/statistics/events") {
      const offset = Number(url.searchParams.get("offset") ?? 0);
      const limit = Number(url.searchParams.get("limit") ?? 2500);
      return send(200, { events: (events.get(key) ?? []).slice(offset, offset + limit) });
    }
    send(404, { code: "not_found", message: "Not found" });
  };

  return {
    sent,
    options,
    /** Brevo reports something about a sent email. */
    report(messageId: string, event: string, extra: { reason?: string; link?: string; date?: string } = {}) {
      const email = sent.find((s) => s.messageId === messageId);
      if (!email) throw new Error(`no sent email ${messageId}`);
      const list = events.get(email.key) ?? [];
      list.push({ messageId, email: email.to[0]!.email, event, date: extra.date ?? new Date().toISOString(), reason: extra.reason, link: extra.link });
      events.set(email.key, list);
    },
    reset() {
      sent.length = 0;
      events.clear();
      options.downFor = 0;
      options.rejectSend = null;
      options.ipBlocked = null;
      options.keys = new Set([ORGANISER_KEY, IVENTIS_KEY]);
    },
    start: () =>
      new Promise<void>((resolve) => {
        server = createServer((req, res) =>
          handler(req, (status, body) => {
            res.writeHead(status, { "content-type": "application/json" });
            res.end(JSON.stringify(body));
          }),
        );
        server.listen(port, "127.0.0.1", resolve);
      }),
    stop: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}
```

In `backend/vitest.config.ts`, add to `test.env` (after `PAYSTACK_API_URL`):

```ts
      // A stand-in for Brevo (tests/fake-brevo.ts). Tests that send for real switch
      // EMAIL_TRANSPORT to "brevo" themselves; the key is fake-brevo's IVENTIS_KEY.
      BREVO_API_URL: "http://127.0.0.1:4598",
      BREVO_API_KEY: `xkeysib-${"9f8e7d6c".repeat(8)}-Iventis0Own0Key0`,
      EMAIL_FROM: "Iventis <hello@iventis.example>",
```

Tests keep `EMAIL_TRANSPORT=outbox`; the email tests switch `env.EMAIL_TRANSPORT = "brevo"` themselves (the code reads it at send time) and switch it back in `afterAll`.

### H2. `tests/email.test.ts`

```ts
// backend/tests/email.test.ts
/**
 * Slice 21, sending email: the job queue, sending through Iventis's or the
 * organiser's own Brevo (against a stand-in Brevo, fake-brevo.ts), retries,
 * a key Brevo stops accepting, unsubscribe links, delivery reports, bounces
 * and complaints, and who may change the settings.
 */
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { endpoints, handle } from "../src/api/index.ts";
import { db } from "../src/db/client.ts";
import { contacts, emailAccounts, emailEvents, emailOutbox, emailSuppressions, jobs, rateLimit } from "../src/db/schema/index.ts";
import { deliverJob, sendEmail } from "../src/email/index.ts";
import { pullEvents } from "../src/email/events.ts";
import { readUnsubscribeToken, unsubscribePageUrl, unsubscribeToken } from "../src/email/unsubscribe.ts";
import { env } from "../src/env.ts";
import { claim, enqueue, PermanentJobError, RETRY_MINUTES, runDue } from "../src/jobs/queue.ts";
import { enqueueSchedules, slotStart } from "../src/jobs/worker.ts";
import { newId } from "../src/lib/id.ts";
import * as settings from "../src/services/email-settings.ts";
import * as unsub from "../src/services/unsubscribe.ts";
import { fakeBrevo, IVENTIS_KEY, ORGANISER_KEY } from "./fake-brevo.ts";
import { addMember, createWorkspace, request, resetDatabase, signIn, signUp } from "./helpers.ts";

type Route = (r: Request, c: { params: Promise<Record<string, string>> }) => Promise<Response>;

const routes = {
  settings: handle(endpoints.getEmailSettings, ({ ctx }) => settings.getEmailSettings(ctx)),
  connect: handle(endpoints.connectBrevo, ({ ctx, body }) => settings.connectBrevo(ctx, body)),
  senders: handle(endpoints.listBrevoSenders, ({ ctx }) => settings.listBrevoSenders(ctx)),
  update: handle(endpoints.updateEmailSender, ({ ctx, body }) => settings.updateEmailSender(ctx, body)),
  disconnect: handle(endpoints.disconnectBrevo, ({ ctx }) => settings.disconnectBrevo(ctx)),
  test: handle(endpoints.sendTestEmail, ({ ctx }) => settings.sendTestEmail(ctx)),
  log: handle(endpoints.emailLog, ({ ctx, query }) => settings.emailLog(ctx, query.limit)),
  unsubState: handle(endpoints.getUnsubscribe, ({ params }) => unsub.getUnsubscribe(params.token)),
  unsubscribe: handle(endpoints.unsubscribe, ({ params }) => unsub.unsubscribe(params.token)),
  resubscribe: handle(endpoints.resubscribe, ({ params }) => unsub.resubscribe(params.token)),
};

const call = (route: Route, params: Record<string, string> = {}, init: Parameters<typeof request>[1] = {}) =>
  route(request("/x", init), { params: Promise.resolve(params) }).then(async (res) => ({ status: res.status, body: res.status === 204 ? null : await res.json() }));

const brevo = fakeBrevo();
let cookie: string;
let doorCookie: string;
let workspaceId: string;
let otherWorkspaceId: string;

const outboxRow = async (id: string) => (await db.select().from(emailOutbox).where(eq(emailOutbox.id, id)))[0]!;
const ticket = (to: string, ws = workspaceId) =>
  sendEmail({ kind: "ticket", workspaceId: ws, to, subject: "Your ticket: Lagos Founders Meetup #15", text: "Hi Amara, you're registered." });
// Linking is rate limited (10 in 10 minutes per person): connect() starts from a clean count.
const connect = async (apiKey = ORGANISER_KEY, extra: object = {}) => {
  await db.delete(rateLimit);
  return call(routes.connect, {}, { method: "PUT", cookie, body: { apiKey, ...extra } });
};

beforeAll(async () => {
  await brevo.start();
  await resetDatabase();
  const o = await signUp("Ngozi Eze", "ngozi@example.test");
  cookie = o.cookie;
  workspaceId = await createWorkspace(cookie, "Lagos Founders Meetup", "lagos-founders");
  const d = await signUp("Tunde Bakare", "tunde@example.test");
  await addMember(workspaceId, d.id, "door_staff");
  doorCookie = await signIn("tunde@example.test");
  const other = await signUp("Chidi Okeke", "chidi@example.test");
  otherWorkspaceId = await createWorkspace(other.cookie, "Abuja Design Week", "abuja-design");
});

afterAll(async () => {
  env.EMAIL_TRANSPORT = "outbox";
  await brevo.stop();
});

// ------------------------------------------------------------ the job queue

describe("Job queue", () => {
  beforeEach(async () => {
    await db.delete(jobs);
  });

  it("runs a job once, and a dedupe key adds it only once", async () => {
    const seen: string[] = [];
    expect(await enqueue("t.say", { word: "hello" }, { dedupeKey: "say-once" })).toMatch(/^job_/);
    expect(await enqueue("t.say", { word: "again" }, { dedupeKey: "say-once" })).toBeNull();
    expect(await runDue({ "t.say": async (p) => void seen.push(String(p.word)) })).toBe(1);
    expect(await runDue({ "t.say": async (p) => void seen.push(String(p.word)) })).toBe(0);
    expect(seen).toEqual(["hello"]);
    const [row] = await db.select().from(jobs);
    expect(row).toMatchObject({ status: "done", attempts: 1 });
  });

  it("waits for run_at, retries a failure later, and fails for good after max attempts", async () => {
    const t0 = new Date("2026-12-27T10:00:00Z");
    await enqueue("t.flaky", {}, { runAt: new Date("2026-12-27T10:05:00Z"), maxAttempts: 3 });
    const boom = { "t.flaky": async () => { throw new Error("Brevo is down"); } };
    expect(await runDue(boom, { now: () => t0 })).toBe(0); // not due yet
    const at = (m: number) => () => new Date(Date.parse("2026-12-27T10:05:00Z") + m * 60_000);
    expect(await runDue(boom, { now: at(0) })).toBe(1);
    let [row] = await db.select().from(jobs);
    expect(row).toMatchObject({ status: "queued", attempts: 1, lastError: "Brevo is down" });
    expect(row!.runAt.getTime() - at(0)().getTime()).toBe(RETRY_MINUTES[0]! * 60_000);
    expect(await runDue(boom, { now: at(0.5) })).toBe(0); // the retry isn't due yet
    expect(await runDue(boom, { now: at(1) })).toBe(1);
    expect(await runDue(boom, { now: at(7) })).toBe(1);
    [row] = await db.select().from(jobs);
    expect(row).toMatchObject({ status: "failed", attempts: 3 });
  });

  it("fails at once on a permanent error or an unknown kind", async () => {
    await enqueue("t.bad", {});
    await enqueue("t.unknown", {});
    await runDue({ "t.bad": async () => { throw new PermanentJobError("no sender"); } });
    const rows = await db.select().from(jobs);
    expect(rows.map((r) => [r.kind, r.status, r.attempts]).sort()).toEqual([["t.bad", "failed", 1], ["t.unknown", "failed", 1]]);
    expect(rows.find((r) => r.kind === "t.unknown")!.lastError).toContain("No handler");
  });

  it("gives a job back when its worker died (lock expired), never to two workers at once", async () => {
    await enqueue("t.slow", {});
    const t = new Date();
    const first = await claim(5, t);
    expect(first).toHaveLength(1);
    expect(await claim(5, t)).toHaveLength(0); // locked
    const later = new Date(t.getTime() + 11 * 60_000); // past LOCK_MINUTES
    const again = await claim(5, later);
    expect(again.map((j) => j.id)).toEqual(first.map((j) => j.id));
    expect(again[0]!.attempts).toBe(2);
  });

  it("enqueues each schedule once per slot, however often the worker ticks", async () => {
    expect(slotStart({ kind: "x", everyMinutes: 10 }, new Date("2026-12-27T10:27:41Z")).toISOString()).toBe("2026-12-27T10:20:00.000Z");
    expect(slotStart({ kind: "x", dailyAtUtc: { hour: 1, minute: 0 } }, new Date("2026-12-27T00:30:00Z")).toISOString()).toBe("2026-12-26T01:00:00.000Z");
    expect(slotStart({ kind: "x", dailyAtUtc: { hour: 1, minute: 0 } }, new Date("2026-12-27T01:00:00Z")).toISOString()).toBe("2026-12-27T01:00:00.000Z");
    const now = new Date("2026-12-27T10:27:41Z");
    expect(await enqueueSchedules(now)).toBe(3);
    expect(await enqueueSchedules(new Date("2026-12-27T10:29:59Z"))).toBe(0);
    expect(await enqueueSchedules(new Date("2026-12-27T10:30:00Z"))).toBe(1); // the next email.events slot
    const keys = (await db.select({ k: jobs.dedupeKey }).from(jobs)).map((r) => r.k).sort();
    expect(keys).toEqual([
      "email.events@2026-12-27T10:20:00.000Z",
      "email.events@2026-12-27T10:30:00.000Z",
      "ivy.watch@2026-12-27T01:00:00.000Z",
      "jobs.cleanup@2026-12-27T03:30:00.000Z",
    ]);
  });
});

// ------------------------------------------------------------ outbox (development)

describe("Outbox transport", () => {
  it("saves a guest's ticket without sending it, marked with its workspace", async () => {
    env.EMAIL_TRANSPORT = "outbox";
    const id = await ticket("amara@example.test");
    expect(await outboxRow(id)).toMatchObject({
      status: "outbox",
      via: "outbox",
      category: "transactional",
      workspaceId,
      from: "Lagos Founders Meetup via Iventis <hello@iventis.example>",
    });
    expect(brevo.sent).toHaveLength(0);
  });
});

// ------------------------------------------------------------ real sending (stand-in Brevo)

describe("Sending through Brevo", () => {
  beforeAll(() => {
    env.EMAIL_TRANSPORT = "brevo";
  });
  beforeEach(async () => {
    brevo.reset();
    await db.delete(jobs);
    await db.delete(emailSuppressions);
    await db.delete(emailAccounts);
  });

  it("sends Iventis's own emails from Iventis's account", async () => {
    const id = await sendEmail({ kind: "invitation", to: "Daniel@Example.test", subject: "Join Lagos Founders Meetup", text: "You're invited.", action: { label: "Accept", url: "http://localhost:3000/accept" } });
    const row = await outboxRow(id);
    expect(row).toMatchObject({ status: "sent", via: "iventis", to: "daniel@example.test", attempts: 1 });
    expect(row.providerMessageId).toBe(brevo.sent[0]!.messageId);
    expect(brevo.sent[0]).toMatchObject({ key: IVENTIS_KEY, sender: { name: "Iventis", email: "hello@iventis.example" }, subject: "Join Lagos Founders Meetup" });
    expect(brevo.sent[0]!.textContent).toContain("Accept: http://localhost:3000/accept");
    expect(brevo.sent[0]!.headers).toBeUndefined(); // no unsubscribe on account emails
  });

  it("sends a guest's ticket as '<Workspace> via Iventis' until the organiser links Brevo", async () => {
    const id = await ticket("amara@example.test");
    expect(await outboxRow(id)).toMatchObject({ status: "sent", via: "iventis" });
    expect(brevo.sent[0]!.sender).toEqual({ name: "Lagos Founders Meetup via Iventis", email: "hello@iventis.example" });
    expect(brevo.sent[0]!.htmlContent).toContain("Lagos Founders Meetup");
  });

  it("links an organiser's Brevo: checks the key and sender, stores the key encrypted", async () => {
    expect(JSON.stringify((await connect("xsmtpsib-abcdefabcdefabcdefabcdefabcdef")).body.error)).toContain("SMTP key");
    const wrong = await connect(`xkeysib-${"1".repeat(64)}-NotARealKey00000`);
    expect(wrong).toMatchObject({ status: 422, body: { error: { code: "brevo_key_rejected" } } });
    brevo.options.ipBlocked = ORGANISER_KEY;
    expect((await connect()).body.error.code).toBe("brevo_ip_blocked");
    brevo.options.ipBlocked = null;
    expect((await connect(ORGANISER_KEY, { senderEmail: "new@lagosfounders.example" })).body.error.code).toBe("brevo_sender_not_verified");

    const ok = await connect(ORGANISER_KEY, { replyTo: "ngozi@lagosfounders.example" });
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({
      transport: "brevo",
      brevo: {
        keyLast4: "0Key",
        accountEmail: "ngozi@lagosfounders.example",
        sender: { name: "Lagos Founders", email: "hello@lagosfounders.example" },
        replyTo: "ngozi@lagosfounders.example",
        status: "ok",
      },
    });
    const [stored] = await db.select().from(emailAccounts).where(eq(emailAccounts.workspaceId, workspaceId));
    expect(stored!.apiKey).toMatch(/^v1\./);
    expect(stored!.apiKey).not.toContain("xkeysib");
    expect(JSON.stringify((await call(routes.settings, {}, { cookie })).body)).not.toContain(ORGANISER_KEY);
    expect((await call(routes.senders, {}, { cookie })).body).toEqual({ senders: [{ name: "Lagos Founders", email: "hello@lagosfounders.example" }] });
  });

  it("refuses a Brevo account with no verified sender", async () => {
    brevo.options.senders.set(IVENTIS_KEY + "x", []);
    brevo.options.keys.add(`xkeysib-${"2".repeat(64)}-NoSendersYet0000`);
    const r = await connect(`xkeysib-${"2".repeat(64)}-NoSendersYet0000`);
    expect(r).toMatchObject({ status: 422, body: { error: { code: "brevo_no_sender" } } });
  });

  it("sends guests' emails from the organiser's own account, sender and reply-to once linked", async () => {
    await connect(ORGANISER_KEY, { replyTo: "ngozi@lagosfounders.example" });
    const id = await ticket("amara@example.test");
    expect(await outboxRow(id)).toMatchObject({ status: "sent", via: "workspace", from: "Lagos Founders <hello@lagosfounders.example>" });
    expect(brevo.sent[0]).toMatchObject({ key: ORGANISER_KEY, sender: { email: "hello@lagosfounders.example" }, replyTo: { email: "ngozi@lagosfounders.example" } });
    // another workspace is not affected
    await ticket("bola@example.test", otherWorkspaceId);
    expect(brevo.sent[1]).toMatchObject({ key: IVENTIS_KEY, sender: { name: "Abuja Design Week via Iventis" } });
  });

  it("sends the organiser a test email and changes the sender only to a verified one", async () => {
    await connect();
    const t = await call(routes.test, {}, { method: "POST", cookie });
    expect(t.body.email).toMatchObject({ kind: "test", to: "ngozi@example.test", status: "sent", via: "workspace", subject: "Test email from Lagos Founders Meetup" });
    brevo.options.senders.get(ORGANISER_KEY)![1]!.active = true;
    const u = await call(routes.update, {}, { method: "PATCH", cookie, body: { senderEmail: "new@lagosfounders.example", replyTo: "" } });
    expect(u.body.brevo).toMatchObject({ sender: { email: "new@lagosfounders.example" }, replyTo: null });
    brevo.options.senders.get(ORGANISER_KEY)![1]!.active = false;
    expect((await call(routes.update, {}, { method: "PATCH", cookie, body: { senderEmail: "new@lagosfounders.example" } })).body.error.code).toBe("brevo_sender_not_verified");
  });

  it("retries in the background while Brevo is down, then sends", async () => {
    brevo.options.downFor = 2;
    const id = await ticket("amara@example.test");
    expect(await outboxRow(id)).toMatchObject({ status: "queued", attempts: 1, lastError: "Service temporarily unavailable" });
    const [job] = await db.select().from(jobs);
    expect(job).toMatchObject({ kind: "email.send", payload: { outboxId: id } });
    const later = (m: number) => () => new Date(Date.now() + m * 60_000);
    await runDue({ "email.send": deliverJob }, { now: later(2) }); // still down: retried later
    expect(await outboxRow(id)).toMatchObject({ status: "queued", attempts: 2 });
    await runDue({ "email.send": deliverJob }, { now: later(10) });
    expect(await outboxRow(id)).toMatchObject({ status: "sent", attempts: 3, lastError: null });
    expect(brevo.sent).toHaveLength(1);
    expect((await db.select().from(jobs))[0]!.status).toBe("done");
  });

  it("marks an email Brevo rejects as failed, with Brevo's reason", async () => {
    brevo.options.rejectSend = "email is not valid in to";
    const id = await ticket("amara@example.test");
    expect(await outboxRow(id)).toMatchObject({ status: "failed", lastError: "email is not valid in to" });
    expect(await db.select().from(jobs)).toHaveLength(0);
  });

  it("falls back to Iventis when Brevo stops accepting the organiser's key, and says so in Settings", async () => {
    await connect();
    brevo.options.keys.delete(ORGANISER_KEY); // the organiser deleted the key in Brevo
    const id = await ticket("amara@example.test");
    expect(await outboxRow(id)).toMatchObject({ status: "sent", via: "iventis", from: "Lagos Founders Meetup via Iventis <hello@iventis.example>" });
    const s = (await call(routes.settings, {}, { cookie })).body;
    expect(s.brevo).toMatchObject({ status: "broken", problem: "Key not found" });
    // Reconnecting with a working key makes it "ok" again.
    brevo.options.keys.add(ORGANISER_KEY);
    expect((await connect()).body.brevo.status).toBe("ok");
  });

  it("lets only someone who can change the workspace link Brevo", async () => {
    const r = await call(routes.connect, {}, { method: "PUT", cookie: doorCookie, body: { apiKey: ORGANISER_KEY } });
    expect(r.status).toBe(403);
    await connect();
    expect((await call(routes.disconnect, {}, { method: "DELETE", cookie })).body).toMatchObject({ brevo: null });
    expect((await call(routes.senders, {}, { cookie })).body.error.code).toBe("brevo_not_connected");
  });

  it("shows the workspace's delivery log, newest first, never another workspace's", async () => {
    await ticket("first@example.test");
    await ticket("second@example.test");
    await ticket("elsewhere@example.test", otherWorkspaceId);
    const log = (await call(routes.log, {}, { cookie })).body.emails as { to: string; status: string }[];
    expect(log.slice(0, 2).map((e) => e.to)).toEqual(["second@example.test", "first@example.test"]);
    expect(log.some((e) => e.to === "elsewhere@example.test")).toBe(false);
  });
});

// ------------------------------------------------------------ unsubscribe

describe("Unsubscribe links", () => {
  beforeAll(async () => {
    await db.insert(contacts).values({ id: newId("con"), workspaceId, email: "kemi@example.test", name: "Kemi Adebayo", firstSource: "page" });
  });

  it("signs the link so nobody can unsubscribe someone else by editing it", () => {
    const token = unsubscribeToken(workspaceId, "Kemi@Example.test");
    expect(readUnsubscribeToken(token)).toEqual({ workspaceId, email: "kemi@example.test" });
    const [p, s] = token.split(".");
    const forged = `${Buffer.from(`${workspaceId}|tolu@example.test`).toString("base64url")}.${s}`;
    expect(readUnsubscribeToken(forged)).toBeNull();
    expect(readUnsubscribeToken(`${p}.AAAA`)).toBeNull();
    expect(unsubscribePageUrl(token)).toBe(`http://localhost:3000/u/${token}`);
  });

  it("unsubscribes, undoes, and answers 404 for a changed link", async () => {
    const token = unsubscribeToken(workspaceId, "kemi@example.test");
    expect((await call(routes.unsubState, { token })).body).toEqual({ workspaceName: "Lagos Founders Meetup", email: "ke**@example.test", unsubscribed: false });
    // a mail app's one-click POST
    const one = await routes.unsubscribe(
      new Request("http://localhost:3000/api/v1/x", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: "List-Unsubscribe=One-Click" }),
      { params: Promise.resolve({ token }) },
    );
    expect(one.status).toBe(200);
    const [c] = await db.select().from(contacts).where(and(eq(contacts.workspaceId, workspaceId), eq(contacts.email, "kemi@example.test")));
    expect(c!.unsubscribedAt).not.toBeNull();
    expect((await call(routes.resubscribe, { token }, { method: "POST" })).body.unsubscribed).toBe(false);
    expect((await call(routes.unsubState, { token: token.slice(0, -3) + "abc" })).status).toBe(404);
  });

  it("still sends an unsubscribed guest their ticket", async () => {
    env.EMAIL_TRANSPORT = "brevo";
    brevo.reset();
    await call(routes.unsubscribe, { token: unsubscribeToken(workspaceId, "kemi@example.test") }, { method: "POST" });
    const id = await ticket("kemi@example.test");
    expect(await outboxRow(id)).toMatchObject({ status: "sent" });
  });
});

// ------------------------------------------------------------ delivery reports

describe("Delivery reports from Brevo", () => {
  beforeAll(() => {
    env.EMAIL_TRANSPORT = "brevo";
  });
  beforeEach(async () => {
    brevo.reset();
    await db.delete(emailSuppressions);
    await db.delete(emailAccounts);
    expect((await connect()).status).toBe(200);
  });

  it("records delivered, opened and clicked once, however often it pulls", async () => {
    const id = await ticket("amara@example.test");
    const msg = (await outboxRow(id)).providerMessageId!;
    brevo.report(msg, "delivered", { date: "2026-12-27T10:00:05Z" });
    brevo.report(msg, "opened", { date: "2026-12-27T10:12:00Z" });
    brevo.report(msg, "clicks", { date: "2026-12-27T10:12:30Z", link: "http://localhost:3000/t/abc" });
    brevo.report(msg, "requests"); // not one we keep
    const r = await pullEvents(new Date());
    expect(r).toMatchObject({ events: 3, failed: 0 });
    expect(r.accounts).toBe(2); // Iventis's own, and the organiser's
    expect((await pullEvents(new Date())).events).toBe(0);
    const row = await outboxRow(id);
    expect(row).toMatchObject({ status: "delivered" });
    expect(row.deliveredAt!.toISOString()).toBe("2026-12-27T10:00:05.000Z");
    expect(row.openedAt!.toISOString()).toBe("2026-12-27T10:12:00.000Z");
    expect(row.clickedAt!.toISOString()).toBe("2026-12-27T10:12:30.000Z");
    const evs = await db.select().from(emailEvents).where(eq(emailEvents.outboxId, id));
    expect(evs.map((e) => e.type).sort()).toEqual(["clicked", "delivered", "opened"]);
    expect(evs.find((e) => e.type === "clicked")!.detail).toBe("http://localhost:3000/t/abc");
  });

  it("stops writing to an address that bounced for good, from any account", async () => {
    const id = await ticket("nobody@example.test");
    brevo.report((await outboxRow(id)).providerMessageId!, "hardBounces", { reason: "550 5.1.1 user unknown" });
    await pullEvents(new Date());
    expect(await outboxRow(id)).toMatchObject({ status: "bounced" });
    expect(await db.select().from(emailSuppressions)).toEqual([
      expect.objectContaining({ scope: workspaceId, email: "nobody@example.test", reason: "bounced", detail: "550 5.1.1 user unknown" }),
    ]);
    const again = await ticket("nobody@example.test");
    expect(await outboxRow(again)).toMatchObject({ status: "skipped", skipReason: "bounced" });
    const elsewhere = await ticket("nobody@example.test", otherWorkspaceId);
    expect(await outboxRow(elsewhere)).toMatchObject({ status: "skipped", skipReason: "bounced" });
    expect(brevo.sent).toHaveLength(1);
  });

  it("a spam complaint stops that organiser's emails to the person, not other organisers'", async () => {
    const id = await ticket("annoyed@example.test");
    brevo.report((await outboxRow(id)).providerMessageId!, "spam");
    await pullEvents(new Date());
    expect(await outboxRow(id)).toMatchObject({ status: "complained" });
    expect(await outboxRow(await ticket("annoyed@example.test"))).toMatchObject({ status: "skipped", skipReason: "complained" });
    expect(await outboxRow(await ticket("annoyed@example.test", otherWorkspaceId))).toMatchObject({ status: "sent" });
  });

  it("an unsubscribe through Brevo's own link unsubscribes the contact", async () => {
    await db.insert(contacts).values({ id: newId("con"), workspaceId, email: "femi@example.test", name: "Femi Ola", firstSource: "page" });
    const id = await ticket("femi@example.test");
    brevo.report((await outboxRow(id)).providerMessageId!, "unsubscribed");
    await pullEvents(new Date());
    const [c] = await db.select().from(contacts).where(and(eq(contacts.workspaceId, workspaceId), eq(contacts.email, "femi@example.test")));
    expect(c!.unsubscribedAt).not.toBeNull();
  });

  it("marks an organiser's account broken when Brevo refuses its key while pulling", async () => {
    brevo.options.keys.delete(ORGANISER_KEY);
    const r = await pullEvents(new Date());
    expect(r.failed).toBe(1);
    const [acc] = await db.select().from(emailAccounts).where(eq(emailAccounts.workspaceId, workspaceId));
    expect(acc).toMatchObject({ status: "broken" });
  });
});
```

What it proves (25 tests):

- **Queue:** a job runs once; a dedupe key enqueues once; `run_at` is respected; failures retry after 1 minute, then fail for good at `max_attempts`; a permanent error or unknown kind fails at once; a dead worker's job is taken again after its lock, never by two workers at once; schedules enqueue once per slot however often the worker ticks.
- **Outbox:** a ticket is saved, not sent, marked with its workspace and "<Workspace> via Iventis".
- **Brevo:** Iventis's emails come from Iventis with no unsubscribe header; tickets come "via Iventis" until the organiser links Brevo; linking rejects an SMTP key, a wrong key, an IP-blocked key, an unverified sender and an account with no verified sender, and stores the key encrypted (never returned); after linking, tickets use the organiser's key, sender and reply-to while other workspaces are unaffected; the test email and changing sender; Brevo down twice → retried by the worker, sent on the third try; a rejected address → failed with Brevo's words; a revoked organiser key → the ticket still goes via Iventis and Settings says "broken"; door staff can't link; the log is per workspace, newest first.
- **Unsubscribe:** forged and changed tokens are refused; a mail app's form-encoded one-click POST works; undo works; an unsubscribed guest still gets their ticket.
- **Delivery reports:** delivered/opened/clicked recorded once however often it pulls; a hard bounce suppresses the address for every account; a complaint suppresses it for that organiser only; Brevo's own unsubscribe unsubscribes the contact; a key refused while pulling marks the account broken.

**A trap you will hit:** linking is rate limited to 10 per 10 minutes **per person** (not per IP), and the tests link far more often than that. `connect()` in the test clears the `rate_limit` table first.

Run: `npx vitest run tests/email.test.ts` (25 passed), then the whole suite: `npm test` in `backend/`.

---

## Part I: run it

1. `npm run db:migrate` in `backend/`.
2. Start the app (`npm run dev` or `npm run build && npx next start` in `frontend/`) and, in a second terminal, `npm run worker`.
3. Log in as the demo organiser (`amara@demo.iventis.test`), open **Settings › Email sending**. With `EMAIL_TRANSPORT=outbox` you see the gold development note, "Not linked", and who tickets come from.
4. Press **Send me a test**. The toast says "Saved only…", the log shows it, and `/dev/outbox` shows it "From: Lagos Founders Meetup via Iventis <hello@iventis.local>".
5. Register on one of the demo event pages: the ticket appears in the log too.
6. **Real sending (with a Brevo test key):** set `EMAIL_TRANSPORT=brevo` and Iventis's `BREVO_API_KEY`/`EMAIL_FROM` in `.env` (Part A2), restart the app and the worker. Link an organiser Brevo account in Settings with a second key (or the same account), press **Send me a test**: it arrives from the organiser's sender. Within 10 minutes the log moves it to *Delivered*, and to *Opened* once you open it. Only ever send tests to your own address.
7. **Unsubscribe page:** in a `node` shell in `backend/`, print a token with `unsubscribeToken(<workspace id>, "<a contact's email>")` and open `/u/<token>`; press *Unsubscribe*, check the contact shows unsubscribed in Contacts, press *Subscribe again*.

---

## Troubleshooting

| What you see | Why | Fix |
|---|---|---|
| App won't start: `BREVO_API_KEY: is needed when EMAIL_TRANSPORT=brevo` | brevo transport without Iventis's key | Set the key, or `EMAIL_TRANSPORT=outbox` |
| "Brevo didn't accept that key" | wrong key, deleted key, or an SMTP key | Create a new **API** key (`xkeysib-…`) in Brevo › SMTP & API › API keys |
| "Brevo blocked this server's address" | Brevo's Authorised IPs check | Brevo › Security › Authorised IPs: add the IP or switch the check off |
| "This Brevo account has no verified sender yet" | no *active* sender | Add a sender in Brevo and confirm it from its inbox |
| Emails stay *Waiting* / *Retrying* | the worker isn't running, or Brevo is down | `npm run worker`; check `last_error` in the log's tooltip |
| `npm run worker -- --once` keeps running | the root script lacks the trailing `--` | `"worker": "npm run worker --workspace backend --"` |
| *Not sent: Needs your own Brevo account* | a reminder/marketing email for a workspace without Brevo | Link Brevo (Part G1) |
| Card says *Needs attention* | Brevo refused the organiser's key while sending or pulling | Replace the key; until then tickets go "via Iventis" |
| Log never moves past *Sent* | the worker isn't pulling (not running, or transport outbox), or Brevo hasn't reported yet | Run the worker; reports come every 10 minutes |
| Tests: `429 rate_limited` when linking | per-person rate limit on linking | Clear `rate_limit` before linking in tests (Part H2) |
| Tests: hook timeout in another file right after the email tests | the machine was busy (the suite took 5+ minutes) | Run the suite with nothing else running |

## Checklist

- [ ] `.env`: `EMAIL_TRANSPORT`, `EMAIL_FROM`, `EMAIL_REPLY_TO`, `BREVO_API_KEY` (and `ENCRYPTION_KEY`); `.env.example` updated
- [ ] `db/schema/email.ts` (outbox columns, `email_accounts`, `email_cursors`, `email_events`, `email_suppressions`), `db/schema/jobs.ts`, `"job"` id prefix
- [ ] Migration `0014_email_sending.sql` with the `outbox` status fix, applied
- [ ] `jobs/queue.ts`, `jobs/worker.ts`, `scripts/worker.ts`, `worker` scripts (root with `--`); nightly task runs `npm run worker -- --once`
- [ ] `integrations/brevo.ts`, `email/kinds.ts`, `email/unsubscribe.ts`, `email/index.ts`, `email/events.ts`
- [ ] Ticket and refund emails pass `workspaceId` and `eventId`
- [ ] `schemas/email.ts`, `services/email-settings.ts`, `services/unsubscribe.ts`, `api/endpoints/email.ts` registered, 7 route files
- [ ] Settings › Email sending, `/u/<token>`, `/dev/outbox` shows From
- [ ] `tests/fake-brevo.ts`, vitest env, `tests/email.test.ts` 25 passed; whole suite passes; backend and frontend `tsc`, `eslint`, `next build` clean
- [ ] Looked at Settings › Email sending and the unsubscribe page in the browser
