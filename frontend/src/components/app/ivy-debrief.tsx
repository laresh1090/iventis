/**
 * The 60-second debrief (guide 27, D-79), on a past event's page: what
 * happened, read in a minute. Server components:
 *
 *   IvyDebrief       the numbers (GET /events/{id}/debrief): turnout against
 *                    the forecast, arrivals per 15 minutes, channels, the one
 *                    before, money, and buttons to tag who came and who didn't.
 *   DebriefChanges   "three changes for next time", written by AI and kept;
 *                    streamed in under Suspense so the numbers never wait.
 */
import { Suspense } from "react";
import type { WorkspaceContext } from "@iventis/backend/api";
import { can } from "@iventis/backend/auth/permissions";
import type { DebriefDto } from "@iventis/backend/schemas/ivy";
import { debriefWords, eventDebrief } from "@iventis/backend/services/ivy-debrief";
import { money } from "@/lib/event-format";
import { TagAction } from "./ivy-nudges";

type Ready = Extract<DebriefDto, { status: "ready" }>;
const n = (x: number) => x.toLocaleString("en-GB");

const VERDICT = {
  inside: { text: "Inside the forecast", className: "bg-brand-50 text-brand-700" },
  above: { text: "More than forecast", className: "bg-brand-50 text-brand-700" },
  below: { text: "Fewer than forecast", className: "bg-gold-100 text-gold-700" },
} as const;

export async function IvyDebrief({ ctx, eventId }: { ctx: WorkspaceContext; eventId: string }) {
  const d = await eventDebrief(ctx, eventId);
  if (d.status !== "ready") return null;
  const t = d.turnout;
  const canTag = can(ctx.workspace.roles, { contact: ["read", "write"] });
  const door = d.arrivals !== null;

  return (
    <section id="debrief" aria-labelledby="debrief-title" className="mt-6 scroll-mt-40 rounded-[28px] bg-white p-6 ring-1 ring-forest-900/10 sm:p-7">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="grid size-10 place-items-center rounded-2xl bg-forest-900 text-gold-400">
            <i className="fa-solid fa-stopwatch" />
          </span>
          <div>
            <h2 id="debrief-title" className="text-xl font-bold text-forest-900">
              The 60-second debrief
            </h2>
            <p className="text-sm text-ink-500">From your own records. Every number is worked out by Iventis.</p>
          </div>
        </div>
      </div>

      {/* Turnout */}
      <div className="mt-6 grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <Tile label="Came">
          {door ? (
            <>
              <Big>
                {n(t.came)}
                <span className="text-lg font-semibold text-ink-500"> of {n(t.registered)}</span>
              </Big>
              <Small>{t.showRate}% of those holding a place</Small>
            </>
          ) : (
            <>
              <Big>{n(t.registered)}</Big>
              <Small>signed up; nobody was checked in, so who came isn&apos;t known</Small>
            </>
          )}
        </Tile>
        <Tile label="Forecast at the start">
          {d.forecast ? (
            <>
              <Big>
                {n(d.forecast.low)}–{n(d.forecast.high)}
              </Big>
              <span className={`mt-2 inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${VERDICT[d.forecast.verdict].className}`}>{VERDICT[d.forecast.verdict].text}</span>
            </>
          ) : (
            <>
              <Big>—</Big>
              <Small>Needs 3 past events with check-ins</Small>
            </>
          )}
        </Tile>
        <Tile label={door ? "Didn't come" : "Cancelled"}>
          <Big>{n(door ? t.noShows : t.cancelled)}</Big>
          <Small>
            {door
              ? [t.walkIns ? `${n(t.walkIns)} walk-ins` : null, t.cancelled ? `${n(t.cancelled)} cancelled before` : null].filter(Boolean).join(" · ") || "No walk-ins or cancellations"
              : "before the event"}
          </Small>
        </Tile>
        <Tile label="Taken on your page">
          {d.money ? (
            <>
              <Big>{money(d.money.paidMinor, d.money.currency, false)}</Big>
              <Small>
                {n(d.money.paidTickets)} paid {d.money.paidTickets === 1 ? "ticket" : "tickets"}
                {d.money.refunded ? ` · ${n(d.money.refunded)} refunded` : ""}
                {d.money.refundFailed ? ` · ${n(d.money.refundFailed)} to refund by hand` : ""}
              </Small>
            </>
          ) : (
            <>
              <Big>—</Big>
              <Small>No payments on the event page</Small>
            </>
          )}
        </Tile>
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-[1.3fr_1fr] [&>*]:min-w-0">
        {d.arrivals ? <Arrivals a={d.arrivals} /> : <div className="hidden xl:block" />}
        <Channels d={d} door={door} />
      </div>

      {d.previous && (
        <p className="mt-5 text-sm text-ink-500">
          <i className="fa-regular fa-clock-rotate-left mr-2 text-ink-300" />
          Last time, at <a href={`/events/${d.previous.id}#debrief`} className="font-semibold text-forest-900 hover:text-brand-700">{d.previous.title}</a>, {n(d.previous.registered)} held a place
          {door ? ` and ${n(d.previous.came)} came (${d.previous.showRate}%)` : ""}.
        </p>
      )}

      {/* Follow up: tag who came and who didn't, ready for a thank-you or a "we missed you" */}
      {door && canTag && (
        <div className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-3 rounded-2xl bg-paper p-4">
          <p className="min-w-0 flex-1 basis-64 text-sm text-forest-900">
            <span className="font-semibold">Follow up.</span> Tag the people so your thank-you and &ldquo;we missed you&rdquo; reach the right ones.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <TagAction tone="light" action={{ label: `Tag ${n(t.came + t.walkIns)} who came`, eventId: d.eventId, group: "came", tag: d.tags.came, count: t.came + t.walkIns }} />
            {t.noShows > 0 && <TagAction tone="light" action={{ label: `Tag ${n(t.noShows)} who didn't come`, eventId: d.eventId, group: "no_show", tag: d.tags.noShow, count: t.noShows }} />}
          </div>
        </div>
      )}

      <Suspense fallback={<div aria-hidden="true" className="mt-6 h-[150px] animate-pulse rounded-3xl bg-gold-100/70" />}>
        <DebriefChanges ctx={ctx} d={d} />
      </Suspense>
    </section>
  );
}

