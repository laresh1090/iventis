/**
 * Payments: each organiser connects their own Paystack account, and money from
 * ticket sales goes straight to them (Iventis takes no fee on ticket sales,
 * as the pricing page says).
 *
 *   payment_accounts  one connected Paystack account per workspace. The secret
 *                     key is stored encrypted (lib/secrets.ts); only its last
 *                     4 characters are ever shown again.
 *   orders            one checkout of one paid ticket. While "pending" and not
 *                     expired it holds a place, so two people can't both pay
 *                     for the last seat. When Paystack confirms the payment the
 *                     guest is registered and the order points at the
 *                     registration.
 *
 * Order status:
 *   pending        sent to Paystack, waiting for the guest to pay (holds a place until expires_at)
 *   paid           confirmed with Paystack; the guest is registered
 *   failed         the payment failed or was never finished
 *   refunded       paid, but no place could be given (full, or already registered): money sent back
 *   refund_failed  as refunded, but Paystack refused the refund: the organiser must refund by hand
 */
import { index, integer, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import { user, workspace } from "./auth.ts";
import { events, ticketTypes } from "./events.ts";
import { registrations } from "./guests.ts";

const timestamps = {
  createdAt: timestamp({ withTimezone: true, precision: 3 }).notNull().defaultNow(),
  updatedAt: timestamp({ withTimezone: true, precision: 3 })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
};

export const paymentAccounts = pgTable("payment_accounts", {
  workspaceId: text()
    .primaryKey()
    .references(() => workspace.id, { onDelete: "cascade" }),
  provider: text().notNull().default("paystack"),
  secretKey: text().notNull(), // encrypted, "v1.<iv>.<tag>.<data>"
  keyLast4: text().notNull(),
  mode: text().notNull(), // test | live (from the key: sk_test_… / sk_live_…)
  // Currencies the account can take, as Paystack reported when it was connected (e.g. ["NGN"])
  currencies: text().array().notNull(),
  connectedBy: text().references(() => user.id, { onDelete: "set null" }),
  ...timestamps,
});

export const orders = pgTable(
  "orders",
  {
    id: text().primaryKey(), // ord_...
    workspaceId: text()
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    eventId: text()
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    ticketTypeId: text().references(() => ticketTypes.id, { onDelete: "set null" }),
    // Who is buying (they become a contact and a guest only once they have paid)
    email: text().notNull(),
    name: text().notNull(),
    phone: text(),
    company: text(),
    jobTitle: text(),
    channel: text(), // ?src= of the link the buyer came by; copied to the registration once paid
    // Money, in the smallest unit: what the ticket costs, the fee added for the guest (0 when absorbed), the total charged
    priceMinor: integer().notNull(),
    feeMinor: integer().notNull().default(0),
    amountMinor: integer().notNull(),
    currency: text().notNull(),
    provider: text().notNull().default("paystack"),
    // Our reference, sent to Paystack. Unguessable: the payment return page is reached with it.
    reference: text().notNull(),
    authorizationUrl: text(), // Paystack's checkout page, to continue an unfinished payment
    status: text().notNull().default("pending"),
    expiresAt: timestamp({ withTimezone: true, precision: 3 }).notNull(), // the place is held until then
    paidAt: timestamp({ withTimezone: true, precision: 3 }),
    providerTransactionId: text(),
    failureReason: text(),
    registrationId: text().references(() => registrations.id, { onDelete: "set null" }),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("orders_reference_idx").on(t.reference),
    index("orders_event_status_idx").on(t.eventId, t.status),
    index("orders_ticket_hold_idx").on(t.ticketTypeId, t.status, t.expiresAt),
  ],
);
