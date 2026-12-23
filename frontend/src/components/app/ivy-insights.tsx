/**
 * "Ivy's read" on the event page: the insight engine's numbers for this event
 * (backend/src/insights, guide 23). Server-rendered from GET /events/{id}/insights'
 * service; no AI is involved, so it costs nothing and is always on. The written
 * read above the cards (ivy-brief.tsx, guide 24) is the only part AI writes,
 * passed in as `brief`.
 *
 * Every card shows where its numbers come from ("Based on your last 6 events")
 * in a <details> the organiser can open. When the history is too thin, the
 * card says how many more events it needs instead of guessing.
 */
import Link from "next/link";
import type { ReactNode } from "react";
import { GUEST_SOURCES } from "@iventis/backend/schemas/guest";
import type { EventInsightsDto } from "@iventis/backend/schemas/insights";
import { money } from "@/lib/event-format";
import { platformMark } from "@/lib/platforms";
import { Tooltip } from "@/components/ui/Tooltip";

type Props = { insights: EventInsightsDto; eventId: string; currency: string; timezone: string };
type Basis = { events: { id: string; title: string; startsAt: string; guests?: number; came?: number; atThisPoint?: number; final?: number }[]; guests?: number };

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

/** "Your page", "Eventbrite", "Added by you"… for a channel id. */
export function channelName(id: string): string {
  return (GUEST_SOURCES as Record<string, string>)[id] ?? platformMark(id).name;
}

/** The same name for the middle of a sentence ("from your page", "from Eventbrite"). */
export function channelPhrase(id: string): string {
  const inSentence: Record<string, string> = { page: "your page", manual: "people you added", import: "your imports", own_form: "your own form" };
  return inSentence[id] ?? channelName(id);
}

/** Each card's anchor, so Ivy's read can point at the one to open first. */
const CARD_ID: Record<string, string> = {
  "True headcount": "ivy-headcount",
  "Pace check": "ivy-pace",
  "Door plan": "ivy-door",
  "Guest radar": "ivy-radar",
  "Ticket coach": "ivy-tickets",
};

function Card({ title, icon, children, dark = false }: { title: string; icon: string; children: ReactNode; dark?: boolean }) {
  return (
    <article id={CARD_ID[title]} className={`flex scroll-mt-40 flex-col rounded-[28px] p-6 sm:p-7 ${dark ? "bg-forest-900 text-white" : "bg-white ring-1 ring-forest-900/10"}`}>
      <h3 className={`flex items-center gap-2 text-sm font-semibold ${dark ? "text-white/70" : "text-ink-500"}`}>
        <i className={`fa-regular ${icon} ${dark ? "text-gold-400" : "text-brand-600"}`} />
        {title}
      </h3>
      {children}
    </article>
  );
}

/** The card's text when there isn't enough history yet, or the insight doesn't apply. */
function Waiting({ state, what }: { state: { status: string; have?: number; need?: number; reason: string }; what: string }) {
  const more = state.status === "not_enough" && state.need !== undefined && state.have !== undefined ? state.need - state.have : 0;
  return (
    <div className="mt-4 flex-1 rounded-2xl bg-paper p-4 text-sm text-ink-500">
      {state.status === "not_enough" ? (
        <>
          <p className="font-semibold text-forest-900">
            After {plural(more, "more event")}, Ivy can {what}.
          </p>
          <p className="mt-1">
            {state.reason}
          </p>
        </>
      ) : (
        <p>
          {state.reason}
        </p>
      )}
    </div>
  );
}

