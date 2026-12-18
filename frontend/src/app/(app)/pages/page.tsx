import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import dinnerSocialImg from "@/assets/images/dinner-social.jpg";
import festivalPhonesImg from "@/assets/images/festival-phones.jpg";
import keynoteScreenImg from "@/assets/images/keynote-screen.jpg";
import meetupAudienceImg from "@/assets/images/meetup-audience.jpg";
import peopleP1Img from "@/assets/images/people/p1.jpg";
import peopleP2Img from "@/assets/images/people/p2.jpg";
import peopleP3Img from "@/assets/images/people/p3.jpg";
import { PagePreview, SslStep, VerifyButton, VerifyScope } from "@/components/app/pages";
import { ChoiceInput, ChoiceOption, ChoiceScope, ChoiceShow } from "@/components/ui/choice";
import { Toggle, ToggleScope, ToggleShow } from "@/components/ui/toggle";
import { CopyButton, Toast } from "@/components/ui/toast";

export const metadata: Metadata = {
  title: { absolute: "Registration pages · Iventis" },
};

export default function PagesPage() {
  return (
    <>
    <main className="px-4 py-8 sm:px-6 lg:px-8 lg:py-10">
      <div className="mx-auto max-w-[1320px]">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="text-[32px] font-bold leading-tight tracking-tight text-forest-900 sm:text-4xl">
              Registration pages
            </h1>
            <p className="mt-1 text-ink-500">
              Your own sign-up pages, on your own address. Every registration lands straight in Iventis.
            </p>
          </div>
          <a href="#" className="inline-flex items-center justify-center gap-2 rounded-full bg-white px-5 py-3 text-sm font-semibold text-forest-900 ring-1 ring-forest-900/10 hover:ring-forest-900/30">
            <i className="fa-regular fa-arrow-up-right-from-square text-xs" />
            View your organiser page
          </a>
        </div>
        {/* ============ <DomainSettings /> ============ */}
        <ChoiceScope name="domain" initial="custom">
        <VerifyScope>
        <section className="mt-8 rounded-[28px] bg-white p-6 ring-1 ring-forest-900/10 sm:p-8">
          <h2 className="text-xl font-bold text-forest-900">
            Where your pages live
          </h2>
          <p className="text-sm text-ink-500">
            Pick one. You can switch any time and old links keep working.
          </p>
          <div data-single="" data-domain-pick="" role="radiogroup" aria-label="Page address" className="mt-6 grid gap-3 md:grid-cols-3">
            <ChoiceOption scope="domain" value="path" kind="radio" role="radio" data-value="path" className="group rounded-2xl p-5 text-left ring-1 ring-forest-900/10 transition hover:ring-forest-900/30 aria-checked:bg-forest-900 aria-checked:text-white aria-checked:ring-forest-900">
              <div className="flex items-center justify-between">
                <i className="fa-regular fa-link-simple text-xl text-brand-500 group-aria-checked:text-gold-400" />
                <span className="grid h-5 w-5 place-items-center rounded-full border-2 border-ink-300 group-aria-checked:border-gold-400">
                  <span className="h-2 w-2 rounded-full bg-gold-400 opacity-0 group-aria-checked:opacity-100" />
                </span>
              </div>
              <p className="mt-4 font-display text-lg font-bold">
                Iventis link
              </p>
              <p className="mt-1 truncate font-mono text-xs opacity-70">
                iventis.co/e/product-summit
              </p>
              <p className="mt-3 text-xs opacity-60">
                Free · live instantly
              </p>
            </ChoiceOption>
            <ChoiceOption scope="domain" value="sub" kind="radio" role="radio" data-value="sub" className="group rounded-2xl p-5 text-left ring-1 ring-forest-900/10 transition hover:ring-forest-900/30 aria-checked:bg-forest-900 aria-checked:text-white aria-checked:ring-forest-900">
              <div className="flex items-center justify-between">
                <i className="fa-regular fa-sitemap text-xl text-brand-500 group-aria-checked:text-gold-400" />
                <span className="grid h-5 w-5 place-items-center rounded-full border-2 border-ink-300 group-aria-checked:border-gold-400">
                  <span className="h-2 w-2 rounded-full bg-gold-400 opacity-0 group-aria-checked:opacity-100" />
                </span>
              </div>
              <p className="mt-4 font-display text-lg font-bold">
                Subdomain
              </p>
              <p className="mt-1 truncate font-mono text-xs opacity-70">
                lagosfounders.iventis.co
              </p>
              <p className="mt-3 text-xs opacity-60">
                Free · all events on one page
              </p>
            </ChoiceOption>
            <ChoiceOption scope="domain" value="custom" kind="radio" role="radio" data-value="custom" className="group rounded-2xl p-5 text-left ring-1 ring-forest-900/10 transition hover:ring-forest-900/30 aria-checked:bg-forest-900 aria-checked:text-white aria-checked:ring-forest-900">
              <div className="flex items-center justify-between">
                <i className="fa-regular fa-globe text-xl text-brand-500 group-aria-checked:text-gold-400" />
                <span className="grid h-5 w-5 place-items-center rounded-full border-2 border-ink-300 group-aria-checked:border-gold-400">
                  <span className="h-2 w-2 rounded-full bg-gold-400 opacity-0 group-aria-checked:opacity-100" />
                </span>
              </div>
              <p className="mt-4 font-display text-lg font-bold">
                Your own domain
              </p>
              <p className="mt-1 truncate font-mono text-xs opacity-70">
                events.lagosfounders.com
              </p>
              <p className="mt-3 text-xs opacity-60">
                Organiser plan · SSL included
              </p>
            </ChoiceOption>
          </div>
          {/* custom domain setup */}
          <ChoiceShow scope="domain" values={["custom"]} mode="attr" data-domain-panel="custom" className="mt-6 grid gap-6 rounded-2xl bg-paper p-5 sm:p-6 lg:grid-cols-[1fr_300px]">
            <div className="min-w-0">
              <label htmlFor="domain" className="mb-1.5 block text-sm font-medium text-forest-900">
                Your domain
              </label>
              <div className="flex gap-2">
                <input id="domain" defaultValue="events.lagosfounders.com" className="h-11 min-w-0 flex-1 rounded-xl border border-ink-100 bg-white px-3.5 font-mono text-sm text-forest-900 outline-none focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15" />
                <VerifyButton className="shrink-0 rounded-xl bg-forest-900 px-4 text-sm font-semibold text-white hover:bg-forest-800">
                  Check now
                </VerifyButton>
              </div>
              <p className="mt-5 text-sm font-medium text-forest-900">
                Add this record where you bought your domain
              </p>
              <div className="iv-scroll mt-2 overflow-x-auto rounded-xl bg-white ring-1 ring-ink-100">
                <table className="w-full min-w-[440px] text-left text-sm">
                  <thead className="text-xs uppercase tracking-wider text-ink-500">
                    <tr className="border-b border-ink-100">
                      <th className="px-4 py-2.5 font-medium">
                        Type
                      </th>
                      <th className="px-4 py-2.5 font-medium">
                        Name
                      </th>
                      <th className="px-4 py-2.5 font-medium">
                        Value
                      </th>
                      <th className="px-4 py-2.5">
                        <span className="sr-only">
                          Copy
                        </span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td className="px-4 py-3 font-mono font-semibold text-forest-900">
                        CNAME
                      </td>
                      <td className="px-4 py-3 font-mono text-forest-900">
                        events
                      </td>
                      <td className="px-4 py-3 font-mono text-forest-900">
                        pages.iventis.co
                      </td>
                      <td className="px-4 py-3 text-right">
                        <CopyButton text="pages.iventis.co" className="rounded-lg bg-paper px-2.5 py-1 text-xs font-semibold text-forest-900 hover:bg-paper-200">
                          <i className="fa-regular fa-copy mr-1" />
                          Copy
                        </CopyButton>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <p className="mt-3 text-xs text-ink-500">
                Using GoDaddy, Namecheap, Cloudflare or Whogohost?{" "}
                <a href="#" className="font-semibold text-brand-600">
                  See step-by-step guides
                </a>
              </p>
            </div>
            <ol className="space-y-3">
              <li className="flex items-center gap-3 rounded-xl bg-white p-3.5 text-sm ring-1 ring-ink-100">
                <span className="grid h-8 w-8 place-items-center rounded-full bg-brand-500 text-xs text-white">
                  <i className="fa-solid fa-check" />
                </span>
                <span className="flex-1">
                  <b className="block text-forest-900">
                    Domain added
                  </b>
                  <span className="text-xs text-ink-500">
                    events.lagosfounders.com
                  </span>
                </span>
              </li>
              <li className="flex items-center gap-3 rounded-xl bg-white p-3.5 text-sm ring-1 ring-ink-100">
                <span className="grid h-8 w-8 place-items-center rounded-full bg-brand-500 text-xs text-white">
                  <i className="fa-solid fa-check" />
                </span>
                <span className="flex-1">
                  <b className="block text-forest-900">
                    DNS record found
                  </b>
                  <span className="text-xs text-ink-500">
                    Checked 3 min ago
                  </span>
                </span>
              </li>
              <SslStep>SSL certificate</SslStep>
            </ol>
          </ChoiceShow>
        </section>
        </VerifyScope>
        </ChoiceScope>
        {/* ============ <PageStyle /> editor + phone preview ============ */}
        <ChoiceScope name="theme" initial="photo">
        <ChoiceScope name="accent" initial="#0E8F62">
        <ToggleScope initial={{ countdown: true, going: true, left: true, ivy: false }}>
        <section className="mt-6 grid gap-6 lg:grid-cols-[1fr_380px]">
          <div className="rounded-[28px] bg-white p-6 ring-1 ring-forest-900/10 sm:p-8">
            <h2 className="text-xl font-bold text-forest-900">
              Page style
            </h2>
            <p className="text-sm text-ink-500">
              Applies to every registration page. Override per event when you need to.
            </p>
            <div className="mt-6 grid gap-6 @container">
              <fieldset>
                <legend className="mb-2 text-sm font-medium text-forest-900">
                  Look
                </legend>
                <div data-single="" data-theme-pick="" role="radiogroup" aria-label="Look" className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  <ChoiceOption scope="theme" value="photo" kind="radio" role="radio" data-value="photo" className="rounded-2xl p-2 text-left ring-2 ring-transparent transition aria-checked:ring-brand-500">
                    <span className="block h-20 overflow-hidden rounded-xl">
                      <Image src={keynoteScreenImg} alt="" className="h-full w-full object-cover" sizes="100vw" />
                    </span>
                    <span className="mt-2 block text-sm font-semibold text-forest-900">
                      Photo hero
                    </span>
                  </ChoiceOption>
                  <ChoiceOption scope="theme" value="dark" kind="radio" role="radio" data-value="dark" className="rounded-2xl p-2 text-left ring-2 ring-transparent transition aria-checked:ring-brand-500">
                    <span className="block h-20 rounded-xl bg-forest-950 p-3">
                      <span className="block h-2 w-2/3 rounded bg-white/80" />
                      <span className="mt-2 block h-1.5 w-1/2 rounded bg-white/30" />
                      <span className="mt-3 block h-3 w-1/3 rounded bg-gold-400" />
                    </span>
                    <span className="mt-2 block text-sm font-semibold text-forest-900">
                      Night
                    </span>
                  </ChoiceOption>
                  <ChoiceOption scope="theme" value="light" kind="radio" role="radio" data-value="light" className="rounded-2xl p-2 text-left ring-2 ring-transparent transition aria-checked:ring-brand-500">
                    <span className="block h-20 rounded-xl bg-paper p-3 ring-1 ring-ink-100">
                      <span className="block h-2 w-2/3 rounded bg-forest-900" />
                      <span className="mt-2 block h-1.5 w-1/2 rounded bg-ink-300" />
                      <span className="mt-3 block h-3 w-1/3 rounded bg-brand-500" />
                    </span>
                    <span className="mt-2 block text-sm font-semibold text-forest-900">
                      Clean
                    </span>
                  </ChoiceOption>
                </div>
              </fieldset>
              <fieldset>
                <legend className="mb-2 text-sm font-medium text-forest-900">
                  Button colour
                </legend>
                <div className="flex flex-wrap gap-2.5">
                  <label className="cursor-pointer">
                    <ChoiceInput scope="accent" value="#0E8F62" name="page-accent" data-page-accent="" className="peer sr-only" />
                    <span className="block h-10 w-10 rounded-full bg-[#0E8F62] ring-2 ring-transparent ring-offset-2 peer-checked:ring-forest-900" />
                  </label>
                  <label className="cursor-pointer">
                    <ChoiceInput scope="accent" value="#E8B04B" name="page-accent" data-page-accent="" className="peer sr-only" />
                    <span className="block h-10 w-10 rounded-full bg-[#E8B04B] ring-2 ring-transparent ring-offset-2 peer-checked:ring-forest-900" />
                  </label>
                  <label className="cursor-pointer">
                    <ChoiceInput scope="accent" value="#C2255C" name="page-accent" data-page-accent="" className="peer sr-only" />
                    <span className="block h-10 w-10 rounded-full bg-[#C2255C] ring-2 ring-transparent ring-offset-2 peer-checked:ring-forest-900" />
                  </label>
                  <label className="cursor-pointer">
                    <ChoiceInput scope="accent" value="#5F3DC4" name="page-accent" data-page-accent="" className="peer sr-only" />
                    <span className="block h-10 w-10 rounded-full bg-[#5F3DC4] ring-2 ring-transparent ring-offset-2 peer-checked:ring-forest-900" />
                  </label>
                  <label className="cursor-pointer">
                    <ChoiceInput scope="accent" value="#1864AB" name="page-accent" data-page-accent="" className="peer sr-only" />
                    <span className="block h-10 w-10 rounded-full bg-[#1864AB] ring-2 ring-transparent ring-offset-2 peer-checked:ring-forest-900" />
                  </label>
                </div>
              </fieldset>
              <div>
                <p className="mb-2 text-sm font-medium text-forest-900">
                  Show on the page
                </p>
                <div className="grid gap-2 @lg:grid-cols-2">
                  <Toggle name="countdown" data-show="countdown" className="group flex items-center justify-between gap-3 rounded-xl border border-ink-100 px-4 py-3 text-left text-sm transition aria-pressed:border-brand-500">
                    <span className="font-medium text-forest-900">
                      <i className="fa-regular fa-hourglass-half mr-2 w-4 text-ink-500" />
                      Countdown
                    </span>
                    <span className="relative h-6 w-11 shrink-0 rounded-full bg-ink-100 transition group-aria-pressed:bg-brand-500">
                      <span className="absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition group-aria-pressed:translate-x-5" />
                    </span>
                  </Toggle>
                  <Toggle name="going" data-show="going" className="group flex items-center justify-between gap-3 rounded-xl border border-ink-100 px-4 py-3 text-left text-sm transition aria-pressed:border-brand-500">
                    <span className="font-medium text-forest-900">
                      <i className="fa-regular fa-users mr-2 w-4 text-ink-500" />
                      Who&apos;s going
                    </span>
                    <span className="relative h-6 w-11 shrink-0 rounded-full bg-ink-100 transition group-aria-pressed:bg-brand-500">
                      <span className="absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition group-aria-pressed:translate-x-5" />
                    </span>
                  </Toggle>
                  <Toggle name="left" data-show="left" className="group flex items-center justify-between gap-3 rounded-xl border border-ink-100 px-4 py-3 text-left text-sm transition aria-pressed:border-brand-500">
                    <span className="font-medium text-forest-900">
                      <i className="fa-regular fa-fire mr-2 w-4 text-ink-500" />
                      Tickets left
                    </span>
                    <span className="relative h-6 w-11 shrink-0 rounded-full bg-ink-100 transition group-aria-pressed:bg-brand-500">
                      <span className="absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition group-aria-pressed:translate-x-5" />
                    </span>
                  </Toggle>
                  <Toggle name="ivy" data-show="ivy" className="group flex items-center justify-between gap-3 rounded-xl border border-ink-100 px-4 py-3 text-left text-sm transition aria-pressed:border-brand-500">
                    <span className="font-medium text-forest-900">
                      <i className="fa-solid fa-sparkles mr-2 w-4 text-ink-500" />
                      Ivy answers questions
                    </span>
                    <span className="relative h-6 w-11 shrink-0 rounded-full bg-ink-100 transition group-aria-pressed:bg-brand-500">
                      <span className="absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition group-aria-pressed:translate-x-5" />
                    </span>
                  </Toggle>
                </div>
              </div>
              <div className="grid gap-4 @lg:grid-cols-2">
                <div>
                  <label htmlFor="meta" className="mb-1.5 block text-sm font-medium text-forest-900">
                    Tracking pixel
                  </label>
                  <input id="meta" placeholder="Meta / Google tag ID" className="h-11 w-full rounded-xl border border-ink-100 px-3.5 text-sm text-forest-900 outline-none placeholder:text-ink-300 focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15" />
                </div>
                <div>
                  <label htmlFor="lang" className="mb-1.5 block text-sm font-medium text-forest-900">
                    Page language
                  </label>
                  <select id="lang" className="h-11 w-full rounded-xl border border-ink-100 bg-white px-3.5 text-sm text-forest-900 outline-none focus:border-brand-500">
                    <option>
                      English
                    </option>
                    <option>
                      French
                    </option>
                    <option>
                      Portuguese
                    </option>
                  </select>
                </div>
              </div>
            </div>
          </div>
          {/* phone preview */}
          <div className="lg:sticky lg:top-24 lg:self-start">
            <p className="mb-3 text-center text-xs font-bold uppercase tracking-widest text-ink-500">
              Live preview
            </p>
            <div className="mx-auto w-[300px] rounded-[44px] bg-forest-950 p-3 shadow-poster">
              <PagePreview className="group/p h-[580px] overflow-hidden rounded-[34px] bg-white data-[theme=dark]:bg-forest-950 data-[theme=light]:bg-paper">
                <div className="flex items-center justify-between px-6 pb-1 pt-3 text-[11px] font-semibold text-forest-900 group-data-[theme=dark]/p:text-white">
                  <span>
                    9:41
                  </span>
                  <span className="flex gap-1">
                    <i className="fa-solid fa-signal" />
                    <i className="fa-solid fa-battery-three-quarters" />
                  </span>
                </div>
                <div className="relative h-44 group-data-[theme=dark]/p:hidden group-data-[theme=light]/p:hidden">
                  <Image src={keynoteScreenImg} alt="" className="h-full w-full object-cover" sizes="100vw" />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/80 to-transparent" />
                  <p className="absolute bottom-3 left-4 right-4 font-display text-xl font-bold leading-tight text-white">
                    Lagos Product Summit 2026
                  </p>
                </div>
                <div className="hidden px-5 pb-2 pt-5 group-data-[theme=dark]/p:block group-data-[theme=light]/p:block">
                  <span className="grid h-10 w-10 place-items-center rounded-xl bg-[var(--accent)] font-display text-sm font-bold text-white">
                    LF
                  </span>
                  <p className="mt-4 font-display text-2xl font-bold leading-tight text-forest-900 group-data-[theme=dark]/p:text-white">
                    Lagos Product Summit 2026
                  </p>
                </div>
                <div className="space-y-3 p-5 text-sm">
                  <p className="text-ink-500 group-data-[theme=dark]/p:text-white/60">
                    <i className="fa-regular fa-calendar mr-1.5 text-[var(--accent)]" />
                    Sat 28 Nov · 9:00 AM
                  </p>
                  <p className="text-ink-500 group-data-[theme=dark]/p:text-white/60">
                    <i className="fa-regular fa-location-dot mr-1.5 text-[var(--accent)]" />
                    Landmark Centre, Lagos
                  </p>
                  <ToggleShow name="countdown" data-show-out="countdown" className="grid grid-cols-3 gap-1.5 text-center">
                    <span className="rounded-lg bg-paper py-1.5 group-data-[theme=dark]/p:bg-white/10 group-data-[theme=light]/p:bg-white">
                      <b className="block font-display text-forest-900 group-data-[theme=dark]/p:text-white">
                        17
                      </b>
                      <span className="text-[10px] text-ink-500">
                        days
                      </span>
                    </span>
                    <span className="rounded-lg bg-paper py-1.5 group-data-[theme=dark]/p:bg-white/10 group-data-[theme=light]/p:bg-white">
                      <b className="block font-display text-forest-900 group-data-[theme=dark]/p:text-white">
                        06
                      </b>
                      <span className="text-[10px] text-ink-500">
                        hrs
                      </span>
                    </span>
                    <span className="rounded-lg bg-paper py-1.5 group-data-[theme=dark]/p:bg-white/10 group-data-[theme=light]/p:bg-white">
                      <b className="block font-display text-forest-900 group-data-[theme=dark]/p:text-white">
                        42
                      </b>
                      <span className="text-[10px] text-ink-500">
                        mins
                      </span>
                    </span>
                  </ToggleShow>
                  <ToggleShow name="going" data-show-out="going" className="flex items-center gap-2">
                    <span className="flex -space-x-2">
                      <Image src={peopleP1Img} alt="" className="h-7 w-7 rounded-full object-cover ring-2 ring-white" sizes="28px" />
                      <Image src={peopleP2Img} alt="" className="h-7 w-7 rounded-full object-cover ring-2 ring-white" sizes="28px" />
                      <Image src={peopleP3Img} alt="" className="h-7 w-7 rounded-full object-cover ring-2 ring-white" sizes="28px" />
                    </span>
                    <span className="text-xs text-ink-500 group-data-[theme=dark]/p:text-white/60">
                      412 going
                    </span>
                  </ToggleShow>
                  <div className="rounded-xl border border-ink-100 p-3 group-data-[theme=dark]/p:border-white/15">
                    <div className="flex items-center justify-between">
                      <b className="text-forest-900 group-data-[theme=dark]/p:text-white">
                        Standard
                      </b>
                      <b className="text-forest-900 group-data-[theme=dark]/p:text-white">
                        ₦25,000
                      </b>
                    </div>
                    <ToggleShow name="left" as="p" data-show-out="left" className="mt-1 text-xs font-semibold text-[#C2255C]">
                      <i className="fa-regular fa-fire mr-1" />
                      Only 90 left
                    </ToggleShow>
                  </div>
                  <div className="rounded-xl bg-[var(--accent)] py-3 text-center text-sm font-bold text-white">
                    Register
                  </div>
                  <ToggleShow name="ivy" data-show-out="ivy" className="flex items-center gap-2 rounded-xl bg-paper p-2.5 text-xs text-ink-700 group-data-[theme=dark]/p:bg-white/10 group-data-[theme=dark]/p:text-white/80">
                    <i className="fa-solid fa-sparkles text-gold-500" />
                    Questions? Ask Ivy about parking, schedule…
                  </ToggleShow>
                </div>
              </PagePreview>
            </div>
          </div>
        </section>
        </ToggleScope>
        </ChoiceScope>
        </ChoiceScope>
        {/* ============ <PagesList /> ============ */}
        <section className="mt-6 rounded-[28px] bg-white p-6 ring-1 ring-forest-900/10 sm:p-8">
          <h2 className="text-xl font-bold text-forest-900">
            Your pages
          </h2>
          <ul className="mt-5 divide-y divide-ink-100">
            <li className="flex flex-wrap items-center gap-4 py-4">
              <Image src={keynoteScreenImg} alt="" className="h-14 w-20 rounded-xl object-cover" sizes="80px" />
              <div className="min-w-0 flex-1">
                <b className="block truncate text-forest-900">
                  Lagos Product Summit 2026
                </b>
                <span className="block truncate font-mono text-xs text-ink-500">
                  events.lagosfounders.com/product-summit
                </span>
              </div>
              <div className="flex gap-6 text-sm">
                <span>
                  <b className="block font-display text-lg text-forest-900">
                    5,840
                  </b>
                  <span className="text-xs text-ink-500">
                    visits
                  </span>
                </span>
                <span>
                  <b className="block font-display text-lg text-forest-900">
                    7.1%
                  </b>
                  <span className="text-xs text-ink-500">
                    signed up
                  </span>
                </span>
              </div>
              <span className="rounded-full bg-brand-50 px-2.5 py-1 text-xs font-semibold text-brand-700">
                Live
              </span>
              <div className="flex gap-1">
                <CopyButton text="events.lagosfounders.com/product-summit" aria-label="Copy link" className="grid h-9 w-9 place-items-center rounded-full text-ink-500 hover:bg-paper">
                  <i className="fa-regular fa-copy" />
                </CopyButton>
                <a href="#" aria-label="Open page" className="grid h-9 w-9 place-items-center rounded-full text-ink-500 hover:bg-paper">
                  <i className="fa-regular fa-arrow-up-right-from-square text-sm" />
                </a>
              </div>
            </li>
            <li className="flex flex-wrap items-center gap-4 py-4">
              <Image src={meetupAudienceImg} alt="" className="h-14 w-20 rounded-xl object-cover" sizes="80px" />
              <div className="min-w-0 flex-1">
                <b className="block truncate text-forest-900">
                  Design Meetup #14
                </b>
                <span className="block truncate font-mono text-xs text-ink-500">
                  events.lagosfounders.com/design-meetup-14
                </span>
              </div>
              <div className="flex gap-6 text-sm">
                <span>
                  <b className="block font-display text-lg text-forest-900">
                    1,120
                  </b>
                  <span className="text-xs text-ink-500">
                    visits
                  </span>
                </span>
                <span>
                  <b className="block font-display text-lg text-forest-900">
                    5.4%
                  </b>
                  <span className="text-xs text-ink-500">
                    signed up
                  </span>
                </span>
              </div>
              <span className="rounded-full bg-brand-50 px-2.5 py-1 text-xs font-semibold text-brand-700">
                Live
              </span>
              <div className="flex gap-1">
                <CopyButton text="events.lagosfounders.com/design-meetup-14" aria-label="Copy link" className="grid h-9 w-9 place-items-center rounded-full text-ink-500 hover:bg-paper">
                  <i className="fa-regular fa-copy" />
                </CopyButton>
                <a href="#" aria-label="Open page" className="grid h-9 w-9 place-items-center rounded-full text-ink-500 hover:bg-paper">
                  <i className="fa-regular fa-arrow-up-right-from-square text-sm" />
                </a>
              </div>
            </li>
            <li className="flex flex-wrap items-center gap-4 py-4">
              <Image src={dinnerSocialImg} alt="" className="h-14 w-20 rounded-xl object-cover" sizes="80px" />
              <div className="min-w-0 flex-1">
                <b className="block truncate text-forest-900">
                  Founders Supper Club
                </b>
                <span className="block truncate font-mono text-xs text-ink-500">
                  events.lagosfounders.com/supper-club
                </span>
              </div>
              <div className="flex gap-6 text-sm">
                <span>
                  <b className="block font-display text-lg text-forest-900">
                    640
                  </b>
                  <span className="text-xs text-ink-500">
                    visits
                  </span>
                </span>
                <span>
                  <b className="block font-display text-lg text-forest-900">
                    6.6%
                  </b>
                  <span className="text-xs text-ink-500">
                    signed up
                  </span>
                </span>
              </div>
              <span className="rounded-full bg-gold-100 px-2.5 py-1 text-xs font-semibold text-gold-700">
                Invite only
              </span>
              <div className="flex gap-1">
                <CopyButton text="events.lagosfounders.com/supper-club" aria-label="Copy link" className="grid h-9 w-9 place-items-center rounded-full text-ink-500 hover:bg-paper">
                  <i className="fa-regular fa-copy" />
                </CopyButton>
                <a href="#" aria-label="Open page" className="grid h-9 w-9 place-items-center rounded-full text-ink-500 hover:bg-paper">
                  <i className="fa-regular fa-arrow-up-right-from-square text-sm" />
                </a>
              </div>
            </li>
            <li className="flex flex-wrap items-center gap-4 py-4">
              <Image src={festivalPhonesImg} alt="" className="h-14 w-20 rounded-xl object-cover grayscale-[40%]" sizes="80px" />
              <div className="min-w-0 flex-1">
                <b className="block truncate text-forest-900">
                  Afro Nights Live
                </b>
                <span className="block truncate font-mono text-xs text-ink-500">
                  events.lagosfounders.com/afro-nights
                </span>
              </div>
              <span className="rounded-full bg-ink-100 px-2.5 py-1 text-xs font-semibold text-ink-700">
                Draft
              </span>
              <Link href="/events/new" className="rounded-full bg-forest-900 px-4 py-2 text-xs font-semibold text-white hover:bg-forest-800">
                Finish event
              </Link>
            </li>
          </ul>
        </section>
      </div>
    </main>
    <Toast initialText="Copied" />
    </>
  );
}
