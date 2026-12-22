"use client";

/**
 * The Registration pages screen's live parts: where pages live, the page
 * style editor (saved as you change it) and the phone preview that follows it.
 * The preview shows the workspace's next event, so organisers see their own page.
 */
import Image, { type StaticImageData } from "next/image";
import { useState } from "react";
import { PAGE_ACCENTS, type PageSettingsDto } from "@iventis/backend/schemas/page";
import { api, ApiError } from "@/lib/api";
import { toast } from "@/components/ui/toast";

export type PreviewEvent = {
  title: string;
  when: string | null;
  place: string | null;
  cover: StaticImageData | string;
  startsAt: string | null;
  ticket: { name: string; price: string; left: number | null } | null;
  going: number;
  initials: string;
};

const THEMES: { value: PageSettingsDto["theme"]; label: string }[] = [
  { value: "photo", label: "Photo hero" },
  { value: "dark", label: "Night" },
  { value: "light", label: "Clean" },
];

const SHOW: { key: "showCountdown" | "showGoing" | "showTicketsLeft"; icon: string; label: string }[] = [
  { key: "showCountdown", icon: "fa-hourglass-half", label: "Countdown" },
  { key: "showGoing", icon: "fa-users", label: "Who's going" },
  { key: "showTicketsLeft", icon: "fa-fire", label: "Tickets left" },
];

const onAccent = (accent: string) => (accent === "#E8B04B" ? "#06201F" : "#FFFFFF");

function Switch({ on }: { on: boolean }) {
  return (
    <span className={`relative h-6 w-11 shrink-0 rounded-full transition ${on ? "bg-brand-500" : "bg-ink-100"}`}>
      <span className={`absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition ${on ? "translate-x-5" : ""}`} />
    </span>
  );
}

