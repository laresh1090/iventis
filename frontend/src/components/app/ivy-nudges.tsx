"use client";
/**
 * Ivy watches: the list of what Ivy noticed (GET /ivy/nudges, guide 27).
 * Each nudge has one action: a link, or "tag these people", which changes
 * nothing until the organiser confirms (POST /ivy/act). × hides a nudge
 * until what it's about clears up (POST /ivy/nudges/{id}/dismiss).
 *
 * The list arrives from the server component that renders it (dashboard or
 * event page); this part only handles the clicks.
 */
import Link from "next/link";
import { useState } from "react";
import type { IvyActResult, NudgeDto } from "@iventis/backend/schemas/ivy";
import { api, ApiError } from "@/lib/api";

const KIND_ICON: Record<NudgeDto["kind"], string> = {
  refund_by_hand: "fa-regular fa-money-bill-transfer",
  not_published: "fa-regular fa-file-pen",
  pace_behind: "fa-regular fa-chart-line-down",
  tickets_low: "fa-regular fa-ticket",
  doors_soon: "fa-regular fa-door-open",
  page_leaky: "fa-regular fa-browser",
  doubtful: "fa-regular fa-user-clock",
  debrief_ready: "fa-regular fa-clipboard-list-check",
  listing_drift: "fa-regular fa-puzzle-piece",
};

/** Above this score a nudge is marked as needing attention first. */
const URGENT = 80;

export function NudgeList({ nudges, canDismiss }: { nudges: NudgeDto[]; canDismiss: boolean }) {
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const shown = nudges.filter((n) => !hidden.has(n.id));
  async function dismiss(id: string) {
    setHidden((h) => new Set(h).add(id));
    try {
      await api(`/ivy/nudges/${id}/dismiss`, { method: "POST" });
    } catch {
      setHidden((h) => {
        const next = new Set(h);
        next.delete(id);
        return next;
      });
    }
  }
  if (shown.length === 0) {
    return (
      <p className="mt-4 flex items-center gap-2 rounded-2xl bg-paper px-4 py-3 text-sm text-ink-500">
        <i className="fa-regular fa-circle-check text-brand-600" />
        Nothing else needs you right now.
      </p>
    );
  }
  return (
    <ul className="mt-4 grid gap-3 lg:grid-cols-2">
      {shown.map((n) => (
        <li key={n.id} data-nudge={n.kind} className="relative flex gap-4 rounded-3xl bg-white p-5 ring-1 ring-forest-900/10">
          <span className={`grid size-10 shrink-0 place-items-center rounded-2xl ${n.score >= URGENT ? "bg-gold-100 text-gold-700" : "bg-brand-50 text-brand-700"}`}>
            <i className={KIND_ICON[n.kind]} />
          </span>
          <div className="min-w-0 flex-1 pr-6">
            <p className="font-semibold leading-snug text-forest-900">{n.title}</p>
            <p className="mt-1 text-sm leading-relaxed text-ink-500">{n.body}</p>
            <div className="mt-3">
              {n.action.kind === "open" ? (
                <Link href={n.action.href} className="inline-flex items-center gap-2 rounded-full bg-forest-900 px-4 py-2 text-xs font-semibold text-white transition hover:bg-forest-800">
                  {n.action.label}
                  <i className="fa-regular fa-arrow-right text-gold-400" />
                </Link>
              ) : (
                <TagAction action={n.action} />
              )}
            </div>
          </div>
          {canDismiss && (
            <button
              type="button"
              onClick={() => void dismiss(n.id)}
              aria-label={`Hide "${n.title}"`}
              data-tip="Hide until this changes"
              className="absolute right-3 top-3 grid size-8 place-items-center rounded-full text-ink-300 transition hover:bg-paper hover:text-ink-700"
            >
              <i className="fa-regular fa-xmark" />
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

/** Tag people: offer → confirm → done (with a link to them in Contacts). */
export function TagAction({
  action,
  tone = "dark",
}: {
  action: { label: string; eventId: string; group: string; tag: string; count: number };
  tone?: "dark" | "light";
}) {
  const [state, setState] = useState<{ step: "offer" | "confirm" | "working" | "done" | "failed"; result?: IvyActResult; message?: string }>({ step: "offer" });
  async function run() {
    setState({ step: "working" });
    try {
      const result = await api<IvyActResult>("/ivy/act", { method: "POST", body: { kind: "tag_people", eventId: action.eventId, group: action.group, tag: action.tag } });
      setState({ step: "done", result });
    } catch (err) {
      setState({ step: "failed", message: err instanceof ApiError ? err.message : "That didn't work. Please try again." });
    }
  }
  const solid =
    tone === "dark"
      ? "inline-flex items-center gap-2 rounded-full bg-forest-900 px-4 py-2 text-xs font-semibold text-white transition hover:bg-forest-800 disabled:opacity-50"
      : "inline-flex items-center gap-2 rounded-full bg-white px-4 py-2 text-xs font-semibold text-forest-900 ring-1 ring-forest-900/15 transition hover:ring-forest-900/40 disabled:opacity-50";
  if (state.step === "done") {
    return (
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-forest-900">
        <span>
          <i className="fa-solid fa-circle-check mr-1.5 text-brand-600" />
          Tagged {state.result!.updated} &ldquo;{state.result!.tag}&rdquo;
        </span>
        <Link href={state.result!.href} className="font-semibold text-brand-600 hover:text-brand-700">
          Open in Contacts
        </Link>
      </p>
    );
  }
  if (state.step === "confirm" || state.step === "working") {
    return (
      <div className="flex flex-nowrap items-center gap-2">
        <button type="button" onClick={() => void run()} disabled={state.step === "working"} className={solid}>
          <i className={`fa-regular fa-check ${tone === "dark" ? "text-gold-400" : "text-brand-600"}`} />
          {state.step === "working" ? "Tagging…" : `Tag ${action.count} as "${action.tag}"`}
        </button>
        <button type="button" onClick={() => setState({ step: "offer" })} disabled={state.step === "working"} className="whitespace-nowrap px-2 text-xs font-semibold text-ink-500 hover:text-forest-900">
          Cancel
        </button>
      </div>
    );
  }
  return (
    <div>
      <button type="button" onClick={() => setState({ step: "confirm" })} className={solid}>
        <i className={`fa-regular fa-tags ${tone === "dark" ? "text-gold-400" : "text-brand-600"}`} />
        {action.label}
      </button>
      {state.step === "failed" && <p className="mt-2 text-xs text-gold-700">{state.message}</p>}
    </div>
  );
}
