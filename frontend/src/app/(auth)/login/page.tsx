import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { LoginForms } from "@/components/auth/LoginForms";
import { BodyStyle } from "@/components/ui/BodyStyle";
import concertHeartsImg from "@/assets/images/concert-hearts.jpg";

export const metadata: Metadata = {
  title: { absolute: "Log in · Iventis" },
};

export default function LoginPage() {
  return (
    <>
    <BodyStyle tokens="screen" />
    <div className="grid min-h-screen lg:grid-cols-[1fr_1.05fr]">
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
            New here?{" "}
            <Link href="/signup" className="font-semibold text-brand-600 hover:text-brand-700">
              Create account
            </Link>
          </p>
        </header>
        <div className="mx-auto flex w-full max-w-[420px] flex-1 flex-col justify-center py-12">
          <h1 className="text-[38px] font-bold leading-[1.05] tracking-tight text-forest-900 sm:text-5xl">
            Welcome back
          </h1>
          <p className="mt-3 text-ink-500">
            Your events missed you. Log in to see what&apos;s new.
          </p>
          {/* <LoginMethodTabs /> password or magic link */}
          <LoginForms />
          <div className="my-7 flex items-center gap-4 text-xs font-medium uppercase tracking-widest text-ink-300">
            <span className="h-px flex-1 bg-ink-100" />
            or
            <span className="h-px flex-1 bg-ink-100" />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <button type="button" className="flex h-12 items-center justify-center gap-2.5 rounded-xl border border-ink-100 font-medium text-forest-900 transition hover:border-forest-900/30 hover:bg-paper">
              <i className="fa-brands fa-google text-[#4285F4]" />
              Google
            </button>
            <button type="button" className="flex h-12 items-center justify-center gap-2.5 rounded-xl border border-ink-100 font-medium text-forest-900 transition hover:border-forest-900/30 hover:bg-paper">
              <i className="fa-brands fa-linkedin text-[#0A66C2]" />
              LinkedIn
            </button>
          </div>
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
      <aside className="relative isolate m-3 hidden overflow-hidden rounded-[36px] bg-forest-950 lg:block">
        <Image preload src={concertHeartsImg} alt="Crowd making heart shapes with their hands at a concert" className="absolute inset-0 -z-20 h-full w-full object-cover" sizes="100vw" />
        <div aria-hidden="true" className="absolute inset-0 -z-10 bg-gradient-to-t from-forest-950 via-forest-950/30 to-transparent" />
        {/* "while you were away" card */}
        <div className="absolute inset-x-10 bottom-10">
          <p className="font-display text-sm font-bold uppercase tracking-[.2em] text-gold-400">
            While you were away
          </p>
          <div className="mt-4 grid gap-3 xl:grid-cols-3">
            <div className="rounded-2xl bg-white/10 p-4 text-white ring-1 ring-white/15 backdrop-blur-md">
              <i className="fa-regular fa-user-plus text-brand-300" />
              <p className="mt-3 font-display text-3xl font-bold">
                +126
              </p>
              <p className="text-sm text-white/60">
                new registrations
              </p>
            </div>
            <div className="rounded-2xl bg-white/10 p-4 text-white ring-1 ring-white/15 backdrop-blur-md">
              <i className="fa-regular fa-arrows-rotate text-brand-300" />
              <p className="mt-3 font-display text-3xl font-bold">
                4
              </p>
              <p className="text-sm text-white/60">
                platforms in sync
              </p>
            </div>
            <div className="rounded-2xl bg-gold-400 p-4 text-forest-950">
              <i className="fa-regular fa-envelope-open-text" />
              <p className="mt-3 font-display text-3xl font-bold">
                71%
              </p>
              <p className="text-sm text-forest-950/70">
                reminder open rate
              </p>
            </div>
          </div>
        </div>
      </aside>
    </div>
    </>
  );
}
