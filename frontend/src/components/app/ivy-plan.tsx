"use client";

/**
 * Plan with Ivy: the card at the top of a new event's builder. The organiser
 * describes the event in their own words; POST /ivy/plan returns a checked
 * draft of the builder's fields, shown here first. "Apply" hands the fields to
 * the builder, which saves them through the ordinary event endpoints and
 * reopens with them filled in. Nothing is saved before that click.
 */
import { useState } from "react";
import { CURRENCIES, type EventFieldsInput } from "@iventis/backend/schemas/event";
import type { EventPlanResult } from "@iventis/backend/schemas/ivy";
import { api, ApiError } from "@/lib/api";

const EXAMPLE =
  "Lagos Design Meetup #4 on Friday 15 January, 6pm to 9pm at CcHub, Yaba. Free. Two short talks on research ops, then networking. For designers and researchers.";

/** "Fri 15 Jan 2027, 18:00–21:00" from the draft's local times. */
function when(f: EventFieldsInput): string {
  if (!f.startsLocal) return "No date yet";
  const d = new Date(`${f.startsLocal.slice(0, 10)}T12:00:00Z`);
  const day = d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  const start = f.startsLocal.slice(11, 16);
  return `${day}${start !== "00:00" ? `, ${start}` : ""}${f.endsLocal ? `–${f.endsLocal.slice(11, 16)}` : ""}`;
}

function price(minor: number, currency: string): string {
  if (minor === 0) return "Free";
  const symbol = CURRENCIES[currency as keyof typeof CURRENCIES] ?? `${currency} `;
  return `${symbol}${(minor / 100).toLocaleString("en-NG")}`;
}

