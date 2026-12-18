import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { ChatToggle } from "@/components/site/ChatToggle";
import { ChoiceOption, ChoiceScope, ChoiceText } from "@/components/ui/choice";
import audienceDarkImg from "@/assets/images/audience-dark.jpg";
import ballroomSetupImg from "@/assets/images/ballroom-setup.jpg";
import concertHeartsImg from "@/assets/images/concert-hearts.jpg";
import confettiImg from "@/assets/images/confetti.jpg";
import dinnerSocialImg from "@/assets/images/dinner-social.jpg";
import festivalPhonesImg from "@/assets/images/festival-phones.jpg";
import hallCrowdImg from "@/assets/images/hall-crowd.jpg";
import keynoteScreenImg from "@/assets/images/keynote-screen.jpg";
import meetupAudienceImg from "@/assets/images/meetup-audience.jpg";
import micImg from "@/assets/images/mic.jpg";
import panelGalleryImg from "@/assets/images/panel-gallery.jpg";
import peopleP1Img from "@/assets/images/people/p1.jpg";
import peopleP2Img from "@/assets/images/people/p2.jpg";
import peopleP3Img from "@/assets/images/people/p3.jpg";
import peopleP4Img from "@/assets/images/people/p4.jpg";
import peopleP5Img from "@/assets/images/people/p5.jpg";
import peopleP6Img from "@/assets/images/people/p6.jpg";
import workshopLoftImg from "@/assets/images/workshop-loft.jpg";

export const metadata: Metadata = {
  title: { absolute: "Iventis · Run the whole show from one place" },
  description: "Iventis is the event operating system. Create your event once, list it on Eventbrite, Luma, Meetup and more, take registrations on your own page, automate follow-up emails and keep every guest for the next event.",
};

