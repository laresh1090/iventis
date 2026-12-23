/**
 * Sending email. Every email goes through sendEmail(), which records it in
 * email_outbox and then hands it to the configured transport.
 */
import { randomUUID } from "node:crypto";
import { desc } from "drizzle-orm";
import { db } from "../db/client.ts";
import { emailOutbox } from "../db/schema/email.ts";
import { env } from "../env.ts";

/** pack_check: a warning to the Iventis team from the nightly checks (TEAM_ALERT_EMAIL), not to organisers. */
export type EmailKind = "magic_link" | "reset_password" | "invitation" | "ticket" | "refund" | "pack_check";

export type Email = {
  kind: EmailKind;
  to: string;
  subject: string;
  /** Plain-text body */
  text: string;
  /** The main button: label and link */
  action?: { label: string; url: string };
};

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** A simple branded HTML version of the email. Real templates arrive in Phase 3. */
function toHtml(email: Email): string {
  const paragraphs = email.text
    .split("\n\n")
    .map((p) => `<p style="margin:0 0 16px;line-height:1.6;color:#3d4a47">${escape(p).replace(/\n/g, "<br>")}</p>`)
    .join("");
  const button = email.action
    ? `<p style="margin:24px 0"><a href="${escape(email.action.url)}" style="display:inline-block;background:#06201F;color:#fff;text-decoration:none;font-weight:600;padding:14px 24px;border-radius:999px">${escape(email.action.label)}</a></p>`
    : "";
  return `<!doctype html><html><body style="margin:0;background:#F5F1E8;font-family:Arial,sans-serif"><div style="max-width:560px;margin:0 auto;padding:32px 24px"><p style="font-weight:700;font-size:20px;color:#06201F;margin:0 0 24px">iventis</p><div style="background:#fff;border-radius:24px;padding:32px">${paragraphs}${button}</div></div></body></html>`;
}

export async function sendEmail(email: Email): Promise<void> {
  const text = email.action ? `${email.text}\n\n${email.action.label}: ${email.action.url}` : email.text;
  const row = {
    id: randomUUID(),
    kind: email.kind,
    to: email.to.toLowerCase(),
    from: env.EMAIL_FROM,
    subject: email.subject,
    text,
    html: toHtml(email),
    actionUrl: email.action?.url ?? null,
    status: "queued",
  };
  await db.insert(emailOutbox).values(row);

  if (env.EMAIL_TRANSPORT === "outbox") {
    console.info(`[email:outbox] ${row.kind} → ${row.to}: ${row.subject}`);
    return;
  }
  // Real delivery (Resend) is added in Phase 3.
  throw new Error(`EMAIL_TRANSPORT "${env.EMAIL_TRANSPORT}" is not set up yet`);
}

/** Latest emails, newest first. Only used by the development outbox page. */
export async function listOutbox(limit = 50) {
  return db.select().from(emailOutbox).orderBy(desc(emailOutbox.createdAt)).limit(limit);
}