export function PlanWithIvy({ onApply }: { onApply: (fields: EventFieldsInput) => Promise<string | null> }) {
  const [brief, setBrief] = useState("");
  const [state, setState] = useState<"idle" | "drafting" | "applying">("idle");
  const [plan, setPlan] = useState<EventPlanResult | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [closed, setClosed] = useState(false);

  async function draft() {
    if (brief.trim().length < 20 || state !== "idle") return;
    setState("drafting");
    setProblem(null);
    try {
      setPlan(await api<EventPlanResult>("/ivy/plan", { method: "POST", body: { brief } }));
    } catch (err) {
      setProblem(err instanceof ApiError ? err.message : "Ivy couldn't draft this just now. Please try again.");
    } finally {
      setState("idle");
    }
  }

  async function apply() {
    if (!plan) return;
    setState("applying");
    setProblem(null);
    const failed = await onApply(plan.fields);
    if (failed) {
      setProblem(failed);
      setState("idle");
    }
    // On success the builder reopens with the event filled in.
  }

  if (closed) return null;
  const f = plan?.fields;
  const currency = f?.currency ?? "NGN";

  return (
    <section
      id="plan-with-ivy"
      aria-label="Plan with Ivy"
      // Typing the brief isn't editing the event: keep these keystrokes from the builder's
      // form, which saves a draft on every input and change event it hears.
      onInput={(e) => e.stopPropagation()}
      onChange={(e) => e.stopPropagation()}
      className="rounded-[28px] bg-gradient-to-br from-gold-100 to-white p-6 ring-1 ring-gold-300 sm:p-8">
      <div className="flex items-start gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-forest-900 text-gold-400">
          <i className="fa-solid fa-sparkles" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-xl font-bold text-forest-900">Plan with Ivy</h2>
          <p className="text-sm text-ink-500">Describe the event in your own words. Ivy drafts it from what you write and from your past events, and never guesses a price, a date or a number of places.</p>
        </div>
        <button type="button" onClick={() => setClosed(true)} aria-label="Hide Plan with Ivy" className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-ink-500 hover:bg-white">
          <i className="fa-regular fa-xmark" />
        </button>
      </div>

      {!plan ? (
        // No <form> here: this card sits inside the builder's form, and a form inside a form
        // would submit the builder (its submit is "Publish & sync").
        <div className="mt-5">
          <label htmlFor="ivy-brief" className="sr-only">
            Your event, in your own words
          </label>
          <textarea
            id="ivy-brief"
            value={brief}
            onChange={(e) => setBrief(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
                e.preventDefault();
                void draft();
              }
            }}
            rows={4}
            maxLength={3000}
            placeholder={EXAMPLE}
            className="block w-full resize-y rounded-xl border border-gold-300 bg-white px-4 py-3 text-forest-900 outline-none placeholder:text-ink-300 focus:border-gold-500 focus:ring-4 focus:ring-gold-400/20"
          />
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <button type="button" onClick={() => void draft()} disabled={state !== "idle" || brief.trim().length < 20} className="inline-flex items-center gap-2 rounded-full bg-forest-900 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-forest-800 disabled:opacity-50">
              <i className={`fa-solid fa-sparkles text-gold-400 ${state === "drafting" ? "animate-pulse" : ""}`} />
              {state === "drafting" ? "Ivy is drafting…" : "Draft my event"}
            </button>
            <p className="text-xs text-ink-500">What, when, where, for whom, and the price if you know it. Ctrl+Enter drafts it.</p>
          </div>
        </div>
      ) : (
        <div className="mt-5 space-y-4">
          <div className="rounded-2xl bg-white p-5 ring-1 ring-forest-900/10">
            <p className="font-display text-xl font-bold leading-tight text-forest-900">{f!.title}</p>
            {f!.summary && <p className="mt-1 text-sm text-ink-500">{f!.summary}</p>}
            <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wide text-ink-500">When</dt>
                <dd className="text-forest-900">{when(f!)}</dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wide text-ink-500">Where</dt>
                <dd className="text-forest-900">{f!.format === "online" ? "Online" : [f!.venueName, f!.city].filter(Boolean).join(", ") || "Not decided"}</dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wide text-ink-500">Tickets</dt>
                <dd className="text-forest-900">
                  {f!.tickets?.length
                    ? f!.tickets.map((t) => `${t.name} · ${price(t.priceMinor, currency)}${t.capacity ? ` · ${t.capacity} places` : ""}`).join("; ")
                    : "Not decided"}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wide text-ink-500">Agenda</dt>
                <dd className="text-forest-900">
                  {f!.agenda?.length ? (
                    <ol className="space-y-0.5">
                      {f!.agenda.map((a, i) => (
                        <li key={i}>
                          <span className="tabular-nums text-ink-500">{a.time}</span> {a.title}
                        </li>
                      ))}
                    </ol>
                  ) : (
                    "None yet"
                  )}
                </dd>
              </div>
            </dl>
          </div>
          {plan.notes.length > 0 && (
            <div className="rounded-2xl bg-white/70 p-4 text-sm ring-1 ring-gold-300">
              <p className="font-semibold text-forest-900">Ivy&rsquo;s notes</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-5 text-forest-900/85">
                {plan.notes.map((n, i) => (
                  <li key={i}>{n}</li>
                ))}
              </ul>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => void apply()} disabled={state !== "idle"} className="inline-flex items-center gap-2 rounded-full bg-forest-900 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-forest-800 disabled:opacity-50">
              <i className="fa-regular fa-check text-gold-400" />
              {state === "applying" ? "Filling in…" : "Use this draft"}
            </button>
            <button type="button" onClick={() => setPlan(null)} disabled={state !== "idle"} className="inline-flex items-center gap-2 rounded-full bg-white px-5 py-2.5 text-sm font-semibold text-forest-900 ring-1 ring-forest-900/10 hover:ring-forest-900/30 disabled:opacity-50">
              <i className="fa-regular fa-pen" />
              Change my brief
            </button>
            <p className="text-xs text-ink-500">
              From your brief{plan.basis.pastEvents > 0 ? ` and ${plan.basis.pastEvents} past event${plan.basis.pastEvents === 1 ? "" : "s"}` : ""} · {plan.allowance.left} of {plan.allowance.limit} Ivy requests left this month
            </p>
          </div>
        </div>
      )}
      {problem && (
        <p className="mt-3 flex gap-2 rounded-xl bg-white px-4 py-3 text-sm text-forest-900 ring-1 ring-gold-300">
          <i className="fa-regular fa-circle-exclamation mt-0.5 text-gold-700" />
          {problem}
        </p>
      )}
    </section>
  );
}
