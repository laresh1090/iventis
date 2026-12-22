"use client";

/**
 * The interactive parts of a public event page (/e/<workspace>/<event>):
 * picking a ticket and registering, the countdown, and counting the visit.
 * The page itself is drawn on the server (app/e/[workspace]/[event]/page.tsx).
 */
import { useRouter } from "next/navigation";
import { useEffect, useId, useState, type FormEvent } from "react";
import type { PublicPageDto, RegisterOnPageResult } from "@iventis/backend/schemas/page";
import { api, ApiError } from "@/lib/api";
import { money } from "@/lib/event-format";

type Ticket = PublicPageDto["tickets"][number];

const fmtDay = (iso: string, timeZone: string) =>
  new Intl.DateTimeFormat("en-GB", { timeZone, day: "numeric", month: "short" }).format(new Date(iso));

/** Why a ticket can't be picked, or null when it can. */
function blockedBecause(t: Ticket, timeZone: string, payments: boolean): string | null {
  if (t.saleState === "sold_out") return "Sold out";
  if (t.saleState === "ended") return "Sales ended";
  if (t.saleState === "scheduled") return t.salesStart ? `On sale ${fmtDay(t.salesStart, timeZone)}` : "Not on sale yet";
  if (t.priceMinor > 0 && !payments) return "Not sold online yet";
  return null;
}

/**
 * The ?src= of the link the visitor came by ("eventbrite" from the Eventbrite
 * listing). Remembered for the tab, so it still counts if they register after
 * the address has lost it. The server ignores values that aren't a platform id.
 */
function channelOf(path: string): string | null {
  const key = `iv:src:${path}`;
  try {
    const src = new URLSearchParams(window.location.search).get("src");
    if (src) sessionStorage.setItem(key, src);
    return src ?? sessionStorage.getItem(key);
  } catch {
    return new URLSearchParams(window.location.search).get("src");
  }
}

/** Counts this visit once per browser tab session (bots and link previews don't run this). */
export function ViewBeacon({ path }: { path: string }) {
  useEffect(() => {
    const key = `iv:viewed:${path}`;
    const src = channelOf(path);
    try {
      if (sessionStorage.getItem(key)) return;
      sessionStorage.setItem(key, "1");
    } catch {
      // Private mode without storage: count it anyway.
    }
    const query = src ? `?src=${encodeURIComponent(src)}` : "";
    fetch(`/api/v1/pages${path.replace(/^\/e/, "")}/views${query}`, { method: "POST", keepalive: true }).catch(() => {});
  }, [path]);
  return null;
}

/** Days, hours and minutes to the start. First drawn with the server's clock, then the browser's. */
export function PageCountdown({ startsAt, now, dark }: { startsAt: string; now: string; dark: boolean }) {
  const start = Date.parse(startsAt);
  const [left, setLeft] = useState(() => Math.max(0, start - Date.parse(now)));
  useEffect(() => {
    const tick = () => setLeft(Math.max(0, start - Date.now()));
    tick();
    const timer = setInterval(tick, 20_000);
    return () => clearInterval(timer);
  }, [start]);
  const minutes = Math.floor(left / 60_000);
  const parts: [number, string][] = [
    [Math.floor(minutes / 1440), "days"],
    [Math.floor(minutes / 60) % 24, "hrs"],
    [minutes % 60, "mins"],
  ];
  if (left === 0) return null;
  return (
    <div role="timer" aria-label={`Starts in ${parts.map(([n, u]) => `${n} ${u}`).join(", ")}`} className="grid grid-cols-3 gap-2 text-center">
      {parts.map(([n, unit], i) => (
        <span key={unit} className={`rounded-xl py-2.5 ${dark ? "bg-white/10" : "bg-paper"}`}>
          <b className={`block font-display text-2xl ${dark ? "text-white" : "text-forest-900"}`}>{i === 0 ? n : String(n).padStart(2, "0")}</b>
          <span className={`text-[11px] uppercase tracking-wider ${dark ? "text-white/50" : "text-ink-500"}`}>{unit}</span>
        </span>
      ))}
    </div>
  );
}

type Props = {
  path: string;
  tickets: Ticket[];
  currency: string;
  timezone: string;
  form: { phone: boolean; company: boolean };
  registration: PublicPageDto["registration"];
  /** Paid tickets can be bought (the organiser's Paystack is connected). */
  payments: boolean;
  dark: boolean;
};

