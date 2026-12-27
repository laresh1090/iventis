"use client";

import { useState } from "react";
import type { UnsubscribeStateDto } from "@iventis/backend/schemas/email";
import { api } from "@/lib/api";

export function UnsubscribeButtons({ token, initial }: { token: string; initial: UnsubscribeStateDto }) {
  const [state, setState] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(false);

  async function change(path: string) {
    setBusy(true);
    setProblem(false);
    try {
      setState(await api<UnsubscribeStateDto>(path, { method: "POST" }));
    } catch {
      setProblem(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div role="status" className="w-full max-w-md rounded-[28px] bg-white p-8 text-center ring-1 ring-forest-900/10">
      <span className={`mx-auto grid h-14 w-14 place-items-center rounded-full text-2xl ${state.unsubscribed ? "bg-paper text-ink-500" : "bg-brand-50 text-brand-600"}`}>
        <i className={`fa-regular ${state.unsubscribed ? "fa-envelope-circle-check" : "fa-envelope"}`} />
      </span>
      <h1 className="mt-4 font-display text-2xl font-bold text-forest-900">
        {state.unsubscribed ? "You're unsubscribed" : `Emails from ${state.workspaceName}`}
      </h1>
      <p className="mt-2 text-ink-500">
        {state.unsubscribed
          ? `${state.email} won't get reminders or news from ${state.workspaceName} any more. Tickets you book still arrive by email.`
          : `Stop reminders and news from ${state.workspaceName} to ${state.email}? Tickets you book will still arrive by email.`}
      </p>
      <div className="mt-6 flex flex-wrap justify-center gap-2">
        {state.unsubscribed ? (
          <button type="button" disabled={busy} onClick={() => change(`/email/unsubscribe/${token}/undo`)} className="rounded-full px-5 py-3 text-sm font-semibold text-forest-900 ring-1 ring-forest-900/15 hover:ring-forest-900/30 disabled:opacity-60">
            {busy ? "Saving…" : "Subscribe again"}
          </button>
        ) : (
          <button type="button" disabled={busy} onClick={() => change(`/email/unsubscribe/${token}`)} className="rounded-full bg-forest-900 px-5 py-3 text-sm font-semibold text-white hover:bg-forest-800 disabled:opacity-60">
            {busy ? "Saving…" : "Unsubscribe"}
          </button>
        )}
      </div>
      {problem && <p className="mt-4 text-sm text-[#B42318]">That didn&apos;t work. Please try again in a moment.</p>}
      <p className="mt-6 text-xs text-ink-300">Sent with Iventis</p>
    </div>
  );
}