/** "Based on your last 6 events (1,218 guests)", opening to the list. */
function Receipts({ basis, dark = false, label }: { basis: Basis; dark?: boolean; label?: string }) {
  const date = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" });
  return (
    <details className={`group mt-5 border-t pt-3 text-xs ${dark ? "border-white/10 text-white/60" : "border-forest-900/10 text-ink-500"}`}>
      <summary className="flex cursor-pointer list-none items-center gap-1.5 font-semibold">
        <i className="fa-regular fa-receipt" />
        {label ?? `Based on your last ${plural(basis.events.length, "event")}${basis.guests ? ` (${plural(basis.guests, "guest")})` : ""}`}
        <i className="fa-regular fa-chevron-down ml-auto text-[10px] transition group-open:rotate-180" />
      </summary>
      <ul className="mt-3 space-y-1.5">
        {basis.events.map((e) => (
          <li key={e.id} className="flex justify-between gap-3">
            <span className="min-w-0 truncate">
              {e.title} · {date.format(new Date(e.startsAt))}
            </span>
            <span className={`shrink-0 font-semibold ${dark ? "text-white" : "text-forest-900"}`}>
              {e.atThisPoint !== undefined ? `${e.atThisPoint} then · ${e.final} final` : `${e.came} of ${e.guests} came`}
            </span>
          </li>
        ))}
      </ul>
    </details>
  );
}

function Headcount({ h }: { h: EventInsightsDto["headcount"] }) {
  if (h.status !== "ready") return <Card title="True headcount" icon="fa-people-group"><Waiting state={h} what="forecast how many people will actually come" /></Card>;
  const missed = h.lastEvent ? Math.round(100 - h.lastEvent.showRate) : null;
  return (
    <Card title="True headcount" icon="fa-people-group" dark>
      <p className="mt-4 font-display text-5xl font-bold">
        {h.low === h.high ? h.expected : `${h.low}–${h.high}`}
      </p>
      <p className="mt-1 text-sm text-white/70">
        of your {plural(h.registered, "sign-up")} will likely walk in (about {h.expected}).
      </p>
      <p className="mt-4 inline-flex w-fit items-center gap-2 rounded-full bg-gold-400 px-3 py-1.5 text-sm font-bold text-forest-950">
        <i className="fa-regular fa-utensils" />
        Plan food and seats for {h.planFor}, not {h.registered}
      </p>
      {h.lastEvent && missed !== null && (
        <p className="mt-4 text-sm text-white/70">
          At {h.lastEvent.title}, {missed}% of sign-ups didn&apos;t come.
        </p>
      )}
      {h.segments.length > 1 && (
        <ul className="mt-3 space-y-1 text-xs text-white/60">
          {h.segments.map((s) => (
            <li key={s.segment} className="flex justify-between gap-3">
              <span>{s.label}</span>
              <span className="shrink-0 font-semibold text-white">
                {s.guests} · {Math.round(s.showRate)}% come
              </span>
            </li>
          ))}
        </ul>
      )}
      <Receipts basis={h.basis} dark />
    </Card>
  );
}

const VERDICT = {
  behind: { label: "Behind", className: "bg-[#FDECEC] text-[#B42318]" },
  on_track: { label: "On track", className: "bg-brand-50 text-brand-700" },
  ahead: { label: "Ahead", className: "bg-brand-500 text-white" },
} as const;

const DIFFERENCE = { price: "entry price", day: "day", time: "start time" } as const;

