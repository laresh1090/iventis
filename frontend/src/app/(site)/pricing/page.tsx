import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { TimeSaved } from "@/components/site/TimeSaved";
import { ChoiceOption, ChoiceScope, ChoiceText } from "@/components/ui/choice";
import { BodyStyle } from "@/components/ui/BodyStyle";
import audienceDarkImg from "@/assets/images/audience-dark.jpg";
import confettiImg from "@/assets/images/confetti.jpg";
import panelGalleryImg from "@/assets/images/panel-gallery.jpg";
import peopleP4Img from "@/assets/images/people/p4.jpg";

export const metadata: Metadata = {
  title: { absolute: "Pricing · Iventis" },
  description: "Simple plans for event organisers. Starter is free, Organiser is $29 a month, Agency is $99 a month. Every plan includes listing sync, registration pages and confirmation emails.",
};

export default function PricingPage() {
  return (
    <>
    <BodyStyle tokens="paper" />
    <main>
      {/* ============================================================ <PricingHero />  dark stage, tickets hang into the paper below ============================================================ */}
      <ChoiceScope name="billing" initial="monthly">
      <section className="relative isolate overflow-hidden bg-forest-950 pb-56 pt-32 text-white lg:pb-64 lg:pt-40">
        <Image preload src={audienceDarkImg} alt="" className="absolute inset-0 -z-20 h-full w-full object-cover opacity-30" sizes="100vw" />
        <div aria-hidden="true" className="absolute inset-0 -z-10 bg-gradient-to-b from-forest-950/80 via-forest-950/90 to-forest-950" />
        <div aria-hidden="true" className="absolute left-1/2 top-10 -z-10 h-[420px] w-[760px] -translate-x-1/2 rounded-full bg-brand-500/20 blur-[120px]" />
        <div className="mx-auto max-w-site px-5 text-center lg:px-8">
          <p className="iv-reveal font-display text-sm font-bold uppercase tracking-[.2em] text-brand-300">
            Pricing
          </p>
          <h1 className="iv-reveal mx-auto mt-5 max-w-4xl font-display text-[52px] font-bold uppercase leading-[.9] tracking-tight sm:text-8xl lg:text-[108px]">
            Pick your{" "}
            <span className="text-gold-400">
              pass
            </span>
          </h1>
          <p className="iv-reveal mx-auto mt-7 max-w-xl text-lg text-white/65">
            Start free. Upgrade when your events grow. Every plan lists on other platforms, takes registrations and sends confirmations.
          </p>
          {/* <BillingToggle /> */}
          <div data-tabs="billing" role="tablist" aria-label="Billing period" className="iv-reveal mt-10 inline-flex rounded-full bg-white/10 p-1.5 text-sm font-semibold ring-1 ring-white/15 backdrop-blur">
            <ChoiceOption scope="billing" value="monthly" role="tab" data-billing="monthly" className="rounded-full px-5 py-2.5 text-white/70 transition aria-selected:bg-white aria-selected:text-forest-950">
              Monthly
            </ChoiceOption>
            <ChoiceOption scope="billing" value="yearly" role="tab" data-billing="yearly" className="rounded-full px-5 py-2.5 text-white/70 transition aria-selected:bg-white aria-selected:text-forest-950">
              Yearly{" "}
              <span className="ml-1 rounded-full bg-gold-400 px-2 py-0.5 text-[11px] text-forest-950">
                2 months free
              </span>
            </ChoiceOption>
          </div>
        </div>
      </section>
      {/* ============================================================ <PlanTickets /> ============================================================ */}
      <section className="relative z-10 -mt-44 pb-20 lg:-mt-52">
        <div className="mx-auto grid max-w-site gap-8 px-5 lg:grid-cols-3 lg:px-8">
          <div className="iv-reveal drop-shadow-[0_30px_40px_rgba(6,32,31,.25)]">
            <div className="iv-ticket flex h-full flex-col rounded-[28px] bg-white" style={{ "--notch": "calc(100% - 110px)" }}>
              <div className="flex-1 p-8">
                <div className="flex items-center justify-between">
                  <h2 className="text-2xl font-bold text-forest-900">
                    Starter
                  </h2>
                  <span className="rounded-full bg-paper px-3 py-1 text-xs font-bold uppercase tracking-wider text-ink-500">
                    General
                  </span>
                </div>
                <p className="mt-1 text-ink-500">
                  For your first events
                </p>
                <p className="mt-7 font-display text-6xl font-bold text-forest-900">
                  $0
                  <span className="font-sans text-lg font-normal text-ink-500">
                    {" "}forever
                  </span>
                </p>
                <ul className="mt-8 space-y-3 text-[15px] text-ink-700">
                  <li className="flex gap-3">
                    <i className="fa-solid fa-circle-check mt-0.5 text-brand-500" />
                    2 active events
                  </li>
                  <li className="flex gap-3">
                    <i className="fa-solid fa-circle-check mt-0.5 text-brand-500" />
                    Sync to 2 platforms
                  </li>
                  <li className="flex gap-3">
                    <i className="fa-solid fa-circle-check mt-0.5 text-brand-500" />
                    iventis.co/e/ registration page
                  </li>
                  <li className="flex gap-3">
                    <i className="fa-solid fa-circle-check mt-0.5 text-brand-500" />
                    Confirmation emails
                  </li>
                  <li className="flex gap-3">
                    <i className="fa-solid fa-circle-check mt-0.5 text-brand-500" />
                    250 contacts
                  </li>
                </ul>
              </div>
              <div className="flex h-[110px] items-center border-t-2 border-dashed border-ink-100 px-8">
                <Link href="/signup" className="block w-full rounded-full border-2 border-forest-900 py-3.5 text-center font-semibold text-forest-900 transition hover:bg-forest-900 hover:text-white">
                  Start free
                </Link>
              </div>
            </div>
          </div>
          <div className="iv-reveal drop-shadow-[0_40px_50px_rgba(6,32,31,.45)] lg:-translate-y-6">
            <div className="iv-ticket flex h-full flex-col rounded-[28px] bg-forest-900 text-white ring-2 ring-gold-400" style={{ "--notch": "calc(100% - 110px)" }}>
              <div className="flex-1 p-8">
                <div className="flex items-center justify-between">
                  <h2 className="text-2xl font-bold">
                    Organiser
                  </h2>
                  <span className="rounded-full bg-gold-400 px-3 py-1 text-xs font-bold uppercase tracking-wider text-forest-950">
                    VIP · Popular
                  </span>
                </div>
                <p className="mt-1 text-white/60">
                  For regular events and communities
                </p>
                <p className="mt-7 font-display text-6xl font-bold">
                  <ChoiceText scope="billing" map={{ monthly: "$29", yearly: "$24" }} data-price-monthly="$29" data-price-yearly="$24" />
                  <span className="font-sans text-lg font-normal text-white/50">
                    {" "}/mo
                  </span>
                </p>
                <ul className="mt-8 space-y-3 text-[15px]">
                  <li className="flex gap-3">
                    <i className="fa-solid fa-circle-check mt-0.5 text-gold-400" />
                    Unlimited events
                  </li>
                  <li className="flex gap-3">
                    <i className="fa-solid fa-circle-check mt-0.5 text-gold-400" />
                    Sync to every platform
                  </li>
                  <li className="flex gap-3">
                    <i className="fa-solid fa-circle-check mt-0.5 text-gold-400" />
                    Subdomain or your own domain
                  </li>
                  <li className="flex gap-3">
                    <i className="fa-solid fa-circle-check mt-0.5 text-gold-400" />
                    Full email sequences &amp; templates
                  </li>
                  <li className="flex gap-3">
                    <i className="fa-solid fa-circle-check mt-0.5 text-gold-400" />
                    10,000 contacts &amp; segments
                  </li>
                  <li className="flex gap-3">
                    <i className="fa-solid fa-circle-check mt-0.5 text-gold-400" />
                    Check-in app &amp; analytics
                  </li>
                </ul>
              </div>
              <div className="flex h-[110px] items-center border-t-2 border-dashed border-white/15 px-8">
                <Link href="/signup" className="block w-full rounded-full bg-gold-400 py-3.5 text-center font-semibold text-forest-950 transition hover:bg-gold-300">
                  Start 14-day trial
                </Link>
              </div>
            </div>
          </div>
          <div className="iv-reveal drop-shadow-[0_30px_40px_rgba(6,32,31,.25)]">
            <div className="iv-ticket flex h-full flex-col rounded-[28px] bg-white" style={{ "--notch": "calc(100% - 110px)" }}>
              <div className="flex-1 p-8">
                <div className="flex items-center justify-between">
                  <h2 className="text-2xl font-bold text-forest-900">
                    Agency
                  </h2>
                  <span className="rounded-full bg-brand-50 px-3 py-1 text-xs font-bold uppercase tracking-wider text-brand-700">
                    Backstage
                  </span>
                </div>
                <p className="mt-1 text-ink-500">
                  For teams running events for clients
                </p>
                <p className="mt-7 font-display text-6xl font-bold text-forest-900">
                  <ChoiceText scope="billing" map={{ monthly: "$99", yearly: "$82" }} data-price-monthly="$99" data-price-yearly="$82" />
                  <span className="font-sans text-lg font-normal text-ink-500">
                    {" "}/mo
                  </span>
                </p>
                <ul className="mt-8 space-y-3 text-[15px] text-ink-700">
                  <li className="flex gap-3">
                    <i className="fa-solid fa-circle-check mt-0.5 text-brand-500" />
                    Everything in Organiser
                  </li>
                  <li className="flex gap-3">
                    <i className="fa-solid fa-circle-check mt-0.5 text-brand-500" />
                    Multiple brands &amp; domains
                  </li>
                  <li className="flex gap-3">
                    <i className="fa-solid fa-circle-check mt-0.5 text-brand-500" />
                    Team roles, 10 seats
                  </li>
                  <li className="flex gap-3">
                    <i className="fa-solid fa-circle-check mt-0.5 text-brand-500" />
                    Unlimited contacts
                  </li>
                  <li className="flex gap-3">
                    <i className="fa-solid fa-circle-check mt-0.5 text-brand-500" />
                    Priority support &amp; onboarding call
                  </li>
                </ul>
              </div>
              <div className="flex h-[110px] items-center border-t-2 border-dashed border-ink-100 px-8">
                <Link href="/contact?topic=sales" className="block w-full rounded-full border-2 border-forest-900 py-3.5 text-center font-semibold text-forest-900 transition hover:bg-forest-900 hover:text-white">
                  Talk to us
                </Link>
              </div>
            </div>
          </div>
        </div>
        <p className="mt-10 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 px-5 text-sm text-ink-500">
          <span>
            <i className="fa-regular fa-credit-card mr-1.5 text-brand-500" />
            Pay by card, Paystack or bank transfer
          </span>
          <span>
            <i className="fa-regular fa-arrow-rotate-left mr-1.5 text-brand-500" />
            Cancel any time
          </span>
          <span>
            <i className="fa-regular fa-percent mr-1.5 text-brand-500" />
            No fee on your ticket sales
          </span>
        </p>
      </section>
      </ChoiceScope>
      {/* ============================================================ <TimeSaved />  interactive estimate ============================================================ */}
      <section className="pb-24 lg:pb-32">
        <div className="mx-auto max-w-site px-5 lg:px-8">
          <TimeSaved />
        </div>
      </section>
      {/* ============================================================ <CompareTable /> ============================================================ */}
      <section className="bg-white py-24 lg:py-32">
        <div className="mx-auto max-w-site px-5 lg:px-8">
          <h2 className="iv-reveal text-[34px] font-bold leading-[1.05] tracking-tight text-forest-900 sm:text-5xl">
            Compare every detail
          </h2>
          <div className="iv-reveal iv-scroll -mx-5 mt-12 overflow-x-auto px-5">
            <table className="w-full min-w-[720px] text-left text-[15px]">
              <caption className="sr-only">
                Plan comparison
              </caption>
              <thead>
                <tr className="border-b-2 border-forest-900">
                  <th scope="col" className="w-[40%] py-5 font-display text-sm font-bold uppercase tracking-widest text-ink-500">
                    Feature
                  </th>
                  <th scope="col" className="py-5 text-center font-display text-lg font-bold text-forest-900">
                    Starter
                  </th>
                  <th scope="col" className="rounded-t-2xl bg-forest-900 py-5 text-center font-display text-lg font-bold text-gold-400">
                    Organiser
                  </th>
                  <th scope="col" className="py-5 text-center font-display text-lg font-bold text-forest-900">
                    Agency
                  </th>
                </tr>
              </thead>
              <tbody className={"text-forest-900 [&_td]:py-4 [&_td]:text-center [&_th]:py-4 [&_th]:font-normal [&_tr]:border-b [&_tr]:border-ink-100"}>
                <tr className="!border-0">
                  <td colSpan={4} className="!pb-2 !pt-8 !text-left font-display text-sm font-bold uppercase tracking-widest text-brand-600">
                    <i className="fa-regular fa-calendar-star mr-2" />
                    Events &amp; sync
                  </td>
                </tr>
                <tr>
                  <th scope="row">
                    Active events
                  </th>
                  <td>
                    2
                  </td>
                  <td className="bg-forest-900/[.04] font-semibold">
                    Unlimited
                  </td>
                  <td>
                    Unlimited
                  </td>
                </tr>
                <tr>
                  <th scope="row">
                    Platforms to list on
                  </th>
                  <td>
                    2
                  </td>
                  <td className="bg-forest-900/[.04] font-semibold">
                    All
                  </td>
                  <td>
                    All
                  </td>
                </tr>
                <tr>
                  <th scope="row">
                    Two-way registration sync
                  </th>
                  <td>
                    <i className="fa-solid fa-check text-brand-500" />
                    <span className="sr-only">
                      Included
                    </span>
                  </td>
                  <td className="bg-forest-900/[.04]">
                    <i className="fa-solid fa-check text-brand-500" />
                    <span className="sr-only">
                      Included
                    </span>
                  </td>
                  <td>
                    <i className="fa-solid fa-check text-brand-500" />
                    <span className="sr-only">
                      Included
                    </span>
                  </td>
                </tr>
                <tr>
                  <th scope="row">
                    Change alerts &amp; one-click fixes
                  </th>
                  <td>
                    <i className="fa-regular fa-minus text-ink-300" />
                    <span className="sr-only">
                      Not included
                    </span>
                  </td>
                  <td className="bg-forest-900/[.04]">
                    <i className="fa-solid fa-check text-brand-500" />
                    <span className="sr-only">
                      Included
                    </span>
                  </td>
                  <td>
                    <i className="fa-solid fa-check text-brand-500" />
                    <span className="sr-only">
                      Included
                    </span>
                  </td>
                </tr>
                <tr className="!border-0">
                  <td colSpan={4} className="!pb-2 !pt-8 !text-left font-display text-sm font-bold uppercase tracking-widest text-brand-600">
                    <i className="fa-regular fa-browser mr-2" />
                    Registration pages
                  </td>
                </tr>
                <tr>
                  <th scope="row">
                    iventis.co/e/ link
                  </th>
                  <td>
                    <i className="fa-solid fa-check text-brand-500" />
                    <span className="sr-only">
                      Included
                    </span>
                  </td>
                  <td className="bg-forest-900/[.04]">
                    <i className="fa-solid fa-check text-brand-500" />
                    <span className="sr-only">
                      Included
                    </span>
                  </td>
                  <td>
                    <i className="fa-solid fa-check text-brand-500" />
                    <span className="sr-only">
                      Included
                    </span>
                  </td>
                </tr>
                <tr>
                  <th scope="row">
                    Your subdomain
                  </th>
                  <td>
                    <i className="fa-regular fa-minus text-ink-300" />
                    <span className="sr-only">
                      Not included
                    </span>
                  </td>
                  <td className="bg-forest-900/[.04]">
                    <i className="fa-solid fa-check text-brand-500" />
                    <span className="sr-only">
                      Included
                    </span>
                  </td>
                  <td>
                    <i className="fa-solid fa-check text-brand-500" />
                    <span className="sr-only">
                      Included
                    </span>
                  </td>
                </tr>
                <tr>
                  <th scope="row">
                    Custom domains
                  </th>
                  <td>
                    <i className="fa-regular fa-minus text-ink-300" />
                    <span className="sr-only">
                      Not included
                    </span>
                  </td>
                  <td className="bg-forest-900/[.04] font-semibold">
                    1
                  </td>
                  <td>
                    Unlimited
                  </td>
                </tr>
                <tr>
                  <th scope="row">
                    Remove Iventis branding
                  </th>
                  <td>
                    <i className="fa-regular fa-minus text-ink-300" />
                    <span className="sr-only">
                      Not included
                    </span>
                  </td>
                  <td className="bg-forest-900/[.04]">
                    <i className="fa-solid fa-check text-brand-500" />
                    <span className="sr-only">
                      Included
                    </span>
                  </td>
                  <td>
                    <i className="fa-solid fa-check text-brand-500" />
                    <span className="sr-only">
                      Included
                    </span>
                  </td>
                </tr>
                <tr className="!border-0">
                  <td colSpan={4} className="!pb-2 !pt-8 !text-left font-display text-sm font-bold uppercase tracking-widest text-brand-600">
                    <i className="fa-regular fa-envelope mr-2" />
                    Emails &amp; contacts
                  </td>
                </tr>
                <tr>
                  <th scope="row">
                    Confirmation email
                  </th>
                  <td>
                    <i className="fa-solid fa-check text-brand-500" />
                    <span className="sr-only">
                      Included
                    </span>
                  </td>
                  <td className="bg-forest-900/[.04]">
                    <i className="fa-solid fa-check text-brand-500" />
                    <span className="sr-only">
                      Included
                    </span>
                  </td>
                  <td>
                    <i className="fa-solid fa-check text-brand-500" />
                    <span className="sr-only">
                      Included
                    </span>
                  </td>
                </tr>
                <tr>
                  <th scope="row">
                    Reminder &amp; after-event sequences
                  </th>
                  <td>
                    <i className="fa-regular fa-minus text-ink-300" />
                    <span className="sr-only">
                      Not included
                    </span>
                  </td>
                  <td className="bg-forest-900/[.04]">
                    <i className="fa-solid fa-check text-brand-500" />
                    <span className="sr-only">
                      Included
                    </span>
                  </td>
                  <td>
                    <i className="fa-solid fa-check text-brand-500" />
                    <span className="sr-only">
                      Included
                    </span>
                  </td>
                </tr>
                <tr>
                  <th scope="row">
                    Emails a month
                  </th>
                  <td>
                    1,000
                  </td>
                  <td className="bg-forest-900/[.04] font-semibold">
                    25,000
                  </td>
                  <td>
                    100,000
                  </td>
                </tr>
                <tr>
                  <th scope="row">
                    Contacts
                  </th>
                  <td>
                    250
                  </td>
                  <td className="bg-forest-900/[.04] font-semibold">
                    10,000
                  </td>
                  <td>
                    Unlimited
                  </td>
                </tr>
                <tr className="!border-0">
                  <td colSpan={4} className="!pb-2 !pt-8 !text-left font-display text-sm font-bold uppercase tracking-widest text-brand-600">
                    <i className="fa-regular fa-users mr-2" />
                    Team &amp; support
                  </td>
                </tr>
                <tr>
                  <th scope="row">
                    Team seats
                  </th>
                  <td>
                    1
                  </td>
                  <td className="bg-forest-900/[.04] font-semibold">
                    3
                  </td>
                  <td>
                    10
                  </td>
                </tr>
                <tr>
                  <th scope="row">
                    Check-in app &amp; door staff
                  </th>
                  <td>
                    <i className="fa-regular fa-minus text-ink-300" />
                    <span className="sr-only">
                      Not included
                    </span>
                  </td>
                  <td className="bg-forest-900/[.04]">
                    <i className="fa-solid fa-check text-brand-500" />
                    <span className="sr-only">
                      Included
                    </span>
                  </td>
                  <td>
                    <i className="fa-solid fa-check text-brand-500" />
                    <span className="sr-only">
                      Included
                    </span>
                  </td>
                </tr>
                <tr>
                  <th scope="row">
                    Ivy AI assistant
                  </th>
                  <td>
                    Basic
                  </td>
                  <td className="bg-forest-900/[.04] font-semibold">
                    Full
                  </td>
                  <td>
                    Full
                  </td>
                </tr>
                <tr className="!border-0">
                  <th scope="row">
                    Support
                  </th>
                  <td>
                    Help centre
                  </td>
                  <td className="rounded-b-2xl bg-forest-900/[.04] font-semibold">
                    Email &amp; chat
                  </td>
                  <td>
                    Priority + onboarding call
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </section>
      {/* ============================================================ <AddOns /> ============================================================ */}
      <section className="py-24 lg:py-32">
        <div className="mx-auto max-w-site px-5 lg:px-8">
          <div className="iv-reveal flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
            <h2 className="text-[34px] font-bold leading-[1.05] tracking-tight text-forest-900 sm:text-5xl">
              Need a little more?
            </h2>
            <p className="max-w-md text-ink-500">
              Add only what you use, on any paid plan. Change or remove at any time.
            </p>
          </div>
          <div className="mt-12 grid gap-5 md:grid-cols-3">
            <article className="iv-reveal iv-zoom relative min-h-[300px] overflow-hidden rounded-[32px] text-white">
              <Image src={panelGalleryImg} alt="" className="absolute inset-0 h-full w-full object-cover" sizes="100vw" />
              <div className="absolute inset-0 bg-gradient-to-t from-forest-950 via-forest-950/60 to-transparent" />
              <div className="absolute inset-x-7 bottom-7">
                <i className="fa-regular fa-user-plus text-2xl text-gold-400" />
                <h3 className="mt-3 font-display text-2xl font-bold">
                  Extra seats
                </h3>
                <p className="mt-1 text-white/70">
                  For volunteers and co-hosts.
                </p>
                <p className="mt-4 font-display text-3xl font-bold">
                  $6{" "}
                  <span className="font-sans text-sm font-normal text-white/60">
                    per seat / mo
                  </span>
                </p>
              </div>
            </article>
            <article className="iv-reveal flex min-h-[300px] flex-col rounded-[32px] bg-gold-400 p-7 text-forest-950">
              <i className="fa-brands fa-whatsapp text-3xl" />
              <h3 className="mt-auto font-display text-2xl font-bold">
                WhatsApp reminders
              </h3>
              <p className="mt-1 text-forest-950/70">
                Reach guests where they actually read messages.
              </p>
              <p className="mt-4 font-display text-3xl font-bold">
                $10{" "}
                <span className="font-sans text-sm font-normal text-forest-950/60">
                  per 1,000 messages
                </span>
              </p>
            </article>
            <article className="iv-reveal flex min-h-[300px] flex-col rounded-[32px] bg-forest-900 p-7 text-white">
              <i className="fa-regular fa-address-book text-3xl text-brand-300" />
              <h3 className="mt-auto font-display text-2xl font-bold">
                More contacts
              </h3>
              <p className="mt-1 text-white/65">
                Grow past 10,000 on Organiser.
              </p>
              <p className="mt-4 font-display text-3xl font-bold">
                $15{" "}
                <span className="font-sans text-sm font-normal text-white/60">
                  per 10,000 / mo
                </span>
              </p>
            </article>
          </div>
        </div>
      </section>
      {/* ============================================================ <PricingFaq /> ============================================================ */}
      <section className="bg-white py-24 lg:py-32">
        <div className="mx-auto grid max-w-site gap-14 px-5 lg:grid-cols-[1fr_1.5fr] lg:px-8">
          <div className="iv-reveal">
            <h2 className="text-[34px] font-bold leading-[1.05] tracking-tight text-forest-900 sm:text-5xl">
              Money questions
            </h2>
            <div className="mt-8 flex items-center gap-4 rounded-3xl bg-paper p-5">
              <Image src={peopleP4Img} alt="" className="h-14 w-14 shrink-0 rounded-full object-cover" sizes="56px" />
              <p className="flex-1 text-sm text-ink-500">
                Running something big? Our team builds a plan that fits.
              </p>
              <Link href="/contact?topic=sales" className="shrink-0 rounded-full bg-forest-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-forest-800">
                Talk to sales
              </Link>
            </div>
          </div>
          <div className="iv-reveal divide-y divide-ink-100 border-y border-ink-100">
            <details className="group py-6" open>
              <summary className="flex cursor-pointer list-none items-center justify-between gap-6 font-display text-xl font-bold text-forest-900">
                Do you take a cut of my ticket sales?
                <span className="iv-plus grid h-9 w-9 shrink-0 place-items-center rounded-full bg-paper transition group-open:bg-forest-900 group-open:text-white">
                  <i className="fa-regular fa-plus" />
                </span>
              </summary>
              <p className="mt-3 max-w-2xl leading-relaxed text-ink-500">
                No. Iventis charges a flat plan price. Your payment provider (Paystack or Stripe) charges its usual fee, and each listing platform keeps its own fees for sales made there.
              </p>
            </details>
            <details className="group py-6">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-6 font-display text-xl font-bold text-forest-900">
                Can I pay in Naira?
                <span className="iv-plus grid h-9 w-9 shrink-0 place-items-center rounded-full bg-paper transition group-open:bg-forest-900 group-open:text-white">
                  <i className="fa-regular fa-plus" />
                </span>
              </summary>
              <p className="mt-3 max-w-2xl leading-relaxed text-ink-500">
                Yes. Pay through Paystack in Naira, Cedis or Shillings, or by card in dollars. Yearly plans can also be paid by bank transfer.
              </p>
            </details>
            <details className="group py-6">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-6 font-display text-xl font-bold text-forest-900">
                What happens after the 14-day trial?
                <span className="iv-plus grid h-9 w-9 shrink-0 place-items-center rounded-full bg-paper transition group-open:bg-forest-900 group-open:text-white">
                  <i className="fa-regular fa-plus" />
                </span>
              </summary>
              <p className="mt-3 max-w-2xl leading-relaxed text-ink-500">
                You choose a plan, or drop to Starter. Nothing is deleted: your events, pages and contacts stay put, with Starter limits on new activity.
              </p>
            </details>
            <details className="group py-6">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-6 font-display text-xl font-bold text-forest-900">
                Do you have discounts for non-profits and student groups?
                <span className="iv-plus grid h-9 w-9 shrink-0 place-items-center rounded-full bg-paper transition group-open:bg-forest-900 group-open:text-white">
                  <i className="fa-regular fa-plus" />
                </span>
              </summary>
              <p className="mt-3 max-w-2xl leading-relaxed text-ink-500">
                50% off Organiser for registered non-profits, community groups and student associations. Get in touch and tell us about your events.
              </p>
            </details>
            <details className="group py-6">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-6 font-display text-xl font-bold text-forest-900">
                Can I switch plans in the middle of a month?
                <span className="iv-plus grid h-9 w-9 shrink-0 place-items-center rounded-full bg-paper transition group-open:bg-forest-900 group-open:text-white">
                  <i className="fa-regular fa-plus" />
                </span>
              </summary>
              <p className="mt-3 max-w-2xl leading-relaxed text-ink-500">
                Any time. Upgrades start right away and you pay the difference for the rest of the month. Downgrades start at your next bill.
              </p>
            </details>
          </div>
        </div>
      </section>
      {/* ============================================================ <FinalCta /> ============================================================ */}
      <section className="bg-white px-4 pb-4">
        <div className="relative isolate overflow-hidden rounded-[44px] bg-forest-950 px-6 py-24 text-center text-white sm:py-32">
          <Image src={confettiImg} alt="" className="absolute inset-0 -z-20 h-full w-full object-cover opacity-55" sizes="100vw" />
          <div aria-hidden="true" className="absolute inset-0 -z-10 bg-gradient-to-t from-forest-950 via-forest-950/60 to-forest-950/30" />
          <h2 className="iv-reveal mx-auto max-w-4xl font-display text-[38px] font-bold uppercase leading-[.95] tracking-tight sm:text-7xl">
            Your first two events{" "}
            <span className="text-gold-400">
              are on us
            </span>
          </h2>
          <div className="iv-reveal mt-10 flex flex-wrap justify-center gap-4">
            <Link href="/signup" className="inline-flex items-center gap-2.5 rounded-full bg-gold-400 px-8 py-4 font-semibold text-forest-950 shadow-gold transition hover:-translate-y-0.5 hover:bg-gold-300">
              Start organising{" "}
              <i className="fa-regular fa-arrow-right" />
            </Link>
            <Link href="/features" className="inline-flex items-center gap-2 rounded-full border border-white/30 px-8 py-4 font-medium backdrop-blur transition hover:bg-white/10">
              Take the tour
            </Link>
          </div>
        </div>
      </section>
    </main>
    </>
  );
}
