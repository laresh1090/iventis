/**
 * /dev/outbox: development-only mailbox.
 * Shows the emails the app "sent" while EMAIL_TRANSPORT=outbox (magic links,
 * password resets, invitations), so you can click them without a real inbox.
 *
 * Safety: it answers 404 unless EMAIL_TRANSPORT is "outbox" AND APP_URL points
 * at this computer (localhost), because these emails contain login links.
 */
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { listOutbox } from "@iventis/backend/email";
import { env } from "@iventis/backend/env";

export const metadata: Metadata = {
  title: { absolute: "Dev outbox · Iventis" },
  robots: { index: false, follow: false },
};

const isLocal = () => ["localhost", "127.0.0.1", "[::1]"].includes(new URL(env.APP_URL).hostname);

export default function DevOutboxPage() {
  return (
    <main className="min-h-screen bg-paper px-5 py-10">
      <div className="mx-auto max-w-3xl">
        <p className="text-sm font-semibold text-brand-600">Development only</p>
        <h1 className="mt-1 font-display text-3xl font-bold text-forest-900">Outbox</h1>
        <p className="mt-2 text-ink-500">
          Emails are saved here instead of being sent. Newest first; refresh to see new ones.
        </p>
        <Suspense fallback={<p className="mt-8 text-ink-500">Loading…</p>}>
          <Emails />
        </Suspense>
      </div>
    </main>
  );
}

async function Emails() {
  await connection();
  if (env.EMAIL_TRANSPORT !== "outbox" || !isLocal()) notFound();
  const emails = await listOutbox(50);
  if (emails.length === 0) {
    return <p className="mt-8 rounded-2xl bg-white p-6 text-ink-500 ring-1 ring-forest-900/10">No emails yet.</p>;
  }
  return (
    <ul className="mt-8 space-y-4">
      {emails.map((e) => (
        <li key={e.id} className="rounded-2xl bg-white p-5 ring-1 ring-forest-900/10">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-500">
            <span className="rounded-full bg-brand-50 px-2.5 py-1 font-semibold text-brand-700">{e.kind.replaceAll("_", " ")}</span>
            <time dateTime={e.createdAt.toISOString()}>{e.createdAt.toLocaleString("en-GB")}</time>
          </div>
          <p className="mt-3 font-semibold text-forest-900">{e.subject}</p>
          <p className="text-sm text-ink-500">To: {e.to}</p>
          <p className="text-sm text-ink-500">
            From: {e.from}
            {e.status === "skipped" ? ` · not sent (${e.skipReason})` : ""}
          </p>
          <p className="mt-3 whitespace-pre-line text-sm text-ink-700 [overflow-wrap:anywhere]">{e.text}</p>
          {e.actionUrl ? (
            <a href={e.actionUrl} className="mt-4 inline-flex items-center gap-2 rounded-full bg-forest-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-forest-800">
              Open link <i className="fa-regular fa-arrow-right text-xs" />
            </a>
          ) : null}
        </li>
      ))}
    </ul>
  );
}
