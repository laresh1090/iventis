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
