import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { NavigateForm } from "@/components/auth/NavigateForm";
import { PasswordField } from "@/components/auth/PasswordField";
import { BodyStyle } from "@/components/ui/BodyStyle";
import hallCrowdImg from "@/assets/images/hall-crowd.jpg";
import peopleP2Img from "@/assets/images/people/p2.jpg";

export const metadata: Metadata = {
  title: { absolute: "Create your account · Iventis" },
};

export default function SignupPage() {
  return (
    <>
    <BodyStyle tokens="screen" />
    <div className="grid min-h-screen lg:grid-cols-[1fr_1.05fr]">
      {/* ============ form side ============ */}
      <main className="flex flex-col px-5 py-6 sm:px-10 lg:px-16">
        <header className="flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2.5" aria-label="Iventis home">
            <span className="grid h-9 w-9 place-items-center rounded-full bg-gold-400 text-forest-950">
              <i className="fa-solid fa-ticket-simple -rotate-12" />
            </span>
            <span className="font-display text-2xl font-bold tracking-tight text-forest-900">
              iventis
            </span>
          </Link>
          <p className="text-sm text-ink-500">
            Have an account?{" "}
            <Link href="/login" className="font-semibold text-brand-600 hover:text-brand-700">
              Log in
            </Link>
          </p>
        </header>
        <div className="mx-auto flex w-full max-w-[440px] flex-1 flex-col justify-center py-12">
          <p className="font-display text-sm font-bold uppercase tracking-[.2em] text-brand-600">
            Free for your first events
          </p>
          <h1 className="mt-3 text-[38px] font-bold leading-[1.05] tracking-tight text-forest-900 sm:text-5xl">
            Let&apos;s get you organised
          </h1>
          <p className="mt-3 text-ink-500">
            One place for every event you run. Set up takes under a minute, no card needed.
          </p>
          {/* social */}
          <div className="mt-8 grid gap-3 sm:grid-cols-2">
            <button type="button" className="flex h-12 items-center justify-center gap-2.5 rounded-xl border border-ink-100 font-medium text-forest-900 transition hover:border-forest-900/30 hover:bg-paper">
              <i className="fa-brands fa-google text-[#4285F4]" />
              Google
            </button>
            <button type="button" className="flex h-12 items-center justify-center gap-2.5 rounded-xl border border-ink-100 font-medium text-forest-900 transition hover:border-forest-900/30 hover:bg-paper">
              <i className="fa-brands fa-linkedin text-[#0A66C2]" />
              LinkedIn
            </button>
          </div>
          <div className="my-7 flex items-center gap-4 text-xs font-medium uppercase tracking-widest text-ink-300">
            <span className="h-px flex-1 bg-ink-100" />
            or with email
            <span className="h-px flex-1 bg-ink-100" />
          </div>
          {/* <SignupForm /> UI only: submits to onboarding */}
          <NavigateForm href="/onboarding" className="space-y-5">
            <div className="grid gap-5 sm:grid-cols-2">
              <div>
                <label htmlFor="first" className="mb-1.5 block text-sm font-medium text-forest-900">
                  First name
                </label>
                <input id="first" name="first" autoComplete="given-name" required placeholder="Amara" className="h-12 w-full rounded-xl border border-ink-100 px-4 text-forest-900 outline-none transition placeholder:text-ink-300 focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15" />
              </div>
              <div>
                <label htmlFor="last" className="mb-1.5 block text-sm font-medium text-forest-900">
                  Last name
                </label>
                <input id="last" name="last" autoComplete="family-name" required placeholder="Okafor" className="h-12 w-full rounded-xl border border-ink-100 px-4 text-forest-900 outline-none transition placeholder:text-ink-300 focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15" />
              </div>
            </div>
            <div>
              <label htmlFor="email" className="mb-1.5 block text-sm font-medium text-forest-900">
                Work email
              </label>
              <div className="relative">
                <i className="fa-regular fa-envelope pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-ink-300" />
                {" "}
                <input id="email" type="email" name="email" autoComplete="email" required placeholder="you@yourbrand.com" className="h-12 w-full rounded-xl border border-ink-100 pl-11 pr-4 text-forest-900 outline-none transition placeholder:text-ink-300 focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15" />
              </div>
            </div>
            <div>
              <label htmlFor="password" className="mb-1.5 block text-sm font-medium text-forest-900">
                Password
              </label>
              <PasswordField id="password" name="password" autoComplete="new-password" required minLength={8} placeholder="At least 8 characters" meter />
            </div>
            <label className="flex items-start gap-3 text-sm text-ink-500">
              <input type="checkbox" required className="mt-0.5 h-4 w-4 rounded border-ink-300 accent-brand-500" />
              <span>
                I agree to the{" "}
                <a href="#" className="font-medium text-forest-900 underline decoration-ink-300 underline-offset-2 hover:decoration-forest-900">
                  Terms
                </a>
                {" "}and{" "}
                <a href="#" className="font-medium text-forest-900 underline decoration-ink-300 underline-offset-2 hover:decoration-forest-900">
                  Privacy Policy
                </a>
              </span>
            </label>
            <button type="submit" className="flex h-[52px] w-full items-center justify-center gap-2 rounded-full bg-forest-900 font-semibold text-white transition hover:bg-forest-800">
              Create account{" "}
              <i className="fa-regular fa-arrow-right text-sm" />
            </button>
          </NavigateForm>
        </div>
        <p className="text-center text-xs text-ink-300 lg:text-left">
          © 2026 Iventis ·{" "}
          <a href="#" className="hover:text-ink-500">
            Privacy
          </a>
          {" "}·{" "}
          <a href="#" className="hover:text-ink-500">
            Terms
          </a>
        </p>
      </main>
      {/* ============ visual side ============ */}
      <aside className="relative isolate m-3 hidden overflow-hidden rounded-[36px] bg-forest-950 lg:block">
        <Image preload src={hallCrowdImg} alt="A full hall of guests at a sold-out event" className="absolute inset-0 -z-20 h-full w-full object-cover" sizes="100vw" />
        <div aria-hidden="true" className="absolute inset-0 -z-10 bg-gradient-to-t from-forest-950 via-forest-950/40 to-forest-950/10" />
        {/* ticket floating top-right */}
        <div className="iv-float absolute right-10 top-10 w-[300px] drop-shadow-[0_30px_40px_rgba(0,0,0,.45)]">
          <div className="iv-ticket overflow-hidden rounded-3xl bg-paper" style={{ "--notch": "118px" }}>
            <div className="p-5">
              <div className="flex items-center justify-between">
                <span className="rounded-full bg-forest-900 px-2.5 py-1 text-[11px] font-bold uppercase text-gold-400">
                  Sold out
                </span>
                <span className="text-xs text-ink-500">
                  Sat · 22 Feb
                </span>
              </div>
              <p className="mt-3 font-display text-xl font-bold leading-tight text-forest-900">
                Afro Nights Live
              </p>
              <p className="text-sm text-ink-500">
                Eko Convention Centre
              </p>
            </div>
            <div className="flex items-center justify-between border-t-2 border-dashed border-forest-900/15 px-5 py-4">
              <div>
                <p className="font-display text-2xl font-bold text-forest-900">
                  1,240
                </p>
                <p className="text-xs text-ink-500">
                  guests, 5 platforms
                </p>
              </div>
              <span className="grid h-12 w-12 place-items-center rounded-xl bg-white text-2xl text-forest-900 ring-1 ring-ink-100">
                <i className="fa-regular fa-qrcode" />
              </span>
            </div>
          </div>
        </div>
        {/* quote */}
        <figure className="absolute inset-x-10 bottom-10 text-white">
          <div className="flex gap-1 text-gold-400">
            <i className="fa-solid fa-star" />
            <i className="fa-solid fa-star" />
            <i className="fa-solid fa-star" />
            <i className="fa-solid fa-star" />
            <i className="fa-solid fa-star" />
          </div>
          <blockquote className="mt-4 max-w-lg font-display text-3xl font-bold leading-tight">
            “We listed on five platforms before lunch and sold out by Friday.”
          </blockquote>
          <figcaption className="mt-6 flex items-center gap-3">
            <Image src={peopleP2Img} alt="" className="h-11 w-11 rounded-full object-cover ring-2 ring-white/30" sizes="44px" />
            <span>
              <b className="block">
                Daniel Reyes
              </b>
              <span className="text-sm text-white/60">
                Promoter, Afro Nights Live
              </span>
            </span>
          </figcaption>
        </figure>
      </aside>
    </div>
    </>
  );
}
