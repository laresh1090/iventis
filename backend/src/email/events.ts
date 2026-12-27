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
