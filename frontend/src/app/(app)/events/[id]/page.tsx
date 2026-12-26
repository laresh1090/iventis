import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { AppError } from "@iventis/backend/api";
import { EVENT_CATEGORIES, type EventDto } from "@iventis/backend/schemas/event";
import type { EventPaymentsDto } from "@iventis/backend/schemas/payment";
import { can as roleCan } from "@iventis/backend/auth/permissions";
import { getEvent } from "@iventis/backend/services/events";
import { guestsBySource, listGuests } from "@iventis/backend/services/guests";
import { eventPayments } from "@iventis/backend/services/payments";
import { eventListings, listSites } from "@iventis/backend/services/extension";
import { eventPlatformAttendees } from "@iventis/backend/services/attendees";
import { listOwnSources } from "@iventis/backend/services/own-sources";
import { eventInsights } from "@iventis/backend/services/insights";
import type { EventInsightsDto } from "@iventis/backend/schemas/insights";
import type { OwnSourceDto } from "@iventis/backend/schemas/own-source";
import type { ListingDto, PlatformAttendeeDto } from "@iventis/backend/schemas/extension";
import { getById as getWorkspace } from "@iventis/backend/services/workspaces";
import { OpenExtension } from "@/components/app/extension";
import { GuestsSection } from "@/components/app/guests";
import { IvyInsights } from "@/components/app/ivy-insights";
import { IvyBrief, IvyBriefLoading } from "@/components/app/ivy-brief";
import { IvyDebrief } from "@/components/app/ivy-debrief";
import { IvyWatching } from "@/components/app/ivy-watching";
import { OwnForms } from "@/components/app/own-forms";
import { coverImage } from "@/lib/covers";
import { daysUntil, money, placeLine, whenLine } from "@/lib/event-format";
import { PLATFORM_MARKS, platformMark, timeAgo } from "@/lib/platforms";
import { requireWorkspace } from "@/lib/workspace";
import { CopyButton } from "@/components/ui/toast";
import { env } from "@iventis/backend/env";

export const metadata: Metadata = {
  title: { absolute: "Event · Iventis" },
};

type Params = { params: Promise<{ id: string }> };

export default function EventPage({ params }: Params) {
  return (
    <main className="px-4 py-8 sm:px-6 lg:px-8 lg:py-10">
      <div className="mx-auto max-w-[1320px]">
        <Link href="/events" className="inline-flex items-center gap-2 text-sm font-medium text-ink-500 hover:text-forest-900">
          <i className="fa-regular fa-arrow-left text-xs" />
          Events
        </Link>
        <Suspense fallback={<div aria-hidden="true" className="mt-4 h-[340px] animate-pulse rounded-[32px] bg-forest-950/10" />}>
          <EventDetail params={params} />
        </Suspense>
      </div>
    </main>
  );
}