function Tile({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="rounded-3xl bg-paper p-5">
      <p className="text-sm text-ink-500">{label}</p>
      {children}
    </div>
  );
}
const Big = ({ children }: { children: React.ReactNode }) => <p className="mt-2 font-display text-3xl font-bold text-forest-900">{children}</p>;
const Small = ({ children }: { children: React.ReactNode }) => <p className="mt-1 text-xs text-ink-500">{children}</p>;

/** Check-ins per 15 minutes: one series, so no legend; each bar's number on hover, the busiest stretch in words. */
function Arrivals({ a }: { a: NonNullable<Ready["arrivals"]> }) {
  const top = Math.max(1, ...a.slots.map((s) => s.count));
  const last = a.slots.length - 1;
  const late = a.medianLateMinutes > 0 ? `${a.medianLateMinutes} min after the start` : a.medianLateMinutes < 0 ? `${-a.medianLateMinutes} min before the start` : "right at the start";
  return (
    <div>
      <h3 className="font-semibold text-forest-900">When people arrived</h3>
      <p className="text-sm text-ink-500">
        Busiest {a.busiest.from}–{a.busiest.to}: {n(a.busiest.count)} check-ins in 10 minutes
        {a.scanners ? ` with ${a.scanners} on the door` : ""}. The typical guest came {late}.
      </p>
      <div className="mt-4 flex h-40 items-end gap-[2px] border-b border-ink-100" role="img" aria-label={`Check-ins per 15 minutes: ${a.slots.map((s) => `${s.label} ${s.count}`).join(", ")}`}>
        {a.slots.map((s, i) => (
          <div key={s.label} className="flex h-full flex-1 items-end" data-tip={`${i === 0 ? `Until ${a.slots[1]?.label ?? s.label}` : i === last ? `From ${s.label}` : `${s.label}–${a.slots[i + 1]!.label}`}: ${n(s.count)} check-ins`}>
            <div className="w-full rounded-t-[4px] bg-brand-500 transition hover:bg-brand-600" style={{ height: `${Math.max(s.count ? 3 : 0, (s.count / top) * 100)}%` }} />
          </div>
        ))}
      </div>
      <div className="mt-2 flex gap-[2px] text-[11px] text-ink-500">
        {a.slots.map((s, i) => (
          <span key={s.label} className="flex-1 text-center">
            {i % 2 === 0 ? s.label : ""}
          </span>
        ))}
      </div>
    </div>
  );
}

