"use client";

/**
 * Settings > Your profile and Settings > Workspace: the parts of Settings
 * that are saved for real. Pictures upload the moment they're chosen;
 * the other fields save with "Save changes".
 */
import Image from "next/image";
import { useRouter } from "next/navigation";
import { useState, type FormEvent, type ReactNode } from "react";
import { CURRENCIES, TIME_ZONES } from "@iventis/backend/schemas/event";
import { ACCEPTED_IMAGES } from "@iventis/backend/schemas/file";
import type { WorkspaceDto } from "@iventis/backend/schemas/workspace";
import { authClient } from "@iventis/backend/auth/client";
import { FormAlert } from "@/components/auth/auth-forms";
import { toast } from "@/components/ui/toast";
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
            <label htmlFor="from" className="mb-1.5 block text-sm font-medium text-forest-900">
              Emails come from
            </label>
            <input id="from" disabled placeholder="hello@yourdomain.com" className={FIELD} />
            <p className="mt-1.5 flex items-center gap-1.5 text-xs text-ink-500">
              <i className="fa-regular fa-clock" />
              You&apos;ll set up your sending address when email arrives.
            </p>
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
