import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import confettiImg from "@/assets/images/confetti.jpg";
import hallCrowdImg from "@/assets/images/hall-crowd.jpg";
import keynoteScreenImg from "@/assets/images/keynote-screen.jpg";
import meetupAudienceImg from "@/assets/images/meetup-audience.jpg";
import peopleP1Img from "@/assets/images/people/p1.jpg";
import peopleP2Img from "@/assets/images/people/p2.jpg";
import peopleP3Img from "@/assets/images/people/p3.jpg";
import peopleP4Img from "@/assets/images/people/p4.jpg";
import peopleP5Img from "@/assets/images/people/p5.jpg";
import peopleP6Img from "@/assets/images/people/p6.jpg";
import { Drawer, DrawerClose, DrawerOpen, DrawerScope, DrawerScrim } from "@/components/ui/drawer";
import { SearchInput, SearchItem, SearchScope } from "@/components/ui/search";
import { BulkBar, BulkClear, BulkCount, SelectAll, SelectionScope, SelectRow } from "@/components/ui/selection";

export const metadata: Metadata = {
  title: { absolute: "Contacts · Iventis" },
};

export default function ContactsPage() {
  return (
    <>
    <DrawerScope>
    <SelectionScope ids={["amara-okafor","daniel-reyes","chloe-martin","marco-bianchi","siobhan-kelly","tunde-bakare","kofi-mensah"]}>
    <SearchScope>
    <main className="px-4 pb-28 pt-8 sm:px-6 lg:px-8 lg:pt-10">
      <div className="mx-auto max-w-[1320px]">
        {/* header */}
        <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="text-[32px] font-bold leading-tight tracking-tight text-forest-900 sm:text-4xl">
              Contacts
            </h1>
            <p className="mt-1 text-ink-500">
              Every guest from every platform, in one list you own. Use it to fill your next event.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="inline-flex items-center gap-2 rounded-full bg-white px-5 py-3 text-sm font-semibold text-forest-900 ring-1 ring-forest-900/10 hover:ring-forest-900/30">
              <i className="fa-regular fa-file-import" />
              Import
            </button>
            <button type="button" className="inline-flex items-center gap-2 rounded-full bg-white px-5 py-3 text-sm font-semibold text-forest-900 ring-1 ring-forest-900/10 hover:ring-forest-900/30">
              <i className="fa-regular fa-user-plus" />
              Add contact
            </button>
            <Link href="/emails" className="inline-flex items-center gap-2 rounded-full bg-gold-400 px-5 py-3 text-sm font-semibold text-forest-950 shadow-gold hover:bg-gold-300">
              <i className="fa-regular fa-paper-plane-top" />
              Invite to an event
            </Link>
          </div>
        </div>
        {/* ============ stats ============ */}
        <dl className="mt-8 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-5">
          <div className="col-span-2 rounded-3xl bg-forest-900 p-5 text-white sm:p-6 lg:col-span-1">
            <dt className="text-sm text-white/60">
              Total contacts
            </dt>
            <dd className="mt-3 font-display text-4xl font-bold">
              3,284
            </dd>
            <dd className="mt-1 text-xs text-brand-300">
              <i className="fa-solid fa-arrow-up text-[10px]" />
              {" "}212 this month
            </dd>
          </div>
          <div className="rounded-3xl bg-white p-5 ring-1 ring-forest-900/10 sm:p-6">
            <dt className="text-sm text-ink-500">
              Came back
            </dt>
            <dd className="mt-3 font-display text-3xl font-bold text-forest-900 sm:text-4xl">
              37%
            </dd>
            <dd className="mt-1 text-xs text-ink-500">
              attended 2+ events
            </dd>
          </div>
          <div className="rounded-3xl bg-white p-5 ring-1 ring-forest-900/10 sm:p-6">
            <dt className="text-sm text-ink-500">
              Avg. turnout
            </dt>
            <dd className="mt-3 font-display text-3xl font-bold text-forest-900 sm:text-4xl">
              74%
            </dd>
            <dd className="mt-1 text-xs text-ink-500">
              registered → came
            </dd>
          </div>
          <div className="rounded-3xl bg-white p-5 ring-1 ring-forest-900/10 sm:p-6">
            <dt className="text-sm text-ink-500">
              Email opens
            </dt>
            <dd className="mt-3 font-display text-3xl font-bold text-forest-900 sm:text-4xl">
              66%
            </dd>
            <dd className="mt-1 text-xs text-ink-500">
              last 90 days
            </dd>
          </div>
          <div className="rounded-3xl bg-white p-5 ring-1 ring-forest-900/10 sm:p-6">
            <dt className="text-sm text-ink-500">
              Unsubscribed
            </dt>
            <dd className="mt-3 font-display text-3xl font-bold text-forest-900 sm:text-4xl">
              1.2%
            </dd>
            <dd className="mt-1 text-xs text-ink-500">
              38 people
            </dd>
          </div>
        </dl>
        {/* ============ <Segments /> ============ */}
        <section className="mt-8">
          <div className="flex items-end justify-between">
            <h2 className="text-xl font-bold text-forest-900">
              Segments
            </h2>
            <button type="button" className="text-sm font-semibold text-brand-600 hover:text-brand-700">
              <i className="fa-regular fa-plus mr-1" />
              New segment
            </button>
          </div>
          <div className="iv-noscroll -mx-4 mt-4 flex snap-x gap-3 overflow-x-auto px-4 pb-2 sm:mx-0 sm:px-0">
            <button type="button" aria-pressed="true" className="w-[230px] shrink-0 snap-start rounded-[24px] bg-forest-900 p-5 text-left text-white">
              <div className="flex -space-x-2">
                <Image src={peopleP1Img} alt="" className="h-8 w-8 rounded-full object-cover ring-2 ring-forest-900" sizes="32px" />
                <Image src={peopleP2Img} alt="" className="h-8 w-8 rounded-full object-cover ring-2 ring-forest-900" sizes="32px" />
                <Image src={peopleP3Img} alt="" className="h-8 w-8 rounded-full object-cover ring-2 ring-forest-900" sizes="32px" />
              </div>
              <p className="mt-4 font-display text-lg font-bold">
                All contacts
              </p>
              <p className="text-sm text-white/55">
                3,284 people
              </p>
            </button>
            <button type="button" className="w-[230px] shrink-0 snap-start rounded-[24px] bg-white p-5 text-left ring-1 ring-forest-900/10 transition hover:ring-forest-900/30">
              <div className="flex -space-x-2">
                <Image src={peopleP4Img} alt="" className="h-8 w-8 rounded-full object-cover ring-2 ring-white" sizes="32px" />
                <Image src={peopleP5Img} alt="" className="h-8 w-8 rounded-full object-cover ring-2 ring-white" sizes="32px" />
                <span className="grid h-8 w-8 place-items-center rounded-full bg-brand-50 text-[10px] font-bold text-brand-700 ring-2 ring-white">
                  +1k
                </span>
              </div>
              <p className="mt-4 font-display text-lg font-bold text-forest-900">
                Regulars
              </p>
              <p className="text-sm text-ink-500">
                Came to 2+ events · 1,212
              </p>
            </button>
            <button type="button" className="w-[230px] shrink-0 snap-start rounded-[24px] bg-white p-5 text-left ring-1 ring-forest-900/10 transition hover:ring-forest-900/30">
              <div className="flex -space-x-2">
                <Image src={peopleP1Img} alt="" className="h-8 w-8 rounded-full object-cover ring-2 ring-white" sizes="32px" />
                <Image src={peopleP4Img} alt="" className="h-8 w-8 rounded-full object-cover ring-2 ring-white" sizes="32px" />
              </div>
              <p className="mt-4 font-display text-lg font-bold text-forest-900">
                VIP buyers
              </p>
              <p className="text-sm text-ink-500">
                Bought a VIP ticket · 186
              </p>
            </button>
            <button type="button" className="w-[230px] shrink-0 snap-start rounded-[24px] bg-white p-5 text-left ring-1 ring-forest-900/10 transition hover:ring-forest-900/30">
              <div className="flex -space-x-2">
                <span className="grid h-8 w-8 place-items-center rounded-full bg-gold-100 text-xs font-bold text-gold-700 ring-2 ring-white">
                  TB
                </span>
                <Image src={peopleP6Img} alt="" className="h-8 w-8 rounded-full object-cover ring-2 ring-white" sizes="32px" />
              </div>
              <p className="mt-4 font-display text-lg font-bold text-forest-900">
                No-shows
              </p>
              <p className="text-sm text-ink-500">
                Registered, didn&apos;t come · 402
              </p>
            </button>
            <button type="button" className="w-[230px] shrink-0 snap-start rounded-[24px] bg-white p-5 text-left ring-1 ring-forest-900/10 transition hover:ring-forest-900/30">
              <div className="flex -space-x-2">
                <span className="grid h-8 w-8 place-items-center rounded-full bg-[#F05537] text-[10px] font-bold text-white ring-2 ring-white">
                  eb
                </span>
              </div>
              <p className="mt-4 font-display text-lg font-bold text-forest-900">
                Found us on Eventbrite
              </p>
              <p className="text-sm text-ink-500">
                First source · 1,038
              </p>
            </button>
            <button type="button" className="w-[230px] shrink-0 snap-start rounded-[24px] bg-white p-5 text-left ring-1 ring-forest-900/10 transition hover:ring-forest-900/30">
              <div className="flex -space-x-2">
                <Image src={peopleP4Img} alt="" className="h-8 w-8 rounded-full object-cover ring-2 ring-white" sizes="32px" />
                <Image src={peopleP2Img} alt="" className="h-8 w-8 rounded-full object-cover ring-2 ring-white" sizes="32px" />
              </div>
              <p className="mt-4 font-display text-lg font-bold text-forest-900">
                Speakers &amp; hosts
              </p>
              <p className="text-sm text-ink-500">
                Tagged speaker · 42
              </p>
            </button>
          </div>
        </section>
        {/* ============ <ContactsTable /> ============ */}
        <section className="mt-6 rounded-[28px] bg-white p-5 ring-1 ring-forest-900/10 sm:p-7">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <label className="relative lg:w-80">
              {" "}
              <span className="sr-only">
                Search contacts
              </span>
              {" "}
              <i className="fa-regular fa-magnifying-glass pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-ink-300" />
              {" "}
              <SearchInput type="search" placeholder="Search name, email or company" className="h-11 w-full rounded-full bg-paper pl-11 pr-4 text-sm text-forest-900 outline-none ring-1 ring-transparent transition placeholder:text-ink-300 focus:bg-white focus:ring-brand-500" />
              {" "}
            </label>
            <div className="flex flex-wrap gap-2 text-sm">
              <select aria-label="Source" className="h-11 rounded-full bg-paper px-4 font-medium text-forest-900 outline-none">
                <option>
                  Any source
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
                <option>
                  Imported
                </option>
              </select>
              <select aria-label="Attended" className="h-11 rounded-full bg-paper px-4 font-medium text-forest-900 outline-none">
                <option>
                  Any event
                </option>
                <option>
                  Lagos Product Summit 2026
                </option>
                <option>
                  Lagos Tech Mixer
                </option>
                <option>
                  Community Awards Night
                </option>
              </select>
              <select aria-label="Sort" className="h-11 rounded-full bg-paper px-4 font-medium text-forest-900 outline-none">
                <option>
                  Most events first
                </option>
                <option>
                  Newest first
                </option>
                <option>
                  Name A–Z
                </option>
              </select>
            </div>
          </div>
          <div className="iv-scroll -mx-5 mt-5 overflow-x-auto px-5 sm:-mx-7 sm:px-7">
            <table className="w-full min-w-[880px] text-left text-sm">
              <thead className="text-xs uppercase tracking-wider text-ink-500">
                <tr className="border-b border-ink-100">
                  <th className="w-10 pb-3">
                    <SelectAll aria-label="Select all" className="h-4 w-4 accent-brand-500" />
                  </th>
                  <th className="pb-3 font-medium">
                    Contact
                  </th>
                  <th className="pb-3 font-medium">
                    Events
                  </th>
                  <th className="pb-3 font-medium">
                    First found via
                  </th>
                  <th className="pb-3 font-medium">
                    Tags
                  </th>
                  <th className="pb-3 font-medium">
                    Opens
                  </th>
                  <th className="pb-3">
                    <span className="sr-only">
                      Open
                    </span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink-100">
                <SearchItem as="tr" className="group hover:bg-paper/60">
                  <td className="py-3">
                    <SelectRow id="amara-okafor" aria-label="Select Amara Okafor" className="h-4 w-4 accent-brand-500" />
                  </td>
                  <td className="py-3">
                    <DrawerOpen target="contact-drawer" className="flex items-center gap-3 text-left">
                      <Image src={peopleP1Img} alt="" className="h-10 w-10 rounded-full object-cover" sizes="40px" />
                      <span>
                        <b className="block text-forest-900 group-hover:text-brand-700">
                          Amara Okafor
                        </b>
                        <span className="text-xs text-ink-500">
                          amara@paystack.com · Paystack
                        </span>
                      </span>
                    </DrawerOpen>
                  </td>
                  <td className="py-3">
                    <div className="flex items-center gap-2">
                      <b className="font-display text-lg text-forest-900">
                        4
                      </b>
                      <span className="flex gap-0.5">
                        <i className="h-2 w-2 rounded-full bg-brand-500" />
                        <i className="h-2 w-2 rounded-full bg-brand-500" />
                        <i className="h-2 w-2 rounded-full bg-brand-500" />
                        <i className="h-2 w-2 rounded-full bg-brand-500" />
                      </span>
                    </div>
                  </td>
                  <td className="py-3">
                    <span className="rounded-md bg-[#F05537]/10 px-2 py-0.5 text-xs font-medium text-[#C2381E]">
                      Eventbrite
                    </span>
                  </td>
                  <td className="py-3">
                    <span className="rounded-full bg-gold-100 px-2 py-0.5 text-xs font-semibold text-gold-700">
                      VIP
                    </span>
                    {" "}
                    <span className="rounded-full bg-paper px-2 py-0.5 text-xs font-medium text-forest-900">
                      fintech
                    </span>
                  </td>
                  <td className="py-3 text-forest-900">
                    92%
                  </td>
                  <td className="py-3 text-right">
                    <DrawerOpen target="contact-drawer" aria-label="Open Amara Okafor" className="grid h-8 w-8 place-items-center rounded-full text-ink-500 hover:bg-white">
                      <i className="fa-regular fa-chevron-right text-xs" />
                    </DrawerOpen>
                  </td>
                </SearchItem>
                <SearchItem as="tr" className="group hover:bg-paper/60">
                  <td className="py-3">
                    <SelectRow id="daniel-reyes" aria-label="Select Daniel Reyes" className="h-4 w-4 accent-brand-500" />
                  </td>
                  <td className="py-3">
                    <DrawerOpen target="contact-drawer" className="flex items-center gap-3 text-left">
                      <Image src={peopleP2Img} alt="" className="h-10 w-10 rounded-full object-cover" sizes="40px" />
                      <span>
                        <b className="block text-forest-900 group-hover:text-brand-700">
                          Daniel Reyes
                        </b>
                        <span className="text-xs text-ink-500">
                          daniel@flutterwave.com · Flutterwave
                        </span>
                      </span>
                    </DrawerOpen>
                  </td>
                  <td className="py-3">
                    <div className="flex items-center gap-2">
                      <b className="font-display text-lg text-forest-900">
                        3
                      </b>
                      <span className="flex gap-0.5">
                        <i className="h-2 w-2 rounded-full bg-brand-500" />
                        <i className="h-2 w-2 rounded-full bg-brand-500" />
                        <i className="h-2 w-2 rounded-full bg-brand-500" />
                      </span>
                    </div>
                  </td>
                  <td className="py-3">
                    <span className="rounded-md bg-brand-50 px-2 py-0.5 text-xs font-medium text-brand-700">
                      Your page
                    </span>
                  </td>
                  <td className="py-3">
                    <span className="rounded-full bg-paper px-2 py-0.5 text-xs font-medium text-forest-900">
                      product
                    </span>
                  </td>
                  <td className="py-3 text-forest-900">
                    78%
                  </td>
                  <td className="py-3 text-right">
                    <DrawerOpen target="contact-drawer" aria-label="Open Daniel Reyes" className="grid h-8 w-8 place-items-center rounded-full text-ink-500 hover:bg-white">
                      <i className="fa-regular fa-chevron-right text-xs" />
                    </DrawerOpen>
                  </td>
                </SearchItem>
                <SearchItem as="tr" className="group hover:bg-paper/60">
                  <td className="py-3">
                    <SelectRow id="chloe-martin" aria-label="Select Chloe Martin" className="h-4 w-4 accent-brand-500" />
                  </td>
                  <td className="py-3">
                    <DrawerOpen target="contact-drawer" className="flex items-center gap-3 text-left">
                      <Image src={peopleP3Img} alt="" className="h-10 w-10 rounded-full object-cover" sizes="40px" />
                      <span>
                        <b className="block text-forest-900 group-hover:text-brand-700">
                          Chloe Martin
                        </b>
                        <span className="text-xs text-ink-500">
                          chloe@studio.ie · Studio Nine
                        </span>
                      </span>
                    </DrawerOpen>
                  </td>
                  <td className="py-3">
                    <div className="flex items-center gap-2">
                      <b className="font-display text-lg text-forest-900">
                        2
                      </b>
                      <span className="flex gap-0.5">
                        <i className="h-2 w-2 rounded-full bg-brand-500" />
                        <i className="h-2 w-2 rounded-full bg-brand-500" />
                      </span>
                    </div>
                  </td>
                  <td className="py-3">
                    <span className="rounded-md bg-ink-100 px-2 py-0.5 text-xs font-medium text-forest-900">
                      Luma
                    </span>
                  </td>
                  <td className="py-3">
                    <span className="rounded-full bg-paper px-2 py-0.5 text-xs font-medium text-forest-900">
                      design
                    </span>
                  </td>
                  <td className="py-3 text-forest-900">
                    64%
                  </td>
                  <td className="py-3 text-right">
                    <DrawerOpen target="contact-drawer" aria-label="Open Chloe Martin" className="grid h-8 w-8 place-items-center rounded-full text-ink-500 hover:bg-white">
                      <i className="fa-regular fa-chevron-right text-xs" />
                    </DrawerOpen>
                  </td>
                </SearchItem>
                <SearchItem as="tr" className="group hover:bg-paper/60">
                  <td className="py-3">
                    <SelectRow id="marco-bianchi" aria-label="Select Marco Bianchi" className="h-4 w-4 accent-brand-500" />
                  </td>
                  <td className="py-3">
                    <DrawerOpen target="contact-drawer" className="flex items-center gap-3 text-left">
                      <Image src={peopleP4Img} alt="" className="h-10 w-10 rounded-full object-cover" sizes="40px" />
                      <span>
                        <b className="block text-forest-900 group-hover:text-brand-700">
                          Marco Bianchi
                        </b>
                        <span className="text-xs text-ink-500">
                          marco@paystack.com · Paystack
                        </span>
                      </span>
                    </DrawerOpen>
                  </td>
                  <td className="py-3">
                    <div className="flex items-center gap-2">
                      <b className="font-display text-lg text-forest-900">
                        5
                      </b>
                      <span className="flex gap-0.5">
                        <i className="h-2 w-2 rounded-full bg-brand-500" />
                        <i className="h-2 w-2 rounded-full bg-brand-500" />
                        <i className="h-2 w-2 rounded-full bg-brand-500" />
                        <i className="h-2 w-2 rounded-full bg-brand-500" />
                        <i className="h-2 w-2 rounded-full bg-brand-500" />
                      </span>
                    </div>
                  </td>
                  <td className="py-3">
                    <span className="rounded-md bg-gold-100 px-2 py-0.5 text-xs font-medium text-gold-700">
                      Added by you
                    </span>
                  </td>
                  <td className="py-3">
                    <span className="rounded-full bg-forest-900 px-2 py-0.5 text-xs font-semibold text-white">
                      speaker
                    </span>
                    {" "}
                    <span className="rounded-full bg-gold-100 px-2 py-0.5 text-xs font-semibold text-gold-700">
                      VIP
                    </span>
                  </td>
                  <td className="py-3 text-forest-900">
                    95%
                  </td>
                  <td className="py-3 text-right">
                    <DrawerOpen target="contact-drawer" aria-label="Open Marco Bianchi" className="grid h-8 w-8 place-items-center rounded-full text-ink-500 hover:bg-white">
                      <i className="fa-regular fa-chevron-right text-xs" />
                    </DrawerOpen>
                  </td>
                </SearchItem>
                <SearchItem as="tr" className="group hover:bg-paper/60">
                  <td className="py-3">
                    <SelectRow id="siobhan-kelly" aria-label="Select Siobhan Kelly" className="h-4 w-4 accent-brand-500" />
                  </td>
                  <td className="py-3">
                    <DrawerOpen target="contact-drawer" className="flex items-center gap-3 text-left">
                      <Image src={peopleP5Img} alt="" className="h-10 w-10 rounded-full object-cover" sizes="40px" />
                      <span>
                        <b className="block text-forest-900 group-hover:text-brand-700">
                          Siobhan Kelly
                        </b>
                        <span className="text-xs text-ink-500">
                          siobhan@company.co
                        </span>
                      </span>
                    </DrawerOpen>
                  </td>
                  <td className="py-3">
                    <div className="flex items-center gap-2">
                      <b className="font-display text-lg text-forest-900">
                        1
                      </b>
                      <span className="flex gap-0.5">
                        <i className="h-2 w-2 rounded-full bg-brand-500" />
                      </span>
                    </div>
                  </td>
                  <td className="py-3">
                    <span className="rounded-md bg-[#0A66C2]/10 px-2 py-0.5 text-xs font-medium text-[#0A66C2]">
                      LinkedIn
                    </span>
                  </td>
                  <td className="py-3 text-xs text-ink-300">
                    No tags
                  </td>
                  <td className="py-3 text-forest-900">
                    50%
                  </td>
                  <td className="py-3 text-right">
                    <DrawerOpen target="contact-drawer" aria-label="Open Siobhan Kelly" className="grid h-8 w-8 place-items-center rounded-full text-ink-500 hover:bg-white">
                      <i className="fa-regular fa-chevron-right text-xs" />
                    </DrawerOpen>
                  </td>
                </SearchItem>
                <SearchItem as="tr" className="group hover:bg-paper/60">
                  <td className="py-3">
                    <SelectRow id="tunde-bakare" aria-label="Select Tunde Bakare" className="h-4 w-4 accent-brand-500" />
                  </td>
                  <td className="py-3">
                    <DrawerOpen target="contact-drawer" className="flex items-center gap-3 text-left">
                      <span className="grid h-10 w-10 place-items-center rounded-full bg-gold-100 text-xs font-bold text-gold-700">
                        TB
                      </span>
                      <span>
                        <b className="block text-forest-900 group-hover:text-brand-700">
                          Tunde Bakare
                        </b>
                        <span className="text-xs text-ink-500">
                          tunde.b@mail.com
                        </span>
                      </span>
                    </DrawerOpen>
                  </td>
                  <td className="py-3">
                    <div className="flex items-center gap-2">
                      <b className="font-display text-lg text-forest-900">
                        2
                      </b>
                      <span className="flex gap-0.5">
                        <i className="h-2 w-2 rounded-full bg-brand-500" />
                        <i className="h-2 w-2 rounded-full bg-ink-100" />
                      </span>
                      <span className="text-[11px] text-ink-500">
                        1 no-show
                      </span>
                    </div>
                  </td>
                  <td className="py-3">
                    <span className="rounded-md bg-[#ED1C40]/10 px-2 py-0.5 text-xs font-medium text-[#B9122F]">
                      Meetup
                    </span>
                  </td>
                  <td className="py-3">
                    <span className="rounded-full bg-paper px-2 py-0.5 text-xs font-medium text-forest-900">
                      door staff
                    </span>
                  </td>
                  <td className="py-3 text-forest-900">
                    41%
                  </td>
                  <td className="py-3 text-right">
                    <DrawerOpen target="contact-drawer" aria-label="Open Tunde Bakare" className="grid h-8 w-8 place-items-center rounded-full text-ink-500 hover:bg-white">
                      <i className="fa-regular fa-chevron-right text-xs" />
                    </DrawerOpen>
                  </td>
                </SearchItem>
                <SearchItem as="tr" className="group hover:bg-paper/60">
                  <td className="py-3">
                    <SelectRow id="kofi-mensah" aria-label="Select Kofi Mensah" className="h-4 w-4 accent-brand-500" />
                  </td>
                  <td className="py-3">
                    <DrawerOpen target="contact-drawer" className="flex items-center gap-3 text-left">
                      <Image src={peopleP6Img} alt="" className="h-10 w-10 rounded-full object-cover" sizes="40px" />
                      <span>
                        <b className="block text-forest-900 group-hover:text-brand-700">
                          Kofi Mensah
                        </b>
                        <span className="text-xs text-ink-500">
                          kofi.m@mail.com
                        </span>
                      </span>
                    </DrawerOpen>
                  </td>
                  <td className="py-3">
                    <div className="flex items-center gap-2">
                      <b className="font-display text-lg text-forest-900">
                        1
                      </b>
                      <span className="flex gap-0.5">
                        <i className="h-2 w-2 rounded-full bg-ink-100" />
                      </span>
                      <span className="text-[11px] text-ink-500">
                        no-show
                      </span>
                    </div>
                  </td>
                  <td className="py-3">
                    <span className="rounded-md bg-[#ED1C40]/10 px-2 py-0.5 text-xs font-medium text-[#B9122F]">
                      Meetup
                    </span>
                  </td>
                  <td className="py-3 text-xs text-ink-300">
                    No tags
                  </td>
                  <td className="py-3 text-ink-500">
                    12% ·{" "}
                    <span className="text-xs">
                      unsubscribed
                    </span>
                  </td>
                  <td className="py-3 text-right">
                    <DrawerOpen target="contact-drawer" aria-label="Open Kofi Mensah" className="grid h-8 w-8 place-items-center rounded-full text-ink-500 hover:bg-white">
                      <i className="fa-regular fa-chevron-right text-xs" />
                    </DrawerOpen>
                  </td>
                </SearchItem>
              </tbody>
            </table>
          </div>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm">
            <span className="text-ink-500">
              Showing 7 of 3,284
            </span>
            <div className="flex gap-1">
              <button type="button" className="grid h-9 w-9 place-items-center rounded-full text-ink-300" aria-label="Previous page" disabled>
                <i className="fa-regular fa-chevron-left text-xs" />
              </button>
              <button type="button" className="h-9 w-9 rounded-full bg-forest-900 text-sm font-semibold text-white">
                1
              </button>
              <button type="button" className="h-9 w-9 rounded-full text-sm font-semibold text-forest-900 hover:bg-paper">
                2
              </button>
              <button type="button" className="h-9 w-9 rounded-full text-sm font-semibold text-forest-900 hover:bg-paper">
                3
              </button>
              <button type="button" className="grid h-9 w-9 place-items-center rounded-full text-forest-900 hover:bg-paper" aria-label="Next page">
                <i className="fa-regular fa-chevron-right text-xs" />
              </button>
            </div>
          </div>
        </section>
      </div>
    </main>
    {/* ============ <BulkBar /> ============ */}
    <BulkBar className="fixed inset-x-4 bottom-5 z-40 mx-auto flex max-w-2xl flex-wrap items-center gap-2 rounded-full bg-forest-900 py-2 pl-5 pr-2 text-sm text-white shadow-poster lg:left-[272px]">
      <b className="mr-auto">
        <BulkCount />
        {" "}selected
      </b>
      <button type="button" className="rounded-full px-3 py-2 font-medium hover:bg-white/10">
        <i className="fa-regular fa-tag mr-1.5" />
        Tag
      </button>
      <button type="button" className="hidden rounded-full px-3 py-2 font-medium hover:bg-white/10 sm:block">
        <i className="fa-regular fa-arrow-down-to-line mr-1.5" />
        Export
      </button>
      <Link href="/emails" className="rounded-full bg-gold-400 px-4 py-2 font-semibold text-forest-950 hover:bg-gold-300">
        <i className="fa-regular fa-paper-plane-top mr-1.5" />
        Invite
      </Link>
      <BulkClear aria-label="Clear selection" className="grid h-9 w-9 place-items-center rounded-full hover:bg-white/10">
        <i className="fa-regular fa-xmark" />
      </BulkClear>
    </BulkBar>
    {/* ============ <ContactDrawer /> ============ */}
    <DrawerScrim className="fixed inset-0 z-[55] hidden bg-forest-950/50 backdrop-blur-sm" />
    <Drawer id="contact-drawer" aria-label="Contact profile" className="fixed inset-y-0 right-0 z-[60] flex w-full max-w-md translate-x-full flex-col overflow-y-auto bg-white shadow-2xl transition-transform duration-300 data-[open=true]:translate-x-0">
      <div className="relative h-36 shrink-0">
        <Image src={keynoteScreenImg} alt="" className="h-full w-full object-cover" sizes="100vw" />
        <div className="absolute inset-0 bg-gradient-to-t from-forest-950/80 to-forest-950/20" />
        <DrawerClose aria-label="Close" className="absolute right-4 top-4 grid h-9 w-9 place-items-center rounded-full bg-white/15 text-white backdrop-blur hover:bg-white/25">
          <i className="fa-regular fa-xmark" />
        </DrawerClose>
      </div>
      <div className="-mt-12 px-6">
        <Image src={peopleP1Img} alt="" className="relative h-24 w-24 rounded-3xl object-cover ring-4 ring-white" sizes="96px" />
        <div className="mt-3 flex items-start justify-between gap-3">
          <div>
            <h2 className="font-display text-2xl font-bold text-forest-900">
              Amara Okafor
            </h2>
            <p className="text-sm text-ink-500">
              Head of Growth, Paystack
            </p>
          </div>
          <span className="rounded-full bg-gold-100 px-2.5 py-1 text-xs font-bold text-gold-700">
            VIP
          </span>
        </div>
        <div className="mt-4 space-y-1.5 text-sm">
          <p className="flex items-center gap-2.5 text-forest-900">
            <i className="fa-regular fa-envelope w-4 text-ink-500" />
            amara@paystack.com
          </p>
          <p className="flex items-center gap-2.5 text-forest-900">
            <i className="fa-regular fa-phone w-4 text-ink-500" />
            +234 803 555 0142
          </p>
          <p className="flex items-center gap-2.5 text-forest-900">
            <i className="fa-regular fa-location-dot w-4 text-ink-500" />
            Lagos, Nigeria
          </p>
        </div>
        <div className="mt-4 flex flex-wrap gap-1.5">
          <span className="rounded-full bg-gold-100 px-2.5 py-1 text-xs font-semibold text-gold-700">
            VIP
          </span>
          <span className="rounded-full bg-paper px-2.5 py-1 text-xs font-medium text-forest-900">
            fintech
          </span>
          <button type="button" className="rounded-full border border-dashed border-ink-300 px-2.5 py-1 text-xs font-medium text-ink-500 hover:text-forest-900">
            <i className="fa-regular fa-plus mr-1" />
            Tag
          </button>
        </div>
        <dl className="mt-6 grid grid-cols-3 gap-2 text-center">
          <div className="rounded-2xl bg-paper py-3">
            <dd className="font-display text-2xl font-bold text-forest-900">
              4
            </dd>
            <dt className="text-[11px] text-ink-500">
              events
            </dt>
          </div>
          <div className="rounded-2xl bg-paper py-3">
            <dd className="font-display text-2xl font-bold text-forest-900">
              100%
            </dd>
            <dt className="text-[11px] text-ink-500">
              turnout
            </dt>
          </div>
          <div className="rounded-2xl bg-paper py-3">
            <dd className="font-display text-2xl font-bold text-forest-900">
              92%
            </dd>
            <dt className="text-[11px] text-ink-500">
              opens
            </dt>
          </div>
        </dl>
        <h3 className="mt-7 font-display text-lg font-bold text-forest-900">
          Event history
        </h3>
        <ol className="mt-3 space-y-3">
          <li className="flex items-center gap-3">
            <Image src={keynoteScreenImg} alt="" className="h-12 w-12 rounded-xl object-cover" sizes="48px" />
            <div className="min-w-0 flex-1">
              <b className="block truncate text-sm text-forest-900">
                Lagos Product Summit 2026
              </b>
              <span className="text-xs text-ink-500">
                28 Nov · VIP · via Eventbrite
              </span>
            </div>
            <span className="rounded-full bg-brand-50 px-2 py-0.5 text-[11px] font-semibold text-brand-700">
              Registered
            </span>
          </li>
          <li className="flex items-center gap-3">
            <Image src={hallCrowdImg} alt="" className="h-12 w-12 rounded-xl object-cover" sizes="48px" />
            <div className="min-w-0 flex-1">
              <b className="block truncate text-sm text-forest-900">
                Lagos Tech Mixer
              </b>
              <span className="text-xs text-ink-500">
                24 Oct · Standard · via your page
              </span>
            </div>
            <span className="rounded-full bg-forest-900 px-2 py-0.5 text-[11px] font-semibold text-white">
              Attended
            </span>
          </li>
          <li className="flex items-center gap-3">
            <Image src={confettiImg} alt="" className="h-12 w-12 rounded-xl object-cover" sizes="48px" />
            <div className="min-w-0 flex-1">
              <b className="block truncate text-sm text-forest-900">
                Community Awards Night
              </b>
              <span className="text-xs text-ink-500">
                30 Sep · VIP · via Eventbrite
              </span>
            </div>
            <span className="rounded-full bg-forest-900 px-2 py-0.5 text-[11px] font-semibold text-white">
              Attended
            </span>
          </li>
          <li className="flex items-center gap-3">
            <Image src={meetupAudienceImg} alt="" className="h-12 w-12 rounded-xl object-cover" sizes="48px" />
            <div className="min-w-0 flex-1">
              <b className="block truncate text-sm text-forest-900">
                Design Meetup #12
              </b>
              <span className="text-xs text-ink-500">
                18 Jul · Free · via Eventbrite
              </span>
            </div>
            <span className="rounded-full bg-forest-900 px-2 py-0.5 text-[11px] font-semibold text-white">
              Attended
            </span>
          </li>
        </ol>
        <h3 className="mt-7 font-display text-lg font-bold text-forest-900">
          Notes
        </h3>
        <textarea rows={3} aria-label="Notes" placeholder="Add a private note…" className="mt-2 w-full resize-none rounded-xl border border-ink-100 px-3.5 py-3 text-sm text-forest-900 outline-none focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15" defaultValue="Happy to speak at a future summit. Prefers WhatsApp." />
      </div>
      <div className="sticky bottom-0 mt-auto flex gap-2 border-t border-ink-100 bg-white p-4">
        <button type="button" className="flex-1 rounded-full py-3 text-sm font-semibold text-forest-900 ring-1 ring-forest-900/15 hover:ring-forest-900/40">
          <i className="fa-regular fa-envelope mr-1.5" />
          Email
        </button>
        <Link href="/emails" className="flex-1 rounded-full bg-forest-900 py-3 text-center text-sm font-semibold text-white hover:bg-forest-800">
          <i className="fa-regular fa-paper-plane-top mr-1.5 text-gold-400" />
          Invite to event
        </Link>
      </div>
    </Drawer>
    </SearchScope>
    </SelectionScope>
    </DrawerScope>
    </>
  );
}