/** Ticket choice + the registration form. A new registration goes straight to the ticket. */
export function RegisterPanel({ path, tickets, currency, timezone, form, registration, payments, dark }: Props) {
  const router = useRouter();
  const id = useId();
  const firstOpen = tickets.find((t) => blockedBecause(t, timezone, payments) === null)?.id ?? null;
  const [ticketId, setTicketId] = useState<string | null>(firstOpen);
  const chosen = tickets.find((t) => t.id === ticketId) ?? null;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [done, setDone] = useState<string | null>(null);

  const heading = dark ? "text-white" : "text-forest-900";
  const muted = dark ? "text-white/60" : "text-ink-500";
  const input = `h-11 w-full rounded-xl border px-3.5 text-sm outline-none transition focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent)] ${
    dark ? "border-white/15 bg-white/5 text-white placeholder:text-white/30" : "border-ink-100 bg-white text-forest-900 placeholder:text-ink-300"
  }`;

  if (!registration.open) {
    return (
      <Notice dark={dark} icon="fa-calendar-xmark" title={registration.closedReason === "archived" ? "Registration has closed" : "This event has ended"}>
        Thanks for your interest. Follow the organiser to hear about their next event.
      </Notice>
    );
  }
  if (done) {
    return (
      <Notice dark={dark} icon="fa-envelope-circle-check" title="Check your email">
        {done}
      </Notice>
    );
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!ticketId || busy) return;
    const data = new FormData(e.currentTarget);
    const text = (k: string) => String(data.get(k) ?? "").trim();
    setBusy(true);
    setError(null);
    setFieldErrors({});
    try {
      const result = await api<RegisterOnPageResult>(`/pages${path.replace(/^\/e/, "")}/registrations`, {
        method: "POST",
        body: {
          ticketTypeId: ticketId,
          name: text("name"),
          email: text("email"),
          phone: form.phone ? text("phone") : null,
          company: form.company ? text("company") : null,
          jobTitle: form.company ? text("jobTitle") : null,
          website: text("website") || undefined,
          src: channelOf(path) ?? undefined,
        },
      });
      if (result.paymentUrl) {
        window.location.assign(result.paymentUrl); // Paystack's checkout; it sends the guest back to /pay/<reference>
        return;
      }
      if (result.ticketPath) {
        router.push(result.ticketPath);
        return; // keep the button busy while the ticket opens
      }
      setDone(result.message);
    } catch (err) {
      if (err instanceof ApiError && Object.keys(err.fieldErrors).length) setFieldErrors(err.fieldErrors);
      else setError(err instanceof ApiError ? err.message : "Something went wrong. Please try again.");
      if (err instanceof ApiError && err.code === "sold_out") router.refresh();
    }
    setBusy(false);
  }

  const field = (name: string, label: string, props: Record<string, unknown> = {}) => (
    <div>
      <label htmlFor={`${id}-${name}`} className={`mb-1.5 block text-sm font-medium ${heading}`}>
        {label}
      </label>
      <input
        id={`${id}-${name}`}
        name={name}
        className={input}
        aria-invalid={fieldErrors[name] ? true : undefined}
        aria-describedby={fieldErrors[name] ? `${id}-${name}-error` : undefined}
        {...props}
      />
      {fieldErrors[name] && (
        <p id={`${id}-${name}-error`} className="mt-1 text-xs font-medium text-[#C2255C]">
          {fieldErrors[name]}
        </p>
      )}
    </div>
  );

  return (
    <form onSubmit={submit} noValidate={false} className="space-y-5">
      <fieldset>
        <legend className={`mb-2 text-sm font-semibold ${heading}`}>Choose a ticket</legend>
        {tickets.length === 0 ? (
          <p className={`text-sm ${muted}`}>No tickets are available here. Contact the organiser to get a place.</p>
        ) : (
          <div role="radiogroup" aria-label="Tickets" className="space-y-2">
            {tickets.map((t) => {
              const blocked = blockedBecause(t, timezone, payments);
              const chosen = ticketId === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  role="radio"
                  aria-checked={chosen}
                  disabled={blocked !== null}
                  onClick={() => setTicketId(t.id)}
                  className={`flex w-full items-center gap-3 rounded-xl p-3.5 text-left ring-1 transition disabled:cursor-not-allowed ${
                    chosen
                      ? "ring-2 ring-[var(--accent)]"
                      : dark
                        ? "ring-white/15 hover:ring-white/40 disabled:hover:ring-white/15"
                        : "ring-ink-100 hover:ring-forest-900/30 disabled:hover:ring-ink-100"
                  } ${blocked ? "opacity-60" : ""}`}
                >
                  <span className={`grid h-5 w-5 shrink-0 place-items-center rounded-full border-2 ${chosen ? "border-[var(--accent)]" : dark ? "border-white/30" : "border-ink-300"}`}>
                    <span className={`h-2 w-2 rounded-full bg-[var(--accent)] ${chosen ? "" : "opacity-0"}`} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <b className={`block truncate ${heading}`}>{t.name}</b>
                    {blocked ? (
                      <span className={`text-xs ${muted}`}>{blocked}</span>
                    ) : t.left !== null ? (
                      <span className="text-xs font-semibold text-[#C2255C]">
                        <i className="fa-regular fa-fire mr-1" />
                        {t.left === 1 ? "Only 1 left" : `Only ${t.left} left`}
                      </span>
                    ) : null}
                  </span>
                  <b className={`shrink-0 ${heading}`}>{money(t.priceMinor, currency)}</b>
                </button>
              );
            })}
          </div>
        )}
        {tickets.length > 0 && !firstOpen && (
          <p className={`mt-3 text-sm ${muted}`}>
            {tickets.every((t) => t.saleState === "sold_out")
              ? "This event is sold out."
              : tickets.some((t) => t.saleState === "scheduled")
                ? "Tickets aren't on sale yet. Check back on the date shown."
                : "Tickets aren't sold online right now. Contact the organiser to get a place."}
          </p>
        )}
      </fieldset>

      {ticketId && (
        <>
          <div className="grid gap-4">
            {field("name", "Full name", { autoComplete: "name", required: true, maxLength: 120 })}
            {field("email", "Email", { type: "email", autoComplete: "email", required: true, maxLength: 254, inputMode: "email" })}
            {form.phone && field("phone", "Phone number", { type: "tel", autoComplete: "tel", required: true, maxLength: 40 })}
            {form.company && (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
                {field("company", "Company", { autoComplete: "organization", required: true, maxLength: 120 })}
                {field("jobTitle", "Job title (optional)", { autoComplete: "organization-title", maxLength: 120 })}
              </div>
            )}
            {/* Nobody sees this field; bots that fill in everything do. */}
            <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden">
              <label htmlFor={`${id}-website`}>Website</label>
              <input id={`${id}-website`} name="website" tabIndex={-1} autoComplete="off" />
            </div>
          </div>
          {error && (
            <p role="alert" className="rounded-xl bg-[#FDECEC] px-4 py-3 text-sm font-medium text-[#B42318]">
              {error}
            </p>
          )}
          {chosen && chosen.priceMinor > 0 && (
            <dl className={`space-y-1 rounded-xl px-4 py-3 text-sm ${dark ? "bg-white/5" : "bg-paper"}`}>
              <div className="flex justify-between">
                <dt className={muted}>{chosen.name}</dt>
                <dd className={heading}>{money(chosen.priceMinor, currency)}</dd>
              </div>
              {chosen.feeMinor > 0 && (
                <div className="flex justify-between">
                  <dt className={muted}>Payment fee</dt>
                  <dd className={heading}>{money(chosen.feeMinor, currency)}</dd>
                </div>
              )}
              <div className={`flex justify-between border-t pt-1 font-semibold ${dark ? "border-white/10" : "border-ink-100"}`}>
                <dt className={heading}>Total</dt>
                <dd className={heading}>{money(chosen.priceMinor + chosen.feeMinor, currency)}</dd>
              </div>
            </dl>
          )}
          <button
            type="submit"
            disabled={busy}
            className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[var(--accent)] text-sm font-bold text-[var(--on-accent)] transition hover:brightness-110 disabled:opacity-70"
          >
            {busy ? <i className="fa-regular fa-spinner-third fa-spin" /> : null}
            {busy
              ? chosen && chosen.priceMinor > 0
                ? "Opening Paystack…"
                : "Registering…"
              : chosen && chosen.priceMinor > 0
                ? `Pay ${money(chosen.priceMinor + chosen.feeMinor, currency)}`
                : "Register"}
          </button>
          <p className={`text-center text-xs ${muted}`}>
            {chosen && chosen.priceMinor > 0
              ? "You'll pay securely on Paystack. Your place is held while you pay, and your ticket opens straight after."
              : "Your ticket opens straight away and is emailed to you."}
          </p>
        </>
      )}
    </form>
  );
}

function Notice({ dark, icon, title, children }: { dark: boolean; icon: string; title: string; children: React.ReactNode }) {
  return (
    <div role="status" className={`rounded-2xl p-6 text-center ${dark ? "bg-white/5" : "bg-paper"}`}>
      <i className={`fa-regular ${icon} text-3xl text-[var(--accent)]`} />
      <p className={`mt-3 font-display text-lg font-bold ${dark ? "text-white" : "text-forest-900"}`}>{title}</p>
      <p className={`mt-1 text-sm ${dark ? "text-white/60" : "text-ink-500"}`}>{children}</p>
    </div>
  );
}
