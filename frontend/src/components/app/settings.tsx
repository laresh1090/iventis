"use client";

/**
 * Settings > Your profile and Settings > Workspace: the parts of Settings
 * that are saved for real. Pictures upload the moment they're chosen;
 * the other fields save with "Save changes".
 */
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent, type ReactNode } from "react";
import { CURRENCIES, TIME_ZONES } from "@iventis/backend/schemas/event";
import { ACCEPTED_IMAGES } from "@iventis/backend/schemas/file";
import type { PaymentSettingsDto } from "@iventis/backend/schemas/payment";
import type { WorkspaceDto } from "@iventis/backend/schemas/workspace";
import { authClient } from "@iventis/backend/auth/client";
import { FormAlert } from "@/components/auth/auth-forms";
import { CopyButton, toast } from "@/components/ui/toast";
import { ApiError, api, upload } from "@/lib/api";

const CURRENCY_NAMES: Record<keyof typeof CURRENCIES, string> = {
  NGN: "Nigerian naira",
  USD: "US dollar",
  GBP: "British pound",
  KES: "Kenyan shilling",
};

const initials = (name: string) =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("") || "?";

const message = (err: unknown) => (err instanceof ApiError ? err.message : "Something went wrong. Please try again.");

const FIELD =
  "h-11 w-full rounded-xl border border-ink-100 bg-white px-3.5 text-sm text-forest-900 outline-none focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15 disabled:bg-paper disabled:text-ink-500";

/** "Upload …" / "Remove" next to a picture. */
function PictureButtons({
  label,
  busy,
  has,
  disabled,
  onPick,
  onRemove,
}: {
  label: string;
  busy: boolean;
  has: boolean;
  disabled?: boolean;
  onPick: (file: File) => void;
  onRemove: () => void;
}) {
  return (
    <div className="flex gap-2">
      <label className={`rounded-full bg-paper px-4 py-2 text-sm font-semibold text-forest-900 ${disabled || busy ? "cursor-not-allowed opacity-60" : "cursor-pointer hover:bg-paper-200"}`}>
        {busy ? (
          <>
            <i className="fa-regular fa-rotate fa-spin mr-1.5" />
            Uploading…
          </>
        ) : (
          label
        )}
        <input
          type="file"
          accept={ACCEPTED_IMAGES}
          disabled={disabled || busy}
          className="sr-only"
          onChange={(e) => {
            const file = e.currentTarget.files?.[0];
            e.currentTarget.value = "";
            if (file) onPick(file);
          }}
        />
      </label>
      {has && (
        <button type="button" disabled={disabled || busy} onClick={onRemove} className="rounded-full px-4 py-2 text-sm font-medium text-ink-500 hover:text-forest-900 disabled:opacity-60">
          Remove
        </button>
      )}
    </div>
  );
}

function Tile({ src, text, color, round }: { src: string | null; text: string; color?: string; round: string }) {
  return src ? (
    <Image src={src} alt="" width={160} height={160} className={`h-20 w-20 object-cover ${round}`} sizes="80px" />
  ) : (
    <span className={`grid h-20 w-20 place-items-center bg-brand-500 font-display text-2xl font-bold text-white ${round}`} style={color ? { backgroundColor: color } : undefined}>
      {text}
    </span>
  );
}

function Section({ id, title, intro, children }: { id: string; title: string; intro?: string; children: ReactNode }) {
  return (
    <section id={id} className="scroll-mt-28 rounded-[28px] bg-white p-6 ring-1 ring-forest-900/10 sm:p-8">
      <h2 className="text-xl font-bold text-forest-900">{title}</h2>
      {intro && <p className="text-sm text-ink-500">{intro}</p>}
      {children}
    </section>
  );
}

// ---------------------------------------------------------------- profile

