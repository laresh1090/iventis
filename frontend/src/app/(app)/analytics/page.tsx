import type { Metadata } from "next";
import Link from "next/link";
import { ChoiceOption, ChoiceScope } from "@/components/ui/choice";
import { Tooltip } from "@/components/ui/Tooltip";

export const metadata: Metadata = {
  title: { absolute: "Analytics · Iventis" },
};

export default function AnalyticsPage() {
  return (
    <>
    <main className="px-4 py-8 sm:px-6 lg:px-8 lg:py-10">
      <div className="mx-auto max-w-[1320px]">
        {/* header + filters in one row */}
        <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <h1 className="text-[32px] font-bold leading-tight tracking-tight text-forest-900 sm:text-4xl">
              Analytics
            </h1>
            <p className="mt-1 text-ink-500">
              How your events perform, across every platform, in one place.
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2 sm:flex-nowrap">
            <select aria-label="Events" className="h-11 rounded-full bg-white px-4 text-sm font-medium text-forest-900 outline-none ring-1 ring-forest-900/10">
              <option>
                All events
              </option>
              <option>
                Lagos Product Summit 2026
              </option>
              <option>
                Design Meetups
              </option>
            </select>
            <ChoiceScope name="range" initial="2">
            <div data-tabs="range" role="tablist" aria-label="Date range" className="inline-flex rounded-full bg-white p-1 text-sm font-semibold ring-1 ring-forest-900/10">
              <ChoiceOption scope="range" value="0" role="tab" className="rounded-full px-3.5 py-2 text-ink-500 transition aria-selected:bg-forest-900 aria-selected:text-white">
                3m
              </ChoiceOption>
              <ChoiceOption scope="range" value="1" role="tab" className="rounded-full px-3.5 py-2 text-ink-500 transition aria-selected:bg-forest-900 aria-selected:text-white">
                6m
              </ChoiceOption>
              <ChoiceOption scope="range" value="2" role="tab" className="rounded-full px-3.5 py-2 text-ink-500 transition aria-selected:bg-forest-900 aria-selected:text-white">
                12m
              </ChoiceOption>
            </div>
            </ChoiceScope>
            <button type="button" className="inline-flex h-11 items-center gap-2 rounded-full bg-forest-900 px-5 text-sm font-semibold text-white hover:bg-forest-800">
              <i className="fa-regular fa-arrow-down-to-line" />
              Export
            </button>
          </div>
        </div>
        {/* KPIs */}
        <dl className="mt-8 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-5">
          <div className="col-span-2 rounded-3xl bg-forest-900 p-5 text-white sm:p-6 lg:col-span-1">
            <dt className="text-sm text-white/60">
              Registrations
            </dt>
            <dd className="mt-3 font-display text-4xl font-bold">
              3,084
            </dd>
            <dd className="mt-1 text-xs text-brand-300">
              <i className="fa-solid fa-arrow-up text-[10px]" />
              {" "}41% vs last year
            </dd>
          </div>
          <div className="rounded-3xl bg-white p-5 ring-1 ring-forest-900/10 sm:p-6">
            <dt className="text-sm text-ink-500">
              Turnout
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
              Ticket revenue
            </dt>
            <dd className="mt-3 font-display text-3xl font-bold text-forest-900 sm:text-4xl">
              ₦18.6m
            </dd>
            <dd className="mt-1 text-xs text-ink-500">
              all platforms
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
              2+ events
            </dd>
          </div>
          <div className="rounded-3xl bg-gold-400 p-5 text-forest-950 sm:p-6">
            <dt className="text-sm text-forest-950/70">
              Hours saved
            </dt>
            <dd className="mt-3 font-display text-3xl font-bold sm:text-4xl">
              64h
            </dd>
            <dd className="mt-1 text-xs text-forest-950/70">
              vs listing by hand
            </dd>
          </div>
        </dl>
        <div className="mt-6 grid gap-6 xl:grid-cols-[1.6fr_1fr]">
          {/* ============ <MonthlyRegistrations /> ============ */}
          <section className="rounded-[28px] bg-white p-6 ring-1 ring-forest-900/10 sm:p-7">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-xl font-bold text-forest-900">
                  Registrations per month
                </h2>
                <p className="text-sm text-ink-500">
                  All events, all platforms · Dec 2025 to Nov 2026
                </p>
              </div>
              <p className="text-right text-xs text-ink-500">
                Nov is month-to-date
              </p>
            </div>
            <div className="relative mt-8">
              <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 flex h-56 flex-col justify-between">
                <div className="flex items-center gap-2">
                  <span className="w-7 text-right text-[11px] text-ink-300">
                    450
                  </span>
                  <span className="h-px flex-1 bg-ink-100" />
                </div>
                <div className="flex items-center gap-2">
                  <span className="w-7 text-right text-[11px] text-ink-300">
                    225
                  </span>
                  <span className="h-px flex-1 bg-ink-100" />
                </div>
                <div className="flex items-center gap-2">
                  <span className="w-7 text-right text-[11px] text-ink-300">
                    0
                  </span>
                  <span className="h-px flex-1 bg-ink-300" />
                </div>
              </div>
              <div className="relative ml-9 flex h-56 items-end gap-[2px] sm:gap-2" role="img" aria-label="Monthly registrations, rising from 96 in January to a peak of 420 in September">
                <button type="button" data-tip="Dec 2025 · 140" className="group flex h-full flex-1 items-end">
                  <span className="w-full rounded-t-[4px] bg-brand-500 transition group-hover:bg-brand-700" style={{ height: "31%" }} />
                </button>
                <button type="button" data-tip="Jan · 96" className="group flex h-full flex-1 items-end">
                  <span className="w-full rounded-t-[4px] bg-brand-500 transition group-hover:bg-brand-700" style={{ height: "21%" }} />
                </button>
                <button type="button" data-tip="Feb · 180" className="group flex h-full flex-1 items-end">
                  <span className="w-full rounded-t-[4px] bg-brand-500 transition group-hover:bg-brand-700" style={{ height: "40%" }} />
                </button>
                <button type="button" data-tip="Mar · 220" className="group flex h-full flex-1 items-end">
                  <span className="w-full rounded-t-[4px] bg-brand-500 transition group-hover:bg-brand-700" style={{ height: "49%" }} />
                </button>
                <button type="button" data-tip="Apr · 205" className="group flex h-full flex-1 items-end">
                  <span className="w-full rounded-t-[4px] bg-brand-500 transition group-hover:bg-brand-700" style={{ height: "46%" }} />
                </button>
                <button type="button" data-tip="May · 260" className="group flex h-full flex-1 items-end">
                  <span className="w-full rounded-t-[4px] bg-brand-500 transition group-hover:bg-brand-700" style={{ height: "58%" }} />
                </button>
                <button type="button" data-tip="Jun · 238" className="group flex h-full flex-1 items-end">
                  <span className="w-full rounded-t-[4px] bg-brand-500 transition group-hover:bg-brand-700" style={{ height: "53%" }} />
                </button>
                <button type="button" data-tip="Jul · 310" className="group flex h-full flex-1 items-end">
                  <span className="w-full rounded-t-[4px] bg-brand-500 transition group-hover:bg-brand-700" style={{ height: "69%" }} />
                </button>
                <button type="button" data-tip="Aug · 290" className="group flex h-full flex-1 items-end">
                  <span className="w-full rounded-t-[4px] bg-brand-500 transition group-hover:bg-brand-700" style={{ height: "64%" }} />
                </button>
                <button type="button" data-tip="Sep · 420 (Awards Night)" className="group relative flex h-full flex-1 items-end">
                  <span className="absolute -top-6 left-1/2 -translate-x-1/2 rounded-md bg-forest-900 px-1.5 py-0.5 text-[10px] font-bold text-white">
                    420
                  </span>
                  <span className="w-full rounded-t-[4px] bg-brand-500 transition group-hover:bg-brand-700" style={{ height: "93%" }} />
                </button>
                <button type="button" data-tip="Oct · 380" className="group flex h-full flex-1 items-end">
                  <span className="w-full rounded-t-[4px] bg-brand-500 transition group-hover:bg-brand-700" style={{ height: "84%" }} />
                </button>
                <button type="button" data-tip="Nov (so far) · 344" className="group flex h-full flex-1 items-end">
                  <span className="w-full rounded-t-[4px] bg-brand-200 transition group-hover:bg-brand-700" style={{ height: "76%" }} />
                </button>
              </div>
              <div className="ml-9 mt-2 grid grid-cols-12 text-center text-[11px] text-ink-500">
                <span>
                  D
                </span>
                <span>
                  J
                </span>
                <span>
                  F
                </span>
                <span>
                  M
                </span>
                <span>
                  A
                </span>
                <span>
                  M
                </span>
                <span>
                  J
                </span>
                <span>
                  J
                </span>
                <span>
                  A
                </span>
                <span>
                  S
                </span>
                <span>
                  O
                </span>
                <span>
                  N
                </span>
              </div>
            </div>
            <details className="mt-4 text-sm">
              <summary className="cursor-pointer font-medium text-brand-600 hover:text-brand-700">
                View as table
              </summary>
              <table className="mt-3 w-full text-left text-xs">
                <thead className="text-ink-500">
                  <tr>
                    <th className="py-1 font-medium">
                      Quarter
                    </th>
                    <th className="py-1 font-medium">
                      Registrations
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ink-100 text-forest-900">
                  <tr>
                    <td className="py-1">
                      Dec – Feb
                    </td>
                    <td>
                      416
                    </td>
                  </tr>
                  <tr>
                    <td className="py-1">
                      Mar – May
                    </td>
                    <td>
                      685
                    </td>
                  </tr>
                  <tr>
                    <td className="py-1">
                      Jun – Aug
                    </td>
                    <td>
                      838
                    </td>
                  </tr>
                  <tr>
                    <td className="py-1">
                      Sep – Nov
                    </td>
                    <td>
                      1,144
                    </td>
                  </tr>
                </tbody>
              </table>
            </details>
          </section>
          {/* ============ <Funnel /> ============ */}
          <section className="rounded-[28px] bg-forest-900 p-6 text-white sm:p-7">
            <h2 className="text-xl font-bold">
              From visit to arrival
            </h2>
            <p className="text-sm text-white/55">
              Your registration pages · last 12 months
            </p>
            <ol className="mt-6 space-y-3">
              <li data-tip="18,400 page visits">
                <div className="flex items-baseline justify-between text-sm">
                  <span>
                    Visited a page
                  </span>
                  <b className="font-display text-xl">
                    18,400
                  </b>
                </div>
                <div className="mt-1.5 h-3 rounded-full bg-white/10">
                  <div className="h-full w-full rounded-full bg-brand-300" />
                </div>
              </li>
              <li className="pl-3 text-xs text-white/50">
                <i className="fa-regular fa-arrow-down mr-1" />
                16% started registering
              </li>
              <li data-tip="2,960 started the form">
                <div className="flex items-baseline justify-between text-sm">
                  <span>
                    Started the form
                  </span>
                  <b className="font-display text-xl">
                    2,960
                  </b>
                </div>
                <div className="mt-1.5 h-3 rounded-full bg-white/10">
                  <div className="h-full w-[16%] rounded-full bg-brand-300" />
                </div>
              </li>
              <li className="pl-3 text-xs text-white/50">
                <i className="fa-regular fa-arrow-down mr-1" />
                72% finished
              </li>
              <li data-tip="2,140 registered">
                <div className="flex items-baseline justify-between text-sm">
                  <span>
                    Registered
                  </span>
                  <b className="font-display text-xl">
                    2,140
                  </b>
                </div>
                <div className="mt-1.5 h-3 rounded-full bg-white/10">
                  <div className="h-full w-[11.6%] rounded-full bg-brand-300" />
                </div>
              </li>
              <li className="pl-3 text-xs text-white/50">
                <i className="fa-regular fa-arrow-down mr-1" />
                74% turned up
              </li>
              <li data-tip="1,584 attended">
                <div className="flex items-baseline justify-between text-sm">
                  <span>
                    Attended
                  </span>
                  <b className="font-display text-xl text-gold-400">
                    1,584
                  </b>
                </div>
                <div className="mt-1.5 h-3 rounded-full bg-white/10">
                  <div className="h-full w-[8.6%] rounded-full bg-gold-400" />
                </div>
              </li>
            </ol>
            <p className="mt-6 rounded-2xl bg-white/[.07] p-4 text-sm text-white/70">
              <i className="fa-solid fa-sparkles mr-1.5 text-gold-400" />
              28% drop off at the form. Removing the “Company” question could lift sign-ups by about 6%.
            </p>
          </section>
        </div>
        <div className="mt-6 grid gap-6 xl:grid-cols-[1fr_1.6fr]">
          {/* ============ <TurnoutByEvent /> ============ */}
          <section className="rounded-[28px] bg-white p-6 ring-1 ring-forest-900/10 sm:p-7">
            <h2 className="text-xl font-bold text-forest-900">
              Turnout by event
            </h2>
            <p className="text-sm text-ink-500">
              Share of registered guests who checked in
            </p>
            <ul className="mt-6 space-y-4 text-sm">
              <li data-tip="Community Awards Night · 520 of 642 came (81%)">
                <div className="flex justify-between">
                  <span className="font-medium text-forest-900">
                    Community Awards Night
                  </span>
                  <b className="text-forest-900">
                    81%
                  </b>
                </div>
                <div className="mt-1.5 h-3 rounded-full bg-paper">
                  <div className="h-full w-[81%] rounded-full bg-brand-500" />
                </div>
              </li>
              <li data-tip="Product Panel (Jul) · 77%">
                <div className="flex justify-between">
                  <span className="font-medium text-forest-900">
                    Product Panel (Jul)
                  </span>
                  <b className="text-forest-900">
                    77%
                  </b>
                </div>
                <div className="mt-1.5 h-3 rounded-full bg-paper">
                  <div className="h-full w-[77%] rounded-full bg-brand-500" />
                </div>
              </li>
              <li data-tip="Lagos Tech Mixer · 280 of 378 came (74%)">
                <div className="flex justify-between">
                  <span className="font-medium text-forest-900">
                    Lagos Tech Mixer
                  </span>
                  <b className="text-forest-900">
                    74%
                  </b>
                </div>
                <div className="mt-1.5 h-3 rounded-full bg-paper">
                  <div className="h-full w-[74%] rounded-full bg-brand-500" />
                </div>
              </li>
              <li data-tip="Design Meetup #13 · 68%">
                <div className="flex justify-between">
                  <span className="font-medium text-forest-900">
                    Design Meetup #13
                  </span>
                  <b className="text-forest-900">
                    68%
                  </b>
                </div>
                <div className="mt-1.5 h-3 rounded-full bg-paper">
                  <div className="h-full w-[68%] rounded-full bg-brand-500" />
                </div>
              </li>
              <li data-tip="Research Workshop (Aug, online) · 62%">
                <div className="flex justify-between">
                  <span className="font-medium text-forest-900">
                    Research Workshop (online)
                  </span>
                  <b className="text-forest-900">
                    62%
                  </b>
                </div>
                <div className="mt-1.5 h-3 rounded-full bg-paper">
                  <div className="h-full w-[62%] rounded-full bg-brand-500" />
                </div>
              </li>
            </ul>
          </section>
          {/* ============ <PlatformTable /> ============ */}
          <section className="rounded-[28px] bg-white p-6 ring-1 ring-forest-900/10 sm:p-7">
            <h2 className="text-xl font-bold text-forest-900">
              Platforms compared
            </h2>
            <p className="text-sm text-ink-500">
              Which platforms bring people who actually show up
            </p>
            <div className="iv-scroll -mx-6 mt-5 overflow-x-auto px-6 sm:-mx-7 sm:px-7">
              <table className="w-full min-w-[560px] text-left text-sm">
                <thead className="text-xs uppercase tracking-wider text-ink-500">
                  <tr className="border-b border-ink-100">
                    <th className="pb-3 font-medium">
                      Platform
                    </th>
                    <th className="pb-3 font-medium">
                      Registrations
                    </th>
                    <th className="pb-3 font-medium">
                      Turnout
                    </th>
                    <th className="pb-3 text-right font-medium">
                      Revenue
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ink-100">
                  <tr>
                    <td className="py-3.5">
                      <span className="flex items-center gap-2.5 font-medium text-forest-900">
                        <span className="grid h-8 w-8 place-items-center rounded-lg bg-brand-500 text-xs text-white">
                          <i className="fa-regular fa-globe" />
                        </span>
                        Your pages
                      </span>
                    </td>
                    <td className="py-3.5">
                      <div className="flex items-center gap-3">
                        <b className="w-12 text-forest-900">
                          1,410
                        </b>
                        <div className="h-2 flex-1 rounded-full bg-paper">
                          <div className="h-full w-full rounded-full bg-brand-500" />
                        </div>
                      </div>
                    </td>
                    <td className="py-3.5 text-forest-900">
                      81%
                    </td>
                    <td className="py-3.5 text-right font-medium text-forest-900">
                      ₦8.1m
                    </td>
                  </tr>
                  <tr>
                    <td className="py-3.5">
                      <span className="flex items-center gap-2.5 font-medium text-forest-900">
                        <span className="grid h-8 w-8 place-items-center rounded-lg bg-[#F05537] text-[10px] font-bold text-white">
                          eb
                        </span>
                        Eventbrite
                      </span>
                    </td>
                    <td className="py-3.5">
                      <div className="flex items-center gap-3">
                        <b className="w-12 text-forest-900">
                          986
                        </b>
                        <div className="h-2 flex-1 rounded-full bg-paper">
                          <div className="h-full w-[70%] rounded-full bg-brand-500" />
                        </div>
                      </div>
                    </td>
                    <td className="py-3.5 text-forest-900">
                      71%
                    </td>
                    <td className="py-3.5 text-right font-medium text-forest-900">
                      ₦6.4m
                    </td>
                  </tr>
                  <tr>
                    <td className="py-3.5">
                      <span className="flex items-center gap-2.5 font-medium text-forest-900">
                        <span className="grid h-8 w-8 place-items-center rounded-lg bg-forest-950 text-[10px] font-bold text-white">
                          lu
                        </span>
                        Luma
                      </span>
                    </td>
                    <td className="py-3.5">
                      <div className="flex items-center gap-3">
                        <b className="w-12 text-forest-900">
                          412
                        </b>
                        <div className="h-2 flex-1 rounded-full bg-paper">
                          <div className="h-full w-[29%] rounded-full bg-brand-500" />
                        </div>
                      </div>
                    </td>
                    <td className="py-3.5 text-forest-900">
                      76%
                    </td>
                    <td className="py-3.5 text-right font-medium text-forest-900">
                      ₦2.2m
                    </td>
                  </tr>
                  <tr>
                    <td className="py-3.5">
                      <span className="flex items-center gap-2.5 font-medium text-forest-900">
                        <span className="grid h-8 w-8 place-items-center rounded-lg bg-[#ED1C40] text-xs text-white">
                          <i className="fa-brands fa-meetup" />
                        </span>
                        Meetup
                      </span>
                    </td>
                    <td className="py-3.5">
                      <div className="flex items-center gap-3">
                        <b className="w-12 text-forest-900">
                          184
                        </b>
                        <div className="h-2 flex-1 rounded-full bg-paper">
                          <div className="h-full w-[13%] rounded-full bg-brand-500" />
                        </div>
                      </div>
                    </td>
                    <td className="py-3.5 text-forest-900">
                      58%{" "}
                      <i className="fa-regular fa-triangle-exclamation ml-1 text-gold-600" aria-label="Below average" />
                    </td>
                    <td className="py-3.5 text-right font-medium text-forest-900">
                      ₦0.9m
                    </td>
                  </tr>
                  <tr>
                    <td className="py-3.5">
                      <span className="flex items-center gap-2.5 font-medium text-forest-900">
                        <span className="grid h-8 w-8 place-items-center rounded-lg bg-[#0A66C2] text-xs text-white">
                          <i className="fa-brands fa-linkedin-in" />
                        </span>
                        LinkedIn
                      </span>
                    </td>
                    <td className="py-3.5">
                      <div className="flex items-center gap-3">
                        <b className="w-12 text-forest-900">
                          92
                        </b>
                        <div className="h-2 flex-1 rounded-full bg-paper">
                          <div className="h-full w-[7%] rounded-full bg-brand-500" />
                        </div>
                      </div>
                    </td>
                    <td className="py-3.5 text-forest-900">
                      69%
                    </td>
                    <td className="py-3.5 text-right font-medium text-forest-900">
                      ₦1.0m
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>
        </div>
        {/* ============ <EmailPerformance /> + insights ============ */}
        <div className="mt-6 grid gap-6 xl:grid-cols-[1.6fr_1fr]">
          <section className="rounded-[28px] bg-white p-6 ring-1 ring-forest-900/10 sm:p-7">
            <h2 className="text-xl font-bold text-forest-900">
              Emails that work
            </h2>
            <p className="text-sm text-ink-500">
              Average across all sequences
            </p>
            <div className="iv-scroll -mx-6 mt-5 overflow-x-auto px-6 sm:-mx-7 sm:px-7">
              <table className="w-full min-w-[520px] text-left text-sm">
                <thead className="text-xs uppercase tracking-wider text-ink-500">
                  <tr className="border-b border-ink-100">
                    <th className="pb-3 font-medium">
                      Email
                    </th>
                    <th className="pb-3 font-medium">
                      Opened
                    </th>
                    <th className="pb-3 font-medium">
                      Clicked
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ink-100 text-forest-900">
                  <tr>
                    <td className="py-3 font-medium">
                      Ticket confirmation
                    </td>
                    <td className="py-3">
                      <div className="flex items-center gap-2">
                        <b className="w-10">
                          84%
                        </b>
                        <div className="h-2 w-28 rounded-full bg-paper">
                          <div className="h-full w-[84%] rounded-full bg-brand-500" />
                        </div>
                      </div>
                    </td>
                    <td className="py-3">
                      38%
                    </td>
                  </tr>
                  <tr>
                    <td className="py-3 font-medium">
                      See you tomorrow
                    </td>
                    <td className="py-3">
                      <div className="flex items-center gap-2">
                        <b className="w-10">
                          76%
                        </b>
                        <div className="h-2 w-28 rounded-full bg-paper">
                          <div className="h-full w-[76%] rounded-full bg-brand-500" />
                        </div>
                      </div>
                    </td>
                    <td className="py-3">
                      44%
                    </td>
                  </tr>
                  <tr>
                    <td className="py-3 font-medium">
                      Meet the speakers
                    </td>
                    <td className="py-3">
                      <div className="flex items-center gap-2">
                        <b className="w-10">
                          64%
                        </b>
                        <div className="h-2 w-28 rounded-full bg-paper">
                          <div className="h-full w-[64%] rounded-full bg-brand-500" />
                        </div>
                      </div>
                    </td>
                    <td className="py-3">
                      19%
                    </td>
                  </tr>
                  <tr>
                    <td className="py-3 font-medium">
                      Thank you + survey
                    </td>
                    <td className="py-3">
                      <div className="flex items-center gap-2">
                        <b className="w-10">
                          61%
                        </b>
                        <div className="h-2 w-28 rounded-full bg-paper">
                          <div className="h-full w-[61%] rounded-full bg-brand-500" />
                        </div>
                      </div>
                    </td>
                    <td className="py-3">
                      27%
                    </td>
                  </tr>
                  <tr>
                    <td className="py-3 font-medium">
                      Sorry we missed you
                    </td>
                    <td className="py-3">
                      <div className="flex items-center gap-2">
                        <b className="w-10">
                          49%
                        </b>
                        <div className="h-2 w-28 rounded-full bg-paper">
                          <div className="h-full w-[49%] rounded-full bg-brand-500" />
                        </div>
                      </div>
                    </td>
                    <td className="py-3">
                      22%
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>
          <section className="space-y-3">
            <h2 className="flex items-center gap-2 text-xl font-bold text-forest-900">
              <i className="fa-solid fa-sparkles text-gold-500" />
              Ivy noticed
            </h2>
            <div className="rounded-[24px] bg-white p-5 ring-1 ring-forest-900/10">
              <p className="font-semibold text-forest-900">
                Meetup guests show up less
              </p>
              <p className="mt-1 text-sm text-ink-500">
                58% turnout vs 74% overall. Try a reminder SMS for Meetup sign-ups.
              </p>
            </div>
            <div className="rounded-[24px] bg-white p-5 ring-1 ring-forest-900/10">
              <p className="font-semibold text-forest-900">
                Tuesdays sell best
              </p>
              <p className="mt-1 text-sm text-ink-500">
                Announcements sent on Tuesday mornings get 31% more sign-ups in 48 hours.
              </p>
            </div>
            <div className="rounded-[24px] bg-gold-100 p-5 ring-1 ring-gold-300">
              <p className="font-semibold text-forest-900">
                1,212 regulars are ready
              </p>
              <p className="mt-1 text-sm text-ink-700">
                Invite them to Afro Nights Live before it goes public.
              </p>
              <Link href="/contacts" className="mt-3 inline-block rounded-full bg-forest-900 px-4 py-2 text-xs font-semibold text-white hover:bg-forest-800">
                Open segment
              </Link>
            </div>
          </section>
        </div>
      </div>
    </main>
    <Tooltip />
    </>
  );
}
