import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { can as roleCan } from "@iventis/backend/auth/permissions";
import { DASHBOARD_RANGES, type ActivityItem, type DashboardDto, type DashboardRange } from "@iventis/backend/schemas/dashboard";
import type { EventDto, EventSummaryDto } from "@iventis/backend/schemas/event";
import { GUEST_SOURCES, type GuestSource } from "@iventis/backend/schemas/guest";
import { dashboard } from "@iventis/backend/services/dashboard";
import { Countdown } from "@/components/app/countdown";
import { IvyWatching, IvyWatchingLoading } from "@/components/app/ivy-watching";
import { initials } from "@/components/app/people-ui";
import { Tooltip } from "@/components/ui/Tooltip";
import { coverImage } from "@/lib/covers";
import { money, placeLine, whenLine } from "@/lib/event-format";
import { requireWorkspace } from "@/lib/workspace";
import { getById as getWorkspace } from "@iventis/backend/services/workspaces";

export const metadata: Metadata = {
  title: { absolute: "Dashboard · Iventis" },
};

type Props = { searchParams: Promise<{ range?: string | string[] }> };

export default function DashboardPage({ searchParams }: Props) {
  return (
    <>
      <Suspense fallback={<Loading />}>
        <LiveDashboard searchParams={searchParams} />
      </Suspense>
      {/* shared chart tooltip */}
      <Tooltip />
    </>
  );
}

/** Loads the numbers for the chosen range (request time). */
async function LiveDashboard({ searchParams }: Props) {
  const [{ range: raw }, ctx] = await Promise.all([searchParams, requireWorkspace()]);
  const asked = Number(Array.isArray(raw) ? raw[0] : raw);
  const range: DashboardRange = (DASHBOARD_RANGES as readonly number[]).includes(asked) ? (asked as DashboardRange) : 14;
  const [data, workspace] = await Promise.all([dashboard(ctx, range), getWorkspace(ctx.workspace.id)]);
  const firstName = ctx.user.name.trim().split(/\s+/)[0] ?? "";
  return (
    <Dashboard
      data={data}
      firstName={firstName}
      workspaceSlug={workspace?.slug ?? ""}
      canCreate={roleCan(ctx.workspace.roles, { event: ["write"] })}
      ivy={
        // Ivy watches (guide 27): streamed in, so the numbers above never wait for it.
        <Suspense fallback={<IvyWatchingLoading />}>
          <IvyWatching ctx={ctx} timezone={data.timezone} />
        </Suspense>
      }
    />
  );
}

// ---------------------------------------------------------------- formatting

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-GB")} ${n === 1 ? one : many}`;
const fmt = (iso: string, tz: string, opts: Intl.DateTimeFormatOptions, locale = "en-GB") =>
  new Intl.DateTimeFormat(locale, { timeZone: tz, ...opts }).format(new Date(iso));
/** "2030-03-01" (a calendar day) as "Fri 1 Mar" or "1 Mar". */
const dayLabel = (day: string, weekday = true) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "short", ...(weekday ? { weekday: "short" } : {}) })
    .format(new Date(`${day}T12:00:00Z`))
    .replace(",", "");
/** Calendar days from `now` to `iso`, both counted in `tz`. */
function daysBetween(now: string, iso: string, tz: string) {
  const day = (v: string) => Date.parse(`${new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date(v))}T00:00Z`);
  return Math.round((day(iso) - day(now)) / 86_400_000);
}
/** "just now", "8 min ago", "3 hours ago", "Yesterday", "4 days ago", then the date. */
function ago(at: string, now: string, tz: string) {
  const mins = Math.max(0, Math.round((Date.parse(now) - Date.parse(at)) / 60_000));
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  if (mins < 24 * 60) return plural(Math.round(mins / 60), "hour") + " ago";
  const days = -daysBetween(now, at, tz);
  if (days <= 1) return "Yesterday";
  if (days < 7) return `${days} days ago`;
  return fmt(at, tz, { day: "numeric", month: "short" });
}
/** A round top for the chart's axis: 4 → 5, 37 → 40, 54 → 60, 180 → 200. */
function axisTop(max: number) {
  if (max <= 5) return 5;
  const step = 10 ** Math.floor(Math.log10(max));
  return [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].map((m) => m * step).find((v) => v >= max) ?? max;
}

const ROLE_LABEL: Record<string, string> = { organiser: "Organiser", editor: "Editor", door_staff: "Door staff" };

// ---------------------------------------------------------------- the page

