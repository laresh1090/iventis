"use client";

import Form from "next/form";
import Link from "next/link";
import { useState } from "react";
import { PasswordField } from "./PasswordField";

const INPUT = "h-12 w-full rounded-xl border border-ink-100 pl-11 pr-4 text-forest-900 outline-none transition placeholder:text-ink-300 focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15";
const SUBMIT = "flex h-[52px] w-full items-center justify-center gap-2 rounded-full bg-forest-900 font-semibold text-white transition hover:bg-forest-800";
const TAB = "rounded-full py-2.5 text-ink-500 transition aria-selected:bg-white aria-selected:text-forest-900 aria-selected:shadow-sm";

/** <LoginMethodTabs />: password or magic link. */
export function LoginForms() {
  const [method, setMethod] = useState<"pw" | "magic">("pw");
  const [sent, setSent] = useState(false);

  return (
    <>
      <div data-tabs="login-method" role="tablist" aria-label="Login method" className="mt-8 grid grid-cols-2 rounded-full bg-paper p-1 text-sm font-semibold">
        <button type="button" role="tab" aria-selected={method === "pw"} data-panel="pw" onClick={() => setMethod("pw")} className={TAB}>
          Password
        </button>
        <button type="button" role="tab" aria-selected={method === "magic"} data-panel="magic" onClick={() => setMethod("magic")} className={TAB}>
          Email me a link
        </button>
      </div>
      {/* password form */}
      <Form data-tab-panel="pw" action="/dashboard" className={`mt-7 ${method === "pw" ? "" : "hidden "}space-y-5`}>
        <div>
          <label htmlFor="email" className="mb-1.5 block text-sm font-medium text-forest-900">Email</label>
          <div className="relative">
            <i className="fa-regular fa-envelope pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-ink-300" />{" "}
            <input id="email" type="email" autoComplete="email" required placeholder="you@yourbrand.com" className={INPUT} />
          </div>
        </div>
        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <label htmlFor="password" className="text-sm font-medium text-forest-900">Password</label>
            <Link href="/forgot-password" className="text-sm font-medium text-brand-600 hover:text-brand-700">Forgot?</Link>
          </div>
          <PasswordField id="password" autoComplete="current-password" required placeholder="Your password" />
        </div>
        <label className="flex items-center gap-3 text-sm text-ink-500">
          <input type="checkbox" defaultChecked className="h-4 w-4 rounded border-ink-300 accent-brand-500" />
          Keep me logged in for 30 days
        </label>
        <button type="submit" className={SUBMIT}>
          Log in <i className="fa-regular fa-arrow-right text-sm" />
        </button>
      </Form>
      {/* magic link form */}
      <form
        data-tab-panel="magic"
        hidden={sent}
        onSubmit={(e) => {
          e.preventDefault();
          setSent(true);
        }}
        className={`mt-7 ${method === "magic" ? "" : "hidden "}space-y-5`}
      >
        <div>
          <label htmlFor="magic-email" className="mb-1.5 block text-sm font-medium text-forest-900">Email</label>
          <div className="relative">
            <i className="fa-regular fa-envelope pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-ink-300" />{" "}
            <input id="magic-email" type="email" autoComplete="email" required placeholder="you@yourbrand.com" className={INPUT} />
          </div>
        </div>
        <button type="submit" className={SUBMIT}>
          <i className="fa-regular fa-wand-magic-sparkles text-gold-400" /> Send me a login link
        </button>
      </form>
      <div data-magic-sent="" hidden={!sent} className="mt-7 rounded-2xl bg-brand-50 p-5 text-sm text-forest-900 ring-1 ring-brand-200">
        <p className="flex items-center gap-2 font-semibold">
          <i className="fa-regular fa-envelope-open-text text-lg text-brand-600" />
          Check your inbox
        </p>
        <p className="mt-1 text-ink-500">We sent a one-time login link. It works for 15 minutes.</p>
      </div>
    </>
  );
}
