import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import ballroomSetupImg from "@/assets/images/ballroom-setup.jpg";
import concertHeartsImg from "@/assets/images/concert-hearts.jpg";
import dinnerSocialImg from "@/assets/images/dinner-social.jpg";
import festivalPhonesImg from "@/assets/images/festival-phones.jpg";
import meetupAudienceImg from "@/assets/images/meetup-audience.jpg";
import micImg from "@/assets/images/mic.jpg";
import peopleP1Img from "@/assets/images/people/p1.jpg";
import peopleP2Img from "@/assets/images/people/p2.jpg";
import peopleP3Img from "@/assets/images/people/p3.jpg";
import peopleP4Img from "@/assets/images/people/p4.jpg";
import peopleP5Img from "@/assets/images/people/p5.jpg";
import peopleP6Img from "@/assets/images/people/p6.jpg";
import workshopLoftImg from "@/assets/images/workshop-loft.jpg";

export const metadata: Metadata = {
  title: { absolute: "About · Iventis" },
  description: "Iventis was started by organisers who spent too many nights copying events between platforms and merging guest lists. We build the tools we wished we had.",
};

export default function AboutPage() {
  return (
    <>
    <main>
      {/* ============================================================ <AboutHero />  headline + taped photo collage ============================================================ */}
      <section className="relative isolate overflow-hidden bg-forest-950 pb-24 pt-32 text-white lg:pb-32 lg:pt-40">
        <div aria-hidden="true" className="absolute -right-40 top-0 -z-10 h-[520px] w-[520px] rounded-full bg-brand-500/20 blur-[130px]" />
        <div aria-hidden="true" className="absolute -left-20 bottom-0 -z-10 h-[360px] w-[360px] rounded-full bg-gold-400/10 blur-[110px]" />
        <div className="mx-auto grid max-w-site items-center gap-16 px-5 lg:grid-cols-[1.1fr_1fr] lg:px-8">
          <div>
            <p className="iv-reveal font-display text-sm font-bold uppercase tracking-[.2em] text-brand-300">
              About Iventis
            </p>
            <h1 className="iv-reveal mt-5 font-display text-[52px] font-bold uppercase leading-[.9] tracking-tight sm:text-8xl lg:text-[104px]">
              We&apos;ve worked
              <br />
              the{" "}
              <span className="text-gold-400">
                door
              </span>
              {" "}too.
            </h1>
            <p className="iv-reveal mt-8 max-w-xl text-lg leading-relaxed text-white/65">
              Iventis was started by people who ran meetups, conferences and dinners, and spent more nights copying events between websites than planning them. So we built the tool we wished we&apos;d had.
            </p>
          </div>
          {/* collage */}
          <div className="iv-reveal relative mx-auto h-[440px] w-full max-w-[520px] sm:h-[520px]">
            <figure className="absolute left-0 top-6 w-[58%] rotate-[-6deg] bg-white p-3 pb-12 shadow-poster">
              <Image src={meetupAudienceImg} alt="Our first meetup, 2023" className="aspect-[4/5] w-full object-cover" sizes="100vw" />
              <figcaption className="absolute bottom-3 left-4 font-display text-sm font-bold text-forest-900">
                Meetup #1 · 2023
              </figcaption>
              <span aria-hidden="true" className="absolute -top-3 left-1/2 h-6 w-20 -translate-x-1/2 rotate-3 bg-gold-300/80" />
            </figure>
            <figure className="absolute right-0 top-0 w-[50%] rotate-[5deg] bg-white p-3 pb-12 shadow-poster">
              <Image src={dinnerSocialImg} alt="Founders dinner" className="aspect-square w-full object-cover" sizes="100vw" />
              <figcaption className="absolute bottom-3 left-4 font-display text-sm font-bold text-forest-900">
                Supper club
              </figcaption>
              <span aria-hidden="true" className="absolute -top-3 left-1/2 h-6 w-20 -translate-x-1/2 -rotate-2 bg-brand-300/80" />
            </figure>
            <figure className="absolute bottom-0 right-[8%] w-[56%] rotate-[-2deg] bg-white p-3 pb-12 shadow-poster">
              <Image src={micImg} alt="Microphone on stage" className="aspect-[4/3] w-full object-cover" sizes="100vw" />
              <figcaption className="absolute bottom-3 left-4 font-display text-sm font-bold text-forest-900">
                Summit stage · 2025
              </figcaption>
              <span aria-hidden="true" className="absolute -top-3 left-1/2 h-6 w-20 -translate-x-1/2 rotate-2 bg-gold-300/80" />
            </figure>
            <div className="iv-float absolute bottom-16 left-0 z-10 rotate-[-8deg] rounded-full bg-gold-400 px-5 py-3 font-display text-sm font-bold uppercase text-forest-950 shadow-lift">
              Est. Lagos 2024
            </div>
          </div>
        </div>
      </section>
      {/* ============================================================ <Manifesto />  headline with inline photo pills ============================================================ */}
      <section className="bg-paper py-24 lg:py-36">
        <div className="mx-auto max-w-5xl px-5 lg:px-8">
          <p className="iv-reveal font-display text-[34px] font-bold leading-[1.15] tracking-tight text-forest-900 sm:text-5xl lg:text-[64px] lg:leading-[1.1]">
            We build for the people{" "}
            <span className="mx-1 inline-block h-[.8em] w-[1.9em] translate-y-[.08em] overflow-hidden rounded-full align-baseline">
              <Image src={peopleP1Img} alt="" className="h-full w-full object-cover" sizes="100vw" />
            </span>
            {" "}who turn empty rooms{" "}
            <span className="mx-1 inline-block h-[.8em] w-[1.9em] translate-y-[.08em] overflow-hidden rounded-full align-baseline">
              <Image src={ballroomSetupImg} alt="" className="h-full w-full object-cover" sizes="100vw" />
            </span>
            {" "}into{" "}
            <span className="text-brand-500">
              full ones
            </span>
            , and who deserve to spend their time on the{" "}
            <span className="mx-1 inline-block h-[.8em] w-[1.9em] translate-y-[.08em] overflow-hidden rounded-full align-baseline">
              <Image src={concertHeartsImg} alt="" className="h-full w-full object-cover" sizes="100vw" />
            </span>
            {" "}
            <span className="text-gold-500">
              moment
            </span>
            , not the admin.
          </p>
        </div>
      </section>
      {/* ============================================================ <Story />  timeline of ticket stubs ============================================================ */}
      <section className="relative overflow-hidden bg-forest-900 py-24 text-white lg:py-32">
        <div aria-hidden="true" className="absolute -left-40 top-20 h-[400px] w-[400px] rounded-full bg-brand-500/20 blur-[120px]" />
        <div className="relative mx-auto max-w-site px-5 lg:px-8">
          <div className="iv-reveal flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
            <h2 className="text-[38px] font-bold leading-[1.02] tracking-tight sm:text-6xl">
              How we got here
            </h2>
            <p className="max-w-md text-lg text-white/60">
              From one tired spreadsheet to the place organisers run everything.
            </p>
          </div>
          <ol className="relative mt-16 grid gap-6 md:grid-cols-2 xl:grid-cols-4">
            <li aria-hidden="true" className="absolute left-0 right-0 top-[38px] hidden border-t-2 border-dashed border-white/15 xl:block" />
            <li className="iv-reveal relative">
              <span className="relative z-10 grid h-[76px] w-[76px] place-items-center rounded-full bg-forest-800 font-display text-lg font-bold text-gold-400 ring-4 ring-forest-900">
                2023
              </span>
              <h3 className="mt-6 font-display text-2xl font-bold">
                The spreadsheet
              </h3>
              <p className="mt-2 text-white/60">
                Running Lagos Founders Meetup: four platforms, four guest lists and one very long Sunday every month.
              </p>
            </li>
            <li className="iv-reveal relative">
              <span className="relative z-10 grid h-[76px] w-[76px] place-items-center rounded-full bg-forest-800 font-display text-lg font-bold text-gold-400 ring-4 ring-forest-900">
                2024
              </span>
              <h3 className="mt-6 font-display text-2xl font-bold">
                Iventis is born
              </h3>
              <p className="mt-2 text-white/60">
                One place to build the event and one guest list. Twelve organiser friends try it first.
              </p>
            </li>
            <li className="iv-reveal relative">
              <span className="relative z-10 grid h-[76px] w-[76px] place-items-center rounded-full bg-forest-800 font-display text-lg font-bold text-gold-400 ring-4 ring-forest-900">
                2025
              </span>
              <h3 className="mt-6 font-display text-2xl font-bold">
                The extension
              </h3>
              <p className="mt-2 text-white/60">
                Listing on Eventbrite, Luma and Meetup goes from an hour each to a few seconds.
              </p>
            </li>
            <li className="iv-reveal relative">
              <span className="relative z-10 grid h-[76px] w-[76px] place-items-center rounded-full bg-gold-400 font-display text-lg font-bold text-forest-950 ring-4 ring-forest-900">
                2026
              </span>
              <h3 className="mt-6 font-display text-2xl font-bold">
                Two-way sync &amp; Ivy
              </h3>
              <p className="mt-2 text-white/60">
                Changes flow both ways, and an AI co-organiser joins every team.
              </p>
            </li>
          </ol>
        </div>
      </section>
      {/* ============================================================ <Values />  four principles as tickets ============================================================ */}
      <section className="bg-white py-24 lg:py-32">
        <div className="mx-auto max-w-site px-5 lg:px-8">
          <div className="iv-reveal max-w-3xl">
            <p className="font-display text-sm font-bold uppercase tracking-[.2em] text-brand-600">
              What we believe
            </p>
            <h2 className="mt-4 text-[38px] font-bold leading-[1.02] tracking-tight text-forest-900 sm:text-[56px]">
              House rules
            </h2>
          </div>
          <div className="mt-14 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            <article className="iv-reveal drop-shadow-[0_24px_30px_rgba(12,49,48,.12)]">
              <div className="iv-ticket flex h-full flex-col rounded-[28px] bg-paper p-7" style={{ "--notch": "96px" }}>
                <span className="font-display text-5xl font-bold text-forest-900/15">
                  01
                </span>
                <h3 className="mt-6 border-t-2 border-dashed border-forest-900/15 pt-6 font-display text-xl font-bold text-forest-900">
                  Your guests are yours
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-ink-500">
                  We never market to your contacts. Export everything, any time.
                </p>
              </div>
            </article>
            <article className="iv-reveal drop-shadow-[0_24px_30px_rgba(12,49,48,.25)]">
              <div className="iv-ticket flex h-full flex-col rounded-[28px] bg-forest-900 p-7 text-white" style={{ "--notch": "96px" }}>
                <span className="font-display text-5xl font-bold text-white/15">
                  02
                </span>
                <h3 className="mt-6 border-t-2 border-dashed border-white/15 pt-6 font-display text-xl font-bold">
                  Nothing goes live without you
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-white/60">
                  Automation does the typing. You make the calls.
                </p>
              </div>
            </article>
            <article className="iv-reveal drop-shadow-[0_24px_30px_rgba(232,176,75,.35)]">
              <div className="iv-ticket flex h-full flex-col rounded-[28px] bg-gold-400 p-7 text-forest-950" style={{ "--notch": "96px" }}>
                <span className="font-display text-5xl font-bold text-forest-950/20">
                  03
                </span>
                <h3 className="mt-6 border-t-2 border-dashed border-forest-950/20 pt-6 font-display text-xl font-bold">
                  Built for the real venue
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-forest-950/70">
                  Weak signal, cheap phones, Naira payments. We design for Lagos first.
                </p>
              </div>
            </article>
            <article className="iv-reveal drop-shadow-[0_24px_30px_rgba(12,49,48,.12)]">
              <div className="iv-ticket flex h-full flex-col rounded-[28px] bg-paper p-7" style={{ "--notch": "96px" }}>
                <span className="font-display text-5xl font-bold text-forest-900/15">
                  04
                </span>
                <h3 className="mt-6 border-t-2 border-dashed border-forest-900/15 pt-6 font-display text-xl font-bold text-forest-900">
                  Fewer tabs, more room
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-ink-500">
                  If a feature adds work instead of removing it, it doesn&apos;t ship.
                </p>
              </div>
            </article>
          </div>
        </div>
      </section>
      {/* ============================================================ <NumbersBand /> ============================================================ */}
      <section className="relative isolate overflow-hidden py-28 text-white">
        <Image src={festivalPhonesImg} alt="" className="absolute inset-0 -z-20 h-full w-full object-cover" sizes="100vw" />
        <div aria-hidden="true" className="absolute inset-0 -z-10 bg-forest-950/85" />
        <div className="mx-auto grid max-w-site grid-cols-2 gap-y-12 px-5 text-center lg:grid-cols-4 lg:px-8">
          <div className="iv-reveal">
            <p className="font-display text-5xl font-bold text-gold-400 sm:text-7xl">
              2,400
            </p>
            <p className="mt-2 text-white/60">
              organisers
            </p>
          </div>
          <div className="iv-reveal">
            <p className="font-display text-5xl font-bold text-brand-300 sm:text-7xl">
              18k
            </p>
            <p className="mt-2 text-white/60">
              events run
            </p>
          </div>
          <div className="iv-reveal">
            <p className="font-display text-5xl font-bold text-gold-400 sm:text-7xl">
              1.1M
            </p>
            <p className="mt-2 text-white/60">
              guests checked in
            </p>
          </div>
          <div className="iv-reveal">
            <p className="font-display text-5xl font-bold text-brand-300 sm:text-7xl">
              14
            </p>
            <p className="mt-2 text-white/60">
              countries
            </p>
          </div>
        </div>
        <p className="mt-12 text-center text-xs text-white/35">
          Illustrative figures for the design phase.
        </p>
      </section>
      {/* ============================================================ <Team />  portraits ============================================================ */}
      <section className="bg-paper py-24 lg:py-32">
        <div className="mx-auto max-w-site px-5 lg:px-8">
          <div className="iv-reveal flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
            <div>
              <p className="font-display text-sm font-bold uppercase tracking-[.2em] text-brand-600">
                The crew
              </p>
              <h2 className="mt-4 text-[38px] font-bold leading-[1.02] tracking-tight text-forest-900 sm:text-[56px]">
                Small team, many events
              </h2>
            </div>
            <p className="max-w-md text-lg text-ink-500">
              Every one of us has run an event. Most of us still do.
            </p>
          </div>
          <ul className="mt-14 grid grid-cols-2 gap-4 sm:gap-6 lg:grid-cols-3">
            <li className="iv-reveal group">
              <div className="iv-zoom relative aspect-[4/5] overflow-hidden rounded-[28px]">
                <Image src={peopleP1Img} alt="Ifeoma Okeke" className="h-full w-full object-cover" sizes="100vw" />
                <div className="absolute inset-0 bg-gradient-to-t from-forest-950/85 via-transparent to-transparent" />
                <div className="absolute inset-x-5 bottom-5 text-white">
                  <p className="font-display text-xl font-bold sm:text-2xl">
                    Ifeoma Okeke
                  </p>
                  <p className="text-sm text-white/70">
                    Co-founder &amp; CEO
                  </p>
                </div>
                <span className="absolute right-4 top-4 rounded-full bg-gold-400 px-3 py-1 text-xs font-bold text-forest-950">
                  Ran 60+ meetups
                </span>
              </div>
            </li>
            <li className="iv-reveal group lg:mt-12">
              <div className="iv-zoom relative aspect-[4/5] overflow-hidden rounded-[28px]">
                <Image src={peopleP6Img} alt="Tunde Adebayo" className="h-full w-full object-cover object-top" sizes="100vw" />
                <div className="absolute inset-0 bg-gradient-to-t from-forest-950/85 via-transparent to-transparent" />
                <div className="absolute inset-x-5 bottom-5 text-white">
                  <p className="font-display text-xl font-bold sm:text-2xl">
                    Tunde Adebayo
                  </p>
                  <p className="text-sm text-white/70">
                    Co-founder &amp; CTO
                  </p>
                </div>
              </div>
            </li>
            <li className="iv-reveal group">
              <div className="iv-zoom relative aspect-[4/5] overflow-hidden rounded-[28px]">
                <Image src={peopleP2Img} alt="Rafael Santos" className="h-full w-full object-cover" sizes="100vw" />
                <div className="absolute inset-0 bg-gradient-to-t from-forest-950/85 via-transparent to-transparent" />
                <div className="absolute inset-x-5 bottom-5 text-white">
                  <p className="font-display text-xl font-bold sm:text-2xl">
                    Rafael Santos
                  </p>
                  <p className="text-sm text-white/70">
                    Head of Design
                  </p>
                </div>
              </div>
            </li>
            <li className="iv-reveal group lg:-mt-12">
              <div className="iv-zoom relative aspect-[4/5] overflow-hidden rounded-[28px]">
                <Image src={peopleP3Img} alt="Sofia Marin" className="h-full w-full object-cover" sizes="100vw" />
                <div className="absolute inset-0 bg-gradient-to-t from-forest-950/85 via-transparent to-transparent" />
                <div className="absolute inset-x-5 bottom-5 text-white">
                  <p className="font-display text-xl font-bold sm:text-2xl">
                    Sofia Marin
                  </p>
                  <p className="text-sm text-white/70">
                    Organiser Success
                  </p>
                </div>
              </div>
            </li>
            <li className="iv-reveal group">
              <div className="iv-zoom relative aspect-[4/5] overflow-hidden rounded-[28px]">
                <Image src={peopleP4Img} alt="Daniel Weiss" className="h-full w-full object-cover" sizes="100vw" />
                <div className="absolute inset-0 bg-gradient-to-t from-forest-950/85 via-transparent to-transparent" />
                <div className="absolute inset-x-5 bottom-5 text-white">
                  <p className="font-display text-xl font-bold sm:text-2xl">
                    Daniel Weiss
                  </p>
                  <p className="text-sm text-white/70">
                    Sync &amp; Extension
                  </p>
                </div>
              </div>
            </li>
            <li className="iv-reveal group lg:-mt-12">
              <div className="iv-zoom relative aspect-[4/5] overflow-hidden rounded-[28px]">
                <Image src={peopleP5Img} alt="Clara Byrne" className="h-full w-full object-cover" sizes="100vw" />
                <div className="absolute inset-0 bg-gradient-to-t from-forest-950/85 via-transparent to-transparent" />
                <div className="absolute inset-x-5 bottom-5 text-white">
                  <p className="font-display text-xl font-bold sm:text-2xl">
                    Clara Byrne
                  </p>
                  <p className="text-sm text-white/70">
                    Growth
                  </p>
                </div>
              </div>
            </li>
          </ul>
        </div>
      </section>
      {/* ============================================================ <Careers /> ============================================================ */}
      <section className="bg-white px-4 py-4">
        <div className="mx-auto grid max-w-site overflow-hidden rounded-[44px] bg-forest-900 text-white lg:grid-cols-2">
          <div className="iv-zoom relative min-h-[320px] overflow-hidden">
            <Image src={workshopLoftImg} alt="The Iventis team workshop in Lagos" className="absolute inset-0 h-full w-full object-cover" sizes="100vw" />
            <div className="absolute inset-0 bg-gradient-to-t from-forest-900/70 to-transparent lg:bg-gradient-to-r lg:from-transparent lg:to-forest-900" />
          </div>
          <div className="p-8 sm:p-14">
            <p className="font-display text-sm font-bold uppercase tracking-[.2em] text-gold-400">
              Careers
            </p>
            <h2 className="mt-4 text-[34px] font-bold leading-[1.05] tracking-tight sm:text-5xl">
              Join the crew
            </h2>
            <p className="mt-5 max-w-md text-white/65">
              Remote across Africa and Europe, with a home base in Yaba, Lagos. We meet up four times a year, at events we help run.
            </p>
            <ul className="mt-8 divide-y divide-white/10 border-y border-white/10">
              <li>
                <Link href="/contact?topic=careers" className="flex items-center justify-between gap-4 py-4 transition hover:text-gold-400">
                  <span>
                    <b className="block">
                      Senior frontend engineer
                    </b>
                    <span className="text-sm text-white/50">
                      Remote · Full time
                    </span>
                  </span>
                  <i className="fa-regular fa-arrow-right" />
                </Link>
              </li>
              <li>
                <Link href="/contact?topic=careers" className="flex items-center justify-between gap-4 py-4 transition hover:text-gold-400">
                  <span>
                    <b className="block">
                      Organiser success lead
                    </b>
                    <span className="text-sm text-white/50">
                      Lagos · Full time
                    </span>
                  </span>
                  <i className="fa-regular fa-arrow-right" />
                </Link>
              </li>
              <li>
                <Link href="/contact?topic=careers" className="flex items-center justify-between gap-4 py-4 transition hover:text-gold-400">
                  <span>
                    <b className="block">
                      Browser extension engineer
                    </b>
                    <span className="text-sm text-white/50">
                      Remote · Contract
                    </span>
                  </span>
                  <i className="fa-regular fa-arrow-right" />
                </Link>
              </li>
            </ul>
            <Link href="/signup" className="mt-10 inline-flex items-center gap-2.5 rounded-full bg-gold-400 px-7 py-4 font-semibold text-forest-950 shadow-gold transition hover:bg-gold-300">
              Or start organising{" "}
              <i className="fa-regular fa-arrow-right" />
            </Link>
          </div>
        </div>
      </section>
    </main>
    </>
  );
}
