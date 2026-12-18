import type { Metadata } from "next";
import { Suspense } from "react";
import Image from "next/image";
import Link from "next/link";
import { ChatToggle } from "@/components/site/ChatToggle";
import { ChoiceOption, ChoiceScope, ChoiceShow, ChoiceText } from "@/components/ui/choice";
import { ChoiceFromQuery } from "@/components/ui/ChoiceFromQuery";
import { SwapDone, SwapForm, SwapScope } from "@/components/ui/form-swap";
import { BodyStyle } from "@/components/ui/BodyStyle";
import confettiImg from "@/assets/images/confetti.jpg";
import panelGalleryImg from "@/assets/images/panel-gallery.jpg";
import peopleP1Img from "@/assets/images/people/p1.jpg";
import peopleP2Img from "@/assets/images/people/p2.jpg";
import peopleP3Img from "@/assets/images/people/p3.jpg";
import workshopLoftImg from "@/assets/images/workshop-loft.jpg";

export const metadata: Metadata = {
  title: { absolute: "Contact · Iventis" },
  description: "Book a demo, talk to sales or get help from the Iventis team. We reply within a few hours on working days.",
};

export default function ContactPage() {
  return (
    <>
    <BodyStyle tokens="paper" />
    <main>
      {/* ============================================================ <ContactHero /> ============================================================ */}
      <section className="relative isolate overflow-hidden bg-forest-950 pb-48 pt-32 text-white lg:pb-56 lg:pt-40">
        <Image preload src={panelGalleryImg} alt="" className="absolute inset-0 -z-20 h-full w-full object-cover opacity-30" sizes="100vw" />
        <div aria-hidden="true" className="absolute inset-0 -z-10 bg-gradient-to-r from-forest-950 via-forest-950/90 to-forest-950/60" />
        <div className="mx-auto flex max-w-site flex-col justify-between gap-10 px-5 lg:flex-row lg:items-end lg:px-8">
          <div>
            <p className="iv-reveal font-display text-sm font-bold uppercase tracking-[.2em] text-brand-300">
              Contact
            </p>
            <h1 className="iv-reveal mt-5 font-display text-[52px] font-bold uppercase leading-[.9] tracking-tight sm:text-8xl lg:text-[104px]">
              Let&apos;s talk
              <br />
              <span className="text-gold-400">
                shop.
              </span>
            </h1>
          </div>
          <div className="iv-reveal flex items-center gap-4">
            <div className="flex -space-x-3">
              <Image src={peopleP3Img} alt="" className="h-14 w-14 rounded-full object-cover ring-4 ring-forest-950" sizes="56px" />
              <Image src={peopleP1Img} alt="" className="h-14 w-14 rounded-full object-cover ring-4 ring-forest-950" sizes="56px" />
              <Image src={peopleP2Img} alt="" className="h-14 w-14 rounded-full object-cover ring-4 ring-forest-950" sizes="56px" />
            </div>
            <p className="text-white/70">
              <b className="block text-white">
                Real people, quick replies
              </b>
              Usually within 3 hours, Mon to Fri
            </p>
          </div>
        </div>
      </section>
      {/* ============================================================ <ContactBody />  form card + side info ============================================================ */}
      <section className="relative z-10 -mt-36 pb-24 lg:-mt-40 lg:pb-32">
        <ChoiceScope name="topic" initial="demo">
        <Suspense fallback={null}>
          <ChoiceFromQuery scope="topic" param="topic" allowed={["demo", "sales", "support", "other"]} alias={{ careers: "other" }} />
        </Suspense>
        <div className="mx-auto grid max-w-site gap-6 px-5 lg:grid-cols-[1.6fr_1fr] lg:px-8">
          {/* <ContactForm /> */}
          <div className="iv-reveal rounded-[36px] bg-white p-6 shadow-poster ring-1 ring-forest-900/5 sm:p-10">
            <h2 className="font-display text-2xl font-bold text-forest-900">
              What can we help with?
            </h2>
            <div data-tabs="topic" role="tablist" aria-label="Topic" className="mt-5 grid grid-cols-2 gap-2 md:grid-cols-4">
              <ChoiceOption scope="topic" value="demo" role="tab" data-topic="demo" data-panel="demo" className="rounded-2xl border border-ink-100 p-4 text-left text-forest-900 transition hover:border-brand-300 aria-selected:border-forest-900 aria-selected:bg-forest-900 aria-selected:text-white">
                {" "}
                <i className="fa-regular fa-calendar-clock text-lg text-brand-500" />
                <span className="mt-2 block font-display font-bold">
                  Book a demo
                </span>
                <span className="block text-xs opacity-60">
                  30 min, live
                </span>
              </ChoiceOption>
              <ChoiceOption scope="topic" value="sales" role="tab" data-topic="sales" data-panel="sales" className="rounded-2xl border border-ink-100 p-4 text-left text-forest-900 transition hover:border-brand-300 aria-selected:border-forest-900 aria-selected:bg-forest-900 aria-selected:text-white">
                {" "}
                <i className="fa-regular fa-handshake text-lg text-brand-500" />
                <span className="mt-2 block font-display font-bold">
                  Sales
                </span>
                <span className="block text-xs opacity-60">
                  Agency &amp; big events
                </span>
              </ChoiceOption>
              <ChoiceOption scope="topic" value="support" role="tab" data-topic="support" data-panel="support" className="rounded-2xl border border-ink-100 p-4 text-left text-forest-900 transition hover:border-brand-300 aria-selected:border-forest-900 aria-selected:bg-forest-900 aria-selected:text-white">
                {" "}
                <i className="fa-regular fa-life-ring text-lg text-brand-500" />
                <span className="mt-2 block font-display font-bold">
                  Support
                </span>
                <span className="block text-xs opacity-60">
                  Help with your account
                </span>
              </ChoiceOption>
              <ChoiceOption scope="topic" value="other" role="tab" data-topic="other" data-panel="other" className="rounded-2xl border border-ink-100 p-4 text-left text-forest-900 transition hover:border-brand-300 aria-selected:border-forest-900 aria-selected:bg-forest-900 aria-selected:text-white">
                {" "}
                <i className="fa-regular fa-comments text-lg text-brand-500" />
                <span className="mt-2 block font-display font-bold">
                  Something else
                </span>
                <span className="block text-xs opacity-60">
                  Partners, press, jobs
                </span>
              </ChoiceOption>
            </div>
            <SwapScope>
            <SwapForm data-fake-form="contact" className="mt-8 space-y-5" noValidate>
              <div className="grid gap-5 sm:grid-cols-2">
                <label className="block">
                  <span className="text-sm font-semibold text-forest-900">
                    Your name
                  </span>
                  {" "}
                  <input type="text" autoComplete="name" placeholder="Amara Okafor" className="mt-2 w-full rounded-2xl border border-ink-100 bg-paper/50 px-4 py-3.5 text-forest-900 outline-none transition placeholder:text-ink-300 focus:border-brand-500 focus:bg-white focus:ring-4 focus:ring-brand-500/10" />
                </label>
                <label className="block">
                  <span className="text-sm font-semibold text-forest-900">
                    Work email
                  </span>
                  {" "}
                  <input type="email" autoComplete="email" placeholder="amara@lagosfounders.com" className="mt-2 w-full rounded-2xl border border-ink-100 bg-paper/50 px-4 py-3.5 text-forest-900 outline-none transition placeholder:text-ink-300 focus:border-brand-500 focus:bg-white focus:ring-4 focus:ring-brand-500/10" />
                </label>
              </div>
              {/* demo */}
              <ChoiceShow scope="topic" values={["demo"]} data-tab-panel="demo" className="space-y-5">
                <div className="grid gap-5 sm:grid-cols-2">
                  <label className="block">
                    <span className="text-sm font-semibold text-forest-900">
                      Organisation
                    </span>
                    {" "}
                    <input type="text" placeholder="Lagos Founders Meetup" className="mt-2 w-full rounded-2xl border border-ink-100 bg-paper/50 px-4 py-3.5 text-forest-900 outline-none transition placeholder:text-ink-300 focus:border-brand-500 focus:bg-white focus:ring-4 focus:ring-brand-500/10" />
                  </label>
                  <label className="block">
                    <span className="text-sm font-semibold text-forest-900">
                      Events a year
                    </span>
                    <select className="mt-2 w-full rounded-2xl border border-ink-100 bg-paper/50 px-4 py-3.5 text-forest-900 outline-none focus:border-brand-500 focus:bg-white focus:ring-4 focus:ring-brand-500/10" defaultValue="6 to 20">
                      <option>
                        1 to 5
                      </option>
                      <option>
                        6 to 20
                      </option>
                      <option>
                        21 to 50
                      </option>
                      <option>
                        More than 50
                      </option>
                    </select>
                  </label>
                </div>
                <fieldset>
                  <legend className="text-sm font-semibold text-forest-900">
                    Pick a day
                  </legend>
                  <ChoiceScope name="contact-day" initial="1">
                  <div data-single="" role="radiogroup" aria-label="Day" className="iv-noscroll -mx-1 mt-2 flex gap-2 overflow-x-auto px-1 pb-1">
                    <ChoiceOption scope="contact-day" value="0" kind="radio" role="radio" className="w-[72px] shrink-0 rounded-2xl border border-ink-100 py-3 text-center text-forest-900 transition hover:border-brand-300 aria-checked:border-brand-500 aria-checked:bg-brand-500 aria-checked:text-white">
                      <span className="block text-xs opacity-70">
                        Thu
                      </span>
                      <b className="font-display text-xl">
                        12
                      </b>
                    </ChoiceOption>
                    <ChoiceOption scope="contact-day" value="1" kind="radio" role="radio" className="w-[72px] shrink-0 rounded-2xl border border-ink-100 py-3 text-center text-forest-900 transition hover:border-brand-300 aria-checked:border-brand-500 aria-checked:bg-brand-500 aria-checked:text-white">
                      <span className="block text-xs opacity-70">
                        Fri
                      </span>
                      <b className="font-display text-xl">
                        13
                      </b>
                    </ChoiceOption>
                    <ChoiceOption scope="contact-day" value="2" kind="radio" role="radio" className="w-[72px] shrink-0 rounded-2xl border border-ink-100 py-3 text-center text-forest-900 transition hover:border-brand-300 aria-checked:border-brand-500 aria-checked:bg-brand-500 aria-checked:text-white">
                      <span className="block text-xs opacity-70">
                        Mon
                      </span>
                      <b className="font-display text-xl">
                        16
                      </b>
                    </ChoiceOption>
                    <ChoiceOption scope="contact-day" value="3" kind="radio" role="radio" className="w-[72px] shrink-0 rounded-2xl border border-ink-100 py-3 text-center text-forest-900 transition hover:border-brand-300 aria-checked:border-brand-500 aria-checked:bg-brand-500 aria-checked:text-white">
                      <span className="block text-xs opacity-70">
                        Tue
                      </span>
                      <b className="font-display text-xl">
                        17
                      </b>
                    </ChoiceOption>
                    <ChoiceOption scope="contact-day" value="4" kind="radio" role="radio" className="w-[72px] shrink-0 rounded-2xl border border-ink-100 py-3 text-center text-forest-900 transition hover:border-brand-300 aria-checked:border-brand-500 aria-checked:bg-brand-500 aria-checked:text-white">
                      <span className="block text-xs opacity-70">
                        Wed
                      </span>
                      <b className="font-display text-xl">
                        18
                      </b>
                    </ChoiceOption>
                    <ChoiceOption scope="contact-day" value="5" kind="radio" role="radio" className="w-[72px] shrink-0 rounded-2xl border border-ink-100 py-3 text-center text-forest-900 transition hover:border-brand-300 aria-checked:border-brand-500 aria-checked:bg-brand-500 aria-checked:text-white">
                      <span className="block text-xs opacity-70">
                        Thu
                      </span>
                      <b className="font-display text-xl">
                        19
                      </b>
                    </ChoiceOption>
                  </div>
                  </ChoiceScope>
                </fieldset>
                <fieldset>
                  <legend className="text-sm font-semibold text-forest-900">
                    Time{" "}
                    <span className="font-normal text-ink-500">
                      (West Africa Time)
                    </span>
                  </legend>
                  <ChoiceScope name="contact-time" initial="2">
                  <div data-single="" role="radiogroup" aria-label="Time" className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-6">
                    <ChoiceOption scope="contact-time" value="0" kind="radio" role="radio" className="rounded-xl border border-ink-100 py-2.5 text-sm font-medium text-forest-900 transition hover:border-brand-300 aria-checked:border-forest-900 aria-checked:bg-forest-900 aria-checked:text-white">
                      9:00
                    </ChoiceOption>
                    <ChoiceOption scope="contact-time" value="1" kind="radio" role="radio" className="rounded-xl border border-ink-100 py-2.5 text-sm font-medium text-forest-900 transition hover:border-brand-300 aria-checked:border-forest-900 aria-checked:bg-forest-900 aria-checked:text-white">
                      10:30
                    </ChoiceOption>
                    <ChoiceOption scope="contact-time" value="2" kind="radio" role="radio" className="rounded-xl border border-ink-100 py-2.5 text-sm font-medium text-forest-900 transition hover:border-brand-300 aria-checked:border-forest-900 aria-checked:bg-forest-900 aria-checked:text-white">
                      12:00
                    </ChoiceOption>
                    <ChoiceOption scope="contact-time" value="3" kind="radio" role="radio" disabled className="rounded-xl border border-dashed border-ink-100 py-2.5 text-sm text-ink-300 line-through">
                      13:30
                    </ChoiceOption>
                    <ChoiceOption scope="contact-time" value="4" kind="radio" role="radio" className="rounded-xl border border-ink-100 py-2.5 text-sm font-medium text-forest-900 transition hover:border-brand-300 aria-checked:border-forest-900 aria-checked:bg-forest-900 aria-checked:text-white">
                      15:00
                    </ChoiceOption>
                    <ChoiceOption scope="contact-time" value="5" kind="radio" role="radio" className="rounded-xl border border-ink-100 py-2.5 text-sm font-medium text-forest-900 transition hover:border-brand-300 aria-checked:border-forest-900 aria-checked:bg-forest-900 aria-checked:text-white">
                      16:30
                    </ChoiceOption>
                  </div>
                  </ChoiceScope>
                </fieldset>
              </ChoiceShow>
              {/* sales */}
              <ChoiceShow scope="topic" values={["sales"]} data-tab-panel="sales" className="hidden space-y-5">
                <div className="grid gap-5 sm:grid-cols-2">
                  <label className="block">
                    <span className="text-sm font-semibold text-forest-900">
                      Company
                    </span>
                    {" "}
                    <input type="text" placeholder="Your agency or brand" className="mt-2 w-full rounded-2xl border border-ink-100 bg-paper/50 px-4 py-3.5 text-forest-900 outline-none transition placeholder:text-ink-300 focus:border-brand-500 focus:bg-white focus:ring-4 focus:ring-brand-500/10" />
                  </label>
                  <label className="block">
                    <span className="text-sm font-semibold text-forest-900">
                      Team size
                    </span>
                    <select className="mt-2 w-full rounded-2xl border border-ink-100 bg-paper/50 px-4 py-3.5 text-forest-900 outline-none focus:border-brand-500 focus:bg-white focus:ring-4 focus:ring-brand-500/10" defaultValue="2 to 10">
                      <option>
                        Just me
                      </option>
                      <option>
                        2 to 10
                      </option>
                      <option>
                        11 to 50
                      </option>
                      <option>
                        More than 50
                      </option>
                    </select>
                  </label>
                </div>
                <fieldset>
                  <legend className="text-sm font-semibold text-forest-900">
                    Biggest event you run
                  </legend>
                  <ChoiceScope name="contact-event-size" initial="1">
                  <div data-single="" role="radiogroup" aria-label="Event size" className="mt-2 flex flex-wrap gap-2">
                    <ChoiceOption scope="contact-event-size" value="0" kind="radio" role="radio" className="rounded-full border border-ink-100 px-4 py-2 text-sm font-medium text-forest-900 aria-checked:border-forest-900 aria-checked:bg-forest-900 aria-checked:text-white">
                      Under 100
                    </ChoiceOption>
                    <ChoiceOption scope="contact-event-size" value="1" kind="radio" role="radio" className="rounded-full border border-ink-100 px-4 py-2 text-sm font-medium text-forest-900 aria-checked:border-forest-900 aria-checked:bg-forest-900 aria-checked:text-white">
                      100 to 1,000
                    </ChoiceOption>
                    <ChoiceOption scope="contact-event-size" value="2" kind="radio" role="radio" className="rounded-full border border-ink-100 px-4 py-2 text-sm font-medium text-forest-900 aria-checked:border-forest-900 aria-checked:bg-forest-900 aria-checked:text-white">
                      1,000 to 10,000
                    </ChoiceOption>
                    <ChoiceOption scope="contact-event-size" value="3" kind="radio" role="radio" className="rounded-full border border-ink-100 px-4 py-2 text-sm font-medium text-forest-900 aria-checked:border-forest-900 aria-checked:bg-forest-900 aria-checked:text-white">
                      10,000+
                    </ChoiceOption>
                  </div>
                  </ChoiceScope>
                </fieldset>
              </ChoiceShow>
              {/* support */}
              <ChoiceShow scope="topic" values={["support"]} data-tab-panel="support" className="hidden space-y-5">
                <div className="flex gap-3 rounded-2xl bg-brand-50 p-4 text-sm text-forest-900">
                  <i className="fa-regular fa-circle-info mt-0.5 text-brand-600" />
                  <span>
                    Already signed in? Use{" "}
                    <b>
                      Help
                    </b>
                    {" "}in your workspace and we&apos;ll see your account details straight away.{" "}
                    <Link href="/login" className="font-semibold text-brand-700 underline">
                      Sign in
                    </Link>
                  </span>
                </div>
                <div className="grid gap-5 sm:grid-cols-2">
                  <label className="block">
                    <span className="text-sm font-semibold text-forest-900">
                      Workspace
                    </span>
                    {" "}
                    <input type="text" placeholder="lagosfounders" className="mt-2 w-full rounded-2xl border border-ink-100 bg-paper/50 px-4 py-3.5 text-forest-900 outline-none transition placeholder:text-ink-300 focus:border-brand-500 focus:bg-white focus:ring-4 focus:ring-brand-500/10" />
                  </label>
                  <label className="block">
                    <span className="text-sm font-semibold text-forest-900">
                      Area
                    </span>
                    <select className="mt-2 w-full rounded-2xl border border-ink-100 bg-paper/50 px-4 py-3.5 text-forest-900 outline-none focus:border-brand-500 focus:bg-white focus:ring-4 focus:ring-brand-500/10">
                      <option>
                        Platform sync &amp; extension
                      </option>
                      <option>
                        Registration pages &amp; domains
                      </option>
                      <option>
                        Emails
                      </option>
                      <option>
                        Billing
                      </option>
                      <option>
                        Something else
                      </option>
                    </select>
                  </label>
                </div>
              </ChoiceShow>
              {/* other */}
              <ChoiceShow scope="topic" values={["other"]} data-tab-panel="other" className="hidden">
                <fieldset>
                  <legend className="text-sm font-semibold text-forest-900">
                    It&apos;s about
                  </legend>
                  <ChoiceScope name="contact-subject" initial="0">
                  <div data-single="" role="radiogroup" aria-label="Subject" className="mt-2 flex flex-wrap gap-2">
                    <ChoiceOption scope="contact-subject" value="0" kind="radio" role="radio" className="rounded-full border border-ink-100 px-4 py-2 text-sm font-medium text-forest-900 aria-checked:border-forest-900 aria-checked:bg-forest-900 aria-checked:text-white">
                      <i className="fa-regular fa-plug mr-1.5" />
                      Platform partnership
                    </ChoiceOption>
                    <ChoiceOption scope="contact-subject" value="1" kind="radio" role="radio" className="rounded-full border border-ink-100 px-4 py-2 text-sm font-medium text-forest-900 aria-checked:border-forest-900 aria-checked:bg-forest-900 aria-checked:text-white">
                      <i className="fa-regular fa-newspaper mr-1.5" />
                      Press
                    </ChoiceOption>
                    <ChoiceOption scope="contact-subject" value="2" kind="radio" role="radio" className="rounded-full border border-ink-100 px-4 py-2 text-sm font-medium text-forest-900 aria-checked:border-forest-900 aria-checked:bg-forest-900 aria-checked:text-white">
                      <i className="fa-regular fa-briefcase mr-1.5" />
                      Careers
                    </ChoiceOption>
                    <ChoiceOption scope="contact-subject" value="3" kind="radio" role="radio" className="rounded-full border border-ink-100 px-4 py-2 text-sm font-medium text-forest-900 aria-checked:border-forest-900 aria-checked:bg-forest-900 aria-checked:text-white">
                      <i className="fa-regular fa-hand-holding-heart mr-1.5" />
                      Non-profit discount
                    </ChoiceOption>
                  </div>
                  </ChoiceScope>
                </fieldset>
              </ChoiceShow>
              <label className="block">
                <span className="text-sm font-semibold text-forest-900">
                  Anything we should know?
                </span>
                {" "}
                <textarea rows={4} placeholder="Tell us about your events, the platforms you use, or what's not working." className="mt-2 w-full resize-none rounded-2xl border border-ink-100 bg-paper/50 px-4 py-3.5 text-forest-900 outline-none transition placeholder:text-ink-300 focus:border-brand-500 focus:bg-white focus:ring-4 focus:ring-brand-500/10" />
              </label>
              <div className="flex flex-col-reverse items-start justify-between gap-4 sm:flex-row sm:items-center">
                <p className="text-xs text-ink-500">
                  <i className="fa-regular fa-lock mr-1" />
                  We only use this to reply to you.
                </p>
                <button type="submit" className="inline-flex w-full items-center justify-center gap-2.5 rounded-full bg-forest-900 px-8 py-4 font-semibold text-white transition hover:bg-forest-800 sm:w-auto">
                  <ChoiceText scope="topic" map={{ demo: "Book my demo", sales: "Talk to sales", support: "Send to support", other: "Send message" }} data-submit-label="" />
                  <i className="fa-regular fa-arrow-right" />
                </button>
              </div>
            </SwapForm>
            {/* <FormDone /> */}
            <SwapDone scroll data-form-done="contact" className="mt-8 drop-shadow-[0_24px_30px_rgba(12,49,48,.2)]">
              <div className="iv-ticket overflow-hidden rounded-[28px] bg-forest-900 text-white" style={{ "--notch": "150px" }}>
                <div className="relative h-[150px]">
                  <Image src={confettiImg} alt="" className="h-full w-full object-cover opacity-60" sizes="100vw" />
                  <div className="absolute inset-0 grid place-items-center">
                    <span className="grid h-16 w-16 place-items-center rounded-full bg-gold-400 text-2xl text-forest-950">
                      <i className="fa-solid fa-check" />
                    </span>
                  </div>
                </div>
                <div className="border-t-2 border-dashed border-white/20 p-8 text-center">
                  <h3 className="font-display text-3xl font-bold">
                    You&apos;re on the list
                  </h3>
                  <p className="mx-auto mt-2 max-w-sm text-white/65">
                    Thanks! We&apos;ve sent a confirmation to your inbox, and someone from the team will be in touch soon.
                  </p>
                  <Link href="/features" className="mt-6 inline-flex items-center gap-2 rounded-full bg-gold-400 px-6 py-3 font-semibold text-forest-950 hover:bg-gold-300">
                    Take the tour while you wait{" "}
                    <i className="fa-regular fa-arrow-right text-sm" />
                  </Link>
                </div>
              </div>
            </SwapDone>
            </SwapScope>
          </div>
          {/* side */}
          <aside className="space-y-6">
            <div className="iv-reveal relative overflow-hidden rounded-[32px] bg-brand-500 p-7 text-white shadow-lift">
              <span className="grid h-12 w-12 place-items-center rounded-full bg-gold-400 text-lg text-forest-950">
                <i className="fa-solid fa-sparkles" />
              </span>
              <h3 className="mt-5 font-display text-2xl font-bold">
                Need an answer now?
              </h3>
              <p className="mt-1 text-white/80">
                Ivy knows the product inside out and replies instantly, day or night.
              </p>
              <ChatToggle className="mt-5 inline-flex items-center gap-2 rounded-full bg-forest-950 px-5 py-3 text-sm font-semibold hover:bg-forest-900">
                Ask Ivy{" "}
                <i className="fa-regular fa-arrow-right text-xs" />
              </ChatToggle>
            </div>
            <div className="iv-reveal overflow-hidden rounded-[32px] bg-white ring-1 ring-forest-900/10">
              <div className="iv-zoom relative h-44 overflow-hidden">
                <Image src={workshopLoftImg} alt="Iventis home base in Yaba, Lagos" className="h-full w-full object-cover" sizes="100vw" />
                {" "}
                <span className="absolute left-4 top-4 rounded-full bg-white px-3 py-1 text-xs font-bold text-forest-900">
                  <i className="fa-solid fa-location-dot mr-1 text-brand-500" />
                  Yaba, Lagos
                </span>
              </div>
              <ul className="divide-y divide-ink-100 text-[15px]">
                <li className="flex items-center gap-4 px-6 py-4">
                  <i className="fa-regular fa-envelope w-5 text-brand-500" />
                  <span className="flex-1">
                    <span className="block text-xs text-ink-500">
                      General
                    </span>
                    <b className="text-forest-900">
                      hello@iventis.co
                    </b>
                  </span>
                </li>
                <li className="flex items-center gap-4 px-6 py-4">
                  <i className="fa-regular fa-life-ring w-5 text-brand-500" />
                  <span className="flex-1">
                    <span className="block text-xs text-ink-500">
                      Support
                    </span>
                    <b className="text-forest-900">
                      help@iventis.co
                    </b>
                  </span>
                </li>
                <li className="flex items-center gap-4 px-6 py-4">
                  <i className="fa-brands fa-whatsapp w-5 text-brand-500" />
                  <span className="flex-1">
                    <span className="block text-xs text-ink-500">
                      WhatsApp
                    </span>
                    <b className="text-forest-900">
                      +234 800 IVENTIS
                    </b>
                  </span>
                </li>
              </ul>
            </div>
            <div className="iv-reveal rounded-[32px] bg-forest-900 p-7 text-white">
              <h3 className="font-display text-lg font-bold">
                How fast we reply
              </h3>
              <ul className="mt-4 space-y-3 text-sm">
                <li className="flex items-center justify-between">
                  <span className="text-white/65">
                    Demo bookings
                  </span>
                  <b>
                    Instant
                  </b>
                </li>
                <li className="flex items-center justify-between">
                  <span className="text-white/65">
                    Support
                  </span>
                  <b>
                    Under 3 hours
                  </b>
                </li>
                <li className="flex items-center justify-between">
                  <span className="text-white/65">
                    Sales
                  </span>
                  <b>
                    Same day
                  </b>
                </li>
              </ul>
              <p className="mt-5 flex items-center gap-2 border-t border-white/10 pt-4 text-xs text-white/50">
                <span className="iv-ping relative h-2 w-2 rounded-full bg-brand-300" />
                Team online now · Mon–Fri, 8:00–18:00 WAT
              </p>
            </div>
          </aside>
        </div>
        </ChoiceScope>
      </section>
    </main>
    </>
  );
}