/** The editor and the preview, side by side. Changes save at once (one setting per request). */
export function PageStyleEditor({
  initial,
  canEdit,
  preview,
  now,
}: {
  initial: PageSettingsDto;
  canEdit: boolean;
  preview: PreviewEvent | null;
  now: string;
}) {
  const [style, setStyle] = useState(initial);

  async function change(patch: Partial<PageSettingsDto>) {
    const before = style;
    setStyle({ ...style, ...patch });
    try {
      setStyle(await api<PageSettingsDto>("/workspaces/current/page-settings", { method: "PATCH", body: patch }));
      toast("Saved · every page updated");
    } catch (err) {
      setStyle(before);
      toast(err instanceof ApiError ? err.message : "Couldn't save. Try again.");
    }
  }

  const disabledNote = !canEdit && (
    <p className="mt-4 rounded-xl bg-paper px-4 py-3 text-sm text-ink-500">
      <i className="fa-regular fa-lock mr-2" />
      Only organisers can change how pages look.
    </p>
  );

  return (
    <section className="mt-6 grid gap-6 lg:grid-cols-[1fr_380px]">
      <div className="rounded-[28px] bg-white p-6 ring-1 ring-forest-900/10 sm:p-8">
        <h2 className="text-xl font-bold text-forest-900">Page style</h2>
        <p className="text-sm text-ink-500">Applies to every event page, straight away.</p>
        {disabledNote}
        <div className="mt-6 grid gap-6 @container">
          <fieldset disabled={!canEdit}>
            <legend className="mb-2 text-sm font-medium text-forest-900">Look</legend>
            <div role="radiogroup" aria-label="Look" className="grid grid-cols-3 gap-3">
              {THEMES.map((t) => (
                <button
                  key={t.value}
                  type="button"
                  role="radio"
                  aria-checked={style.theme === t.value}
                  onClick={() => style.theme !== t.value && change({ theme: t.value })}
                  className="rounded-2xl p-2 text-left ring-2 ring-transparent transition disabled:cursor-not-allowed aria-checked:ring-brand-500"
                >
                  {t.value === "photo" ? (
                    <span className="relative block h-20 overflow-hidden rounded-xl">
                      {preview && <Image src={preview.cover} alt="" fill sizes="160px" className="object-cover" />}
                    </span>
                  ) : (
                    <span className={`block h-20 rounded-xl p-3 ${t.value === "dark" ? "bg-forest-950" : "bg-paper ring-1 ring-ink-100"}`}>
                      <span className={`block h-2 w-2/3 rounded ${t.value === "dark" ? "bg-white/80" : "bg-forest-900"}`} />
                      <span className={`mt-2 block h-1.5 w-1/2 rounded ${t.value === "dark" ? "bg-white/30" : "bg-ink-300"}`} />
                      <span className={`mt-3 block h-3 w-1/3 rounded ${t.value === "dark" ? "bg-gold-400" : "bg-brand-500"}`} />
                    </span>
                  )}
                  <span className="mt-2 block truncate text-sm font-semibold text-forest-900">{t.label}</span>
                </button>
              ))}
            </div>
          </fieldset>
          <fieldset disabled={!canEdit}>
            <legend className="mb-2 text-sm font-medium text-forest-900">Button colour</legend>
            <div role="radiogroup" aria-label="Button colour" className="flex flex-wrap gap-2.5">
              {PAGE_ACCENTS.map((c) => (
                <button
                  key={c}
                  type="button"
                  role="radio"
                  aria-checked={style.accent === c}
                  aria-label={c}
                  onClick={() => style.accent !== c && change({ accent: c })}
                  style={{ backgroundColor: c }}
                  className="h-10 w-10 rounded-full ring-2 ring-transparent ring-offset-2 transition disabled:cursor-not-allowed aria-checked:ring-forest-900"
                />
              ))}
            </div>
          </fieldset>
          <fieldset disabled={!canEdit}>
            <legend className="mb-2 text-sm font-medium text-forest-900">Show on the page</legend>
            <div className="grid gap-2 @lg:grid-cols-2">
              {SHOW.map((s) => (
                <button
                  key={s.key}
                  type="button"
                  aria-pressed={style[s.key]}
                  onClick={() => change({ [s.key]: !style[s.key] })}
                  className="flex items-center justify-between gap-3 rounded-xl border border-ink-100 px-4 py-3 text-left text-sm transition disabled:cursor-not-allowed aria-pressed:border-brand-500"
                >
                  <span className="font-medium text-forest-900">
                    <i className={`fa-regular ${s.icon} mr-2 w-4 text-ink-500`} />
                    {s.label}
                  </span>
                  <Switch on={style[s.key]} />
                </button>
              ))}
              <div className="flex items-center justify-between gap-3 rounded-xl border border-dashed border-ink-100 px-4 py-3 text-sm">
                <span className="font-medium text-ink-500">
                  <i className="fa-solid fa-sparkles mr-2 w-4" />
                  Ivy answers questions
                </span>
                <span className="shrink-0 rounded-full bg-paper px-2.5 py-1 text-xs font-semibold text-ink-500">Coming with Ivy</span>
              </div>
            </div>
            <p className="mt-2 text-xs text-ink-500">
              &ldquo;Tickets left&rdquo; also follows each event&apos;s own setting in the builder. Guest names are never shown.
            </p>
          </fieldset>
        </div>
      </div>

      {/* phone preview */}
      <div className="lg:sticky lg:top-24 lg:self-start">
        <p className="mb-3 text-center text-xs font-bold uppercase tracking-widest text-ink-500">Live preview</p>
        <PhonePreview style={style} event={preview} now={now} />
      </div>
    </section>
  );
}