function Pace({ p }: { p: EventInsightsDto["pace"] }) {
  if (p.status === "too_early") return <Card title="Pace check" icon="fa-gauge-high"><Waiting state={{ status: "too_early", reason: p.reason }} what="" /></Card>;
  if (p.status !== "ready") return <Card title="Pace check" icon="fa-gauge-high"><Waiting state={p} what="compare your sign-ups with past events" /></Card>;
  const v = VERDICT[p.verdict];
  const full = p.capacity !== null && p.projected >= p.capacity;
  const sign = p.compared.changePct > 0 ? "+" : "";
  return (
    <Card title="Pace check" icon="fa-gauge-high">
      <div className="mt-4 flex items-center gap-3">
        <span className={`rounded-full px-3 py-1 text-xs font-bold ${v.className}`}>{v.label}</span>
        <span className="text-sm text-ink-500">
          {plural(p.signups, "sign-up")}, {plural(p.daysLeft, "day")} to go
        </span>
      </div>
      <p className="mt-4 text-sm text-forest-900">
        {p.compared.title} had <b>{p.compared.atThisPoint}</b> at this point ({sign}
        {Math.round(p.compared.changePct)}%) and finished on <b>{p.compared.final}</b>.
      </p>
      <p className="mt-3 font-display text-3xl font-bold text-forest-900">
        {full ? "Full" : p.projectedLow === p.projectedHigh ? `≈ ${p.projected}` : `${p.projectedLow}–${p.projectedHigh}`}
      </p>
      <p className="text-sm text-ink-500">
        {full ? `at this pace all ${p.capacity} places go` : `sign-ups by the day, at this pace${p.capacity ? ` (of ${p.capacity} places)` : ""}`}
      </p>
      {p.page && (
        <p className="mt-4 rounded-2xl bg-paper px-4 py-3 text-sm text-ink-700">
          Your page: {p.page.visits.toLocaleString("en-US")} visits, <b className="text-forest-900">{p.page.rate}%</b> signed up
          {p.page.comparedRate !== null && <> (last time {p.page.comparedRate}%)</>}.
        </p>
      )}
      {p.differences.length > 0 && (
        <p className="mt-3 text-xs text-ink-500">
          Different from {p.compared.title}:{" "}
          {p.differences.map((d) => `${DIFFERENCE[d.what]} ${d.now} (was ${d.then})`).join(", ")}.
        </p>
      )}
      <Receipts basis={p.basis} label={`Compared with ${plural(p.basis.events.length, "past event")} at ${plural(p.daysLeft, "day")} out`} />
    </Card>
  );
}

