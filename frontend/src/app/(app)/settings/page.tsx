import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import confettiImg from "@/assets/images/confetti.jpg";
import peopleP1Img from "@/assets/images/people/p1.jpg";
import peopleP2Img from "@/assets/images/people/p2.jpg";
import peopleP3Img from "@/assets/images/people/p3.jpg";
import peopleP6Img from "@/assets/images/people/p6.jpg";
import { Toast, ToastButton, ToastForm } from "@/components/ui/toast";

export const metadata: Metadata = {
  title: { absolute: "Settings · Iventis" },
};

export default function SettingsPage() {
  return (
    <>
    <main className="px-4 py-8 sm:px-6 lg:px-8 lg:py-10">
      <div className="mx-auto max-w-[1180px]">
        <h1 className="text-[32px] font-bold leading-tight tracking-tight text-forest-900 sm:text-4xl">
          Settings
        </h1>
        <p className="mt-1 text-ink-500">
          Your workspace, team, plan and preferences.
        </p>
        <div className="mt-8 grid gap-6 lg:grid-cols-[220px_1fr]">
          {/* sub nav */}
          <nav aria-label="Settings sections" className="iv-noscroll -mx-4 flex gap-1 overflow-x-auto px-4 text-sm font-medium lg:sticky lg:top-24 lg:mx-0 lg:flex-col lg:self-start lg:px-0">
            <a href="#workspace" className="flex shrink-0 items-center gap-3 rounded-xl px-3 py-2.5 text-ink-500 hover:bg-white hover:text-forest-900">
              <i className="fa-regular fa-building w-4" />
              Workspace
            </a>
            <a href="#team" className="flex shrink-0 items-center gap-3 rounded-xl px-3 py-2.5 text-ink-500 hover:bg-white hover:text-forest-900">
              <i className="fa-regular fa-users w-4" />
              Team &amp; roles
            </a>
            <a href="#billing" className="flex shrink-0 items-center gap-3 rounded-xl px-3 py-2.5 text-ink-500 hover:bg-white hover:text-forest-900">
              <i className="fa-regular fa-credit-card w-4" />
              Plan &amp; billing
            </a>
            <a href="#notifications" className="flex shrink-0 items-center gap-3 rounded-xl px-3 py-2.5 text-ink-500 hover:bg-white hover:text-forest-900">
              <i className="fa-regular fa-bell w-4" />
              Notifications
            </a>
            <a href="#integrations" className="flex shrink-0 items-center gap-3 rounded-xl px-3 py-2.5 text-ink-500 hover:bg-white hover:text-forest-900">
              <i className="fa-regular fa-plug w-4" />
              Payments &amp; tools
            </a>
            <a href="#data" className="flex shrink-0 items-center gap-3 rounded-xl px-3 py-2.5 text-ink-500 hover:bg-white hover:text-forest-900">
              <i className="fa-regular fa-shield-check w-4" />
              Data &amp; privacy
            </a>
          </nav>
          <div className="min-w-0 space-y-6">
            {/* ============ Workspace ============ */}
            <section id="workspace" className="scroll-mt-28 rounded-[28px] bg-white p-6 ring-1 ring-forest-900/10 sm:p-8">
              <h2 className="text-xl font-bold text-forest-900">
                Workspace
              </h2>
              <div className="mt-6 flex flex-wrap items-center gap-5">
                <span className="grid h-20 w-20 place-items-center rounded-3xl bg-brand-500 font-display text-2xl font-bold text-white">
                  LF
                </span>
                <div className="flex gap-2">
                  <label className="cursor-pointer rounded-full bg-paper px-4 py-2 text-sm font-semibold text-forest-900 hover:bg-paper-200">
                    Upload logo
                    <input type="file" accept="image/*" className="sr-only" />
                  </label>
                  <button type="button" className="rounded-full px-4 py-2 text-sm font-medium text-ink-500 hover:text-forest-900">
                    Remove
                  </button>
                </div>
              </div>
              <div className="mt-6 grid gap-5 md:grid-cols-2">
                <div>
                  <label htmlFor="ws" className="mb-1.5 block text-sm font-medium text-forest-900">
                    Organiser name
                  </label>
                  <input id="ws" defaultValue="Lagos Founders Meetup" className="h-11 w-full rounded-xl border border-ink-100 px-3.5 text-sm text-forest-900 outline-none focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15" />
                </div>
                <div>
                  <label htmlFor="tz" className="mb-1.5 block text-sm font-medium text-forest-900">
                    Default time zone
                  </label>
                  <select id="tz" className="h-11 w-full rounded-xl border border-ink-100 bg-white px-3.5 text-sm text-forest-900 outline-none focus:border-brand-500">
                    <option>
                      (GMT+1) West Africa Time · Lagos
                    </option>
                    <option>
                      (GMT+0) London
                    </option>
                  </select>
                </div>
                <div>
                  <label htmlFor="cur" className="mb-1.5 block text-sm font-medium text-forest-900">
                    Default currency
                  </label>
                  <select id="cur" className="h-11 w-full rounded-xl border border-ink-100 bg-white px-3.5 text-sm text-forest-900 outline-none focus:border-brand-500">
                    <option>
                      NGN · Nigerian naira
                    </option>
                    <option>
                      USD · US dollar
                    </option>
                    <option>
                      GBP · British pound
                    </option>
                  </select>
                </div>
                <div>
                  <label htmlFor="from" className="mb-1.5 block text-sm font-medium text-forest-900">
                    Emails come from
                  </label>
                  <input id="from" defaultValue="hello@lagosfounders.com" className="h-11 w-full rounded-xl border border-ink-100 px-3.5 text-sm text-forest-900 outline-none focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15" />
                  <p className="mt-1.5 flex items-center gap-1.5 text-xs text-brand-600">
                    <i className="fa-solid fa-circle-check" />
                    Domain verified, emails land in inboxes
                  </p>
                </div>
              </div>
              <div className="mt-6 flex justify-end">
                <ToastButton message="Workspace saved" className="rounded-full bg-forest-900 px-6 py-2.5 text-sm font-semibold text-white hover:bg-forest-800">
                  Save changes
                </ToastButton>
              </div>
            </section>
            {/* ============ Team ============ */}
            <section id="team" className="scroll-mt-28 rounded-[28px] bg-white p-6 ring-1 ring-forest-900/10 sm:p-8">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h2 className="text-xl font-bold text-forest-900">
                    Team &amp; roles
                  </h2>
                  <p className="text-sm text-ink-500">
                    5 of 10 seats used
                  </p>
                </div>
              </div>
              <ToastForm message="Invite sent" className="mt-5 flex flex-col gap-2 sm:flex-row">
                <input type="email" required placeholder="name@email.com" aria-label="Email to invite" className="h-11 min-w-0 flex-1 rounded-xl border border-ink-100 px-3.5 text-sm text-forest-900 outline-none placeholder:text-ink-300 focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15" />
                <select aria-label="Role" className="h-11 rounded-xl border border-ink-100 bg-white px-3 text-sm text-forest-900 outline-none focus:border-brand-500">
                  <option>
                    Editor
                  </option>
                  <option>
                    Organiser
                  </option>
                  <option>
                    Door staff
                  </option>
                </select>
                <button className="h-11 rounded-xl bg-gold-400 px-5 text-sm font-semibold text-forest-950 hover:bg-gold-300">
                  <i className="fa-regular fa-paper-plane-top mr-1.5" />
                  Invite
                </button>
              </ToastForm>
              <ul className="mt-5 divide-y divide-ink-100">
                <li className="flex flex-wrap items-center gap-3 py-3.5">
                  <Image src={peopleP1Img} alt="" className="h-10 w-10 rounded-full object-cover" sizes="40px" />
                  <div className="min-w-0 flex-1">
                    <b className="block text-forest-900">
                      Amara Okafor{" "}
                      <span className="text-xs font-normal text-ink-500">
                        (you)
                      </span>
                    </b>
                    <span className="text-xs text-ink-500">
                      amara@lagosfounders.com
                    </span>
                  </div>
                  <span className="rounded-full bg-forest-900 px-3 py-1 text-xs font-semibold text-white">
                    Owner
                  </span>
                </li>
                <li className="flex flex-wrap items-center gap-3 py-3.5">
                  <Image src={peopleP2Img} alt="" className="h-10 w-10 rounded-full object-cover" sizes="40px" />
                  <div className="min-w-0 flex-1">
                    <b className="block text-forest-900">
                      Daniel Reyes
                    </b>
                    <span className="text-xs text-ink-500">
                      daniel@lagosfounders.com
                    </span>
                  </div>
                  <select aria-label="Role for Daniel" className="h-9 rounded-lg border border-ink-100 bg-white px-2 text-sm text-forest-900">
                    <option>
                      Organiser
                    </option>
                    <option>
                      Editor
                    </option>
                    <option>
                      Door staff
                    </option>
                  </select>
                </li>
                <li className="flex flex-wrap items-center gap-3 py-3.5">
                  <Image src={peopleP3Img} alt="" className="h-10 w-10 rounded-full object-cover" sizes="40px" />
                  <div className="min-w-0 flex-1">
                    <b className="block text-forest-900">
                      Chloe Martin
                    </b>
                    <span className="text-xs text-ink-500">
                      chloe@studio.ie
                    </span>
                  </div>
                  <select aria-label="Role for Chloe" className="h-9 rounded-lg border border-ink-100 bg-white px-2 text-sm text-forest-900">
                    <option>
                      Editor
                    </option>
                    <option>
                      Organiser
                    </option>
                    <option>
                      Door staff
                    </option>
                  </select>
                </li>
                <li className="flex flex-wrap items-center gap-3 py-3.5">
                  <Image src={peopleP6Img} alt="" className="h-10 w-10 rounded-full object-cover" sizes="40px" />
                  <div className="min-w-0 flex-1">
                    <b className="block text-forest-900">
                      Tunde Bakare
                    </b>
                    <span className="text-xs text-ink-500">
                      Check-in app only
                    </span>
                  </div>
                  <select aria-label="Role for Tunde" className="h-9 rounded-lg border border-ink-100 bg-white px-2 text-sm text-forest-900">
                    <option>
                      Door staff
                    </option>
                    <option>
                      Editor
                    </option>
                    <option>
                      Organiser
                    </option>
                  </select>
                </li>
                <li className="flex flex-wrap items-center gap-3 py-3.5">
                  <span className="grid h-10 w-10 place-items-center rounded-full bg-paper text-ink-500">
                    <i className="fa-regular fa-envelope" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <b className="block text-forest-900">
                      siobhan@company.co
                    </b>
                    <span className="text-xs text-ink-500">
                      Invited 2 days ago
                    </span>
                  </div>
                  <span className="rounded-full bg-gold-100 px-3 py-1 text-xs font-semibold text-gold-700">
                    Pending
                  </span>
                  <ToastButton message="Invite re-sent" className="text-sm font-semibold text-brand-600 hover:text-brand-700">
                    Resend
                  </ToastButton>
                </li>
              </ul>
            </section>
            {/* ============ Billing ============ */}
            <section id="billing" className="scroll-mt-28 grid gap-6 lg:grid-cols-[1fr_1.2fr]">
              <div className="relative isolate overflow-hidden rounded-[28px] bg-forest-900 p-6 text-white sm:p-8">
                <Image src={confettiImg} alt="" className="absolute inset-0 -z-20 h-full w-full object-cover opacity-25" sizes="100vw" />
                <div aria-hidden="true" className="absolute inset-0 -z-10 bg-gradient-to-t from-forest-950 to-forest-900/70" />
                <span className="rounded-full bg-gold-400 px-3 py-1 text-xs font-bold uppercase text-forest-950">
                  VIP pass
                </span>
                <p className="mt-5 font-display text-3xl font-bold">
                  Organiser
                </p>
                <p className="mt-1 text-white/60">
                  <b className="font-display text-2xl text-white">
                    $29
                  </b>
                  {" "}/ month · renews 1 Dec
                </p>
                <ul className="mt-6 space-y-2 text-sm text-white/80">
                  <li>
                    <i className="fa-solid fa-circle-check mr-2 text-gold-400" />
                    Unlimited events
                  </li>
                  <li>
                    <i className="fa-solid fa-circle-check mr-2 text-gold-400" />
                    Every platform
                  </li>
                  <li>
                    <i className="fa-solid fa-circle-check mr-2 text-gold-400" />
                    Custom domain
                  </li>
                </ul>
                <div className="mt-7 flex flex-wrap gap-2">
                  <Link href="/#pricing" className="rounded-full bg-white px-5 py-2.5 text-sm font-semibold text-forest-950 hover:bg-gold-300">
                    Change plan
                  </Link>
                  <button type="button" className="rounded-full px-4 py-2.5 text-sm font-medium ring-1 ring-white/30 hover:bg-white/10">
                    Switch to yearly · save 2 months
                  </button>
                </div>
              </div>
              <div className="rounded-[28px] bg-white p-6 ring-1 ring-forest-900/10 sm:p-8">
                <h2 className="text-xl font-bold text-forest-900">
                  This month&apos;s usage
                </h2>
                <ul className="mt-5 space-y-5 text-sm">
                  <li>
                    <div className="flex justify-between">
                      <span className="text-forest-900">
                        Contacts
                      </span>
                      <span className="text-ink-500">
                        <b className="text-forest-900">
                          3,284
                        </b>
                        {" "}/ 10,000
                      </span>
                    </div>
                    <div className="mt-1.5 h-2.5 rounded-full bg-paper">
                      <div className="h-full w-[33%] rounded-full bg-brand-500" />
                    </div>
                  </li>
                  <li>
                    <div className="flex justify-between">
                      <span className="text-forest-900">
                        Emails sent
                      </span>
                      <span className="text-ink-500">
                        <b className="text-forest-900">
                          6,120
                        </b>
                        {" "}/ 25,000
                      </span>
                    </div>
                    <div className="mt-1.5 h-2.5 rounded-full bg-paper">
                      <div className="h-full w-[24%] rounded-full bg-brand-500" />
                    </div>
                  </li>
                  <li>
                    <div className="flex justify-between">
                      <span className="text-forest-900">
                        Team seats
                      </span>
                      <span className="text-ink-500">
                        <b className="text-forest-900">
                          5
                        </b>
                        {" "}/ 10
                      </span>
                    </div>
                    <div className="mt-1.5 h-2.5 rounded-full bg-paper">
                      <div className="h-full w-1/2 rounded-full bg-brand-500" />
                    </div>
                  </li>
                </ul>
                <div className="mt-7 flex items-center gap-3 rounded-2xl bg-paper p-4">
                  <span className="grid h-10 w-14 place-items-center rounded-lg bg-white text-xl text-[#1A1F71] ring-1 ring-ink-100">
                    <i className="fa-brands fa-cc-visa" />
                  </span>
                  <span className="flex-1 text-sm">
                    <b className="block text-forest-900">
                      Visa ending 4242
                    </b>
                    <span className="text-ink-500">
                      Expires 08/28
                    </span>
                  </span>
                  <button type="button" className="text-sm font-semibold text-brand-600 hover:text-brand-700">
                    Update
                  </button>
                </div>
                <p className="mt-6 text-sm font-medium text-forest-900">
                  Invoices
                </p>
                <ul className="mt-2 divide-y divide-ink-100 text-sm">
                  <li className="flex items-center justify-between py-2.5">
                    <span className="text-forest-900">
                      1 Nov 2026
                    </span>
                    <span className="text-ink-500">
                      $29.00
                    </span>
                    <a href="#" className="font-semibold text-brand-600">
                      <i className="fa-regular fa-arrow-down-to-line mr-1" />
                      PDF
                    </a>
                  </li>
                  <li className="flex items-center justify-between py-2.5">
                    <span className="text-forest-900">
                      1 Oct 2026
                    </span>
                    <span className="text-ink-500">
                      $29.00
                    </span>
                    <a href="#" className="font-semibold text-brand-600">
                      <i className="fa-regular fa-arrow-down-to-line mr-1" />
                      PDF
                    </a>
                  </li>
                </ul>
              </div>
            </section>
            {/* ============ Notifications ============ */}
            <section id="notifications" className="scroll-mt-28 rounded-[28px] bg-white p-6 ring-1 ring-forest-900/10 sm:p-8">
              <h2 className="text-xl font-bold text-forest-900">
                Notifications
              </h2>
              <p className="text-sm text-ink-500">
                What we tell you about, and how.
              </p>
              <div className="iv-scroll mt-5 overflow-x-auto">
                <table className="w-full min-w-[480px] text-left text-sm">
                  <thead className="text-xs uppercase tracking-wider text-ink-500">
                    <tr className="border-b border-ink-100">
                      <th className="pb-3 font-medium">
                        When
                      </th>
                      <th className="pb-3 text-center font-medium">
                        Email
                      </th>
                      <th className="pb-3 text-center font-medium">
                        WhatsApp
                      </th>
                      <th className="pb-3 text-center font-medium">
                        In app
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-ink-100 text-forest-900">
                    <tr>
                      <td className="py-3.5">
                        A sync needs my decision
                      </td>
                      <td className="text-center">
                        <input type="checkbox" defaultChecked aria-label="Email" className="h-4 w-4 accent-brand-500" />
                      </td>
                      <td className="text-center">
                        <input type="checkbox" defaultChecked aria-label="WhatsApp" className="h-4 w-4 accent-brand-500" />
                      </td>
                      <td className="text-center">
                        <input type="checkbox" defaultChecked aria-label="In app" className="h-4 w-4 accent-brand-500" />
                      </td>
                    </tr>
                    <tr>
                      <td className="py-3.5">
                        Daily registrations summary
                      </td>
                      <td className="text-center">
                        <input type="checkbox" defaultChecked aria-label="Email" className="h-4 w-4 accent-brand-500" />
                      </td>
                      <td className="text-center">
                        <input type="checkbox" aria-label="WhatsApp" className="h-4 w-4 accent-brand-500" />
                      </td>
                      <td className="text-center">
                        <input type="checkbox" defaultChecked aria-label="In app" className="h-4 w-4 accent-brand-500" />
                      </td>
                    </tr>
                    <tr>
                      <td className="py-3.5">
                        An event sells out
                      </td>
                      <td className="text-center">
                        <input type="checkbox" defaultChecked aria-label="Email" className="h-4 w-4 accent-brand-500" />
                      </td>
                      <td className="text-center">
                        <input type="checkbox" defaultChecked aria-label="WhatsApp" className="h-4 w-4 accent-brand-500" />
                      </td>
                      <td className="text-center">
                        <input type="checkbox" defaultChecked aria-label="In app" className="h-4 w-4 accent-brand-500" />
                      </td>
                    </tr>
                    <tr>
                      <td className="py-3.5">
                        A teammate joins
                      </td>
                      <td className="text-center">
                        <input type="checkbox" aria-label="Email" className="h-4 w-4 accent-brand-500" />
                      </td>
                      <td className="text-center">
                        <input type="checkbox" aria-label="WhatsApp" className="h-4 w-4 accent-brand-500" />
                      </td>
                      <td className="text-center">
                        <input type="checkbox" defaultChecked aria-label="In app" className="h-4 w-4 accent-brand-500" />
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </section>
            {/* ============ Integrations ============ */}
            <section id="integrations" className="scroll-mt-28 rounded-[28px] bg-white p-6 ring-1 ring-forest-900/10 sm:p-8">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h2 className="text-xl font-bold text-forest-900">
                    Payments &amp; tools
                  </h2>
                  <p className="text-sm text-ink-500">
                    Event platforms live in{" "}
                    <Link href="/sync" className="font-semibold text-brand-600">
                      Platform sync
                    </Link>
                    .
                  </p>
                </div>
              </div>
              <div className="mt-5 grid gap-3 sm:grid-cols-2">
                <div className="flex items-center gap-3 rounded-2xl p-4 ring-1 ring-forest-900/10">
                  <span className="grid h-11 w-11 place-items-center rounded-xl bg-[#0BA4DB] font-bold text-white">
                    P
                  </span>
                  <span className="flex-1">
                    <b className="block text-forest-900">
                      Paystack
                    </b>
                    <span className="text-xs text-ink-500">
                      Ticket payouts · NGN
                    </span>
                  </span>
                  <span className="rounded-full bg-brand-50 px-2.5 py-1 text-xs font-semibold text-brand-700">
                    Connected
                  </span>
                </div>
                <div className="flex items-center gap-3 rounded-2xl p-4 ring-1 ring-forest-900/10">
                  <span className="grid h-11 w-11 place-items-center rounded-xl bg-[#635BFF] text-xl text-white">
                    <i className="fa-brands fa-stripe-s" />
                  </span>
                  <span className="flex-1">
                    <b className="block text-forest-900">
                      Stripe
                    </b>
                    <span className="text-xs text-ink-500">
                      International cards
                    </span>
                  </span>
                  <button type="button" className="rounded-full bg-forest-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-forest-800">
                    Connect
                  </button>
                </div>
                <div className="flex items-center gap-3 rounded-2xl p-4 ring-1 ring-forest-900/10">
                  <span className="grid h-11 w-11 place-items-center rounded-xl bg-white text-xl text-[#4285F4] ring-1 ring-ink-100">
                    <i className="fa-brands fa-google" />
                  </span>
                  <span className="flex-1">
                    <b className="block text-forest-900">
                      Google Calendar
                    </b>
                    <span className="text-xs text-ink-500">
                      Add events to team calendars
                    </span>
                  </span>
                  <span className="rounded-full bg-brand-50 px-2.5 py-1 text-xs font-semibold text-brand-700">
                    Connected
                  </span>
                </div>
                <div className="flex items-center gap-3 rounded-2xl p-4 ring-1 ring-forest-900/10">
                  <span className="grid h-11 w-11 place-items-center rounded-xl bg-[#25D366] text-xl text-white">
                    <i className="fa-brands fa-whatsapp" />
                  </span>
                  <span className="flex-1">
                    <b className="block text-forest-900">
                      WhatsApp
                    </b>
                    <span className="text-xs text-ink-500">
                      Reminders to guests
                    </span>
                  </span>
                  <button type="button" className="rounded-full bg-forest-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-forest-800">
                    Connect
                  </button>
                </div>
              </div>
            </section>
            {/* ============ Data ============ */}
            <section id="data" className="scroll-mt-28 rounded-[28px] bg-white p-6 ring-1 ring-forest-900/10 sm:p-8">
              <h2 className="text-xl font-bold text-forest-900">
                Data &amp; privacy
              </h2>
              <div className="mt-5 flex flex-wrap items-center gap-4 rounded-2xl bg-paper p-5">
                <i className="fa-regular fa-file-export text-2xl text-brand-600" />
                <div className="min-w-0 flex-1">
                  <b className="block text-forest-900">
                    Export everything
                  </b>
                  <span className="text-sm text-ink-500">
                    Events, guests, contacts and emails as CSV files. Your data is yours.
                  </span>
                </div>
                <ToastButton message="Export started, we will email you a link" className="rounded-full bg-forest-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-forest-800">
                  Export
                </ToastButton>
              </div>
              <div className="mt-4 flex flex-wrap items-center gap-4 rounded-2xl p-5 ring-1 ring-[#E5484D]/30">
                <i className="fa-regular fa-triangle-exclamation text-2xl text-[#B42318]" />
                <div className="min-w-0 flex-1">
                  <b className="block text-forest-900">
                    Delete workspace
                  </b>
                  <span className="text-sm text-ink-500">
                    Removes every event, contact and email. This can&apos;t be undone.
                  </span>
                </div>
                <button type="button" className="rounded-full px-5 py-2.5 text-sm font-semibold text-[#B42318] ring-1 ring-[#E5484D]/40 hover:bg-[#FDECEC]">
                  Delete…
                </button>
              </div>
            </section>
          </div>
        </div>
      </div>
    </main>
    <Toast initialText="Saved" />
    </>
  );
}
