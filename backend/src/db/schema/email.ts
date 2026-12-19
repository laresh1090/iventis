/**
 * email_outbox: every email the app sends is recorded here first.
 * With EMAIL_TRANSPORT=outbox nothing leaves the machine; developers read the
 * emails at /dev/outbox. With a real provider (Phase 3) this table becomes
 * the delivery log.
 */
import { index, pgTable, text, timestamp } from "drizzle-orm/pg-core";

export const emailOutbox = pgTable(
  "email_outbox",
  {
    id: text().primaryKey(),
    kind: text().notNull(), // e.g. "magic_link", "reset_password", "invitation"
    to: text().notNull(),
    from: text().notNull(),
    subject: text().notNull(),
    text: text().notNull(),
    html: text().notNull(),
    // The main link in the email, shown as a button on /dev/outbox
    actionUrl: text(),
    status: text().notNull().default("queued"), // queued | sent | failed
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("email_outbox_to_idx").on(t.to), index("email_outbox_created_at_idx").on(t.createdAt)],
);