export function ProfileSettings({ user }: { user: { name: string; email: string; image: string | null } }) {
  const router = useRouter();
  const [image, setImage] = useState(user.image);
  const [name, setName] = useState(user.name);
  const [busy, setBusy] = useState<"photo" | "save" | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  // The top-bar avatar reads the login session: ask it to reload.
  const refreshSession = () => authClient.$store.notify("$sessionSignal");

  async function pick(file: File) {
    setBusy("photo");
    setProblem(null);
    try {
      const res = await upload<{ image: string | null }>("/me/avatar", file, "PUT");
      setImage(res.image);
      refreshSession();
      toast("Photo updated");
    } catch (err) {
      setProblem(message(err));
    } finally {
      setBusy(null);
    }
  }

  async function remove() {
    setBusy("photo");
    setProblem(null);
    try {
      await api("/me/avatar", { method: "DELETE" });
      setImage(null);
      refreshSession();
      toast("Photo removed");
    } catch (err) {
      setProblem(message(err));
    } finally {
      setBusy(null);
    }
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    const trimmed = name.trim();
    if (trimmed.length < 2) return setProblem("Use at least 2 characters for your name.");
    setBusy("save");
    setProblem(null);
    const { error } = await authClient.updateUser({ name: trimmed });
    setBusy(null);
    if (error) return setProblem(error.message ?? "Couldn't save your name. Please try again.");
    refreshSession();
    router.refresh();
    toast("Profile saved");
  }

  return (
    <Section id="profile" title="Your profile" intro="How your team sees you. Only you can change it.">
      <form onSubmit={save}>
        <div className="mt-6 flex flex-wrap items-center gap-5">
          <Tile src={image} text={initials(name || user.email)} round="rounded-full" />
          <PictureButtons label={image ? "Change photo" : "Upload photo"} busy={busy === "photo"} has={!!image} onPick={pick} onRemove={remove} />
        </div>
        <div className="mt-6 grid gap-5 md:grid-cols-2">
          <div>
            <label htmlFor="me-name" className="mb-1.5 block text-sm font-medium text-forest-900">
              Your name
            </label>
            <input id="me-name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} className={FIELD} />
          </div>
          <div>
            <label htmlFor="me-email" className="mb-1.5 block text-sm font-medium text-forest-900">
              Email
            </label>
            <input id="me-email" value={user.email} disabled className={FIELD} />
          </div>
        </div>
        {problem && (
          <div className="mt-5">
            <FormAlert>{problem}</FormAlert>
          </div>
        )}
        <div className="mt-6 flex justify-end">
          <button type="submit" disabled={busy !== null} className="rounded-full bg-forest-900 px-6 py-2.5 text-sm font-semibold text-white hover:bg-forest-800 disabled:opacity-60">
            {busy === "save" ? "Saving…" : "Save changes"}
          </button>
        </div>
      </form>
    </Section>
  );
}

// ---------------------------------------------------------------- workspace