function PhonePreview({ style, event: e, now }: { style: PageSettingsDto; event: PreviewEvent | null; now: string }) {
  const dark = style.theme === "dark";
  const heading = dark ? "text-white" : "text-forest-900";
  const muted = dark ? "text-white/60" : "text-ink-500";
  const vars = { "--accent": style.accent, "--on-accent": onAccent(style.accent) } as React.CSSProperties;
  const left = e?.startsAt ? Math.max(0, Date.parse(e.startsAt) - Date.parse(now)) : 0;
  const minutes = Math.floor(left / 60_000);
  const parts: [number, string][] = [
    [Math.floor(minutes / 1440), "days"],
    [Math.floor(minutes / 60) % 24, "hrs"],
    [minutes % 60, "mins"],
  ];
  return (
    <div className="mx-auto w-[300px] rounded-[44px] bg-forest-950 p-3 shadow-poster">
      <div style={vars} className={`h-[580px] overflow-hidden rounded-[34px] ${dark ? "bg-forest-950" : style.theme === "light" ? "bg-paper" : "bg-white"}`}>
        <div className={`flex items-center justify-between px-6 pb-1 pt-3 text-[11px] font-semibold ${heading}`}>
          <span>9:41</span>
          <span className="flex gap-1">
            <i className="fa-solid fa-signal" />
            <i className="fa-solid fa-battery-three-quarters" />
          </span>
        </div>
        {!e ? (
          <div className={`grid h-[500px] place-items-center px-8 text-center text-sm ${muted}`}>
            Publish an event to see its page here.
          </div>
        ) : (
          <>
            {style.theme === "photo" ? (
              <div className="relative h-44">
                <Image src={e.cover} alt="" fill sizes="276px" className="object-cover" />
                <div className="absolute inset-0 bg-gradient-to-t from-black/80 to-transparent" />
                <p className="absolute bottom-3 left-4 right-4 line-clamp-2 font-display text-xl font-bold leading-tight text-white">{e.title}</p>
              </div>
            ) : (
              <div className="px-5 pb-2 pt-5">
                <span className="grid h-10 w-10 place-items-center rounded-xl bg-[var(--accent)] font-display text-sm font-bold text-[var(--on-accent)]">
                  {e.initials}
                </span>
                <p className={`mt-4 line-clamp-2 font-display text-2xl font-bold leading-tight ${heading}`}>{e.title}</p>
              </div>
            )}
            <div className="space-y-3 p-5 text-sm">
              {e.when && (
                <p className={`truncate ${muted}`}>
                  <i className="fa-regular fa-calendar mr-1.5 text-[var(--accent)]" />
                  {e.when}
                </p>
              )}
              {e.place && (
                <p className={`truncate ${muted}`}>
                  <i className="fa-regular fa-location-dot mr-1.5 text-[var(--accent)]" />
                  {e.place}
                </p>
              )}
              {style.showCountdown && left > 0 && (
                <div className="grid grid-cols-3 gap-1.5 text-center">
                  {parts.map(([n, unit], i) => (
                    <span key={unit} className={`rounded-lg py-1.5 ${dark ? "bg-white/10" : style.theme === "light" ? "bg-white" : "bg-paper"}`}>
                      <b className={`block font-display ${heading}`}>{i === 0 ? n : String(n).padStart(2, "0")}</b>
                      <span className="text-[10px] text-ink-500">{unit}</span>
                    </span>
                  ))}
                </div>
              )}
              {style.showGoing && e.going > 0 && (
                <p className={`text-xs ${muted}`}>
                  <i className="fa-regular fa-users mr-1.5 text-[var(--accent)]" />
                  {e.going.toLocaleString("en-GB")} going
                </p>
              )}
              {e.ticket && (
                <div className={`rounded-xl border p-3 ${dark ? "border-white/15" : "border-ink-100"}`}>
                  <div className="flex items-center justify-between gap-2">
                    <b className={`truncate ${heading}`}>{e.ticket.name}</b>
                    <b className={`shrink-0 ${heading}`}>{e.ticket.price}</b>
                  </div>
                  {style.showTicketsLeft && e.ticket.left !== null && (
                    <p className="mt-1 text-xs font-semibold text-[#C2255C]">
                      <i className="fa-regular fa-fire mr-1" />
                      Only {e.ticket.left} left
                    </p>
                  )}
                </div>
              )}
              <div className="rounded-xl bg-[var(--accent)] py-3 text-center text-sm font-bold text-[var(--on-accent)]">Register</div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