function Channels({ d, door }: { d: Ready; door: boolean }) {
  if (d.channels.length === 0) return null;
  return (
    <div>
      <h3 className="font-semibold text-forest-900">Where they came from</h3>
      <table className="mt-3 w-full text-left text-sm">
        <thead className="text-xs uppercase tracking-wider text-ink-500">
          <tr className="border-b border-ink-100">
            <th className="pb-2 font-medium">Channel</th>
            <th className="pb-2 text-right font-medium">Signed up</th>
            {door && <th className="pb-2 text-right font-medium">Came</th>}
          </tr>
        </thead>
        <tbody>
          {d.channels.map((c) => (
            <tr key={c.channel} className="border-b border-ink-100 last:border-0">
              <td className="py-2.5 font-medium text-forest-900">{c.label.charAt(0).toUpperCase() + c.label.slice(1)}</td>
              <td className="py-2.5 text-right tabular-nums text-forest-900">{n(c.signups)}</td>
              {door && (
                <td className="py-2.5 text-right tabular-nums text-forest-900">
                  {n(c.came)} <span className="text-ink-500">({c.showRate}%)</span>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** "Three changes for next time": the kept AI words, or new ones. Quietly absent when AI isn't set up. */
async function DebriefChanges({ ctx, d }: { ctx: WorkspaceContext; d: Ready }) {
  const words = await debriefWords({ workspaceId: ctx.workspace.id, userId: ctx.user.id }, d);
  if (words.status !== "ready") {
    if (words.reason !== "all_failed" && words.reason !== "over_budget") return null;
    return (
      <p className="mt-6 flex items-center gap-2 text-sm text-ink-500">
        <i className="fa-regular fa-pen-slash text-ink-300" />
        {words.message} The numbers above are complete without it.
      </p>
    );
  }
  return (
    <article className="mt-6 rounded-[24px] bg-gold-100 p-6 ring-1 ring-gold-300">
      <p className="text-xs font-semibold uppercase tracking-wider text-gold-700">
        <i className="fa-solid fa-sparkles mr-1.5" />
        Three changes for next time
      </p>
      <ol className="mt-3 grid gap-4 md:grid-cols-3">
        {words.changes.map((c, i) => (
          <li key={i} className="flex gap-3">
            <span className="grid size-7 shrink-0 place-items-center rounded-full bg-forest-900 text-xs font-bold text-gold-400">{i + 1}</span>
            <div>
              <p className="font-semibold leading-snug text-forest-900">{c.title}</p>
              <p className="mt-1 text-sm leading-relaxed text-forest-900/80">{c.detail}</p>
            </div>
          </li>
        ))}
      </ol>
      <p className="mt-4 text-xs text-ink-500">
        <i className="fa-regular fa-shield-check mr-1 text-brand-600" />
        Written by AI from the numbers above. Every number is checked against them.
      </p>
    </article>
  );
}