/** Loads the event (by id or slug) for the current workspace. */
async function EventDetail({ params }: Params) {
  const [{ id }, ctx] = await Promise.all([params, requireWorkspace()]);
  const event = await getEvent(ctx, id).catch((err: unknown) => {
    if (err instanceof AppError && err.status === 404) return null;
    throw err;
  });
  if (!event) notFound();
  const [workspace, guests, bySource, online, listings, booked, own, insights] = await Promise.all([
    getWorkspace(ctx.workspace.id),
    listGuests(ctx, event.id, { limit: 25, status: "registered" }),
    guestsBySource(ctx, event.id),
    eventPayments(ctx, event.id),
    eventListings(ctx, event.id),
    eventPlatformAttendees(ctx, event.id),
    listOwnSources(ctx, event.id),
    // Ivy's numbers (guide 23): for events still to come; the debrief covers past ones.
    event.phase === "past" || event.phase === "archived" ? null : eventInsights(ctx, event.id),
  ]);
  // Platforms the extension can list on (published site packs)
  const listable = new Set((await listSites()).map((s) => s.id));
  const roles = ctx.workspace.roles;
  const can = {
    write: roleCan(roles, { guest: ["write"] }),
    import: roleCan(roles, { guest: ["import"] }),
    export: roleCan(roles, { guest: ["export"] }),
    list: roleCan(roles, { listing: ["write"] }),
  };
  return (
    <Detail
      event={event}
      workspaceSlug={workspace?.slug ?? "your-workspace"}
      guests={guests}
      bySource={bySource}
      online={online}
      listings={listings}
      listable={listable}
      booked={booked}
      own={own}
      insights={insights}
      brief={
        // Ivy's written read (guide 24): streamed in, so the cards never wait for it.
        insights && (
          <Suspense fallback={<IvyBriefLoading />}>
            <IvyBrief ctx={ctx} eventId={event.id} insights={insights} />
          </Suspense>
        )
      }
      watching={
        // What Ivy's daily look noticed about this event (guide 27); nothing when there's nothing.
        insights && (
          <Suspense fallback={null}>
            <IvyWatching ctx={ctx} eventId={event.id} timezone={event.timezone} />
          </Suspense>
        )
      }
      debrief={
        // The 60-second debrief once it's over (guide 27).
        !insights && event.status !== "draft" && (
          <Suspense fallback={<div aria-hidden="true" className="mt-6 h-[420px] animate-pulse rounded-[28px] bg-forest-950/5" />}>
            <IvyDebrief ctx={ctx} eventId={event.id} />
          </Suspense>
        )
      }
      can={can}
    />
  );
}


/** A listing's state, as the listings table shows it. */
const LISTING_STATUS = {
  live: { text: "Live", icon: "fa-solid fa-circle-check", className: "text-brand-600" },
  filling: { text: "In progress", icon: "fa-regular fa-pen-to-square", className: "text-gold-700" },
  failed: { text: "Not finished", icon: "fa-regular fa-circle-exclamation", className: "text-[#B42318]" },
} as const;

const BOOKING_STATUS = {
  attending: "bg-brand-50 text-brand-700",
  cancelled: "bg-ink-100 text-ink-700",
  refunded: "bg-gold-100 text-gold-700",
} as const;


const hostOf = (url: string) => {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
};

const FORMAT_LABEL = { in_person: "In person", online: "Online", hybrid: "Hybrid" } as const;

type DetailProps = {
  event: EventDto;
  workspaceSlug: string;
  guests: Awaited<ReturnType<typeof listGuests>>;
  /** Registered guests per source ("page", "eventbrite", ...). */
  bySource: Awaited<ReturnType<typeof guestsBySource>>;
  /** Payments taken on the event page through Paystack. */
  online: EventPaymentsDto;
  /** The event on other platforms (listed with the extension), with the guests read back from each. */
  listings: ListingDto[];
  /** Platforms the extension can list on. */
  listable: Set<string>;
  /** People who booked on other platforms, as each platform last showed them. */
  booked: PlatformAttendeeDto[];
  /** The organiser's own websites and forms people come in from (D-73). */
  own: OwnSourceDto[];
  insights: EventInsightsDto | null;
  /** Ivy's written read, shown above the insight cards. */
  brief: ReactNode;
  /** What Ivy noticed about this event (upcoming events). */
  watching: ReactNode;
  /** The 60-second debrief (past events). */
  debrief: ReactNode;
  can: { write: boolean; import: boolean; export: boolean; list: boolean };
};

