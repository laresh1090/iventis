import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import concertHeartsImg from "@/assets/images/concert-hearts.jpg";
import dinnerSocialImg from "@/assets/images/dinner-social.jpg";
import festivalPhonesImg from "@/assets/images/festival-phones.jpg";
import hallCrowdImg from "@/assets/images/hall-crowd.jpg";
import micImg from "@/assets/images/mic.jpg";
import { EmailEditor } from "@/components/app/EmailEditor";
import { ChoiceOption, ChoiceScope, ChoiceShow } from "@/components/ui/choice";
import { DrawerOpen, DrawerScope } from "@/components/ui/drawer";
import { Toggle } from "@/components/ui/toggle";

export const metadata: Metadata = {
  title: { absolute: "Email follow-ups · Iventis" },
};

export default function EmailsPage() {
  return (
    <>
    <DrawerScope>
    <ChoiceScope name="emails" initial="sequences">
    <main className="px-4 py-8 sm:px-6 lg:px-8 lg:py-10">
      <div className="mx-auto max-w-[1320px]">
        {/* header */}
        <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="text-[32px] font-bold leading-tight tracking-tight text-forest-900 sm:text-4xl">
              Email follow-ups
            </h1>
            <p className="mt-1 text-ink-500">
              Automatic emails before, during and after every event. Pick a template, make it yours.
            </p>
          </div>
          <button type="button" className="inline-flex items-center justify-center gap-2 rounded-full bg-gold-400 px-6 py-3 font-semibold text-forest-950 shadow-gold transition hover:bg-gold-300">
            <i className="fa-regular fa-plus" />
            New sequence
          </button>
        </div>
        {/* tabs */}
        <div data-tabs="emails" role="tablist" aria-label="Email sections" className="iv-noscroll -mx-4 mt-8 flex gap-1 overflow-x-auto px-4 text-sm font-semibold sm:mx-0 sm:px-0">
          <ChoiceOption scope="emails" value="sequences" role="tab" data-panel="sequences" className="shrink-0 rounded-full px-4 py-2.5 text-ink-500 transition hover:text-forest-900 aria-selected:bg-forest-900 aria-selected:text-white">
            Sequences{" "}
            <span className="ml-1 opacity-60">
              4
            </span>
          </ChoiceOption>
          <ChoiceOption scope="emails" value="templates" role="tab" data-panel="templates" className="shrink-0 rounded-full px-4 py-2.5 text-ink-500 transition hover:text-forest-900 aria-selected:bg-forest-900 aria-selected:text-white">
            Templates{" "}
            <span className="ml-1 opacity-60">
              24
            </span>
          </ChoiceOption>
          <ChoiceOption scope="emails" value="broadcasts" role="tab" data-panel="broadcasts" className="shrink-0 rounded-full px-4 py-2.5 text-ink-500 transition hover:text-forest-900 aria-selected:bg-forest-900 aria-selected:text-white">
            One-off emails
          </ChoiceOption>
        </div>
        {/* ===================== SEQUENCES ===================== */}
        <ChoiceShow scope="emails" values={["sequences"]} data-tab-panel="sequences" className="mt-6 grid gap-6 xl:grid-cols-[340px_1fr]">
          {/* sequence list */}
          <aside className="space-y-3">
            <button type="button" aria-current="true" className="group block w-full rounded-[24px] bg-forest-900 p-5 text-left text-white ring-1 ring-forest-900">
              <div className="flex items-center justify-between">
                <b className="font-display text-lg">
                  Conference standard
                </b>
                <span className="flex items-center gap-1.5 text-xs font-semibold text-brand-300">
                  <span className="h-1.5 w-1.5 rounded-full bg-brand-300" />
                  Running
                </span>
              </div>
              <p className="mt-1 text-sm text-white/55">
                8 emails · used by 2 events
              </p>
              <div className="mt-4 flex items-center gap-1">
                <span className="h-1.5 flex-1 rounded-full bg-brand-400" />
                <span className="h-1.5 flex-1 rounded-full bg-brand-400" />
                <span className="h-1.5 flex-1 rounded-full bg-brand-400" />
                <span className="h-1.5 flex-1 rounded-full bg-gold-400" />
                <span className="h-1.5 flex-1 rounded-full bg-white/15" />
                <span className="h-1.5 flex-1 rounded-full bg-white/15" />
                <span className="h-1.5 flex-1 rounded-full bg-white/15" />
                <span className="h-1.5 flex-1 rounded-full bg-white/15" />
              </div>
              <p className="mt-3 text-xs text-white/55">
                <b className="text-white">
                  68%
                </b>
                {" "}avg. open rate
              </p>
            </button>
            <button type="button" className="block w-full rounded-[24px] bg-white p-5 text-left ring-1 ring-forest-900/10 transition hover:ring-forest-900/30">
              <div className="flex items-center justify-between">
                <b className="font-display text-lg text-forest-900">
                  Meetup quick
                </b>
                <span className="flex items-center gap-1.5 text-xs font-semibold text-brand-600">
                  <span className="h-1.5 w-1.5 rounded-full bg-brand-500" />
                  Running
                </span>
              </div>
              <p className="mt-1 text-sm text-ink-500">
                4 emails · used by 1 event
              </p>
              <p className="mt-3 text-xs text-ink-500">
                <b className="text-forest-900">
                  72%
                </b>
                {" "}avg. open rate
              </p>
            </button>
            <button type="button" className="block w-full rounded-[24px] bg-white p-5 text-left ring-1 ring-forest-900/10 transition hover:ring-forest-900/30">
              <div className="flex items-center justify-between">
                <b className="font-display text-lg text-forest-900">
                  Dinners &amp; socials
                </b>
                <span className="flex items-center gap-1.5 text-xs font-semibold text-brand-600">
                  <span className="h-1.5 w-1.5 rounded-full bg-brand-500" />
                  Running
                </span>
              </div>
              <p className="mt-1 text-sm text-ink-500">
                5 emails · used by 1 event
              </p>
              <p className="mt-3 text-xs text-ink-500">
                <b className="text-forest-900">
                  81%
                </b>
                {" "}avg. open rate
              </p>
            </button>
            <button type="button" className="block w-full rounded-[24px] bg-white p-5 text-left ring-1 ring-forest-900/10 transition hover:ring-forest-900/30">
              <div className="flex items-center justify-between">
                <b className="font-display text-lg text-forest-900">
                  Workshop online
                </b>
                <span className="rounded-full bg-paper px-2 py-0.5 text-xs font-semibold text-ink-500">
                  Paused
                </span>
              </div>
              <p className="mt-1 text-sm text-ink-500">
                4 emails · not in use
              </p>
            </button>
            <div className="rounded-[24px] bg-gold-100 p-5 ring-1 ring-gold-300">
              <p className="flex items-center gap-2 font-semibold text-forest-900">
                <i className="fa-solid fa-sparkles text-gold-600" />
                Ivy suggests
              </p>
              <p className="mt-1 text-sm text-ink-700">
                Guests who get a “meet the speakers” email turn up 12% more. Add one to Meetup quick?
              </p>
              <button type="button" className="mt-3 rounded-full bg-forest-900 px-4 py-2 text-xs font-semibold text-white hover:bg-forest-800">
                Add it for me
              </button>
            </div>
          </aside>
          {/* sequence builder */}
          <section className="min-w-0 rounded-[28px] bg-white p-5 ring-1 ring-forest-900/10 sm:p-8">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <h2 className="font-display text-2xl font-bold text-forest-900">
                  Conference standard
                </h2>
                <p className="mt-1 text-sm text-ink-500">
                  Used by{" "}
                  <Link href="/events/lagos-product-summit-2026" className="font-medium text-forest-900 underline decoration-ink-300 underline-offset-2">
                    Lagos Product Summit 2026
                  </Link>
                  {" "}and{" "}
                  <a href="#" className="font-medium text-forest-900 underline decoration-ink-300 underline-offset-2">
                    Product Leaders Panel
                  </a>
                </p>
              </div>
              <div className="flex gap-2">
                <button type="button" className="rounded-full px-4 py-2.5 text-sm font-semibold text-forest-900 ring-1 ring-forest-900/15 hover:ring-forest-900/40">
                  <i className="fa-regular fa-pause mr-1.5" />
                  Pause
                </button>
                <button type="button" className="rounded-full bg-forest-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-forest-800">
                  <i className="fa-regular fa-paper-plane-top mr-1.5 text-gold-400" />
                  Send test
                </button>
              </div>
            </div>
            {/* BEFORE */}
            <p className="mt-8 flex items-center gap-3 text-xs font-bold uppercase tracking-[.18em] text-brand-600">
              <span className="h-px w-6 bg-brand-300" />
              Before the event
            </p>
            <ol className="relative mt-4 space-y-3 before:absolute before:bottom-6 before:left-[23px] before:top-6 before:w-px before:bg-brand-200">
              {/* step */}
              <li className="relative flex gap-4">
                <span className="relative z-10 grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-brand-500 text-white">
                  <i className="fa-regular fa-ticket" />
                </span>
                <div className="flex min-w-0 flex-1 flex-col gap-3 rounded-2xl bg-paper p-4 sm:flex-row sm:items-center">
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-brand-700">
                      On registration
                    </p>
                    <p className="truncate font-medium text-forest-900">
                      You&apos;re in, &#123;first_name&#125;! Here&apos;s your ticket
                    </p>
                    <p className="text-xs text-ink-500">
                      Template: Ticket stub · 412 sent ·{" "}
                      <b className="text-forest-900">
                        81%
                      </b>
                      {" "}opened
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Toggle initial={true} data-toggle="" aria-label="Email on" className="group relative h-6 w-11 rounded-full bg-ink-100 transition aria-pressed:bg-brand-500">
                      <span className="absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition group-aria-pressed:translate-x-5" />
                    </Toggle>
                    <DrawerOpen target="email-editor" payload={{ template: "ticket", subject: "You're in, {first_name}! Here's your ticket", heading: "You're in. See you there!" }} className="rounded-full bg-white px-4 py-2 text-sm font-semibold text-forest-900 ring-1 ring-forest-900/10 hover:ring-forest-900/30">
                      Edit
                    </DrawerOpen>
                  </div>
                </div>
              </li>
              <li className="relative flex gap-4">
                <span className="relative z-10 grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-brand-500 text-white">
                  <i className="fa-regular fa-microphone-lines" />
                </span>
                <div className="flex min-w-0 flex-1 flex-col gap-3 rounded-2xl bg-paper p-4 sm:flex-row sm:items-center">
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-brand-700">
                      21 days before
                    </p>
                    <p className="truncate font-medium text-forest-900">
                      Meet the speakers at &#123;event_name&#125;
                    </p>
                    <p className="text-xs text-ink-500">
                      Template: Bold photo · 380 sent ·{" "}
                      <b className="text-forest-900">
                        64%
                      </b>
                      {" "}opened
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Toggle initial={true} data-toggle="" aria-label="Email on" className="group relative h-6 w-11 rounded-full bg-ink-100 transition aria-pressed:bg-brand-500">
                      <span className="absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition group-aria-pressed:translate-x-5" />
                    </Toggle>
                    <DrawerOpen target="email-editor" payload={{ template: "bold", subject: "Meet the speakers at {event_name}", heading: "The line-up is here" }} className="rounded-full bg-white px-4 py-2 text-sm font-semibold text-forest-900 ring-1 ring-forest-900/10 hover:ring-forest-900/30">
                      Edit
                    </DrawerOpen>
                  </div>
                </div>
              </li>
              <li className="relative flex gap-4">
                <span className="relative z-10 grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-brand-500 text-white">
                  <i className="fa-regular fa-calendar-week" />
                </span>
                <div className="flex min-w-0 flex-1 flex-col gap-3 rounded-2xl bg-paper p-4 sm:flex-row sm:items-center">
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-brand-700">
                      7 days before
                    </p>
                    <p className="truncate font-medium text-forest-900">
                      One week to go, &#123;first_name&#125;
                    </p>
                    <p className="text-xs text-ink-500">
                      Template: Countdown · 412 sent today ·{" "}
                      <b className="text-forest-900">
                        58%
                      </b>
                      {" "}opened
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Toggle initial={true} data-toggle="" aria-label="Email on" className="group relative h-6 w-11 rounded-full bg-ink-100 transition aria-pressed:bg-brand-500">
                      <span className="absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition group-aria-pressed:translate-x-5" />
                    </Toggle>
                    <DrawerOpen target="email-editor" payload={{ template: "bold", subject: "One week to go, {first_name}", heading: "One week to go" }} className="rounded-full bg-white px-4 py-2 text-sm font-semibold text-forest-900 ring-1 ring-forest-900/10 hover:ring-forest-900/30">
                      Edit
                    </DrawerOpen>
                  </div>
                </div>
              </li>
              <li className="relative flex gap-4">
                <span className="relative z-10 grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-gold-400 text-forest-950">
                  <i className="fa-regular fa-location-dot" />
                </span>
                <div className="flex min-w-0 flex-1 flex-col gap-3 rounded-2xl bg-white p-4 ring-2 ring-gold-300 sm:flex-row sm:items-center">
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-gold-700">
                      1 day before · next to send
                    </p>
                    <p className="truncate font-medium text-forest-900">
                      See you tomorrow, &#123;first_name&#125; 👋
                    </p>
                    <p className="text-xs text-ink-500">
                      Template: Bold photo · directions, parking, QR ticket
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Toggle initial={true} data-toggle="" aria-label="Email on" className="group relative h-6 w-11 rounded-full bg-ink-100 transition aria-pressed:bg-brand-500">
                      <span className="absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition group-aria-pressed:translate-x-5" />
                    </Toggle>
                    <DrawerOpen target="email-editor" payload={{ template: "bold", subject: "See you tomorrow, {first_name} 👋", heading: "Tomorrow's the day" }} className="rounded-full bg-forest-900 px-4 py-2 text-sm font-semibold text-white hover:bg-forest-800">
                      Edit
                    </DrawerOpen>
                  </div>
                </div>
              </li>
              <li className="relative flex gap-4">
                <span className="relative z-10 grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-white text-ink-500 ring-1 ring-ink-100">
                  <i className="fa-regular fa-sun-bright" />
                </span>
                <div className="flex min-w-0 flex-1 flex-col gap-3 rounded-2xl bg-paper p-4 sm:flex-row sm:items-center">
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-ink-500">
                      Event day · 7:00 AM
                    </p>
                    <p className="truncate font-medium text-forest-900">
                      Doors open at 8:30. Your QR ticket inside
                    </p>
                    <p className="text-xs text-ink-500">
                      Template: Ticket stub · scheduled
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Toggle initial={true} data-toggle="" aria-label="Email on" className="group relative h-6 w-11 rounded-full bg-ink-100 transition aria-pressed:bg-brand-500">
                      <span className="absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition group-aria-pressed:translate-x-5" />
                    </Toggle>
                    <DrawerOpen target="email-editor" payload={{ template: "ticket", subject: "Doors open at 8:30. Your QR ticket inside", heading: "It's today!" }} className="rounded-full bg-white px-4 py-2 text-sm font-semibold text-forest-900 ring-1 ring-forest-900/10 hover:ring-forest-900/30">
                      Edit
                    </DrawerOpen>
                  </div>
                </div>
              </li>
            </ol>
            <button type="button" className="ml-16 mt-3 inline-flex items-center gap-2 rounded-full border-2 border-dashed border-forest-900/15 px-4 py-2 text-sm font-semibold text-forest-900 hover:border-brand-400">
              <i className="fa-regular fa-plus" />
              Add email
            </button>
            {/* AFTER: split */}
            <p className="mt-10 flex items-center gap-3 text-xs font-bold uppercase tracking-[.18em] text-brand-600">
              <span className="h-px w-6 bg-brand-300" />
              After the event
            </p>
            <div className="mt-4 grid gap-4 lg:grid-cols-2">
              <div className="rounded-2xl ring-1 ring-forest-900/10">
                <p className="flex items-center gap-2 border-b border-ink-100 px-4 py-3 text-sm font-semibold text-forest-900">
                  <i className="fa-regular fa-circle-check text-brand-500" />
                  Checked in{" "}
                  <span className="ml-auto text-xs font-normal text-ink-500">
                    attendees
                  </span>
                </p>
                <ul className="space-y-2 p-3">
                  <li className="flex items-center gap-3 rounded-xl bg-paper p-3">
                    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-white text-brand-600">
                      <i className="fa-regular fa-heart" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs text-ink-500">
                        1 day after
                      </p>
                      <p className="truncate text-sm font-medium text-forest-900">
                        Thank you! Slides, photos &amp; a 1-min survey
                      </p>
                    </div>
                    <DrawerOpen target="email-editor" payload={{ template: "bold", subject: "Thank you for coming, {first_name}", heading: "Thank you for coming" }} className="text-sm font-semibold text-brand-600 hover:text-brand-700">
                      Edit
                    </DrawerOpen>
                  </li>
                  <li className="flex items-center gap-3 rounded-xl bg-paper p-3">
                    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-white text-brand-600">
                      <i className="fa-regular fa-calendar-plus" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs text-ink-500">
                        30 days after
                      </p>
                      <p className="truncate text-sm font-medium text-forest-900">
                        First look at our next event
                      </p>
                    </div>
                    <DrawerOpen target="email-editor" payload={{ template: "minimal", subject: "You're first to hear about our next event", heading: "Save the date" }} className="text-sm font-semibold text-brand-600 hover:text-brand-700">
                      Edit
                    </DrawerOpen>
                  </li>
                </ul>
              </div>
              <div className="rounded-2xl ring-1 ring-forest-900/10">
                <p className="flex items-center gap-2 border-b border-ink-100 px-4 py-3 text-sm font-semibold text-forest-900">
                  <i className="fa-regular fa-user-clock text-gold-600" />
                  Didn&apos;t make it{" "}
                  <span className="ml-auto text-xs font-normal text-ink-500">
                    no-shows
                  </span>
                </p>
                <ul className="space-y-2 p-3">
                  <li className="flex items-center gap-3 rounded-xl bg-paper p-3">
                    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-white text-gold-600">
                      <i className="fa-regular fa-circle-play" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs text-ink-500">
                        1 day after
                      </p>
                      <p className="truncate text-sm font-medium text-forest-900">
                        Sorry we missed you. Here&apos;s the recording
                      </p>
                    </div>
                    <DrawerOpen target="email-editor" payload={{ template: "minimal", subject: "Sorry we missed you, {first_name}", heading: "We saved you a seat (virtually)" }} className="text-sm font-semibold text-brand-600 hover:text-brand-700">
                      Edit
                    </DrawerOpen>
                  </li>
                </ul>
              </div>
            </div>
          </section>
        </ChoiceShow>
        {/* ===================== TEMPLATES ===================== */}
        <ChoiceShow scope="emails" values={["templates"]} data-tab-panel="templates" className="mt-6 hidden">
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {/* each card is a miniature email */}
            <article className="group overflow-hidden rounded-[24px] bg-white ring-1 ring-forest-900/10 transition hover:-translate-y-0.5 hover:shadow-lift">
              <div className="h-56 overflow-hidden bg-paper p-5">
                <div className="mx-auto w-[78%] overflow-hidden rounded-lg bg-white shadow-sm transition duration-500 group-hover:-translate-y-2">
                  <Image src={festivalPhonesImg} alt="" className="h-20 w-full object-cover" sizes="100vw" />
                  <div className="bg-forest-900 px-3 py-2">
                    <div className="h-2 w-2/3 rounded bg-white/80" />
                  </div>
                  <div className="space-y-1.5 p-3">
                    <div className="h-1.5 rounded bg-ink-100" />
                    <div className="h-1.5 w-4/5 rounded bg-ink-100" />
                    <div className="mt-2 h-4 w-1/2 rounded bg-brand-500" />
                  </div>
                </div>
              </div>
              <div className="flex items-center justify-between p-4">
                <div>
                  <b className="font-display text-forest-900">
                    Bold photo
                  </b>
                  <p className="text-xs text-ink-500">
                    Big cover image, strong headline
                  </p>
                </div>
                <DrawerOpen target="email-editor" payload={{ template: "bold", subject: "Your subject line", heading: "Big news" }} className="rounded-full bg-paper px-3 py-1.5 text-xs font-semibold text-forest-900 hover:bg-paper-200">
                  Use
                </DrawerOpen>
              </div>
            </article>
            <article className="group overflow-hidden rounded-[24px] bg-white ring-1 ring-forest-900/10 transition hover:-translate-y-0.5 hover:shadow-lift">
              <div className="h-56 overflow-hidden bg-paper p-5">
                <div className="mx-auto w-[78%] rounded-lg bg-white p-4 shadow-sm transition duration-500 group-hover:-translate-y-2">
                  <div className="h-5 w-5 rounded bg-brand-500" />
                  <div className="mt-3 h-2.5 w-3/4 rounded bg-forest-900" />
                  <div className="mt-3 space-y-1.5">
                    <div className="h-1.5 rounded bg-ink-100" />
                    <div className="h-1.5 rounded bg-ink-100" />
                    <div className="h-1.5 w-2/3 rounded bg-ink-100" />
                    <div className="h-1.5 rounded bg-ink-100" />
                  </div>
                  <div className="mt-3 h-1.5 w-1/3 rounded bg-brand-500" />
                </div>
              </div>
              <div className="flex items-center justify-between p-4">
                <div>
                  <b className="font-display text-forest-900">
                    Minimal letter
                  </b>
                  <p className="text-xs text-ink-500">
                    Personal, text-first, feels 1:1
                  </p>
                </div>
                <DrawerOpen target="email-editor" payload={{ template: "minimal", subject: "Your subject line", heading: "A quick note" }} className="rounded-full bg-paper px-3 py-1.5 text-xs font-semibold text-forest-900 hover:bg-paper-200">
                  Use
                </DrawerOpen>
              </div>
            </article>
            <article className="group overflow-hidden rounded-[24px] bg-white ring-1 ring-forest-900/10 transition hover:-translate-y-0.5 hover:shadow-lift">
              <div className="h-56 overflow-hidden bg-forest-900 p-5">
                <div className="mx-auto w-[78%] transition duration-500 group-hover:-translate-y-2">
                  <div className="iv-ticket rounded-xl bg-paper" style={{ "--r": "8px", "--notch": "62%" }}>
                    <div className="p-3">
                      <div className="h-2 w-1/3 rounded bg-gold-400" />
                      <div className="mt-2 h-2.5 w-3/4 rounded bg-forest-900" />
                      <div className="mt-1.5 h-1.5 w-1/2 rounded bg-ink-300" />
                    </div>
                    <div className="flex items-center justify-between border-t-2 border-dashed border-forest-900/15 p-3">
                      <div className="h-2 w-1/3 rounded bg-ink-300" />
                      <div className="grid h-8 w-8 place-items-center rounded bg-white text-forest-900">
                        <i className="fa-regular fa-qrcode text-sm" />
                      </div>
                    </div>
                  </div>
                </div>
              </div>
              <div className="flex items-center justify-between p-4">
                <div>
                  <b className="font-display text-forest-900">
                    Ticket stub
                  </b>
                  <p className="text-xs text-ink-500">
                    QR ticket front and centre
                  </p>
                </div>
                <DrawerOpen target="email-editor" payload={{ template: "ticket", subject: "Your ticket for {event_name}", heading: "Your ticket" }} className="rounded-full bg-paper px-3 py-1.5 text-xs font-semibold text-forest-900 hover:bg-paper-200">
                  Use
                </DrawerOpen>
              </div>
            </article>
            <article className="group overflow-hidden rounded-[24px] bg-white ring-1 ring-forest-900/10 transition hover:-translate-y-0.5 hover:shadow-lift">
              <div className="h-56 overflow-hidden bg-gold-100 p-5">
                <div className="mx-auto w-[78%] rounded-lg bg-white p-3 shadow-sm transition duration-500 group-hover:-translate-y-2">
                  <div className="h-2 w-1/2 rounded bg-forest-900" />
                  <div className="mt-3 grid grid-cols-4 gap-1.5">
                    <div className="rounded bg-forest-900 py-2 text-center text-[10px] font-bold text-white">
                      07
                    </div>
                    <div className="rounded bg-forest-900 py-2 text-center text-[10px] font-bold text-white">
                      12
                    </div>
                    <div className="rounded bg-forest-900 py-2 text-center text-[10px] font-bold text-white">
                      40
                    </div>
                    <div className="rounded bg-forest-900 py-2 text-center text-[10px] font-bold text-white">
                      05
                    </div>
                  </div>
                  <div className="mt-3 space-y-1.5">
                    <div className="h-1.5 rounded bg-ink-100" />
                    <div className="h-1.5 w-2/3 rounded bg-ink-100" />
                  </div>
                  <div className="mt-3 h-4 w-1/2 rounded bg-gold-400" />
                </div>
              </div>
              <div className="flex items-center justify-between p-4">
                <div>
                  <b className="font-display text-forest-900">
                    Countdown
                  </b>
                  <p className="text-xs text-ink-500">
                    Days-to-go timer for reminders
                  </p>
                </div>
                <button type="button" className="rounded-full bg-paper px-3 py-1.5 text-xs font-semibold text-forest-900 hover:bg-paper-200">
                  Use
                </button>
              </div>
            </article>
            <article className="group overflow-hidden rounded-[24px] bg-white ring-1 ring-forest-900/10 transition hover:-translate-y-0.5 hover:shadow-lift">
              <div className="h-56 overflow-hidden bg-paper p-5">
                <div className="mx-auto w-[78%] rounded-lg bg-white p-3 shadow-sm transition duration-500 group-hover:-translate-y-2">
                  <div className="h-2.5 w-2/3 rounded bg-forest-900" />
                  <div className="mt-3 grid grid-cols-3 gap-1">
                    <Image src={dinnerSocialImg} alt="" className="h-12 w-full rounded object-cover" sizes="100vw" />
                    <Image src={hallCrowdImg} alt="" className="h-12 w-full rounded object-cover" sizes="100vw" />
                    <Image src={micImg} alt="" className="h-12 w-full rounded object-cover" sizes="100vw" />
                  </div>
                  <div className="mt-3 space-y-1.5">
                    <div className="h-1.5 rounded bg-ink-100" />
                    <div className="h-1.5 w-3/4 rounded bg-ink-100" />
                  </div>
                </div>
              </div>
              <div className="flex items-center justify-between p-4">
                <div>
                  <b className="font-display text-forest-900">
                    Photo recap
                  </b>
                  <p className="text-xs text-ink-500">
                    Thank-you with event photos
                  </p>
                </div>
                <button type="button" className="rounded-full bg-paper px-3 py-1.5 text-xs font-semibold text-forest-900 hover:bg-paper-200">
                  Use
                </button>
              </div>
            </article>
            <article className="flex flex-col items-center justify-center rounded-[24px] border-2 border-dashed border-forest-900/15 p-8 text-center">
              <span className="grid h-14 w-14 place-items-center rounded-full bg-forest-900 text-xl text-gold-400">
                <i className="fa-regular fa-palette" />
              </span>
              <b className="mt-4 font-display text-lg text-forest-900">
                Start from scratch
              </b>
              <p className="mt-1 text-sm text-ink-500">
                Drag in blocks and use your brand colours
              </p>
            </article>
          </div>
        </ChoiceShow>
        {/* ===================== ONE-OFF ===================== */}
        <ChoiceShow scope="emails" values={["broadcasts"]} data-tab-panel="broadcasts" className="mt-6 hidden">
          <div className="relative isolate overflow-hidden rounded-[28px] bg-forest-900 p-6 text-white sm:p-10">
            <Image src={concertHeartsImg} alt="" className="absolute inset-0 -z-20 h-full w-full object-cover opacity-25" sizes="100vw" />
            <div aria-hidden="true" className="absolute inset-0 -z-10 bg-gradient-to-r from-forest-950 via-forest-900/95 to-forest-900/50" />
            <p className="font-display text-sm font-bold uppercase tracking-[.2em] text-gold-400">
              Grow your next crowd
            </p>
            <h2 className="mt-3 max-w-xl text-3xl font-bold leading-tight sm:text-4xl">
              Invite past guests to your next event
            </h2>
            <p className="mt-3 max-w-lg text-white/65">
              Pick a segment from your contacts, choose an event, and we&apos;ll write the invite. 1,212 people came to 2 or more of your events.
            </p>
            <div className="mt-7 flex flex-wrap gap-3">
              <Link href="/contacts" className="inline-flex items-center gap-2 rounded-full bg-gold-400 px-6 py-3 font-semibold text-forest-950 hover:bg-gold-300">
                <i className="fa-regular fa-users" />
                Choose a segment
              </Link>
              <DrawerOpen target="email-editor" payload={{ template: "bold", subject: "You're invited: {event_name}", heading: "You're invited" }} className="rounded-full px-6 py-3 font-medium ring-1 ring-white/30 hover:bg-white/10">
                Write an email
              </DrawerOpen>
            </div>
          </div>
          <ul className="mt-6 divide-y divide-ink-100 rounded-[28px] bg-white px-6 ring-1 ring-forest-900/10">
            <li className="flex flex-wrap items-center gap-4 py-4">
              <span className="grid h-10 w-10 place-items-center rounded-xl bg-brand-50 text-brand-600">
                <i className="fa-regular fa-paper-plane-top" />
              </span>
              <div className="min-w-0 flex-1">
                <b className="block text-forest-900">
                  Early access: Lagos Product Summit
                </b>
                <span className="text-xs text-ink-500">
                  Sent 14 Oct to “Came to 2+ events” · 1,212 people
                </span>
              </div>
              <span className="text-sm text-ink-500">
                <b className="text-forest-900">
                  74%
                </b>
                {" "}opened ·{" "}
                <b className="text-forest-900">
                  96
                </b>
                {" "}registered
              </span>
            </li>
            <li className="flex flex-wrap items-center gap-4 py-4">
              <span className="grid h-10 w-10 place-items-center rounded-xl bg-paper text-ink-500">
                <i className="fa-regular fa-pen" />
              </span>
              <div className="min-w-0 flex-1">
                <b className="block text-forest-900">
                  December line-up
                </b>
                <span className="text-xs text-ink-500">
                  Draft · All contacts · 3,284 people
                </span>
              </div>
              <DrawerOpen target="email-editor" payload={{ template: "bold", subject: "Our December line-up", heading: "December is busy" }} className="text-sm font-semibold text-brand-600 hover:text-brand-700">
                Continue
              </DrawerOpen>
            </li>
          </ul>
        </ChoiceShow>
      </div>
    </main>
    {/* ===================== <EmailEditor /> drawer ===================== */}
    </ChoiceScope>
    <EmailEditor />
    </DrawerScope>
    </>
  );
}
