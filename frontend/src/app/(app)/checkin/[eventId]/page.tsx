import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import hallCrowdImg from "@/assets/images/hall-crowd.jpg";
import peopleP5Img from "@/assets/images/people/p5.jpg";
import peopleP6Img from "@/assets/images/people/p6.jpg";
import { LiveBar, RecentArrivals, ScanButton, ScanCount, ScanPct, ScanResult, ScanRing, ScanScope } from "@/components/app/checkin";
import { Tooltip } from "@/components/ui/Tooltip";

export const metadata: Metadata = {
  title: { absolute: "Check-in · Iventis" },
};

// Demo data: one sample event is prerendered.
export function generateStaticParams() {
  return [{ eventId: "lagos-product-summit-2026" }];
}

export default function CheckinPage() {
  return (
    <>
    <ScanScope>
    <main className="px-4 py-8 sm:px-6 lg:px-8 lg:py-10">
      <div className="mx-auto max-w-[1320px]">
        {/* header */}
        <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="flex items-center gap-2 text-sm font-semibold text-brand-600">
              <span className="iv-ping relative h-2 w-2 rounded-full bg-brand-500" />
              Doors open · event day
            </p>
            <h1 className="mt-1 text-[32px] font-bold leading-tight tracking-tight text-forest-900 sm:text-4xl">
              Check-in
            </h1>
            <label className="mt-2 inline-flex items-center gap-2 text-ink-500">
              <span className="sr-only">
                Event
              </span>
              <select className="rounded-full bg-white py-1.5 pl-3 pr-8 text-sm font-medium text-forest-900 outline-none ring-1 ring-forest-900/10">
                <option>
                  Lagos Product Summit 2026 · Sat 28 Nov
                </option>
                <option>
                  Design Meetup #14 · Fri 20 Nov
                </option>
              </select>
            </label>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2 sm:flex-nowrap">
            <span className="inline-flex items-center gap-2 rounded-full bg-white px-4 py-2.5 text-sm font-medium text-forest-900 ring-1 ring-forest-900/10">
              <i className="fa-regular fa-wifi-slash text-gold-600" />
              Works offline ·{" "}
              <b>
                0
              </b>
              {" "}waiting to sync
            </span>
            <button type="button" className="inline-flex items-center gap-2 rounded-full bg-forest-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-forest-800">
              <i className="fa-regular fa-expand text-gold-400" />
              Door mode
            </button>
          </div>
        </div>
        <div className="mt-8 grid gap-6 xl:grid-cols-[1fr_1.05fr]">
          {/* ============ <Scanner /> ============ */}
          <section className="space-y-4">
            <div className="relative isolate overflow-hidden rounded-[32px] bg-forest-950 p-5 text-white sm:p-6">
              <Image preload src={hallCrowdImg} alt="" className="absolute inset-0 -z-20 h-full w-full object-cover opacity-30 blur-[2px]" sizes="100vw" />
              <div aria-hidden="true" className="absolute inset-0 -z-10 bg-forest-950/60" />
              <div className="flex items-center justify-between text-sm">
                <span className="flex items-center gap-2 rounded-full bg-white/10 px-3 py-1.5 backdrop-blur">
                  <i className="fa-regular fa-camera" />
                  Back camera
                </span>
                <span className="rounded-full bg-white/10 px-3 py-1.5 backdrop-blur">
                  Gate A · Tunde
                </span>
              </div>
              {/* viewfinder */}
              <div className="relative mx-auto my-8 aspect-square w-full max-w-[300px]">
                <span className="absolute left-0 top-0 h-12 w-12 rounded-tl-3xl border-l-4 border-t-4 border-gold-400" />
                {" "}
                <span className="absolute right-0 top-0 h-12 w-12 rounded-tr-3xl border-r-4 border-t-4 border-gold-400" />
                {" "}
                <span className="absolute bottom-0 left-0 h-12 w-12 rounded-bl-3xl border-b-4 border-l-4 border-gold-400" />
                {" "}
                <span className="absolute bottom-0 right-0 h-12 w-12 rounded-br-3xl border-b-4 border-r-4 border-gold-400" />
                {" "}
                <span className="iv-scanline absolute left-[8%] right-[8%] h-0.5 rounded-full bg-brand-300 shadow-[0_0_18px_4px_rgba(111,224,180,.6)]" />
                {" "}
                <i className="fa-regular fa-qrcode absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 text-7xl text-white/15" />
              </div>
              <p className="text-center text-white/70">
                Point at the guest&apos;s QR ticket
              </p>
              <ScanButton />
            </div>
            {/* result card */}
            <ScanResult />
            {/* manual search */}
            <div className="rounded-[24px] bg-white p-5 ring-1 ring-forest-900/10">
              <label htmlFor="find" className="text-sm font-medium text-forest-900">
                No QR code? Find the guest
              </label>
              <div className="mt-2 flex gap-2">
                <div className="relative flex-1">
                  <i className="fa-regular fa-magnifying-glass pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-ink-300" />
                  {" "}
                  <input id="find" placeholder="Name, email or ticket number" className="h-12 w-full rounded-xl border border-ink-100 pl-11 pr-4 text-forest-900 outline-none placeholder:text-ink-300 focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15" />
                </div>
                <button type="button" className="rounded-xl bg-forest-900 px-5 font-semibold text-white hover:bg-forest-800">
                  Find
                </button>
              </div>
              <button type="button" className="mt-3 text-sm font-semibold text-brand-600 hover:text-brand-700">
                <i className="fa-regular fa-user-plus mr-1.5" />
                Register a walk-in
              </button>
            </div>
          </section>
          {/* ============ live stats ============ */}
          <section className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-[auto_1fr]">
              {/* ring */}
              <div className="flex items-center gap-5 rounded-[28px] bg-forest-900 p-6 text-white sm:flex-col sm:justify-center">
                <div className="relative h-36 w-36 shrink-0">
                  <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90" aria-hidden="true">
                    <circle cx="60" cy="60" r="52" fill="none" stroke="rgba(255,255,255,.1)" strokeWidth="10" />
                    {" "}
                    <ScanRing />
                  </svg>
                  <div className="absolute inset-0 grid place-items-center text-center">
                    <div>
                      <ScanPct className="font-display text-3xl font-bold" />
                      <p className="text-[11px] uppercase tracking-wider text-white/50">
                        arrived
                      </p>
                    </div>
                  </div>
                </div>
                <div className="sm:text-center">
                  <p className="font-display text-3xl font-bold">
                    <ScanCount />
                    {" "}
                    <span className="text-lg font-medium text-white/50">
                      / 412
                    </span>
                  </p>
                  <p className="text-sm text-white/55">
                    checked in
                  </p>
                </div>
              </div>
              {/* arrivals chart: single series, title names it */}
              <div className="rounded-[28px] bg-white p-6 ring-1 ring-forest-900/10">
                <h2 className="text-lg font-bold text-forest-900">
                  Arrivals every 15 minutes
                </h2>
                <p className="text-xs text-ink-500">
                  Busiest at 8:45 AM · open more gates around then next time
                </p>
                <div className="mt-6 flex h-36 items-end gap-[2px] sm:gap-1.5" role="img" aria-label="Arrivals per 15 minutes from 8:00 to 9:45, peaking at 74 at 8:45">
                  <button type="button" data-tip="8:00 · 12 guests" className="group flex h-full flex-1 items-end">
                    <span className="w-full rounded-t-[4px] bg-brand-500 transition group-hover:bg-brand-700" style={{ height: "16%" }} />
                  </button>
                  <button type="button" data-tip="8:15 · 31 guests" className="group flex h-full flex-1 items-end">
                    <span className="w-full rounded-t-[4px] bg-brand-500 transition group-hover:bg-brand-700" style={{ height: "42%" }} />
                  </button>
                  <button type="button" data-tip="8:30 · 58 guests" className="group flex h-full flex-1 items-end">
                    <span className="w-full rounded-t-[4px] bg-brand-500 transition group-hover:bg-brand-700" style={{ height: "78%" }} />
                  </button>
                  <button type="button" data-tip="8:45 · 74 guests (peak)" className="group relative flex h-full flex-1 items-end">
                    <span className="absolute -top-6 left-1/2 -translate-x-1/2 rounded-md bg-forest-900 px-1.5 py-0.5 text-[10px] font-bold text-white">
                      74
                    </span>
                    <span className="w-full rounded-t-[4px] bg-brand-500 transition group-hover:bg-brand-700" style={{ height: "100%" }} />
                  </button>
                  <button type="button" data-tip="9:00 · 61 guests" className="group flex h-full flex-1 items-end">
                    <span className="w-full rounded-t-[4px] bg-brand-500 transition group-hover:bg-brand-700" style={{ height: "82%" }} />
                  </button>
                  <button type="button" data-tip="9:15 · 33 guests" className="group flex h-full flex-1 items-end">
                    <span className="w-full rounded-t-[4px] bg-brand-500 transition group-hover:bg-brand-700" style={{ height: "45%" }} />
                  </button>
                  <button type="button" data-tip="9:30 · 14 guests" className="group flex h-full flex-1 items-end">
                    <span className="w-full rounded-t-[4px] bg-brand-500 transition group-hover:bg-brand-700" style={{ height: "19%" }} />
                  </button>
                  <button type="button" data-tip="9:45 · so far" className="group flex h-full flex-1 items-end">
                    <LiveBar />
                  </button>
                </div>
                <div className="mt-2 flex justify-between text-[11px] text-ink-500">
                  <span>
                    8:00
                  </span>
                  <span>
                    8:45
                  </span>
                  <span>
                    Now
                  </span>
                </div>
              </div>
            </div>
            {/* recent arrivals */}
            <div className="rounded-[28px] bg-white p-6 ring-1 ring-forest-900/10">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-bold text-forest-900">
                  Just arrived
                </h2>
                <Link href="/events/lagos-product-summit-2026#guests" className="text-sm font-semibold text-brand-600 hover:text-brand-700">
                  All guests
                </Link>
              </div>
              <RecentArrivals />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              {/* by ticket */}
              <div className="rounded-[28px] bg-white p-6 ring-1 ring-forest-900/10">
                <h2 className="text-lg font-bold text-forest-900">
                  By ticket
                </h2>
                <ul className="mt-4 space-y-3.5 text-sm">
                  <li>
                    <div className="flex justify-between">
                      <span className="text-forest-900">
                        VIP
                      </span>
                      <span className="text-ink-500">
                        <b className="text-forest-900">
                          34
                        </b>
                        {" "}/ 40
                      </span>
                    </div>
                    <div className="mt-1.5 h-2 rounded-full bg-paper">
                      <div className="h-full w-[85%] rounded-full bg-brand-500" />
                    </div>
                  </li>
                  <li>
                    <div className="flex justify-between">
                      <span className="text-forest-900">
                        Standard
                      </span>
                      <span className="text-ink-500">
                        <b className="text-forest-900">
                          172
                        </b>
                        {" "}/ 260
                      </span>
                    </div>
                    <div className="mt-1.5 h-2 rounded-full bg-paper">
                      <div className="h-full w-[66%] rounded-full bg-brand-500" />
                    </div>
                  </li>
                  <li>
                    <div className="flex justify-between">
                      <span className="text-forest-900">
                        Early bird
                      </span>
                      <span className="text-ink-500">
                        <b className="text-forest-900">
                          71
                        </b>
                        {" "}/ 100
                      </span>
                    </div>
                    <div className="mt-1.5 h-2 rounded-full bg-paper">
                      <div className="h-full w-[71%] rounded-full bg-brand-500" />
                    </div>
                  </li>
                  <li>
                    <div className="flex justify-between">
                      <span className="text-forest-900">
                        Speakers &amp; guests
                      </span>
                      <span className="text-ink-500">
                        <b className="text-forest-900">
                          10
                        </b>
                        {" "}/ 12
                      </span>
                    </div>
                    <div className="mt-1.5 h-2 rounded-full bg-paper">
                      <div className="h-full w-[83%] rounded-full bg-brand-500" />
                    </div>
                  </li>
                </ul>
              </div>
              {/* staff */}
              <div className="rounded-[28px] bg-white p-6 ring-1 ring-forest-900/10">
                <h2 className="text-lg font-bold text-forest-900">
                  On the door
                </h2>
                <ul className="mt-4 space-y-3 text-sm">
                  <li className="flex items-center gap-3">
                    <span className="relative">
                      <Image src={peopleP6Img} alt="" className="h-10 w-10 rounded-full object-cover" sizes="40px" />
                      <span className="absolute bottom-0 right-0 h-3 w-3 rounded-full bg-brand-500 ring-2 ring-white" />
                    </span>
                    <span className="flex-1">
                      <b className="block text-forest-900">
                        Tunde B.
                      </b>
                      <span className="text-xs text-ink-500">
                        Gate A · 142 scans
                      </span>
                    </span>
                  </li>
                  <li className="flex items-center gap-3">
                    <span className="relative">
                      <Image src={peopleP5Img} alt="" className="h-10 w-10 rounded-full object-cover" sizes="40px" />
                      <span className="absolute bottom-0 right-0 h-3 w-3 rounded-full bg-brand-500 ring-2 ring-white" />
                    </span>
                    <span className="flex-1">
                      <b className="block text-forest-900">
                        Siobhan K.
                      </b>
                      <span className="text-xs text-ink-500">
                        Gate B · 121 scans
                      </span>
                    </span>
                  </li>
                  <li className="flex items-center gap-3">
                    <span className="relative">
                      <span className="grid h-10 w-10 place-items-center rounded-full bg-paper text-xs font-bold text-ink-500">
                        +
                      </span>
                    </span>
                    <span className="flex-1">
                      <Link href="/settings#team" className="font-semibold text-brand-600">
                        Add door staff
                      </Link>
                    </span>
                  </li>
                </ul>
              </div>
            </div>
          </section>
        </div>
      </div>
    </main>
    </ScanScope>
    <Tooltip />
    </>
  );
}
