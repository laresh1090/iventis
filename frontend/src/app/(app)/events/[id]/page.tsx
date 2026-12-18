import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import keynoteScreenImg from "@/assets/images/keynote-screen.jpg";
import peopleP1Img from "@/assets/images/people/p1.jpg";
import peopleP2Img from "@/assets/images/people/p2.jpg";
import peopleP3Img from "@/assets/images/people/p3.jpg";
import peopleP4Img from "@/assets/images/people/p4.jpg";
import peopleP5Img from "@/assets/images/people/p5.jpg";
import { SearchInput, SearchItem, SearchScope } from "@/components/ui/search";

export const metadata: Metadata = {
  title: { absolute: "Lagos Product Summit 2026 · Iventis" },
};

// Demo data: one sample event is prerendered.
export function generateStaticParams() {
  return [{ id: "lagos-product-summit-2026" }];
}

export default function EventPage() {
  return (
    <>
    <SearchScope>
    <main className="px-4 py-8 sm:px-6 lg:px-8 lg:py-10">
      <div className="mx-auto max-w-[1320px]">
        <Link href="/events" className="inline-flex items-center gap-2 text-sm font-medium text-ink-500 hover:text-forest-900">
          <i className="fa-regular fa-arrow-left text-xs" />
          Events
        </Link>
        {/* ============ <EventHero /> ============ */}
        <section className="relative isolate mt-4 overflow-hidden rounded-[32px] bg-forest-950 text-white">
          <Image preload src={keynoteScreenImg} alt="" className="absolute inset-0 -z-20 h-full w-full object-cover" sizes="100vw" />
          <div aria-hidden="true" className="absolute inset-0 -z-10 bg-gradient-to-t from-forest-950 via-forest-950/70 to-forest-950/20" />
          <div className="flex min-h-[300px] flex-col justify-end p-6 sm:p-8 lg:min-h-[340px]">
            <div className="flex flex-wrap gap-2">
              <span className="flex items-center gap-1.5 rounded-full bg-brand-500 px-3 py-1 text-xs font-bold">
                <span className="h-1.5 w-1.5 rounded-full bg-white" />
                Live
              </span>
              <span className="rounded-full bg-white/15 px-3 py-1 text-xs font-medium backdrop-blur">
                Conference · In person
              </span>
              <span className="rounded-full bg-gold-400 px-3 py-1 text-xs font-bold text-forest-950">
                17 days to go
              </span>
            </div>
            <div className="mt-4 flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
              <div>
                <h1 className="max-w-2xl text-[34px] font-bold leading-[1.05] tracking-tight sm:text-5xl">
                  Lagos Product Summit 2026
                </h1>
                <p className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm text-white/70">
                  <span>
                    <i className="fa-regular fa-calendar mr-1.5" />
                    Sat 28 Nov · 9:00 AM – 5:00 PM
                  </span>
                  <span>
                    <i className="fa-regular fa-location-dot mr-1.5" />
                    Landmark Centre, Victoria Island
                  </span>
                </p>
              </div>
              <div className="flex flex-wrap gap-2 lg:shrink-0 lg:flex-nowrap">
                <Link href="/events/new" className="inline-flex items-center gap-2 rounded-full bg-white px-5 py-2.5 text-sm font-semibold text-forest-950 transition hover:bg-gold-300">
                  <i className="fa-regular fa-pen" />
                  Edit event
                </Link>
                <a href="#" className="inline-flex items-center gap-2 rounded-full px-4 py-2.5 text-sm font-medium ring-1 ring-white/30 backdrop-blur transition hover:bg-white/10">
                  <i className="fa-regular fa-arrow-up-right-from-square text-xs" />
                  Open page
                </a>
                <button type="button" className="inline-flex items-center gap-2 rounded-full px-4 py-2.5 text-sm font-medium ring-1 ring-white/30 backdrop-blur transition hover:bg-white/10">
                  <i className="fa-regular fa-link-simple" />
                  Copy link
                </button>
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
          <a href="#listings" className="shrink-0 rounded-full px-4 py-2 text-ink-500 hover:text-forest-900">
            Listings
          </a>
          <a href="#guests" className="shrink-0 rounded-full px-4 py-2 text-ink-500 hover:text-forest-900">
            Guests{" "}
            <span className="opacity-60">
              412
            </span>
          </a>
          <a href="#tickets" className="shrink-0 rounded-full px-4 py-2 text-ink-500 hover:text-forest-900">
            Tickets
          </a>
          <a href="#emails" className="shrink-0 rounded-full px-4 py-2 text-ink-500 hover:text-forest-900">
            Emails
          </a>
          <Link href="/checkin/lagos-product-summit-2026" className="shrink-0 rounded-full px-4 py-2 text-ink-500 hover:text-forest-900">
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
              412{" "}
              <span className="text-lg font-medium text-ink-300">
                / 500
              </span>
            </p>
            <div className="mt-3 h-2 rounded-full bg-paper">
              <div className="h-full w-[82%] rounded-full bg-brand-500" />
            </div>
          </div>
          <div className="rounded-3xl bg-white p-5 ring-1 ring-forest-900/10 sm:p-6">
            <p className="text-sm text-ink-500">
              Ticket revenue
            </p>
            <p className="mt-3 font-display text-4xl font-bold text-forest-900">
              ₦7.4m
            </p>
            <p className="mt-2 text-xs text-ink-500">
              across all platforms
            </p>
          </div>
          <div className="rounded-3xl bg-white p-5 ring-1 ring-forest-900/10 sm:p-6">
            <p className="text-sm text-ink-500">
              Page visits
            </p>
            <p className="mt-3 font-display text-4xl font-bold text-forest-900">
              5,840
            </p>
            <p className="mt-2 text-xs text-ink-500">
              <b className="text-forest-900">
                7.1%
              </b>
              {" "}signed up
            </p>
          </div>
          <div className="rounded-3xl bg-forest-900 p-5 text-white sm:p-6">
            <p className="text-sm text-white/60">
              Email open rate
            </p>
            <p className="mt-3 font-display text-4xl font-bold">
              68%
            </p>
            <p className="mt-2 text-xs text-white/55">
              3 of 5 emails sent
            </p>
          </div>
        </div>
        <div className="mt-6 grid gap-6 xl:grid-cols-[1.6fr_1fr]">
          {/* ============ <EventListings /> one event, every platform ============ */}
          <section id="listings" className="scroll-mt-40 rounded-[28px] bg-white p-6 ring-1 ring-forest-900/10 sm:p-7">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-xl font-bold text-forest-900">
                  Where it&apos;s listed
                </h2>
                <p className="text-sm text-ink-500">
                  One event in Iventis, five listings out there.
                </p>
              </div>
              <Link href="/sync" className="text-sm font-semibold text-brand-600 hover:text-brand-700">
                Sync settings
              </Link>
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
                            summit.lagosfounders.com
                          </span>
                        </div>
                      </div>
                    </td>
                    <td className="py-3.5">
                      <b className="font-display text-lg text-forest-900">
                        103
                      </b>
                    </td>
                    <td className="py-3.5">
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-brand-600">
                        <i className="fa-solid fa-circle-check" />
                        Source
                      </span>
                    </td>
                    <td className="py-3.5 text-right">
                      <a href="#" aria-label="Open your page" className="inline-grid h-8 w-8 place-items-center rounded-full text-ink-500 hover:bg-paper">
                        <i className="fa-regular fa-arrow-up-right-from-square text-xs" />
                      </a>
                    </td>
                  </tr>
                  <tr>
                    <td className="py-3.5">
                      <div className="flex items-center gap-3">
                        <span className="grid h-9 w-9 place-items-center rounded-xl bg-[#F05537] text-xs font-bold text-white">
                          eb
                        </span>
                        <div>
                          <b className="block text-forest-900">
                            Eventbrite
                          </b>
                          <span className="text-xs text-ink-500">
                            Synced 2 min ago
                          </span>
                        </div>
                      </div>
                    </td>
                    <td className="py-3.5">
                      <b className="font-display text-lg text-forest-900">
                        212
                      </b>
                    </td>
                    <td className="py-3.5">
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-gold-700">
                        <i className="fa-regular fa-code-compare" />
                        Price mismatch
                      </span>
                    </td>
                    <td className="py-3.5 text-right">
                      <Link href="/sync" className="rounded-full bg-gold-100 px-3 py-1.5 text-xs font-semibold text-gold-700 hover:bg-gold-200">
                        Resolve
                      </Link>
                    </td>
                  </tr>
                  <tr>
                    <td className="py-3.5">
                      <div className="flex items-center gap-3">
                        <span className="grid h-9 w-9 place-items-center rounded-xl bg-forest-950 text-xs font-bold text-white">
                          lu
                        </span>
                        <div>
                          <b className="block text-forest-900">
                            Luma
                          </b>
                          <span className="text-xs text-ink-500">
                            Synced 5 min ago
                          </span>
                        </div>
                      </div>
                    </td>
                    <td className="py-3.5">
                      <b className="font-display text-lg text-forest-900">
                        56
                      </b>
                    </td>
                    <td className="py-3.5">
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-brand-600">
                        <i className="fa-solid fa-circle-check" />
                        In sync
                      </span>
                    </td>
                    <td className="py-3.5 text-right">
                      <a href="#" aria-label="Open on Luma" className="inline-grid h-8 w-8 place-items-center rounded-full text-ink-500 hover:bg-paper">
                        <i className="fa-regular fa-arrow-up-right-from-square text-xs" />
                      </a>
                    </td>
                  </tr>
                  <tr>
                    <td className="py-3.5">
                      <div className="flex items-center gap-3">
                        <span className="grid h-9 w-9 place-items-center rounded-xl bg-[#ED1C40] text-white">
                          <i className="fa-brands fa-meetup" />
                        </span>
                        <div>
                          <b className="block text-forest-900">
                            Meetup
                          </b>
                          <span className="text-xs text-ink-500">
                            Synced 1 hour ago
                          </span>
                        </div>
                      </div>
                    </td>
                    <td className="py-3.5">
                      <b className="font-display text-lg text-forest-900">
                        27
                      </b>
                    </td>
                    <td className="py-3.5">
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-gold-700">
                        <i className="fa-regular fa-arrow-up-from-bracket" />
                        Venue to push
                      </span>
                    </td>
                    <td className="py-3.5 text-right">
                      <Link href="/sync" className="rounded-full bg-forest-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-forest-800">
                        Push
                      </Link>
                    </td>
                  </tr>
                  <tr>
                    <td className="py-3.5">
                      <div className="flex items-center gap-3">
                        <span className="grid h-9 w-9 place-items-center rounded-xl bg-[#0A66C2] text-white">
                          <i className="fa-brands fa-linkedin-in" />
                        </span>
                        <div>
                          <b className="block text-forest-900">
                            LinkedIn Events
                          </b>
                          <span className="text-xs text-ink-500">
                            Synced 12 min ago
                          </span>
                        </div>
                      </div>
                    </td>
                    <td className="py-3.5">
                      <b className="font-display text-lg text-forest-900">
                        14
                      </b>
                    </td>
                    <td className="py-3.5">
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-brand-600">
                        <i className="fa-solid fa-circle-check" />
                        In sync
                      </span>
                    </td>
                    <td className="py-3.5 text-right">
                      <a href="#" aria-label="Open on LinkedIn" className="inline-grid h-8 w-8 place-items-center rounded-full text-ink-500 hover:bg-paper">
                        <i className="fa-regular fa-arrow-up-right-from-square text-xs" />
                      </a>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            <button type="button" className="mt-4 flex w-full items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-forest-900/15 py-3 text-sm font-semibold text-forest-900 transition hover:border-brand-400">
              <i className="fa-regular fa-plus" />
              List on another platform
            </button>
          </section>
          {/* ============ <EventChecklist /> ============ */}
          <section className="rounded-[28px] bg-forest-900 p-6 xl:self-start text-white sm:p-7">
            <div className="flex items-center justify-between">
              <h2 className="text-xl font-bold">
                Before the day
              </h2>
              <span className="rounded-full bg-white/10 px-3 py-1 text-xs font-semibold">
                4 of 6
              </span>
            </div>
            <div className="mt-3 h-1.5 rounded-full bg-white/10">
              <div className="h-full w-[66%] rounded-full bg-gold-400" />
            </div>
            <ul className="mt-5 space-y-2">
              <li>
                <label className="flex cursor-pointer items-center gap-3 rounded-2xl bg-white/[.06] p-3 text-sm">
                  <input type="checkbox" defaultChecked className="peer h-5 w-5 accent-brand-500" />
                  <span className="flex-1 peer-checked:text-white/45 peer-checked:line-through">
                    Venue confirmed
                  </span>
                </label>
              </li>
              <li>
                <label className="flex cursor-pointer items-center gap-3 rounded-2xl bg-white/[.06] p-3 text-sm">
                  <input type="checkbox" defaultChecked className="peer h-5 w-5 accent-brand-500" />
                  <span className="flex-1 peer-checked:text-white/45 peer-checked:line-through">
                    Listed on 4+ platforms
                  </span>
                </label>
              </li>
              <li>
                <label className="flex cursor-pointer items-center gap-3 rounded-2xl bg-white/[.06] p-3 text-sm">
                  <input type="checkbox" defaultChecked className="peer h-5 w-5 accent-brand-500" />
                  <span className="flex-1 peer-checked:text-white/45 peer-checked:line-through">
                    Reminder emails scheduled
                  </span>
                </label>
              </li>
              <li>
                <label className="flex cursor-pointer items-center gap-3 rounded-2xl bg-white/[.06] p-3 text-sm">
                  <input type="checkbox" defaultChecked className="peer h-5 w-5 accent-brand-500" />
                  <span className="flex-1 peer-checked:text-white/45 peer-checked:line-through">
                    Speakers&apos; bios collected
                  </span>
                </label>
              </li>
              <li>
                <label className="flex cursor-pointer items-center gap-3 rounded-2xl bg-white/[.06] p-3 text-sm">
                  <input type="checkbox" className="peer h-5 w-5 accent-brand-500" />
                  <span className="flex-1 peer-checked:text-white/45 peer-checked:line-through">
                    Door staff invited to check-in
                  </span>
                  <Link href="/settings" className="text-xs font-semibold text-gold-300">
                    Invite
                  </Link>
                </label>
              </li>
              <li>
                <label className="flex cursor-pointer items-center gap-3 rounded-2xl bg-white/[.06] p-3 text-sm">
                  <input type="checkbox" className="peer h-5 w-5 accent-brand-500" />
                  <span className="flex-1 peer-checked:text-white/45 peer-checked:line-through">
                    Post-event survey ready
                  </span>
                  <Link href="/emails" className="text-xs font-semibold text-gold-300">
                    Set up
                  </Link>
                </label>
              </li>
            </ul>
          </section>
        </div>
        {/* ============ <GuestsTable /> ============ */}
        <section id="guests" className="mt-6 scroll-mt-40 rounded-[28px] bg-white p-6 ring-1 ring-forest-900/10 sm:p-7">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
            <div>
              <h2 className="text-xl font-bold text-forest-900">
                Guests
              </h2>
              <p className="text-sm text-ink-500">
                Everyone registered for this event, from every platform, in one list.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <label className="relative min-w-0 flex-1 sm:w-64 sm:flex-none">
                {" "}
                <span className="sr-only">
                  Search guests
                </span>
                {" "}
                <i className="fa-regular fa-magnifying-glass pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-ink-300" />
                {" "}
                <SearchInput type="search" placeholder="Search guests" className="h-10 w-full rounded-full bg-paper pl-11 pr-4 text-sm text-forest-900 outline-none ring-1 ring-transparent transition placeholder:text-ink-300 focus:bg-white focus:ring-brand-500" />
                {" "}
              </label>
              <select aria-label="Filter by source" className="h-10 rounded-full bg-paper px-4 text-sm font-medium text-forest-900 outline-none">
                <option>
                  All sources
                </option>
                <option>
                  Your page
                </option>
                <option>
                  Eventbrite
                </option>
                <option>
                  Luma
                </option>
                <option>
                  Meetup
                </option>
                <option>
                  LinkedIn
                </option>
              </select>
              <button type="button" className="inline-flex h-10 items-center gap-2 rounded-full bg-forest-900 px-4 text-sm font-semibold text-white hover:bg-forest-800">
                <i className="fa-regular fa-arrow-down-to-line" />
                Export
              </button>
            </div>
          </div>
          <div className="iv-scroll -mx-6 mt-5 overflow-x-auto px-6 sm:-mx-7 sm:px-7">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="text-xs uppercase tracking-wider text-ink-500">
                <tr className="border-b border-ink-100">
                  <th className="pb-3 font-medium">
                    Guest
                  </th>
                  <th className="pb-3 font-medium">
                    Ticket
                  </th>
                  <th className="pb-3 font-medium">
                    Source
                  </th>
                  <th className="pb-3 font-medium">
                    Registered
                  </th>
                  <th className="pb-3 font-medium">
                    Emails
                  </th>
                  <th className="pb-3 font-medium">
                    Check-in
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink-100">
                <SearchItem as="tr">
                  <td className="py-3">
                    <div className="flex items-center gap-3">
                      <Image src={peopleP1Img} alt="" className="h-9 w-9 rounded-full object-cover" sizes="36px" />
                      <div>
                        <b className="block text-forest-900">
                          Amara Okafor
                        </b>
                        <span className="text-xs text-ink-500">
                          amara@paystack.com
                        </span>
                      </div>
                    </div>
                  </td>
                  <td className="py-3 text-forest-900">
                    VIP
                  </td>
                  <td className="py-3">
                    <span className="rounded-md bg-[#F05537]/10 px-2 py-0.5 text-xs font-medium text-[#C2381E]">
                      Eventbrite
                    </span>
                  </td>
                  <td className="py-3 text-ink-500">
                    3 Nov
                  </td>
                  <td className="py-3">
                    <span className="text-xs text-brand-700">
                      <i className="fa-regular fa-envelope-open mr-1" />
                      Opened 3
                    </span>
                  </td>
                  <td className="py-3 text-xs text-ink-500">
                    Not yet
                  </td>
                </SearchItem>
                <SearchItem as="tr">
                  <td className="py-3">
                    <div className="flex items-center gap-3">
                      <Image src={peopleP2Img} alt="" className="h-9 w-9 rounded-full object-cover" sizes="36px" />
                      <div>
                        <b className="block text-forest-900">
                          Daniel Reyes
                        </b>
                        <span className="text-xs text-ink-500">
                          daniel@flutterwave.com
                        </span>
                      </div>
                    </div>
                  </td>
                  <td className="py-3 text-forest-900">
                    Standard
                  </td>
                  <td className="py-3">
                    <span className="rounded-md bg-brand-50 px-2 py-0.5 text-xs font-medium text-brand-700">
                      Your page
                    </span>
                  </td>
                  <td className="py-3 text-ink-500">
                    5 Nov
                  </td>
                  <td className="py-3">
                    <span className="text-xs text-brand-700">
                      <i className="fa-regular fa-envelope-open mr-1" />
                      Opened 2
                    </span>
                  </td>
                  <td className="py-3 text-xs text-ink-500">
                    Not yet
                  </td>
                </SearchItem>
                <SearchItem as="tr">
                  <td className="py-3">
                    <div className="flex items-center gap-3">
                      <Image src={peopleP3Img} alt="" className="h-9 w-9 rounded-full object-cover" sizes="36px" />
                      <div>
                        <b className="block text-forest-900">
                          Chloe Martin
                        </b>
                        <span className="text-xs text-ink-500">
                          chloe@studio.ie
                        </span>
                      </div>
                    </div>
                  </td>
                  <td className="py-3 text-forest-900">
                    Early bird
                  </td>
                  <td className="py-3">
                    <span className="rounded-md bg-ink-100 px-2 py-0.5 text-xs font-medium text-forest-900">
                      Luma
                    </span>
                  </td>
                  <td className="py-3 text-ink-500">
                    28 Oct
                  </td>
                  <td className="py-3">
                    <span className="text-xs text-ink-500">
                      <i className="fa-regular fa-envelope mr-1" />
                      Delivered
                    </span>
                  </td>
                  <td className="py-3 text-xs text-ink-500">
                    Not yet
                  </td>
                </SearchItem>
                <SearchItem as="tr">
                  <td className="py-3">
                    <div className="flex items-center gap-3">
                      <span className="grid h-9 w-9 place-items-center rounded-full bg-gold-100 text-xs font-bold text-gold-700">
                        TB
                      </span>
                      <div>
                        <b className="block text-forest-900">
                          Tunde Bakare
                        </b>
                        <span className="text-xs text-ink-500">
                          tunde.b@mail.com
                        </span>
                      </div>
                    </div>
                  </td>
                  <td className="py-3 text-forest-900">
                    Standard
                  </td>
                  <td className="py-3">
                    <span className="rounded-md bg-[#ED1C40]/10 px-2 py-0.5 text-xs font-medium text-[#B9122F]">
                      Meetup
                    </span>
                  </td>
                  <td className="py-3 text-ink-500">
                    9 Nov
                  </td>
                  <td className="py-3">
                    <span className="text-xs text-brand-700">
                      <i className="fa-regular fa-envelope-open mr-1" />
                      Opened 1
                    </span>
                  </td>
                  <td className="py-3 text-xs text-ink-500">
                    Not yet
                  </td>
                </SearchItem>
                <SearchItem as="tr">
                  <td className="py-3">
                    <div className="flex items-center gap-3">
                      <Image src={peopleP4Img} alt="" className="h-9 w-9 rounded-full object-cover" sizes="36px" />
                      <div>
                        <b className="block text-forest-900">
                          Marco Bianchi
                        </b>
                        <span className="text-xs text-ink-500">
                          marco@paystack.com
                        </span>
                      </div>
                    </div>
                  </td>
                  <td className="py-3 text-forest-900">
                    Speaker
                  </td>
                  <td className="py-3">
                    <span className="rounded-md bg-gold-100 px-2 py-0.5 text-xs font-medium text-gold-700">
                      Added by you
                    </span>
                  </td>
                  <td className="py-3 text-ink-500">
                    20 Oct
                  </td>
                  <td className="py-3">
                    <span className="text-xs text-brand-700">
                      <i className="fa-regular fa-envelope-open mr-1" />
                      Opened 4
                    </span>
                  </td>
                  <td className="py-3 text-xs text-ink-500">
                    Not yet
                  </td>
                </SearchItem>
                <SearchItem as="tr">
                  <td className="py-3">
                    <div className="flex items-center gap-3">
                      <Image src={peopleP5Img} alt="" className="h-9 w-9 rounded-full object-cover" sizes="36px" />
                      <div>
                        <b className="block text-forest-900">
                          Siobhan Kelly
                        </b>
                        <span className="text-xs text-ink-500">
                          siobhan@company.co
                        </span>
                      </div>
                    </div>
                  </td>
                  <td className="py-3 text-forest-900">
                    Standard
                  </td>
                  <td className="py-3">
                    <span className="rounded-md bg-[#0A66C2]/10 px-2 py-0.5 text-xs font-medium text-[#0A66C2]">
                      LinkedIn
                    </span>
                  </td>
                  <td className="py-3 text-ink-500">
                    10 Nov
                  </td>
                  <td className="py-3">
                    <span className="text-xs text-ink-500">
                      <i className="fa-regular fa-envelope mr-1" />
                      Delivered
                    </span>
                  </td>
                  <td className="py-3 text-xs text-ink-500">
                    Not yet
                  </td>
                </SearchItem>
              </tbody>
            </table>
          </div>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm">
            <span className="text-ink-500">
              Showing 6 of 412
            </span>
            <Link href="/contacts" className="font-semibold text-brand-600 hover:text-brand-700">
              Open in Contacts{" "}
              <i className="fa-regular fa-arrow-right ml-1 text-xs" />
            </Link>
          </div>
        </section>
        <div className="mt-6 grid gap-6 lg:grid-cols-2">
          {/* ============ <TicketBreakdown /> ============ */}
          <section id="tickets" className="scroll-mt-40 rounded-[28px] bg-white p-6 ring-1 ring-forest-900/10 sm:p-7">
            <h2 className="text-xl font-bold text-forest-900">
              Tickets
            </h2>
            <p className="text-sm text-ink-500">
              Sold across every platform
            </p>
            <ul className="mt-6 space-y-5">
              <li>
                <div className="flex items-center justify-between text-sm">
                  <span className="font-medium text-forest-900">
                    Early bird · ₦15,000
                  </span>
                  <span className="text-ink-500">
                    <b className="text-forest-900">
                      100
                    </b>
                    {" "}/ 100{" "}
                    <span className="ml-1 rounded-full bg-forest-900 px-2 py-0.5 text-[10px] font-bold uppercase text-gold-400">
                      Sold out
                    </span>
                  </span>
                </div>
                <div className="mt-2 h-3 rounded-full bg-paper">
                  <div className="h-full w-full rounded-full bg-brand-500" />
                </div>
              </li>
              <li>
                <div className="flex items-center justify-between text-sm">
                  <span className="font-medium text-forest-900">
                    Standard · ₦25,000
                  </span>
                  <span className="text-ink-500">
                    <b className="text-forest-900">
                      260
                    </b>
                    {" "}/ 350
                  </span>
                </div>
                <div className="mt-2 h-3 rounded-full bg-paper">
                  <div className="h-full w-[74%] rounded-full bg-brand-500" />
                </div>
              </li>
              <li>
                <div className="flex items-center justify-between text-sm">
                  <span className="font-medium text-forest-900">
                    VIP · ₦60,000
                  </span>
                  <span className="text-ink-500">
                    <b className="text-forest-900">
                      40
                    </b>
                    {" "}/ 50
                  </span>
                </div>
                <div className="mt-2 h-3 rounded-full bg-paper">
                  <div className="h-full w-[80%] rounded-full bg-brand-500" />
                </div>
              </li>
              <li>
                <div className="flex items-center justify-between text-sm">
                  <span className="font-medium text-forest-900">
                    Speakers &amp; guests · Free
                  </span>
                  <span className="text-ink-500">
                    <b className="text-forest-900">
                      12
                    </b>
                  </span>
                </div>
                <div className="mt-2 h-3 rounded-full bg-paper">
                  <div className="h-full w-[12%] rounded-full bg-brand-500" />
                </div>
              </li>
            </ul>
          </section>
          {/* ============ <EventEmails /> ============ */}
          <section id="emails" className="scroll-mt-40 rounded-[28px] bg-white p-6 ring-1 ring-forest-900/10 sm:p-7">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-xl font-bold text-forest-900">
                  Emails for this event
                </h2>
                <p className="text-sm text-ink-500">
                  Sequence: Conference standard
                </p>
              </div>
              <Link href="/emails" className="text-sm font-semibold text-brand-600 hover:text-brand-700">
                Edit
              </Link>
            </div>
            <ol className="relative mt-5 space-y-3 before:absolute before:bottom-5 before:left-[17px] before:top-5 before:w-px before:bg-ink-100">
              <li className="relative flex items-center gap-3">
                <span className="relative grid h-9 w-9 shrink-0 place-items-center rounded-full bg-brand-500 text-xs text-white">
                  <i className="fa-solid fa-check" />
                </span>
                <span className="flex-1 text-sm">
                  <b className="block text-forest-900">
                    You&apos;re in, here&apos;s your ticket
                  </b>
                  <span className="text-xs text-ink-500">
                    On sign-up · 412 sent · 81% opened
                  </span>
                </span>
              </li>
              <li className="relative flex items-center gap-3">
                <span className="relative grid h-9 w-9 shrink-0 place-items-center rounded-full bg-brand-500 text-xs text-white">
                  <i className="fa-solid fa-check" />
                </span>
                <span className="flex-1 text-sm">
                  <b className="block text-forest-900">
                    Meet the speakers
                  </b>
                  <span className="text-xs text-ink-500">
                    3 weeks before · 380 sent · 64% opened
                  </span>
                </span>
              </li>
              <li className="relative flex items-center gap-3">
                <span className="relative grid h-9 w-9 shrink-0 place-items-center rounded-full bg-brand-500 text-xs text-white">
                  <i className="fa-solid fa-check" />
                </span>
                <span className="flex-1 text-sm">
                  <b className="block text-forest-900">
                    One week to go
                  </b>
                  <span className="text-xs text-ink-500">
                    Sent today · 412 sent · 58% opened so far
                  </span>
                </span>
              </li>
              <li className="relative flex items-center gap-3">
                <span className="relative grid h-9 w-9 shrink-0 place-items-center rounded-full bg-gold-400 text-xs text-forest-950">
                  <i className="fa-regular fa-clock" />
                </span>
                <span className="flex-1 text-sm">
                  <b className="block text-forest-900">
                    See you tomorrow
                  </b>
                  <span className="text-xs text-ink-500">
                    Fri 27 Nov, 10:00 AM · directions &amp; parking
                  </span>
                </span>
              </li>
              <li className="relative flex items-center gap-3">
                <span className="relative grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white text-xs text-ink-500 ring-1 ring-ink-100">
                  <i className="fa-regular fa-heart" />
                </span>
                <span className="flex-1 text-sm">
                  <b className="block text-forest-900">
                    Thank you + survey
                  </b>
                  <span className="text-xs text-ink-500">
                    Sun 29 Nov · attendees only
                  </span>
                </span>
              </li>
            </ol>
          </section>
        </div>
      </div>
    </main>
    </SearchScope>
    </>
  );
}
