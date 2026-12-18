import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import confettiImg from "@/assets/images/confetti.jpg";
import dinnerSocialImg from "@/assets/images/dinner-social.jpg";
import festivalPhonesImg from "@/assets/images/festival-phones.jpg";
import hallCrowdImg from "@/assets/images/hall-crowd.jpg";
import keynoteScreenImg from "@/assets/images/keynote-screen.jpg";
import meetupAudienceImg from "@/assets/images/meetup-audience.jpg";
import panelGalleryImg from "@/assets/images/panel-gallery.jpg";
import workshopLoftImg from "@/assets/images/workshop-loft.jpg";
import { EventFilterItem } from "@/components/app/EventFilterItem";
import { ChoiceAttr, ChoiceOption, ChoiceScope, ChoiceShow } from "@/components/ui/choice";
import { SearchInput, SearchScope } from "@/components/ui/search";
import { Tooltip } from "@/components/ui/Tooltip";

export const metadata: Metadata = {
  title: { absolute: "Events · Iventis" },
};

export default function EventsPage() {
  return (
    <>
    <ChoiceScope name="status" initial="all">
    <ChoiceScope name="view" initial="grid">
    <SearchScope>
    <main className="px-4 py-8 sm:px-6 lg:px-8 lg:py-10">
      <div className="mx-auto max-w-[1320px]">
        {/* header */}
        <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="text-[32px] font-bold leading-tight tracking-tight text-forest-900 sm:text-4xl">
              Events
            </h1>
            <p className="mt-1 text-ink-500">
              Everything you run, in one place. Iventis keeps every listing in sync.
            </p>
          </div>
          <Link href="/events/new" className="inline-flex items-center justify-center gap-2 rounded-full bg-gold-400 px-6 py-3 font-semibold text-forest-950 shadow-gold transition hover:bg-gold-300">
            <i className="fa-regular fa-plus" />
            Create event
          </Link>
        </div>
        {/* toolbar */}
        <div className="mt-8 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div data-tabs="status" role="tablist" aria-label="Filter events" className="iv-noscroll -mx-4 flex gap-1 overflow-x-auto px-4 text-sm font-semibold sm:mx-0 sm:px-0">
            <ChoiceOption scope="status" value="all" role="tab" data-status="all" className="shrink-0 rounded-full px-4 py-2.5 text-ink-500 transition hover:text-forest-900 aria-selected:bg-forest-900 aria-selected:text-white">
              All{" "}
              <span className="ml-1 opacity-60">
                8
              </span>
            </ChoiceOption>
            <ChoiceOption scope="status" value="live" role="tab" data-status="live" className="shrink-0 rounded-full px-4 py-2.5 text-ink-500 transition hover:text-forest-900 aria-selected:bg-forest-900 aria-selected:text-white">
              Live{" "}
              <span className="ml-1 opacity-60">
                4
              </span>
            </ChoiceOption>
            <ChoiceOption scope="status" value="draft" role="tab" data-status="draft" className="shrink-0 rounded-full px-4 py-2.5 text-ink-500 transition hover:text-forest-900 aria-selected:bg-forest-900 aria-selected:text-white">
              Drafts{" "}
              <span className="ml-1 opacity-60">
                2
              </span>
            </ChoiceOption>
            <ChoiceOption scope="status" value="past" role="tab" data-status="past" className="shrink-0 rounded-full px-4 py-2.5 text-ink-500 transition hover:text-forest-900 aria-selected:bg-forest-900 aria-selected:text-white">
              Past{" "}
              <span className="ml-1 opacity-60">
                2
              </span>
            </ChoiceOption>
          </div>
          <div className="flex gap-2">
            <label className="relative flex-1 lg:w-72 lg:flex-none">
              {" "}
              <span className="sr-only">
                Search events
              </span>
              {" "}
              <i className="fa-regular fa-magnifying-glass pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-ink-300" />
              {" "}
              <SearchInput type="search" placeholder="Search events" className="h-11 w-full rounded-full bg-white pl-11 pr-4 text-sm text-forest-900 outline-none ring-1 ring-forest-900/10 transition placeholder:text-ink-300 focus:ring-2 focus:ring-brand-500" />
              {" "}
            </label>
            <div data-tabs="view" role="tablist" aria-label="View" className="flex rounded-full bg-white p-1 ring-1 ring-forest-900/10">
              <ChoiceOption scope="view" value="grid" role="tab" data-view="grid" aria-label="Grid view" className="grid h-9 w-9 place-items-center rounded-full text-ink-500 transition aria-selected:bg-forest-900 aria-selected:text-white">
                <i className="fa-regular fa-grid-2" />
              </ChoiceOption>
              <ChoiceOption scope="view" value="list" role="tab" data-view="list" aria-label="List view" className="grid h-9 w-9 place-items-center rounded-full text-ink-500 transition aria-selected:bg-forest-900 aria-selected:text-white">
                <i className="fa-regular fa-list" />
              </ChoiceOption>
            </div>
          </div>
        </div>
        {/* ============ <EventGrid /> ============ */}
        <ChoiceAttr scope="view" attr="data-view" data-view-root="" className="group/v mt-6 grid gap-5 sm:grid-cols-2 xl:grid-cols-3 data-[view=list]:!grid-cols-1 data-[view=list]:gap-3">
          {/* card: Design Meetup */}
          <EventFilterItem status="live" className="group/c flex flex-col overflow-hidden rounded-[28px] bg-white ring-1 ring-forest-900/10 transition hover:-translate-y-0.5 hover:shadow-lift group-data-[view=list]/v:flex-row group-data-[view=list]/v:items-center group-data-[view=list]/v:rounded-3xl">
            <Link href="/events/lagos-product-summit-2026" className="relative block h-48 shrink-0 overflow-hidden group-data-[view=list]/v:m-3 group-data-[view=list]/v:h-20 group-data-[view=list]/v:w-20 group-data-[view=list]/v:rounded-2xl sm:group-data-[view=list]/v:w-32">
              <Image src={meetupAudienceImg} alt="" className="h-full w-full object-cover transition duration-700 group-hover/c:scale-105" sizes="100vw" />
              <div className="absolute inset-0 bg-gradient-to-t from-forest-950/70 to-transparent group-data-[view=list]/v:hidden" />
              <span className="absolute left-4 top-4 flex items-center gap-1.5 rounded-full bg-white/95 px-2.5 py-1 text-xs font-bold text-brand-700 group-data-[view=list]/v:hidden">
                <span className="h-1.5 w-1.5 rounded-full bg-brand-500" />
                Live
              </span>
              <span className="absolute bottom-4 left-4 rounded-2xl bg-white px-3 py-1.5 text-center leading-none group-data-[view=list]/v:hidden">
                <b className="block font-display text-xl text-forest-900">
                  20
                </b>
                <span className="text-[10px] font-bold uppercase text-ink-500">
                  Nov
                </span>
              </span>
            </Link>
            <div className="flex flex-1 flex-col p-5 md:group-data-[view=list]/v:flex-row md:group-data-[view=list]/v:items-center md:group-data-[view=list]/v:gap-6 group-data-[view=list]/v:py-3 group-data-[view=list]/v:pl-0">
              <div className="min-w-0 flex-1">
                <p className="text-xs font-bold uppercase tracking-wider text-brand-600">
                  Fri 20 Nov · 6:30 PM
                </p>
                <h2 className="mt-1 truncate font-display text-xl font-bold text-forest-900">
                  <Link href="/events/lagos-product-summit-2026" className="hover:text-brand-600">
                    Design Meetup #14
                  </Link>
                </h2>
                <p className="mt-0.5 truncate text-sm text-ink-500">
                  <i className="fa-regular fa-location-dot mr-1" />
                  CcHub, Yaba
                </p>
              </div>
              <div className="mt-4 md:group-data-[view=list]/v:mt-0 md:group-data-[view=list]/v:w-44">
                <div className="flex justify-between text-xs">
                  <span className="text-ink-500">
                    <b className="text-forest-900">
                      96
                    </b>
                    {" "}/ 150 registered
                  </span>
                  <span className="text-ink-500">
                    64%
                  </span>
                </div>
                <div className="mt-1.5 h-2 rounded-full bg-paper">
                  <div className="h-full w-[64%] rounded-full bg-brand-500" />
                </div>
              </div>
              <div className="mt-4 flex items-center justify-between border-t border-dashed border-ink-100 pt-4 md:group-data-[view=list]/v:mt-0 md:group-data-[view=list]/v:border-0 md:group-data-[view=list]/v:pt-0">
                <div className="flex -space-x-1.5">
                  <span title="Eventbrite · in sync" className="grid h-7 w-7 place-items-center rounded-full bg-[#F05537] text-[9px] font-bold text-white ring-2 ring-white">
                    eb
                  </span>
                  <span title="Luma · in sync" className="grid h-7 w-7 place-items-center rounded-full bg-forest-950 text-[9px] font-bold text-white ring-2 ring-white">
                    lu
                  </span>
                  <span title="Meetup · in sync" className="grid h-7 w-7 place-items-center rounded-full bg-[#ED1C40] text-[11px] text-white ring-2 ring-white">
                    <i className="fa-brands fa-meetup" />
                  </span>
                </div>
                <button type="button" aria-label="More actions" className="grid h-8 w-8 place-items-center rounded-full text-ink-500 hover:bg-paper md:group-data-[view=list]/v:ml-4">
                  <i className="fa-regular fa-ellipsis" />
                </button>
              </div>
            </div>
          </EventFilterItem>
          {/* card: Product Summit */}
          <EventFilterItem status="live" className="group/c flex flex-col overflow-hidden rounded-[28px] bg-white ring-1 ring-forest-900/10 transition hover:-translate-y-0.5 hover:shadow-lift group-data-[view=list]/v:flex-row group-data-[view=list]/v:items-center group-data-[view=list]/v:rounded-3xl">
            <Link href="/events/lagos-product-summit-2026" className="relative block h-48 shrink-0 overflow-hidden group-data-[view=list]/v:m-3 group-data-[view=list]/v:h-20 group-data-[view=list]/v:w-20 group-data-[view=list]/v:rounded-2xl sm:group-data-[view=list]/v:w-32">
              <Image src={keynoteScreenImg} alt="" className="h-full w-full object-cover transition duration-700 group-hover/c:scale-105" sizes="100vw" />
              <div className="absolute inset-0 bg-gradient-to-t from-forest-950/70 to-transparent group-data-[view=list]/v:hidden" />
              <span className="absolute left-4 top-4 flex items-center gap-1.5 rounded-full bg-white/95 px-2.5 py-1 text-xs font-bold text-brand-700 group-data-[view=list]/v:hidden">
                <span className="h-1.5 w-1.5 rounded-full bg-brand-500" />
                Live
              </span>
              <span className="absolute right-4 top-4 rounded-full bg-gold-400 px-2.5 py-1 text-xs font-bold text-forest-950 group-data-[view=list]/v:hidden">
                Next up
              </span>
              {" "}
              <span className="absolute bottom-4 left-4 rounded-2xl bg-white px-3 py-1.5 text-center leading-none group-data-[view=list]/v:hidden">
                <b className="block font-display text-xl text-forest-900">
                  28
                </b>
                <span className="text-[10px] font-bold uppercase text-ink-500">
                  Nov
                </span>
              </span>
            </Link>
            <div className="flex flex-1 flex-col p-5 md:group-data-[view=list]/v:flex-row md:group-data-[view=list]/v:items-center md:group-data-[view=list]/v:gap-6 group-data-[view=list]/v:py-3 group-data-[view=list]/v:pl-0">
              <div className="min-w-0 flex-1">
                <p className="text-xs font-bold uppercase tracking-wider text-brand-600">
                  Sat 28 Nov · 9:00 AM
                </p>
                <h2 className="mt-1 truncate font-display text-xl font-bold text-forest-900">
                  <Link href="/events/lagos-product-summit-2026" className="hover:text-brand-600">
                    Lagos Product Summit 2026
                  </Link>
                </h2>
                <p className="mt-0.5 truncate text-sm text-ink-500">
                  <i className="fa-regular fa-location-dot mr-1" />
                  Landmark Centre, Victoria Island
                </p>
              </div>
              <div className="mt-4 md:group-data-[view=list]/v:mt-0 md:group-data-[view=list]/v:w-44">
                <div className="flex justify-between text-xs">
                  <span className="text-ink-500">
                    <b className="text-forest-900">
                      412
                    </b>
                    {" "}/ 500 registered
                  </span>
                  <span className="text-ink-500">
                    82%
                  </span>
                </div>
                <div className="mt-1.5 h-2 rounded-full bg-paper">
                  <div className="h-full w-[82%] rounded-full bg-brand-500" />
                </div>
              </div>
              <div className="mt-4 flex items-center justify-between border-t border-dashed border-ink-100 pt-4 md:group-data-[view=list]/v:mt-0 md:group-data-[view=list]/v:border-0 md:group-data-[view=list]/v:pt-0">
                <div className="flex -space-x-1.5">
                  <span title="Eventbrite · in sync" className="grid h-7 w-7 place-items-center rounded-full bg-[#F05537] text-[9px] font-bold text-white ring-2 ring-white">
                    eb
                  </span>
                  <span title="Luma · in sync" className="grid h-7 w-7 place-items-center rounded-full bg-forest-950 text-[9px] font-bold text-white ring-2 ring-white">
                    lu
                  </span>
                  <span title="Meetup · needs update" className="relative grid h-7 w-7 place-items-center rounded-full bg-[#ED1C40] text-[11px] text-white ring-2 ring-white">
                    <i className="fa-brands fa-meetup" />
                    <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-gold-400 ring-2 ring-white" />
                  </span>
                  <span title="LinkedIn · in sync" className="grid h-7 w-7 place-items-center rounded-full bg-[#0A66C2] text-[11px] text-white ring-2 ring-white">
                    <i className="fa-brands fa-linkedin-in" />
                  </span>
                </div>
                <span className="flex items-center gap-1 text-xs font-semibold text-gold-700 md:group-data-[view=list]/v:ml-4">
                  <i className="fa-regular fa-triangle-exclamation" />
                  1 to push
                </span>
              </div>
            </div>
          </EventFilterItem>
          {/* card: Supper Club */}
          <EventFilterItem status="live" className="group/c flex flex-col overflow-hidden rounded-[28px] bg-white ring-1 ring-forest-900/10 transition hover:-translate-y-0.5 hover:shadow-lift group-data-[view=list]/v:flex-row group-data-[view=list]/v:items-center group-data-[view=list]/v:rounded-3xl">
            <Link href="/events/lagos-product-summit-2026" className="relative block h-48 shrink-0 overflow-hidden group-data-[view=list]/v:m-3 group-data-[view=list]/v:h-20 group-data-[view=list]/v:w-20 group-data-[view=list]/v:rounded-2xl sm:group-data-[view=list]/v:w-32">
              <Image src={dinnerSocialImg} alt="" className="h-full w-full object-cover transition duration-700 group-hover/c:scale-105" sizes="100vw" />
              <div className="absolute inset-0 bg-gradient-to-t from-forest-950/70 to-transparent group-data-[view=list]/v:hidden" />
              <span className="absolute left-4 top-4 flex items-center gap-1.5 rounded-full bg-white/95 px-2.5 py-1 text-xs font-bold text-brand-700 group-data-[view=list]/v:hidden">
                <span className="h-1.5 w-1.5 rounded-full bg-brand-500" />
                Live
              </span>
              <span className="absolute bottom-4 left-4 rounded-2xl bg-white px-3 py-1.5 text-center leading-none group-data-[view=list]/v:hidden">
                <b className="block font-display text-xl text-forest-900">
                  05
                </b>
                <span className="text-[10px] font-bold uppercase text-ink-500">
                  Dec
                </span>
              </span>
            </Link>
            <div className="flex flex-1 flex-col p-5 md:group-data-[view=list]/v:flex-row md:group-data-[view=list]/v:items-center md:group-data-[view=list]/v:gap-6 group-data-[view=list]/v:py-3 group-data-[view=list]/v:pl-0">
              <div className="min-w-0 flex-1">
                <p className="text-xs font-bold uppercase tracking-wider text-brand-600">
                  Sat 5 Dec · 7:00 PM
                </p>
                <h2 className="mt-1 truncate font-display text-xl font-bold text-forest-900">
                  <Link href="/events/lagos-product-summit-2026" className="hover:text-brand-600">
                    Founders Supper Club
                  </Link>
                </h2>
                <p className="mt-0.5 truncate text-sm text-ink-500">
                  <i className="fa-regular fa-location-dot mr-1" />
                  The Wheatbaker, Ikoyi
                </p>
              </div>
              <div className="mt-4 md:group-data-[view=list]/v:mt-0 md:group-data-[view=list]/v:w-44">
                <div className="flex justify-between text-xs">
                  <span className="text-ink-500">
                    <b className="text-forest-900">
                      42
                    </b>
                    {" "}/ 48 seats
                  </span>
                  <span className="font-semibold text-gold-700">
                    6 left
                  </span>
                </div>
                <div className="mt-1.5 h-2 rounded-full bg-paper">
                  <div className="h-full w-[88%] rounded-full bg-gold-400" />
                </div>
              </div>
              <div className="mt-4 flex items-center justify-between border-t border-dashed border-ink-100 pt-4 md:group-data-[view=list]/v:mt-0 md:group-data-[view=list]/v:border-0 md:group-data-[view=list]/v:pt-0">
                <div className="flex -space-x-1.5">
                  <span title="Luma · in sync" className="grid h-7 w-7 place-items-center rounded-full bg-forest-950 text-[9px] font-bold text-white ring-2 ring-white">
                    lu
                  </span>
                </div>
                <button type="button" aria-label="More actions" className="grid h-8 w-8 place-items-center rounded-full text-ink-500 hover:bg-paper md:group-data-[view=list]/v:ml-4">
                  <i className="fa-regular fa-ellipsis" />
                </button>
              </div>
            </div>
          </EventFilterItem>
          {/* card: UX Workshop */}
          <EventFilterItem status="live" className="group/c flex flex-col overflow-hidden rounded-[28px] bg-white ring-1 ring-forest-900/10 transition hover:-translate-y-0.5 hover:shadow-lift group-data-[view=list]/v:flex-row group-data-[view=list]/v:items-center group-data-[view=list]/v:rounded-3xl">
            <Link href="/events/lagos-product-summit-2026" className="relative block h-48 shrink-0 overflow-hidden group-data-[view=list]/v:m-3 group-data-[view=list]/v:h-20 group-data-[view=list]/v:w-20 group-data-[view=list]/v:rounded-2xl sm:group-data-[view=list]/v:w-32">
              <Image src={workshopLoftImg} alt="" className="h-full w-full object-cover transition duration-700 group-hover/c:scale-105" sizes="100vw" />
              <div className="absolute inset-0 bg-gradient-to-t from-forest-950/70 to-transparent group-data-[view=list]/v:hidden" />
              <span className="absolute left-4 top-4 flex items-center gap-1.5 rounded-full bg-white/95 px-2.5 py-1 text-xs font-bold text-brand-700 group-data-[view=list]/v:hidden">
                <span className="h-1.5 w-1.5 rounded-full bg-brand-500" />
                Live
              </span>
              <span className="absolute bottom-4 left-4 rounded-2xl bg-white px-3 py-1.5 text-center leading-none group-data-[view=list]/v:hidden">
                <b className="block font-display text-xl text-forest-900">
                  12
                </b>
                <span className="text-[10px] font-bold uppercase text-ink-500">
                  Dec
                </span>
              </span>
            </Link>
            <div className="flex flex-1 flex-col p-5 md:group-data-[view=list]/v:flex-row md:group-data-[view=list]/v:items-center md:group-data-[view=list]/v:gap-6 group-data-[view=list]/v:py-3 group-data-[view=list]/v:pl-0">
              <div className="min-w-0 flex-1">
                <p className="text-xs font-bold uppercase tracking-wider text-brand-600">
                  Sat 12 Dec · 10:00 AM
                </p>
                <h2 className="mt-1 truncate font-display text-xl font-bold text-forest-900">
                  <Link href="/events/lagos-product-summit-2026" className="hover:text-brand-600">
                    UX Workshop: Research Sprints
                  </Link>
                </h2>
                <p className="mt-0.5 truncate text-sm text-ink-500">
                  <i className="fa-regular fa-video mr-1" />
                  Online · Zoom
                </p>
              </div>
              <div className="mt-4 md:group-data-[view=list]/v:mt-0 md:group-data-[view=list]/v:w-44">
                <div className="flex justify-between text-xs">
                  <span className="text-ink-500">
                    <b className="text-forest-900">
                      18
                    </b>
                    {" "}/ 30 registered
                  </span>
                  <span className="text-ink-500">
                    60%
                  </span>
                </div>
                <div className="mt-1.5 h-2 rounded-full bg-paper">
                  <div className="h-full w-[60%] rounded-full bg-brand-500" />
                </div>
              </div>
              <div className="mt-4 flex items-center justify-between border-t border-dashed border-ink-100 pt-4 md:group-data-[view=list]/v:mt-0 md:group-data-[view=list]/v:border-0 md:group-data-[view=list]/v:pt-0">
                <div className="flex -space-x-1.5">
                  <span title="Eventbrite · in sync" className="grid h-7 w-7 place-items-center rounded-full bg-[#F05537] text-[9px] font-bold text-white ring-2 ring-white">
                    eb
                  </span>
                  <span title="LinkedIn · in sync" className="grid h-7 w-7 place-items-center rounded-full bg-[#0A66C2] text-[11px] text-white ring-2 ring-white">
                    <i className="fa-brands fa-linkedin-in" />
                  </span>
                </div>
                <button type="button" aria-label="More actions" className="grid h-8 w-8 place-items-center rounded-full text-ink-500 hover:bg-paper md:group-data-[view=list]/v:ml-4">
                  <i className="fa-regular fa-ellipsis" />
                </button>
              </div>
            </div>
          </EventFilterItem>
          {/* card: Afro Nights (draft) */}
          <EventFilterItem status="draft" className="group/c flex flex-col overflow-hidden rounded-[28px] bg-white ring-1 ring-forest-900/10 transition hover:-translate-y-0.5 hover:shadow-lift group-data-[view=list]/v:flex-row group-data-[view=list]/v:items-center group-data-[view=list]/v:rounded-3xl">
            <Link href="/events/new" className="relative block h-48 shrink-0 overflow-hidden group-data-[view=list]/v:m-3 group-data-[view=list]/v:h-20 group-data-[view=list]/v:w-20 group-data-[view=list]/v:rounded-2xl sm:group-data-[view=list]/v:w-32">
              <Image src={festivalPhonesImg} alt="" className="h-full w-full object-cover grayscale-[40%] transition duration-700 group-hover/c:scale-105" sizes="100vw" />
              <div className="absolute inset-0 bg-gradient-to-t from-forest-950/70 to-transparent group-data-[view=list]/v:hidden" />
              <span className="absolute left-4 top-4 flex items-center gap-1.5 rounded-full bg-forest-950/80 px-2.5 py-1 text-xs font-bold text-white backdrop-blur group-data-[view=list]/v:hidden">
                <i className="fa-regular fa-pen text-[10px]" />
                Draft
              </span>
              <span className="absolute bottom-4 left-4 rounded-2xl bg-white px-3 py-1.5 text-center leading-none group-data-[view=list]/v:hidden">
                <b className="block font-display text-xl text-forest-900">
                  19
                </b>
                <span className="text-[10px] font-bold uppercase text-ink-500">
                  Dec
                </span>
              </span>
            </Link>
            <div className="flex flex-1 flex-col p-5 md:group-data-[view=list]/v:flex-row md:group-data-[view=list]/v:items-center md:group-data-[view=list]/v:gap-6 group-data-[view=list]/v:py-3 group-data-[view=list]/v:pl-0">
              <div className="min-w-0 flex-1">
                <p className="text-xs font-bold uppercase tracking-wider text-ink-500">
                  Sat 19 Dec · 8:00 PM
                </p>
                <h2 className="mt-1 truncate font-display text-xl font-bold text-forest-900">
                  <Link href="/events/new" className="hover:text-brand-600">
                    Afro Nights Live
                  </Link>
                </h2>
                <p className="mt-0.5 truncate text-sm text-ink-500">
                  <i className="fa-regular fa-location-dot mr-1" />
                  Eko Convention Centre
                </p>
              </div>
              <div className="mt-4 md:group-data-[view=list]/v:mt-0 md:group-data-[view=list]/v:w-44">
                <div className="flex justify-between text-xs">
                  <span className="text-ink-500">
                    Listing ready
                  </span>
                  <span className="font-semibold text-forest-900">
                    72%
                  </span>
                </div>
                <div className="mt-1.5 flex gap-1">
                  <span className="h-2 flex-1 rounded-full bg-gold-400" />
                  <span className="h-2 flex-1 rounded-full bg-gold-400" />
                  <span className="h-2 flex-1 rounded-full bg-gold-400" />
                  <span className="h-2 flex-1 rounded-full bg-paper" />
                </div>
              </div>
              <div className="mt-4 flex items-center justify-between border-t border-dashed border-ink-100 pt-4 md:group-data-[view=list]/v:mt-0 md:group-data-[view=list]/v:border-0 md:group-data-[view=list]/v:pt-0">
                <span className="text-xs text-ink-500">
                  Missing: tickets, speakers
                </span>
                <Link href="/events/new" className="rounded-full bg-forest-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-forest-800 md:group-data-[view=list]/v:ml-4">
                  Continue
                </Link>
              </div>
            </div>
          </EventFilterItem>
          {/* card: Leaders Panel (draft) */}
          <EventFilterItem status="draft" className="group/c flex flex-col overflow-hidden rounded-[28px] bg-white ring-1 ring-forest-900/10 transition hover:-translate-y-0.5 hover:shadow-lift group-data-[view=list]/v:flex-row group-data-[view=list]/v:items-center group-data-[view=list]/v:rounded-3xl">
            <Link href="/events/new" className="relative block h-48 shrink-0 overflow-hidden group-data-[view=list]/v:m-3 group-data-[view=list]/v:h-20 group-data-[view=list]/v:w-20 group-data-[view=list]/v:rounded-2xl sm:group-data-[view=list]/v:w-32">
              <Image src={panelGalleryImg} alt="" className="h-full w-full object-cover grayscale-[40%] transition duration-700 group-hover/c:scale-105" sizes="100vw" />
              <div className="absolute inset-0 bg-gradient-to-t from-forest-950/70 to-transparent group-data-[view=list]/v:hidden" />
              <span className="absolute left-4 top-4 flex items-center gap-1.5 rounded-full bg-forest-950/80 px-2.5 py-1 text-xs font-bold text-white backdrop-blur group-data-[view=list]/v:hidden">
                <i className="fa-regular fa-pen text-[10px]" />
                Draft
              </span>
              <span className="absolute bottom-4 left-4 rounded-2xl bg-white px-3 py-1.5 text-center leading-none group-data-[view=list]/v:hidden">
                <b className="block font-display text-xl text-forest-900">
                  15
                </b>
                <span className="text-[10px] font-bold uppercase text-ink-500">
                  Jan
                </span>
              </span>
            </Link>
            <div className="flex flex-1 flex-col p-5 md:group-data-[view=list]/v:flex-row md:group-data-[view=list]/v:items-center md:group-data-[view=list]/v:gap-6 group-data-[view=list]/v:py-3 group-data-[view=list]/v:pl-0">
              <div className="min-w-0 flex-1">
                <p className="text-xs font-bold uppercase tracking-wider text-ink-500">
                  Fri 15 Jan · 5:00 PM
                </p>
                <h2 className="mt-1 truncate font-display text-xl font-bold text-forest-900">
                  <Link href="/events/new" className="hover:text-brand-600">
                    Product Leaders Panel
                  </Link>
                </h2>
                <p className="mt-0.5 truncate text-sm text-ink-500">
                  <i className="fa-regular fa-location-dot mr-1" />
                  Venue not set
                </p>
              </div>
              <div className="mt-4 md:group-data-[view=list]/v:mt-0 md:group-data-[view=list]/v:w-44">
                <div className="flex justify-between text-xs">
                  <span className="text-ink-500">
                    Listing ready
                  </span>
                  <span className="font-semibold text-forest-900">
                    40%
                  </span>
                </div>
                <div className="mt-1.5 flex gap-1">
                  <span className="h-2 flex-1 rounded-full bg-gold-400" />
                  <span className="h-2 flex-1 rounded-full bg-gold-400/50" />
                  <span className="h-2 flex-1 rounded-full bg-paper" />
                  <span className="h-2 flex-1 rounded-full bg-paper" />
                </div>
              </div>
              <div className="mt-4 flex items-center justify-between border-t border-dashed border-ink-100 pt-4 md:group-data-[view=list]/v:mt-0 md:group-data-[view=list]/v:border-0 md:group-data-[view=list]/v:pt-0">
                <span className="text-xs text-ink-500">
                  Missing: venue, tickets, cover
                </span>
                <Link href="/events/new" className="rounded-full bg-forest-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-forest-800 md:group-data-[view=list]/v:ml-4">
                  Continue
                </Link>
              </div>
            </div>
          </EventFilterItem>
          {/* card: Tech Mixer (past) */}
          <EventFilterItem status="past" className="group/c flex flex-col overflow-hidden rounded-[28px] bg-white ring-1 ring-forest-900/10 transition hover:-translate-y-0.5 hover:shadow-lift group-data-[view=list]/v:flex-row group-data-[view=list]/v:items-center group-data-[view=list]/v:rounded-3xl">
            <Link href="/events/lagos-product-summit-2026" className="relative block h-48 shrink-0 overflow-hidden group-data-[view=list]/v:m-3 group-data-[view=list]/v:h-20 group-data-[view=list]/v:w-20 group-data-[view=list]/v:rounded-2xl sm:group-data-[view=list]/v:w-32">
              <Image src={hallCrowdImg} alt="" className="h-full w-full object-cover transition duration-700 group-hover/c:scale-105" sizes="100vw" />
              <div className="absolute inset-0 bg-gradient-to-t from-forest-950/70 to-transparent group-data-[view=list]/v:hidden" />
              <span className="absolute left-4 top-4 rounded-full bg-ink-100 px-2.5 py-1 text-xs font-bold text-ink-700 group-data-[view=list]/v:hidden">
                Ended
              </span>
              {" "}
              <span className="absolute bottom-4 left-4 rounded-2xl bg-white px-3 py-1.5 text-center leading-none group-data-[view=list]/v:hidden">
                <b className="block font-display text-xl text-forest-900">
                  24
                </b>
                <span className="text-[10px] font-bold uppercase text-ink-500">
                  Oct
                </span>
              </span>
            </Link>
            <div className="flex flex-1 flex-col p-5 md:group-data-[view=list]/v:flex-row md:group-data-[view=list]/v:items-center md:group-data-[view=list]/v:gap-6 group-data-[view=list]/v:py-3 group-data-[view=list]/v:pl-0">
              <div className="min-w-0 flex-1">
                <p className="text-xs font-bold uppercase tracking-wider text-ink-500">
                  Sat 24 Oct
                </p>
                <h2 className="mt-1 truncate font-display text-xl font-bold text-forest-900">
                  <Link href="/events/lagos-product-summit-2026" className="hover:text-brand-600">
                    Lagos Tech Mixer
                  </Link>
                </h2>
                <p className="mt-0.5 truncate text-sm text-ink-500">
                  <i className="fa-regular fa-location-dot mr-1" />
                  Muson Centre
                </p>
              </div>
              <div className="mt-4 grid grid-cols-2 gap-2 md:group-data-[view=list]/v:mt-0 md:group-data-[view=list]/v:w-44">
                <div className="rounded-xl bg-paper px-3 py-2">
                  <b className="block font-display text-lg text-forest-900">
                    280
                  </b>
                  <span className="text-[11px] text-ink-500">
                    attended
                  </span>
                </div>
                <div className="rounded-xl bg-paper px-3 py-2">
                  <b className="block font-display text-lg text-forest-900">
                    74%
                  </b>
                  <span className="text-[11px] text-ink-500">
                    turnout
                  </span>
                </div>
              </div>
              <div className="mt-4 flex items-center justify-between border-t border-dashed border-ink-100 pt-4 md:group-data-[view=list]/v:mt-0 md:group-data-[view=list]/v:border-0 md:group-data-[view=list]/v:pt-0">
                <span className="flex items-center gap-1.5 text-xs text-ink-500">
                  <i className="fa-regular fa-envelope-open-text text-brand-500" />
                  Thank-you sent
                </span>
                <button type="button" className="rounded-full bg-paper px-3.5 py-1.5 text-xs font-semibold text-forest-900 hover:bg-paper-200 md:group-data-[view=list]/v:ml-4">
                  <i className="fa-regular fa-copy mr-1" />
                  Duplicate
                </button>
              </div>
            </div>
          </EventFilterItem>
          {/* card: Awards (past) */}
          <EventFilterItem status="past" className="group/c flex flex-col overflow-hidden rounded-[28px] bg-white ring-1 ring-forest-900/10 transition hover:-translate-y-0.5 hover:shadow-lift group-data-[view=list]/v:flex-row group-data-[view=list]/v:items-center group-data-[view=list]/v:rounded-3xl">
            <Link href="/events/lagos-product-summit-2026" className="relative block h-48 shrink-0 overflow-hidden group-data-[view=list]/v:m-3 group-data-[view=list]/v:h-20 group-data-[view=list]/v:w-20 group-data-[view=list]/v:rounded-2xl sm:group-data-[view=list]/v:w-32">
              <Image src={confettiImg} alt="" className="h-full w-full object-cover transition duration-700 group-hover/c:scale-105" sizes="100vw" />
              <div className="absolute inset-0 bg-gradient-to-t from-forest-950/70 to-transparent group-data-[view=list]/v:hidden" />
              <span className="absolute left-4 top-4 rounded-full bg-ink-100 px-2.5 py-1 text-xs font-bold text-ink-700 group-data-[view=list]/v:hidden">
                Ended
              </span>
              {" "}
              <span className="absolute bottom-4 left-4 rounded-2xl bg-white px-3 py-1.5 text-center leading-none group-data-[view=list]/v:hidden">
                <b className="block font-display text-xl text-forest-900">
                  30
                </b>
                <span className="text-[10px] font-bold uppercase text-ink-500">
                  Sep
                </span>
              </span>
            </Link>
            <div className="flex flex-1 flex-col p-5 md:group-data-[view=list]/v:flex-row md:group-data-[view=list]/v:items-center md:group-data-[view=list]/v:gap-6 group-data-[view=list]/v:py-3 group-data-[view=list]/v:pl-0">
              <div className="min-w-0 flex-1">
                <p className="text-xs font-bold uppercase tracking-wider text-ink-500">
                  Wed 30 Sep
                </p>
                <h2 className="mt-1 truncate font-display text-xl font-bold text-forest-900">
                  <Link href="/events/lagos-product-summit-2026" className="hover:text-brand-600">
                    Community Awards Night
                  </Link>
                </h2>
                <p className="mt-0.5 truncate text-sm text-ink-500">
                  <i className="fa-regular fa-location-dot mr-1" />
                  Eko Hotel
                </p>
              </div>
              <div className="mt-4 grid grid-cols-2 gap-2 md:group-data-[view=list]/v:mt-0 md:group-data-[view=list]/v:w-44">
                <div className="rounded-xl bg-paper px-3 py-2">
                  <b className="block font-display text-lg text-forest-900">
                    520
                  </b>
                  <span className="text-[11px] text-ink-500">
                    attended
                  </span>
                </div>
                <div className="rounded-xl bg-paper px-3 py-2">
                  <b className="block font-display text-lg text-forest-900">
                    81%
                  </b>
                  <span className="text-[11px] text-ink-500">
                    turnout
                  </span>
                </div>
              </div>
              <div className="mt-4 flex items-center justify-between border-t border-dashed border-ink-100 pt-4 md:group-data-[view=list]/v:mt-0 md:group-data-[view=list]/v:border-0 md:group-data-[view=list]/v:pt-0">
                <span className="flex items-center gap-1.5 text-xs text-ink-500">
                  <i className="fa-regular fa-envelope-open-text text-brand-500" />
                  Survey: 4.7 ★
                </span>
                <button type="button" className="rounded-full bg-paper px-3.5 py-1.5 text-xs font-semibold text-forest-900 hover:bg-paper-200 md:group-data-[view=list]/v:ml-4">
                  <i className="fa-regular fa-copy mr-1" />
                  Duplicate
                </button>
              </div>
            </div>
          </EventFilterItem>
          {/* create tile (grid only) */}
          <EventFilterItem href="/events/new" status="all-only" className="group/n flex min-h-[320px] flex-col items-center justify-center rounded-[28px] border-2 border-dashed border-forest-900/15 p-8 text-center transition hover:border-brand-400 hover:bg-white group-data-[view=list]/v:hidden">
            <span className="grid h-16 w-16 place-items-center rounded-full bg-forest-900 text-2xl text-gold-400 transition group-hover/n:scale-110">
              <i className="fa-regular fa-plus" />
            </span>
            <b className="mt-5 font-display text-xl text-forest-900">
              Create an event
            </b>
            <span className="mt-1 max-w-[220px] text-sm text-ink-500">
              Fill it in once and list it on every platform
            </span>
          </EventFilterItem>
        </ChoiceAttr>
        {/* empty state */}
        <ChoiceShow scope="status" values={[]} mode="attr" data-empty="" className="mt-6 rounded-[28px] bg-white p-12 text-center ring-1 ring-forest-900/10">
          <i className="fa-regular fa-calendar-xmark text-4xl text-ink-300" />
          <p className="mt-4 font-display text-xl font-bold text-forest-900">
            Nothing here yet
          </p>
          <p className="mt-1 text-ink-500">
            Events in this group will show up here.
          </p>
        </ChoiceShow>
      </div>
    </main>
    </SearchScope>
    </ChoiceScope>
    </ChoiceScope>
    <Tooltip />
    </>
  );
}
