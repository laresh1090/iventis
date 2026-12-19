import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { ResetRequestForm } from "@/components/auth/auth-forms";
import { SwapDone, SwapReset, SwapScope } from "@/components/ui/form-swap";
import { BodyStyle } from "@/components/ui/BodyStyle";
import micImg from "@/assets/images/mic.jpg";

export const metadata: Metadata = {
  title: { absolute: "Reset your password · Iventis" },
};

export default function ForgotPasswordPage() {
  return (
    <>
    <BodyStyle tokens="forest" />
    <Image preload src={micImg} alt="" className="fixed inset-0 -z-20 h-full w-full object-cover opacity-40" sizes="100vw" />
    <div aria-hidden="true" className="fixed inset-0 -z-10 bg-gradient-to-b from-forest-950/80 via-forest-950/70 to-forest-950" />
    <header className="mx-auto flex w-full max-w-site items-center justify-between px-5 py-6 lg:px-8">
      <Link href="/" className="flex items-center gap-2.5" aria-label="Iventis home">
        <span className="grid h-9 w-9 place-items-center rounded-full bg-gold-400 text-forest-950">
          <i className="fa-solid fa-ticket-simple -rotate-12" />
        </span>
        <span className="font-display text-2xl font-bold tracking-tight text-white">
          iventis
        </span>
      </Link>
      <Link href="/login" className="flex items-center gap-2 text-sm font-medium text-white/70 hover:text-white">
        <i className="fa-regular fa-arrow-left text-xs" />
        Back to log in
      </Link>
    </header>
    <main className="flex flex-1 items-center justify-center px-5 pb-16">
      <div className="w-full max-w-[440px] drop-shadow-[0_40px_60px_rgba(0,0,0,.5)]">
        <div className="iv-ticket overflow-hidden rounded-[32px] bg-white" style={{ "--notch": "96px" }}>
          {/* stub */}
          <div className="flex h-24 items-center gap-4 bg-paper px-7">
            <span className="grid h-12 w-12 place-items-center rounded-2xl bg-forest-900 text-lg text-gold-400">
              <i className="fa-regular fa-key" />
            </span>
            <div>
              <p className="font-display text-lg font-bold text-forest-900">
                Lost your backstage pass?
              </p>
              <p className="text-sm text-ink-500">
                Happens to the best of us.
              </p>
            </div>
          </div>
          {/* step 1: request */}
          <SwapScope>
          <ResetRequestForm data-reset-form="" className="border-t-2 border-dashed border-ink-100 p-7">
            <h1 className="text-3xl font-bold tracking-tight text-forest-900">
              Reset your password
            </h1>
            <p className="mt-2 text-ink-500">
              Enter the email you signed up with and we&apos;ll send you a reset link.
            </p>
            <label htmlFor="email" className="mb-1.5 mt-6 block text-sm font-medium text-forest-900">
              Email
            </label>
            <div className="relative">
              <i className="fa-regular fa-envelope pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-ink-300" />
              {" "}
              <input id="email" name="email" type="email" autoComplete="email" required placeholder="you@yourbrand.com" className="h-12 w-full rounded-xl border border-ink-100 pl-11 pr-4 text-forest-900 outline-none transition placeholder:text-ink-300 focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15" />
            </div>
            <button type="submit" className="mt-6 flex h-[52px] w-full items-center justify-center gap-2 rounded-full bg-forest-900 font-semibold text-white transition hover:bg-forest-800">
              Send reset link{" "}
              <i className="fa-regular fa-paper-plane-top text-sm text-gold-400" />
            </button>
          </ResetRequestForm>
          {/* step 2: sent */}
          <SwapDone className="border-t-2 border-dashed border-ink-100 p-7 text-center">
            <span className="mx-auto grid h-16 w-16 place-items-center rounded-full bg-brand-50 text-2xl text-brand-600 ring-8 ring-brand-50/50">
              <i className="fa-regular fa-envelope-open-text" />
            </span>
            <h1 className="mt-5 text-3xl font-bold tracking-tight text-forest-900">
              Check your inbox
            </h1>
            <p className="mt-2 text-ink-500">
              If an account exists for that email, a reset link is on its way. It expires in 30 minutes.
            </p>
            <Link href="/login" className="mt-6 flex h-[52px] w-full items-center justify-center rounded-full bg-forest-900 font-semibold text-white transition hover:bg-forest-800">
              Back to log in
            </Link>
            <p className="mt-4 text-sm text-ink-500">
              No email? Check spam or{" "}
              <SwapReset className="font-semibold text-brand-600 hover:text-brand-700">
                try again
              </SwapReset>
              .
            </p>
          </SwapDone>
          </SwapScope>
        </div>
      </div>
    </main>
    </>
  );
}
