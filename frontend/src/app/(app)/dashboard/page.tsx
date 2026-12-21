import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import dinnerSocialImg from "@/assets/images/dinner-social.jpg";
import festivalPhonesImg from "@/assets/images/festival-phones.jpg";
import keynoteScreenImg from "@/assets/images/keynote-screen.jpg";
import meetupAudienceImg from "@/assets/images/meetup-audience.jpg";
import peopleP3Img from "@/assets/images/people/p3.jpg";
import peopleP6Img from "@/assets/images/people/p6.jpg";
import { ChoiceOption, ChoiceScope } from "@/components/ui/choice";
import { Tooltip } from "@/components/ui/Tooltip";

export const metadata: Metadata = {
  title: { absolute: "Dashboard · Iventis" },
};

export default function DashboardPage() {
  return (
    <>
    <main className="px-4 py-8 sm:px-6 lg:px-8 lg:py-10">
      <div className="mx-auto max-w-[1320px]">
        {/* ============ <PageHeader /> ============ */}
        <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-sm font-medium text-ink-500">
              Wednesday, 11 November
            </p>
            <h1 className="mt-1 text-[32px] font-bold leading-tight tracking-tight text-forest-900 sm:text-4xl">
              Good morning, Amara{" "}
              <span className="inline-block origin-bottom-right">
                👋
              </span>
            </h1>
            <p className="mt-1 text-ink-500">
              4 events coming up · 126 new registrations since Monday
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2 sm:flex-nowrap">
            <ChoiceScope name="range" initial="1">
            <div data-tabs="range" role="tablist" aria-label="Date range" className="inline-flex rounded-full bg-white p-1 text-sm font-semibold ring-1 ring-forest-900/10">
              <ChoiceOption scope="range" value="0" role="tab" className="rounded-full px-3.5 py-2 text-ink-500 transition aria-selected:bg-forest-900 aria-selected:text-white">
                7d
              </ChoiceOption>
              <ChoiceOption scope="range" value="1" role="tab" className="rounded-full px-3.5 py-2 text-ink-500 transition aria-selected:bg-forest-900 aria-selected:text-white">
                14d
              </ChoiceOption>
              <ChoiceOption scope="range" value="2" role="tab" className="rounded-full px-3.5 py-2 text-ink-500 transition aria-selected:bg-forest-900 aria-selected:text-white">
                30d
              </ChoiceOption>
            </div>
            </ChoiceScope>
            <button type="button" className="inline-flex items-center gap-2 rounded-full bg-white px-4 py-2.5 text-sm font-semibold text-forest-900 ring-1 ring-forest-900/10 transition hover:ring-forest-900/30">
              <i className="fa-regular fa-arrows-rotate text-brand-500" />
              Sync all
            </button>
          </div>
        </div>
        {/* ============ <KpiRow /> ============ */}
        <div className="mt-8 grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
          <div className="rounded-3xl bg-forest-900 p-5 text-white sm:p-6">
            <div className="flex items-center justify-between">
              <p className="text-sm text-white/60">
                Registrations
              </p>
              <i className="fa-regular fa-user-plus text-brand-300" />
            </div>
            <p className="mt-4 font-display text-4xl font-bold sm:text-5xl">
              386
            </p>
            <p className="mt-2 flex flex-wrap items-center gap-2 text-xs text-white/50">
              <span className="rounded-full bg-brand-500/25 px-2 py-0.5 font-semibold text-brand-300">
                <i className="fa-solid fa-arrow-up text-[10px]" />
                {" "}24%
              </span>
              vs previous 14 days
            </p>
          </div>
          <div className="rounded-3xl bg-white p-5 ring-1 ring-forest-900/10 sm:p-6">
            <div className="flex items-center justify-between">
              <p className="text-sm text-ink-500">
                Upcoming events
              </p>
              <i className="fa-regular fa-calendar-star text-brand-500" />
            </div>
            <p className="mt-4 font-display text-4xl font-bold text-forest-900 sm:text-5xl">
              4
            </p>
            <p className="mt-2 text-xs text-ink-500">
              Next in 17 days
            </p>
          </div>
          <div className="rounded-3xl bg-white p-5 ring-1 ring-forest-900/10 sm:p-6">
            <div className="flex items-center justify-between">
              <p className="text-sm text-ink-500">
                Emails sent
              </p>
              <i className="fa-regular fa-paper-plane-top text-brand-500" />
            </div>
            <p className="mt-4 font-display text-4xl font-bold text-forest-900 sm:text-5xl">
              2,148
            </p>
            <p className="mt-2 text-xs text-ink-500">
              <b className="text-forest-900">
                68%
              </b>
              {" "}opened ·{" "}
              <b className="text-forest-900">
                21%
              </b>
              {" "}clicked
            </p>
          </div>
          <div className="rounded-3xl bg-gold-400 p-5 text-forest-950 sm:p-6">
            <div className="flex items-center justify-between">
              <p className="text-sm text-forest-950/70">
                Contacts
              </p>
              <i className="fa-regular fa-address-book" />
            </div>
            <p className="mt-4 font-display text-4xl font-bold sm:text-5xl">
              3,284
            </p>
            <p className="mt-2 text-xs text-forest-950/70">
              <b>
                +212
              </b>
              {" "}new this month
            </p>
          </div>
        </div>
        {/* ============ next up + sync health ============ */}
        <div className="mt-6 grid gap-6 xl:grid-cols-[1.6fr_1fr]">
          {/* <NextEventCard /> */}
          <article className="relative isolate overflow-hidden rounded-[32px] bg-forest-950 text-white">
            <Image preload src={keynoteScreenImg} alt="" className="absolute inset-0 -z-20 h-full w-full object-cover" sizes="100vw" />
            <div aria-hidden="true" className="absolute inset-0 -z-10 bg-gradient-to-r from-forest-950 via-forest-950/85 to-forest-950/30" />
            <div className="flex h-full flex-col p-6 sm:p-8">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-full bg-gold-400 px-3 py-1 text-xs font-bold uppercase text-forest-950">
                  Next up
                </span>
                <span className="flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-xs font-medium backdrop-blur">
                  <span className="h-1.5 w-1.5 rounded-full bg-brand-300" />
                  Live on 4 platforms
                </span>
              </div>
              <h2 className="mt-5 max-w-md text-3xl font-bold leading-tight sm:text-4xl">
                Lagos Product Summit 2026
              </h2>
              <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-white/65">
                <span>
                  <i className="fa-regular fa-calendar mr-1.5" />
                  Sat 28 Nov · 9:00 AM
                </span>
                <span>
                  <i className="fa-regular fa-location-dot mr-1.5" />
                  Landmark Centre, Lagos
                </span>
              </p>
              {/* countdown */}
              <div className="mt-7 flex gap-2 sm:gap-3">
                <div className="w-[68px] rounded-2xl bg-white/10 py-3 text-center ring-1 ring-white/10 backdrop-blur">
                  <p className="font-display text-3xl font-bold">
                    17
                  </p>
                  <p className="text-[11px] uppercase tracking-wider text-white/50">
                    days
                  </p>
                </div>
                <div className="w-[68px] rounded-2xl bg-white/10 py-3 text-center ring-1 ring-white/10 backdrop-blur">
                  <p className="font-display text-3xl font-bold">
                    06
                  </p>
                  <p className="text-[11px] uppercase tracking-wider text-white/50">
                    hours
                  </p>
                </div>
                <div className="w-[68px] rounded-2xl bg-white/10 py-3 text-center ring-1 ring-white/10 backdrop-blur">
                  <p className="font-display text-3xl font-bold">
                    42
                  </p>
                  <p className="text-[11px] uppercase tracking-wider text-white/50">
                    mins
                  </p>
                </div>
              </div>
              <div className="mt-auto pt-8">
                <div className="flex items-end justify-between text-sm">
                  <span>
                    <b className="font-display text-2xl">
                      412
                    </b>
                    <span className="text-white/55">
                      {" "}/ 500 registered
                    </span>
                  </span>
                  <span className="text-white/55">
                    82% full
                  </span>
                </div>
                <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-white/15">
                  <div className="h-full w-[82%] rounded-full bg-gradient-to-r from-brand-400 to-gold-400" />
                </div>
                <div className="mt-6 flex flex-wrap gap-2">
                  <Link href="/events/lagos-product-summit-2026" className="inline-flex items-center gap-2 rounded-full bg-white px-5 py-2.5 text-sm font-semibold text-forest-950 transition hover:bg-gold-300">
                    Manage event{" "}
                    <i className="fa-regular fa-arrow-right text-xs" />
                  </Link>
                  <a href="#" className="inline-flex items-center gap-2 rounded-full px-4 py-2.5 text-sm font-medium text-white ring-1 ring-white/25 transition hover:bg-white/10">
                    <i className="fa-regular fa-arrow-up-right-from-square text-xs" />
                    Open page
                  </a>
                </div>
              </div>
            </div>
          </article>
          {/* <SyncHealth /> */}
          <section className="rounded-[32px] bg-white p-6 ring-1 ring-forest-900/10 sm:p-7">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-xl font-bold text-forest-900">
                  Sync health
                </h2>
                <p className="text-sm text-ink-500">
                  Iventis is your source of truth
                </p>
              </div>
              <Link href="/sync" className="text-sm font-semibold text-brand-600 hover:text-brand-700">
                Details
              </Link>
            </div>
            <ul className="mt-5 space-y-2.5">
              <li className="flex items-center gap-3 rounded-2xl bg-paper p-3">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#F05537] text-xs font-bold text-white">
                  eb
                </span>
                <span className="min-w-0 flex-1">
                  <b className="block text-sm text-forest-900">
                    Eventbrite
                  </b>
                  <span className="text-xs text-ink-500">
                    Synced 2 min ago · 212 sign-ups
                  </span>
                </span>
                <span className="flex items-center gap-1 text-xs font-semibold text-brand-600">
                  <i className="fa-solid fa-circle-check" />
                  In sync
                </span>
              </li>
              <li className="flex items-center gap-3 rounded-2xl bg-paper p-3">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-forest-950 text-xs font-bold text-white">
                  lu
                </span>
                <span className="min-w-0 flex-1">
                  <b className="block text-sm text-forest-900">
                    Luma
                  </b>
                  <span className="text-xs text-ink-500">
                    Synced 5 min ago · 97 sign-ups
                  </span>
                </span>
                <span className="flex items-center gap-1 text-xs font-semibold text-brand-600">
                  <i className="fa-solid fa-circle-check" />
                  In sync
                </span>
              </li>
              <li className="flex items-center gap-3 rounded-2xl bg-gold-100 p-3 ring-1 ring-gold-300">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#ED1C40] text-white">
                  <i className="fa-brands fa-meetup" />
                </span>
                <span className="min-w-0 flex-1">
                  <b className="block text-sm text-forest-900">
                    Meetup
                  </b>
                  <span className="text-xs text-ink-700">
                    Venue changed in Iventis, not yet pushed
                  </span>
                </span>
                <button type="button" className="rounded-full bg-forest-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-forest-800">
                  <i className="fa-regular fa-triangle-exclamation mr-1 text-gold-400" />
                  Push
                </button>
              </li>
              <li className="flex items-center gap-3 rounded-2xl bg-paper p-3">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand-500 text-white">
                  <i className="fa-regular fa-globe" />
                </span>
                <span className="min-w-0 flex-1">
                  <b className="block text-sm text-forest-900">
                    Your page
                  </b>
                  <span className="text-xs text-ink-500">
                    summit.lagosfounders.com · 103 sign-ups
                  </span>
                </span>
                <span className="flex items-center gap-1 text-xs font-semibold text-brand-600">
                  <i className="fa-solid fa-circle-check" />
                  Live
                </span>
              </li>
            </ul>
          </section>
        </div>
        {/* ============ charts ============ */}
        <div className="mt-6 grid gap-6 xl:grid-cols-[1.6fr_1fr]">
          {/* <RegistrationsChart /> single series: title names it, no legend */}
          <section className="rounded-[32px] bg-white p-6 ring-1 ring-forest-900/10 sm:p-7">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-xl font-bold text-forest-900">
                  Registrations per day
                </h2>
                <p className="text-sm text-ink-500">
                  All events, all platforms · last 14 days
                </p>
              </div>
              <p className="text-right">
                <span className="font-display text-3xl font-bold text-forest-900">
                  386
                </span>
                <span className="block text-xs text-ink-500">
                  total
                </span>
              </p>
            </div>
            <div className="relative mt-8" data-chart="">
              {/* recessive gridlines */}
              <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 flex h-52 flex-col justify-between">
                <div className="flex items-center gap-2">
                  <span className="w-6 text-right text-[11px] text-ink-300">
                    50
                  </span>
                  <span className="h-px flex-1 bg-ink-100" />
                </div>
                <div className="flex items-center gap-2">
                  <span className="w-6 text-right text-[11px] text-ink-300">
                    25
                  </span>
                  <span className="h-px flex-1 bg-ink-100" />
                </div>
                <div className="flex items-center gap-2">
                  <span className="w-6 text-right text-[11px] text-ink-300">
                    0
                  </span>
                  <span className="h-px flex-1 bg-ink-300" />
                </div>
              </div>
              {/* bars: height = value / 50 */}
              <div className="relative ml-8 flex h-52 items-end gap-[2px] sm:gap-1.5" role="img" aria-label="Registrations per day for the last 14 days, peaking at 48 on 10 November">
                <button type="button" data-tip="Thu 29 Oct · 12 registrations" className="group flex h-full flex-1 items-end">
                  <span className="w-full rounded-t-[4px] bg-brand-200 transition group-hover:bg-brand-600" style={{ height: "24%" }} />
                </button>
                <button type="button" data-tip="Fri 30 Oct · 18 registrations" className="group flex h-full flex-1 items-end">
                  <span className="w-full rounded-t-[4px] bg-brand-200 transition group-hover:bg-brand-600" style={{ height: "36%" }} />
                </button>
                <button type="button" data-tip="Sat 31 Oct · 9 registrations" className="group flex h-full flex-1 items-end">
                  <span className="w-full rounded-t-[4px] bg-brand-200 transition group-hover:bg-brand-600" style={{ height: "18%" }} />
                </button>
                <button type="button" data-tip="Sun 1 Nov · 7 registrations" className="group flex h-full flex-1 items-end">
                  <span className="w-full rounded-t-[4px] bg-brand-200 transition group-hover:bg-brand-600" style={{ height: "14%" }} />
                </button>
                <button type="button" data-tip="Mon 2 Nov · 22 registrations" className="group flex h-full flex-1 items-end">
                  <span className="w-full rounded-t-[4px] bg-brand-200 transition group-hover:bg-brand-600" style={{ height: "44%" }} />
                </button>
                <button type="button" data-tip="Tue 3 Nov · 26 registrations" className="group flex h-full flex-1 items-end">
                  <span className="w-full rounded-t-[4px] bg-brand-200 transition group-hover:bg-brand-600" style={{ height: "52%" }} />
                </button>
                <button type="button" data-tip="Wed 4 Nov · 31 registrations" className="group flex h-full flex-1 items-end">
                  <span className="w-full rounded-t-[4px] bg-brand-500 transition group-hover:bg-brand-600" style={{ height: "62%" }} />
                </button>
                <button type="button" data-tip="Thu 5 Nov · 28 registrations" className="group flex h-full flex-1 items-end">
                  <span className="w-full rounded-t-[4px] bg-brand-500 transition group-hover:bg-brand-600" style={{ height: "56%" }} />
                </button>
                <button type="button" data-tip="Fri 6 Nov · 35 registrations" className="group flex h-full flex-1 items-end">
                  <span className="w-full rounded-t-[4px] bg-brand-500 transition group-hover:bg-brand-600" style={{ height: "70%" }} />
                </button>
                <button type="button" data-tip="Sat 7 Nov · 19 registrations" className="group flex h-full flex-1 items-end">
                  <span className="w-full rounded-t-[4px] bg-brand-500 transition group-hover:bg-brand-600" style={{ height: "38%" }} />
                </button>
                <button type="button" data-tip="Sun 8 Nov · 14 registrations" className="group flex h-full flex-1 items-end">
                  <span className="w-full rounded-t-[4px] bg-brand-500 transition group-hover:bg-brand-600" style={{ height: "28%" }} />
                </button>
                <button type="button" data-tip="Mon 9 Nov · 39 registrations" className="group flex h-full flex-1 items-end">
                  <span className="w-full rounded-t-[4px] bg-brand-500 transition group-hover:bg-brand-600" style={{ height: "78%" }} />
                </button>
                <button type="button" data-tip="Tue 10 Nov · 48 registrations (reminder email sent)" className="group relative flex h-full flex-1 items-end">
                  <span className="absolute -top-7 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-md bg-forest-900 px-1.5 py-0.5 text-[10px] font-bold text-white">
                    48
                  </span>
                  <span className="w-full rounded-t-[4px] bg-brand-500 transition group-hover:bg-brand-600" style={{ height: "96%" }} />
                </button>
                <button type="button" data-tip="Wed 11 Nov · 30 registrations so far" className="group flex h-full flex-1 items-end">
                  <span className="w-full rounded-t-[4px] bg-brand-500 transition group-hover:bg-brand-600" style={{ height: "60%" }} />
                </button>
              </div>
              <div className="ml-8 mt-2 flex justify-between text-[11px] text-ink-500">
                <span>
                  29 Oct
                </span>
                <span>
                  4 Nov
                </span>
                <span>
                  Today
                </span>
              </div>
              <p className="ml-8 mt-3 text-xs text-ink-500">
                <span className="mr-1.5 inline-block h-2 w-2 rounded-sm bg-brand-200" />
                Before the reminder sequence started ·{" "}
                <span className="mx-1.5 inline-block h-2 w-2 rounded-sm bg-brand-500" />
                After
              </p>
            </div>
            <details className="mt-4 text-sm">
              <summary className="cursor-pointer font-medium text-brand-600 hover:text-brand-700">
                View as table
              </summary>
              <table className="mt-3 w-full text-left text-xs">
                <thead className="text-ink-500">
                  <tr>
                    <th className="py-1 font-medium">
                      Day
                    </th>
                    <th className="py-1 font-medium">
                      Registrations
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ink-100 text-forest-900">
                  <tr>
                    <td className="py-1">
                      29 Oct – 3 Nov
                    </td>
                    <td>
                      94
                    </td>
                  </tr>
                  <tr>
                    <td className="py-1">
                      4 Nov – 8 Nov
                    </td>
                    <td>
                      127
                    </td>
                  </tr>
                  <tr>
                    <td className="py-1">
                      9 Nov – 11 Nov
                    </td>
                    <td>
                      117
                    </td>
                  </tr>
                </tbody>
              </table>
            </details>
          </section>
          {/* <SourceBreakdown /> single hue, identity via labels */}
          <section className="rounded-[32px] bg-white p-6 ring-1 ring-forest-900/10 sm:p-7">
            <h2 className="text-xl font-bold text-forest-900">
              Where sign-ups come from
            </h2>
            <p className="text-sm text-ink-500">
              Last 14 days · 386 registrations
            </p>
            <ul className="mt-7 space-y-5">
              <li data-tip="Your page · 178 registrations (46%)" className="cursor-default">
                <div className="flex items-center justify-between text-sm">
                  <span className="flex items-center gap-2 font-medium text-forest-900">
                    <i className="fa-regular fa-globe w-4 text-ink-500" />
                    Your page
                  </span>
                  <span className="text-ink-500">
                    <b className="text-forest-900">
                      178
                    </b>
                    {" "}· 46%
                  </span>
                </div>
                <div className="mt-2 h-3 rounded-full bg-paper">
                  <div className="h-full rounded-full bg-brand-500" style={{ width: "46%" }} />
                </div>
              </li>
              <li data-tip="Eventbrite · 120 registrations (31%)" className="cursor-default">
                <div className="flex items-center justify-between text-sm">
                  <span className="flex items-center gap-2 font-medium text-forest-900">
                    <span className="w-4 text-center text-[10px] font-bold text-ink-500">
                      eb
                    </span>
                    Eventbrite
                  </span>
                  <span className="text-ink-500">
                    <b className="text-forest-900">
                      120
                    </b>
                    {" "}· 31%
                  </span>
                </div>
                <div className="mt-2 h-3 rounded-full bg-paper">
                  <div className="h-full rounded-full bg-brand-500" style={{ width: "31%" }} />
                </div>
              </li>
              <li data-tip="Luma · 58 registrations (15%)" className="cursor-default">
                <div className="flex items-center justify-between text-sm">
                  <span className="flex items-center gap-2 font-medium text-forest-900">
                    <span className="w-4 text-center text-[10px] font-bold text-ink-500">
                      lu
                    </span>
                    Luma
                  </span>
                  <span className="text-ink-500">
                    <b className="text-forest-900">
                      58
                    </b>
                    {" "}· 15%
                  </span>
                </div>
                <div className="mt-2 h-3 rounded-full bg-paper">
                  <div className="h-full rounded-full bg-brand-500" style={{ width: "15%" }} />
                </div>
              </li>
              <li data-tip="Meetup · 30 registrations (8%)" className="cursor-default">
                <div className="flex items-center justify-between text-sm">
                  <span className="flex items-center gap-2 font-medium text-forest-900">
                    <i className="fa-brands fa-meetup w-4 text-ink-500" />
                    Meetup
                  </span>
                  <span className="text-ink-500">
                    <b className="text-forest-900">
                      30
                    </b>
                    {" "}· 8%
                  </span>
                </div>
                <div className="mt-2 h-3 rounded-full bg-paper">
                  <div className="h-full rounded-full bg-brand-500" style={{ width: "8%" }} />
                </div>
              </li>
            </ul>
            <div className="mt-7 flex items-start gap-3 rounded-2xl bg-forest-900 p-4 text-sm text-white">
              <i className="fa-solid fa-sparkles mt-0.5 text-gold-400" />
              <p>
                <b>
                  Ivy:
                </b>
                {" "}
                <span className="text-white/70">
                  Your own page converts best. Share it in the next reminder instead of the Eventbrite link.
                </span>
              </p>
            </div>
          </section>
        </div>
        {/* ============ upcoming + activity ============ */}
        <div className="mt-6 grid gap-6 xl:grid-cols-[1.6fr_1fr]">
          {/* <UpcomingEvents /> */}
          <section className="rounded-[32px] bg-white p-6 ring-1 ring-forest-900/10 sm:p-7">
            <div className="flex items-center justify-between">
              <h2 className="text-xl font-bold text-forest-900">
                Coming up
              </h2>
              <Link href="/events" className="text-sm font-semibold text-brand-600 hover:text-brand-700">
                All events
              </Link>
            </div>
            <ul className="mt-5 divide-y divide-ink-100">
              <li className="flex items-center gap-4 py-4 first:pt-0">
                <Image src={meetupAudienceImg} alt="" className="h-16 w-16 shrink-0 rounded-2xl object-cover sm:w-24" sizes="64px" />
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-bold uppercase tracking-wider text-brand-600">
                    Fri 20 Nov · 6:30 PM
                  </p>
                  <p className="truncate font-display text-lg font-bold text-forest-900">
                    Design Meetup #14
                  </p>
                  <div className="mt-1.5 flex items-center gap-2">
                    <div className="h-1.5 w-24 rounded-full bg-paper sm:w-32">
                      <div className="h-full w-[64%] rounded-full bg-brand-500" />
                    </div>
                    <span className="text-xs text-ink-500">
                      96 / 150
                    </span>
                  </div>
                </div>
                <span className="hidden rounded-full bg-brand-50 px-2.5 py-1 text-xs font-semibold text-brand-700 sm:inline">
                  Live
                </span>
              </li>
              <li className="flex items-center gap-4 py-4">
                <Image src={keynoteScreenImg} alt="" className="h-16 w-16 shrink-0 rounded-2xl object-cover sm:w-24" sizes="64px" />
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-bold uppercase tracking-wider text-brand-600">
                    Sat 28 Nov · 9:00 AM
                  </p>
                  <p className="truncate font-display text-lg font-bold text-forest-900">
                    Lagos Product Summit 2026
                  </p>
                  <div className="mt-1.5 flex items-center gap-2">
                    <div className="h-1.5 w-24 rounded-full bg-paper sm:w-32">
                      <div className="h-full w-[82%] rounded-full bg-brand-500" />
                    </div>
                    <span className="text-xs text-ink-500">
                      412 / 500
                    </span>
                  </div>
                </div>
                <span className="hidden rounded-full bg-brand-50 px-2.5 py-1 text-xs font-semibold text-brand-700 sm:inline">
                  Live
                </span>
              </li>
              <li className="flex items-center gap-4 py-4">
                <Image src={dinnerSocialImg} alt="" className="h-16 w-16 shrink-0 rounded-2xl object-cover sm:w-24" sizes="64px" />
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-bold uppercase tracking-wider text-brand-600">
                    Sat 5 Dec · 7:00 PM
                  </p>
                  <p className="truncate font-display text-lg font-bold text-forest-900">
                    Founders Supper Club
                  </p>
                  <div className="mt-1.5 flex items-center gap-2">
                    <div className="h-1.5 w-24 rounded-full bg-paper sm:w-32">
                      <div className="h-full w-[88%] rounded-full bg-gold-400" />
                    </div>
                    <span className="text-xs text-ink-500">
                      42 / 48
                    </span>
                  </div>
                </div>
                <span className="hidden rounded-full bg-gold-100 px-2.5 py-1 text-xs font-semibold text-gold-700 sm:inline">
                  6 left
                </span>
              </li>
              <li className="flex items-center gap-4 pb-0 pt-4">
                <Image src={festivalPhonesImg} alt="" className="h-16 w-16 shrink-0 rounded-2xl object-cover sm:w-24" sizes="64px" />
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-bold uppercase tracking-wider text-ink-500">
                    Sat 19 Dec · 8:00 PM
                  </p>
                  <p className="truncate font-display text-lg font-bold text-forest-900">
                    Afro Nights Live
                  </p>
                  <p className="mt-1 text-xs text-ink-500">
                    Draft · listing 72% ready
                  </p>
                </div>
                <Link href="/events/new" className="rounded-full bg-paper px-3 py-1.5 text-xs font-semibold text-forest-900 hover:bg-paper-200">
                  Finish
                </Link>
              </li>
            </ul>
          </section>
          {/* <ActivityFeed /> */}
          <section className="rounded-[32px] bg-white p-6 ring-1 ring-forest-900/10 sm:p-7">
            <h2 className="text-xl font-bold text-forest-900">
              Activity
            </h2>
            <ol className="relative mt-5 space-y-5 before:absolute before:bottom-2 before:left-[15px] before:top-2 before:w-px before:bg-ink-100">
              <li className="relative flex gap-3">
                <Image src={peopleP3Img} alt="" className="relative h-8 w-8 shrink-0 rounded-full object-cover ring-4 ring-white" sizes="32px" />
                <p className="text-sm text-ink-500">
                  <b className="text-forest-900">
                    Chloe Martin
                  </b>
                  {" "}registered for Design Meetup #14 via{" "}
                  <b className="text-forest-900">
                    Luma
                  </b>
                  <span className="block text-xs text-ink-300">
                    2 min ago
                  </span>
                </p>
              </li>
              <li className="relative flex gap-3">
                <span className="relative grid h-8 w-8 shrink-0 place-items-center rounded-full bg-brand-50 text-xs text-brand-600 ring-4 ring-white">
                  <i className="fa-regular fa-arrows-rotate" />
                </span>
                <p className="text-sm text-ink-500">
                  Pulled{" "}
                  <b className="text-forest-900">
                    14 new sign-ups
                  </b>
                  {" "}from Eventbrite, 2 duplicates merged
                  <span className="block text-xs text-ink-300">
                    8 min ago
                  </span>
                </p>
              </li>
              <li className="relative flex gap-3">
                <span className="relative grid h-8 w-8 shrink-0 place-items-center rounded-full bg-gold-100 text-xs text-gold-700 ring-4 ring-white">
                  <i className="fa-regular fa-paper-plane-top" />
                </span>
                <p className="text-sm text-ink-500">
                  <b className="text-forest-900">
                    “One week to go”
                  </b>
                  {" "}sent to 412 guests
                  <span className="block text-xs text-ink-300">
                    1 hour ago
                  </span>
                </p>
              </li>
              <li className="relative flex gap-3">
                <Image src={peopleP6Img} alt="" className="relative h-8 w-8 shrink-0 rounded-full object-cover ring-4 ring-white" sizes="32px" />
                <p className="text-sm text-ink-500">
                  <b className="text-forest-900">
                    Tunde B.
                  </b>
                  {" "}accepted your invite as{" "}
                  <b className="text-forest-900">
                    Door staff
                  </b>
                  <span className="block text-xs text-ink-300">
                    3 hours ago
                  </span>
                </p>
              </li>
              <li className="relative flex gap-3">
                <span className="relative grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[#ED1C40]/10 text-xs text-[#B9122F] ring-4 ring-white">
                  <i className="fa-brands fa-meetup" />
                </span>
                <p className="text-sm text-ink-500">
                  Lagos Product Summit published to{" "}
                  <b className="text-forest-900">
                    Meetup
                  </b>
                  {" "}by the extension
                  <span className="block text-xs text-ink-300">
                    Yesterday
                  </span>
                </p>
              </li>
            </ol>
          </section>
        </div>
      </div>
    </main>
    {/* shared chart tooltip */}
    <Tooltip />
    </>
  );
}
