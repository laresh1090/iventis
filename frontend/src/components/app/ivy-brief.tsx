/**
 * Ivy's written read of an event: a headline and two or three sentences an AI
 * wrote from the insight engine's numbers (GET /events/{id}/insights/brief,
 * backend/src/services/ivy-words.ts, guide 24).
 *
 * An async server component, streamed in under a Suspense boundary: the
 * cards below never wait for it. When AI isn't set up, is paused, or there's
 * too little to say, it renders nothing (the cards are complete without it).
 * When every key failed or the day's budget ran out, one quiet line says so.
 */
import { eventBrief } from "@iventis/backend/services/ivy-words";
import type { EventInsightsDto } from "@iventis/backend/schemas/insights";
import type { WorkspaceContext } from "@iventis/backend/api";

const FOCUS: Record<string, { label: string; anchor: string }> = {
  headcount: { label: "True headcount", anchor: "ivy-headcount" },
  pace: { label: "Pace check", anchor: "ivy-pace" },
  door: { label: "Door plan", anchor: "ivy-door" },
  radar: { label: "Guest radar", anchor: "ivy-radar" },
  tickets: { label: "Ticket coach", anchor: "ivy-tickets" },
  notes: { label: "Date notes", anchor: "ivy-notes" },
};

export async function IvyBrief({ ctx, eventId, insights }: { ctx: WorkspaceContext; eventId: string; insights: EventInsightsDto }) {
  const brief = await eventBrief(ctx, eventId, insights);
  if (brief.status !== "ready") {
    if (brief.reason !== "all_failed" && brief.reason !== "over_budget") return null;
    return (
      <p className="mt-4 flex items-center gap-2 text-sm text-ink-500">
        <i className="fa-regular fa-pen-slash text-ink-300" />
        {brief.message} The numbers below are complete without it.
      </p>
    );
  }
  const focus = FOCUS[brief.focus] ?? FOCUS.headcount!;
  return (
    <article className="relative mt-4 overflow-hidden rounded-[28px] bg-gold-100 p-6 ring-1 ring-gold-300 sm:p-7">
      <i aria-hidden="true" className="fa-solid fa-sparkles pointer-events-none absolute -right-3 -top-4 text-[110px] text-gold-300/50" />
      <div className="relative flex flex-wrap items-start gap-4">
        <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-forest-900 text-gold-400">
          <i className="fa-solid fa-sparkles" />
        </span>
        <div className="min-w-0 flex-1 basis-72">
          <p className="text-xs font-semibold uppercase tracking-wider text-gold-700">Ivy&apos;s read</p>
          <h3 className="mt-1 font-display text-2xl font-bold leading-tight text-forest-900">{brief.headline}</h3>
          <p className="mt-2 max-w-3xl leading-relaxed text-forest-900/85">{brief.body}</p>
          <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
            <a
              href={`#${focus.anchor}`}
              className="inline-flex items-center gap-2 rounded-full bg-forest-900 px-4 py-2 text-sm font-semibold text-white transition hover:bg-forest-800"
            >
              Open {focus.label}
              <i className="fa-solid fa-arrow-down text-xs" />
            </a>
            <p className="text-xs text-ink-500" data-tip="Iventis works out every number from your past events. AI only puts them into words, and any sentence with a number Iventis didn't work out is thrown away." tabIndex={0}>
              <i className="fa-regular fa-shield-check mr-1 text-brand-600" />
              Written by AI from the numbers below. Every number is checked against them.
            </p>
          </div>
        </div>
      </div>
    </article>
  );
}

export function IvyBriefLoading() {
  return <div aria-hidden="true" className="mt-4 h-[168px] animate-pulse rounded-[28px] bg-gold-100/70" />;
}
