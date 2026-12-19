import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { NewPasswordForm } from "@/components/auth/auth-forms";
import { PasswordField } from "@/components/auth/PasswordField";
import { BodyStyle } from "@/components/ui/BodyStyle";
import micImg from "@/assets/images/mic.jpg";

export const metadata: Metadata = {
  title: { absolute: "Choose a new password · Iventis" },
};

/** Opened from the reset email: /reset-password?token=... */
export default function ResetPasswordPage() {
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
                Almost back in
              </p>
              <p className="text-sm text-ink-500">
                Pick something you&apos;ll remember.
              </p>
            </div>
          </div>
          <NewPasswordForm className="space-y-5 border-t-2 border-dashed border-ink-100 p-7">
            <div>
              <h1 className="text-3xl font-bold tracking-tight text-forest-900">
                Choose a new password
              </h1>
              <p className="mt-2 text-ink-500">
                Use at least 8 characters. You&apos;ll be logged out on your other devices.
              </p>
            </div>
            <div>
              <label htmlFor="password" className="mb-1.5 block text-sm font-medium text-forest-900">
                New password
              </label>
              <PasswordField id="password" name="password" autoComplete="new-password" required minLength={8} placeholder="At least 8 characters" meter />
            </div>
            <div>
              <label htmlFor="confirm" className="mb-1.5 block text-sm font-medium text-forest-900">
                Confirm new password
              </label>
              <PasswordField id="confirm" name="confirm" autoComplete="new-password" required minLength={8} placeholder="Type it again" />
            </div>
            <button type="submit" className="flex h-[52px] w-full items-center justify-center gap-2 rounded-full bg-forest-900 font-semibold text-white transition hover:bg-forest-800">
              Save new password{" "}
              <i className="fa-regular fa-arrow-right text-sm" />
            </button>
          </NewPasswordForm>
        </div>
      </div>
    </main>
    </>
  );
}
