import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { ChapterBar } from "@/components/site/ChapterBar";
import ballroomSetupImg from "@/assets/images/ballroom-setup.jpg";
import concertHeartsImg from "@/assets/images/concert-hearts.jpg";
import confettiImg from "@/assets/images/confetti.jpg";
import dinnerSocialImg from "@/assets/images/dinner-social.jpg";
import festivalPhonesImg from "@/assets/images/festival-phones.jpg";
import hallCrowdImg from "@/assets/images/hall-crowd.jpg";
import keynoteScreenImg from "@/assets/images/keynote-screen.jpg";
import meetupAudienceImg from "@/assets/images/meetup-audience.jpg";
import peopleP1Img from "@/assets/images/people/p1.jpg";
import peopleP2Img from "@/assets/images/people/p2.jpg";
import peopleP3Img from "@/assets/images/people/p3.jpg";
import peopleP5Img from "@/assets/images/people/p5.jpg";
import peopleP6Img from "@/assets/images/people/p6.jpg";
import workshopLoftImg from "@/assets/images/workshop-loft.jpg";

export const metadata: Metadata = {
  title: { absolute: "Features · Iventis" },
  description: "Every part of running an event in one place: event builder, listing on Eventbrite, Luma and Meetup, two-way sync, registration pages on your own domain, automated follow-ups, contacts, check-in and analytics.",
};