function Dashboard({
  data,
  firstName,
  canCreate,
  workspaceSlug,
  ivy,
}: {
  data: DashboardDto;
  firstName: string;
  canCreate: boolean;
  workspaceSlug: string;
  /** What Ivy noticed (Ivy watches). */
  ivy: ReactNode;
}) {
  const { now, timezone: tz, range, registrations: regs, upcoming } = data;
  const hour = Number(fmt(now, tz, { hour: "numeric", hourCycle: "h23" }));
  const greeting = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const monday = fmt(now, tz, { weekday: "long" }) === "Monday";
  const nextIn = upcoming.nextStartsAt ? daysBetween(now, upcoming.nextStartsAt, tz) : null;

  return (
    <main className="px-4 py-8 sm:px-6 lg:px-8 lg:py-10">
      <div className="mx-auto max-w-[1320px]">
        {/* ============ <PageHeader /> ============ */}
        <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-sm font-medium text-ink-500">{fmt(now, tz, { weekday: "long", day: "numeric", month: "long" })}</p>
            <h1 className="mt-1 text-[32px] font-bold leading-tight tracking-tight text-forest-900 sm:text-4xl">
              {greeting}
              {firstName && `, ${firstName}`}{" "}
              <span className="inline-block origin-bottom-right">👋</span>
            </h1>
            <p className="mt-1 text-ink-500">
              {plural(upcoming.count, "event")} coming up · {plural(regs.sinceMonday, "new registration")}{" "}
              {monday ? "today" : "since Monday"}
            </p>
          </div>
          <div className="flex shrink-0 flex-nowrap items-center gap-2">
            <div role="tablist" aria-label="Date range" className="inline-flex rounded-full bg-white p-1 text-sm font-semibold ring-1 ring-forest-900/10">
              {DASHBOARD_RANGES.map((r) => (
                <Link
                  key={r}
                  href={r === 14 ? "/dashboard" : `/dashboard?range=${r}`}
                  scroll={false}
                  role="tab"
                  aria-selected={r === range}
                  className="rounded-full px-3.5 py-2 text-ink-500 transition aria-selected:bg-forest-900 aria-selected:text-white"
                >
                  {r}d
                </Link>
              ))}
            </div>
            <Link href="/sync" className="inline-flex items-center gap-2 whitespace-nowrap rounded-full bg-white px-4 py-2.5 text-sm font-semibold text-forest-900 ring-1 ring-forest-900/10 transition hover:ring-forest-900/30">
              <i className="fa-regular fa-arrows-rotate text-brand-500" />
              Sync all
            </Link>
          </div>
        </div>

        {/* ============ <KpiRow /> ============ */}
        <div className="mt-8 grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
          <div className="rounded-3xl bg-forest-900 p-5 text-white sm:p-6">
            <div className="flex items-center justify-between">
              <p className="text-sm text-white/60">Registrations</p>
              <i className="fa-regular fa-user-plus text-brand-300" />
            </div>
            <p className="mt-4 font-display text-4xl font-bold sm:text-5xl">{regs.total.toLocaleString("en-GB")}</p>
            <p className="mt-2 flex flex-wrap items-center gap-2 text-xs text-white/50">
              {regs.changePct === null ? (
                <>{regs.total ? "None" : "None either"} in the {range} days before</>
              ) : (
                <>
                  <span className={`rounded-full px-2 py-0.5 font-semibold ${regs.changePct >= 0 ? "bg-brand-500/25 text-brand-300" : "bg-gold-400/20 text-gold-300"}`}>
                    <i className={`fa-solid ${regs.changePct >= 0 ? "fa-arrow-up" : "fa-arrow-down"} text-[10px]`} /> {Math.abs(regs.changePct)}%
                  </span>
                  vs previous {range} days
                </>
              )}
            </p>
          </div>
          <div className="rounded-3xl bg-white p-5 ring-1 ring-forest-900/10 sm:p-6">
            <div className="flex items-center justify-between">
              <p className="text-sm text-ink-500">Upcoming events</p>
              <i className="fa-regular fa-calendar-star text-brand-500" />
            </div>
            <p className="mt-4 font-display text-4xl font-bold text-forest-900 sm:text-5xl">{upcoming.count}</p>
            <p className="mt-2 text-xs text-ink-500">
              {nextIn === null ? "Nothing scheduled yet" : nextIn <= 0 ? "Next one is today" : nextIn === 1 ? "Next one is tomorrow" : `Next in ${nextIn} days`}
            </p>
          </div>
          <div className="rounded-3xl bg-white p-5 ring-1 ring-forest-900/10 sm:p-6">
            <div className="flex items-center justify-between">
              <p className="text-sm text-ink-500">Checked in</p>
              <i className="fa-regular fa-door-open text-brand-500" />
            </div>
            <p className="mt-4 font-display text-4xl font-bold text-forest-900 sm:text-5xl">{data.checkins.total.toLocaleString("en-GB")}</p>
            <p className="mt-2 text-xs text-ink-500">
              {data.checkins.turnout ? (
                <>
                  <b className="text-forest-900">{Math.round(data.checkins.turnout.pct)}%</b> average turnout · {plural(data.checkins.turnout.events, "past event")}
                </>
              ) : (
                <>In the last {range} days · turnout shows after your first check-in</>
              )}
            </p>
          </div>
          {data.contacts ? (
            <Link href="/contacts" className="rounded-3xl bg-gold-400 p-5 text-forest-950 transition hover:bg-gold-300 sm:p-6">
              <div className="flex items-center justify-between">
                <p className="text-sm text-forest-950/70">Contacts</p>
                <i className="fa-regular fa-address-book" />
              </div>
              <p className="mt-4 font-display text-4xl font-bold sm:text-5xl">{data.contacts.total.toLocaleString("en-GB")}</p>
              <p className="mt-2 text-xs text-forest-950/70">
                <b>+{data.contacts.newThisMonth.toLocaleString("en-GB")}</b> new this month
              </p>
            </Link>
          ) : (
            <Link href="/checkin" className="rounded-3xl bg-gold-400 p-5 text-forest-950 transition hover:bg-gold-300 sm:p-6">
              <div className="flex items-center justify-between">
                <p className="text-sm text-forest-950/70">At the door</p>
                <i className="fa-regular fa-qrcode" />
              </div>
              <p className="mt-4 font-display text-2xl font-bold sm:text-3xl">Open check-in</p>
              <p className="mt-2 text-xs text-forest-950/70">Scan tickets or find guests by name</p>
            </Link>
          )}
        </div>

        {/* ============ <IvyWatching /> ============ */}
        {ivy}

        {/* ============ next up + tickets ============ */}
        <div className="mt-6 grid gap-6 xl:grid-cols-[1.6fr_1fr] [&>*]:min-w-0">
          <NextEventCard event={data.nextEvent} now={now} canCreate={canCreate} workspaceSlug={workspaceSlug} />
          <TicketsPanel event={data.nextEvent} />
        </div>

        {/* ============ charts ============ */}
        <div className="mt-6 grid gap-6 xl:grid-cols-[1.6fr_1fr] [&>*]:min-w-0">
          <RegistrationsChart perDay={data.perDay} total={regs.total} range={range} />
          <SourceBreakdown sources={data.sources} total={regs.total} range={range} />
        </div>

        {/* ============ upcoming + activity ============ */}
        <div className="mt-6 grid gap-6 xl:grid-cols-[1.6fr_1fr] [&>*]:min-w-0">
          <ComingUp events={data.comingUp} now={now} canCreate={canCreate} />
          <ActivityFeed items={data.activity} now={now} tz={tz} />
        </div>
      </div>
    </main>
  );
}

