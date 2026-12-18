import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import hallCrowdImg from "@/assets/images/hall-crowd.jpg";
import { AllClear, Conflict, ConflictScope, ResolveButton, SyncAllButton } from "@/components/app/sync";
import { ChoiceOption, ChoiceScope, ChoiceShow } from "@/components/ui/choice";
import { Toggle } from "@/components/ui/toggle";

export const metadata: Metadata = {
  title: { absolute: "Platform sync · Iventis" },
};

export default function SyncPage() {
  return (
    <>
    <main className="px-4 py-8 sm:px-6 lg:px-8 lg:py-10">
      <div className="mx-auto max-w-[1320px]">
        {/* header */}
        <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="text-[32px] font-bold leading-tight tracking-tight text-forest-900 sm:text-4xl">
              Platform sync
            </h1>
            <p className="mt-1 text-ink-500">
              Iventis is the source of truth. Changes go out to every platform, registrations come back in.
            </p>
          </div>
          <SyncAllButton />
        </div>
        {/* ============ <SyncStatusHero /> ============ */}
        <section className="relative isolate mt-8 overflow-hidden rounded-[32px] bg-forest-900 p-6 text-white sm:p-8">
          <Image preload src={hallCrowdImg} alt="" className="absolute inset-0 -z-20 h-full w-full object-cover opacity-20" sizes="100vw" />
          <div aria-hidden="true" className="absolute inset-0 -z-10 bg-gradient-to-r from-forest-950 via-forest-900/95 to-forest-900/70" />
          <div className="grid gap-8 lg:grid-cols-[1.2fr_2fr] lg:items-center">
            <div>
              <span className="inline-flex items-center gap-2 rounded-full bg-gold-400/15 px-3 py-1 text-xs font-semibold text-gold-300 ring-1 ring-gold-400/30">
                <i className="fa-regular fa-triangle-exclamation" />
                2 items need you
              </span>
              <p className="mt-4 font-display text-3xl font-bold leading-tight sm:text-4xl">
                4 of 5 platforms fully in sync
              </p>
              <p className="mt-2 text-sm text-white/60">
                Last full sync 2 minutes ago · auto-sync every 5 minutes
              </p>
              <p className="mt-4 flex items-center gap-2 text-sm text-white/70">
                <span className="iv-ping relative h-2 w-2 rounded-full bg-brand-300" />
                Extension connected in Chrome
              </p>
            </div>
            <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-2xl bg-white/[.07] p-4 ring-1 ring-white/10">
                <dt className="text-xs text-white/55">
                  Connected
                </dt>
                <dd className="mt-2 font-display text-3xl font-bold">
                  5
                </dd>
                <dd className="text-xs text-white/45">
                  platforms
                </dd>
              </div>
              <div className="rounded-2xl bg-white/[.07] p-4 ring-1 ring-white/10">
                <dt className="text-xs text-white/55">
                  Pulled in today
                </dt>
                <dd className="mt-2 font-display text-3xl font-bold">
                  126
                </dd>
                <dd className="text-xs text-white/45">
                  registrations
                </dd>
              </div>
              <div className="rounded-2xl bg-white/[.07] p-4 ring-1 ring-white/10">
                <dt className="text-xs text-white/55">
                  Pushed out
                </dt>
                <dd className="mt-2 font-display text-3xl font-bold">
                  18
                </dd>
                <dd className="text-xs text-white/45">
                  listing updates
                </dd>
              </div>
              <div className="rounded-2xl bg-white/[.07] p-4 ring-1 ring-white/10">
                <dt className="text-xs text-white/55">
                  Duplicates merged
                </dt>
                <dd className="mt-2 font-display text-3xl font-bold">
                  12
                </dd>
                <dd className="text-xs text-white/45">
                  this week
                </dd>
              </div>
            </dl>
          </div>
        </section>
        {/* ============ <NeedsAttention /> conflicts ============ */}
        <ConflictScope total={2}>
        <section className="mt-8">
          <h2 className="text-xl font-bold text-forest-900">
            Needs your attention
          </h2>
          <div className="mt-4 grid gap-4 xl:grid-cols-2">
            {/* conflict 1: outgoing change not pushed */}
            <Conflict id="c1" className="rounded-[28px] bg-white p-6 ring-1 ring-gold-300">
              <div className="flex items-start gap-4">
                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-[#ED1C40] text-lg text-white">
                  <i className="fa-brands fa-meetup" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-bold uppercase tracking-wider text-gold-700">
                    <i className="fa-regular fa-arrow-up-from-bracket mr-1" />
                    Waiting to push · Meetup
                  </p>
                  <h3 className="mt-1 font-display text-lg font-bold text-forest-900">
                    Venue changed in Iventis
                  </h3>
                  <p className="text-sm text-ink-500">
                    Lagos Product Summit 2026 · changed by you, 40 min ago
                  </p>
                </div>
              </div>
              <div className="mt-5 grid gap-2 sm:grid-cols-2">
                <div className="rounded-2xl bg-paper p-4">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-ink-500">
                    Meetup shows
                  </p>
                  <p className="mt-1 text-sm text-ink-500 line-through decoration-ink-300">
                    Civic Centre, Victoria Island
                  </p>
                </div>
                <div className="rounded-2xl bg-brand-50 p-4 ring-1 ring-brand-200">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-brand-700">
                    Iventis (source of truth)
                  </p>
                  <p className="mt-1 text-sm font-medium text-forest-900">
                    Landmark Centre, Victoria Island
                  </p>
                </div>
              </div>
              <p className="mt-4 text-xs text-ink-500">
                <i className="fa-regular fa-circle-info mr-1" />
                Meetup listings need the extension to update. Open Meetup in Chrome and we&apos;ll do the rest.
              </p>
              <div className="mt-5 flex flex-wrap gap-2">
                <ResolveButton className="inline-flex items-center gap-2 rounded-full bg-forest-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-forest-800">
                  <i className="fa-regular fa-arrow-up-from-bracket text-gold-400" />
                  Push to Meetup
                </ResolveButton>
                <button type="button" className="rounded-full px-4 py-2.5 text-sm font-medium text-ink-500 hover:text-forest-900">
                  Remind me later
                </button>
              </div>
            </Conflict>
            {/* conflict 2: edited directly on platform */}
            <Conflict id="c2" className="rounded-[28px] bg-white p-6 ring-1 ring-gold-300">
              <div className="flex items-start gap-4">
                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-[#F05537] text-sm font-bold text-white">
                  eb
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-bold uppercase tracking-wider text-gold-700">
                    <i className="fa-regular fa-code-compare mr-1" />
                    Edited outside Iventis · Eventbrite
                  </p>
                  <h3 className="mt-1 font-display text-lg font-bold text-forest-900">
                    Ticket price changed on Eventbrite
                  </h3>
                  <p className="text-sm text-ink-500">
                    Lagos Product Summit 2026 · “Standard” ticket · 2 hours ago
                  </p>
                </div>
              </div>
              <div className="mt-5 grid gap-2 sm:grid-cols-2">
                <div className="rounded-2xl bg-paper p-4">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-ink-500">
                    Iventis
                  </p>
                  <p className="mt-1 font-display text-xl font-bold text-forest-900">
                    ₦25,000
                  </p>
                </div>
                <div className="rounded-2xl bg-gold-100 p-4 ring-1 ring-gold-300">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-gold-700">
                    Eventbrite
                  </p>
                  <p className="mt-1 font-display text-xl font-bold text-forest-900">
                    ₦28,000
                  </p>
                </div>
              </div>
              <p className="mt-4 text-xs text-ink-500">
                <i className="fa-regular fa-circle-info mr-1" />
                Pick one. Whichever you keep becomes the price everywhere.
              </p>
              <div className="mt-5 flex flex-wrap gap-2">
                <ResolveButton className="inline-flex items-center gap-2 rounded-full bg-forest-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-forest-800">
                  Keep ₦25,000 everywhere
                </ResolveButton>
                <ResolveButton className="rounded-full px-4 py-2.5 text-sm font-semibold text-forest-900 ring-1 ring-forest-900/15 hover:ring-forest-900/40">
                  Use ₦28,000 everywhere
                </ResolveButton>
              </div>
            </Conflict>
          </div>
          <AllClear className="mt-4 flex items-center gap-3 rounded-[28px] bg-brand-50 p-6 font-medium text-forest-900 ring-1 ring-brand-200">
            <i className="fa-solid fa-circle-check text-xl text-brand-500" />
            All clear. Every platform matches Iventis.
          </AllClear>
        </section>
        </ConflictScope>
        {/* ============ <Connections /> ============ */}
        <section className="mt-10">
          <div className="flex items-end justify-between gap-4">
            <div>
              <h2 className="text-xl font-bold text-forest-900">
                Connections
              </h2>
              <p className="text-sm text-ink-500">
                Choose what each platform sends and receives.
              </p>
            </div>
          </div>
          <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {/* Eventbrite */}
            <article className="flex flex-col rounded-[28px] bg-white p-6 ring-1 ring-forest-900/10">
              <div className="flex items-center gap-3">
                <span className="grid h-12 w-12 place-items-center rounded-2xl bg-[#F05537] font-bold text-white">
                  eb
                </span>
                <div className="min-w-0 flex-1">
                  <h3 className="font-display text-lg font-bold text-forest-900">
                    Eventbrite
                  </h3>
                  <p className="truncate text-xs text-ink-500">
                    Lagos Founders Meetup (organiser)
                  </p>
                </div>
                <span className="flex items-center gap-1 rounded-full bg-brand-50 px-2.5 py-1 text-xs font-semibold text-brand-700">
                  <i className="fa-solid fa-circle-check" />
                  Connected
                </span>
              </div>
              <dl className="mt-5 grid grid-cols-3 gap-2 text-center">
                <div className="rounded-xl bg-paper py-2.5">
                  <dd className="font-display text-xl font-bold text-forest-900">
                    4
                  </dd>
                  <dt className="text-[11px] text-ink-500">
                    events
                  </dt>
                </div>
                <div className="rounded-xl bg-paper py-2.5">
                  <dd className="font-display text-xl font-bold text-forest-900">
                    612
                  </dd>
                  <dt className="text-[11px] text-ink-500">
                    sign-ups
                  </dt>
                </div>
                <div className="rounded-xl bg-paper py-2.5">
                  <dd className="font-display text-xl font-bold text-forest-900">
                    2m
                  </dd>
                  <dt className="text-[11px] text-ink-500">
                    last sync
                  </dt>
                </div>
              </dl>
              <div className="mt-5 space-y-2">
                <Toggle initial={true} data-toggle="" className="group flex w-full items-center justify-between gap-3 text-left text-sm">
                  <span className="text-forest-900">
                    <i className="fa-regular fa-arrow-down-to-bracket mr-2 w-4 text-ink-500" />
                    Pull registrations
                  </span>
                  <span className="relative h-6 w-11 rounded-full bg-ink-100 transition group-aria-pressed:bg-brand-500">
                    <span className="absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition group-aria-pressed:translate-x-5" />
                  </span>
                </Toggle>
                <Toggle initial={true} data-toggle="" className="group flex w-full items-center justify-between gap-3 text-left text-sm">
                  <span className="text-forest-900">
                    <i className="fa-regular fa-arrow-up-from-bracket mr-2 w-4 text-ink-500" />
                    Push listing updates
                  </span>
                  <span className="relative h-6 w-11 rounded-full bg-ink-100 transition group-aria-pressed:bg-brand-500">
                    <span className="absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition group-aria-pressed:translate-x-5" />
                  </span>
                </Toggle>
              </div>
              <div className="mt-auto flex items-center justify-between border-t border-dashed border-ink-100 pt-4 [margin-top:1.25rem]">
                <span className="text-xs text-ink-500">
                  Every 5 minutes
                </span>
                <button type="button" className="text-sm font-semibold text-brand-600 hover:text-brand-700">
                  Settings
                </button>
              </div>
            </article>
            {/* Luma */}
            <article className="flex flex-col rounded-[28px] bg-white p-6 ring-1 ring-forest-900/10">
              <div className="flex items-center gap-3">
                <span className="grid h-12 w-12 place-items-center rounded-2xl bg-forest-950 font-bold text-white">
                  lu
                </span>
                <div className="min-w-0 flex-1">
                  <h3 className="font-display text-lg font-bold text-forest-900">
                    Luma
                  </h3>
                  <p className="truncate text-xs text-ink-500">
                    lu.ma/lagosfounders
                  </p>
                </div>
                <span className="flex items-center gap-1 rounded-full bg-brand-50 px-2.5 py-1 text-xs font-semibold text-brand-700">
                  <i className="fa-solid fa-circle-check" />
                  Connected
                </span>
              </div>
              <dl className="mt-5 grid grid-cols-3 gap-2 text-center">
                <div className="rounded-xl bg-paper py-2.5">
                  <dd className="font-display text-xl font-bold text-forest-900">
                    3
                  </dd>
                  <dt className="text-[11px] text-ink-500">
                    events
                  </dt>
                </div>
                <div className="rounded-xl bg-paper py-2.5">
                  <dd className="font-display text-xl font-bold text-forest-900">
                    284
                  </dd>
                  <dt className="text-[11px] text-ink-500">
                    sign-ups
                  </dt>
                </div>
                <div className="rounded-xl bg-paper py-2.5">
                  <dd className="font-display text-xl font-bold text-forest-900">
                    5m
                  </dd>
                  <dt className="text-[11px] text-ink-500">
                    last sync
                  </dt>
                </div>
              </dl>
              <div className="mt-5 space-y-2">
                <Toggle initial={true} data-toggle="" className="group flex w-full items-center justify-between gap-3 text-left text-sm">
                  <span className="text-forest-900">
                    <i className="fa-regular fa-arrow-down-to-bracket mr-2 w-4 text-ink-500" />
                    Pull registrations
                  </span>
                  <span className="relative h-6 w-11 rounded-full bg-ink-100 transition group-aria-pressed:bg-brand-500">
                    <span className="absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition group-aria-pressed:translate-x-5" />
                  </span>
                </Toggle>
                <Toggle initial={true} data-toggle="" className="group flex w-full items-center justify-between gap-3 text-left text-sm">
                  <span className="text-forest-900">
                    <i className="fa-regular fa-arrow-up-from-bracket mr-2 w-4 text-ink-500" />
                    Push listing updates
                  </span>
                  <span className="relative h-6 w-11 rounded-full bg-ink-100 transition group-aria-pressed:bg-brand-500">
                    <span className="absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition group-aria-pressed:translate-x-5" />
                  </span>
                </Toggle>
              </div>
              <div className="flex items-center justify-between border-t border-dashed border-ink-100 pt-4 [margin-top:1.25rem]">
                <span className="text-xs text-ink-500">
                  Every 5 minutes
                </span>
                <button type="button" className="text-sm font-semibold text-brand-600 hover:text-brand-700">
                  Settings
                </button>
              </div>
            </article>
            {/* Meetup (attention) */}
            <article className="flex flex-col rounded-[28px] bg-white p-6 ring-2 ring-gold-300">
              <div className="flex items-center gap-3">
                <span className="grid h-12 w-12 place-items-center rounded-2xl bg-[#ED1C40] text-xl text-white">
                  <i className="fa-brands fa-meetup" />
                </span>
                <div className="min-w-0 flex-1">
                  <h3 className="font-display text-lg font-bold text-forest-900">
                    Meetup
                  </h3>
                  <p className="truncate text-xs text-ink-500">
                    Lagos Product People · via extension
                  </p>
                </div>
                <span className="flex items-center gap-1 rounded-full bg-gold-100 px-2.5 py-1 text-xs font-semibold text-gold-700">
                  <i className="fa-regular fa-triangle-exclamation" />
                  1 pending
                </span>
              </div>
              <dl className="mt-5 grid grid-cols-3 gap-2 text-center">
                <div className="rounded-xl bg-paper py-2.5">
                  <dd className="font-display text-xl font-bold text-forest-900">
                    2
                  </dd>
                  <dt className="text-[11px] text-ink-500">
                    events
                  </dt>
                </div>
                <div className="rounded-xl bg-paper py-2.5">
                  <dd className="font-display text-xl font-bold text-forest-900">
                    138
                  </dd>
                  <dt className="text-[11px] text-ink-500">
                    sign-ups
                  </dt>
                </div>
                <div className="rounded-xl bg-paper py-2.5">
                  <dd className="font-display text-xl font-bold text-forest-900">
                    1h
                  </dd>
                  <dt className="text-[11px] text-ink-500">
                    last sync
                  </dt>
                </div>
              </dl>
              <div className="mt-5 space-y-2">
                <Toggle initial={true} data-toggle="" className="group flex w-full items-center justify-between gap-3 text-left text-sm">
                  <span className="text-forest-900">
                    <i className="fa-regular fa-arrow-down-to-bracket mr-2 w-4 text-ink-500" />
                    Pull registrations
                  </span>
                  <span className="relative h-6 w-11 rounded-full bg-ink-100 transition group-aria-pressed:bg-brand-500">
                    <span className="absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition group-aria-pressed:translate-x-5" />
                  </span>
                </Toggle>
                <Toggle initial={true} data-toggle="" className="group flex w-full items-center justify-between gap-3 text-left text-sm">
                  <span className="text-forest-900">
                    <i className="fa-regular fa-arrow-up-from-bracket mr-2 w-4 text-ink-500" />
                    Push listing updates
                  </span>
                  <span className="relative h-6 w-11 rounded-full bg-ink-100 transition group-aria-pressed:bg-brand-500">
                    <span className="absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition group-aria-pressed:translate-x-5" />
                  </span>
                </Toggle>
              </div>
              <div className="flex items-center justify-between border-t border-dashed border-ink-100 pt-4 [margin-top:1.25rem]">
                <span className="text-xs text-ink-500">
                  When Chrome is open
                </span>
                <button type="button" className="text-sm font-semibold text-brand-600 hover:text-brand-700">
                  Settings
                </button>
              </div>
            </article>
            {/* LinkedIn */}
            <article className="flex flex-col rounded-[28px] bg-white p-6 ring-1 ring-forest-900/10">
              <div className="flex items-center gap-3">
                <span className="grid h-12 w-12 place-items-center rounded-2xl bg-[#0A66C2] text-xl text-white">
                  <i className="fa-brands fa-linkedin-in" />
                </span>
                <div className="min-w-0 flex-1">
                  <h3 className="font-display text-lg font-bold text-forest-900">
                    LinkedIn Events
                  </h3>
                  <p className="truncate text-xs text-ink-500">
                    Lagos Founders (company page)
                  </p>
                </div>
                <span className="flex items-center gap-1 rounded-full bg-brand-50 px-2.5 py-1 text-xs font-semibold text-brand-700">
                  <i className="fa-solid fa-circle-check" />
                  Connected
                </span>
              </div>
              <dl className="mt-5 grid grid-cols-3 gap-2 text-center">
                <div className="rounded-xl bg-paper py-2.5">
                  <dd className="font-display text-xl font-bold text-forest-900">
                    2
                  </dd>
                  <dt className="text-[11px] text-ink-500">
                    events
                  </dt>
                </div>
                <div className="rounded-xl bg-paper py-2.5">
                  <dd className="font-display text-xl font-bold text-forest-900">
                    71
                  </dd>
                  <dt className="text-[11px] text-ink-500">
                    sign-ups
                  </dt>
                </div>
                <div className="rounded-xl bg-paper py-2.5">
                  <dd className="font-display text-xl font-bold text-forest-900">
                    12m
                  </dd>
                  <dt className="text-[11px] text-ink-500">
                    last sync
                  </dt>
                </div>
              </dl>
              <div className="mt-5 space-y-2">
                <Toggle initial={true} data-toggle="" className="group flex w-full items-center justify-between gap-3 text-left text-sm">
                  <span className="text-forest-900">
                    <i className="fa-regular fa-arrow-down-to-bracket mr-2 w-4 text-ink-500" />
                    Pull registrations
                  </span>
                  <span className="relative h-6 w-11 rounded-full bg-ink-100 transition group-aria-pressed:bg-brand-500">
                    <span className="absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition group-aria-pressed:translate-x-5" />
                  </span>
                </Toggle>
                <Toggle initial={false} data-toggle="" className="group flex w-full items-center justify-between gap-3 text-left text-sm">
                  <span className="text-forest-900">
                    <i className="fa-regular fa-arrow-up-from-bracket mr-2 w-4 text-ink-500" />
                    Push listing updates
                  </span>
                  <span className="relative h-6 w-11 rounded-full bg-ink-100 transition group-aria-pressed:bg-brand-500">
                    <span className="absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition group-aria-pressed:translate-x-5" />
                  </span>
                </Toggle>
              </div>
              <div className="flex items-center justify-between border-t border-dashed border-ink-100 pt-4 [margin-top:1.25rem]">
                <span className="text-xs text-ink-500">
                  Every 15 minutes
                </span>
                <button type="button" className="text-sm font-semibold text-brand-600 hover:text-brand-700">
                  Settings
                </button>
              </div>
            </article>
            {/* Your page */}
            <article className="flex flex-col rounded-[28px] bg-forest-900 p-6 text-white">
              <div className="flex items-center gap-3">
                <span className="grid h-12 w-12 place-items-center rounded-2xl bg-gold-400 text-xl text-forest-950">
                  <i className="fa-regular fa-globe" />
                </span>
                <div className="min-w-0 flex-1">
                  <h3 className="font-display text-lg font-bold">
                    Your registration pages
                  </h3>
                  <p className="truncate text-xs text-white/55">
                    lagos-founders-meetup.iventis.co
                  </p>
                </div>
              </div>
              <dl className="mt-5 grid grid-cols-3 gap-2 text-center">
                <div className="rounded-xl bg-white/[.07] py-2.5">
                  <dd className="font-display text-xl font-bold">
                    6
                  </dd>
                  <dt className="text-[11px] text-white/55">
                    pages
                  </dt>
                </div>
                <div className="rounded-xl bg-white/[.07] py-2.5">
                  <dd className="font-display text-xl font-bold">
                    935
                  </dd>
                  <dt className="text-[11px] text-white/55">
                    sign-ups
                  </dt>
                </div>
                <div className="rounded-xl bg-white/[.07] py-2.5">
                  <dd className="font-display text-xl font-bold">
                    Live
                  </dd>
                  <dt className="text-[11px] text-white/55">
                    instant
                  </dt>
                </div>
              </dl>
              <p className="mt-5 text-sm text-white/65">
                Built into Iventis, so it&apos;s always in sync. No extension needed.
              </p>
              <div className="flex items-center justify-between border-t border-dashed border-white/15 pt-4 [margin-top:1.25rem]">
                <span className="text-xs text-white/55">
                  Source of truth
                </span>
                <Link href="/pages" className="text-sm font-semibold text-gold-300 hover:text-gold-200">
                  Manage pages
                </Link>
              </div>
            </article>
            {/* add more */}
            <article className="flex flex-col rounded-[28px] border-2 border-dashed border-forest-900/15 p-6">
              <h3 className="font-display text-lg font-bold text-forest-900">
                Add a platform
              </h3>
              <p className="text-sm text-ink-500">
                Reach more people with the same event.
              </p>
              <ul className="mt-4 space-y-2">
                <li className="flex items-center gap-3 rounded-2xl bg-white p-3 ring-1 ring-forest-900/10">
                  <span className="grid h-9 w-9 place-items-center rounded-xl bg-[#1877F2] text-white">
                    <i className="fa-brands fa-facebook-f" />
                  </span>
                  <span className="flex-1 text-sm font-medium text-forest-900">
                    Facebook Events
                  </span>
                  <button type="button" className="rounded-full bg-forest-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-forest-800">
                    Connect
                  </button>
                </li>
                <li className="flex items-center gap-3 rounded-2xl bg-white p-3 ring-1 ring-forest-900/10">
                  <span className="grid h-9 w-9 place-items-center rounded-xl bg-gold-400 text-xs font-bold text-forest-950">
                    tx
                  </span>
                  <span className="flex-1 text-sm font-medium text-forest-900">
                    Tix.Africa
                  </span>
                  <button type="button" className="rounded-full bg-forest-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-forest-800">
                    Connect
                  </button>
                </li>
                <li className="flex items-center gap-3 rounded-2xl bg-white p-3 ring-1 ring-forest-900/10">
                  <span className="grid h-9 w-9 place-items-center rounded-xl bg-[#2B2D42] text-xs font-bold text-white">
                    ae
                  </span>
                  <span className="flex-1 text-sm font-medium text-forest-900">
                    AllEvents
                  </span>
                  <span className="rounded-full bg-paper px-3 py-1.5 text-xs font-medium text-ink-500">
                    Soon
                  </span>
                </li>
              </ul>
            </article>
          </div>
        </section>
        {/* ============ <FieldMapping /> ============ */}
        <section className="mt-10 rounded-[28px] bg-white p-6 ring-1 ring-forest-900/10 sm:p-8">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="text-xl font-bold text-forest-900">
                How your details map
              </h2>
              <p className="text-sm text-ink-500">
                What each platform receives from one Iventis event.
              </p>
            </div>
            <p className="flex flex-wrap gap-4 text-xs text-ink-500">
              <span>
                <i className="fa-solid fa-circle-check mr-1 text-brand-500" />
                Synced both ways
              </span>
              <span>
                <i className="fa-regular fa-arrow-up mr-1 text-forest-900" />
                Pushed only
              </span>
              <span>
                <i className="fa-regular fa-minus mr-1 text-ink-300" />
                Not supported
              </span>
            </p>
          </div>
          <div className="iv-scroll -mx-6 mt-6 overflow-x-auto px-6 sm:mx-0 sm:px-0">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead className="text-xs uppercase tracking-wider text-ink-500">
                <tr className="border-b border-ink-100">
                  <th className="py-3 pr-4 font-medium">
                    Iventis field
                  </th>
                  <th className="px-3 py-3 text-center font-medium">
                    Eventbrite
                  </th>
                  <th className="px-3 py-3 text-center font-medium">
                    Luma
                  </th>
                  <th className="px-3 py-3 text-center font-medium">
                    Meetup
                  </th>
                  <th className="px-3 py-3 text-center font-medium">
                    LinkedIn
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink-100 text-forest-900">
                <tr>
                  <td className="py-3 pr-4 font-medium">
                    Title &amp; summary
                  </td>
                  <td className="text-center">
                    <i className="fa-solid fa-circle-check text-brand-500" aria-label="Synced both ways" />
                  </td>
                  <td className="text-center">
                    <i className="fa-solid fa-circle-check text-brand-500" aria-label="Synced both ways" />
                  </td>
                  <td className="text-center">
                    <i className="fa-regular fa-arrow-up" aria-label="Pushed only" />
                  </td>
                  <td className="text-center">
                    <i className="fa-regular fa-arrow-up" aria-label="Pushed only" />
                  </td>
                </tr>
                <tr>
                  <td className="py-3 pr-4 font-medium">
                    Date, time &amp; venue
                  </td>
                  <td className="text-center">
                    <i className="fa-solid fa-circle-check text-brand-500" aria-label="Synced both ways" />
                  </td>
                  <td className="text-center">
                    <i className="fa-solid fa-circle-check text-brand-500" aria-label="Synced both ways" />
                  </td>
                  <td className="text-center">
                    <i className="fa-regular fa-arrow-up" aria-label="Pushed only" />
                  </td>
                  <td className="text-center">
                    <i className="fa-regular fa-arrow-up" aria-label="Pushed only" />
                  </td>
                </tr>
                <tr>
                  <td className="py-3 pr-4 font-medium">
                    Tickets &amp; prices
                  </td>
                  <td className="text-center">
                    <i className="fa-solid fa-circle-check text-brand-500" aria-label="Synced both ways" />
                  </td>
                  <td className="text-center">
                    <i className="fa-regular fa-arrow-up" aria-label="Pushed only" />
                  </td>
                  <td className="text-center">
                    <i className="fa-regular fa-minus text-ink-300" aria-label="Not supported" />
                  </td>
                  <td className="text-center">
                    <i className="fa-regular fa-minus text-ink-300" aria-label="Not supported" />
                  </td>
                </tr>
                <tr>
                  <td className="py-3 pr-4 font-medium">
                    Cover image
                  </td>
                  <td className="text-center">
                    <i className="fa-regular fa-arrow-up" aria-label="Pushed only" />
                  </td>
                  <td className="text-center">
                    <i className="fa-regular fa-arrow-up" aria-label="Pushed only" />
                  </td>
                  <td className="text-center">
                    <i className="fa-regular fa-arrow-up" aria-label="Pushed only" />
                  </td>
                  <td className="text-center">
                    <i className="fa-regular fa-arrow-up" aria-label="Pushed only" />
                  </td>
                </tr>
                <tr>
                  <td className="py-3 pr-4 font-medium">
                    Registrations
                  </td>
                  <td className="text-center">
                    <i className="fa-regular fa-arrow-down text-brand-600" aria-label="Pulled in" />
                  </td>
                  <td className="text-center">
                    <i className="fa-regular fa-arrow-down text-brand-600" aria-label="Pulled in" />
                  </td>
                  <td className="text-center">
                    <i className="fa-regular fa-arrow-down text-brand-600" aria-label="Pulled in" />
                  </td>
                  <td className="text-center">
                    <i className="fa-regular fa-arrow-down text-brand-600" aria-label="Pulled in" />
                  </td>
                </tr>
                <tr>
                  <td className="py-3 pr-4 font-medium">
                    Custom questions
                  </td>
                  <td className="text-center">
                    <i className="fa-regular fa-arrow-down text-brand-600" aria-label="Pulled in" />
                  </td>
                  <td className="text-center">
                    <i className="fa-regular fa-arrow-down text-brand-600" aria-label="Pulled in" />
                  </td>
                  <td className="text-center">
                    <i className="fa-regular fa-minus text-ink-300" aria-label="Not supported" />
                  </td>
                  <td className="text-center">
                    <i className="fa-regular fa-minus text-ink-300" aria-label="Not supported" />
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
        {/* ============ <SyncLog /> ============ */}
        <ChoiceScope name="log" initial="all">
        <section className="mt-10 rounded-[28px] bg-white p-6 ring-1 ring-forest-900/10 sm:p-8">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
            <div>
              <h2 className="text-xl font-bold text-forest-900">
                Sync log
              </h2>
              <p className="text-sm text-ink-500">
                Every change that moved between Iventis and your platforms.
              </p>
            </div>
            <div data-tabs="log" role="tablist" aria-label="Filter log" className="iv-noscroll -mx-6 flex gap-1 overflow-x-auto px-6 text-sm font-semibold sm:mx-0 sm:px-0">
              <ChoiceOption scope="log" value="all" role="tab" data-kind="all" className="shrink-0 rounded-full px-4 py-2 text-ink-500 transition aria-selected:bg-forest-900 aria-selected:text-white">
                All
              </ChoiceOption>
              <ChoiceOption scope="log" value="in" role="tab" data-kind="in" className="shrink-0 rounded-full px-4 py-2 text-ink-500 transition aria-selected:bg-forest-900 aria-selected:text-white">
                Pulled in
              </ChoiceOption>
              <ChoiceOption scope="log" value="out" role="tab" data-kind="out" className="shrink-0 rounded-full px-4 py-2 text-ink-500 transition aria-selected:bg-forest-900 aria-selected:text-white">
                Pushed out
              </ChoiceOption>
              <ChoiceOption scope="log" value="merge" role="tab" data-kind="merge" className="shrink-0 rounded-full px-4 py-2 text-ink-500 transition aria-selected:bg-forest-900 aria-selected:text-white">
                Merged
              </ChoiceOption>
              <ChoiceOption scope="log" value="issue" role="tab" data-kind="issue" className="shrink-0 rounded-full px-4 py-2 text-ink-500 transition aria-selected:bg-forest-900 aria-selected:text-white">
                Issues
              </ChoiceOption>
            </div>
          </div>
          <ol className="mt-6 divide-y divide-ink-100">
            <ChoiceShow scope="log" values={["all", "in"]} mode="attr" as="li" data-log="in" className="flex items-start gap-4 py-4">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-600" aria-label="Pulled in">
                <i className="fa-regular fa-arrow-down-to-bracket" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm text-forest-900">
                  <b>
                    14 registrations
                  </b>
                  {" "}pulled from{" "}
                  <b>
                    Eventbrite
                  </b>
                </p>
                <p className="text-xs text-ink-500">
                  Lagos Product Summit 2026
                </p>
              </div>
              <time className="shrink-0 text-xs text-ink-500">
                10:42
              </time>
            </ChoiceShow>
            <ChoiceShow scope="log" values={["all", "merge"]} mode="attr" as="li" data-log="merge" className="flex items-start gap-4 py-4">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-paper text-forest-900" aria-label="Merged">
                <i className="fa-regular fa-code-merge" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm text-forest-900">
                  <b>
                    2 duplicates merged
                  </b>
                  : same email signed up on Eventbrite and your page
                </p>
                <p className="text-xs text-ink-500">
                  Lagos Product Summit 2026 · kept the earliest registration
                </p>
              </div>
              <time className="shrink-0 text-xs text-ink-500">
                10:42
              </time>
            </ChoiceShow>
            <ChoiceShow scope="log" values={["all", "in"]} mode="attr" as="li" data-log="in" className="flex items-start gap-4 py-4">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-600" aria-label="Pulled in">
                <i className="fa-regular fa-arrow-down-to-bracket" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm text-forest-900">
                  <b>
                    6 registrations
                  </b>
                  {" "}pulled from{" "}
                  <b>
                    Luma
                  </b>
                </p>
                <p className="text-xs text-ink-500">
                  Design Meetup #14
                </p>
              </div>
              <time className="shrink-0 text-xs text-ink-500">
                10:37
              </time>
            </ChoiceShow>
            <ChoiceShow scope="log" values={["all", "issue"]} mode="attr" as="li" data-log="issue" className="flex items-start gap-4 py-4">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-gold-100 text-gold-700" aria-label="Issue">
                <i className="fa-regular fa-triangle-exclamation" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm text-forest-900">
                  <b>
                    Price mismatch
                  </b>
                  {" "}found on{" "}
                  <b>
                    Eventbrite
                  </b>
                  {" "}(Standard ticket)
                </p>
                <p className="text-xs text-ink-500">
                  Lagos Product Summit 2026 · waiting for your decision
                </p>
              </div>
              <time className="shrink-0 text-xs text-ink-500">
                08:51
              </time>
            </ChoiceShow>
            <ChoiceShow scope="log" values={["all", "out"]} mode="attr" as="li" data-log="out" className="flex items-start gap-4 py-4">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-forest-900 text-gold-400" aria-label="Pushed out">
                <i className="fa-regular fa-arrow-up-from-bracket" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm text-forest-900">
                  Venue update pushed to{" "}
                  <b>
                    Eventbrite
                  </b>
                  ,{" "}
                  <b>
                    Luma
                  </b>
                  {" "}and{" "}
                  <b>
                    LinkedIn
                  </b>
                </p>
                <p className="text-xs text-ink-500">
                  Lagos Product Summit 2026 · Meetup pending
                </p>
              </div>
              <time className="shrink-0 text-xs text-ink-500">
                Yesterday
              </time>
            </ChoiceShow>
            <ChoiceShow scope="log" values={["all", "out"]} mode="attr" as="li" data-log="out" className="flex items-start gap-4 py-4">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-forest-900 text-gold-400" aria-label="Pushed out">
                <i className="fa-regular fa-arrow-up-from-bracket" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm text-forest-900">
                  New listing published on{" "}
                  <b>
                    Meetup
                  </b>
                  {" "}by the extension
                </p>
                <p className="text-xs text-ink-500">
                  Lagos Product Summit 2026 · approved by Amara
                </p>
              </div>
              <time className="shrink-0 text-xs text-ink-500">
                Yesterday
              </time>
            </ChoiceShow>
          </ol>
          <button type="button" className="mt-2 w-full rounded-full py-3 text-sm font-semibold text-forest-900 ring-1 ring-forest-900/10 hover:ring-forest-900/30">
            Load older activity
          </button>
        </section>
        </ChoiceScope>
      </div>
    </main>
    </>
  );
}