export default function HomePage() {
  return (
    <>
    <main>
      {/* ============================================================ <Hero />  stage-lit, poster fan of real events ============================================================ */}
      <section className="relative isolate overflow-hidden bg-forest-950 pb-16 pt-28 text-white sm:pb-20 lg:pt-32">
        {/* backdrop photo + light */}
        <Image preload src={concertHeartsImg} alt="" className="absolute inset-0 -z-20 h-full w-full object-cover opacity-25" sizes="100vw" />
        <div aria-hidden="true" className="absolute inset-0 -z-10 bg-gradient-to-b from-forest-950/70 via-forest-950/85 to-forest-950" />
        <div aria-hidden="true" className="absolute left-1/2 top-0 -z-10 h-[600px] w-[900px] -translate-x-1/2 rounded-full bg-brand-500/25 blur-[120px]" />
        <div aria-hidden="true" className="absolute -right-40 top-1/3 -z-10 h-[420px] w-[420px] rounded-full bg-gold-400/15 blur-[110px]" />
        <div className="mx-auto max-w-site px-5 text-center lg:px-8">
          <a href="#sync" className="iv-reveal inline-flex items-center gap-3 rounded-full border border-white/15 bg-white/5 py-1.5 pl-1.5 pr-4 text-sm text-white/80 backdrop-blur transition hover:border-brand-300/50">
            <span className="rounded-full bg-brand-500 px-2.5 py-0.5 text-xs font-semibold text-white">
              New
            </span>
            {" "}Publish to Eventbrite, Luma &amp; Meetup in one click{" "}
            <i className="fa-regular fa-arrow-right text-xs" />
          </a>
          <h1 className="iv-reveal mx-auto mt-8 max-w-6xl font-display text-[44px] font-bold uppercase leading-[.95] tracking-tight sm:text-7xl lg:text-[88px] xl:text-[96px]">
            Run the whole show
            <span className="block bg-gradient-to-r from-brand-300 via-brand-200 to-gold-300 bg-clip-text text-transparent">
              from one place
            </span>
          </h1>
          <p className="iv-reveal mx-auto mt-7 max-w-2xl text-lg leading-relaxed text-white/65 sm:text-xl">
            Create your event once. Iventis lists it on every platform, fills your own registration page, sends the follow-ups and keeps every guest for the next one.
          </p>
          <div className="iv-reveal mt-10 flex flex-wrap items-center justify-center gap-4">
            <Link href="/signup" className="inline-flex items-center gap-2.5 rounded-full bg-gold-400 px-8 py-4 text-base font-semibold text-forest-950 shadow-gold transition hover:-translate-y-0.5 hover:bg-gold-300">
              Start organising free{" "}
              <i className="fa-regular fa-arrow-right" />
            </Link>
            <a href="#journey" className="inline-flex items-center gap-3 rounded-full border border-white/20 px-6 py-4 font-medium text-white transition hover:bg-white/10">
              <i className="fa-solid fa-circle-play text-xl text-brand-300" />
              {" "}Watch the 90-second tour
            </a>
          </div>
          {/* poster fan */}
          <div className="relative mx-auto mt-14 h-[440px] max-w-5xl sm:mt-16 sm:h-[500px]">
            {/* left poster */}
            <article className="iv-zoom absolute left-[2%] top-12 hidden h-[400px] w-[290px] -rotate-[7deg] overflow-hidden rounded-[28px] shadow-poster ring-1 ring-white/10 md:block lg:left-[6%]">
              <Image src={keynoteScreenImg} alt="Speaker on stage at a product conference" className="h-full w-full object-cover" sizes="100vw" />
              <div className="absolute inset-0 bg-gradient-to-t from-forest-950 via-forest-950/20 to-transparent" />
              <span className="absolute left-4 top-4 rounded-full bg-white/90 px-3 py-1 text-xs font-bold uppercase text-forest-900">
                Mar 14
              </span>
              <div className="absolute inset-x-5 bottom-5 text-left">
                <p className="text-xs font-medium uppercase tracking-widest text-brand-300">
                  Conference
                </p>
                <h3 className="mt-1 text-2xl font-bold leading-tight">
                  Lagos Product Summit
                </h3>
                <p className="mt-2 text-sm text-white/60">
                  412 going · 4 platforms
                </p>
              </div>
            </article>
            {/* right poster */}
            <article className="iv-zoom absolute right-[2%] top-12 hidden h-[400px] w-[290px] rotate-[7deg] overflow-hidden rounded-[28px] shadow-poster ring-1 ring-white/10 md:block lg:right-[6%]">
              <Image src={dinnerSocialImg} alt="Guests talking over dinner at a long table" className="h-full w-full object-cover" sizes="100vw" />
              <div className="absolute inset-0 bg-gradient-to-t from-forest-950 via-forest-950/20 to-transparent" />
              <span className="absolute left-4 top-4 rounded-full bg-white/90 px-3 py-1 text-xs font-bold uppercase text-forest-900">
                Apr 03
              </span>
              <div className="absolute inset-x-5 bottom-5 text-left">
                <p className="text-xs font-medium uppercase tracking-widest text-gold-300">
                  Dinner
                </p>
                <h3 className="mt-1 text-2xl font-bold leading-tight">
                  Founders Supper Club
                </h3>
                <p className="mt-2 text-sm text-white/60">
                  48 seats · 6 left
                </p>
              </div>
            </article>
            {/* centre poster */}
            <article className="iv-zoom absolute left-1/2 top-0 z-10 h-[420px] w-[min(300px,calc(100vw-40px))] -translate-x-1/2 overflow-hidden rounded-[30px] shadow-poster ring-1 ring-white/15 sm:h-[480px] sm:w-[350px]">
              <Image src={festivalPhonesImg} alt="Crowd filming a stage under pink and orange lights" className="h-full w-full object-cover" sizes="100vw" />
              <div className="absolute inset-0 bg-gradient-to-t from-forest-950 via-forest-950/10 to-transparent" />
              <div className="absolute left-4 right-4 top-4 flex items-center justify-between">
                <span className="rounded-full bg-gold-400 px-3 py-1 text-xs font-bold uppercase text-forest-950">
                  Sat · Feb 22
                </span>
                <span className="flex items-center gap-1.5 rounded-full bg-forest-950/70 px-3 py-1 text-xs font-medium backdrop-blur">
                  <span className="iv-ping relative h-2 w-2 rounded-full bg-brand-300" />
                  Selling fast
                </span>
              </div>
              <div className="absolute inset-x-6 bottom-6 text-left">
                <p className="text-xs font-medium uppercase tracking-widest text-brand-300">
                  Live music
                </p>
                <h3 className="mt-1 text-3xl font-bold leading-tight">
                  Afro Nights Live
                </h3>
                <p className="mt-1 text-sm text-white/60">
                  Eko Convention Centre, Lagos
                </p>
                <div className="mt-4 flex items-center justify-between border-t border-dashed border-white/25 pt-4">
                  <div className="flex -space-x-2">
                    <Image src={peopleP1Img} alt="" className="h-8 w-8 rounded-full object-cover ring-2 ring-forest-950" sizes="32px" />
                    <Image src={peopleP3Img} alt="" className="h-8 w-8 rounded-full object-cover ring-2 ring-forest-950" sizes="32px" />
                    <Image src={peopleP2Img} alt="" className="h-8 w-8 rounded-full object-cover ring-2 ring-forest-950" sizes="32px" />
                    <span className="grid h-8 w-8 place-items-center rounded-full bg-brand-500 text-[10px] font-bold ring-2 ring-forest-950">
                      +1.2k
                    </span>
                  </div>
                  <span className="rounded-full bg-white px-4 py-2 text-xs font-bold text-forest-950">
                    Get tickets
                  </span>
                </div>
              </div>
            </article>
            {/* floating proof chips */}
            <div className="iv-float absolute left-0 top-0 z-20 hidden items-center gap-3 rounded-2xl bg-white px-4 py-3 text-left text-forest-950 shadow-poster sm:flex lg:left-[14%] lg:top-[-12px]">
              <span className="grid h-10 w-10 place-items-center rounded-xl bg-[#F05537] text-sm font-bold text-white">
                eb
              </span>
              <span>
                <b className="block text-sm">
                  Listed on Eventbrite
                </b>
                <span className="text-xs text-ink-500">
                  filled by the extension in 8s
                </span>
              </span>
              {" "}
              <i className="fa-solid fa-circle-check ml-1 text-brand-500" />
            </div>
            <div className="iv-float-2 absolute right-0 top-[20%] z-20 hidden items-center gap-3 rounded-2xl bg-forest-800/90 px-4 py-3 text-left shadow-poster ring-1 ring-white/10 backdrop-blur sm:flex lg:right-[1%]">
              <span className="grid h-10 w-10 place-items-center rounded-xl bg-gold-400 text-forest-950">
                <i className="fa-regular fa-paper-plane-top" />
              </span>
              <span>
                <b className="block text-sm">
                  Reminder sent to 864 guests
                </b>
                <span className="text-xs text-white/55">
                  72% opened in 3 hours
                </span>
              </span>
            </div>
            <div className="iv-float absolute left-0 top-[46%] z-20 hidden items-center gap-3 rounded-2xl bg-brand-500 px-4 py-3 text-left shadow-poster lg:flex">
              <i className="fa-regular fa-arrow-trend-up text-lg" />
              {" "}
              <span>
                <b className="block text-sm">
                  +38 registrations today
                </b>
                <span className="text-xs text-white/75">
                  from 4 platforms, 1 list
                </span>
              </span>
            </div>
          </div>
        </div>
      </section>
      {/* ============================================================ <SyncHub />  one event, every platform, two-way ============================================================ */}
      <section id="sync" className="bg-paper py-24 lg:py-32">
        <div className="mx-auto grid max-w-site items-center gap-16 px-5 lg:grid-cols-2 lg:px-8">
          <div className="iv-reveal">
            <p className="font-display text-sm font-bold uppercase tracking-[.2em] text-brand-600">
              Platform sync
            </p>
            <h2 className="mt-4 text-[38px] font-bold leading-[1.02] tracking-tight text-forest-900 sm:text-6xl">
              Write it once.
              <br />
              <span className="text-brand-500">
                It shows up everywhere.
              </span>
            </h2>
            <p className="mt-6 max-w-lg text-lg leading-relaxed text-ink-500">
              Your event lives in Iventis. The Iventis browser extension takes it to every listing site you use, and brings every registration back. Change the venue once and every listing updates.
            </p>
            <ol className="mt-10 space-y-5">
              <li className="flex gap-5">
                <span className="font-display text-4xl font-bold leading-none text-forest-900/15">
                  01
                </span>
                <div>
                  <h3 className="text-lg font-bold text-forest-900">
                    Build the event in Iventis
                  </h3>
                  <p className="text-ink-500">
                    Tickets, venue, agenda, speakers, images. Every field the big sites ask for.
                  </p>
                </div>
              </li>
              <li className="flex gap-5">
                <span className="font-display text-4xl font-bold leading-none text-forest-900/15">
                  02
                </span>
                <div>
                  <h3 className="text-lg font-bold text-forest-900">
                    Press publish on any platform
                  </h3>
                  <p className="text-ink-500">
                    The extension fills in the form while you watch. You approve, it goes live.
                  </p>
                </div>
              </li>
              <li className="flex gap-5">
                <span className="font-display text-4xl font-bold leading-none text-forest-900/15">
                  03
                </span>
                <div>
                  <h3 className="text-lg font-bold text-forest-900">
                    Every sign-up comes home
                  </h3>
                  <p className="text-ink-500">
                    Registrations from all platforms merge into one list, duplicates removed.
                  </p>
                </div>
              </li>
            </ol>
            <div className="mt-10 flex flex-wrap items-center gap-3">
              <a href="#" className="inline-flex items-center gap-2.5 rounded-full bg-forest-900 px-6 py-3.5 font-semibold text-white transition hover:bg-forest-800">
                <i className="fa-brands fa-chrome text-gold-400" />
                {" "}Add to Chrome, it&apos;s free
              </a>
              <a href="#" className="inline-flex items-center gap-2.5 rounded-full border border-forest-900/15 px-5 py-3.5 font-medium text-forest-900 transition hover:border-forest-900/40">
                <i className="fa-brands fa-edge" />
                {" "}Edge
              </a>
            </div>
          </div>
          {/* hub diagram */}
          <div className="iv-reveal relative mx-auto aspect-square w-full max-w-[540px]">
            <div aria-hidden="true" className="absolute inset-[6%] rounded-full border border-dashed border-forest-900/15" />
            <div aria-hidden="true" className="absolute inset-[24%] rounded-full border border-forest-900/10 bg-white/40" />
            <svg aria-hidden="true" className="absolute inset-0 h-full w-full" viewBox="0 0 100 100" preserveAspectRatio="none">
              <g stroke="#0E8F62" strokeWidth="1.6" fill="none" className="iv-dash">
                <line x1="50" y1="50" x2="50" y2="8" vectorEffect="non-scaling-stroke" />
                {" "}
                <line x1="50" y1="50" x2="88" y2="29" vectorEffect="non-scaling-stroke" />
                {" "}
                <line x1="50" y1="50" x2="88" y2="71" vectorEffect="non-scaling-stroke" />
                {" "}
                <line x1="50" y1="50" x2="50" y2="92" vectorEffect="non-scaling-stroke" />
                {" "}
                <line x1="50" y1="50" x2="12" y2="71" vectorEffect="non-scaling-stroke" />
                {" "}
                <line x1="50" y1="50" x2="12" y2="29" vectorEffect="non-scaling-stroke" />
              </g>
            </svg>
            <div className="absolute left-1/2 top-1/2 grid h-[30%] w-[30%] -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-forest-900 text-center shadow-lift ring-8 ring-paper">
              <div>
                <span className="mx-auto grid h-11 w-11 place-items-center rounded-full bg-gold-400 text-lg text-forest-950">
                  <i className="fa-solid fa-ticket-simple -rotate-12" />
                </span>
                <p className="mt-2 font-display text-lg font-bold text-white">
                  iventis
                </p>
                <p className="hidden text-[10px] uppercase tracking-widest text-brand-300 sm:block">
                  source of truth
                </p>
              </div>
            </div>
            <div className="absolute -translate-x-1/2 -translate-y-1/2" style={{ left: "50%", top: "8%" }}>
              <div className="flex items-center gap-2 rounded-full bg-white p-1.5 shadow-lift sm:py-2 sm:pl-2 sm:pr-4">
                <span className="grid h-8 w-8 place-items-center rounded-full bg-[#F05537] text-xs font-bold text-white">
                  eb
                </span>
                <span className="text-sm font-semibold text-forest-900 hidden sm:inline">
                  Eventbrite
                </span>
              </div>
            </div>
            <div className="absolute -translate-x-1/2 -translate-y-1/2" style={{ left: "86%", top: "29%" }}>
              <div className="flex items-center gap-2 rounded-full bg-white p-1.5 shadow-lift sm:py-2 sm:pl-2 sm:pr-4">
                <span className="grid h-8 w-8 place-items-center rounded-full bg-forest-950 text-xs font-bold text-white">
                  lu
                </span>
                <span className="text-sm font-semibold text-forest-900 hidden sm:inline">
                  Luma
                </span>
              </div>
            </div>
            <div className="absolute -translate-x-1/2 -translate-y-1/2" style={{ left: "86%", top: "71%" }}>
              <div className="flex items-center gap-2 rounded-full bg-white p-1.5 shadow-lift sm:py-2 sm:pl-2 sm:pr-4">
                <span className="grid h-8 w-8 place-items-center rounded-full bg-[#ED1C40] text-white">
                  <i className="fa-brands fa-meetup" />
                </span>
                <span className="text-sm font-semibold text-forest-900 hidden sm:inline">
                  Meetup
                </span>
              </div>
            </div>
            <div className="absolute -translate-x-1/2 -translate-y-1/2" style={{ left: "50%", top: "92%" }}>
              <div className="flex items-center gap-2 rounded-full bg-gold-400 p-1.5 shadow-lift sm:py-2 sm:pl-2 sm:pr-4">
                <span className="grid h-8 w-8 place-items-center rounded-full bg-forest-950 text-gold-400">
                  <i className="fa-regular fa-globe" />
                </span>
                <span className="text-sm font-semibold text-forest-950 hidden sm:inline">
                  Your page
                </span>
              </div>
            </div>
            <div className="absolute -translate-x-1/2 -translate-y-1/2" style={{ left: "14%", top: "71%" }}>
              <div className="flex items-center gap-2 rounded-full bg-white p-1.5 shadow-lift sm:py-2 sm:pl-2 sm:pr-4">
                <span className="grid h-8 w-8 place-items-center rounded-full bg-[#1877F2] text-white">
                  <i className="fa-brands fa-facebook-f" />
                </span>
                <span className="text-sm font-semibold text-forest-900 hidden sm:inline">
                  Facebook
                </span>
              </div>
            </div>
            <div className="absolute -translate-x-1/2 -translate-y-1/2" style={{ left: "14%", top: "29%" }}>
              <div className="flex items-center gap-2 rounded-full bg-white p-1.5 shadow-lift sm:py-2 sm:pl-2 sm:pr-4">
                <span className="grid h-8 w-8 place-items-center rounded-full bg-[#0A66C2] text-white">
                  <i className="fa-brands fa-linkedin-in" />
                </span>
                <span className="text-sm font-semibold text-forest-900 hidden sm:inline">
                  LinkedIn
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>
      {/* ============================================================ <JourneyTickets />  five stops, each a ticket ============================================================ */}
      <section id="journey" className="relative overflow-hidden bg-forest-900 py-24 text-white lg:py-32">
        <div aria-hidden="true" className="absolute -left-40 top-20 h-[400px] w-[400px] rounded-full bg-brand-500/20 blur-[120px]" />
        <div className="relative mx-auto max-w-site px-5 lg:px-8">
          <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
            <div className="iv-reveal">
              <p className="font-display text-sm font-bold uppercase tracking-[.2em] text-brand-300">
                How it works
              </p>
              <h2 className="mt-4 text-[38px] font-bold leading-[1.02] tracking-tight sm:text-6xl">
                Five stops.
                <br />
                One ticket.
              </h2>
            </div>
            <p className="iv-reveal max-w-md text-lg text-white/60">
              From the first draft to the last thank-you, Iventis carries your event through every stage, so nothing falls through the cracks.
            </p>
          </div>
          <div className="iv-noscroll -mx-5 mt-14 flex snap-x snap-mandatory gap-5 overflow-x-auto px-5 pb-4 xl:mx-0 xl:grid xl:grid-cols-5 xl:overflow-visible xl:px-0">
            <article className="iv-reveal w-[260px] shrink-0 snap-start drop-shadow-[0_30px_40px_rgba(0,0,0,.35)] xl:w-auto">
              <div className="iv-ticket h-full overflow-hidden rounded-3xl bg-paper text-forest-900" style={{ "--notch": "200px" }}>
                <div className="iv-zoom relative h-[200px] overflow-hidden">
                  <Image src={workshopLoftImg} alt="Organiser presenting in a loft workshop" className="h-full w-full object-cover" sizes="100vw" />
                  <span className="absolute left-3 top-3 rounded-full bg-gold-400 px-2.5 py-1 font-display text-xs font-bold text-forest-950">
                    01
                  </span>
                </div>
                <div className="border-t-2 border-dashed border-forest-900/20 p-5">
                  <p className="text-xs font-bold uppercase tracking-widest text-brand-600">
                    Create
                  </p>
                  <h3 className="mt-1 text-xl font-bold">
                    Build the event
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-ink-500">
                    Every detail in one form, with AI to draft the description.
                  </p>
                </div>
              </div>
            </article>
            <article className="iv-reveal w-[260px] shrink-0 snap-start drop-shadow-[0_30px_40px_rgba(0,0,0,.35)] xl:w-auto">
              <div className="iv-ticket h-full overflow-hidden rounded-3xl bg-paper text-forest-900" style={{ "--notch": "200px" }}>
                <div className="iv-zoom relative h-[200px] overflow-hidden">
                  <Image src={keynoteScreenImg} alt="Keynote on a large screen" className="h-full w-full object-cover" sizes="100vw" />
                  <span className="absolute left-3 top-3 rounded-full bg-gold-400 px-2.5 py-1 font-display text-xs font-bold text-forest-950">
                    02
                  </span>
                </div>
                <div className="border-t-2 border-dashed border-forest-900/20 p-5">
                  <p className="text-xs font-bold uppercase tracking-widest text-brand-600">
                    Publish
                  </p>
                  <h3 className="mt-1 text-xl font-bold">
                    List it everywhere
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-ink-500">
                    Eventbrite, Luma, Meetup and more through the extension.
                  </p>
                </div>
              </div>
            </article>
            <article className="iv-reveal w-[260px] shrink-0 snap-start drop-shadow-[0_30px_40px_rgba(0,0,0,.35)] xl:w-auto">
              <div className="iv-ticket h-full overflow-hidden rounded-3xl bg-gold-400 text-forest-950" style={{ "--notch": "200px" }}>
                <div className="iv-zoom relative h-[200px] overflow-hidden">
                  <Image src={hallCrowdImg} alt="Full hall of guests at an event" className="h-full w-full object-cover" sizes="100vw" />
                  <span className="absolute left-3 top-3 rounded-full bg-forest-950 px-2.5 py-1 font-display text-xs font-bold text-gold-400">
                    03
                  </span>
                </div>
                <div className="border-t-2 border-dashed border-forest-950/25 p-5">
                  <p className="text-xs font-bold uppercase tracking-widest text-forest-800">
                    Register
                  </p>
                  <h3 className="mt-1 text-xl font-bold">
                    Fill the room
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-forest-900/70">
                    Your own page plus every platform&apos;s sign-ups, in one list.
                  </p>
                </div>
              </div>
            </article>
            <article className="iv-reveal w-[260px] shrink-0 snap-start drop-shadow-[0_30px_40px_rgba(0,0,0,.35)] xl:w-auto">
              <div className="iv-ticket h-full overflow-hidden rounded-3xl bg-paper text-forest-900" style={{ "--notch": "200px" }}>
                <div className="iv-zoom relative h-[200px] overflow-hidden">
                  <Image src={micImg} alt="Microphone in front of an audience" className="h-full w-full object-cover" sizes="100vw" />
                  <span className="absolute left-3 top-3 rounded-full bg-gold-400 px-2.5 py-1 font-display text-xs font-bold text-forest-950">
                    04
                  </span>
                </div>
                <div className="border-t-2 border-dashed border-forest-900/20 p-5">
                  <p className="text-xs font-bold uppercase tracking-widest text-brand-600">
                    Engage
                  </p>
                  <h3 className="mt-1 text-xl font-bold">
                    Follow up on autopilot
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-ink-500">
                    Confirmations, reminders and day-of details from your templates.
                  </p>
                </div>
              </div>
            </article>
            <article className="iv-reveal w-[260px] shrink-0 snap-start drop-shadow-[0_30px_40px_rgba(0,0,0,.35)] xl:w-auto">
              <div className="iv-ticket h-full overflow-hidden rounded-3xl bg-paper text-forest-900" style={{ "--notch": "200px" }}>
                <div className="iv-zoom relative h-[200px] overflow-hidden">
                  <Image src={dinnerSocialImg} alt="Guests at an after-event dinner" className="h-full w-full object-cover" sizes="100vw" />
                  <span className="absolute left-3 top-3 rounded-full bg-gold-400 px-2.5 py-1 font-display text-xs font-bold text-forest-950">
                    05
                  </span>
                </div>
                <div className="border-t-2 border-dashed border-forest-900/20 p-5">
                  <p className="text-xs font-bold uppercase tracking-widest text-brand-600">
                    Grow
                  </p>
                  <h3 className="mt-1 text-xl font-bold">
                    Keep the crowd
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-ink-500">
                    Thank-yous, surveys and a contact list for the next event.
                  </p>
                </div>
              </div>
            </article>
          </div>
        </div>
      </section>
      {/* ============================================================ <FeatureRegistration />  photo-led page builder + domain switcher ============================================================ */}
      <section id="features" className="bg-white py-24 lg:py-32">
        <ChoiceScope name="domain" initial="iventis.co/e/product-summit">
        <div className="mx-auto grid max-w-site items-center gap-16 px-5 lg:grid-cols-[1.1fr_1fr] lg:px-8">
          <div className="iv-reveal relative">
            <div className="iv-zoom relative h-[380px] overflow-hidden rounded-[36px] sm:h-[520px]">
              <Image src={ballroomSetupImg} alt="Conference hall set up with round tables and screens" className="h-full w-full object-cover" sizes="100vw" />
              <div className="absolute inset-0 bg-gradient-to-tr from-forest-950/70 via-forest-950/10 to-transparent" />
            </div>
            <div className="absolute -bottom-10 right-4 w-[88%] overflow-hidden rounded-3xl bg-white shadow-poster ring-1 ring-ink-100 sm:right-[-24px] sm:w-[380px]">
              <div className="flex items-center gap-2 border-b border-ink-100 bg-paper px-4 py-2.5">
                <span className="flex gap-1.5">
                  <i className="h-2.5 w-2.5 rounded-full bg-[#FF5F57]" />
                  <i className="h-2.5 w-2.5 rounded-full bg-[#FEBC2E]" />
                  <i className="h-2.5 w-2.5 rounded-full bg-[#28C840]" />
                </span>
                <span className="ml-2 flex flex-1 items-center gap-1.5 truncate rounded-md bg-white px-2.5 py-1 text-[11px] text-ink-700">
                  <i className="fa-solid fa-lock text-[9px] text-brand-500" />
                  <ChoiceText scope="domain" map={{ "iventis.co/e/product-summit": "iventis.co/e/product-summit", "yourbrand.iventis.co/product-summit": "yourbrand.iventis.co/product-summit", "events.yourbrand.com/product-summit": "events.yourbrand.com/product-summit" }} data-domain-url="" />
                </span>
              </div>
              <div className="relative h-28 overflow-hidden">
                <Image src={keynoteScreenImg} alt="" className="h-full w-full object-cover" sizes="100vw" />
                <div className="absolute inset-0 bg-gradient-to-t from-forest-950/90 to-transparent" />
                <p className="absolute bottom-3 left-4 font-display text-lg font-bold text-white">
                  Lagos Product Summit 2027
                </p>
              </div>
              <div className="space-y-2.5 p-4">
                <div className="flex items-center justify-between rounded-xl border border-brand-500 bg-brand-50 px-3 py-2.5 text-sm">
                  <span className="font-medium text-forest-900">
                    <i className="fa-solid fa-circle-dot mr-2 text-brand-500" />
                    Early bird
                  </span>
                  <span className="font-bold text-forest-900">
                    ₦15,000
                  </span>
                </div>
                <div className="flex items-center justify-between rounded-xl border border-ink-100 px-3 py-2.5 text-sm">
                  <span className="text-ink-500">
                    <i className="fa-regular fa-circle mr-2" />
                    Standard
                  </span>
                  <span className="font-bold text-forest-900">
                    ₦25,000
                  </span>
                </div>
                <div className="rounded-xl bg-forest-900 py-3 text-center text-sm font-bold text-white">
                  Get my ticket{" "}
                  <i className="fa-regular fa-arrow-right ml-1 text-xs" />
                </div>
              </div>
            </div>
            <div className="absolute -left-2 top-6 grid h-24 w-24 text-xs sm:h-28 sm:w-28 sm:text-sm rotate-[-12deg] place-items-center rounded-full bg-gold-400 text-center font-display text-sm font-bold uppercase leading-tight text-forest-950 shadow-lift sm:-left-6">
              Your
              <br />
              brand,
              <br />
              your URL
            </div>
          </div>
          <div className="iv-reveal pt-10 lg:pt-0">
            <p className="font-display text-sm font-bold uppercase tracking-[.2em] text-brand-600">
              Registration pages
            </p>
            <h2 className="mt-4 text-[38px] font-bold leading-[1.02] tracking-tight text-forest-900 sm:text-[56px]">
              A ticket page as good as the event
            </h2>
            <p className="mt-6 text-lg leading-relaxed text-ink-500">
              Every event gets a fast, mobile-first registration page with your photos, colours and questions. Put it wherever you want.
            </p>
            {/* <DomainSwitcher /> */}
            <div data-tabs="domain" role="tablist" aria-label="Where your page lives" className="mt-9 grid gap-2 sm:grid-cols-3">
              <ChoiceOption scope="domain" value="iventis.co/e/product-summit" role="tab" data-url="iventis.co/e/product-summit" data-note="Free on every plan. Live the second you publish." className="rounded-2xl border border-ink-100 p-4 text-left text-forest-900 transition hover:border-brand-300 aria-selected:border-forest-900 aria-selected:bg-forest-900 aria-selected:text-white">
                {" "}
                <i className="fa-regular fa-link-simple text-brand-500" />
                <span className="mt-2 block font-display font-bold">
                  Iventis link
                </span>
                <span className="block text-xs opacity-60">
                  iventis.co/e/…
                </span>
              </ChoiceOption>
              <ChoiceOption scope="domain" value="yourbrand.iventis.co/product-summit" role="tab" data-url="yourbrand.iventis.co/product-summit" data-note="Your own space on Iventis, with all your events listed together." className="rounded-2xl border border-ink-100 p-4 text-left text-forest-900 transition hover:border-brand-300 aria-selected:border-forest-900 aria-selected:bg-forest-900 aria-selected:text-white">
                {" "}
                <i className="fa-regular fa-sitemap text-brand-500" />
                <span className="mt-2 block font-display font-bold">
                  Subdomain
                </span>
                <span className="block text-xs opacity-60">
                  you.iventis.co
                </span>
              </ChoiceOption>
              <ChoiceOption scope="domain" value="events.yourbrand.com/product-summit" role="tab" data-url="events.yourbrand.com/product-summit" data-note="Connect a domain you own. SSL is set up for you automatically." className="rounded-2xl border border-ink-100 p-4 text-left text-forest-900 transition hover:border-brand-300 aria-selected:border-forest-900 aria-selected:bg-forest-900 aria-selected:text-white">
                {" "}
                <i className="fa-regular fa-globe text-brand-500" />
                <span className="mt-2 block font-display font-bold">
                  Your domain
                </span>
                <span className="block text-xs opacity-60">
                  events.you.com
                </span>
              </ChoiceOption>
            </div>
            <ChoiceText scope="domain" as="p" map={{ "iventis.co/e/product-summit": "Free on every plan. Live the second you publish.", "yourbrand.iventis.co/product-summit": "Your own space on Iventis, with all your events listed together.", "events.yourbrand.com/product-summit": "Connect a domain you own. SSL is set up for you automatically." }} data-domain-note="" className="mt-4 text-sm text-ink-500" />
            <div className="mt-9 grid grid-cols-2 gap-x-6 gap-y-3 text-[15px] font-medium text-forest-900">
              <span className="flex items-center gap-2.5">
                <i className="fa-regular fa-palette text-brand-500" />
                Your colours &amp; logo
              </span>
              <span className="flex items-center gap-2.5">
                <i className="fa-regular fa-list-check text-brand-500" />
                Custom questions
              </span>
              <span className="flex items-center gap-2.5">
                <i className="fa-regular fa-tags text-brand-500" />
                Promo codes
              </span>
              <span className="flex items-center gap-2.5">
                <i className="fa-regular fa-qrcode text-brand-500" />
                QR ticket by email
              </span>
            </div>
          </div>
        </div>
        </ChoiceScope>
      </section>
      {/* ============================================================ <FeatureEmails />  sequence + phone preview over confetti photo ============================================================ */}
      <section id="emails" className="bg-white pb-24 pt-10 lg:pb-32">
        <div className="mx-auto max-w-site px-5 lg:px-8">
          <div className="relative isolate overflow-hidden rounded-[40px] bg-forest-900 px-6 py-14 text-white sm:px-12 lg:px-16 lg:py-20">
            <Image src={confettiImg} alt="" className="absolute inset-0 -z-10 h-full w-full object-cover opacity-30" sizes="100vw" />
            <div aria-hidden="true" className="absolute inset-0 -z-10 bg-gradient-to-r from-forest-950 via-forest-900/95 to-forest-900/40" />
            <div className="grid items-center gap-14 lg:grid-cols-[1fr_auto]">
              <div className="iv-reveal">
                <p className="font-display text-sm font-bold uppercase tracking-[.2em] text-gold-400">
                  Email follow-ups
                </p>
                <h2 className="mt-4 max-w-xl text-[38px] font-bold leading-[1.02] tracking-tight sm:text-[56px]">
                  The right email, the right moment, every guest
                </h2>
                <p className="mt-6 max-w-lg text-lg text-white/65">
                  Switch on a sequence, pick a template for each step and make the words and design your own. Iventis sends them on time, before, during and after your event.
                </p>
                <ol className="mt-10 grid max-w-xl gap-3">
                  <li className="flex items-center gap-4 rounded-2xl bg-white/[.06] px-4 py-3.5 ring-1 ring-white/10 backdrop-blur">
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand-500">
                      <i className="fa-regular fa-ticket" />
                    </span>
                    <span className="flex-1">
                      <b className="block font-medium">
                        You&apos;re in! Here&apos;s your ticket
                      </b>
                      <span className="text-sm text-white/50">
                        Right after sign-up
                      </span>
                    </span>
                    <span className="text-sm font-semibold text-brand-300">
                      412 sent
                    </span>
                  </li>
                  <li className="flex items-center gap-4 rounded-2xl bg-white/[.06] px-4 py-3.5 ring-1 ring-white/10 backdrop-blur">
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand-500">
                      <i className="fa-regular fa-calendar-week" />
                    </span>
                    <span className="flex-1">
                      <b className="block font-medium">
                        One week to go
                      </b>
                      <span className="text-sm text-white/50">
                        7 days before · agenda &amp; speakers
                      </span>
                    </span>
                    <span className="text-sm font-semibold text-brand-300">
                      68% opened
                    </span>
                  </li>
                  <li className="flex items-center gap-4 rounded-2xl bg-gold-400 px-4 py-3.5 text-forest-950 shadow-gold">
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-forest-950 text-gold-400">
                      <i className="fa-regular fa-location-dot" />
                    </span>
                    <span className="flex-1">
                      <b className="block font-semibold">
                        See you tomorrow
                      </b>
                      <span className="text-sm text-forest-950/65">
                        1 day before · directions &amp; parking
                      </span>
                    </span>
                    <span className="text-sm font-bold">
                      Next
                    </span>
                  </li>
                  <li className="flex items-center gap-4 rounded-2xl bg-white/[.06] px-4 py-3.5 ring-1 ring-white/10 backdrop-blur">
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-white/10">
                      <i className="fa-regular fa-heart" />
                    </span>
                    <span className="flex-1">
                      <b className="block font-medium">
                        Thanks for coming
                      </b>
                      <span className="text-sm text-white/50">
                        After · photos, slides &amp; survey
                      </span>
                    </span>
                    <span className="text-sm text-white/40">
                      Scheduled
                    </span>
                  </li>
                </ol>
              </div>
              {/* phone */}
              <div className="iv-reveal mx-auto w-[290px] rotate-[4deg] rounded-[44px] bg-forest-950 p-3 shadow-poster ring-1 ring-white/15">
                <div className="overflow-hidden rounded-[34px] bg-white text-forest-900">
                  <div className="flex items-center justify-between px-6 pb-2 pt-3 text-[11px] font-semibold">
                    <span>
                      9:41
                    </span>
                    <span className="flex gap-1">
                      <i className="fa-solid fa-signal" />
                      <i className="fa-solid fa-battery-three-quarters" />
                    </span>
                  </div>
                  <div className="relative h-40">
                    <Image src={festivalPhonesImg} alt="" className="h-full w-full object-cover" sizes="100vw" />
                    <div className="absolute inset-0 bg-gradient-to-t from-forest-950/90 to-transparent" />
                    <p className="absolute bottom-3 left-4 right-4 font-display text-xl font-bold leading-tight text-white">
                      Tomorrow&apos;s the night, Amara 🎶
                    </p>
                  </div>
                  <div className="space-y-3 p-5 text-[13px] leading-relaxed text-ink-500">
                    <p>
                      Doors open at{" "}
                      <b className="text-forest-900">
                        6:30 PM
                      </b>
                      . Bring this QR code and you&apos;re straight in.
                    </p>
                    <div className="flex items-center gap-3 rounded-2xl bg-paper p-3">
                      <span className="grid h-14 w-14 place-items-center rounded-xl bg-white text-3xl text-forest-900 ring-1 ring-ink-100">
                        <i className="fa-regular fa-qrcode" />
                      </span>
                      <span>
                        <b className="block text-forest-900">
                          VIP · Row B
                        </b>
                        <span className="text-xs">
                          Ticket #AN-0412
                        </span>
                      </span>
                    </div>
                    <div className="rounded-xl bg-forest-900 py-2.5 text-center text-xs font-bold text-white">
                      Get directions
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>
      {/* ============================================================ <FeatureContacts />  faces wall + segments ============================================================ */}
      <section id="contacts" className="bg-paper py-24 lg:py-32">
        <div className="mx-auto grid max-w-site items-center gap-16 px-5 lg:grid-cols-2 lg:px-8">
          <div className="iv-reveal">
            <p className="font-display text-sm font-bold uppercase tracking-[.2em] text-brand-600">
              Contacts
            </p>
            <h2 className="mt-4 text-[38px] font-bold leading-[1.02] tracking-tight text-forest-900 sm:text-[56px]">
              Every guest stays in your crowd
            </h2>
            <p className="mt-6 max-w-lg text-lg leading-relaxed text-ink-500">
              Whoever signed up, wherever they signed up, they land in one contact list with their whole event history. Segment them and fill your next event before you announce it.
            </p>
            <div className="mt-9 flex flex-wrap gap-2">
              <span className="rounded-full bg-forest-900 px-4 py-2 text-sm font-semibold text-white">
                All guests · 3,284
              </span>
              <span className="rounded-full bg-white px-4 py-2 text-sm font-medium text-forest-900 ring-1 ring-forest-900/10">
                Came to 2+ events
              </span>
              <span className="rounded-full bg-white px-4 py-2 text-sm font-medium text-forest-900 ring-1 ring-forest-900/10">
                VIP buyers
              </span>
              <span className="rounded-full bg-white px-4 py-2 text-sm font-medium text-forest-900 ring-1 ring-forest-900/10">
                No-shows
              </span>
              <span className="rounded-full bg-white px-4 py-2 text-sm font-medium text-forest-900 ring-1 ring-forest-900/10">
                From Eventbrite
              </span>
            </div>
            <a href="#" className="mt-9 inline-flex items-center gap-2 rounded-full bg-brand-500 px-6 py-3.5 font-semibold text-white transition hover:bg-brand-600">
              <i className="fa-regular fa-paper-plane-top" />
              {" "}Invite a segment to your next event
            </a>
          </div>
          <div className="iv-reveal relative pb-10">
            <div className="grid grid-cols-3 gap-3 sm:gap-4">
              <div className="iv-zoom aspect-[3/4] overflow-hidden rounded-3xl">
                <Image src={peopleP1Img} alt="Guest portrait" className="h-full w-full object-cover" sizes="100vw" />
              </div>
              <div className="iv-zoom mt-10 aspect-[3/4] overflow-hidden rounded-3xl">
                <Image src={peopleP2Img} alt="Guest portrait" className="h-full w-full object-cover" sizes="100vw" />
              </div>
              <div className="iv-zoom aspect-[3/4] overflow-hidden rounded-3xl">
                <Image src={peopleP3Img} alt="Guest portrait" className="h-full w-full object-cover" sizes="100vw" />
              </div>
              <div className="iv-zoom -mt-10 aspect-[3/4] overflow-hidden rounded-3xl">
                <Image src={peopleP4Img} alt="Guest portrait" className="h-full w-full object-cover" sizes="100vw" />
              </div>
              <div className="grid aspect-[3/4] place-items-center rounded-3xl bg-forest-900 p-4 text-center text-white">
                <div>
                  <p className="font-display text-3xl font-bold text-gold-400 sm:text-4xl">
                    3,284
                  </p>
                  <p className="mt-1 text-xs uppercase tracking-widest text-white/60">
                    guests, one list
                  </p>
                </div>
              </div>
              <div className="iv-zoom -mt-10 aspect-[3/4] overflow-hidden rounded-3xl">
                <Image src={peopleP5Img} alt="Guest portrait" className="h-full w-full object-cover" sizes="100vw" />
              </div>
            </div>
            <div className="iv-float absolute bottom-0 left-1/2 w-[290px] -translate-x-1/2 rounded-2xl bg-white p-4 shadow-poster ring-1 ring-ink-100">
              <div className="flex items-center gap-3">
                <Image src={peopleP1Img} alt="" className="h-11 w-11 rounded-full object-cover" sizes="44px" />
                <div className="flex-1">
                  <b className="block text-sm text-forest-900">
                    Amara Okafor
                  </b>
                  <span className="text-xs text-ink-500">
                    4 events · first via Eventbrite
                  </span>
                </div>
                <span className="rounded-full bg-gold-100 px-2 py-0.5 text-[11px] font-bold text-gold-700">
                  VIP
                </span>
              </div>
              <div className="mt-3 flex gap-1.5">
                <span className="h-1.5 flex-1 rounded-full bg-brand-500" />
                <span className="h-1.5 flex-1 rounded-full bg-brand-500" />
                <span className="h-1.5 flex-1 rounded-full bg-brand-500" />
                <span className="h-1.5 flex-1 rounded-full bg-brand-500" />
                <span className="h-1.5 flex-1 rounded-full bg-ink-100" />
              </div>
            </div>
          </div>
        </div>
      </section>
      {/* ============================================================ <StatsBand />  full-bleed audience photo ============================================================ */}
      <section className="relative isolate overflow-hidden py-28 text-white">
        <Image src={audienceDarkImg} alt="Audience seated in a dark auditorium" className="absolute inset-0 -z-20 h-full w-full object-cover" sizes="100vw" />
        <div aria-hidden="true" className="absolute inset-0 -z-10 bg-forest-950/80" />
        <div className="mx-auto max-w-site px-5 lg:px-8">
          <p className="iv-reveal mx-auto max-w-3xl text-center font-display text-3xl font-bold leading-tight sm:text-4xl">
            Organisers on Iventis spend less time copying and pasting, and more time on the room.
          </p>
          <div className="mt-16 grid grid-cols-2 gap-y-12 text-center lg:grid-cols-4">
            <div className="iv-reveal">
              <p className="font-display text-5xl font-bold text-gold-400 sm:text-7xl">
                6h
              </p>
              <p className="mt-2 text-white/60">
                saved per event
              </p>
            </div>
            <div className="iv-reveal">
              <p className="font-display text-5xl font-bold text-brand-300 sm:text-7xl">
                +31%
              </p>
              <p className="mt-2 text-white/60">
                more sign-ups
              </p>
            </div>
            <div className="iv-reveal">
              <p className="font-display text-5xl font-bold text-gold-400 sm:text-7xl">
                74%
              </p>
              <p className="mt-2 text-white/60">
                average turnout
              </p>
            </div>
            <div className="iv-reveal">
              <p className="font-display text-5xl font-bold text-brand-300 sm:text-7xl">
                1
              </p>
              <p className="mt-2 text-white/60">
                guest list, not five
              </p>
            </div>
          </div>
          <p className="mt-12 text-center text-xs text-white/35">
            Illustrative figures for the design phase.
          </p>
        </div>
      </section>
      {/* ============================================================ <MoreFeatures />  bento with photos ============================================================ */}
      <section id="more" className="bg-white py-24 lg:py-32">
        <div className="mx-auto max-w-site px-5 lg:px-8">
          <div className="iv-reveal max-w-3xl">
            <p className="font-display text-sm font-bold uppercase tracking-[.2em] text-brand-600">
              On the day, and every day
            </p>
            <h2 className="mt-4 text-[38px] font-bold leading-[1.02] tracking-tight text-forest-900 sm:text-[56px]">
              Everything else you&apos;d need five tools for
            </h2>
          </div>
          <div className="mt-14 grid auto-rows-[minmax(260px,auto)] gap-5 sm:grid-cols-2 md:auto-rows-[260px] md:grid-cols-4">
            <article className="iv-reveal iv-zoom relative min-h-[440px] overflow-hidden rounded-[32px] sm:col-span-2 md:row-span-2 md:min-h-0">
              <Image src={meetupAudienceImg} alt="Guests seated at a meetup" className="absolute inset-0 h-full w-full object-cover" sizes="100vw" />
              <div className="absolute inset-0 bg-gradient-to-t from-forest-950 via-forest-950/30 to-transparent" />
              <div className="absolute left-5 top-5 flex items-center gap-3 rounded-2xl bg-white p-3 pr-5 shadow-poster sm:left-auto sm:right-6 sm:top-6">
                <span className="grid h-11 w-11 place-items-center rounded-xl bg-brand-500 text-lg text-white">
                  <i className="fa-regular fa-check" />
                </span>
                <span>
                  <b className="block text-sm text-forest-900">
                    Checked in
                  </b>
                  <span className="text-xs text-ink-500">
                    Tunde B. · Standard · 9:02 AM
                  </span>
                </span>
              </div>
              <div className="absolute inset-x-7 bottom-7 text-white">
                <span className="grid h-12 w-12 place-items-center rounded-2xl bg-gold-400 text-xl text-forest-950">
                  <i className="fa-regular fa-qrcode" />
                </span>
                <h3 className="mt-4 text-3xl font-bold">
                  Check-in app
                </h3>
                <p className="mt-2 max-w-sm text-white/70">
                  Scan QR tickets with any phone. Works offline and syncs when the signal comes back.
                </p>
              </div>
            </article>
            <article className="iv-reveal flex flex-col gap-6 rounded-[32px] bg-forest-900 p-7 text-white sm:col-span-2">
              <div className="flex items-start justify-between">
                <div>
                  <h3 className="text-2xl font-bold">
                    Event analytics
                  </h3>
                  <p className="mt-1 text-sm text-white/60">
                    Which platform fills your room?
                  </p>
                </div>
                <i className="fa-regular fa-chart-mixed text-2xl text-brand-300" />
              </div>
              <div className="mt-auto space-y-3 text-sm">
                <div>
                  <div className="flex justify-between">
                    <span>
                      Your page
                    </span>
                    <span className="text-white/60">
                      46%
                    </span>
                  </div>
                  <div className="mt-1.5 h-2 rounded-full bg-white/10">
                    <div className="h-full w-[46%] rounded-full bg-gold-400" />
                  </div>
                </div>
                <div>
                  <div className="flex justify-between">
                    <span>
                      Eventbrite
                    </span>
                    <span className="text-white/60">
                      31%
                    </span>
                  </div>
                  <div className="mt-1.5 h-2 rounded-full bg-white/10">
                    <div className="h-full w-[31%] rounded-full bg-brand-400" />
                  </div>
                </div>
                <div>
                  <div className="flex justify-between">
                    <span>
                      Luma
                    </span>
                    <span className="text-white/60">
                      15%
                    </span>
                  </div>
                  <div className="mt-1.5 h-2 rounded-full bg-white/10">
                    <div className="h-full w-[15%] rounded-full bg-brand-300" />
                  </div>
                </div>
              </div>
            </article>
            <article className="iv-reveal flex flex-col rounded-[32px] bg-gold-400 p-7 text-forest-950">
              <i className="fa-regular fa-credit-card text-2xl" />
              <h3 className="mt-auto text-2xl font-bold">
                Ticket payments
              </h3>
              <p className="mt-1 text-sm text-forest-950/70">
                Paystack or Stripe, promo codes, group deals.
              </p>
            </article>
            <article className="iv-reveal iv-zoom relative min-h-[260px] overflow-hidden rounded-[32px]">
              <Image src={panelGalleryImg} alt="Panel discussion in a gallery" className="absolute inset-0 h-full w-full object-cover" sizes="100vw" />
              <div className="absolute inset-0 bg-gradient-to-t from-forest-950/95 to-transparent" />
              <div className="absolute inset-x-6 bottom-6 text-white">
                <h3 className="text-2xl font-bold">
                  Speakers &amp; sponsors
                </h3>
                <p className="mt-1 text-sm text-white/70">
                  Collect bios and logos with one form.
                </p>
              </div>
            </article>
            <article className="iv-reveal flex flex-col gap-6 rounded-[32px] bg-paper p-7 sm:col-span-2">
              <div className="flex items-start justify-between">
                <div>
                  <h3 className="text-2xl font-bold text-forest-900">
                    Team workspace
                  </h3>
                  <p className="mt-1 text-sm text-ink-500">
                    Co-organisers, volunteers and door staff, each with the right access.
                  </p>
                </div>
                <i className="fa-regular fa-users text-2xl text-brand-500" />
              </div>
              <div className="mt-auto flex items-center">
                <Image src={peopleP2Img} alt="" className="h-12 w-12 rounded-full object-cover ring-4 ring-paper" sizes="48px" />
                <Image src={peopleP5Img} alt="" className="-ml-3 h-12 w-12 rounded-full object-cover ring-4 ring-paper" sizes="48px" />
                <Image src={peopleP6Img} alt="" className="-ml-3 h-12 w-12 rounded-full object-cover ring-4 ring-paper" sizes="48px" />
                <Image src={peopleP4Img} alt="" className="-ml-3 h-12 w-12 rounded-full object-cover ring-4 ring-paper" sizes="48px" />
                <span className="ml-4 rounded-full bg-white px-3 py-1.5 text-xs font-semibold text-forest-900 ring-1 ring-forest-900/10">
                  <i className="fa-regular fa-user-plus mr-1" />
                  Invite
                </span>
              </div>
            </article>
            <article className="iv-reveal flex flex-col gap-6 rounded-[32px] bg-brand-500 p-7 text-white sm:col-span-2">
              <div className="flex items-start justify-between">
                <div>
                  <h3 className="text-2xl font-bold">
                    Ivy, your AI co-organiser
                  </h3>
                  <p className="mt-1 text-sm text-white/75">
                    Drafts descriptions and emails, answers guest questions on your page.
                  </p>
                </div>
                <i className="fa-solid fa-sparkles text-2xl text-gold-300" />
              </div>
              <div className="mt-auto rounded-2xl bg-white/15 px-4 py-3 text-sm backdrop-blur">
                <span className="text-white/70">
                  “Write a warm reminder for tomorrow&apos;s guests”
                </span>
                <span className="mt-1 block font-medium">
                  <i className="fa-regular fa-wand-magic-sparkles mr-1.5 text-gold-300" />
                  Done. 3 versions ready to review.
                </span>
              </div>
            </article>
          </div>
        </div>
      </section>
      {/* ============================================================ <Testimonial />  portrait + quote ============================================================ */}
      <section className="bg-white pb-24 lg:pb-32">
        <div className="mx-auto max-w-site px-5 lg:px-8">
          <figure className="iv-reveal grid overflow-hidden rounded-[40px] bg-forest-900 text-white lg:grid-cols-[1fr_1.3fr]">
            <div className="iv-zoom relative min-h-[300px] overflow-hidden sm:min-h-[360px]">
              <Image src={peopleP1Img} alt="Ngozi Eze" className="absolute inset-0 h-full w-full object-cover" sizes="100vw" />
              <div className="absolute inset-0 bg-gradient-to-t from-forest-900/60 to-transparent lg:bg-gradient-to-r lg:from-transparent lg:to-forest-900" />
            </div>
            <div className="p-8 sm:p-14">
              <i className="fa-solid fa-quote-left text-5xl text-gold-400" />
              <blockquote className="mt-6 font-display text-2xl font-semibold leading-snug sm:text-[32px]">
                We used to spend a full day copying our meetup into four sites, then another day merging guest lists. Now it takes twenty minutes and the follow-ups just go out.
              </blockquote>
              <figcaption className="mt-8 flex items-center justify-between gap-4 border-t border-white/10 pt-6">
                <span>
                  <b className="block text-lg">
                    Ngozi Eze
                  </b>
                  <span className="text-white/55">
                    Community lead, Lagos Founders Meetup
                  </span>
                </span>
                <span className="flex gap-1 text-gold-400">
                  <i className="fa-solid fa-star" />
                  <i className="fa-solid fa-star" />
                  <i className="fa-solid fa-star" />
                  <i className="fa-solid fa-star" />
                  <i className="fa-solid fa-star" />
                </span>
              </figcaption>
            </div>
          </figure>
        </div>
      </section>
      {/* ============================================================ <PricingTickets />  each plan is a ticket ============================================================ */}
      <section id="pricing" className="bg-paper py-24 lg:py-32">
        <ChoiceScope name="billing" initial="monthly">
        <div className="mx-auto max-w-site px-5 lg:px-8">
          <div className="iv-reveal flex flex-col items-start justify-between gap-8 lg:flex-row lg:items-end">
            <div>
              <p className="font-display text-sm font-bold uppercase tracking-[.2em] text-brand-600">
                Pricing
              </p>
              <h2 className="mt-4 text-[38px] font-bold leading-[1.02] tracking-tight text-forest-900 sm:text-[56px]">
                Pick your pass
              </h2>
            </div>
            {/* <BillingToggle /> */}
            <div data-tabs="billing" role="tablist" aria-label="Billing period" className="inline-flex rounded-full bg-white p-1.5 text-sm font-semibold ring-1 ring-forest-900/10">
              <ChoiceOption scope="billing" value="monthly" role="tab" data-billing="monthly" className="rounded-full px-5 py-2.5 text-ink-500 transition aria-selected:bg-forest-900 aria-selected:text-white">
                Monthly
              </ChoiceOption>
              <ChoiceOption scope="billing" value="yearly" role="tab" data-billing="yearly" className="rounded-full px-5 py-2.5 text-ink-500 transition aria-selected:bg-forest-900 aria-selected:text-white">
                Yearly{" "}
                <span className="ml-1 rounded-full bg-gold-400 px-2 py-0.5 text-[11px] text-forest-950">
                  2 months free
                </span>
              </ChoiceOption>
            </div>
          </div>
          <div className="mt-14 grid gap-8 lg:grid-cols-3">
            <div className="iv-reveal drop-shadow-[0_24px_30px_rgba(12,49,48,.12)]">
              <div className="iv-ticket flex h-full flex-col rounded-[28px] bg-white" style={{ "--notch": "calc(100% - 110px)" }}>
                <div className="flex-1 p-8">
                  <div className="flex items-center justify-between">
                    <h3 className="text-2xl font-bold text-forest-900">
                      Starter
                    </h3>
                    <span className="rounded-full bg-paper px-3 py-1 text-xs font-bold uppercase tracking-wider text-ink-500">
                      General
                    </span>
                  </div>
                  <p className="mt-1 text-ink-500">
                    For your first events
                  </p>
                  <p className="mt-7 font-display text-6xl font-bold text-forest-900">
                    $0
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
                      iventis.co/e/ page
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
            <div className="iv-reveal drop-shadow-[0_30px_40px_rgba(12,49,48,.35)] lg:-translate-y-4">
              <div className="iv-ticket flex h-full flex-col rounded-[28px] bg-forest-900 text-white" style={{ "--notch": "calc(100% - 110px)" }}>
                <div className="flex-1 p-8">
                  <div className="flex items-center justify-between">
                    <h3 className="text-2xl font-bold">
                      Organiser
                    </h3>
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
                      Check-in app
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
            <div className="iv-reveal drop-shadow-[0_24px_30px_rgba(12,49,48,.12)]">
              <div className="iv-ticket flex h-full flex-col rounded-[28px] bg-white" style={{ "--notch": "calc(100% - 110px)" }}>
                <div className="flex-1 p-8">
                  <div className="flex items-center justify-between">
                    <h3 className="text-2xl font-bold text-forest-900">
                      Agency
                    </h3>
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
                      Priority support
                    </li>
                  </ul>
                </div>
                <div className="flex h-[110px] items-center border-t-2 border-dashed border-ink-100 px-8">
                  <Link href="/contact" className="block w-full rounded-full border-2 border-forest-900 py-3.5 text-center font-semibold text-forest-900 transition hover:bg-forest-900 hover:text-white">
                    Talk to us
                  </Link>
                </div>
              </div>
            </div>
          </div>
        </div>
        </ChoiceScope>
      </section>
      {/* ============================================================ <FAQ /> ============================================================ */}
      <section id="faq" className="bg-white py-24 lg:py-32">
        <div className="mx-auto grid max-w-site gap-14 px-5 lg:grid-cols-[1fr_1.5fr] lg:px-8">
          <div className="iv-reveal">
            <p className="font-display text-sm font-bold uppercase tracking-[.2em] text-brand-600">
              FAQ
            </p>
            <h2 className="mt-4 text-[38px] font-bold leading-[1.02] tracking-tight text-forest-900 sm:text-5xl">
              Questions from the front row
            </h2>
            <div className="mt-8 flex items-center gap-4 rounded-3xl bg-paper p-5">
              <span className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-forest-900 text-gold-400">
                <i className="fa-solid fa-sparkles" />
              </span>
              <p className="flex-1 text-sm text-ink-500">
                Still curious? Ivy answers in seconds.
              </p>
              <ChatToggle className="rounded-full bg-forest-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-forest-800">
                Ask Ivy
              </ChatToggle>
            </div>
          </div>
          <div className="iv-reveal divide-y divide-ink-100 border-y border-ink-100">
            <details className="group py-6" open>
              <summary className="flex cursor-pointer list-none items-center justify-between gap-6 font-display text-xl font-bold text-forest-900">
                How does listing on Eventbrite and other platforms work?
                <span className="iv-plus grid h-9 w-9 shrink-0 place-items-center rounded-full bg-paper text-forest-900 transition group-open:bg-forest-900 group-open:text-white">
                  <i className="fa-regular fa-plus" />
                </span>
              </summary>
              <p className="mt-3 max-w-2xl leading-relaxed text-ink-500">
                You install the Iventis browser extension and stay signed in to your own platform accounts. Press Publish and the extension fills in that platform&apos;s listing form from your Iventis event. You review it and confirm, so nothing goes live without you.
              </p>
            </details>
            <details className="group py-6">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-6 font-display text-xl font-bold text-forest-900">
                Do registrations from other platforms come back into Iventis?
                <span className="iv-plus grid h-9 w-9 shrink-0 place-items-center rounded-full bg-paper text-forest-900 transition group-open:bg-forest-900 group-open:text-white">
                  <i className="fa-regular fa-plus" />
                </span>
              </summary>
              <p className="mt-3 max-w-2xl leading-relaxed text-ink-500">
                Yes. Iventis pulls sign-ups from each connected platform and merges them into one guest list with duplicates removed, so your emails and check-in work from one list.
              </p>
            </details>
            <details className="group py-6">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-6 font-display text-xl font-bold text-forest-900">
                Can I use my own domain for the registration page?
                <span className="iv-plus grid h-9 w-9 shrink-0 place-items-center rounded-full bg-paper text-forest-900 transition group-open:bg-forest-900 group-open:text-white">
                  <i className="fa-regular fa-plus" />
                </span>
              </summary>
              <p className="mt-3 max-w-2xl leading-relaxed text-ink-500">
                On Organiser and Agency. Add one record with your domain provider and we handle the rest, including SSL. You can also use a free iventis.co link or a yourbrand.iventis.co subdomain.
              </p>
            </details>
            <details className="group py-6">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-6 font-display text-xl font-bold text-forest-900">
                Can I change the follow-up emails?
                <span className="iv-plus grid h-9 w-9 shrink-0 place-items-center rounded-full bg-paper text-forest-900 transition group-open:bg-forest-900 group-open:text-white">
                  <i className="fa-regular fa-plus" />
                </span>
              </summary>
              <p className="mt-3 max-w-2xl leading-relaxed text-ink-500">
                Every step: the timing, the template, the words and the design. Add your own steps, or switch any of them off.
              </p>
            </details>
            <details className="group py-6">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-6 font-display text-xl font-bold text-forest-900">
                Who owns my contact list?
                <span className="iv-plus grid h-9 w-9 shrink-0 place-items-center rounded-full bg-paper text-forest-900 transition group-open:bg-forest-900 group-open:text-white">
                  <i className="fa-regular fa-plus" />
                </span>
              </summary>
              <p className="mt-3 max-w-2xl leading-relaxed text-ink-500">
                You do. Export it any time as CSV. Guests can unsubscribe with one click, and we never market to them ourselves.
              </p>
            </details>
          </div>
        </div>
      </section>
      {/* ============================================================ <FinalCta />  confetti finale ============================================================ */}
      <section className="bg-white px-4 pb-4">
        <div className="relative isolate overflow-hidden rounded-[44px] bg-forest-950 px-6 py-28 text-center text-white sm:py-36">
          <Image src={confettiImg} alt="" className="absolute inset-0 -z-20 h-full w-full object-cover opacity-60" sizes="100vw" />
          <div aria-hidden="true" className="absolute inset-0 -z-10 bg-gradient-to-t from-forest-950 via-forest-950/60 to-forest-950/30" />
          <h2 className="iv-reveal mx-auto max-w-4xl font-display text-[38px] font-bold uppercase leading-[.95] tracking-tight sm:text-7xl lg:text-[88px]">
            Your next{" "}
            <span className="whitespace-nowrap text-gold-400">
              sold‑out
            </span>
            {" "}event starts here
          </h2>
          <p className="iv-reveal mx-auto mt-7 max-w-xl text-lg text-white/70">
            Create your account, add your event and publish to your first two platforms. Free.
          </p>
          <div className="iv-reveal mt-10 flex flex-wrap justify-center gap-4">
            <Link href="/signup" className="inline-flex items-center gap-2.5 rounded-full bg-gold-400 px-8 py-4 font-semibold text-forest-950 shadow-gold transition hover:-translate-y-0.5 hover:bg-gold-300">
              Start organising{" "}
              <i className="fa-regular fa-arrow-right" />
            </Link>
            <Link href="/contact" className="inline-flex items-center gap-2 rounded-full border border-white/30 px-8 py-4 font-medium text-white backdrop-blur transition hover:bg-white/10">
              Book a demo
            </Link>
          </div>
        </div>
      </section>
    </main>
    </>
  );
}