// ---------------------------------------------------------------- next up

function NextEventCard({
  event: e,
  now,
  canCreate,
  workspaceSlug,
}: {
  event: EventDto | null;
  now: string;
  canCreate: boolean;
  workspaceSlug: string;
}) {
  if (!e) {
    return (
      <article className="relative isolate overflow-hidden rounded-[32px] bg-forest-950 text-white">
        <Image preload src={coverImage(null)} alt="" className="absolute inset-0 -z-20 h-full w-full object-cover" sizes="100vw" />
        <div aria-hidden="true" className="absolute inset-0 -z-10 bg-gradient-to-r from-forest-950 via-forest-950/90 to-forest-950/50" />
        <div className="flex h-full min-h-[360px] flex-col p-6 sm:p-8">
          <span className="w-fit rounded-full bg-gold-400 px-3 py-1 text-xs font-bold uppercase text-forest-950">Next up</span>
          <h2 className="mt-5 max-w-md text-3xl font-bold leading-tight sm:text-4xl">Nothing on the calendar yet</h2>
          <p className="mt-2 max-w-md text-sm text-white/65">Publish an event and it shows here with a countdown and how full it is.</p>
          {canCreate && (
            <div className="mt-auto pt-8">
              <Link href="/events/new" className="inline-flex items-center gap-2 rounded-full bg-white px-5 py-2.5 text-sm font-semibold text-forest-950 transition hover:bg-gold-300">
                Create an event <i className="fa-regular fa-arrow-right text-xs" />
              </Link>
            </div>
          )}
        </div>
      </article>
    );
  }
  const started = e.startsAt !== null && Date.parse(e.startsAt) <= Date.parse(now);
  const full = e.capacity ? Math.min(100, Math.round((e.registered / e.capacity) * 100)) : null;
  const place = placeLine(e);
  return (
    <article className="relative isolate overflow-hidden rounded-[32px] bg-forest-950 text-white">
      <Image preload src={coverImage(e.cover)} alt="" width={1280} height={768} className="absolute inset-0 -z-20 h-full w-full object-cover" sizes="(min-width: 1280px) 60vw, 100vw" />
      <div aria-hidden="true" className="absolute inset-0 -z-10 bg-gradient-to-r from-forest-950 via-forest-950/85 to-forest-950/30" />
      <div className="flex h-full flex-col p-6 sm:p-8">
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-full bg-gold-400 px-3 py-1 text-xs font-bold uppercase text-forest-950">{started ? "Happening now" : "Next up"}</span>
          <span className="flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-xs font-medium backdrop-blur">
            <span className="h-1.5 w-1.5 rounded-full bg-brand-300" />
            {full !== null && full >= 100 ? "Sold out" : "Registration open"}
          </span>
        </div>
        <h2 className="mt-5 max-w-md text-3xl font-bold leading-tight sm:text-4xl">{e.title}</h2>
        <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-white/65">
          {e.startsAt && (
            <span>
              <i className="fa-regular fa-calendar mr-1.5" />
              {whenLine(e)}
            </span>
          )}
          {place && (
            <span>
              <i className={`fa-regular ${e.format === "online" ? "fa-video" : "fa-location-dot"} mr-1.5`} />
              {place}
            </span>
          )}
        </p>
        {e.startsAt && !started && <Countdown startsAt={e.startsAt} now={now} />}
        {started && (
          <p className="mt-7 max-w-md text-sm text-white/70">
            <b className="font-display text-2xl text-white">{e.checkedIn.toLocaleString("en-GB")}</b> of {e.registered.toLocaleString("en-GB")} guests checked in so far.
          </p>
        )}
        <div className="mt-auto pt-8">
          <div className="flex items-end justify-between text-sm">
            <span>
              <b className="font-display text-2xl">{e.registered.toLocaleString("en-GB")}</b>
              <span className="text-white/55">{e.capacity ? ` / ${e.capacity.toLocaleString("en-GB")} registered` : " registered"}</span>
            </span>
            <span className="text-white/55">{full === null ? "No limit" : `${full}% full`}</span>
          </div>
          <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-white/15">
            <div className="h-full rounded-full bg-gradient-to-r from-brand-400 to-gold-400" style={{ width: `${full ?? 100}%` }} />
          </div>
          <div className="mt-6 flex flex-wrap gap-2">
            <Link href={`/events/${e.slug}`} className="inline-flex items-center gap-2 rounded-full bg-white px-5 py-2.5 text-sm font-semibold text-forest-950 transition hover:bg-gold-300">
              Manage event <i className="fa-regular fa-arrow-right text-xs" />
            </Link>
            {/* Before the event: its page, as in the design. Once it has started: the door. */}
            {started ? (
              <Link href={`/checkin/${e.id}`} className="inline-flex items-center gap-2 rounded-full px-4 py-2.5 text-sm font-medium text-white ring-1 ring-white/25 transition hover:bg-white/10">
                <i className="fa-regular fa-qrcode text-xs" />
                Check-in
              </Link>
            ) : (
              <a href={`/e/${workspaceSlug}/${e.slug}`} target="_blank" rel="noopener" className="inline-flex items-center gap-2 rounded-full px-4 py-2.5 text-sm font-medium text-white ring-1 ring-white/25 transition hover:bg-white/10">
                <i className="fa-regular fa-arrow-up-right-from-square text-xs" />
                Open page
              </a>
            )}
          </div>
        </div>
      </div>
    </article>
  );
}

