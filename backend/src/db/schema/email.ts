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
