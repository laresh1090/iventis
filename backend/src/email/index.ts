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