function Door({ d }: { d: EventInsightsDto["door"] }) {
  if (d.status !== "ready") return <Card title="Door plan" icon="fa-door-open"><Waiting state={d} what="plan your door from past arrival times" /></Card>;
  const most = Math.max(1, ...d.slots.map((s) => s.arrivals));
  const late = d.medianLateMinutes;
  return (
    <Card title="Door plan" icon="fa-door-open">
      <p className="mt-4 font-display text-3xl font-bold text-forest-900">
        {d.rush.from}–{d.rush.to}
      </p>
      <p className="text-sm text-ink-500">
        {d.rush.share}% of guests arrive in this stretch
      </p>
      {/* Expected arrivals per 10 minutes: one series, so no legend; the table below is its text view. */}
      <div className="mt-4 flex h-24 items-end gap-[2px]" role="img" aria-label={`Expected arrivals every 10 minutes, busiest between ${d.rush.from} and ${d.rush.to}`}>
        {d.slots.map((s) => (
          <button key={s.minutes} type="button" data-tip={`${s.at} · ${plural(s.arrivals, "arrival")} · ${plural(s.staff, "person", "people")} on the door`} className="group flex h-full flex-1 items-end">
            <span className="w-full rounded-t-[4px] bg-brand-500 transition group-hover:bg-brand-700" style={{ height: `${Math.max(2, (s.arrivals / most) * 100)}%` }} />
          </button>
        ))}
      </div>
      <div className="mt-1 flex justify-between text-[11px] text-ink-500">
        <span>{d.slots[0]?.at}</span>
        <span>{d.slots.at(-1)?.at}</span>
      </div>
      <p className="mt-4 text-sm text-forest-900">
        {d.peakStaff > 1 ? (
          <>
            Put <b>{d.peakStaff} people</b> on the door{d.oneEnoughFrom ? <> until {d.oneEnoughFrom}, then 1 is enough</> : null}.
          </>
        ) : (
          <>One person can run the door for about {d.expectedArrivals} arrivals.</>
        )}
      </p>
      {d.startFirstTalkAt && (
        <p className="mt-2 text-sm text-forest-900">
          Guests are usually {late} minutes late: start the first talk at <b>{d.startFirstTalkAt}</b>.
        </p>
      )}
      <p className="mt-2 text-xs text-ink-500">
        {d.assumed ? "Assumes one person checks in 4 guests a minute (no door record yet)." : `Your door has checked in up to ${d.perMinute} guests a minute per person.`}
      </p>
      <details className="group mt-3 text-xs text-ink-500">
        <summary className="cursor-pointer list-none font-semibold">
          <i className="fa-regular fa-table mr-1.5" />
          Arrivals as a table
        </summary>
        <table className="mt-2 w-full text-left">
          <thead>
            <tr className="text-ink-500">
              <th className="py-1 font-medium">From</th>
              <th className="py-1 font-medium">Arrivals</th>
              <th className="py-1 font-medium">On the door</th>
            </tr>
          </thead>
          <tbody>
            {d.slots.map((s) => (
              <tr key={s.minutes} className="text-forest-900">
                <td className="py-0.5">{s.at}</td>
                <td className="py-0.5">{s.arrivals}</td>
                <td className="py-0.5">{s.staff}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
      <Receipts basis={{ ...d.basis, guests: d.basis.arrivals }} label={`Based on ${plural(d.basis.arrivals, "check-in")} at your last ${plural(d.basis.events.length, "event")}`} />
    </Card>
  );
}

type Group = { count: number; people: { contactId: string; name: string; email: string; came: number; signedUp: number }[] };

function RadarGroup({ title, hint, group }: { title: string; hint: string; group: Group }) {
  return (
    <details className="group rounded-2xl bg-paper p-4">
      <summary className="flex cursor-pointer list-none items-start gap-3">
        <span className="font-display text-2xl font-bold text-forest-900">{group.count}</span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold text-forest-900">{title}</span>
          <span className="block text-xs text-ink-500">{hint}</span>
        </span>
        {group.count > 0 && <i className="fa-regular fa-chevron-down mt-1 text-[10px] text-ink-500 transition group-open:rotate-180" />}
      </summary>
      {group.count > 0 && (
        <ul className="mt-3 space-y-1.5 text-xs">
          {group.people.map((p) => (
            <li key={p.contactId} className="flex justify-between gap-3">
              <Link href={`/contacts?q=${encodeURIComponent(p.email)}`} className="min-w-0 truncate font-medium text-forest-900 hover:text-brand-600">
                {p.name}
              </Link>
              <span className="shrink-0 text-ink-500">
                came {p.came} of {p.signedUp}
              </span>
            </li>
          ))}
          {group.count > group.people.length && <li className="text-ink-500">and {group.count - group.people.length} more</li>}
        </ul>
      )}
    </details>
  );
}

function Radar({ r }: { r: EventInsightsDto["radar"] }) {
  if (r === null) return null;
  if (r.status !== "ready") return <Card title="Guest radar" icon="fa-radar"><Waiting state={r} what="find your regulars to invite" /></Card>;
  return (
    <Card title="Guest radar" icon="fa-radar">
      <p className="mt-1 text-xs text-ink-500">From your contacts, across your last {plural(r.events, "event")} with check-ins.</p>
      <div className="mt-4 grid items-start gap-3 sm:grid-cols-2">
        <RadarGroup title="Regulars not signed up yet" hint="Came to 2 or more of your events" group={r.regulars} />
        {r.quiet && <RadarGroup title="Regulars gone quiet" hint="Missed your last 3 events" group={r.quiet} />}
        {r.similar && <RadarGroup title="Came to one like this" hint="One event of the same kind" group={r.similar} />}
        <RadarGroup title="May not come" hint="Signed up before and never came: send a “still coming?” note" group={r.doubtful} />
      </div>
    </Card>
  );
}

function Tickets({ t, currency }: { t: EventInsightsDto["tickets"]; currency: string }) {
  const date = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long" });
  // Ivy only tells the organiser to push sales on payday when their own sales rise then (or when there's no record yet).
  const payday = !t.payday ? "unknown" : t.payday.lift >= 1.2 ? "lifts" : "flat";
  const empty = t.findings.length === 0 && t.fees.length === 0 && !t.payday && !t.nextPayday;
  return (
    <Card title="Ticket coach" icon="fa-ticket">
      {empty && <p className="mt-4 text-sm text-ink-500">Nothing to flag on your ticket sales yet.</p>}
      {t.findings.length > 0 && (
        <ul className="mt-4 space-y-3">
          {t.findings.map((f) => (
            <li key={`${f.eventId}-${f.tier}`} className="flex gap-3 text-sm">
              <i className={`fa-regular mt-0.5 ${f.kind === "sold_fast" ? "fa-bolt text-gold-500" : "fa-hourglass-half text-ink-500"}`} />
              <span className="text-forest-900">
                {f.kind === "sold_fast" ? (
                  <>
                    <b>{f.tier}</b> ({money(f.priceMinor, f.currency)}) {f.thisEvent ? "here" : `at ${f.eventTitle}`} sold all {f.capacity} places in {plural(f.hours ?? 0, "hour")}. Demand was there for a higher price or more places.
                  </>
                ) : (
                  <>
                    <b>{f.tier}</b> ({money(f.priceMinor, f.currency)}) at {f.eventTitle} sold {f.sold} of {f.capacity}. Too dear, or one tier too many.
                  </>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
      {t.fees.length > 0 && (
        <div className="mt-5">
          <p className="text-xs font-semibold text-ink-500">Paystack&apos;s fee on this event&apos;s tickets</p>
          <ul className="mt-2 space-y-1.5 text-sm">
            {t.fees.map((f) => (
              <li key={f.tier} className="flex justify-between gap-3">
                <span className="text-forest-900">{f.tier} · {money(f.priceMinor, currency)}</span>
                <span className="shrink-0 text-ink-500">
                  {f.whoPays === "guest" ? `guest pays ${money(f.guestPaysMinor, currency)}` : `you get ${money(f.organiserGetsMinor, currency)}`}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {(t.payday || t.nextPayday) && (
        <p className="mt-5 rounded-2xl bg-gold-100 px-4 py-3 text-sm text-forest-900">
          <i className="fa-regular fa-calendar-star mr-1.5 text-gold-500" />
          {payday === "lifts" && `${t.payday!.share}% of your paid tickets sold between the 25th and the 3rd, ${t.payday!.lift}× an even spread. `}
          {payday === "flat" && `Payday makes little difference to your sales: ${t.payday!.share}% of paid tickets sold between the 25th and the 3rd (${t.payday!.lift}× an even spread).`}
          {payday === "unknown" && "Salaries in Nigeria usually land around the 25th. "}
          {payday !== "flat" && t.nextPayday && <>Push sales from {date.format(new Date(`${t.nextPayday}T12:00:00Z`))}.</>}
        </p>
      )}
    </Card>
  );
}

const NOTE_ICON: Record<string, string> = {
  holiday: "fa-flag",
  long_weekend: "fa-suitcase-rolling",
  rainy_season: "fa-cloud-showers-heavy",
  payday: "fa-money-bill-wave",
  december: "fa-sparkles",
  friday_traffic: "fa-car",
};

export function IvyInsights({ insights: i, currency, brief }: Props & { brief?: ReactNode }) {
  return (
    <section id="ivy" className="mt-6 scroll-mt-40">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-xl font-bold text-forest-900">
            <i className="fa-solid fa-sparkles text-gold-500" />
            Ivy&apos;s read on this event
          </h2>
          <p className="text-sm text-ink-500">
            Worked out from your own past events, not guessed. Open “Based on…” under any number to check it.
          </p>
        </div>
      </div>
      {brief}
      {i.notes.length > 0 && (
        <ul id="ivy-notes" className="mt-4 flex scroll-mt-40 flex-wrap gap-2">
          {i.notes.map((n) => (
            <li key={n.kind} data-tip={n.detail} tabIndex={0} className="inline-flex items-center gap-2 rounded-full bg-white px-3.5 py-2 text-xs font-semibold text-forest-900 ring-1 ring-forest-900/10">
              <i className={`fa-regular ${NOTE_ICON[n.kind] ?? "fa-circle-info"} text-gold-500`} />
              {n.title}
            </li>
          ))}
        </ul>
      )}
      <div className="mt-4 grid gap-6 lg:grid-cols-3">
        <Headcount h={i.headcount} />
        <Pace p={i.pace} />
        <Door d={i.door} />
      </div>
      <div className={`mt-6 grid gap-6 ${i.radar ? "lg:grid-cols-[1.4fr_1fr]" : ""}`}>
        <Radar r={i.radar} />
        <Tickets t={i.tickets} currency={currency} />
      </div>
      <Tooltip />
    </section>
  );
}