/** How each ticket of the next event is selling. */
function TicketsPanel({ event: e }: { event: EventDto | null }) {
  const revenue = e ? e.tickets.reduce((sum, t) => sum + t.sold * t.priceMinor, 0) : 0;
  const placesLeft = e?.capacity != null ? Math.max(0, e.capacity - e.registered) : null;
  return (
    <section className="flex flex-col rounded-[32px] bg-white p-6 ring-1 ring-forest-900/10 sm:p-7">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-xl font-bold text-forest-900">Tickets</h2>
          <p className="truncate text-sm text-ink-500">{e ? e.title : "For your next event"}</p>
        </div>
        {e && (
          <Link href={`/events/${e.slug}#guests`} className="shrink-0 text-sm font-semibold text-brand-600 hover:text-brand-700">
            Guests
          </Link>
        )}
      </div>
      {!e || e.tickets.length === 0 ? (
        <div className="mt-5 rounded-2xl bg-paper p-6 text-center">
          <i className="fa-regular fa-ticket text-2xl text-ink-300" />
          <p className="mt-2 text-sm text-ink-500">{e ? "This event has no ticket types yet." : "Ticket sales show here once an event is published."}</p>
        </div>
      ) : (
        <ul className="mt-5 space-y-2.5">
          {e.tickets.map((t) => {
            const left = t.capacity === null ? null : Math.max(0, t.capacity - t.sold);
            const pct = t.capacity ? Math.min(100, Math.round((t.sold / t.capacity) * 100)) : null;
            const low = left !== null && t.capacity !== null && left > 0 && left <= Math.max(5, t.capacity * 0.1);
            return (
              <li key={t.id} className={`rounded-2xl p-3 ${low || left === 0 ? "bg-gold-100 ring-1 ring-gold-300" : "bg-paper"}`}>
                <div className="flex items-center gap-3">
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-forest-900 text-sm text-gold-400">
                    <i className="fa-regular fa-ticket" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <b className="block truncate text-sm text-forest-900">{t.name}</b>
                    <span className="text-xs text-ink-500">
                      {money(t.priceMinor, e.currency)} · {t.sold.toLocaleString("en-GB")}
                      {t.capacity !== null && ` of ${t.capacity.toLocaleString("en-GB")}`} taken
                    </span>
                  </span>
                  <span className={`shrink-0 text-xs font-semibold ${left === 0 ? "text-gold-700" : low ? "text-gold-700" : "text-brand-600"}`}>
                    {left === null ? "No limit" : left === 0 ? "Sold out" : `${left.toLocaleString("en-GB")} left`}
                  </span>
                </div>
                {pct !== null && (
                  <div className="mt-2.5 h-1.5 rounded-full bg-white">
                    <div className={`h-full rounded-full ${low || left === 0 ? "bg-gold-400" : "bg-brand-500"}`} style={{ width: `${pct}%` }} />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {e && (
        <div className="mt-auto grid grid-cols-3 gap-2 pt-6 text-center">
          {[
            ["Registered", e.registered.toLocaleString("en-GB")],
            ["Places left", placesLeft === null ? "No limit" : placesLeft.toLocaleString("en-GB")],
            ["Ticket sales", money(revenue, e.currency, false)],
          ].map(([label, value]) => (
            <div key={label} className="rounded-2xl bg-paper px-2 py-3">
              <p className="truncate font-display text-lg font-bold text-forest-900">{value}</p>
              <p className="text-[11px] text-ink-500">{label}</p>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

// ---------------------------------------------------------------- charts

function RegistrationsChart({ perDay, total, range }: { perDay: DashboardDto["perDay"]; total: number; range: number }) {
  const max = Math.max(0, ...perDay.map((d) => d.count));
  const top = axisTop(max);
  const peak = max > 0 ? perDay.findIndex((d) => d.count === max) : -1;
  const last = perDay.length - 1;
  const mid = Math.floor(last / 2);
  // The table: one row per day for 7 days, one per week otherwise.
  const size = range === 7 ? 1 : 7;
  const rows: { label: string; count: number }[] = [];
  for (let end = last; end >= 0; end -= size) {
    const chunk = perDay.slice(Math.max(0, end - size + 1), end + 1);
    const from = chunk[0]!.day;
    const to = chunk.at(-1)!.day;
    rows.unshift({
      label: from === to ? dayLabel(from) : `${dayLabel(from, false)} – ${dayLabel(to, false)}`,
      count: chunk.reduce((n, d) => n + d.count, 0),
    });
  }
  return (
    <section className="rounded-[32px] bg-white p-6 ring-1 ring-forest-900/10 sm:p-7">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-forest-900">Registrations per day</h2>
          <p className="text-sm text-ink-500">All events, all sources · last {range} days</p>
        </div>
        <p className="text-right">
          <span className="font-display text-3xl font-bold text-forest-900">{total.toLocaleString("en-GB")}</span>
          <span className="block text-xs text-ink-500">total</span>
        </p>
      </div>
      <div className="relative mt-8" data-chart="">
        {/* recessive gridlines */}
        <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 flex h-52 flex-col justify-between">
          {[top, top / 2, 0].map((v, i) => (
            <div key={i} className="flex items-center gap-2">
              <span className="w-6 text-right text-[11px] text-ink-300">{Number.isInteger(v) ? v : v.toFixed(1)}</span>
              <span className={`h-px flex-1 ${v === 0 ? "bg-ink-300" : "bg-ink-100"}`} />
            </div>
          ))}
        </div>
        <div
          className={`relative ml-8 flex h-52 items-end ${range === 30 ? "gap-[2px] sm:gap-1" : "gap-[2px] sm:gap-1.5"}`}
          role="img"
          aria-label={
            max > 0
              ? `Registrations per day for the last ${range} days, peaking at ${max} on ${dayLabel(perDay[peak]!.day, false)}`
              : `No registrations in the last ${range} days`
          }
        >
          {perDay.map((d, i) => (
            <button
              key={d.day}
              type="button"
              data-tip={`${dayLabel(d.day)} · ${plural(d.count, "registration")}${i === last ? " so far" : ""}`}
              className="group flex h-full flex-1 items-end"
            >
              <span
                className={`relative w-full rounded-t-[4px] transition group-hover:bg-brand-600 ${i === last ? "bg-brand-200" : "bg-brand-500"}`}
                style={{ height: d.count ? `${Math.max(2, (d.count / top) * 100)}%` : "0%" }}
              >
                {i === peak && (
                  <span className="absolute -top-6 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-md bg-forest-900 px-1.5 py-0.5 text-[10px] font-bold text-white">
                    {max}
                  </span>
                )}
              </span>
            </button>
          ))}
        </div>
        <div className="ml-8 mt-2 flex justify-between text-[11px] text-ink-500">
          <span>{dayLabel(perDay[0]!.day, false)}</span>
          <span>{dayLabel(perDay[mid]!.day, false)}</span>
          <span>Today</span>
        </div>
        <p className="ml-8 mt-3 text-xs text-ink-500">
          <span className="mr-1.5 inline-block h-2 w-2 rounded-sm bg-brand-500" />
          Full days ·{" "}
          <span className="mx-1.5 inline-block h-2 w-2 rounded-sm bg-brand-200" />
          Today so far
        </p>
      </div>
      <details className="mt-4 text-sm">
        <summary className="cursor-pointer font-medium text-brand-600 hover:text-brand-700">View as table</summary>
        <table className="mt-3 w-full text-left text-xs">
          <thead className="text-ink-500">
            <tr>
              <th className="py-1 font-medium">{size === 1 ? "Day" : "Week"}</th>
              <th className="py-1 font-medium">Registrations</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-ink-100 text-forest-900">
            {rows.map((r) => (
              <tr key={r.label}>
                <td className="py-1">{r.label}</td>
                <td>{r.count.toLocaleString("en-GB")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </section>
  );
}

const SOURCE_ICON: Record<GuestSource, ReactNode> = {
  page: <i className="fa-regular fa-globe w-4 text-ink-500" />,
  own_form: <i className="fa-regular fa-inbox w-4 text-ink-500" />,
  eventbrite: <span className="w-4 text-center text-[10px] font-bold text-ink-500">eb</span>,
  luma: <span className="w-4 text-center text-[10px] font-bold text-ink-500">lu</span>,
  meetup: <i className="fa-brands fa-meetup w-4 text-ink-500" />,
  linkedin: <i className="fa-brands fa-linkedin-in w-4 text-ink-500" />,
  eventio: <span className="w-4 text-center text-[10px] font-bold text-ink-500">ei</span>,
  practice: <i className="fa-regular fa-flask w-4 text-ink-500" />,
  manual: <i className="fa-regular fa-user-pen w-4 text-ink-500" />,
  import: <i className="fa-regular fa-file-arrow-up w-4 text-ink-500" />,
  walk_in: <i className="fa-regular fa-door-open w-4 text-ink-500" />,
};

/** A one-line pointer drawn from the numbers (no AI involved yet). */
function sourceTip(sources: DashboardDto["sources"], total: number, range: number) {
  const top = sources[0];
  if (!top) return `No sign-ups in the last ${range} days. Share your event link to get the first ones in.`;
  const pct = Math.round((top.count / total) * 100);
  if (top.source === "page") return `Your own page brings in the most sign-ups (${pct}%). Share it in your next post or reminder.`;
  if (top.source === "manual" || top.source === "import")
    return `Most guests (${pct}%) were added by hand or imported. Share your event page so people can sign up themselves.`;
  return `${GUEST_SOURCES[top.source]} brings in the most sign-ups (${pct}%). Keep it in your promotion mix.`;
}

function SourceBreakdown({ sources, total, range }: { sources: DashboardDto["sources"]; total: number; range: number }) {
  return (
    <section className="rounded-[32px] bg-white p-6 ring-1 ring-forest-900/10 sm:p-7">
      <h2 className="text-xl font-bold text-forest-900">Where sign-ups come from</h2>
      <p className="text-sm text-ink-500">
        Last {range} days · {plural(total, "registration")}
      </p>
      {sources.length === 0 ? (
        <div className="mt-7 rounded-2xl bg-paper p-6 text-center">
          <i className="fa-regular fa-chart-simple text-2xl text-ink-300" />
          <p className="mt-2 text-sm text-ink-500">Sources show here as people sign up.</p>
        </div>
      ) : (
        <ul className="mt-7 space-y-5">
          {sources.map((s) => {
            const pct = Math.round((s.count / total) * 100);
            return (
              <li key={s.source} data-tip={`${GUEST_SOURCES[s.source]} · ${plural(s.count, "registration")} (${pct}%)`} className="cursor-default">
                <div className="flex items-center justify-between text-sm">
                  <span className="flex items-center gap-2 font-medium text-forest-900">
                    {SOURCE_ICON[s.source]}
                    {GUEST_SOURCES[s.source]}
                  </span>
                  <span className="text-ink-500">
                    <b className="text-forest-900">{s.count.toLocaleString("en-GB")}</b> · {pct}%
                  </span>
                </div>
                <div className="mt-2 h-3 rounded-full bg-paper">
                  <div className="h-full rounded-full bg-brand-500" style={{ width: `${Math.max(pct, 1)}%` }} />
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <div className="mt-7 flex items-start gap-3 rounded-2xl bg-forest-900 p-4 text-sm text-white">
        <i className="fa-solid fa-sparkles mt-0.5 text-gold-400" />
        <p>
          <b>Tip:</b> <span className="text-white/70">{sourceTip(sources, total, range)}</span>
        </p>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- lists

function ComingUp({ events, now, canCreate }: { events: EventSummaryDto[]; now: string; canCreate: boolean }) {
  return (
    <section className="rounded-[32px] bg-white p-6 ring-1 ring-forest-900/10 sm:p-7">
      <div className="flex items-center justify-between">
        <h2 className="text-xl font-bold text-forest-900">Coming up</h2>
        <Link href="/events" className="text-sm font-semibold text-brand-600 hover:text-brand-700">
          All events
        </Link>
      </div>
      {events.length === 0 ? (
        <div className="mt-5 rounded-2xl bg-paper p-8 text-center">
          <i className="fa-regular fa-calendar-plus text-2xl text-ink-300" />
          <p className="mt-2 text-sm text-ink-500">No events coming up.</p>
          {canCreate && (
            <Link href="/events/new" className="mt-4 inline-flex rounded-full bg-forest-900 px-4 py-2 text-sm font-semibold text-white hover:bg-forest-800">
              Create an event
            </Link>
          )}
        </div>
      ) : (
        <ul className="mt-5 divide-y divide-ink-100">
          {events.map((e) => (
            <ComingUpRow key={e.id} event={e} now={now} />
          ))}
        </ul>
      )}
    </section>
  );
}

function ComingUpRow({ event: e, now }: { event: EventSummaryDto; now: string }) {
  const draft = e.phase === "draft";
  const when = whenLine(e) ?? "Date not set";
  const pct = e.capacity ? Math.min(100, Math.round((e.registered / e.capacity) * 100)) : null;
  const left = e.capacity === null ? null : Math.max(0, e.capacity - e.registered);
  const low = left !== null && e.capacity !== null && left <= Math.max(5, e.capacity * 0.1);
  const started = e.startsAt !== null && Date.parse(e.startsAt) <= Date.parse(now);
  return (
    <li className="flex items-center gap-4 py-4 first:pt-0 last:pb-0">
      <Image src={coverImage(e.cover)} alt="" width={192} height={128} className="h-16 w-16 shrink-0 rounded-2xl object-cover sm:w-24" sizes="96px" />
      <div className="min-w-0 flex-1">
        <p className={`text-xs font-bold uppercase tracking-wider ${draft ? "text-ink-500" : "text-brand-600"}`}>{when}</p>
        <Link href={draft ? `/events/${e.id}/edit` : `/events/${e.slug}`} className="block truncate font-display text-lg font-bold text-forest-900 hover:text-brand-600">
          {e.title}
        </Link>
        {draft ? (
          <p className="mt-1 text-xs text-ink-500">Draft · listing {e.readiness.pct}% ready</p>
        ) : (
          <div className="mt-1.5 flex items-center gap-2">
            <div className="h-1.5 w-24 rounded-full bg-paper sm:w-32">
              <div className={`h-full rounded-full ${low ? "bg-gold-400" : "bg-brand-500"}`} style={{ width: `${pct ?? 100}%` }} />
            </div>
            <span className="text-xs text-ink-500">
              {e.registered.toLocaleString("en-GB")}
              {e.capacity !== null && ` / ${e.capacity.toLocaleString("en-GB")}`}
            </span>
          </div>
        )}
      </div>
      {draft ? (
        <Link href={`/events/${e.id}/edit`} className="rounded-full bg-paper px-3 py-1.5 text-xs font-semibold text-forest-900 hover:bg-paper-200">
          Finish
        </Link>
      ) : started ? (
        <span className="hidden rounded-full bg-forest-900 px-2.5 py-1 text-xs font-semibold text-white sm:inline">Now</span>
      ) : left === 0 ? (
        <span className="hidden rounded-full bg-gold-100 px-2.5 py-1 text-xs font-semibold text-gold-700 sm:inline">Sold out</span>
      ) : low ? (
        <span className="hidden rounded-full bg-gold-100 px-2.5 py-1 text-xs font-semibold text-gold-700 sm:inline">{left} left</span>
      ) : (
        <span className="hidden rounded-full bg-brand-50 px-2.5 py-1 text-xs font-semibold text-brand-700 sm:inline">Live</span>
      )}
    </li>
  );
}

const VIA: Partial<Record<GuestSource, string>> = { manual: "added by your team", import: "imported", walk_in: "a walk-in" };

function ActivityLine({ item: a }: { item: ActivityItem }) {
  const b = (text: ReactNode) => <b className="text-forest-900">{text}</b>;
  switch (a.kind) {
    case "registered":
      return a.source && VIA[a.source] ? (
        <>
          {b(a.name)} joined {a.event}, {VIA[a.source]}
        </>
      ) : (
        <>
          {b(a.name)} registered for {a.event} via {b(a.source ? GUEST_SOURCES[a.source] : "your page")}
        </>
      );
    case "cancelled":
      return (
        <>
          {b(a.name)} cancelled for {a.event}
        </>
      );
    case "checked_in":
      return (
        <>
          {b(plural(a.count ?? 0, "guest"))} checked in at {a.event}
        </>
      );
    case "published":
      return <>{b(a.event)} was published</>;
    case "joined":
      return (
        <>
          {b(a.name)} joined the team as {b(ROLE_LABEL[a.role ?? ""] ?? a.role)}
        </>
      );
  }
}

const ACTIVITY_ICON: Record<Exclude<ActivityItem["kind"], "registered">, { icon: string; className: string }> = {
  cancelled: { icon: "fa-user-xmark", className: "bg-gold-100 text-gold-700" },
  checked_in: { icon: "fa-door-open", className: "bg-brand-50 text-brand-600" },
  published: { icon: "fa-rocket-launch", className: "bg-forest-900 text-gold-400" },
  joined: { icon: "fa-user-plus", className: "bg-paper text-forest-900" },
};

function ActivityFeed({ items, now, tz }: { items: ActivityItem[]; now: string; tz: string }) {
  return (
    <section className="rounded-[32px] bg-white p-6 ring-1 ring-forest-900/10 sm:p-7">
      <h2 className="text-xl font-bold text-forest-900">Activity</h2>
      {items.length === 0 ? (
        <p className="mt-5 rounded-2xl bg-paper p-6 text-center text-sm text-ink-500">Sign-ups, check-ins and team changes show here.</p>
      ) : (
        <ol className="relative mt-5 space-y-5 before:absolute before:bottom-2 before:left-[15px] before:top-2 before:w-px before:bg-ink-100">
          {items.map((a, i) => (
            <li key={i} className="relative flex gap-3">
              {a.kind === "registered" ? (
                <span className="relative grid h-8 w-8 shrink-0 place-items-center rounded-full bg-gold-100 text-[11px] font-bold text-gold-700 ring-4 ring-white">
                  {initials(a.name ?? "")}
                </span>
              ) : (
                <span className={`relative grid h-8 w-8 shrink-0 place-items-center rounded-full text-xs ring-4 ring-white ${ACTIVITY_ICON[a.kind].className}`}>
                  <i className={`fa-regular ${ACTIVITY_ICON[a.kind].icon}`} />
                </span>
              )}
              <p className="min-w-0 text-sm text-ink-500">
                <ActivityLine item={a} />
                <span className="block text-xs text-ink-300">{ago(a.at, now, tz)}</span>
              </p>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

// ---------------------------------------------------------------- loading

function Loading() {
  return (
    <main className="px-4 py-8 sm:px-6 lg:px-8 lg:py-10" aria-hidden="true">
      <div className="mx-auto max-w-[1320px]">
        <div className="h-5 w-40 animate-pulse rounded-full bg-white" />
        <div className="mt-3 h-10 w-72 animate-pulse rounded-full bg-white" />
        <div className="mt-8 grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className={`h-[148px] animate-pulse rounded-3xl ${i === 0 ? "bg-forest-900/80" : i === 3 ? "bg-gold-400/60" : "bg-white"}`} />
          ))}
        </div>
        <div className="mt-6 grid gap-6 xl:grid-cols-[1.6fr_1fr] [&>*]:min-w-0">
          <div className="h-[420px] animate-pulse rounded-[32px] bg-forest-950/80" />
          <div className="h-[420px] animate-pulse rounded-[32px] bg-white" />
        </div>
        <div className="mt-6 grid gap-6 xl:grid-cols-[1.6fr_1fr] [&>*]:min-w-0">
          <div className="h-[380px] animate-pulse rounded-[32px] bg-white" />
          <div className="h-[380px] animate-pulse rounded-[32px] bg-white" />
        </div>
      </div>
    </main>
  );
}