function Detail({ event: e, workspaceSlug, guests, bySource, online, listings, listable, booked, own, insights, brief, watching, debrief, can }: DetailProps) {
  // Platforms ticked in the builder, then any listed without being ticked.
  const platforms = [...new Set([...e.platforms, ...listings.map((l) => l.platform)])];
  const revenue = e.tickets.reduce((sum, t) => sum + t.sold * t.priceMinor, 0);
  const days = e.startsAt ? daysUntil(e.startsAt, e.timezone) : null;
  const endTime =
    e.endsAt && e.endsLocal?.slice(0, 10) === e.startsLocal?.slice(0, 10)
      ? new Intl.DateTimeFormat("en-US", { timeZone: e.timezone, hour: "numeric", minute: "2-digit" }).format(new Date(e.endsAt))
      : null;
  const when = whenLine(e);
  const regPct = e.capacity ? Math.min(100, Math.round((e.registered / e.capacity) * 100)) : 0;
  // The event's public page (/e/<workspace>/<event>). Drafts have none yet.
  const pagePath = `/e/${workspaceSlug}/${e.slug}`;
  const pageLink = `${env.APP_URL.replace(/\/$/, "")}${pagePath}`;
  const pageUrl = pageLink.replace(/^https?:\/\//, "");
  const hasPage = e.status !== "draft";
  const category = e.category ? EVENT_CATEGORIES[e.category as keyof typeof EVENT_CATEGORIES] : null;

  // "Before the day": what we can tell from the event itself is pre-ticked; the rest are the organiser's own ticks.
  const checklist = [
    { label: "Venue confirmed", done: e.format === "online" || !!e.venueName },
    { label: "Listed on 4+ platforms", done: listings.filter((l) => l.status === "live").length >= 4 },
    { label: "Reminder emails scheduled", done: false },
    // Ticked when every speaker has a bio; with no speakers yet, a link to add them.
    e.speakers.length > 0 && e.speakers.every((p) => p.bio)
      ? { label: "Speakers' bios collected", done: true }
      : { label: "Speakers' bios collected", done: false, action: { href: `/events/${e.id}/edit#s-speakers`, text: e.speakers.length ? "Add bios" : "Add" } },
    { label: "Door staff invited to check-in", done: false, action: { href: "/settings", text: "Invite" } },
    { label: "Post-event survey ready", done: false, action: { href: "/emails", text: "Set up" } },
  ];
  const checked = checklist.filter((c) => c.done).length;

  return (
    <>
        {/* ============ <EventHero /> ============ */}
        <section className="relative isolate mt-4 overflow-hidden rounded-[32px] bg-forest-950 text-white">
          <Image preload src={coverImage(e.cover)} alt="" width={1600} height={800} className="absolute inset-0 -z-20 h-full w-full object-cover" sizes="100vw" />
          <div aria-hidden="true" className="absolute inset-0 -z-10 bg-gradient-to-t from-forest-950 via-forest-950/70 to-forest-950/20" />
          <div className="flex min-h-[300px] flex-col justify-end p-6 sm:p-8 lg:min-h-[340px]">
            <div className="flex flex-wrap gap-2">
              {e.phase === "live" && (
                <span className="flex items-center gap-1.5 rounded-full bg-brand-500 px-3 py-1 text-xs font-bold">
                  <span className="h-1.5 w-1.5 rounded-full bg-white" />
                  Live
                </span>
              )}
              {e.phase === "draft" && (
                <span className="flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-xs font-bold backdrop-blur">
                  <i className="fa-regular fa-pen text-[10px]" />
                  Draft
                </span>
              )}
              {(e.phase === "past" || e.phase === "archived") && (
                <span className="rounded-full bg-ink-100 px-3 py-1 text-xs font-bold text-ink-700">
                  {e.phase === "past" ? "Ended" : "Archived"}
                </span>
              )}
              <span className="rounded-full bg-white/15 px-3 py-1 text-xs font-medium backdrop-blur">
                {[category?.split(" / ")[0], FORMAT_LABEL[e.format]].filter(Boolean).join(" · ")}
              </span>
              {days !== null && days >= 0 && e.phase !== "past" && (
                <span className="rounded-full bg-gold-400 px-3 py-1 text-xs font-bold text-forest-950">
                  {days === 0 ? "Today" : days === 1 ? "Tomorrow" : `${days} days to go`}
                </span>
              )}
            </div>
            <div className="mt-4 flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
              <div>
                <h1 className="max-w-2xl text-[34px] font-bold leading-[1.05] tracking-tight sm:text-5xl">
                  {e.title}
                </h1>
                <p className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm text-white/70">
                  <span>
                    <i className="fa-regular fa-calendar mr-1.5" />
                    {when ? (endTime ? `${when} – ${endTime}` : when) : "Date not set"}
                  </span>
                  <span>
                    <i className="fa-regular fa-location-dot mr-1.5" />
                    {placeLine(e) ?? "Venue not set"}
                  </span>
                </p>
              </div>
              <div className="flex flex-wrap gap-2 lg:shrink-0 lg:flex-nowrap">
                {e.phase !== "archived" && (
                  <Link href={`/events/${e.id}/edit`} className="inline-flex items-center gap-2 rounded-full bg-white px-5 py-2.5 text-sm font-semibold text-forest-950 transition hover:bg-gold-300">
                    <i className="fa-regular fa-pen" />
                    {e.phase === "draft" ? "Continue editing" : "Edit event"}
                  </Link>
                )}
                {hasPage ? (
                  <a href={pagePath} target="_blank" rel="noopener" className="inline-flex items-center gap-2 rounded-full px-4 py-2.5 text-sm font-medium ring-1 ring-white/30 backdrop-blur transition hover:bg-white/10">
                    <i className="fa-regular fa-arrow-up-right-from-square text-xs" />
                    Open page
                  </a>
                ) : (
                  <span title="Publish the event to open its page" aria-disabled="true" className="inline-flex cursor-not-allowed items-center gap-2 rounded-full px-4 py-2.5 text-sm font-medium opacity-50 ring-1 ring-white/30">
                    <i className="fa-regular fa-arrow-up-right-from-square text-xs" />
                    Open page
                  </span>
                )}
                <CopyButton text={pageLink} disabled={!hasPage} title={hasPage ? undefined : "Publish the event to get its link"} className="inline-flex items-center gap-2 rounded-full px-4 py-2.5 text-sm font-medium ring-1 ring-white/30 backdrop-blur transition hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent">
                  <i className="fa-regular fa-link-simple" />
                  Copy link
                </CopyButton>
                <button type="button" aria-label="More actions" className="grid h-10 w-10 place-items-center rounded-full ring-1 ring-white/30 backdrop-blur transition hover:bg-white/10">
                  <i className="fa-regular fa-ellipsis" />
                </button>
              </div>
            </div>
          </div>
        </section>
        {/* section tabs (anchors) */}
        <nav aria-label="Event sections" className="iv-noscroll sticky top-[72px] z-20 -mx-4 mt-6 flex gap-1 overflow-x-auto bg-paper/90 px-4 py-2 text-sm font-semibold backdrop-blur sm:mx-0 sm:px-0">
          <a href="#overview" className="shrink-0 rounded-full bg-forest-900 px-4 py-2 text-white">
            Overview
          </a>
          {insights && (
            <a href="#ivy" className="shrink-0 rounded-full px-4 py-2 text-ink-500 hover:text-forest-900">
              <i className="fa-solid fa-sparkles mr-1.5 text-gold-500" />
              Ivy
            </a>
          )}
          <a href="#listings" className="shrink-0 rounded-full px-4 py-2 text-ink-500 hover:text-forest-900">
            Listings
          </a>
          <a href="#guests" className="shrink-0 rounded-full px-4 py-2 text-ink-500 hover:text-forest-900">
            Guests{" "}
            <span className="opacity-60">
              {e.registered}
            </span>
          </a>
          <a href="#tickets" className="shrink-0 rounded-full px-4 py-2 text-ink-500 hover:text-forest-900">
            Tickets
          </a>
          <a href="#emails" className="shrink-0 rounded-full px-4 py-2 text-ink-500 hover:text-forest-900">
            Emails
          </a>
          <Link href={`/checkin/${e.slug}`} className="shrink-0 rounded-full px-4 py-2 text-ink-500 hover:text-forest-900">
            Check-in{" "}
            <i className="fa-regular fa-arrow-up-right text-[10px]" />
          </Link>
        </nav>
        {/* ============ KPIs ============ */}
        <div id="overview" className="mt-4 grid scroll-mt-40 grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          <div className="rounded-3xl bg-white p-5 ring-1 ring-forest-900/10 sm:p-6">
            <p className="text-sm text-ink-500">
              Registered
            </p>
            <p className="mt-3 font-display text-4xl font-bold text-forest-900">
              {e.registered}
              {e.capacity !== null && (
                <>
                  {" "}
                  <span className="text-lg font-medium text-ink-300">
                    / {e.capacity}
                  </span>
                </>
              )}
            </p>
            <div className="mt-3 h-2 rounded-full bg-paper">
              <div className="h-full rounded-full bg-brand-500" style={{ width: `${regPct}%` }} />
            </div>
          </div>
          <div className="rounded-3xl bg-white p-5 ring-1 ring-forest-900/10 sm:p-6">
            <p className="text-sm text-ink-500">
              Ticket revenue
            </p>
            <p className="mt-3 font-display text-4xl font-bold text-forest-900">
              {money(revenue, e.currency, false)}
            </p>
            <p className="mt-2 text-xs text-ink-500">
              {online.paid > 0
                ? `${money(online.collectedMinor, online.currency, false)} paid online · ${online.paid} ${online.paid === 1 ? "order" : "orders"}`
                : "across all platforms"}
              {online.refunded > 0 && ` · ${online.refunded} refunded`}
            </p>
            {online.refundFailed > 0 && (
              <p role="alert" className="mt-2 rounded-xl bg-[#FDECEC] px-3 py-2 text-xs font-medium text-[#B42318]">
                {online.refundFailed} {online.refundFailed === 1 ? "payment needs" : "payments need"} refunding by hand in Paystack: the event was full and the
                automatic refund failed.
              </p>
            )}
          </div>
          <div className="rounded-3xl bg-white p-5 ring-1 ring-forest-900/10 sm:p-6">
            <p className="text-sm text-ink-500">
              Page visits
            </p>
            <p className="mt-3 font-display text-4xl font-bold text-forest-900">
              —
            </p>
            <p className="mt-2 text-xs text-ink-500">
              Counted once your page is live
            </p>
          </div>
          <div className="rounded-3xl bg-forest-900 p-5 text-white sm:p-6">
            <p className="text-sm text-white/60">
              Email open rate
            </p>
            <p className="mt-3 font-display text-4xl font-bold">
              —
            </p>
            <p className="mt-2 text-xs text-white/55">
              No emails sent yet
            </p>
          </div>
        </div>
        {watching}
        {debrief}
        {insights && (
          <IvyInsights
            insights={insights}
            eventId={e.id}
            currency={e.currency}
            timezone={e.timezone}
            brief={brief}
          />
        )}
        <div className="mt-6 grid gap-6 xl:grid-cols-[1.6fr_1fr]">
          {/* ============ <EventListings /> one event, every platform ============ */}
          <section id="listings" className="scroll-mt-40 rounded-[28px] bg-white p-6 ring-1 ring-forest-900/10 sm:p-7">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-xl font-bold text-forest-900">
                  Where it&apos;s listed
                </h2>
                <p className="text-sm text-ink-500">
                  {platforms.length
                    ? `One event in Iventis, ${platforms.length + 1} listings out there. Guests who book on a platform join your list when the extension reads it.`
                    : "One event in Iventis, on your own page."}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-3">
                <Link href="/sync" className="text-sm font-semibold text-brand-600 hover:text-brand-700">
                  Sync settings
                </Link>
                <OpenExtension eventId={e.id} />
              </div>
            </div>
            <div className="iv-scroll -mx-6 mt-5 overflow-x-auto px-6 sm:-mx-7 sm:px-7">
              <table className="w-full min-w-[560px] text-left text-sm">
                <thead className="text-xs uppercase tracking-wider text-ink-500">
                  <tr className="border-b border-ink-100">
                    <th className="pb-3 font-medium">
                      Platform
                    </th>
                    <th className="pb-3 font-medium">
                      Sign-ups
                    </th>
                    <th className="pb-3 font-medium">
                      Status
                    </th>
                    <th className="pb-3">
                      <span className="sr-only">
                        Actions
                      </span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ink-100">
                  <tr>
                    <td className="py-3.5">
                      <div className="flex items-center gap-3">
                        <span className="grid h-9 w-9 place-items-center rounded-xl bg-brand-500 text-white">
                          <i className="fa-regular fa-globe" />
                        </span>
                        <div>
                          <b className="block text-forest-900">
                            Your page
                          </b>
                          <span className="text-xs text-ink-500">
                            {pageUrl}
                          </span>
                        </div>
                      </div>
                    </td>
                    <td className="py-3.5">
                      <b className="font-display text-lg text-forest-900">
                        {bySource.page ?? 0}
                      </b>
                    </td>
                    <td className="py-3.5">
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-brand-600">
                        <i className="fa-solid fa-circle-check" />
                        Source
                      </span>
                    </td>
                    <td className="py-3.5 text-right">
                      <a href={hasPage ? pagePath : `/events/${e.id}/edit#s-publish`} target={hasPage ? "_blank" : undefined} rel="noopener" aria-label="Open your page" className="inline-grid h-8 w-8 place-items-center rounded-full text-ink-500 hover:bg-paper">
                        <i className="fa-regular fa-arrow-up-right-from-square text-xs" />
                      </a>
                    </td>
                  </tr>
                  {platforms.map((p) => {
                    const listing = listings.find((l) => l.platform === p);
                    const row = platformMark(p, listing?.platformName);
                    const status = listing ? LISTING_STATUS[listing.status] : null;
                    const fromPlatform = listing?.guests.readAt ? listing.guests.attending : (bySource[p as keyof typeof bySource] ?? 0);
                    return (
                      <tr key={p}>
                        <td className="py-3.5">
                          <div className="flex items-center gap-3">
                            <span className={`grid h-9 w-9 place-items-center rounded-xl text-white ${row.className}`}>
                              {row.content}
                            </span>
                            <div>
                              <b className="block text-forest-900">
                                {row.name}
                              </b>
                              <span className="text-xs text-ink-500">
                                {listing?.url ? hostOf(listing.url) : listing ? "Listing in progress" : "Waiting for the extension"}
                              </span>
                            </div>
                          </div>
                        </td>
                        <td className="py-3.5">
                          {fromPlatform ? (
                            <b className="font-display text-lg text-forest-900">
                              {fromPlatform}
                            </b>
                          ) : (
                            <b className="font-display text-lg text-ink-300">
                              —
                            </b>
                          )}
                          {listing?.status === "live" && (
                            <span className="block text-xs text-ink-500">
                              {listing.guests.readAt
                                ? `read ${timeAgo(listing.guests.readAt)}${listing.guests.cancelled + listing.guests.refunded ? ` · ${listing.guests.cancelled + listing.guests.refunded} cancelled` : ""}`
                                : "not read yet"}
                            </span>
                          )}
                        </td>
                        <td className="py-3.5">
                          {status ? (
                            <span className={`inline-flex items-center gap-1 text-xs font-semibold ${status.className}`}>
                              <i className={status.icon} />
                              {status.text}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-xs font-semibold text-ink-500">
                              <i className="fa-regular fa-clock" />
                              Not listed yet
                            </span>
                          )}
                        </td>
                        <td className="py-3.5 text-right">
                          {!listing && can.list && listable.has(p) && <OpenExtension eventId={e.id} size="sm" label={`List on ${row.name}`} />}
                          {listing?.url && (
                            <a href={listing.url} target="_blank" rel="noopener noreferrer" aria-label={`Open the listing on ${row.name}`} className="inline-grid h-8 w-8 place-items-center rounded-full text-ink-500 hover:bg-paper">
                              <i className="fa-regular fa-arrow-up-right-from-square text-xs" />
                            </a>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <Link href={`/events/${e.id}/edit#s-publish`} className="mt-4 flex w-full items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-forest-900/15 py-3 text-sm font-semibold text-forest-900 transition hover:border-brand-400">
              <i className="fa-regular fa-plus" />
              List on another platform
            </Link>
          </section>
          {/* ============ <EventChecklist /> ============ */}
          <section className="rounded-[28px] bg-forest-900 p-6 xl:self-start text-white sm:p-7">
            <div className="flex items-center justify-between">
              <h2 className="text-xl font-bold">
                Before the day
              </h2>
              <span className="rounded-full bg-white/10 px-3 py-1 text-xs font-semibold">
                {checked} of {checklist.length}
              </span>
            </div>
            <div className="mt-3 h-1.5 rounded-full bg-white/10">
              <div className="h-full rounded-full bg-gold-400" style={{ width: `${Math.round((checked / checklist.length) * 100)}%` }} />
            </div>
            <ul className="mt-5 space-y-2">
              {checklist.map((c) => (
                <li key={c.label}>
                  <label className="flex cursor-pointer items-center gap-3 rounded-2xl bg-white/[.06] p-3 text-sm">
                    <input type="checkbox" defaultChecked={c.done} className="peer h-5 w-5 accent-brand-500" />
                    <span className="flex-1 peer-checked:text-white/45 peer-checked:line-through">
                      {c.label}
                    </span>
                    {c.action && (
                      <Link href={c.action.href} className="text-xs font-semibold text-gold-300">
                        {c.action.text}
                      </Link>
                    )}
                  </label>
                </li>
              ))}
            </ul>
          </section>
        </div>
        {/* ============ <GuestsTable /> ============ */}
        <GuestsSection
          event={{ id: e.id, title: e.title, timezone: e.timezone, open: e.status !== "archived" }}
          tickets={e.tickets.map(({ id, name, capacity, sold }) => ({ id, name, capacity, sold }))}
          initial={guests}
          can={can}
        />
        <OwnForms eventId={e.id} initial={own} canManage={can.import && e.status !== "archived"} />
        {booked.length > 0 && <BookedElsewhere booked={booked} listings={listings} own={own} currency={e.currency} timezone={e.timezone} />}
        <div className="mt-6 grid gap-6 lg:grid-cols-2">
          {/* ============ <TicketBreakdown /> ============ */}
          <section id="tickets" className="scroll-mt-40 rounded-[28px] bg-white p-6 ring-1 ring-forest-900/10 sm:p-7">
            <h2 className="text-xl font-bold text-forest-900">
              Tickets
            </h2>
            <p className="text-sm text-ink-500">
              Sold across every platform
            </p>
            {e.tickets.length === 0 ? (
              <p className="mt-6 text-sm text-ink-500">
                No ticket types yet.{" "}
                <Link href={`/events/${e.id}/edit#s-tickets`} className="font-semibold text-brand-600 hover:text-brand-700">
                  Add tickets
                </Link>
              </p>
            ) : (
              <ul className="mt-6 space-y-5">
                {e.tickets.map((t) => {
                  const pill =
                    t.saleState === "sold_out"
                      ? "Sold out"
                      : t.saleState === "ended"
                        ? "Sales ended"
                        : t.saleState === "scheduled" && t.salesStart
                          ? `Opens ${new Intl.DateTimeFormat("en-GB", { timeZone: e.timezone, day: "numeric", month: "short" }).format(new Date(t.salesStart))}`
                          : null;
                  const pct = t.capacity ? Math.min(100, Math.round((t.sold / t.capacity) * 100)) : 0;
                  return (
                    <li key={t.id}>
                      <div className="flex items-center justify-between text-sm">
                        <span className="font-medium text-forest-900">
                          {t.name} · {money(t.priceMinor, e.currency)}
                        </span>
                        <span className="text-ink-500">
                          <b className="text-forest-900">
                            {t.sold}
                          </b>
                          {t.capacity !== null && <>{" "}/ {t.capacity}</>}
                          {pill && (
                            <>
                              {" "}
                              <span className={`ml-1 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${t.saleState === "scheduled" ? "bg-gold-100 text-gold-700" : "bg-forest-900 text-gold-400"}`}>
                                {pill}
                              </span>
                            </>
                          )}
                        </span>
                      </div>
                      <div className="mt-2 h-3 rounded-full bg-paper">
                        <div className="h-full rounded-full bg-brand-500" style={{ width: `${pct}%` }} />
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
          {/* ============ <EventEmails /> ============ */}
          <section id="emails" className="scroll-mt-40 rounded-[28px] bg-white p-6 ring-1 ring-forest-900/10 sm:p-7">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-xl font-bold text-forest-900">
                  Emails for this event
                </h2>
                <p className="text-sm text-ink-500">
                  No sequence yet
                </p>
              </div>
              <Link href="/emails" className="text-sm font-semibold text-brand-600 hover:text-brand-700">
                Set up
              </Link>
            </div>
            <div className="mt-5 rounded-2xl bg-paper p-6 text-center">
              <i className="fa-regular fa-envelope-open-text text-3xl text-ink-300" />
              <p className="mt-3 text-sm text-ink-500">
                Confirmation, reminder and thank-you emails for this event will show here once email follow-ups are switched on.
              </p>
            </div>
          </section>
        </div>
    </>
  );
}

/**
 * People who booked on other platforms, or came in from the organiser's own
 * websites and forms (D-73), as each last showed them
 * (read back by the extension, D-72): ticket, what they paid, when, their
 * status there and their answers to the organiser's questions. Attending
 * ones are also on the guest list above.
 */
function BookedElsewhere({ booked, listings, own, currency, timezone }: { booked: PlatformAttendeeDto[]; listings: ListingDto[]; own: OwnSourceDto[]; currency: string; timezone: string }) {
  const SHOW = 12;
  const name = (b: PlatformAttendeeDto) =>
    b.ownSourceId
      ? (own.find((o) => o.id === b.ownSourceId)?.name ?? "Your own form")
      : (PLATFORM_MARKS[b.platform]?.name ?? listings.find((l) => l.platform === b.platform)?.platformName ?? b.platform);
  const when = (iso: string) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: timezone }).format(new Date(iso));
  return (
    <section id="booked" className="mt-6 scroll-mt-40 rounded-[28px] bg-white p-6 ring-1 ring-forest-900/10 sm:p-7">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-forest-900">
            Booked elsewhere
          </h2>
          <p className="text-sm text-ink-500">
            From other platforms and your own forms: {booked.filter((b) => b.status === "attending").length} attending,{" "}
            {booked.filter((b) => b.status !== "attending").length} cancelled or refunded. Attending people are on your guest list and can be checked in.
          </p>
        </div>
      </div>
      <div className="iv-scroll -mx-6 mt-5 overflow-x-auto px-6 sm:-mx-7 sm:px-7">
        <table className="w-full min-w-[760px] text-left text-sm">
          <thead className="text-xs uppercase tracking-wider text-ink-500">
            <tr className="border-b border-ink-100">
              <th className="pb-3 font-medium">Person</th>
              <th className="pb-3 font-medium">Where</th>
              <th className="pb-3 font-medium">Ticket</th>
              <th className="pb-3 font-medium">Paid</th>
              <th className="pb-3 font-medium">Booked</th>
              <th className="pb-3 font-medium">Status</th>
              <th className="pb-3 font-medium">Answers</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-ink-100">
            {booked.slice(0, SHOW).map((b) => (
              <tr key={b.id} className="align-top">
                <td className="py-3">
                  <b className="block text-forest-900">{b.name}</b>
                  <span className="text-xs text-ink-500">{b.email}{b.phone ? ` · ${b.phone}` : ""}</span>
                </td>
                <td className="py-3 text-ink-700">{name(b)}</td>
                <td className="py-3 text-ink-700">{b.ticket ?? "—"}</td>
                <td className="py-3 text-ink-700">{b.amountPaidMinor === null ? "—" : money(b.amountPaidMinor, b.currency ?? currency)}</td>
                <td className="py-3 text-ink-700">{b.orderedAt ? when(b.orderedAt) : "—"}</td>
                <td className="py-3">
                  <span className={`rounded-full px-2.5 py-1 text-xs font-semibold capitalize ${BOOKING_STATUS[b.status]}`}>{b.status}</span>
                </td>
                <td className="py-3 text-xs text-ink-700">
                  {Object.entries(b.answers).length
                    ? Object.entries(b.answers).map(([q, a]) => (
                        <span key={q} className="block">
                          <span className="text-ink-500">{q}:</span> {a}
                        </span>
                      ))
                    : "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {booked.length > SHOW && (
        <p className="mt-3 text-xs text-ink-500">
          And {booked.length - SHOW} more. Everyone attending is in the guest list above, marked with their platform.
        </p>
      )}
    </section>
  );
}
