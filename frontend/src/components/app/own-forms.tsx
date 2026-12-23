"use client";

/**
 * "Your own website and forms" on the event page (D-73): registrations the
 * organiser already takes elsewhere, brought into this event's guest list.
 *
 *   Form link        a private address to paste into a form tool's webhook
 *                    setting; each new registration comes in by itself
 *   Page             a list on one of their pages (their website's admin list,
 *                    a Google Sheet), taught to the extension; shown here,
 *                    read from the extension ("Open the extension")
 */
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import type { OwnSourceDto } from "@iventis/backend/schemas/own-source";
import { FormAlert } from "@/components/auth/auth-forms";
import { CopyButton, toast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";
import { OpenExtension } from "./extension";
import { INPUT } from "./people-ui";

/** How to paste the link into each tool, step by step. */
const GUIDES: Array<{ tool: string; steps: string[] }> = [
  { tool: "Jotform", steps: ["Open your form and go to Settings › Integrations.", "Search for WebHooks and open it.", "Paste the link and press Complete integration."] },
  { tool: "Typeform", steps: ["Open your form and go to Connect › Webhooks.", "Press Add a webhook, paste the link and save.", "Turn the webhook on."] },
  { tool: "Tally", steps: ["Open your form and go to Integrations.", "Next to Webhooks press Connect.", "Paste the link as the endpoint URL and press Connect."] },
  { tool: "WPForms", steps: ["In WordPress open WPForms › your form › Settings › Webhooks (the Webhooks addon).", "Add a webhook: Request URL is the link, method POST, format JSON.", "Under Request body add the form's Name and Email fields, then Save."] },
  { tool: "Google Forms", steps: ["Google Forms can't send to a link. In the form open Responses › Link to Sheets.", "Open that Google Sheet, then press Open the extension here and choose Read a list on a page.", "Iventis reads the sheet now, and again whenever you open it."] },
  { tool: "Anything else", steps: ["Any tool that can send a webhook (Zapier, Make, Gravity Forms, Fluent Forms, Formspree…) works.", "Send a POST to the link with the person's answers, as JSON or as a form.", "It needs at least their email; name, phone and other answers are kept too."] },
];

function ago(iso: string): string {
  const min = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  if (min < 1) return "just now";
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  return h < 48 ? `${h} h ago` : `${Math.round(h / 24)} days ago`;
}

const hostOf = (url: string | null) => {
  try {
    return url ? new URL(url).hostname.replace(/^www\./, "") : "";
  } catch {
    return url ?? "";
  }
};

export function OwnForms({ eventId, initial, canManage }: { eventId: string; initial: OwnSourceDto[]; canManage: boolean }) {
  const router = useRouter();
  const [sources, setSources] = useState(initial);
  const [making, setMaking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fresh, setFresh] = useState<string | null>(null);

  async function make(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const name = String(new FormData(e.currentTarget).get("name") ?? "").trim();
    setBusy(true);
    setError(null);
    try {
      const made = await api<OwnSourceDto>(`/events/${eventId}/own-sources`, { method: "POST", body: { kind: "inbox", name } });
      setSources((all) => [...all, made]);
      setFresh(made.id);
      setMaking(false);
      toast("Form link made. Paste it into your form tool.");
    } catch (err) {
      setError(err instanceof ApiError ? (Object.values(err.fieldErrors)[0] ?? err.message) : "Couldn't make the link. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function remove(s: OwnSourceDto) {
    const what = s.kind === "inbox" ? `The form link "${s.name}" will stop working at once.` : `Iventis will stop reading "${s.name}".`;
    if (!window.confirm(`${what} People it already brought in stay on your guest list.`)) return;
    try {
      await api(`/events/${eventId}/own-sources/${s.id}`, { method: "DELETE" });
      setSources((all) => all.filter((x) => x.id !== s.id));
      router.refresh();
    } catch (err) {
      toast(err instanceof ApiError ? err.message : "Couldn't remove it. Try again.");
    }
  }

  return (
    <section id="own-forms" className="mt-6 scroll-mt-40 rounded-[28px] bg-white p-6 ring-1 ring-forest-900/10 sm:p-7">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-xl">
          <h2 className="text-xl font-bold text-forest-900">Your own website and forms</h2>
          <p className="text-sm text-ink-500">
            Already taking registrations on your own website, a Google Form or a form tool? Bring those people here too, so everyone is on one guest list.
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-3">
          {canManage && (
            <button
              type="button"
              onClick={() => {
                setMaking((m) => !m);
                setError(null);
              }}
              className="inline-flex h-10 items-center gap-2 rounded-full bg-gold-400 px-4 text-sm font-semibold text-forest-950 transition hover:bg-gold-300"
            >
              <i className="fa-regular fa-link" />
              Make a form link
            </button>
          )}
          <OpenExtension eventId={eventId} />
        </div>
      </div>

      {making && (
        <form onSubmit={make} className="mt-5 rounded-2xl bg-paper p-4">
          <label htmlFor="own-name" className="mb-1.5 block text-sm font-medium text-forest-900">
            Which form is it for?
          </label>
          <div className="flex flex-wrap gap-3">
            <input id="own-name" name="name" required maxLength={80} placeholder="Typeform, Jotform, the form on our website…" className={`${INPUT} min-w-[220px] flex-1`} />
            <button type="submit" disabled={busy} className="h-12 shrink-0 rounded-xl bg-forest-900 px-5 text-sm font-semibold text-white transition hover:bg-forest-800 disabled:opacity-60">
              {busy ? "Making…" : "Make the link"}
            </button>
          </div>
          <div className="mt-3">
            <FormAlert>{error}</FormAlert>
          </div>
        </form>
      )}

      {sources.length === 0 && !making ? (
        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          <div className="rounded-2xl border border-ink-100 p-4">
            <p className="flex items-center gap-2 font-semibold text-forest-900">
              <i className="fa-regular fa-link text-brand-600" /> A form tool
            </p>
            <p className="mt-1 text-sm text-ink-500">Jotform, Typeform, Tally, WPForms… Make a form link, paste it into the tool, and each new registration comes in by itself.</p>
          </div>
          <div className="rounded-2xl border border-ink-100 p-4">
            <p className="flex items-center gap-2 font-semibold text-forest-900">
              <i className="fa-regular fa-table-list text-brand-600" /> A list on a page
            </p>
            <p className="mt-1 text-sm text-ink-500">Your website&apos;s list of sign-ups, or the Google Sheet your Google Form fills. Open it, then show the extension the list once.</p>
          </div>
        </div>
      ) : (
        <ul className="mt-5 divide-y divide-ink-100">
          {sources.map((s) => (
            <li key={s.id} className="py-4">
              <div className="flex flex-wrap items-center gap-3">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-700">
                  <i className={s.kind === "inbox" ? "fa-regular fa-link" : "fa-regular fa-table-list"} />
                </span>
                <div className="min-w-0 flex-1">
                  <b className="block truncate text-forest-900">{s.name}</b>
                  <span className="text-xs text-ink-500">
                    {s.kind === "inbox" ? "Form link" : `List on ${hostOf(s.url)}`} · {s.guests.attending} {s.guests.attending === 1 ? "person" : "people"}
                    {s.guests.readAt ? ` · last ${ago(s.guests.readAt)}` : s.kind === "inbox" ? " · waiting for the first registration" : ""}
                  </span>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {s.inboxUrl && (
                    <CopyButton text={s.inboxUrl} className="inline-flex h-9 items-center gap-2 rounded-full bg-forest-900 px-4 text-sm font-semibold text-white hover:bg-forest-800">
                      <i className="fa-regular fa-copy" /> Copy link
                    </CopyButton>
                  )}
                  {s.kind === "page" && s.url && (
                    <a href={s.url} target="_blank" rel="noopener noreferrer" className="inline-flex h-9 items-center gap-2 rounded-full px-4 text-sm font-semibold text-forest-900 ring-1 ring-forest-900/15 hover:bg-paper">
                      <i className="fa-regular fa-arrow-up-right-from-square text-xs" /> Open page
                    </a>
                  )}
                  {canManage && (
                    <button type="button" onClick={() => remove(s)} aria-label={`Remove ${s.name}`} className="grid h-9 w-9 place-items-center rounded-full text-ink-500 hover:bg-paper hover:text-[#B42318]">
                      <i className="fa-regular fa-trash-can text-sm" />
                    </button>
                  )}
                </div>
              </div>
              {s.lastError && (
                <p className="mt-3 flex items-start gap-2 rounded-xl bg-gold-100 px-3 py-2 text-sm text-gold-700">
                  <i className="fa-regular fa-triangle-exclamation mt-0.5" />
                  <span>Last time: {s.lastError}</span>
                </p>
              )}
              {s.inboxUrl && (
                <details open={fresh === s.id} className="mt-3 rounded-2xl bg-paper px-4 py-3">
                  <summary className="cursor-pointer text-sm font-semibold text-forest-900">How to connect your form</summary>
                  <p className="mt-2 break-all rounded-xl bg-white px-3 py-2 font-mono text-xs text-forest-900 ring-1 ring-ink-100">{s.inboxUrl}</p>
                  <p className="mt-2 text-xs text-ink-500">Keep this link private: anyone who has it can add people to this event. Remove it here to stop it.</p>
                  <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {GUIDES.map((g) => (
                      <div key={g.tool} className="rounded-xl bg-white p-3 ring-1 ring-ink-100">
                        <p className="text-sm font-semibold text-forest-900">{g.tool}</p>
                        <ol className="mt-1 list-decimal space-y-1 pl-4 text-xs text-ink-700">
                          {g.steps.map((step) => (
                            <li key={step}>{step}</li>
                          ))}
                        </ol>
                      </div>
                    ))}
                  </div>
                </details>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
