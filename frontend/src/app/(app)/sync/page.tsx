import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { Suspense } from "react";
import { FIELD_GROUPS, type FieldGroup, type FieldSupport, type SyncIssueDto, type SyncOverviewDto } from "@iventis/backend/schemas/sync";
import { syncOverview } from "@iventis/backend/services/sync";
import hallCrowdImg from "@/assets/images/hall-crowd.jpg";
import { OpenExtension } from "@/components/app/extension";
import { ActivityLog, SyncAllButton } from "@/components/app/sync";
import { platformMark, timeAgo } from "@/lib/platforms";
import { requireWorkspace } from "@/lib/workspace";

export const metadata: Metadata = {
  title: { absolute: "Platform sync · Iventis" },
};

/**
 * The Sync page: this workspace's listings on other platforms, as the
 * extension reported them (services/sync.ts). Iventis is the source of truth;
 * the extension, in the organiser's own browser, lists events on the
 * platforms and brings their guests back.
 */
export default function SyncPage() {
  return (
    <main className="px-4 py-8 sm:px-6 lg:px-8 lg:py-10">
      <div className="mx-auto max-w-[1320px]">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="text-[32px] font-bold leading-tight tracking-tight text-forest-900 sm:text-4xl">Platform sync</h1>
            <p className="mt-1 text-ink-500">Iventis is the source of truth. Events go out to every platform, and guests come back in.</p>
          </div>
          <SyncAllButton />
        </div>
        <Suspense fallback={<div aria-hidden="true" className="mt-8 h-[300px] animate-pulse rounded-[32px] bg-forest-950/10" />}>
          <SyncBody />
        </Suspense>
      </div>
    </main>
  );
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

async function SyncBody() {
  const ctx = await requireWorkspace();
  const data = await syncOverview(ctx);
  const names = Object.fromEntries(data.platforms.map((p) => [p.id, p.name]));
  return (
    <>
      <Hero data={data} />
      <NeedsAttention issues={data.issues} />
      <Connections data={data} />
      <FieldMap platforms={data.platforms} />
      <ActivityLog initial={data.activity} initialBefore={data.activityBefore} names={names} />
    </>
  );
}

// ---------------------------------------------------------------------------
// Hero: where things stand
// ---------------------------------------------------------------------------

function Hero({ data }: { data: SyncOverviewDto }) {
  const { totals, issues, browsers } = data;
  const onPlatforms = data.platforms.filter((p) => p.live > 0).length;
  const headline =
    totals.live === 0
      ? "Nothing listed on other platforms yet"
      : `${plural(totals.live, "listing")} live on ${plural(onPlatforms, "platform")}`;
  const browser = browsers[0];
  return (
    <section className="relative isolate mt-8 overflow-hidden rounded-[32px] bg-forest-900 p-6 text-white sm:p-8">
      <Image preload src={hallCrowdImg} alt="" className="absolute inset-0 -z-20 h-full w-full object-cover opacity-20" sizes="100vw" />
      <div aria-hidden="true" className="absolute inset-0 -z-10 bg-gradient-to-r from-forest-950 via-forest-900/95 to-forest-900/70" />
      <div className="grid gap-8 lg:grid-cols-[1.2fr_2fr] lg:items-center">
        <div>
          {issues.length ? (
            <span className="inline-flex items-center gap-2 rounded-full bg-gold-400/15 px-3 py-1 text-xs font-semibold text-gold-300 ring-1 ring-gold-400/30">
              <i className="fa-regular fa-triangle-exclamation" />
              {issues.length === 1 ? "1 thing needs you" : `${issues.length} things need you`}
            </span>
          ) : (
            <span className="inline-flex items-center gap-2 rounded-full bg-brand-400/15 px-3 py-1 text-xs font-semibold text-brand-200 ring-1 ring-brand-300/30">
              <i className="fa-solid fa-circle-check" />
              Nothing needs you
            </span>
          )}
          <p className="mt-4 font-display text-3xl font-bold leading-tight sm:text-4xl">{headline}</p>
          <p className="mt-2 text-sm text-white/60">
            {totals.eventsListed ? `${plural(totals.eventsListed, "event")} listed` : "List an event from its page with the extension"}
            {totals.filling ? ` · ${totals.filling} being filled` : ""}
          </p>
          <p className="mt-4 flex items-center gap-2 text-sm text-white/70">
            {browser ? (
              <>
                <span className="iv-ping relative h-2 w-2 rounded-full bg-brand-300" />
                Extension connected in {browser.label}
                {browser.lastUsedAt ? ` · used ${timeAgo(browser.lastUsedAt)}` : ""}
                {browsers.length > 1 ? ` · +${browsers.length - 1} more` : ""}
              </>
            ) : (
              <>
                <span className="h-2 w-2 rounded-full bg-white/40" />
                No browser connected.{" "}
                <Link href="/extension/connect" className="font-semibold text-gold-300 hover:text-gold-200">
                  Connect one
                </Link>
              </>
            )}
          </p>
        </div>
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Stat label="Live" value={totals.live} unit={totals.live === 1 ? "listing" : "listings"} />
          <Stat label="Guests from platforms" value={totals.attending} unit="attending" />
          <Stat label="Brought in" value={totals.newLastDay} unit="in the last 24 hours" />
          <Stat label="Cancellations" value={totals.cancelled} unit="followed" />
        </dl>
      </div>
    </section>
  );
}

function Stat({ label, value, unit }: { label: string; value: number; unit: string }) {
  return (
    <div className="rounded-2xl bg-white/[.07] p-4 ring-1 ring-white/10">
      <dt className="text-xs text-white/55">{label}</dt>
      <dd className="mt-2 font-display text-3xl font-bold">{value.toLocaleString("en")}</dd>
      <dd className="text-xs text-white/45">{unit}</dd>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Needs your attention
// ---------------------------------------------------------------------------

const ISSUE_LOOK: Record<SyncIssueDto["kind"], { title: string; icon: string }> = {
  failed: { title: "Not listed", icon: "fa-regular fa-circle-exclamation" },
  unfinished: { title: "Filled, not published", icon: "fa-regular fa-hourglass-half" },
  "to-check": { title: "Boxes to check", icon: "fa-regular fa-list-check" },
  "not-read": { title: "Guests not brought in", icon: "fa-regular fa-arrow-down-to-bracket" },
  stale: { title: "Guests not brought in lately", icon: "fa-regular fa-clock-rotate-left" },
  "own-error": { title: "Your own form", icon: "fa-regular fa-globe" },
};

function NeedsAttention({ issues }: { issues: SyncIssueDto[] }) {
  if (!issues.length) return null;
  return (
    <section className="mt-8">
      <h2 className="text-xl font-bold text-forest-900">Needs your attention</h2>
      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        {issues.map((i) => {
          const look = ISSUE_LOOK[i.kind];
          const mark = i.platform === "own_form" ? null : platformMark(i.platform, i.platformName);
          return (
            <article key={`${i.kind}-${i.eventId}-${i.platform}`} className="flex flex-col rounded-[28px] bg-white p-6 ring-1 ring-gold-300">
              <div className="flex items-start gap-4">
                {mark ? (
                  <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl text-white ${mark.className}`}>{mark.content}</span>
                ) : (
                  <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-gold-400 text-forest-950">
                    <i className="fa-regular fa-globe" />
                  </span>
                )}
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-bold uppercase tracking-wider text-gold-700">
                    <i className={`${look.icon} mr-1`} />
                    {look.title} · {i.platformName}
                  </p>
                  <h3 className="mt-1 font-display text-lg font-bold text-forest-900">{i.eventTitle}</h3>
                  <p className="mt-1 text-sm text-ink-500">{i.message}</p>
                </div>
              </div>
              <div className="mt-5 flex flex-wrap items-center gap-2">
                {i.kind === "own-error" ? (
                  <Link href={`/events/${i.eventId}#own-forms`} className="inline-flex h-10 items-center gap-2 rounded-full bg-forest-900 px-4 text-sm font-semibold text-white hover:bg-forest-800">
                    Open the event
                  </Link>
                ) : (
                  <OpenExtension eventId={i.eventId} label={i.kind === "not-read" || i.kind === "stale" ? "Bring in guests" : "Open the extension"} />
                )}
                {i.url && i.platform !== "own_form" && (
                  <a href={i.url} target="_blank" rel="noopener noreferrer" className="inline-flex h-10 items-center gap-2 rounded-full px-4 text-sm font-semibold text-forest-900 ring-1 ring-forest-900/15 hover:ring-forest-900/40">
                    See it on {i.platformName}
                    <i className="fa-regular fa-arrow-up-right-from-square text-xs" />
                  </a>
                )}
                {i.kind !== "own-error" && (
                  <Link href={`/events/${i.eventId}`} className="rounded-full px-3 py-2.5 text-sm font-medium text-ink-500 hover:text-forest-900">
                    Event page
                  </Link>
                )}
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Connections: one card per platform, your pages, your own forms, what's next
// ---------------------------------------------------------------------------

/** Platforms being recorded next (the owner provides the accounts; D-62, PLAN.md Phase 2). */
const COMING = [
  { id: "eventio", name: "Event.io" },
  { id: "luma", name: "Luma" },
  { id: "meetup", name: "Meetup" },
];

function Connections({ data }: { data: SyncOverviewDto }) {
  const coming = COMING.filter((c) => !data.platforms.some((p) => p.id === c.id));
  return (
    <section className="mt-10">
      <h2 className="text-xl font-bold text-forest-900">Where your events go</h2>
      <p className="text-sm text-ink-500">Each platform is filled and read by the extension, with your own sign-in there.</p>
      <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {data.platforms.map((p) => {
          const mark = platformMark(p.id, p.name);
          const listed = p.live + p.filling + p.failed;
          return (
            <article key={p.id} className="flex flex-col rounded-[28px] bg-white p-6 ring-1 ring-forest-900/10">
              <div className="flex items-center gap-3">
                <span className={`grid h-12 w-12 place-items-center rounded-2xl text-white ${mark.className}`}>{mark.content}</span>
                <div className="min-w-0 flex-1">
                  <h3 className="font-display text-lg font-bold text-forest-900">{p.name}</h3>
                  <p className="truncate text-xs text-ink-500">{p.readsGuests ? "Lists events and brings guests back" : "Lists events"}</p>
                </div>
                {p.live > 0 ? (
                  <span className="flex items-center gap-1 rounded-full bg-brand-50 px-2.5 py-1 text-xs font-semibold text-brand-700">
                    <i className="fa-solid fa-circle-check" />
                    In use
                  </span>
                ) : (
                  <span className="rounded-full bg-paper px-2.5 py-1 text-xs font-semibold text-ink-500">Ready</span>
                )}
              </div>
              <dl className="mt-5 grid grid-cols-3 gap-2 text-center">
                <Mini label={p.live === 1 ? "live listing" : "live listings"} value={String(p.live)} />
                <Mini label="attending" value={p.readsGuests ? p.attending.toLocaleString("en") : "–"} />
                <Mini label="last read" value={p.lastReadAt ? shortAgo(p.lastReadAt) : "–"} />
              </dl>
              <p className="mt-4 text-sm text-ink-500">
                {listed === 0
                  ? `Open an event and choose ${p.name} in the extension.`
                  : [p.filling ? `${p.filling} being filled` : null, p.failed ? `${p.failed} not finished` : null, p.cancelled ? `${p.cancelled} cancelled there` : null]
                      .filter(Boolean)
                      .join(" · ") || "Everything listed here is live."}
              </p>
              <FormCheck platform={p} />
            </article>
          );
        })}
        {/* Iventis's own pages */}
        <article className="flex flex-col rounded-[28px] bg-forest-900 p-6 text-white">
          <div className="flex items-center gap-3">
            <span className="grid h-12 w-12 place-items-center rounded-2xl bg-gold-400 text-xl text-forest-950">
              <i className="fa-regular fa-globe" />
            </span>
            <div className="min-w-0 flex-1">
              <h3 className="font-display text-lg font-bold">Your registration pages</h3>
              <p className="truncate text-xs text-white/55">Hosted by Iventis</p>
            </div>
          </div>
          <dl className="mt-5 grid grid-cols-2 gap-2 text-center">
            <div className="rounded-xl bg-white/[.07] py-2.5">
              <dd className="font-display text-xl font-bold">{data.pages.published}</dd>
              <dt className="text-[11px] text-white/55">{data.pages.published === 1 ? "page" : "pages"}</dt>
            </div>
            <div className="rounded-xl bg-white/[.07] py-2.5">
              <dd className="font-display text-xl font-bold">{data.pages.registered.toLocaleString("en")}</dd>
              <dt className="text-[11px] text-white/55">signed up</dt>
            </div>
          </dl>
          <p className="mt-5 text-sm text-white/65">Built into Iventis, so it&apos;s always in sync. No extension needed.</p>
          <div className="mt-auto flex items-center justify-between border-t border-dashed border-white/15 pt-4 [margin-top:1.25rem]">
            <span className="text-xs text-white/55">Source of truth</span>
            <Link href="/pages" className="text-sm font-semibold text-gold-300 hover:text-gold-200">
              Manage pages
            </Link>
          </div>
        </article>
        {/* The organiser's own websites and forms (D-73) */}
        <article className="flex flex-col rounded-[28px] bg-white p-6 ring-1 ring-forest-900/10">
          <div className="flex items-center gap-3">
            <span className="grid h-12 w-12 place-items-center rounded-2xl bg-paper text-xl text-forest-900">
              <i className="fa-regular fa-file-lines" />
            </span>
            <div className="min-w-0 flex-1">
              <h3 className="font-display text-lg font-bold text-forest-900">Your own website or form</h3>
              <p className="truncate text-xs text-ink-500">Registrations you already take elsewhere</p>
            </div>
          </div>
          <dl className="mt-5 grid grid-cols-3 gap-2 text-center">
            <Mini label={data.own.sources === 1 ? "source" : "sources"} value={String(data.own.sources)} />
            <Mini label="attending" value={data.own.attending.toLocaleString("en")} />
            <Mini label="last in" value={data.own.lastReceivedAt ? shortAgo(data.own.lastReceivedAt) : "–"} />
          </dl>
          <p className="mt-4 text-sm text-ink-500">
            {data.own.sources ? "Added per event, under “Registrations you take elsewhere”." : "Open an event and use “Registrations you take elsewhere” to bring them in."}
          </p>
        </article>
        {coming.length > 0 && (
          <article className="flex flex-col rounded-[28px] border-2 border-dashed border-forest-900/15 p-6">
            <h3 className="font-display text-lg font-bold text-forest-900">Coming next</h3>
            <p className="text-sm text-ink-500">More platforms, added without an app update.</p>
            <ul className="mt-4 space-y-2">
              {coming.map((c) => {
                const mark = platformMark(c.id, c.name);
                return (
                  <li key={c.id} className="flex items-center gap-3 rounded-2xl bg-white p-3 ring-1 ring-forest-900/10">
                    <span className={`grid h-9 w-9 place-items-center rounded-xl text-white ${mark.className}`}>{mark.content}</span>
                    <span className="flex-1 text-sm font-medium text-forest-900">{c.name}</span>
                    <span className="rounded-full bg-paper px-3 py-1.5 text-xs font-medium text-ink-500">Soon</span>
                  </li>
                );
              })}
            </ul>
          </article>
        )}
      </div>
    </section>
  );
}

/**
 * What the nightly check of the platform's form found (services/pack-checks.ts).
 * Nothing until the platform has been checked once.
 */
function FormCheck({ platform: p }: { platform: SyncOverviewDto["platforms"][number] }) {
  if (!p.check) return null;
  const when = <time dateTime={p.check.at} suppressHydrationWarning>{timeAgo(p.check.at)}</time>;
  if (p.check.outcome === "same") {
    return (
      <p className="mt-auto flex items-center gap-2 pt-4 text-xs text-ink-500">
        <i className="fa-solid fa-shield-check text-brand-600" />
        <span>
          {p.name}&rsquo;s form checked {when}: unchanged
        </span>
      </p>
    );
  }
  const broken = p.check.changed.filter((c) => c.outcome !== "minor");
  const steps = (broken.length ? broken : p.check.changed).map((c) => c.name).join(", ");
  return (
    <div className="mt-auto pt-4">
      <div className="rounded-2xl bg-gold-100 p-4 ring-1 ring-gold-300">
        <p className="text-xs font-bold uppercase tracking-wider text-gold-700">
          <i className="fa-regular fa-triangle-exclamation mr-1" />
          {p.name} changed its form
        </p>
        <p className="mt-1 text-sm text-forest-900">
          {broken.length
            ? `The extension won't fill the ${steps} step until Iventis is updated for it. Fill that step yourself for now; the other steps are filled as usual.`
            : `A box on the ${steps} step moved or changed. The extension still fills the rest; check that step before publishing.`}
        </p>
        <p className="mt-2 text-xs text-ink-500">Found by Iventis&rsquo;s nightly check, {when}.</p>
      </div>
    </div>
  );
}

function Mini({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-paper py-2.5">
      <dd className="font-display text-xl font-bold text-forest-900">{value}</dd>
      <dt className="text-[11px] text-ink-500">{label}</dt>
    </div>
  );
}

/** "5m", "3h", "2d": short enough for a stat tile. */
function shortAgo(iso: string): string {
  const min = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60_000));
  if (min < 1) return "now";
  if (min < 60) return `${min}m`;
  const h = Math.round(min / 60);
  return h < 48 ? `${h}h` : `${Math.round(h / 24)}d`;
}

// ---------------------------------------------------------------------------
// How your details map (from each platform's site pack)
// ---------------------------------------------------------------------------

const SUPPORT_LOOK: Record<FieldSupport, { icon: string; label: string }> = {
  filled: { icon: "fa-regular fa-arrow-up text-forest-900", label: "Filled in by the extension" },
  read: { icon: "fa-regular fa-arrow-down text-brand-600", label: "Brought back to Iventis" },
  none: { icon: "fa-regular fa-minus text-ink-300", label: "Not yet" },
};

function FieldMap({ platforms }: { platforms: SyncOverviewDto["platforms"] }) {
  if (!platforms.length) return null;
  return (
    <section className="mt-10 rounded-[28px] bg-white p-6 ring-1 ring-forest-900/10 sm:p-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-forest-900">How your details map</h2>
          <p className="text-sm text-ink-500">What each platform receives from one Iventis event, and what comes back.</p>
        </div>
        <p className="flex flex-wrap gap-4 text-xs text-ink-500">
          {(Object.keys(SUPPORT_LOOK) as FieldSupport[]).map((k) => (
            <span key={k}>
              <i className={`${SUPPORT_LOOK[k].icon} mr-1`} />
              {SUPPORT_LOOK[k].label}
            </span>
          ))}
        </p>
      </div>
      <div className="iv-scroll -mx-6 mt-6 overflow-x-auto px-6 sm:mx-0 sm:px-0">
        <table className="w-full min-w-[520px] text-left text-sm">
          <thead className="text-xs uppercase tracking-wider text-ink-500">
            <tr className="border-b border-ink-100">
              <th className="py-3 pr-4 font-medium">Iventis</th>
              {platforms.map((p) => (
                <th key={p.id} className="px-3 py-3 text-center font-medium">
                  {p.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-ink-100 text-forest-900">
            {(Object.keys(FIELD_GROUPS) as FieldGroup[]).map((g) => (
              <tr key={g}>
                <td className="py-3 pr-4 font-medium">{FIELD_GROUPS[g]}</td>
                {platforms.map((p) => {
                  const look = SUPPORT_LOOK[p.fields[g]];
                  return (
                    <td key={p.id} className="text-center">
                      <i className={look.icon} aria-label={look.label} title={look.label} />
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