export default function FeaturesPage() {
  return (
    <>
    <main>
      {/* ============================================================ <FeaturesHero />  giant type + chapter ticket ============================================================ */}
      <section className="relative isolate overflow-hidden bg-forest-950 pb-20 pt-32 text-white lg:pb-28 lg:pt-40">
        <Image preload src={workshopLoftImg} alt="" className="absolute inset-0 -z-20 h-full w-full object-cover opacity-30" sizes="100vw" />
        <div aria-hidden="true" className="absolute inset-0 -z-10 bg-gradient-to-r from-forest-950 via-forest-950/90 to-forest-950/50" />
        <div aria-hidden="true" className="absolute -left-40 bottom-0 -z-10 h-[480px] w-[480px] rounded-full bg-brand-500/25 blur-[120px]" />
        <div className="mx-auto grid max-w-site items-end gap-14 px-5 lg:grid-cols-[1.3fr_1fr] lg:px-8">
          <div>
            <p className="iv-reveal font-display text-sm font-bold uppercase tracking-[.2em] text-brand-300">
              The full tour
            </p>
            <h1 className="iv-reveal mt-5 font-display text-[52px] font-bold uppercase leading-[.9] tracking-tight sm:text-8xl lg:text-[112px]">
              Every
              <br />
              tool your
              <br />
              <span className="iv-outline" style={{ WebkitTextStrokeColor: "rgba(232,176,75,.9)" }}>
                event
              </span>
              {" "}
              <span className="text-gold-400">
                needs.
              </span>
            </h1>
            <p className="iv-reveal mt-8 max-w-xl text-lg leading-relaxed text-white/65">
              One workspace from the first draft to the last thank-you note. Seven chapters, no extra subscriptions, no copy and paste.
            </p>
            <div className="iv-reveal mt-10 flex flex-wrap gap-4">
              <Link href="/signup" className="inline-flex items-center gap-2.5 rounded-full bg-gold-400 px-8 py-4 font-semibold text-forest-950 shadow-gold transition hover:-translate-y-0.5 hover:bg-gold-300">
                Start organising{" "}
                <i className="fa-regular fa-arrow-right" />
              </Link>
              <Link href="/contact?topic=demo" className="inline-flex items-center gap-2 rounded-full border border-white/25 px-7 py-4 font-medium transition hover:bg-white/10">
                <i className="fa-regular fa-calendar-clock text-brand-300" />
                {" "}Book a demo
              </Link>
            </div>
          </div>
          {/* chapter index ticket */}
          <nav aria-label="Chapters" className="iv-reveal drop-shadow-[0_40px_50px_rgba(0,0,0,.5)]">
            <div className="iv-ticket rounded-[28px] bg-paper text-forest-900" style={{ "--notch": "84px" }}>
              <div className="flex h-[84px] items-center justify-between px-7">
                <div>
                  <p className="text-xs font-bold uppercase tracking-widest text-brand-600">
                    Admit one
                  </p>
                  <p className="font-display text-xl font-bold">
                    Product tour
                  </p>
                </div>
                <i className="fa-regular fa-barcode-read text-3xl text-forest-900/30" />
              </div>
              <ol className="border-t-2 border-dashed border-forest-900/15 px-4 py-3">
                <li>
                  <a href="#create" className="group flex items-center gap-4 rounded-2xl px-3 py-2.5 transition hover:bg-white">
                    <span className="font-display text-sm font-bold text-forest-900/30 group-hover:text-brand-500">
                      01
                    </span>
                    <span className="flex-1 font-semibold">
                      Build the event
                    </span>
                    <i className="fa-regular fa-arrow-down-right text-xs opacity-0 transition group-hover:opacity-100" />
                  </a>
                </li>
                <li>
                  <a href="#sync" className="group flex items-center gap-4 rounded-2xl px-3 py-2.5 transition hover:bg-white">
                    <span className="font-display text-sm font-bold text-forest-900/30 group-hover:text-brand-500">
                      02
                    </span>
                    <span className="flex-1 font-semibold">
                      List everywhere, sync both ways
                    </span>
                    <i className="fa-regular fa-arrow-down-right text-xs opacity-0 transition group-hover:opacity-100" />
                  </a>
                </li>
                <li>
                  <a href="#pages" className="group flex items-center gap-4 rounded-2xl px-3 py-2.5 transition hover:bg-white">
                    <span className="font-display text-sm font-bold text-forest-900/30 group-hover:text-brand-500">
                      03
                    </span>
                    <span className="flex-1 font-semibold">
                      Registration pages
                    </span>
                    <i className="fa-regular fa-arrow-down-right text-xs opacity-0 transition group-hover:opacity-100" />
                  </a>
                </li>
                <li>
                  <a href="#emails" className="group flex items-center gap-4 rounded-2xl px-3 py-2.5 transition hover:bg-white">
                    <span className="font-display text-sm font-bold text-forest-900/30 group-hover:text-brand-500">
                      04
                    </span>
                    <span className="flex-1 font-semibold">
                      Email follow-ups
                    </span>
                    <i className="fa-regular fa-arrow-down-right text-xs opacity-0 transition group-hover:opacity-100" />
                  </a>
                </li>
                <li>
                  <a href="#contacts" className="group flex items-center gap-4 rounded-2xl px-3 py-2.5 transition hover:bg-white">
                    <span className="font-display text-sm font-bold text-forest-900/30 group-hover:text-brand-500">
                      05
                    </span>
                    <span className="flex-1 font-semibold">
                      Contacts
                    </span>
                    <i className="fa-regular fa-arrow-down-right text-xs opacity-0 transition group-hover:opacity-100" />
                  </a>
                </li>
                <li>
                  <a href="#day" className="group flex items-center gap-4 rounded-2xl px-3 py-2.5 transition hover:bg-white">
                    <span className="font-display text-sm font-bold text-forest-900/30 group-hover:text-brand-500">
                      06
                    </span>
                    <span className="flex-1 font-semibold">
                      Check-in &amp; analytics
                    </span>
                    <i className="fa-regular fa-arrow-down-right text-xs opacity-0 transition group-hover:opacity-100" />
                  </a>
                </li>
                <li>
                  <a href="#team" className="group flex items-center gap-4 rounded-2xl px-3 py-2.5 transition hover:bg-white">
                    <span className="font-display text-sm font-bold text-forest-900/30 group-hover:text-brand-500">
                      07
                    </span>
                    <span className="flex-1 font-semibold">
                      Team, Ivy &amp; integrations
                    </span>
                    <i className="fa-regular fa-arrow-down-right text-xs opacity-0 transition group-hover:opacity-100" />
                  </a>
                </li>
              </ol>
            </div>
          </nav>
        </div>
      </section>
      {/* ============================================================ <ChapterBar />  sticky, scroll-spied ============================================================ */}
      <div className="sticky top-[88px] z-40 px-4">
        <ChapterBar />
      </div>
      {/* ============================================================ 01 <ChapterCreate /> ============================================================ */}
      <section id="create" data-chapter="" className="scroll-mt-40 bg-white py-24 lg:py-32">
        <div className="mx-auto grid max-w-site items-center gap-16 px-5 lg:grid-cols-2 lg:px-8">
          <div className="iv-reveal">
            <p className="font-display text-[120px] font-bold leading-none text-forest-900/[.06] sm:text-[160px]">
              01
            </p>
            <h2 className="-mt-12 text-[38px] font-bold leading-[1.02] tracking-tight text-forest-900 sm:-mt-16 sm:text-[56px]">
              Build it once,{" "}
              <span className="text-brand-500">
                properly
              </span>
            </h2>
            <p className="mt-6 max-w-lg text-lg leading-relaxed text-ink-500">
              One event form holds every field Eventbrite, Luma and Meetup ask for, so you never fill in the same details twice.
            </p>
            <ul className="mt-9 grid gap-4 sm:grid-cols-2">
              <li className="rounded-2xl bg-paper p-5">
                <i className="fa-regular fa-ticket text-xl text-brand-500" />
                <b className="mt-3 block text-forest-900">
                  Tickets &amp; capacity
                </b>
                <span className="text-sm text-ink-500">
                  Free, paid, early bird, VIP, group deals and promo codes.
                </span>
              </li>
              <li className="rounded-2xl bg-paper p-5">
                <i className="fa-regular fa-list-timeline text-xl text-brand-500" />
                <b className="mt-3 block text-forest-900">
                  Agenda &amp; speakers
                </b>
                <span className="text-sm text-ink-500">
                  Sessions, times, bios and photos in one place.
                </span>
              </li>
              <li className="rounded-2xl bg-paper p-5">
                <i className="fa-regular fa-location-dot text-xl text-brand-500" />
                <b className="mt-3 block text-forest-900">
                  In person, online, hybrid
                </b>
                <span className="text-sm text-ink-500">
                  Venue maps or a stream link, released at the right time.
                </span>
              </li>
              <li className="rounded-2xl bg-paper p-5">
                <i className="fa-solid fa-sparkles text-xl text-gold-500" />
                <b className="mt-3 block text-forest-900">
                  Ivy writes the copy
                </b>
                <span className="text-sm text-ink-500">
                  A description, a short summary and tags from a few notes.
                </span>
              </li>
            </ul>
          </div>
          <div className="iv-reveal relative pb-16 lg:pb-0">
            <div className="iv-zoom relative h-[420px] overflow-hidden rounded-[36px] sm:h-[540px]">
              <Image src={workshopLoftImg} alt="Organiser presenting to a small group in a loft" className="h-full w-full object-cover" sizes="100vw" />
              <div className="absolute inset-0 bg-gradient-to-t from-forest-950/80 to-transparent" />
            </div>
            {/* builder card */}
            <div className="absolute -bottom-2 left-4 right-4 rounded-3xl bg-white p-5 shadow-poster ring-1 ring-ink-100 sm:left-auto sm:right-[-20px] sm:w-[360px] lg:bottom-8">
              <div className="flex items-center justify-between">
                <b className="font-display text-lg text-forest-900">
                  Lagos Product Summit
                </b>
                <span className="rounded-full bg-brand-50 px-2.5 py-1 text-xs font-bold text-brand-700">
                  86% ready
                </span>
              </div>
              <div className="mt-3 h-1.5 rounded-full bg-ink-100">
                <div className="h-full w-[86%] rounded-full bg-brand-500" />
              </div>
              <ul className="mt-4 space-y-2 text-sm">
                <li className="flex items-center gap-3">
                  <i className="fa-solid fa-circle-check text-brand-500" />
                  <span className="flex-1 text-forest-900">
                    Basics &amp; cover image
                  </span>
                </li>
                <li className="flex items-center gap-3">
                  <i className="fa-solid fa-circle-check text-brand-500" />
                  <span className="flex-1 text-forest-900">
                    3 ticket types
                  </span>
                </li>
                <li className="flex items-center gap-3">
                  <i className="fa-solid fa-circle-check text-brand-500" />
                  <span className="flex-1 text-forest-900">
                    Agenda · 9 sessions
                  </span>
                </li>
                <li className="flex items-center gap-3">
                  <i className="fa-regular fa-circle text-ink-300" />
                  <span className="flex-1 text-ink-500">
                    Refund policy
                  </span>
                  <span className="text-xs font-semibold text-brand-600">
                    Add
                  </span>
                </li>
              </ul>
              <div className="mt-4 flex gap-3 rounded-2xl bg-forest-900 p-3.5 text-sm text-white">
                <i className="fa-solid fa-sparkles mt-0.5 text-gold-400" />
                <span className="text-white/80">
                  <b className="text-white">
                    Ivy:
                  </b>
                  {" "}Eventbrite needs a refund policy. Want me to add your usual one?
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>
      {/* ============================================================ 02 <ChapterSync />  extension autofill + two-way ledger ============================================================ */}
      <section id="sync" data-chapter="" className="relative scroll-mt-40 overflow-hidden bg-forest-900 py-24 text-white lg:py-32">
        <div aria-hidden="true" className="absolute -right-40 top-10 h-[460px] w-[460px] rounded-full bg-brand-500/20 blur-[120px]" />
        <div className="relative mx-auto max-w-site px-5 lg:px-8">
          <div className="grid gap-10 lg:grid-cols-2 lg:items-end">
            <div className="iv-reveal">
              <p className="font-display text-[120px] font-bold leading-none text-white/[.06] sm:text-[160px]">
                02
              </p>
              <h2 className="-mt-12 text-[38px] font-bold leading-[1.02] tracking-tight sm:-mt-16 sm:text-[56px]">
                List everywhere.
                <br />
                <span className="text-gold-400">
                  Sync both ways.
                </span>
              </h2>
            </div>
            <p className="iv-reveal max-w-lg text-lg leading-relaxed text-white/60">
              The Iventis browser extension fills in each platform&apos;s listing form from your event while you watch. Registrations flow back in. Iventis stays the single source of truth, and it tells you when something drifts.
            </p>
          </div>
          <div className="mt-16 grid gap-6 lg:grid-cols-[1.25fr_1fr]">
            {/* browser autofill mock */}
            <div className="iv-reveal overflow-hidden rounded-[28px] bg-white text-forest-900 shadow-poster">
              <div className="flex items-center gap-3 border-b border-ink-100 bg-paper px-5 py-3">
                <span className="flex gap-1.5">
                  <i className="h-3 w-3 rounded-full bg-[#FF5F57]" />
                  <i className="h-3 w-3 rounded-full bg-[#FEBC2E]" />
                  <i className="h-3 w-3 rounded-full bg-[#28C840]" />
                </span>
                <span className="flex flex-1 items-center gap-2 truncate rounded-lg bg-white px-3 py-1.5 text-xs text-ink-500">
                  <i className="fa-solid fa-lock text-[10px] text-brand-500" />
                  eventbrite.com/manage/events/create
                </span>
                <span className="grid h-7 w-7 place-items-center rounded-full bg-gold-400 text-xs text-forest-950">
                  <i className="fa-solid fa-ticket-simple -rotate-12" />
                </span>
              </div>
              <div className="grid sm:grid-cols-[1fr_220px]">
                <div className="space-y-3 p-6">
                  <p className="text-xs font-bold uppercase tracking-widest text-[#F05537]">
                    Eventbrite · Create event
                  </p>
                  <div className="rounded-xl border-2 border-brand-500 bg-brand-50/60 px-4 py-2.5">
                    <span className="block text-[11px] font-semibold text-ink-500">
                      Event title
                    </span>
                    <span className="font-medium">
                      Lagos Product Summit 2026
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="rounded-xl border-2 border-brand-500 bg-brand-50/60 px-4 py-2.5">
                      <span className="block text-[11px] font-semibold text-ink-500">
                        Date
                      </span>
                      <span className="font-medium">
                        Sat 28 Nov
                      </span>
                    </div>
                    <div className="rounded-xl border-2 border-brand-500 bg-brand-50/60 px-4 py-2.5">
                      <span className="block text-[11px] font-semibold text-ink-500">
                        Starts
                      </span>
                      <span className="font-medium">
                        9:00 AM
                      </span>
                    </div>
                  </div>
                  <div className="rounded-xl border-2 border-gold-400 bg-gold-100/60 px-4 py-2.5">
                    <span className="block text-[11px] font-semibold text-ink-500">
                      Venue
                    </span>
                    <span className="font-medium">
                      Landmark Centre, Victoria Island
                    </span>
                    <span className="ml-1 inline-block h-4 w-0.5 translate-y-0.5 animate-pulse bg-forest-900" />
                  </div>
                  <div className="rounded-xl border border-dashed border-ink-300 px-4 py-2.5 text-ink-300">
                    <span className="block text-[11px] font-semibold">
                      Tickets
                    </span>
                    Waiting…
                  </div>
                </div>
                <div className="border-t border-ink-100 bg-forest-950 p-5 text-white sm:border-l sm:border-t-0">
                  <p className="flex items-center gap-2 text-sm font-bold">
                    <span className="iv-ping relative h-2 w-2 rounded-full bg-brand-300" />
                    Iventis is filling in
                  </p>
                  <ol className="mt-4 space-y-2.5 text-[13px]">
                    <li className="flex items-center gap-2">
                      <i className="fa-solid fa-check text-brand-300" />
                      Title &amp; summary
                    </li>
                    <li className="flex items-center gap-2">
                      <i className="fa-solid fa-check text-brand-300" />
                      Date &amp; time
                    </li>
                    <li className="flex items-center gap-2">
                      <i className="fa-solid fa-spinner-third animate-spin text-gold-400" />
                      Venue
                    </li>
                    <li className="flex items-center gap-2 text-white/40">
                      <i className="fa-regular fa-circle" />
                      3 ticket types
                    </li>
                    <li className="flex items-center gap-2 text-white/40">
                      <i className="fa-regular fa-circle" />
                      Cover image
                    </li>
                  </ol>
                  <p className="mt-5 rounded-xl bg-white/10 p-3 text-xs text-white/70">
                    You review every field before it goes live.
                  </p>
                </div>
              </div>
            </div>
            {/* two-way ledger */}
            <div className="iv-reveal flex flex-col gap-6">
              <div className="rounded-[28px] bg-white/[.06] p-6 ring-1 ring-white/10 backdrop-blur">
                <div className="flex items-center justify-between">
                  <h3 className="font-display text-xl font-bold">
                    Coming home
                  </h3>
                  <span className="text-xs text-white/50">
                    last 24 hours
                  </span>
                </div>
                <ul className="mt-5 space-y-3 text-sm">
                  <li className="flex items-center gap-3">
                    <span className="grid h-9 w-9 place-items-center rounded-full bg-[#F05537] text-xs font-bold">
                      eb
                    </span>
                    <span className="flex-1">
                      Eventbrite
                    </span>
                    <span className="font-semibold text-brand-300">
                      +21
                    </span>
                  </li>
                  <li className="flex items-center gap-3">
                    <span className="grid h-9 w-9 place-items-center rounded-full bg-white text-xs font-bold text-forest-950">
                      lu
                    </span>
                    <span className="flex-1">
                      Luma
                    </span>
                    <span className="font-semibold text-brand-300">
                      +9
                    </span>
                  </li>
                  <li className="flex items-center gap-3">
                    <span className="grid h-9 w-9 place-items-center rounded-full bg-[#ED1C40]">
                      <i className="fa-brands fa-meetup" />
                    </span>
                    <span className="flex-1">
                      Meetup
                    </span>
                    <span className="font-semibold text-brand-300">
                      +4
                    </span>
                  </li>
                  <li className="flex items-center gap-3">
                    <span className="grid h-9 w-9 place-items-center rounded-full bg-gold-400 text-forest-950">
                      <i className="fa-regular fa-globe" />
                    </span>
                    <span className="flex-1">
                      Your page
                    </span>
                    <span className="font-semibold text-brand-300">
                      +38
                    </span>
                  </li>
                </ul>
                <p className="mt-5 border-t border-white/10 pt-4 text-sm text-white/55">
                  <i className="fa-regular fa-code-merge mr-2 text-gold-400" />
                  6 duplicates merged automatically
                </p>
              </div>
              <div className="rounded-[28px] bg-gold-400 p-6 text-forest-950 shadow-gold">
                <p className="flex items-center gap-2 text-sm font-bold">
                  <i className="fa-regular fa-triangle-exclamation" />
                  Change spotted on Luma
                </p>
                <p className="mt-2 text-[15px]">
                  Start time edited to{" "}
                  <b>
                    10:00 AM
                  </b>
                  {" "}on Luma. Iventis says{" "}
                  <b>
                    9:00 AM
                  </b>
                  .
                </p>
                <div className="mt-4 flex flex-wrap gap-2 text-sm font-semibold">
                  <span className="rounded-full bg-forest-950 px-4 py-2 text-white">
                    Keep Iventis
                  </span>
                  <span className="rounded-full bg-white/50 px-4 py-2">
                    Use Luma&apos;s
                  </span>
                </div>
              </div>
            </div>
          </div>
          <div className="iv-reveal mt-12 flex flex-wrap items-center gap-x-8 gap-y-4 text-white/55">
            <span className="text-sm font-semibold uppercase tracking-widest text-white/40">
              Works with
            </span>
            <span className="flex items-center gap-2">
              <span className="grid h-7 w-7 place-items-center rounded-full bg-[#F05537] text-[10px] font-bold text-white">
                eb
              </span>
              Eventbrite
            </span>
            <span className="flex items-center gap-2">
              <span className="grid h-7 w-7 place-items-center rounded-full bg-white text-[10px] font-bold text-forest-950">
                lu
              </span>
              Luma
            </span>
            <span className="flex items-center gap-2">
              <i className="fa-brands fa-meetup text-xl text-[#ED1C40]" />
              Meetup
            </span>
            <span className="flex items-center gap-2">
              <i className="fa-brands fa-facebook text-xl text-[#1877F2]" />
              Facebook Events
            </span>
            <span className="flex items-center gap-2">
              <i className="fa-brands fa-linkedin text-xl text-[#0A66C2]" />
              LinkedIn Events
            </span>
            <span className="flex items-center gap-2">
              <i className="fa-brands fa-chrome text-xl text-gold-400" />
              Chrome · Edge · Brave
            </span>
          </div>
        </div>
      </section>
      {/* ============================================================ 03 <ChapterPages />  three domain tickets ============================================================ */}
      <section id="pages" data-chapter="" className="scroll-mt-40 bg-paper py-24 lg:py-32">
        <div className="mx-auto max-w-site px-5 lg:px-8">
          <div className="iv-reveal max-w-3xl">
            <p className="font-display text-[120px] font-bold leading-none text-forest-900/[.06] sm:text-[160px]">
              03
            </p>
            <h2 className="-mt-12 text-[38px] font-bold leading-[1.02] tracking-tight text-forest-900 sm:-mt-16 sm:text-[56px]">
              A registration page at{" "}
              <span className="text-brand-500">
                your address
              </span>
            </h2>
            <p className="mt-6 max-w-xl text-lg text-ink-500">
              Fast, mobile-first and in your colours. Choose where it lives; switch any time without breaking links.
            </p>
          </div>
          <div className="mt-14 grid gap-8 md:grid-cols-3">
            <article className="iv-reveal drop-shadow-[0_24px_30px_rgba(12,49,48,.15)]">
              <div className="iv-ticket h-full overflow-hidden rounded-[28px] bg-white" style={{ "--notch": "220px" }}>
                <div className="iv-zoom relative h-[220px] overflow-hidden">
                  <Image src={meetupAudienceImg} alt="Meetup audience listening" className="h-full w-full object-cover" sizes="100vw" />
                  <span className="absolute left-4 top-4 rounded-full bg-white px-3 py-1 text-xs font-bold text-forest-900">
                    All plans
                  </span>
                </div>
                <div className="border-t-2 border-dashed border-ink-100 p-6">
                  <h3 className="font-display text-2xl font-bold text-forest-900">
                    Iventis link
                  </h3>
                  <p className="mt-3 truncate rounded-xl bg-paper px-3 py-2 font-mono text-sm text-forest-900">
                    iventis.co/e/product-summit
                  </p>
                  <p className="mt-3 text-sm text-ink-500">
                    Live the second you publish. Nothing to set up.
                  </p>
                </div>
              </div>
            </article>
            <article className="iv-reveal drop-shadow-[0_30px_40px_rgba(12,49,48,.35)] md:-translate-y-6">
              <div className="iv-ticket h-full overflow-hidden rounded-[28px] bg-forest-900 text-white" style={{ "--notch": "220px" }}>
                <div className="iv-zoom relative h-[220px] overflow-hidden">
                  <Image src={keynoteScreenImg} alt="Keynote on a large stage screen" className="h-full w-full object-cover" sizes="100vw" />
                  <span className="absolute left-4 top-4 rounded-full bg-gold-400 px-3 py-1 text-xs font-bold text-forest-950">
                    Organiser
                  </span>
                </div>
                <div className="border-t-2 border-dashed border-white/15 p-6">
                  <h3 className="font-display text-2xl font-bold">
                    Your subdomain
                  </h3>
                  <p className="mt-3 truncate rounded-xl bg-white/10 px-3 py-2 font-mono text-sm">
                    lagosfounders.iventis.co
                  </p>
                  <p className="mt-3 text-sm text-white/60">
                    A home for all your events, with your logo on top.
                  </p>
                </div>
              </div>
            </article>
            <article className="iv-reveal drop-shadow-[0_24px_30px_rgba(12,49,48,.15)]">
              <div className="iv-ticket h-full overflow-hidden rounded-[28px] bg-white" style={{ "--notch": "220px" }}>
                <div className="iv-zoom relative h-[220px] overflow-hidden">
                  <Image src={ballroomSetupImg} alt="Ballroom set for a gala" className="h-full w-full object-cover" sizes="100vw" />
                  <span className="absolute left-4 top-4 rounded-full bg-white px-3 py-1 text-xs font-bold text-forest-900">
                    Organiser · Agency
                  </span>
                </div>
                <div className="border-t-2 border-dashed border-ink-100 p-6">
                  <h3 className="font-display text-2xl font-bold text-forest-900">
                    Your own domain
                  </h3>
                  <p className="mt-3 truncate rounded-xl bg-paper px-3 py-2 font-mono text-sm text-forest-900">
                    events.yourbrand.com
                  </p>
                  <p className="mt-3 text-sm text-ink-500">
                    Add one DNS record. We issue SSL for you.
                  </p>
                </div>
              </div>
            </article>
          </div>
          <div className="iv-reveal mt-14 grid grid-cols-2 gap-x-6 gap-y-4 text-[15px] font-medium text-forest-900 md:grid-cols-4">
            <span className="flex items-center gap-2.5">
              <i className="fa-regular fa-palette text-brand-500" />
              Your colours &amp; logo
            </span>
            <span className="flex items-center gap-2.5">
              <i className="fa-regular fa-list-check text-brand-500" />
              Custom questions
            </span>
            <span className="flex items-center gap-2.5">
              <i className="fa-regular fa-credit-card text-brand-500" />
              Paystack &amp; Stripe
            </span>
            <span className="flex items-center gap-2.5">
              <i className="fa-regular fa-qrcode text-brand-500" />
              QR ticket by email
            </span>
            <span className="flex items-center gap-2.5">
              <i className="fa-regular fa-hourglass-half text-brand-500" />
              Countdown &amp; tickets left
            </span>
            <span className="flex items-center gap-2.5">
              <i className="fa-regular fa-users text-brand-500" />
              Waitlist when full
            </span>
            <span className="flex items-center gap-2.5">
              <i className="fa-regular fa-tags text-brand-500" />
              Promo codes
            </span>
            <span className="flex items-center gap-2.5">
              <i className="fa-regular fa-message-smile text-brand-500" />
              Ivy answers guests
            </span>
          </div>
        </div>
      </section>
      {/* ============================================================ 04 <ChapterEmails />  templates + timeline ============================================================ */}
      <section id="emails" data-chapter="" className="scroll-mt-40 bg-white py-24 lg:py-32">
        <div className="mx-auto max-w-site px-5 lg:px-8">
          <div className="relative isolate overflow-hidden rounded-[40px] bg-forest-950 px-6 py-14 text-white sm:px-12 lg:px-16 lg:py-20">
            <Image src={confettiImg} alt="" className="absolute inset-0 -z-10 h-full w-full object-cover opacity-25" sizes="100vw" />
            <div aria-hidden="true" className="absolute inset-0 -z-10 bg-gradient-to-br from-forest-950 via-forest-950/95 to-forest-900/60" />
            <div className="grid gap-10 lg:grid-cols-2 lg:items-end">
              <div className="iv-reveal">
                <p className="font-display text-[120px] font-bold leading-none text-white/[.06] sm:text-[160px]">
                  04
                </p>
                <h2 className="-mt-12 text-[38px] font-bold leading-[1.02] tracking-tight sm:-mt-16 sm:text-[56px]">
                  Follow-ups that{" "}
                  <span className="text-gold-400">
                    send themselves
                  </span>
                </h2>
              </div>
              <p className="iv-reveal max-w-lg text-lg text-white/60">
                Pick a template for each step, change the words and the design, and switch it on. Before, during and after the event, every guest gets the right email on time.
              </p>
            </div>
            {/* templates */}
            <div className="mt-14 grid gap-5 sm:grid-cols-3">
              <figure className="iv-reveal rounded-3xl bg-white p-3 text-forest-900">
                <div className="overflow-hidden rounded-2xl bg-paper">
                  <div className="relative h-28">
                    <Image src={festivalPhonesImg} alt="" className="h-full w-full object-cover" sizes="100vw" />
                    <div className="absolute inset-0 bg-gradient-to-t from-forest-950/90 to-transparent" />
                    <p className="absolute bottom-2 left-3 font-display font-bold text-white">
                      You&apos;re in, Amara!
                    </p>
                  </div>
                  <div className="space-y-1.5 p-3">
                    <div className="h-2 w-4/5 rounded bg-ink-100" />
                    <div className="h-2 w-3/5 rounded bg-ink-100" />
                    <div className="mt-3 h-6 w-24 rounded-full bg-brand-500" />
                  </div>
                </div>
                <figcaption className="flex items-center justify-between px-2 pb-1 pt-3 text-sm">
                  <b>
                    Bold
                  </b>
                  <span className="text-ink-500">
                    photo header
                  </span>
                </figcaption>
              </figure>
              <figure className="iv-reveal rounded-3xl bg-white p-3 text-forest-900">
                <div className="space-y-2 rounded-2xl bg-white p-4 ring-1 ring-ink-100">
                  <p className="font-display text-sm font-bold">
                    Lagos Founders
                  </p>
                  <div className="h-px bg-ink-100" />
                  <p className="pt-1 text-sm font-semibold">
                    One week to go
                  </p>
                  <div className="h-2 w-full rounded bg-ink-100" />
                  <div className="h-2 w-5/6 rounded bg-ink-100" />
                  <div className="h-2 w-2/3 rounded bg-ink-100" />
                  <p className="pt-2 text-xs font-semibold text-brand-600 underline">
                    See the agenda
                  </p>
                </div>
                <figcaption className="flex items-center justify-between px-2 pb-1 pt-3 text-sm">
                  <b>
                    Minimal
                  </b>
                  <span className="text-ink-500">
                    reads like a letter
                  </span>
                </figcaption>
              </figure>
              <figure className="iv-reveal rounded-3xl bg-white p-3 text-forest-900">
                <div className="rounded-2xl bg-forest-900 p-4">
                  <div className="iv-ticket rounded-xl bg-gold-400 p-3 text-forest-950" style={{ "--notch": "50%", "--r": "8px" }}>
                    <p className="text-[10px] font-bold uppercase tracking-widest">
                      Admit one · VIP
                    </p>
                    <p className="font-display font-bold">
                      Product Summit
                    </p>
                    <div className="mt-2 flex items-center justify-between border-t border-dashed border-forest-950/30 pt-2 text-xs">
                      <span>
                        Sat 28 Nov · 9 AM
                      </span>
                      <i className="fa-regular fa-qrcode text-2xl" />
                    </div>
                  </div>
                </div>
                <figcaption className="flex items-center justify-between px-2 pb-1 pt-3 text-sm">
                  <b>
                    Ticket
                  </b>
                  <span className="text-ink-500">
                    QR front and centre
                  </span>
                </figcaption>
              </figure>
            </div>
            {/* timeline */}
            <ol className="iv-reveal mt-12 grid gap-3 text-sm sm:grid-cols-3 lg:grid-cols-6">
              <li className="rounded-2xl bg-white/[.07] p-4 ring-1 ring-white/10">
                <span className="text-xs text-white/45">
                  On sign-up
                </span>
                <b className="mt-1 block">
                  Confirmation
                </b>
              </li>
              <li className="rounded-2xl bg-white/[.07] p-4 ring-1 ring-white/10">
                <span className="text-xs text-white/45">
                  7 days before
                </span>
                <b className="mt-1 block">
                  One week to go
                </b>
              </li>
              <li className="rounded-2xl bg-white/[.07] p-4 ring-1 ring-white/10">
                <span className="text-xs text-white/45">
                  1 day before
                </span>
                <b className="mt-1 block">
                  Directions
                </b>
              </li>
              <li className="rounded-2xl bg-gold-400 p-4 text-forest-950">
                <span className="text-xs text-forest-950/60">
                  The day
                </span>
                <b className="mt-1 block">
                  Your QR ticket
                </b>
              </li>
              <li className="rounded-2xl bg-brand-500 p-4">
                <span className="text-xs text-white/70">
                  After
                </span>
                <b className="mt-1 block">
                  Thanks + slides
                </b>
              </li>
              <li className="rounded-2xl bg-brand-500 p-4">
                <span className="text-xs text-white/70">
                  After
                </span>
                <b className="mt-1 block">
                  Feedback survey
                </b>
              </li>
            </ol>
            <p className="mt-5 text-sm text-white/45">
              <i className="fa-regular fa-user-xmark mr-2" />
              No-shows get their own “sorry we missed you” email, with the recording.
            </p>
          </div>
        </div>
      </section>
      {/* ============================================================ 05 <ChapterContacts /> ============================================================ */}
      <section id="contacts" data-chapter="" className="scroll-mt-40 bg-paper py-24 lg:py-32">
        <div className="mx-auto grid max-w-site items-center gap-16 px-5 lg:grid-cols-[1fr_1.1fr] lg:px-8">
          <div className="iv-reveal relative order-2 lg:order-1">
            <div className="grid grid-cols-6 grid-rows-6 gap-3 sm:h-[520px]">
              <div className="iv-zoom col-span-3 row-span-4 h-[260px] overflow-hidden rounded-3xl sm:h-auto">
                <Image src={dinnerSocialImg} alt="Guests chatting over dinner" className="h-full w-full object-cover" sizes="100vw" />
              </div>
              <div className="iv-zoom col-span-3 row-span-3 h-[200px] overflow-hidden rounded-3xl sm:h-auto">
                <Image src={peopleP3Img} alt="Guest portrait" className="h-full w-full object-cover" sizes="100vw" />
              </div>
              <div className="col-span-3 row-span-3 hidden place-items-center rounded-3xl bg-forest-900 p-6 text-center text-white sm:grid">
                <div>
                  <p className="font-display text-5xl font-bold text-gold-400">
                    3,284
                  </p>
                  <p className="mt-1 text-xs uppercase tracking-widest text-white/55">
                    guests, one list
                  </p>
                </div>
              </div>
              <div className="iv-zoom col-span-3 row-span-2 hidden overflow-hidden rounded-3xl sm:block">
                <Image src={peopleP6Img} alt="Guest portrait" className="h-full w-full object-cover" sizes="100vw" />
              </div>
            </div>
          </div>
          <div className="iv-reveal order-1 lg:order-2">
            <p className="font-display text-[120px] font-bold leading-none text-forest-900/[.06] sm:text-[160px]">
              05
            </p>
            <h2 className="-mt-12 text-[38px] font-bold leading-[1.02] tracking-tight text-forest-900 sm:-mt-16 sm:text-[56px]">
              Your crowd,{" "}
              <span className="text-brand-500">
                kept for next time
              </span>
            </h2>
            <p className="mt-6 max-w-lg text-lg text-ink-500">
              Everyone who signs up, on any platform, lands in one contact list with their full history: what they bought, whether they came, how they found you.
            </p>
            <div className="mt-9 overflow-hidden rounded-3xl bg-white ring-1 ring-forest-900/10">
              <div className="flex items-center justify-between border-b border-ink-100 px-5 py-3.5">
                <b className="text-forest-900">
                  Smart segments
                </b>
                <span className="text-xs text-ink-500">
                  update themselves
                </span>
              </div>
              <ul className="divide-y divide-ink-100 text-[15px]">
                <li className="flex items-center gap-4 px-5 py-3.5">
                  <i className="fa-regular fa-repeat w-5 text-brand-500" />
                  <span className="flex-1 text-forest-900">
                    Came to 2+ events
                  </span>
                  <b className="text-forest-900">
                    912
                  </b>
                </li>
                <li className="flex items-center gap-4 px-5 py-3.5">
                  <i className="fa-regular fa-crown w-5 text-gold-500" />
                  <span className="flex-1 text-forest-900">
                    VIP buyers
                  </span>
                  <b className="text-forest-900">
                    146
                  </b>
                </li>
                <li className="flex items-center gap-4 px-5 py-3.5">
                  <i className="fa-regular fa-user-clock w-5 text-ink-500" />
                  <span className="flex-1 text-forest-900">
                    Registered, didn&apos;t come
                  </span>
                  <b className="text-forest-900">
                    403
                  </b>
                </li>
                <li className="flex items-center gap-4 px-5 py-3.5">
                  <i className="fa-regular fa-location-dot w-5 text-brand-500" />
                  <span className="flex-1 text-forest-900">
                    Lives in Lagos · tech
                  </span>
                  <b className="text-forest-900">
                    1,870
                  </b>
                </li>
              </ul>
            </div>
            <p className="mt-5 flex items-center gap-2 text-sm text-ink-500">
              <i className="fa-regular fa-shield-check text-brand-500" />
              Your list is yours. Export any time. We never email your guests ourselves.
            </p>
          </div>
        </div>
      </section>
      {/* ============================================================ 06 <ChapterDay />  full-bleed photo, scanner + analytics ============================================================ */}
      <section id="day" data-chapter="" className="relative isolate scroll-mt-40 overflow-hidden py-24 text-white lg:py-32">
        <Image src={hallCrowdImg} alt="" className="absolute inset-0 -z-20 h-full w-full object-cover" sizes="100vw" />
        <div aria-hidden="true" className="absolute inset-0 -z-10 bg-gradient-to-b from-forest-950/90 via-forest-950/80 to-forest-950" />
        <div className="mx-auto max-w-site px-5 lg:px-8">
          <div className="iv-reveal mx-auto max-w-3xl text-center">
            <p className="font-display text-[120px] font-bold leading-none text-white/[.08] sm:text-[160px]">
              06
            </p>
            <h2 className="-mt-12 text-[38px] font-bold leading-[1.02] tracking-tight sm:-mt-16 sm:text-[56px]">
              On the day,{" "}
              <span className="text-gold-400">
                and the day after
              </span>
            </h2>
            <p className="mx-auto mt-6 max-w-xl text-lg text-white/65">
              Scan tickets at the door with any phone, watch arrivals live, then see which platform actually filled the room.
            </p>
          </div>
          <div className="mt-16 grid items-center gap-8 lg:grid-cols-[1fr_auto_1fr]">
            <div className="iv-reveal space-y-4">
              <div className="rounded-3xl bg-white/[.08] p-5 ring-1 ring-white/10 backdrop-blur">
                <i className="fa-regular fa-wifi-slash text-xl text-gold-400" />
                <b className="mt-3 block">
                  Works offline
                </b>
                <span className="text-sm text-white/60">
                  Weak signal at the venue? Scans save and sync later.
                </span>
              </div>
              <div className="rounded-3xl bg-white/[.08] p-5 ring-1 ring-white/10 backdrop-blur">
                <i className="fa-regular fa-user-plus text-xl text-gold-400" />
                <b className="mt-3 block">
                  Walk-ins welcome
                </b>
                <span className="text-sm text-white/60">
                  Register and check in someone at the door in seconds.
                </span>
              </div>
              <div className="rounded-3xl bg-white/[.08] p-5 ring-1 ring-white/10 backdrop-blur">
                <i className="fa-regular fa-users-gear text-xl text-gold-400" />
                <b className="mt-3 block">
                  Many doors, one count
                </b>
                <span className="text-sm text-white/60">
                  Every staff phone updates the same live total.
                </span>
              </div>
            </div>
            {/* phone scanner */}
            <div className="iv-reveal mx-auto w-[270px] rounded-[44px] bg-forest-950 p-3 shadow-poster ring-1 ring-white/15">
              <div className="overflow-hidden rounded-[34px] bg-forest-900">
                <div className="relative h-[300px] overflow-hidden">
                  <Image src={meetupAudienceImg} alt="" className="h-full w-full object-cover opacity-50" sizes="100vw" />
                  <div className="absolute inset-10 rounded-3xl border-2 border-gold-400/80" />
                  <div className="iv-scanline absolute inset-x-12 h-0.5 rounded-full bg-gold-400 shadow-[0_0_20px_4px_rgba(232,176,75,.6)]" />
                </div>
                <div className="flex items-center gap-3 bg-brand-500 p-4">
                  <span className="grid h-11 w-11 place-items-center rounded-full bg-white text-brand-600">
                    <i className="fa-solid fa-check" />
                  </span>
                  <span>
                    <b className="block">
                      Tunde Bakare
                    </b>
                    <span className="text-xs text-white/75">
                      Standard · checked in
                    </span>
                  </span>
                </div>
                <div className="flex justify-between p-4 text-sm">
                  <span className="text-white/60">
                    Arrived
                  </span>
                  <b>
                    287 / 412
                  </b>
                </div>
              </div>
            </div>
            <div className="iv-reveal rounded-[28px] bg-white p-6 text-forest-900 shadow-poster">
              <div className="flex items-center justify-between">
                <b className="font-display text-lg">
                  Who actually came
                </b>
                <span className="text-xs text-ink-500">
                  turnout by source
                </span>
              </div>
              <div className="mt-5 space-y-4 text-sm">
                <div>
                  <div className="flex justify-between">
                    <span>
                      Your page
                    </span>
                    <b>
                      82%
                    </b>
                  </div>
                  <div className="mt-1.5 h-2.5 rounded-full bg-ink-100">
                    <div className="h-full w-[82%] rounded-full bg-brand-500" />
                  </div>
                </div>
                <div>
                  <div className="flex justify-between">
                    <span>
                      Eventbrite
                    </span>
                    <b>
                      71%
                    </b>
                  </div>
                  <div className="mt-1.5 h-2.5 rounded-full bg-ink-100">
                    <div className="h-full w-[71%] rounded-full bg-brand-500" />
                  </div>
                </div>
                <div>
                  <div className="flex justify-between">
                    <span>
                      Luma
                    </span>
                    <b>
                      68%
                    </b>
                  </div>
                  <div className="mt-1.5 h-2.5 rounded-full bg-ink-100">
                    <div className="h-full w-[68%] rounded-full bg-brand-500" />
                  </div>
                </div>
                <div>
                  <div className="flex justify-between">
                    <span>
                      Meetup
                    </span>
                    <b>
                      44%
                    </b>
                  </div>
                  <div className="mt-1.5 h-2.5 rounded-full bg-ink-100">
                    <div className="h-full w-[44%] rounded-full bg-brand-500" />
                  </div>
                </div>
              </div>
              <p className="mt-5 rounded-2xl bg-paper p-3 text-sm text-ink-500">
                <i className="fa-solid fa-sparkles mr-1.5 text-gold-500" />
                Meetup sign-ups come less often. Try a reminder 2 hours before.
              </p>
            </div>
          </div>
        </div>
      </section>
      {/* ============================================================ 07 <ChapterTeam />  bento: Ivy, roles, integrations ============================================================ */}
      <section id="team" data-chapter="" className="scroll-mt-40 bg-white py-24 lg:py-32">
        <div className="mx-auto max-w-site px-5 lg:px-8">
          <div className="iv-reveal max-w-3xl">
            <p className="font-display text-[120px] font-bold leading-none text-forest-900/[.06] sm:text-[160px]">
              07
            </p>
            <h2 className="-mt-12 text-[38px] font-bold leading-[1.02] tracking-tight text-forest-900 sm:-mt-16 sm:text-[56px]">
              Bring the team.{" "}
              <span className="text-brand-500">
                Bring Ivy.
              </span>
            </h2>
          </div>
          <div className="mt-14 grid gap-5 md:grid-cols-6">
            <article className="iv-reveal relative overflow-hidden rounded-[32px] bg-brand-500 p-7 text-white md:col-span-3 md:row-span-2">
              <div className="flex items-center gap-3">
                <span className="grid h-12 w-12 place-items-center rounded-full bg-gold-400 text-lg text-forest-950">
                  <i className="fa-solid fa-sparkles" />
                </span>
                <div>
                  <h3 className="font-display text-2xl font-bold">
                    Ivy, your co-organiser
                  </h3>
                  <p className="text-sm text-white/75">
                    Built into every screen
                  </p>
                </div>
              </div>
              <div className="mt-8 space-y-3 text-sm">
                <div className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-md bg-forest-950 px-4 py-3">
                  Which ticket sold best last time?
                </div>
                <div className="w-fit max-w-[90%] rounded-2xl rounded-bl-md bg-white px-4 py-3 text-forest-900">
                  Early bird sold out in 4 days. Standard sold steadily, mostly through Eventbrite. Want early bird back, with 50 more seats?
                </div>
                <div className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-md bg-forest-950 px-4 py-3">
                  Yes, and write the announcement email.
                </div>
                <div className="flex w-fit items-center gap-2 rounded-2xl rounded-bl-md bg-white px-4 py-3 text-forest-900">
                  <i className="fa-regular fa-wand-magic-sparkles text-brand-500" />
                  Done. Draft is in Emails, ready for you.
                </div>
              </div>
              <ul className="mt-8 grid grid-cols-2 gap-2 text-sm text-white/85">
                <li>
                  <i className="fa-regular fa-check mr-2" />
                  Writes descriptions
                </li>
                <li>
                  <i className="fa-regular fa-check mr-2" />
                  Drafts emails
                </li>
                <li>
                  <i className="fa-regular fa-check mr-2" />
                  Answers guests
                </li>
                <li>
                  <i className="fa-regular fa-check mr-2" />
                  Spots patterns
                </li>
              </ul>
            </article>
            <article className="iv-reveal rounded-[32px] bg-paper p-7 md:col-span-3">
              <div className="flex items-start justify-between">
                <div>
                  <h3 className="font-display text-2xl font-bold text-forest-900">
                    Roles that fit the job
                  </h3>
                  <p className="mt-1 text-sm text-ink-500">
                    Everyone sees what they need, nothing more.
                  </p>
                </div>
                <i className="fa-regular fa-user-shield text-2xl text-brand-500" />
              </div>
              <ul className="mt-6 space-y-3 text-sm">
                <li className="flex items-center gap-3">
                  <Image src={peopleP1Img} alt="" className="h-9 w-9 rounded-full object-cover" sizes="36px" />
                  <span className="flex-1 font-medium text-forest-900">
                    Amara · Owner
                  </span>
                  <span className="rounded-full bg-forest-900 px-2.5 py-1 text-xs font-semibold text-white">
                    Everything
                  </span>
                </li>
                <li className="flex items-center gap-3">
                  <Image src={peopleP2Img} alt="" className="h-9 w-9 rounded-full object-cover" sizes="36px" />
                  <span className="flex-1 font-medium text-forest-900">
                    Kola · Co-organiser
                  </span>
                  <span className="rounded-full bg-brand-100 px-2.5 py-1 text-xs font-semibold text-brand-700">
                    Events &amp; emails
                  </span>
                </li>
                <li className="flex items-center gap-3">
                  <Image src={peopleP5Img} alt="" className="h-9 w-9 rounded-full object-cover" sizes="36px" />
                  <span className="flex-1 font-medium text-forest-900">
                    Ife · Door staff
                  </span>
                  <span className="rounded-full bg-gold-100 px-2.5 py-1 text-xs font-semibold text-gold-700">
                    Check-in only
                  </span>
                </li>
              </ul>
            </article>
            <article className="iv-reveal rounded-[32px] bg-forest-900 p-7 text-white md:col-span-3">
              <h3 className="font-display text-2xl font-bold">
                Plays well with your tools
              </h3>
              <div className="mt-6 grid grid-cols-3 gap-3 text-center text-xs text-white/70 sm:grid-cols-6 md:grid-cols-3 xl:grid-cols-6">
                <span className="rounded-2xl bg-white/[.07] px-2 py-4">
                  <i className="fa-regular fa-credit-card mb-2 block text-xl text-brand-300" />
                  Paystack
                </span>
                <span className="rounded-2xl bg-white/[.07] px-2 py-4">
                  <i className="fa-brands fa-stripe-s mb-2 block text-xl text-brand-300" />
                  Stripe
                </span>
                <span className="rounded-2xl bg-white/[.07] px-2 py-4">
                  <i className="fa-brands fa-google mb-2 block text-xl text-brand-300" />
                  Calendar
                </span>
                <span className="rounded-2xl bg-white/[.07] px-2 py-4">
                  <i className="fa-brands fa-whatsapp mb-2 block text-xl text-brand-300" />
                  WhatsApp
                </span>
                <span className="rounded-2xl bg-white/[.07] px-2 py-4">
                  <i className="fa-regular fa-video mb-2 block text-xl text-brand-300" />
                  Zoom
                </span>
                <span className="rounded-2xl bg-white/[.07] px-2 py-4">
                  <i className="fa-regular fa-file-csv mb-2 block text-xl text-brand-300" />
                  CSV
                </span>
              </div>
            </article>
          </div>
        </div>
      </section>
      {/* ============================================================ <BeforeAfter />  the old way vs Iventis ============================================================ */}
      <section className="bg-paper py-24 lg:py-32">
        <div className="mx-auto max-w-site px-5 lg:px-8">
          <h2 className="iv-reveal mx-auto max-w-3xl text-center text-[38px] font-bold leading-[1.02] tracking-tight text-forest-900 sm:text-[56px]">
            Five tabs and a spreadsheet,{" "}
            <span className="text-brand-500">
              or one place
            </span>
          </h2>
          <div className="mt-14 grid gap-6 lg:grid-cols-2">
            <div className="iv-reveal rounded-[32px] bg-white p-8 ring-1 ring-forest-900/10">
              <p className="font-display text-sm font-bold uppercase tracking-[.2em] text-ink-300">
                Without Iventis
              </p>
              <ul className="mt-6 space-y-4 text-[15px] text-ink-500">
                <li className="flex gap-3">
                  <i className="fa-regular fa-xmark mt-1 text-ink-300" />
                  <span>
                    Copy the same event into Eventbrite, Luma and Meetup, one field at a time.
                  </span>
                </li>
                <li className="flex gap-3">
                  <i className="fa-regular fa-xmark mt-1 text-ink-300" />
                  <span>
                    Change the time and hope you remembered every listing.
                  </span>
                </li>
                <li className="flex gap-3">
                  <i className="fa-regular fa-xmark mt-1 text-ink-300" />
                  <span>
                    Export four guest lists and merge them by hand.
                  </span>
                </li>
                <li className="flex gap-3">
                  <i className="fa-regular fa-xmark mt-1 text-ink-300" />
                  <span>
                    Write reminders the night before, from memory.
                  </span>
                </li>
                <li className="flex gap-3">
                  <i className="fa-regular fa-xmark mt-1 text-ink-300" />
                  <span>
                    Lose the guest list when the event is over.
                  </span>
                </li>
              </ul>
              <p className="mt-8 font-display text-4xl font-bold text-ink-300">
                ≈ 8 hours
              </p>
            </div>
            <div className="iv-reveal rounded-[32px] bg-forest-900 p-8 text-white shadow-lift">
              <p className="font-display text-sm font-bold uppercase tracking-[.2em] text-gold-400">
                With Iventis
              </p>
              <ul className="mt-6 space-y-4 text-[15px]">
                <li className="flex gap-3">
                  <i className="fa-solid fa-circle-check mt-1 text-brand-300" />
                  <span>
                    Build once, publish everywhere with the extension.
                  </span>
                </li>
                <li className="flex gap-3">
                  <i className="fa-solid fa-circle-check mt-1 text-brand-300" />
                  <span>
                    Change it in Iventis; every listing follows.
                  </span>
                </li>
                <li className="flex gap-3">
                  <i className="fa-solid fa-circle-check mt-1 text-brand-300" />
                  <span>
                    One guest list, duplicates already merged.
                  </span>
                </li>
                <li className="flex gap-3">
                  <i className="fa-solid fa-circle-check mt-1 text-brand-300" />
                  <span>
                    Follow-ups go out on schedule, from your templates.
                  </span>
                </li>
                <li className="flex gap-3">
                  <i className="fa-solid fa-circle-check mt-1 text-brand-300" />
                  <span>
                    Every guest stays in your contacts for next time.
                  </span>
                </li>
              </ul>
              <p className="mt-8 font-display text-4xl font-bold text-gold-400">
                ≈ 2 hours
              </p>
            </div>
          </div>
          <p className="mt-6 text-center text-xs text-ink-300">
            Illustrative figures for the design phase.
          </p>
        </div>
      </section>
      {/* ============================================================ <FinalCta /> ============================================================ */}
      <section className="bg-white px-4 pb-4 pt-4">
        <div className="relative isolate overflow-hidden rounded-[44px] bg-forest-950 px-6 py-24 text-center text-white sm:py-32">
          <Image src={concertHeartsImg} alt="" className="absolute inset-0 -z-20 h-full w-full object-cover opacity-50" sizes="100vw" />
          <div aria-hidden="true" className="absolute inset-0 -z-10 bg-gradient-to-t from-forest-950 via-forest-950/70 to-forest-950/40" />
          <h2 className="iv-reveal mx-auto max-w-4xl font-display text-[38px] font-bold uppercase leading-[.95] tracking-tight sm:text-7xl">
            Seen enough?{" "}
            <span className="text-gold-400">
              Start organising.
            </span>
          </h2>
          <p className="iv-reveal mx-auto mt-6 max-w-xl text-lg text-white/70">
            Free for your first two events. No card needed.
          </p>
          <div className="iv-reveal mt-10 flex flex-wrap justify-center gap-4">
            <Link href="/signup" className="inline-flex items-center gap-2.5 rounded-full bg-gold-400 px-8 py-4 font-semibold text-forest-950 shadow-gold transition hover:-translate-y-0.5 hover:bg-gold-300">
              Start organising{" "}
              <i className="fa-regular fa-arrow-right" />
            </Link>
            <Link href="/pricing" className="inline-flex items-center gap-2 rounded-full border border-white/30 px-8 py-4 font-medium backdrop-blur transition hover:bg-white/10">
              See pricing
            </Link>
          </div>
        </div>
      </section>
    </main>
    </>
  );
}
