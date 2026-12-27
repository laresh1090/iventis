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
