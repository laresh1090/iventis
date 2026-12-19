import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { BodyStyle } from "@/components/ui/BodyStyle";
import confettiImg from "@/assets/images/confetti.jpg";
import dinnerSocialImg from "@/assets/images/dinner-social.jpg";
import festivalPhonesImg from "@/assets/images/festival-phones.jpg";
import keynoteScreenImg from "@/assets/images/keynote-screen.jpg";
import meetupAudienceImg from "@/assets/images/meetup-audience.jpg";
import panelGalleryImg from "@/assets/images/panel-gallery.jpg";
import peopleP5Img from "@/assets/images/people/p5.jpg";
import workshopLoftImg from "@/assets/images/workshop-loft.jpg";
import { BrandInitials, BrandName, BrandNameInput, BrandPreview, ExtCard, ExtInstall, Invites, SlugInput, SlugPreview, StepItem, StepNum, StepPanel, Swatch, WizardFooter, WizardProgress, WizardRoot } from "@/components/auth/onboarding";
import { ChoiceOption, ChoiceScope } from "@/components/ui/choice";
import { FirstName } from "@/components/auth/session";
import { Toggle } from "@/components/ui/toggle";

export const metadata: Metadata = {
  title: { absolute: "Set up your workspace · Iventis" },
};

export default function OnboardingPage() {
  return (
    <>
    <BodyStyle tokens="paper" />
    <WizardRoot className="lg:grid lg:min-h-screen lg:grid-cols-[360px_1fr] xl:grid-cols-[400px_1fr]">
      {/* ===================== sidebar (desktop) ===================== */}
      <aside className="relative isolate hidden overflow-hidden bg-forest-900 text-white lg:sticky lg:top-0 lg:flex lg:h-screen lg:flex-col lg:p-8 xl:p-10">
        <div aria-hidden="true" className="absolute -left-24 top-1/3 -z-10 h-80 w-80 rounded-full bg-brand-500/25 blur-[100px]" />
        <Link href="/" className="flex items-center gap-2.5" aria-label="Iventis home">
          <span className="grid h-9 w-9 place-items-center rounded-full bg-gold-400 text-forest-950">
            <i className="fa-solid fa-ticket-simple -rotate-12" />
          </span>
          <span className="font-display text-2xl font-bold tracking-tight">
            iventis
          </span>
        </Link>
        <p className="mt-12 font-display text-sm font-bold uppercase tracking-[.2em] text-brand-300">
          Workspace setup
        </p>
        <p className="mt-2 font-display text-2xl font-bold leading-tight">
          Five quick steps and you&apos;re ready to go live.
        </p>
        {/* <Stepper /> state via aria-current + data-done */}
        <ol data-stepper="" className="mt-10 space-y-1">
          <StepItem n={1} className="group relative flex gap-4 rounded-2xl p-3 transition aria-[current=step]:bg-white/[.07]">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-white/20 text-sm font-bold text-white/60 transition group-aria-[current=step]:border-gold-400 group-aria-[current=step]:bg-gold-400 group-aria-[current=step]:text-forest-950 group-data-[done=true]:border-brand-500 group-data-[done=true]:bg-brand-500 group-data-[done=true]:text-white">
              <span className="group-data-[done=true]:hidden">
                1
              </span>
              <i className="fa-solid fa-check hidden group-data-[done=true]:inline" />
            </span>
            <span>
              <b className="block font-medium text-white/60 group-aria-[current=step]:text-white group-data-[done=true]:text-white">
                Your events
              </b>
              <span className="text-sm text-white/40">
                What you run, how often
              </span>
            </span>
          </StepItem>
          <StepItem n={2} className="group relative flex gap-4 rounded-2xl p-3 transition aria-[current=step]:bg-white/[.07]">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-white/20 text-sm font-bold text-white/60 transition group-aria-[current=step]:border-gold-400 group-aria-[current=step]:bg-gold-400 group-aria-[current=step]:text-forest-950 group-data-[done=true]:border-brand-500 group-data-[done=true]:bg-brand-500 group-data-[done=true]:text-white">
              <span className="group-data-[done=true]:hidden">
                2
              </span>
              <i className="fa-solid fa-check hidden group-data-[done=true]:inline" />
            </span>
            <span>
              <b className="block font-medium text-white/60 group-aria-[current=step]:text-white group-data-[done=true]:text-white">
                Your brand
              </b>
              <span className="text-sm text-white/40">
                Name, URL, logo, colour
              </span>
            </span>
          </StepItem>
          <StepItem n={3} className="group relative flex gap-4 rounded-2xl p-3 transition aria-[current=step]:bg-white/[.07]">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-white/20 text-sm font-bold text-white/60 transition group-aria-[current=step]:border-gold-400 group-aria-[current=step]:bg-gold-400 group-aria-[current=step]:text-forest-950 group-data-[done=true]:border-brand-500 group-data-[done=true]:bg-brand-500 group-data-[done=true]:text-white">
              <span className="group-data-[done=true]:hidden">
                3
              </span>
              <i className="fa-solid fa-check hidden group-data-[done=true]:inline" />
            </span>
            <span>
              <b className="block font-medium text-white/60 group-aria-[current=step]:text-white group-data-[done=true]:text-white">
                Your platforms
              </b>
              <span className="text-sm text-white/40">
                Where you list today
              </span>
            </span>
          </StepItem>
          <StepItem n={4} className="group relative flex gap-4 rounded-2xl p-3 transition aria-[current=step]:bg-white/[.07]">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-white/20 text-sm font-bold text-white/60 transition group-aria-[current=step]:border-gold-400 group-aria-[current=step]:bg-gold-400 group-aria-[current=step]:text-forest-950 group-data-[done=true]:border-brand-500 group-data-[done=true]:bg-brand-500 group-data-[done=true]:text-white">
              <span className="group-data-[done=true]:hidden">
                4
              </span>
              <i className="fa-solid fa-check hidden group-data-[done=true]:inline" />
            </span>
            <span>
              <b className="block font-medium text-white/60 group-aria-[current=step]:text-white group-data-[done=true]:text-white">
                Your crowd &amp; team
              </b>
              <span className="text-sm text-white/40">
                Contacts and co-organisers
              </span>
            </span>
          </StepItem>
          <StepItem n={5} className="group relative flex gap-4 rounded-2xl p-3 transition aria-[current=step]:bg-white/[.07]">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-white/20 text-sm font-bold text-white/60 transition group-aria-[current=step]:border-gold-400 group-aria-[current=step]:bg-gold-400 group-aria-[current=step]:text-forest-950 group-data-[done=true]:border-brand-500 group-data-[done=true]:bg-brand-500 group-data-[done=true]:text-white">
              <span className="group-data-[done=true]:hidden">
                5
              </span>
              <i className="fa-solid fa-check hidden group-data-[done=true]:inline" />
            </span>
            <span>
              <b className="block font-medium text-white/60 group-aria-[current=step]:text-white group-data-[done=true]:text-white">
                You&apos;re live
              </b>
              <span className="text-sm text-white/40">
                Create your first event
              </span>
            </span>
          </StepItem>
        </ol>
        {/* photo card */}
        <figure className="relative mt-auto overflow-hidden rounded-3xl">
          <Image src={meetupAudienceImg} alt="" className="h-40 w-full object-cover" sizes="100vw" />
          <div className="absolute inset-0 bg-gradient-to-t from-forest-950 to-forest-950/10" />
          <figcaption className="absolute inset-x-4 bottom-4 flex items-center gap-3">
            <Image src={peopleP5Img} alt="" className="h-9 w-9 rounded-full object-cover ring-2 ring-white/30" sizes="36px" />
            <span className="text-sm leading-snug">
              <b className="block">
                “Set up took 6 minutes.”
              </b>
              <span className="text-white/60">
                Chloe M., Dublin Design Meetup
              </span>
            </span>
          </figcaption>
        </figure>
      </aside>
      {/* ===================== content ===================== */}
      <div className="flex min-h-screen flex-col">
        {/* top bar */}
        <header className="sticky top-0 z-30 border-b border-forest-900/10 bg-paper/90 backdrop-blur">
          <div className="flex h-16 items-center justify-between px-5 sm:px-8 lg:px-12">
            <Link href="/" className="flex items-center gap-2 lg:hidden" aria-label="Iventis home">
              <span className="grid h-8 w-8 place-items-center rounded-full bg-gold-400 text-sm text-forest-950">
                <i className="fa-solid fa-ticket-simple -rotate-12" />
              </span>
              <span className="font-display text-xl font-bold text-forest-900">
                iventis
              </span>
            </Link>
            <p className="hidden text-sm font-medium text-ink-500 lg:block">
              Step{" "}
              <StepNum />
              {" "}of 5
            </p>
            <div className="flex items-center gap-4">
              <p className="text-sm font-medium text-ink-500 lg:hidden">
                <StepNum />
                /5
              </p>
              <Link href="/dashboard" className="text-sm font-medium text-ink-500 hover:text-forest-900">
                Save &amp; exit
              </Link>
            </div>
          </div>
          <div className="h-1 bg-forest-900/10">
            <WizardProgress />
          </div>
        </header>
        <main className="flex-1 px-5 py-10 sm:px-8 lg:px-12 lg:py-14">
          <div className="mx-auto max-w-4xl">
            {/* ===================== STEP 1: events ===================== */}
            <StepPanel n={1}>
              <p className="font-display text-sm font-bold uppercase tracking-[.2em] text-brand-600">
                Step 1 · Your events
              </p>
              <h1 className="mt-3 text-[34px] font-bold leading-[1.05] tracking-tight text-forest-900 sm:text-5xl">
                What kind of events do you run?
              </h1>
              <p className="mt-3 text-lg text-ink-500">
                Pick all that apply. We&apos;ll tailor templates, emails and tips to match.
              </p>
              <div className="mt-9 grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3">
                <Toggle initial={true} data-toggle="" className="group relative h-40 overflow-hidden rounded-3xl text-left ring-2 ring-transparent transition aria-pressed:ring-brand-500 sm:h-48">
                  {" "}
                  <Image src={keynoteScreenImg} alt="" className="absolute inset-0 h-full w-full object-cover transition duration-700 group-hover:scale-105" sizes="100vw" />
                  {" "}
                  <span className="absolute inset-0 bg-gradient-to-t from-forest-950/90 via-forest-950/30 to-transparent group-aria-pressed:from-brand-800/95" />
                  <span className="absolute right-3 top-3 grid h-7 w-7 place-items-center rounded-full border-2 border-white/70 bg-forest-950/30 text-xs text-white transition group-aria-pressed:border-brand-500 group-aria-pressed:bg-brand-500">
                    <i className="fa-solid fa-check opacity-0 group-aria-pressed:opacity-100" />
                  </span>
                  <span className="absolute inset-x-4 bottom-4 text-white">
                    <b className="block font-display text-lg leading-tight">
                      Conferences
                    </b>
                    <span className="text-xs text-white/70">
                      Summits, expos, keynotes
                    </span>
                  </span>
                  {" "}
                </Toggle>
                <Toggle initial={true} data-toggle="" className="group relative h-40 overflow-hidden rounded-3xl text-left ring-2 ring-transparent transition aria-pressed:ring-brand-500 sm:h-48">
                  {" "}
                  <Image src={meetupAudienceImg} alt="" className="absolute inset-0 h-full w-full object-cover transition duration-700 group-hover:scale-105" sizes="100vw" />
                  {" "}
                  <span className="absolute inset-0 bg-gradient-to-t from-forest-950/90 via-forest-950/30 to-transparent group-aria-pressed:from-brand-800/95" />
                  <span className="absolute right-3 top-3 grid h-7 w-7 place-items-center rounded-full border-2 border-white/70 bg-forest-950/30 text-xs text-white transition group-aria-pressed:border-brand-500 group-aria-pressed:bg-brand-500">
                    <i className="fa-solid fa-check opacity-0 group-aria-pressed:opacity-100" />
                  </span>
                  <span className="absolute inset-x-4 bottom-4 text-white">
                    <b className="block font-display text-lg leading-tight">
                      Meetups
                    </b>
                    <span className="text-xs text-white/70">
                      Community &amp; networking
                    </span>
                  </span>
                  {" "}
                </Toggle>
                <Toggle initial={false} data-toggle="" className="group relative h-40 overflow-hidden rounded-3xl text-left ring-2 ring-transparent transition aria-pressed:ring-brand-500 sm:h-48">
                  {" "}
                  <Image src={festivalPhonesImg} alt="" className="absolute inset-0 h-full w-full object-cover transition duration-700 group-hover:scale-105" sizes="100vw" />
                  {" "}
                  <span className="absolute inset-0 bg-gradient-to-t from-forest-950/90 via-forest-950/30 to-transparent group-aria-pressed:from-brand-800/95" />
                  <span className="absolute right-3 top-3 grid h-7 w-7 place-items-center rounded-full border-2 border-white/70 bg-forest-950/30 text-xs text-white transition group-aria-pressed:border-brand-500 group-aria-pressed:bg-brand-500">
                    <i className="fa-solid fa-check opacity-0 group-aria-pressed:opacity-100" />
                  </span>
                  <span className="absolute inset-x-4 bottom-4 text-white">
                    <b className="block font-display text-lg leading-tight">
                      Concerts &amp; nightlife
                    </b>
                    <span className="text-xs text-white/70">
                      Gigs, parties, festivals
                    </span>
                  </span>
                  {" "}
                </Toggle>
                <Toggle initial={false} data-toggle="" className="group relative h-40 overflow-hidden rounded-3xl text-left ring-2 ring-transparent transition aria-pressed:ring-brand-500 sm:h-48">
                  {" "}
                  <Image src={workshopLoftImg} alt="" className="absolute inset-0 h-full w-full object-cover transition duration-700 group-hover:scale-105" sizes="100vw" />
                  {" "}
                  <span className="absolute inset-0 bg-gradient-to-t from-forest-950/90 via-forest-950/30 to-transparent group-aria-pressed:from-brand-800/95" />
                  <span className="absolute right-3 top-3 grid h-7 w-7 place-items-center rounded-full border-2 border-white/70 bg-forest-950/30 text-xs text-white transition group-aria-pressed:border-brand-500 group-aria-pressed:bg-brand-500">
                    <i className="fa-solid fa-check opacity-0 group-aria-pressed:opacity-100" />
                  </span>
                  <span className="absolute inset-x-4 bottom-4 text-white">
                    <b className="block font-display text-lg leading-tight">
                      Workshops
                    </b>
                    <span className="text-xs text-white/70">
                      Classes, bootcamps, training
                    </span>
                  </span>
                  {" "}
                </Toggle>
                <Toggle initial={false} data-toggle="" className="group relative h-40 overflow-hidden rounded-3xl text-left ring-2 ring-transparent transition aria-pressed:ring-brand-500 sm:h-48">
                  {" "}
                  <Image src={dinnerSocialImg} alt="" className="absolute inset-0 h-full w-full object-cover transition duration-700 group-hover:scale-105" sizes="100vw" />
                  {" "}
                  <span className="absolute inset-0 bg-gradient-to-t from-forest-950/90 via-forest-950/30 to-transparent group-aria-pressed:from-brand-800/95" />
                  <span className="absolute right-3 top-3 grid h-7 w-7 place-items-center rounded-full border-2 border-white/70 bg-forest-950/30 text-xs text-white transition group-aria-pressed:border-brand-500 group-aria-pressed:bg-brand-500">
                    <i className="fa-solid fa-check opacity-0 group-aria-pressed:opacity-100" />
                  </span>
                  <span className="absolute inset-x-4 bottom-4 text-white">
                    <b className="block font-display text-lg leading-tight">
                      Dinners &amp; socials
                    </b>
                    <span className="text-xs text-white/70">
                      Supper clubs, mixers
                    </span>
                  </span>
                  {" "}
                </Toggle>
                <Toggle initial={false} data-toggle="" className="group relative h-40 overflow-hidden rounded-3xl text-left ring-2 ring-transparent transition aria-pressed:ring-brand-500 sm:h-48">
                  {" "}
                  <Image src={panelGalleryImg} alt="" className="absolute inset-0 h-full w-full object-cover transition duration-700 group-hover:scale-105" sizes="100vw" />
                  {" "}
                  <span className="absolute inset-0 bg-gradient-to-t from-forest-950/90 via-forest-950/30 to-transparent group-aria-pressed:from-brand-800/95" />
                  <span className="absolute right-3 top-3 grid h-7 w-7 place-items-center rounded-full border-2 border-white/70 bg-forest-950/30 text-xs text-white transition group-aria-pressed:border-brand-500 group-aria-pressed:bg-brand-500">
                    <i className="fa-solid fa-check opacity-0 group-aria-pressed:opacity-100" />
                  </span>
                  <span className="absolute inset-x-4 bottom-4 text-white">
                    <b className="block font-display text-lg leading-tight">
                      Panels &amp; talks
                    </b>
                    <span className="text-xs text-white/70">
                      Discussions, launches
                    </span>
                  </span>
                  {" "}
                </Toggle>
              </div>
              <h2 className="mt-12 text-xl font-bold text-forest-900">
                How many events do you run a year?
              </h2>
              <ChoiceScope name="ob-events" initial="1">
              <div data-single="" role="radiogroup" aria-label="Events per year" className="mt-4 flex flex-wrap gap-2">
                <ChoiceOption scope="ob-events" value="0" kind="radio" role="radio" className="rounded-full bg-white px-5 py-2.5 text-sm font-medium text-forest-900 ring-1 ring-forest-900/10 transition hover:ring-forest-900/30 aria-checked:bg-forest-900 aria-checked:text-white">
                  1 to 3
                </ChoiceOption>
                <ChoiceOption scope="ob-events" value="1" kind="radio" role="radio" className="rounded-full bg-white px-5 py-2.5 text-sm font-medium text-forest-900 ring-1 ring-forest-900/10 transition hover:ring-forest-900/30 aria-checked:bg-forest-900 aria-checked:text-white">
                  4 to 12
                </ChoiceOption>
                <ChoiceOption scope="ob-events" value="2" kind="radio" role="radio" className="rounded-full bg-white px-5 py-2.5 text-sm font-medium text-forest-900 ring-1 ring-forest-900/10 transition hover:ring-forest-900/30 aria-checked:bg-forest-900 aria-checked:text-white">
                  13 to 50
                </ChoiceOption>
                <ChoiceOption scope="ob-events" value="3" kind="radio" role="radio" className="rounded-full bg-white px-5 py-2.5 text-sm font-medium text-forest-900 ring-1 ring-forest-900/10 transition hover:ring-forest-900/30 aria-checked:bg-forest-900 aria-checked:text-white">
                  50+
                </ChoiceOption>
              </div>
              </ChoiceScope>
              <h2 className="mt-10 text-xl font-bold text-forest-900">
                Typical crowd size
              </h2>
              <ChoiceScope name="ob-crowd" initial="1">
              <div data-single="" role="radiogroup" aria-label="Typical crowd size" className="mt-4 flex flex-wrap gap-2">
                <ChoiceOption scope="ob-crowd" value="0" kind="radio" role="radio" className="rounded-full bg-white px-5 py-2.5 text-sm font-medium text-forest-900 ring-1 ring-forest-900/10 transition hover:ring-forest-900/30 aria-checked:bg-forest-900 aria-checked:text-white">
                  Under 50
                </ChoiceOption>
                <ChoiceOption scope="ob-crowd" value="1" kind="radio" role="radio" className="rounded-full bg-white px-5 py-2.5 text-sm font-medium text-forest-900 ring-1 ring-forest-900/10 transition hover:ring-forest-900/30 aria-checked:bg-forest-900 aria-checked:text-white">
                  50 to 300
                </ChoiceOption>
                <ChoiceOption scope="ob-crowd" value="2" kind="radio" role="radio" className="rounded-full bg-white px-5 py-2.5 text-sm font-medium text-forest-900 ring-1 ring-forest-900/10 transition hover:ring-forest-900/30 aria-checked:bg-forest-900 aria-checked:text-white">
                  300 to 2,000
                </ChoiceOption>
                <ChoiceOption scope="ob-crowd" value="3" kind="radio" role="radio" className="rounded-full bg-white px-5 py-2.5 text-sm font-medium text-forest-900 ring-1 ring-forest-900/10 transition hover:ring-forest-900/30 aria-checked:bg-forest-900 aria-checked:text-white">
                  2,000+
                </ChoiceOption>
              </div>
              </ChoiceScope>
            </StepPanel>
            {/* ===================== STEP 2: brand ===================== */}
            <StepPanel n={2}>
              <p className="font-display text-sm font-bold uppercase tracking-[.2em] text-brand-600">
                Step 2 · Your brand
              </p>
              <h1 className="mt-3 text-[34px] font-bold leading-[1.05] tracking-tight text-forest-900 sm:text-5xl">
                Make it look like you
              </h1>
              <p className="mt-3 text-lg text-ink-500">
                This is what guests see on your registration pages and emails. You can change it any time.
              </p>
              <div className="mt-9 grid gap-8 lg:grid-cols-[1fr_340px]">
                <div className="space-y-7">
                  <div>
                    <label htmlFor="ws-name" className="mb-1.5 block text-sm font-medium text-forest-900">
                      Organiser or brand name
                    </label>
                    <BrandNameInput id="ws-name" placeholder="Lagos Founders Meetup" autoComplete="organization" className="h-12 w-full rounded-xl border border-ink-100 bg-white px-4 text-forest-900 outline-none transition focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15" />
                  </div>
                  <div>
                    <label htmlFor="ws-slug" className="mb-1.5 block text-sm font-medium text-forest-900">
                      Your Iventis address
                    </label>
                    <div className="flex h-12 overflow-hidden rounded-xl border border-ink-100 bg-white focus-within:border-brand-500 focus-within:ring-4 focus-within:ring-brand-500/15">
                      <SlugInput id="ws-slug" placeholder="lagos-founders-meetup" className="min-w-0 flex-1 px-4 text-forest-900 outline-none placeholder:text-ink-300" />
                      <span className="flex items-center border-l border-ink-100 bg-paper px-4 text-sm text-ink-500">
                        .iventis.co
                      </span>
                    </div>
                    <p className="mt-2 flex items-center gap-1.5 text-sm text-brand-600">
                      <i className="fa-solid fa-circle-check" />
                      Available. You can connect your own domain later.
                    </p>
                  </div>
                  <div>
                    <span className="mb-1.5 block text-sm font-medium text-forest-900">
                      Logo
                    </span>
                    <label className="flex cursor-pointer items-center gap-4 rounded-2xl border-2 border-dashed border-ink-100 bg-white p-5 transition hover:border-brand-400">
                      <span className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl bg-brand-50 text-xl text-brand-600">
                        <i className="fa-regular fa-cloud-arrow-up" />
                      </span>
                      <span>
                        <b className="block text-forest-900">
                          Drop your logo or browse
                        </b>
                        <span className="text-sm text-ink-500">
                          PNG or SVG, square works best
                        </span>
                      </span>
                      <input type="file" accept="image/*" className="sr-only" />
                    </label>
                  </div>
                  <fieldset>
                    <legend className="mb-3 text-sm font-medium text-forest-900">
                      Brand colour
                    </legend>
                    <div className="flex flex-wrap gap-3">
                      <label className="cursor-pointer">
                        <Swatch name="brand" value="#0E8F62" className="peer sr-only" />
                        <span className="block h-11 w-11 rounded-full bg-[#0E8F62] ring-2 ring-transparent ring-offset-2 ring-offset-paper transition peer-checked:ring-forest-900" />
                      </label>
                      <label className="cursor-pointer">
                        <Swatch name="brand" value="#103C3B" className="peer sr-only" />
                        <span className="block h-11 w-11 rounded-full bg-[#103C3B] ring-2 ring-transparent ring-offset-2 ring-offset-paper transition peer-checked:ring-forest-900" />
                      </label>
                      <label className="cursor-pointer">
                        <Swatch name="brand" value="#E8B04B" className="peer sr-only" />
                        <span className="block h-11 w-11 rounded-full bg-[#E8B04B] ring-2 ring-transparent ring-offset-2 ring-offset-paper transition peer-checked:ring-forest-900" />
                      </label>
                      <label className="cursor-pointer">
                        <Swatch name="brand" value="#D9480F" className="peer sr-only" />
                        <span className="block h-11 w-11 rounded-full bg-[#D9480F] ring-2 ring-transparent ring-offset-2 ring-offset-paper transition peer-checked:ring-forest-900" />
                      </label>
                      <label className="cursor-pointer">
                        <Swatch name="brand" value="#C2255C" className="peer sr-only" />
                        <span className="block h-11 w-11 rounded-full bg-[#C2255C] ring-2 ring-transparent ring-offset-2 ring-offset-paper transition peer-checked:ring-forest-900" />
                      </label>
                      <label className="cursor-pointer">
                        <Swatch name="brand" value="#5F3DC4" className="peer sr-only" />
                        <span className="block h-11 w-11 rounded-full bg-[#5F3DC4] ring-2 ring-transparent ring-offset-2 ring-offset-paper transition peer-checked:ring-forest-900" />
                      </label>
                      <label className="cursor-pointer">
                        <Swatch name="brand" value="#1864AB" className="peer sr-only" />
                        <span className="block h-11 w-11 rounded-full bg-[#1864AB] ring-2 ring-transparent ring-offset-2 ring-offset-paper transition peer-checked:ring-forest-900" />
                      </label>
                    </div>
                  </fieldset>
                </div>
                {/* live preview */}
                <div className="lg:sticky lg:top-28 lg:self-start">
                  <p className="mb-3 text-xs font-bold uppercase tracking-widest text-ink-500">
                    Live preview
                  </p>
                  <BrandPreview className="overflow-hidden rounded-3xl bg-white shadow-lift ring-1 ring-ink-100">
                    <div className="flex items-center gap-2 border-b border-ink-100 bg-paper px-3 py-2">
                      <span className="flex gap-1">
                        <i className="h-2 w-2 rounded-full bg-ink-300" />
                        <i className="h-2 w-2 rounded-full bg-ink-300" />
                        <i className="h-2 w-2 rounded-full bg-ink-300" />
                      </span>
                      <span className="flex-1 truncate rounded bg-white px-2 py-0.5 text-[10px] text-ink-500">
                        <i className="fa-solid fa-lock mr-1 text-[8px]" />
                        <SlugPreview />
                        .iventis.co
                      </span>
                    </div>
                    <div className="relative h-32">
                      <Image src={meetupAudienceImg} alt="" className="h-full w-full object-cover" sizes="100vw" />
                      <div className="absolute inset-0 bg-gradient-to-t from-black/70 to-transparent" />
                      <BrandInitials className="absolute left-3 top-3 grid h-9 w-9 place-items-center rounded-xl bg-[var(--accent)] text-sm font-bold text-white shadow" />
                      <BrandName className="absolute bottom-2.5 left-3 right-3 font-display text-base font-bold text-white" />
                    </div>
                    <div className="space-y-2 p-4">
                      <p className="text-xs font-bold uppercase tracking-wider text-[var(--accent)]">
                        Next event · Thu 6 Mar
                      </p>
                      <div className="h-2 w-full rounded bg-ink-100" />
                      <div className="h-2 w-4/5 rounded bg-ink-100" />
                      <div className="mt-3 rounded-lg bg-[var(--accent)] py-2.5 text-center text-xs font-bold text-white">
                        Register now
                      </div>
                    </div>
                  </BrandPreview>
                </div>
              </div>
            </StepPanel>
            {/* ===================== STEP 3: platforms ===================== */}
            <StepPanel n={3}>
              <p className="font-display text-sm font-bold uppercase tracking-[.2em] text-brand-600">
                Step 3 · Your platforms
              </p>
              <h1 className="mt-3 text-[34px] font-bold leading-[1.05] tracking-tight text-forest-900 sm:text-5xl">
                Where do you list events today?
              </h1>
              <p className="mt-3 text-lg text-ink-500">
                Pick your platforms. Iventis will publish to them and bring every registration back into one list.
              </p>
              {/* extension banner */}
              <ExtCard className="group/ext relative isolate mt-9 overflow-hidden rounded-3xl bg-forest-900 p-6 text-white sm:p-8">
                <Image src={keynoteScreenImg} alt="" className="absolute inset-0 -z-20 h-full w-full object-cover opacity-20" sizes="100vw" />
                <div aria-hidden="true" className="absolute inset-0 -z-10 bg-gradient-to-r from-forest-950 via-forest-900/95 to-forest-900/60" />
                <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
                  <span className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl bg-gold-400 text-2xl text-forest-950">
                    <i className="fa-regular fa-puzzle-piece" />
                  </span>
                  <div className="flex-1">
                    <p className="font-display text-xl font-bold">
                      Add the Iventis extension
                    </p>
                    <p className="mt-1 text-sm text-white/65">
                      It fills in listing forms on each platform for you. Takes 20 seconds.
                    </p>
                  </div>
                  <ExtInstall className="inline-flex items-center justify-center gap-2 rounded-full bg-white px-5 py-3 font-semibold text-forest-950 transition hover:bg-gold-300 group-data-[installed=true]/ext:pointer-events-none group-data-[installed=true]/ext:bg-brand-500 group-data-[installed=true]/ext:text-white">
                    <i className="fa-brands fa-chrome group-data-[installed=true]/ext:hidden" />
                    <i className="fa-solid fa-check hidden group-data-[installed=true]/ext:inline" />
                    <span className="group-data-[installed=true]/ext:hidden">
                      Add to Chrome
                    </span>
                    <span className="hidden group-data-[installed=true]/ext:inline">
                      Installed
                    </span>
                  </ExtInstall>
                </div>
              </ExtCard>
              <div className="mt-6 grid gap-3 sm:grid-cols-2">
                <Toggle initial={true} data-toggle="" className="group flex items-center gap-4 rounded-2xl bg-white p-4 text-left ring-1 ring-forest-900/10 transition hover:ring-forest-900/30 aria-pressed:ring-2 aria-pressed:ring-brand-500">
                  <span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-[#F05537] font-bold text-white">
                    eb
                  </span>
                  <span className="flex-1">
                    <b className="block text-forest-900">
                      Eventbrite
                    </b>
                    <span className="text-sm text-ink-500">
                      Ticketing &amp; discovery
                    </span>
                  </span>
                  <span className="relative h-6 w-11 rounded-full bg-ink-100 transition group-aria-pressed:bg-brand-500">
                    <span className="absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition group-aria-pressed:translate-x-5" />
                  </span>
                </Toggle>
                <Toggle initial={true} data-toggle="" className="group flex items-center gap-4 rounded-2xl bg-white p-4 text-left ring-1 ring-forest-900/10 transition hover:ring-forest-900/30 aria-pressed:ring-2 aria-pressed:ring-brand-500">
                  <span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-forest-950 font-bold text-white">
                    lu
                  </span>
                  <span className="flex-1">
                    <b className="block text-forest-900">
                      Luma
                    </b>
                    <span className="text-sm text-ink-500">
                      Community events
                    </span>
                  </span>
                  <span className="relative h-6 w-11 rounded-full bg-ink-100 transition group-aria-pressed:bg-brand-500">
                    <span className="absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition group-aria-pressed:translate-x-5" />
                  </span>
                </Toggle>
                <Toggle initial={false} data-toggle="" className="group flex items-center gap-4 rounded-2xl bg-white p-4 text-left ring-1 ring-forest-900/10 transition hover:ring-forest-900/30 aria-pressed:ring-2 aria-pressed:ring-brand-500">
                  <span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-[#ED1C40] text-lg text-white">
                    <i className="fa-brands fa-meetup" />
                  </span>
                  <span className="flex-1">
                    <b className="block text-forest-900">
                      Meetup
                    </b>
                    <span className="text-sm text-ink-500">
                      Groups &amp; recurring events
                    </span>
                  </span>
                  <span className="relative h-6 w-11 rounded-full bg-ink-100 transition group-aria-pressed:bg-brand-500">
                    <span className="absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition group-aria-pressed:translate-x-5" />
                  </span>
                </Toggle>
                <Toggle initial={false} data-toggle="" className="group flex items-center gap-4 rounded-2xl bg-white p-4 text-left ring-1 ring-forest-900/10 transition hover:ring-forest-900/30 aria-pressed:ring-2 aria-pressed:ring-brand-500">
                  <span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-[#1877F2] text-lg text-white">
                    <i className="fa-brands fa-facebook-f" />
                  </span>
                  <span className="flex-1">
                    <b className="block text-forest-900">
                      Facebook Events
                    </b>
                    <span className="text-sm text-ink-500">
                      Pages &amp; groups
                    </span>
                  </span>
                  <span className="relative h-6 w-11 rounded-full bg-ink-100 transition group-aria-pressed:bg-brand-500">
                    <span className="absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition group-aria-pressed:translate-x-5" />
                  </span>
                </Toggle>
                <Toggle initial={false} data-toggle="" className="group flex items-center gap-4 rounded-2xl bg-white p-4 text-left ring-1 ring-forest-900/10 transition hover:ring-forest-900/30 aria-pressed:ring-2 aria-pressed:ring-brand-500">
                  <span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-[#0A66C2] text-lg text-white">
                    <i className="fa-brands fa-linkedin-in" />
                  </span>
                  <span className="flex-1">
                    <b className="block text-forest-900">
                      LinkedIn Events
                    </b>
                    <span className="text-sm text-ink-500">
                      Professional audiences
                    </span>
                  </span>
                  <span className="relative h-6 w-11 rounded-full bg-ink-100 transition group-aria-pressed:bg-brand-500">
                    <span className="absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition group-aria-pressed:translate-x-5" />
                  </span>
                </Toggle>
                <Toggle initial={false} data-toggle="" className="group flex items-center gap-4 rounded-2xl bg-white p-4 text-left ring-1 ring-forest-900/10 transition hover:ring-forest-900/30 aria-pressed:ring-2 aria-pressed:ring-brand-500">
                  <span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-gold-400 font-bold text-forest-950">
                    tx
                  </span>
                  <span className="flex-1">
                    <b className="block text-forest-900">
                      Tix.Africa
                    </b>
                    <span className="text-sm text-ink-500">
                      African ticketing
                    </span>
                  </span>
                  <span className="relative h-6 w-11 rounded-full bg-ink-100 transition group-aria-pressed:bg-brand-500">
                    <span className="absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition group-aria-pressed:translate-x-5" />
                  </span>
                </Toggle>
                <Toggle initial={false} data-toggle="" className="group flex items-center gap-4 rounded-2xl bg-white p-4 text-left ring-1 ring-forest-900/10 transition hover:ring-forest-900/30 aria-pressed:ring-2 aria-pressed:ring-brand-500">
                  <span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-[#2B2D42] font-bold text-white">
                    ae
                  </span>
                  <span className="flex-1">
                    <b className="block text-forest-900">
                      AllEvents
                    </b>
                    <span className="text-sm text-ink-500">
                      Local discovery
                    </span>
                  </span>
                  <span className="relative h-6 w-11 rounded-full bg-ink-100 transition group-aria-pressed:bg-brand-500">
                    <span className="absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition group-aria-pressed:translate-x-5" />
                  </span>
                </Toggle>
                <div className="flex items-center gap-4 rounded-2xl border-2 border-dashed border-forest-900/15 p-4">
                  <span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-white text-ink-500">
                    <i className="fa-regular fa-plus" />
                  </span>
                  <span className="flex-1 text-sm text-ink-500">
                    Using another platform?{" "}
                    <a href="#" className="font-semibold text-forest-900 underline underline-offset-2">
                      Tell us
                    </a>
                  </span>
                </div>
              </div>
              <p className="mt-5 flex items-start gap-2 text-sm text-ink-500">
                <i className="fa-regular fa-shield-check mt-0.5 text-brand-500" />
                You stay signed in to your own accounts. Iventis never stores platform passwords.
              </p>
            </StepPanel>
            {/* ===================== STEP 4: crowd & team ===================== */}
            <StepPanel n={4}>
              <p className="font-display text-sm font-bold uppercase tracking-[.2em] text-brand-600">
                Step 4 · Your crowd &amp; team
              </p>
              <h1 className="mt-3 text-[34px] font-bold leading-[1.05] tracking-tight text-forest-900 sm:text-5xl">
                Bring your people with you
              </h1>
              <p className="mt-3 text-lg text-ink-500">
                Import past guests so your next event starts with an audience, and invite anyone who helps you run things.
              </p>
              <div className="mt-9 grid gap-6 lg:grid-cols-2">
                {/* import */}
                <div className="rounded-3xl bg-white p-6 ring-1 ring-forest-900/10 sm:p-7">
                  <div className="flex items-center gap-3">
                    <span className="grid h-11 w-11 place-items-center rounded-xl bg-brand-50 text-brand-600">
                      <i className="fa-regular fa-address-book" />
                    </span>
                    <div>
                      <h2 className="text-lg font-bold text-forest-900">
                        Import past guests
                      </h2>
                      <p className="text-sm text-ink-500">
                        Optional. You can do this later.
                      </p>
                    </div>
                  </div>
                  <label className="mt-5 flex cursor-pointer flex-col items-center rounded-2xl border-2 border-dashed border-ink-100 px-5 py-8 text-center transition hover:border-brand-400 hover:bg-brand-50/40">
                    <i className="fa-regular fa-file-csv text-3xl text-brand-500" />
                    <b className="mt-3 text-forest-900">
                      Drop a CSV file
                    </b>
                    <span className="text-sm text-ink-500">
                      or click to browse
                    </span>
                    <input type="file" accept=".csv" className="sr-only" />
                  </label>
                  <p className="mt-5 text-xs font-bold uppercase tracking-widest text-ink-500">
                    Or import from
                  </p>
                  <div className="mt-3 grid grid-cols-3 gap-2">
                    <button type="button" className="flex flex-col items-center gap-1.5 rounded-xl p-3 text-xs font-medium text-forest-900 ring-1 ring-forest-900/10 transition hover:ring-forest-900/30">
                      <span className="grid h-8 w-8 place-items-center rounded-lg bg-[#F05537] text-[11px] font-bold text-white">
                        eb
                      </span>
                      Eventbrite
                    </button>
                    <button type="button" className="flex flex-col items-center gap-1.5 rounded-xl p-3 text-xs font-medium text-forest-900 ring-1 ring-forest-900/10 transition hover:ring-forest-900/30">
                      <span className="grid h-8 w-8 place-items-center rounded-lg bg-[#FFE01B] text-forest-950">
                        <i className="fa-brands fa-mailchimp" />
                      </span>
                      Mailchimp
                    </button>
                    <button type="button" className="flex flex-col items-center gap-1.5 rounded-xl p-3 text-xs font-medium text-forest-900 ring-1 ring-forest-900/10 transition hover:ring-forest-900/30">
                      <span className="grid h-8 w-8 place-items-center rounded-lg bg-white text-[#4285F4] ring-1 ring-ink-100">
                        <i className="fa-brands fa-google" />
                      </span>
                      Google
                    </button>
                  </div>
                </div>
                {/* invite team */}
                <div className="rounded-3xl bg-white p-6 ring-1 ring-forest-900/10 sm:p-7">
                  <div className="flex items-center gap-3">
                    <span className="grid h-11 w-11 place-items-center rounded-xl bg-gold-100 text-gold-700">
                      <i className="fa-regular fa-users" />
                    </span>
                    <div>
                      <h2 className="text-lg font-bold text-forest-900">
                        Invite your team
                      </h2>
                      <p className="text-sm text-ink-500">
                        Co-organisers, volunteers, door staff
                      </p>
                    </div>
                  </div>
                  <Invites />
                  <div className="mt-6 rounded-2xl bg-paper p-4">
                    <p className="text-xs font-bold uppercase tracking-widest text-ink-500">
                      Who can do what
                    </p>
                    <ul className="mt-3 space-y-2 text-sm">
                      <li className="flex gap-2">
                        <b className="w-24 shrink-0 text-forest-900">
                          Organiser
                        </b>
                        <span className="text-ink-500">
                          Everything, including billing
                        </span>
                      </li>
                      <li className="flex gap-2">
                        <b className="w-24 shrink-0 text-forest-900">
                          Editor
                        </b>
                        <span className="text-ink-500">
                          Events, emails and contacts
                        </span>
                      </li>
                      <li className="flex gap-2">
                        <b className="w-24 shrink-0 text-forest-900">
                          Door staff
                        </b>
                        <span className="text-ink-500">
                          Check-in app only
                        </span>
                      </li>
                    </ul>
                  </div>
                </div>
              </div>
            </StepPanel>
            {/* ===================== STEP 5: done ===================== */}
            <StepPanel n={5}>
              <div className="relative isolate overflow-hidden rounded-[36px] bg-forest-950 px-6 py-14 text-center text-white sm:px-12 sm:py-20">
                <Image src={confettiImg} alt="" className="absolute inset-0 -z-20 h-full w-full object-cover opacity-60" sizes="100vw" />
                <div aria-hidden="true" className="absolute inset-0 -z-10 bg-gradient-to-t from-forest-950 via-forest-950/60 to-forest-950/20" />
                <span className="mx-auto grid h-20 w-20 place-items-center rounded-full bg-gold-400 text-3xl text-forest-950 shadow-gold">
                  <i className="fa-solid fa-ticket-simple -rotate-12" />
                </span>
                <h1 className="mx-auto mt-7 max-w-2xl font-display text-[38px] font-bold uppercase leading-[.95] tracking-tight sm:text-6xl">
                  You&apos;re all set,{" "}
                  <span className="text-gold-400">
                    <FirstName />
                  </span>
                </h1>
                <p className="mx-auto mt-5 max-w-lg text-lg text-white/70">
                  Your workspace is ready. Create your first event and we&apos;ll help you list it everywhere.
                </p>
                <div className="mt-9 flex flex-wrap justify-center gap-3">
                  <Link href="/events/new" className="inline-flex items-center gap-2.5 rounded-full bg-gold-400 px-7 py-4 font-semibold text-forest-950 shadow-gold transition hover:-translate-y-0.5 hover:bg-gold-300">
                    <i className="fa-regular fa-calendar-plus" />
                    Create my first event
                  </Link>
                  <Link href="/dashboard" className="inline-flex items-center gap-2 rounded-full border border-white/30 px-7 py-4 font-medium text-white backdrop-blur transition hover:bg-white/10">
                    Go to dashboard
                  </Link>
                </div>
              </div>
              <div className="mt-6 grid gap-3 sm:grid-cols-3">
                <div className="flex items-center gap-3 rounded-2xl bg-white p-4 ring-1 ring-forest-900/10">
                  <span className="grid h-10 w-10 place-items-center rounded-full bg-brand-500 text-white">
                    <i className="fa-solid fa-check" />
                  </span>
                  <span className="text-sm">
                    <b className="block text-forest-900">
                      Workspace
                    </b>
                    <span className="text-ink-500">
                      lagos-founders-meetup
                    </span>
                  </span>
                </div>
                <div className="flex items-center gap-3 rounded-2xl bg-white p-4 ring-1 ring-forest-900/10">
                  <span className="grid h-10 w-10 place-items-center rounded-full bg-brand-500 text-white">
                    <i className="fa-solid fa-check" />
                  </span>
                  <span className="text-sm">
                    <b className="block text-forest-900">
                      2 platforms
                    </b>
                    <span className="text-ink-500">
                      Eventbrite, Luma
                    </span>
                  </span>
                </div>
                <div className="flex items-center gap-3 rounded-2xl bg-white p-4 ring-1 ring-forest-900/10">
                  <span className="grid h-10 w-10 place-items-center rounded-full bg-gold-400 text-forest-950">
                    <i className="fa-regular fa-clock" />
                  </span>
                  <span className="text-sm">
                    <b className="block text-forest-900">
                      Team invites
                    </b>
                    <span className="text-ink-500">
                      Sent, waiting to join
                    </span>
                  </span>
                </div>
              </div>
            </StepPanel>
          </div>
        </main>
        {/* action bar */}
        <WizardFooter />
      </div>
    </WizardRoot>
    </>
  );
}