export function WorkspaceSettings({ initial, canEdit }: { initial: WorkspaceDto; canEdit: boolean }) {
  const router = useRouter();
  const [ws, setWs] = useState(initial);
  const [busy, setBusy] = useState<"logo" | "save" | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  // The sidebar's workspace badge reads the active workspace: ask it to reload.
  const refreshBadge = () => authClient.$store.notify("$activeOrgSignal");

  async function logo(action: () => Promise<WorkspaceDto>, done: string) {
    setBusy("logo");
    setProblem(null);
    try {
      const next = await action();
      setWs((w) => ({ ...w, logo: next.logo }));
      refreshBadge();
      toast(done);
    } catch (err) {
      setProblem(message(err));
    } finally {
      setBusy(null);
    }
  }

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    setBusy("save");
    setProblem(null);
    setFieldErrors({});
    try {
      const next = await api<WorkspaceDto>("/workspaces/current", {
        method: "PATCH",
        body: { name: String(data.get("name") ?? "").trim(), timezone: data.get("timezone"), currency: data.get("currency") },
      });
      setWs(next);
      refreshBadge();
      router.refresh();
      toast("Workspace saved");
    } catch (err) {
      if (err instanceof ApiError) setFieldErrors(err.fieldErrors);
      setProblem(message(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <Section id="workspace" title="Workspace">
      <form onSubmit={save}>
        <div className="mt-6 flex flex-wrap items-center gap-5">
          <Tile src={ws.logo} text={initials(ws.name)} color={ws.brandColor} round="rounded-3xl" />
          <PictureButtons
            label={ws.logo ? "Change logo" : "Upload logo"}
            busy={busy === "logo"}
            has={!!ws.logo}
            disabled={!canEdit}
            onPick={(file) => logo(() => upload<WorkspaceDto>("/workspaces/current/logo", file, "PUT"), "Logo updated")}
            onRemove={() => logo(() => api<WorkspaceDto>("/workspaces/current/logo", { method: "DELETE" }), "Logo removed")}
          />
        </div>
        {!canEdit && (
          <p className="mt-4 flex items-center gap-2 text-sm text-ink-500">
            <i className="fa-regular fa-lock" />
            Only organisers can change workspace settings.
          </p>
        )}
        <div className="mt-6 grid gap-5 md:grid-cols-2">
          <div>
            <label htmlFor="ws" className="mb-1.5 block text-sm font-medium text-forest-900">
              Organiser name
            </label>
            <input id="ws" name="name" defaultValue={ws.name} maxLength={80} disabled={!canEdit} className={FIELD} aria-invalid={!!fieldErrors.name} />
            {fieldErrors.name && <p className="mt-1.5 text-xs text-red-600">{fieldErrors.name}</p>}
          </div>
          <div>
            <label htmlFor="tz" className="mb-1.5 block text-sm font-medium text-forest-900">
              Default time zone
            </label>
            <select id="tz" name="timezone" defaultValue={ws.timezone} disabled={!canEdit} className={FIELD}>
              {/* A time zone set some other way stays selectable. */}
              {!(ws.timezone in TIME_ZONES) && <option value={ws.timezone}>{ws.timezone}</option>}
              {Object.entries(TIME_ZONES).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
            <p className="mt-1.5 text-xs text-ink-500">New events start in it, and the dashboard counts days in it.</p>
          </div>
          <div>
            <label htmlFor="cur" className="mb-1.5 block text-sm font-medium text-forest-900">
              Default currency
            </label>
            <select id="cur" name="currency" defaultValue={ws.currency} disabled={!canEdit} className={FIELD}>
              {Object.entries(CURRENCY_NAMES).map(([code, label]) => (
                <option key={code} value={code}>
                  {code} · {label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <p className="mb-1.5 block text-sm font-medium text-forest-900">Emails come from</p>
            <a href="#email" className="flex h-11 w-full items-center justify-between rounded-xl border border-ink-100 bg-white px-3.5 text-sm text-forest-900 hover:border-brand-500">
              Your sender, set in Email sending
              <i className="fa-regular fa-arrow-down text-xs text-ink-500" />
            </a>
            <p className="mt-1.5 text-xs text-ink-500">Link your own Brevo account below to email guests from your own address.</p>
          </div>
        </div>
        {problem && (
          <div className="mt-5">
            <FormAlert>{problem}</FormAlert>
          </div>
        )}
        {canEdit && (
          <div className="mt-6 flex justify-end">
            <button type="submit" disabled={busy !== null} className="rounded-full bg-forest-900 px-6 py-2.5 text-sm font-semibold text-white hover:bg-forest-800 disabled:opacity-60">
              {busy === "save" ? "Saving…" : "Save changes"}
            </button>
          </div>
        )}
      </form>
    </Section>
  );
}

// ---------------------------------------------------------------- payments

/**
 * Settings > Payments & tools: the organiser's own Paystack account.
 * Guests pay the organiser directly; Iventis keeps the secret key encrypted
 * and never shows it again (only the last 4 characters).
 */
export function PaymentSettings({ initial, canEdit }: { initial: PaymentSettingsDto; canEdit: boolean }) {
  const router = useRouter();
  const [settings, setSettings] = useState(initial);
  const [key, setKey] = useState("");
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const ps = settings.paystack;

  async function connect(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setProblem(null);
    try {
      const next = await api<PaymentSettingsDto>("/workspaces/current/payments/paystack", { method: "PUT", body: { secretKey: key.trim() } });
      setSettings(next);
      setKey("");
      setOpen(false);
      toast("Paystack connected");
      router.refresh();
    } catch (err) {
      setProblem(message(err));
    } finally {
      setBusy(false);
    }
  }

  async function disconnect() {
    if (!confirm("Disconnect Paystack? Paid tickets stop being sold on your event pages straight away.")) return;
    setBusy(true);
    setProblem(null);
    try {
      setSettings(await api<PaymentSettingsDto>("/workspaces/current/payments/paystack", { method: "DELETE" }));
      toast("Paystack disconnected");
      router.refresh();
    } catch (err) {
      setProblem(message(err));
    } finally {
      setBusy(false);
    }
  }

  const later = (icon: ReactNode, bg: string, name: string, what: string) => (
    <div className="rounded-2xl p-4 ring-1 ring-forest-900/10">
      <div className="flex items-center justify-between gap-2">
        <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl text-xl ${bg}`}>{icon}</span>
        <span className="rounded-full bg-ink-100/60 px-2.5 py-1 text-xs font-semibold text-ink-500">Coming later</span>
      </div>
      <b className="mt-3 block text-forest-900">{name}</b>
      <span className="text-xs text-ink-500">{what}</span>
    </div>
  );

  return (
    <section id="integrations" className="scroll-mt-28 rounded-[28px] bg-white p-6 ring-1 ring-forest-900/10 sm:p-8">
      <h2 className="text-xl font-bold text-forest-900">Payments &amp; tools</h2>
      <p className="text-sm text-ink-500">
        Guests pay you directly through your own Paystack account. Event platforms live in{" "}
        <Link href="/sync" className="font-semibold text-brand-600">
          Platform sync
        </Link>
        .
      </p>

      <div className="mt-5 rounded-2xl p-4 ring-1 ring-forest-900/10 sm:p-5">
        <div className="flex flex-wrap items-center gap-3">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-[#0BA4DB] font-bold text-white">P</span>
          <span className="min-w-0 flex-1">
            <b className="block text-forest-900">Paystack</b>
            <span className="text-xs text-ink-500">
              {ps ? `Key ending ${ps.keyLast4} · ${ps.currencies.join(", ")}` : "Sell paid tickets on your event pages"}
            </span>
          </span>
          {ps ? (
            <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${ps.mode === "live" ? "bg-brand-50 text-brand-700" : "bg-gold-100 text-gold-700"}`}>
              {ps.mode === "live" ? "Live" : "Test mode"}
            </span>
          ) : (
            <span className="shrink-0 rounded-full bg-ink-100/60 px-2.5 py-1 text-xs font-semibold text-ink-500">Not connected</span>
          )}
        </div>

        {ps && (
          <div className="mt-4 space-y-3 border-t border-ink-100 pt-4">
            {ps.mode === "test" && (
              <p className="rounded-xl bg-gold-100 px-3 py-2 text-xs text-gold-700">
                Test keys only take Paystack&apos;s test cards. Connect your live key (sk_live_…) when you&apos;re ready to take real money.
              </p>
            )}
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-ink-500">Webhook URL</p>
              <div className="mt-1 flex items-center gap-2">
                <code className="min-w-0 flex-1 truncate rounded-lg bg-paper px-3 py-2 text-xs text-forest-900">{ps.webhookUrl}</code>
                <CopyButton text={ps.webhookUrl} aria-label="Copy webhook URL" className="shrink-0 rounded-full px-3 py-2 text-xs font-semibold text-forest-900 ring-1 ring-forest-900/15 hover:ring-forest-900/30">
                  <i className="fa-regular fa-copy" /> Copy
                </CopyButton>
              </div>
              <p className="mt-1 text-xs text-ink-500">
                Paste it into Paystack › Settings › API Keys &amp; Webhooks, so payments are confirmed even if a guest closes the page.
              </p>
            </div>
          </div>
        )}

        {canEdit && open && (
          <form onSubmit={connect} className="mt-4 space-y-2 border-t border-ink-100 pt-4">
            <label htmlFor="paystack-key" className="block text-sm font-semibold text-forest-900">
              Secret key
            </label>
            <input
              id="paystack-key"
              type="password"
              autoComplete="off"
              spellCheck={false}
              value={key}
              onChange={(e) => setKey(e.target.value)}
              placeholder="sk_test_… or sk_live_…"
              className={FIELD}
              required
            />
            <p className="text-xs text-ink-500">
              Find it in Paystack › Settings › API Keys &amp; Webhooks. We check it with Paystack, store it encrypted and never show it again.
            </p>
            <div className="flex flex-wrap gap-2 pt-1">
              <button type="submit" disabled={busy || !key.trim()} className="rounded-full bg-forest-900 px-4 py-2 text-sm font-semibold text-white hover:bg-forest-800 disabled:opacity-60">
                {busy ? "Checking…" : ps ? "Replace key" : "Connect"}
              </button>
              <button type="button" onClick={() => setOpen(false)} className="rounded-full px-4 py-2 text-sm font-semibold text-forest-900 ring-1 ring-forest-900/15 hover:ring-forest-900/30">
                Cancel
              </button>
            </div>
          </form>
        )}

        {canEdit && !open && (
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" onClick={() => setOpen(true)} className="rounded-full bg-forest-900 px-4 py-2 text-sm font-semibold text-white hover:bg-forest-800">
              {ps ? "Replace key" : "Connect Paystack"}
            </button>
            {ps && (
              <button type="button" disabled={busy} onClick={disconnect} className="rounded-full px-4 py-2 text-sm font-semibold text-[#B42318] ring-1 ring-[#B42318]/30 hover:ring-[#B42318]/60 disabled:opacity-60">
                Disconnect
              </button>
            )}
          </div>
        )}
        {!canEdit && <p className="mt-3 text-xs text-ink-500">Only organisers can connect or change payments.</p>}
        {problem && (
          <div className="mt-3">
            <FormAlert>{problem}</FormAlert>
          </div>
        )}
      </div>

      <div className="mt-3 grid gap-3 sm:grid-cols-3">
        {later(<i className="fa-brands fa-stripe-s" />, "bg-[#635BFF] text-white", "Stripe", "International cards")}
        {later(<i className="fa-brands fa-google" />, "bg-white text-[#4285F4] ring-1 ring-ink-100", "Google Calendar", "Team calendars")}
        {later(<i className="fa-brands fa-whatsapp" />, "bg-[#25D366] text-white", "WhatsApp", "Reminders to guests")}
      </div>
    </section>
  );
}
