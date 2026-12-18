"use client";

import { useState, type ComponentProps } from "react";

const STRENGTH = ["", "Weak", "Okay", "Good", "Strong"];

function score(v: string) {
  if (!v) return 0;
  let s = 0;
  if (v.length >= 8) s++;
  if (/[A-Z]/.test(v) && /[a-z]/.test(v)) s++;
  if (/\d/.test(v)) s++;
  if (/[^A-Za-z0-9]/.test(v) || v.length >= 14) s++;
  return s;
}

/** Password input with show/hide, and (signup) a strength hint. UI only. */
export function PasswordField({ meter = false, ...input }: ComponentProps<"input"> & { meter?: boolean }) {
  const [show, setShow] = useState(false);
  const [value, setValue] = useState("");
  const strength = score(value);
  return (
    <>
      <div className="relative">
        <i className="fa-regular fa-lock pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-ink-300" />{" "}
        <input
          {...input}
          {...(meter ? { "data-password-meter": "" } : null)}
          type={show ? "text" : "password"}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          className="h-12 w-full rounded-xl border border-ink-100 pl-11 pr-12 text-forest-900 outline-none transition placeholder:text-ink-300 focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15"
        />
        <button type="button" data-password-toggle={input.id} onClick={() => setShow((s) => !s)} aria-label={show ? "Hide password" : "Show password"} aria-pressed={show} className="group absolute right-2 top-1/2 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-lg text-ink-500 hover:bg-paper">
          <i className="fa-regular fa-eye group-aria-pressed:hidden" />
          <i className="fa-regular fa-eye-slash hidden group-aria-pressed:inline" />
        </button>
      </div>
      {meter && (
        <div data-strength={strength} className="group/s mt-2.5 flex items-center gap-3">
          <div className="flex flex-1 gap-1.5">
            <span className="h-1.5 flex-1 rounded-full bg-ink-100 group-data-[strength=1]/s:bg-[#E5484D] group-data-[strength=2]/s:bg-gold-400 group-data-[strength=3]/s:bg-brand-400 group-data-[strength=4]/s:bg-brand-500" />
            <span className="h-1.5 flex-1 rounded-full bg-ink-100 group-data-[strength=2]/s:bg-gold-400 group-data-[strength=3]/s:bg-brand-400 group-data-[strength=4]/s:bg-brand-500" />
            <span className="h-1.5 flex-1 rounded-full bg-ink-100 group-data-[strength=3]/s:bg-brand-400 group-data-[strength=4]/s:bg-brand-500" />
            <span className="h-1.5 flex-1 rounded-full bg-ink-100 group-data-[strength=4]/s:bg-brand-500" />
          </div>
          <span data-strength-label="" className="w-16 text-right text-xs font-medium text-ink-500">
            {STRENGTH[strength] || "\u00a0"}
          </span>
        </div>
      )}
    </>
  );
}
