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
