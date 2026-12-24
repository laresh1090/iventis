"use client";

/**
 * <EventBuilder />: create and edit an event.
 *
 * Inputs stay uncontrolled. After each edit the form is read once to derive
 * section ticks, completion, the live preview and readiness (read()), and,
 * a moment later, saved (collect() -> POST /api/v1/events the first time,
 * PATCH /api/v1/events/{id} after that). The first save swaps the address
 * to /events/{id}/edit, so a reload keeps the draft.
 *
 * Pictures (cover, speaker photos) are uploaded the moment they are chosen
 * (POST /api/v1/files), and the event then saves their "file:..." reference.
 */
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { CURRENCIES, EVENT_CATEGORIES, TIME_ZONES, type EventDto, type EventFieldsInput } from "@iventis/backend/schemas/event";
import { ACCEPTED_IMAGES, refToUrl, type FileDto } from "@iventis/backend/schemas/file";
import { authClient } from "@iventis/backend/auth/client";
import { FormAlert } from "@/components/auth/auth-forms";
import { api, ApiError, apiError, upload } from "@/lib/api";
import { PlanWithIvy } from "@/components/app/ivy-plan";
import type { WriteCopyResult } from "@iventis/backend/schemas/ivy";
import { Toggle } from "@/components/ui/toggle";
import { COVER_LIBRARY, coverImage } from "@/lib/covers";

/** UI format names ("venue") <-> API names ("in_person"). */
type Format = "venue" | "online" | "hybrid";
const TO_API = { venue: "in_person", online: "online", hybrid: "hybrid" } as const;
const FROM_API = { in_person: "venue", online: "online", hybrid: "hybrid" } as const;
type Currency = keyof typeof CURRENCIES;
type SaveState = "idle" | "saving" | "saved" | "error";

/** The six library pictures offered in the picker, in the design's order. */
const PICKER = ["ballroom-setup", "keynote-screen", "meetup-audience", "festival-phones", "workshop-loft", "dinner-social"] as const;

/** Rows keep a stable React key; `id` is the server's id once saved. */
type TicketRow = {
  key: number;
  id?: string;
  name: string;
  price: string;
  qty: string;
  salesStart: string;
  salesEnd: string;
  /** Invite only: not shown on the event page; the team gives it. */
  hidden: boolean;
  /** Show the sale dates unfolded (decided once, so clearing them doesn't fold the panel away mid-edit). */
  salesOpen?: boolean;
};
type AgendaRow = { key: number; id?: string; time: string; session: string };
/** `photo` is "file:fil_..." once uploaded. */
type SpeakerRow = { key: number; id?: string; name: string; role: string; bio: string; photo: string | null };
type Snap = {
  done: Record<string, boolean>;
  pct: number;
  note: string;
  basicsReady: boolean;
  title: string;
  slug: string;
  when: string;
  datechip: string;
  venue: string;
  price: string;
};

const slugify = (s: string) => s.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 50);

// What the form looks like before anyone types (same as reading the empty form).
const INITIAL: Snap = {
  done: { "s-basics": false, "s-when": false, "s-where": false, "s-tickets": true, "s-details": false, "s-speakers": true, "s-media": true, "s-form": true, "s-publish": false },
  pct: 44,
  note: "5 sections to go",
  basicsReady: false,
  title: "",
  slug: "your-event",
  when: "",
  datechip: "Date",
  venue: "",
  price: "₦15,000",
};

function read(form: HTMLFormElement, format: Format, currency: Currency): Snap {
  const val = (sel: string) => (form.querySelector<HTMLInputElement>(sel)?.value ?? "").trim();
  const sections = Array.from(form.querySelectorAll<HTMLElement>("[data-section]"));

  const sectionDone = (sec: HTMLElement): boolean => {
    // the venue is only asked for when the event has a physical location
    const req = Array.from(sec.querySelectorAll<HTMLInputElement>("[data-req]")).filter((f) => !(f.id === "venue" && format === "online"));
    if (!req.length) {
      if (sec.id === "s-publish") return sec.querySelectorAll("input[type=checkbox]:checked").length > 0 && sections.filter((s) => s !== sec).every(sectionDone);
      return true;
    }
    return req.every((f) => f.value.trim() !== "");
  };

  const done: Record<string, boolean> = {};
  for (const sec of sections) done[sec.id] = sectionDone(sec);
  const count = Object.values(done).filter(Boolean).length;
  const left = sections.length - count;

  const d = val('[data-bind="date"]');
  const t = val('[data-bind="time"]');
  const date = d ? new Date(d + "T" + (t || "00:00")) : null;
  const prices = Array.from(form.querySelectorAll<HTMLInputElement>("[data-price]")).filter((i) => i.value !== "").map((i) => Number(i.value));
  const min = prices.length ? Math.min(...prices) : null;
  const title = val('[data-bind="title"]');

  return {
    done,
    pct: Math.round((count / sections.length) * 100),
    note: left === 0 ? "Ready to publish everywhere" : `${left} section${left > 1 ? "s" : ""} to go`,
    basicsReady: done["s-basics"] && done["s-when"] && done["s-where"],
    title,
    slug: slugify(title) || "your-event",
    when: date ? date.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" }) + (t ? " · " + date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }) : "") : "",
    datechip: date ? date.toLocaleDateString("en-GB", { day: "numeric", month: "short" }) : "Date",
    venue: format === "online" ? "Online event" : [val('[data-bind="venue"]'), val('[data-bind="city"]')].filter(Boolean).join(", "),
    price: min === null ? "—" : min === 0 ? "Free" : CURRENCIES[currency] + min.toLocaleString("en-NG"),
  };
}

/** Reads the whole form into the API's shape. Half-typed values the API would refuse are left out. */
function collect(
  form: HTMLFormElement,
  state: { format: Format; summary: string; tags: string[]; cover: string; currency: Currency; speakers: SpeakerRow[] },
): EventFieldsInput {
  const val = (sel: string) => (form.querySelector<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(sel)?.value ?? "").trim();
  const pressed = (field: string) => form.querySelector(`[data-field="${field}"]`)?.getAttribute("aria-pressed") === "true";
  const local = (date: string, time: string) => (date ? `${date}T${time || "00:00"}` : null);
  const num = (v: string) => (v === "" ? null : Number(v));

  const tickets = Array.from(form.querySelectorAll<HTMLElement>("[data-ticket]"))
    .map((row) => {
      const [name, price, qty] = Array.from(row.querySelectorAll("input")).map((i) => i.value.trim());
      const capacity = num(qty ?? "");
      const sale = (which: "start" | "end") => row.querySelector<HTMLInputElement>(`[data-sales-${which}]`)?.value || null;
      return {
        ...(row.dataset.ticketId ? { id: row.dataset.ticketId } : {}),
        name: name ?? "",
        priceMinor: Math.max(0, Math.round((num(price ?? "") ?? 0) * 100)),
        capacity: capacity && capacity >= 1 ? Math.floor(capacity) : null,
        salesStartLocal: sale("start"),
        salesEndLocal: sale("end"),
        hidden: row.querySelector<HTMLInputElement>("[data-ticket-hidden]")?.checked ?? false,
      };
    })
    .filter((t) => t.name !== "");

  const agenda = Array.from(form.querySelectorAll<HTMLElement>("[data-agenda-row]"))
    .map((row) => {
      const [time, title] = Array.from(row.querySelectorAll("input")).map((i) => i.value.trim());
      return { ...(row.dataset.agendaId ? { id: row.dataset.agendaId } : {}), time: time || null, title: title ?? "" };
    })
    .filter((a) => a.title !== "");

  const title = val("#title");
  const link = val("#link");
  const payload: EventFieldsInput = {
    ...(title ? { title } : {}),
    category: (val("#category") || null) as EventFieldsInput["category"],
    format: TO_API[state.format],
    summary: state.summary,
    description: val("#description"),
    tags: state.tags,
    startsLocal: local(val("#start-date"), val("#start-time")),
    endsLocal: local(val("#end-date"), val("#end-time")),
    timezone: val("#tz"),
    venueName: val("#venue"),
    address: val("#addr"),
    city: val("#city"),
    currency: state.currency,
    showTicketsLeft: pressed("showTicketsLeft"),
    absorbFees: pressed("absorbFees"),
    cover: state.cover,
    registrationForm: { phone: pressed("phone"), company: pressed("company") },
    platforms: Array.from(form.querySelectorAll<HTMLInputElement>('input[name="platform"]:checked')).map(
      (i) => i.value,
    ) as EventFieldsInput["platforms"],
    tickets,
    agenda,
    // A speaker is saved once they have a name.
    speakers: state.speakers
      .filter((p) => p.name.trim() !== "")
      .map((p) => ({
        ...(p.id ? { id: p.id } : {}),
        name: p.name.trim(),
        role: p.role.trim() || null,
        bio: p.bio.trim() || null,
        photo: p.photo,
      })),
  };
  // An unfinished link ("https://zo") would be refused; save it once it is a full link.
  if (link === "") payload.onlineUrl = null;
  else if (/^https?:\/\/[^\s.]+\.\S+$/.test(link)) payload.onlineUrl = link;
  return payload;
}

/** The message of an API error body, or a fallback. */
const errorMessage = async (res: Response) => (await apiError(res)).message;

const NEW_TICKETS: TicketRow[] = [{ key: 0, name: "Early bird", price: "15000", qty: "100", salesStart: "", salesEnd: "", hidden: false }];

/** "1 Dec, 09:00" from a local "2026-12-01T09:00" (shown as written, whatever the browser's zone). */
const shortWhen = (local: string) =>
  new Date(`${local}:00Z`).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "UTC" });

/** The line under a ticket: when it is on sale (and whether guests can see it). */
function salesLine(t: Pick<TicketRow, "salesStart" | "salesEnd" | "hidden">) {
  if (t.hidden) return "Invite only: not on the event page";
  if (t.salesStart && t.salesEnd) return `On sale ${shortWhen(t.salesStart)} – ${shortWhen(t.salesEnd)}`;
  if (t.salesStart) return `On sale from ${shortWhen(t.salesStart)} until the event ends`;
  if (t.salesEnd) return `On sale now until ${shortWhen(t.salesEnd)}`;
  return "On sale now until the event ends";
}

const initialsOf = (name: string) =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("") || "?";
const NEW_AGENDA: AgendaRow[] = [
  { key: 0, time: "18:00", session: "Doors open & networking" },
  { key: 1, time: "18:45", session: "Keynote" },
];

/** Defaults for a new event: the workspace's time zone and currency (Settings > Workspace). */
export type BuilderDefaults = { timezone: string; currency: string };

export function EventBuilder({ initial = null, defaults }: { initial?: EventDto | null; defaults?: BuilderDefaults }) {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const [snap, setSnap] = useState<Snap>(INITIAL);
  const [format, setFormat] = useState<Format>(initial ? FROM_API[initial.format] : "venue");
  const [summary, setSummary] = useState(initial?.summary ?? "");
  const [tags, setTags] = useState(initial ? initial.tags : ["product", "startups"]);
  const [currency, setCurrency] = useState<Currency>(((initial?.currency ?? defaults?.currency) as Currency) ?? "NGN");
  const [tickets, setTickets] = useState<TicketRow[]>(() =>
    initial
      ? initial.tickets.map((t, i) => ({
          key: i,
          id: t.id,
          name: t.name,
          price: String(t.priceMinor / 100),
          qty: t.capacity === null ? "" : String(t.capacity),
          salesStart: t.salesStartLocal ?? "",
          salesEnd: t.salesEndLocal ?? "",
          hidden: t.hidden,
          salesOpen: !!(t.salesStartLocal || t.salesEndLocal || t.hidden),
        }))
      : NEW_TICKETS,
  );
  const [agenda, setAgenda] = useState<AgendaRow[]>(() =>
    initial ? initial.agenda.map((a, i) => ({ key: i, id: a.id, time: a.time ?? "", session: a.title })) : NEW_AGENDA,
  );
  const [speakers, setSpeakers] = useState<SpeakerRow[]>(() =>
    (initial?.speakers ?? []).map((p, i) => ({ key: i, id: p.id, name: p.name, role: p.role ?? "", bio: p.bio ?? "", photo: p.photo })),
  );
  const [editing, setEditing] = useState<number | null>(null);
  // "library:<name>" or "file:fil_..." (an upload), as saved on the event.
  const [cover, setCover] = useState<string>(initial?.cover ?? "library:ballroom-setup");
  const [uploading, setUploading] = useState<string | null>(null); // "cover" or a speaker's key
  const [uploadProblem, setUploadProblem] = useState<{ where: string; message: string } | null>(null);
  const [focusId, setFocusId] = useState<number | null>(null);
  const [edits, setEdits] = useState(0);
  const [ivyBusy, setIvyBusy] = useState<"summary" | "description" | null>(null);
  const [ivyProblem, setIvyProblem] = useState<{ target: "summary" | "description"; message: string } | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [spy, setSpy] = useState<string | null>(null);
  const nextId = useRef(Math.max(tickets.length, agenda.length, speakers.length) + 1);

  // Saving: one request at a time. Saves asked for while one is waiting merge into it,
  // so a burst of edits sends at most one request now and one right after.
  const eventId = useRef<string | null>(initial?.id ?? null);
  const [saveState, setSaveState] = useState<SaveState>(initial ? "saved" : "idle");
  const [problem, setProblem] = useState<string | null>(null);
  const chain = useRef<Promise<unknown>>(Promise.resolve());
  const queued = useRef<Promise<boolean> | null>(null);
  const isPublished = initial?.status === "published";
  const { data: workspace } = authClient.useActiveOrganization();

  // The newest values, for saves that run after a delay.
  const latest = useRef({ format, summary, tags, cover, currency, speakers });
  useEffect(() => {
    latest.current = { format, summary, tags, cover, currency, speakers };
  });

  const bump = () => setEdits((n) => n + 1);

  /** Sends the whole form once. */
  const saveOnce = useCallback(async (): Promise<boolean> => {
    const form = formRef.current;
    if (!form) return false;
    setSaveState("saving");
    const body = JSON.stringify(collect(form, latest.current));
    const headers = { "Content-Type": "application/json" };
    const res = eventId.current
      ? await fetch(`/api/v1/events/${eventId.current}`, { method: "PATCH", headers, body })
      : await fetch("/api/v1/events", { method: "POST", headers, body });
    if (!res.ok) {
      setSaveState("error");
      setProblem(await errorMessage(res));
      return false;
    }
    const saved = (await res.json()) as EventDto;
    if (!eventId.current) {
      eventId.current = saved.id;
      // Keep the draft on reload, without re-rendering the page.
      window.history.replaceState(null, "", `/events/${saved.id}/edit`);
    }
    // New rows now have server ids: remember them so the next save updates instead of re-creating.
    form.querySelectorAll<HTMLElement>("[data-ticket]").forEach((row) => {
      const name = row.querySelector("input")?.value.trim();
      const match = saved.tickets.find((t) => t.name === name);
      if (match) row.dataset.ticketId = match.id;
    });
    form.querySelectorAll<HTMLElement>("[data-agenda-row]").forEach((row, i) => {
      const id = saved.agenda[i]?.id;
      if (id) row.dataset.agendaId = id;
    });
    // Same for speakers (kept in state): a new speaker takes the id saved under its name.
    setSpeakers((list) => {
      const unclaimed = saved.speakers.filter((p) => !list.some((s) => s.id === p.id));
      return list.map((s) => {
        if (s.id || !s.name.trim()) return s;
        const match = unclaimed.findIndex((p) => p.name === s.name.trim());
        return match === -1 ? s : { ...s, id: unclaimed.splice(match, 1)[0]!.id };
      });
    });
    setSaveState("saved");
    setProblem(null);
    return true;
  }, []);

  /** Queues a save after the one in progress (or joins the one already waiting). */
  const save = useCallback((): Promise<boolean> => {
    if (queued.current) return queued.current;
    const next = chain.current.then(() => {
      queued.current = null;
      return saveOnce();
    });
    queued.current = next;
    chain.current = next.catch(() => undefined);
    return next;
  }, [saveOnce]);

  // re-read the form after every edit (once the DOM has the new rows/values), then save shortly after
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const frame = requestAnimationFrame(() => {
      if (!formRef.current) return;
      setSnap(read(formRef.current, format, currency));
      if (edits > 0) timer = setTimeout(() => void save(), 800);
    });
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
    };
  }, [edits, format, summary, tickets, agenda, speakers, currency, save]);

  // scrollspy for the section nav
  useEffect(() => {
    const io = new IntersectionObserver(
      (entries) => {
        for (const en of entries) if (en.isIntersecting) setSpy(en.target.id);
      },
      { rootMargin: "-30% 0px -60% 0px" },
    );
    formRef.current?.querySelectorAll("[data-section]").forEach((s) => io.observe(s));
    return () => io.disconnect();
  }, []);

  function addTag(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key !== "Enter" && e.key !== ",") return;
    e.preventDefault();
    const v = e.currentTarget.value.trim().replace(/,$/, "");
    if (!v) return;
    setTags((t) => [...t, v]);
    e.currentTarget.value = "";
    bump();
  }

  function addTicket() {
    const key = nextId.current++;
    setTickets((t) => [...t, { key, name: "", price: "", qty: "", salesStart: "", salesEnd: "", hidden: false }]);
    setFocusId(key);
  }

  function setSales(key: number, which: "salesStart" | "salesEnd", value: string) {
    setTickets((list) => list.map((t) => (t.key === key ? { ...t, [which]: value } : t)));
  }

  function addSpeaker() {
    const key = nextId.current++;
    setSpeakers((list) => [...list, { key, name: "", role: "", bio: "", photo: null }]);
    setEditing(key);
  }

  function changeSpeaker(key: number, change: Partial<SpeakerRow>) {
    setSpeakers((list) => list.map((p) => (p.key === key ? { ...p, ...change } : p)));
    bump();
  }

  function removeSpeaker(key: number) {
    setSpeakers((list) => list.filter((p) => p.key !== key));
    setEditing(null);
    bump();
  }

  /** Uploads a chosen picture and hands back its "file:..." reference (null if it failed). */
  async function uploadPicture(where: string, purpose: "cover" | "speaker", input: HTMLInputElement): Promise<string | null> {
    const file = input.files?.[0];
    input.value = ""; // choosing the same file again still fires a change
    if (!file) return null;
    setUploading(where);
    setUploadProblem(null);
    try {
      return (await upload<FileDto>(`/files?purpose=${purpose}`, file)).ref;
    } catch (err) {
      setUploadProblem({ where, message: err instanceof ApiError ? err.message : "Upload failed. Please try again." });
      return null;
    } finally {
      setUploading(null);
    }
  }

  async function replaceCover(input: HTMLInputElement) {
    const ref = await uploadPicture("cover", "cover", input);
    if (!ref) return;
    setCover(ref);
    bump();
  }

  function addSession() {
    const key = nextId.current++;
    setAgenda((a) => [...a, { key, time: "", session: "" }]);
    setFocusId(key);
  }

  /**
   * "Write with Ivy": POST /ivy/write with the form as it is now, then types
   * the answer in. The text may only use numbers that are in the form.
   */
  async function ivyWrite(target: "summary" | "description") {
    const form = formRef.current;
    if (!form || ivyBusy) return;
    setIvyBusy(target);
    setIvyProblem(null);
    let text: string;
    try {
      text = (await api<WriteCopyResult>("/ivy/write", { method: "POST", body: { target, event: collect(form, latest.current) } })).text;
    } catch (err) {
      setIvyProblem({ target, message: err instanceof ApiError ? err.message : "Ivy couldn't write this just now. Please try again." });
      setIvyBusy(null);
      return;
    }
    const box = form.querySelector<HTMLTextAreaElement>("#description");
    const show = (part: string) => (target === "summary" ? setSummary(part) : box && (box.value = part));
    const step = Math.max(1, Math.ceil(text.length / 120)); // about two seconds, however long
    let i = 0;
    const type = () => {
      i = Math.min(text.length, i + step);
      show(text.slice(0, i));
      if (i < text.length) setTimeout(type, 16);
      else {
        setIvyBusy(null);
        bump(); // saves the draft
      }
    };
    type();
  }

  /**
   * Plan with Ivy's "Use this draft": waits for any save in flight, saves the
   * plan's fields (a new draft, or the draft this page already made), then
   * reopens the builder on it. Returns a message when that fails.
   */
  async function applyPlan(fields: EventFieldsInput): Promise<string | null> {
    await chain.current.catch(() => undefined);
    const headers = { "Content-Type": "application/json" };
    const body = JSON.stringify({ ...fields, cover: latest.current.cover });
    const res = eventId.current
      ? await fetch(`/api/v1/events/${eventId.current}`, { method: "PATCH", headers, body })
      : await fetch("/api/v1/events", { method: "POST", headers, body });
    if (!res.ok) return errorMessage(res);
    const saved = (await res.json()) as EventDto;
    // A full page load, not router.push: the builder already rewrote the address with
    // history.replaceState when it first saved, so the router would treat this as the same
    // page and keep this builder, whose next save would put its old rows back over the plan.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign(`/events/${saved.id}/edit`);
    return null;
  }

  /** "Publish & sync": save, publish, then open the event. A published event is only saved. */
  async function publish(e: FormEvent) {
    e.preventDefault();
    setPublishing(true);
    setProblem(null);
    if (!(await save())) return setPublishing(false);
    if (!isPublished) {
      const res = await fetch(`/api/v1/events/${eventId.current}/publish`, { method: "POST" });
      if (!res.ok) {
        setProblem(await errorMessage(res));
        return setPublishing(false);
      }
    }
    router.push(`/events/${eventId.current}`);
  }

  /** "Save draft": save now and go back to the events list. */
  async function saveDraft() {
    if (edits === 0 && !eventId.current) return router.push("/events");
    if (await save()) router.push("/events");
  }

  return (
      <form
        ref={formRef}
        data-builder=""
        onSubmit={publish}
        onInput={bump}
        onChange={bump}
        // On/off toggles are buttons, which fire no input/change event.
        onClick={(e) => {
          if ((e.target as HTMLElement).closest("[data-field]")) bump();
        }}
        className="px-4 pb-32 pt-8 sm:px-6 lg:px-8 lg:pt-10"
      >
        <div className="mx-auto max-w-[1320px]">
          {/* header */}
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <Link href="/events" className="inline-flex items-center gap-2 text-sm font-medium text-ink-500 hover:text-forest-900">
                <i className="fa-regular fa-arrow-left text-xs" />
                Events
              </Link>
              <h1 className="mt-2 text-[32px] font-bold leading-tight tracking-tight text-forest-900 sm:text-4xl">
                {initial ? "Edit event" : "Create event"}
              </h1>
              <p className="mt-1 flex items-center gap-2 text-sm text-ink-500">
                <span className="rounded-full bg-ink-100 px-2 py-0.5 text-xs font-semibold text-ink-700">
                  {isPublished ? "Published" : "Draft"}
                </span>
                <span data-autosave="" aria-live="polite">
                  {saveState === "saving"
                    ? "Saving…"
                    : saveState === "error"
                      ? "Couldn't save. We'll retry on your next change."
                      : saveState === "idle"
                        ? "Saved as a draft as you type"
                        : "All changes saved"}
                </span>
              </p>
            </div>
            <div className="flex gap-2">
              <button type="button" className="inline-flex items-center gap-2 rounded-full bg-white px-5 py-3 text-sm font-semibold text-forest-900 ring-1 ring-forest-900/10 transition hover:ring-forest-900/30 xl:hidden">
                <i className="fa-regular fa-eye" />
                Preview
              </button>
              <button type="button" className="inline-flex items-center gap-2 rounded-full bg-white px-5 py-3 text-sm font-semibold text-forest-900 ring-1 ring-forest-900/10 transition hover:ring-forest-900/30">
                <i className="fa-regular fa-wand-magic-sparkles text-gold-500" />
                Import from a link
              </button>
            </div>
          </div>
          <div className="mt-8 grid gap-6 lg:grid-cols-[220px_1fr] xl:grid-cols-[220px_1fr_340px]">
            {/* ============ <SectionNav /> ============ */}
            <nav aria-label="Event sections" className="iv-noscroll -mx-4 flex gap-2 overflow-x-auto px-4 lg:sticky lg:top-24 lg:mx-0 lg:flex-col lg:gap-0.5 lg:self-start lg:overflow-visible lg:px-0">
              {(
                [
                ["s-basics", "Basics"],
                ["s-when", "Date & time"],
                ["s-where", "Location"],
                ["s-tickets", "Tickets"],
                ["s-details", "Details & agenda"],
                ["s-speakers", "Speakers"],
                ["s-media", "Media"],
                ["s-form", "Registration form"],
                ["s-publish", "Publish & sync"],
                ] as const
              ).map(([id, label]) => (
                <a key={id} href={`#${id}`} data-nav-link="" data-done={String(snap.done[id])} aria-current={spy === null ? undefined : spy === id ? "true" : "false"} className="group flex shrink-0 items-center gap-3 rounded-full bg-white px-4 py-2 text-sm font-medium text-ink-500 ring-1 ring-forest-900/10 transition hover:text-forest-900 aria-[current=true]:bg-forest-900 aria-[current=true]:text-white lg:rounded-xl lg:bg-transparent lg:py-2.5 lg:ring-0 lg:aria-[current=true]:bg-white lg:aria-[current=true]:text-forest-900 lg:aria-[current=true]:shadow-sm">
                    <span className="grid h-5 w-5 place-items-center rounded-full border-2 border-ink-300 text-[9px] text-white group-data-[done=true]:border-brand-500 group-data-[done=true]:bg-brand-500">
                      <i className="fa-solid fa-check hidden group-data-[done=true]:inline" />
                    </span>
                    {label}
                  </a>
              ))}
            </nav>
            {/* ============ form sections ============ */}
            <div className="min-w-0 space-y-6">
              {/* Plan with Ivy: new events only (components/app/ivy-plan.tsx) */}
              {!initial && <PlanWithIvy onApply={applyPlan} />}
              {/* 1. Basics */}
              <section id="s-basics" data-section="" className="@container scroll-mt-28 rounded-[28px] bg-white p-6 ring-1 ring-forest-900/10 sm:p-8">
                <h2 className="text-xl font-bold text-forest-900">
                  Basics
                </h2>
                <p className="text-sm text-ink-500">
                  The essentials every platform asks for.
                </p>
                <div className="mt-6 space-y-5">
                  <div>
                    <label htmlFor="title" className="mb-1.5 block text-sm font-medium text-forest-900">
                      Event title{" "}
                      <span className="text-gold-700">
                        *
                      </span>
                    </label>
                    <input id="title" data-bind="title" data-req="" defaultValue={initial?.title === "Untitled event" ? "" : (initial?.title ?? "")} maxLength={75} placeholder="e.g. Lagos Product Summit 2026" className="h-12 w-full rounded-xl border border-ink-100 px-4 text-lg font-medium text-forest-900 outline-none transition placeholder:font-normal placeholder:text-ink-300 focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15" />
                    <p className="mt-1.5 text-xs text-ink-500">
                      Eventbrite allows 75 characters, so we keep you inside that.
                    </p>
                  </div>
                  <div className="grid gap-5 @xl:grid-cols-2">
                    <div>
                      <label htmlFor="category" className="mb-1.5 block text-sm font-medium text-forest-900">
                        Category{" "}
                        <span className="text-gold-700">
                          *
                        </span>
                      </label>
                      <select id="category" data-req="" defaultValue={initial?.category ?? ""} className="h-12 w-full rounded-xl border border-ink-100 bg-white px-4 text-forest-900 outline-none focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15">
                        <option value="">
                          Choose a category
                        </option>
                        {Object.entries(EVENT_CATEGORIES).map(([value, label]) => (
                          <option key={value} value={value}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <span className="mb-1.5 block text-sm font-medium text-forest-900">
                        Format
                      </span>
                      <div data-single="" data-format="" role="radiogroup" aria-label="Format" className="grid h-12 grid-cols-3 rounded-xl bg-paper p-1 text-sm font-semibold">
                        <button type="button" role="radio" aria-checked={format === "venue"} onClick={() => setFormat("venue")} data-value="venue" className="rounded-lg text-ink-500 transition aria-checked:bg-white aria-checked:text-forest-900 aria-checked:shadow-sm">
                          <i className="fa-regular fa-location-dot mr-1.5" />
                          In person
                        </button>
                        <button type="button" role="radio" aria-checked={format === "online"} onClick={() => setFormat("online")} data-value="online" className="rounded-lg text-ink-500 transition aria-checked:bg-white aria-checked:text-forest-900 aria-checked:shadow-sm">
                          <i className="fa-regular fa-video mr-1.5" />
                          Online
                        </button>
                        <button type="button" role="radio" aria-checked={format === "hybrid"} onClick={() => setFormat("hybrid")} data-value="hybrid" className="rounded-lg text-ink-500 transition aria-checked:bg-white aria-checked:text-forest-900 aria-checked:shadow-sm">
                          Hybrid
                        </button>
                      </div>
                    </div>
                  </div>
                  <div>
                    <div className="mb-1.5 flex items-center justify-between">
                      <label htmlFor="summary" className="text-sm font-medium text-forest-900">
                        Summary{" "}
                        <span className="text-gold-700">
                          *
                        </span>
                      </label>
                      <button type="button" data-ivy-write="summary" onClick={() => void ivyWrite("summary")} disabled={ivyBusy !== null} className="inline-flex items-center gap-1.5 rounded-full bg-forest-900 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-forest-800 disabled:opacity-60">
                        <i className={`fa-solid fa-sparkles text-gold-400 ${ivyBusy === "summary" ? "animate-pulse" : ""}`} />
                        {ivyBusy === "summary" ? "Writing…" : "Write with Ivy"}
                      </button>
                    </div>
                    <textarea id="summary" data-bind="summary" data-req="" data-count="140" value={summary} onChange={(e) => setSummary(e.target.value)} maxLength={140} rows={3} placeholder="One or two lines that make people want to come." className="w-full resize-none rounded-xl border border-ink-100 px-4 py-3 text-forest-900 outline-none transition placeholder:text-ink-300 focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15" />
                    <p className="mt-1 text-right text-xs text-ink-500">
                      <span data-count-out="">{summary.length}</span>
                      {" "}/ 140
                    </p>
                    {ivyProblem?.target === "summary" && <IvyProblem message={ivyProblem.message} />}
                  </div>
                  <div>
                    <label htmlFor="tag-input" className="mb-1.5 block text-sm font-medium text-forest-900">
                      Tags
                    </label>
                    <div data-tags="" className="flex min-h-12 flex-wrap items-center gap-2 rounded-xl border border-ink-100 px-3 py-2 focus-within:border-brand-500 focus-within:ring-4 focus-within:ring-brand-500/15">
                      {tags.map((t, i) => (
                        <span key={t + i} className="inline-flex items-center gap-1.5 rounded-full bg-brand-50 px-3 py-1 text-sm font-medium text-brand-700">
                          {t}
                          <button type="button" data-remove="" onClick={() => { setTags(tags.filter((_, j) => j !== i)); bump(); }} aria-label="Remove tag" className="text-brand-500 hover:text-forest-900">
                            <i className="fa-regular fa-xmark text-xs" />
                          </button>
                        </span>
                      ))}
                      <input id="tag-input" data-tag-input="" onKeyDown={addTag} placeholder="Add a tag and press Enter" className="min-w-[160px] flex-1 bg-transparent py-1 text-sm text-forest-900 outline-none placeholder:text-ink-300" />
                    </div>
                  </div>
                </div>
              </section>
              {/* 2. Date & time */}
              <section id="s-when" data-section="" className="@container scroll-mt-28 rounded-[28px] bg-white p-6 ring-1 ring-forest-900/10 sm:p-8">
                <h2 className="text-xl font-bold text-forest-900">
                  Date &amp; time
                </h2>
                <p className="text-sm text-ink-500">
                  Shown in each guest&apos;s local time on platforms that support it.
                </p>
                <div className="mt-6 grid gap-5 @xl:grid-cols-2">
                  <div>
                    <label htmlFor="start-date" className="mb-1.5 block text-sm font-medium text-forest-900">
                      Starts{" "}
                      <span className="text-gold-700">
                        *
                      </span>
                    </label>
                    <div className="grid grid-cols-[1fr_120px] gap-2">
                      <input id="start-date" type="date" data-bind="date" data-req="" defaultValue={initial?.startsLocal?.slice(0, 10) ?? ""} className="h-12 w-full rounded-xl border border-ink-100 px-3 text-forest-900 outline-none focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15" />
                      <input id="start-time" type="time" data-bind="time" data-req="" defaultValue={initial?.startsLocal?.slice(11) ?? "18:00"} aria-label="Start time" className="h-12 w-full rounded-xl border border-ink-100 px-3 text-forest-900 outline-none focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15" />
                    </div>
                  </div>
                  <div>
                    <label htmlFor="end-date" className="mb-1.5 block text-sm font-medium text-forest-900">
                      Ends
                    </label>
                    <div className="grid grid-cols-[1fr_120px] gap-2">
                      <input id="end-date" type="date" defaultValue={initial?.endsLocal?.slice(0, 10) ?? ""} className="h-12 w-full rounded-xl border border-ink-100 px-3 text-forest-900 outline-none focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15" />
                      <input id="end-time" type="time" defaultValue={initial?.endsLocal?.slice(11) ?? "21:00"} aria-label="End time" className="h-12 w-full rounded-xl border border-ink-100 px-3 text-forest-900 outline-none focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15" />
                    </div>
                  </div>
                  <div>
                    <label htmlFor="tz" className="mb-1.5 block text-sm font-medium text-forest-900">
                      Time zone
                    </label>
                    <select id="tz" defaultValue={initial?.timezone ?? defaults?.timezone ?? "Africa/Lagos"} className="h-12 w-full rounded-xl border border-ink-100 bg-white px-4 text-forest-900 outline-none focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15">
                      {Object.entries(TIME_ZONES).map(([value, label]) => (
                        <option key={value} value={value}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="flex items-end">
                    <Toggle initial={false} data-toggle="" className="group flex h-12 w-full items-center justify-between rounded-xl border border-ink-100 px-4 text-left text-forest-900 transition aria-pressed:border-brand-500">
                      <span className="text-sm font-medium">
                        <i className="fa-regular fa-repeat mr-2 text-ink-500" />
                        Repeats
                      </span>
                      <span className="relative h-6 w-11 rounded-full bg-ink-100 transition group-aria-pressed:bg-brand-500">
                        <span className="absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition group-aria-pressed:translate-x-5" />
                      </span>
                    </Toggle>
                  </div>
                </div>
              </section>
              {/* 3. Location */}
              <section id="s-where" data-section="" data-format-target={format} className="@container group/loc scroll-mt-28 rounded-[28px] bg-white p-6 ring-1 ring-forest-900/10 sm:p-8">
                <h2 className="text-xl font-bold text-forest-900">
                  Location
                </h2>
                <p className="text-sm text-ink-500">
                  Where guests need to be, in person or online.
                </p>
                <div className="mt-6 grid gap-6 @2xl:grid-cols-[1fr_220px]">
                  <div className="space-y-5">
                    <div className="group-data-[format-target=online]/loc:hidden">
                      <label htmlFor="venue" className="mb-1.5 block text-sm font-medium text-forest-900">
                        Venue name{" "}
                        <span className="text-gold-700">
                          *
                        </span>
                      </label>
                      <div className="relative">
                        <i className="fa-regular fa-magnifying-glass pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-ink-300" />
                        {" "}
                        <input id="venue" data-bind="venue" data-req="" defaultValue={initial?.venueName ?? ""} placeholder="Search for a venue" className="h-12 w-full rounded-xl border border-ink-100 pl-11 pr-4 text-forest-900 outline-none transition placeholder:text-ink-300 focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15" />
                      </div>
                    </div>
                    <div className="grid gap-5 @xl:grid-cols-2 group-data-[format-target=online]/loc:hidden">
                      <div>
                        <label htmlFor="addr" className="mb-1.5 block text-sm font-medium text-forest-900">
                          Street address
                        </label>
                        <input id="addr" defaultValue={initial?.address ?? ""} placeholder="1 Water Corporation Dr" className="h-12 w-full rounded-xl border border-ink-100 px-4 text-forest-900 outline-none placeholder:text-ink-300 focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15" />
                      </div>
                      <div>
                        <label htmlFor="city" className="mb-1.5 block text-sm font-medium text-forest-900">
                          City
                        </label>
                        <input id="city" data-bind="city" defaultValue={initial?.city ?? ""} placeholder="Lagos" className="h-12 w-full rounded-xl border border-ink-100 px-4 text-forest-900 outline-none placeholder:text-ink-300 focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15" />
                      </div>
                    </div>
                    <div className="hidden group-data-[format-target=hybrid]/loc:block group-data-[format-target=online]/loc:block">
                      <label htmlFor="link" className="mb-1.5 block text-sm font-medium text-forest-900">
                        Online link{" "}
                        <span className="text-gold-700">
                          *
                        </span>
                      </label>
                      <div className="relative">
                        <i className="fa-regular fa-video pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-ink-300" />
                        {" "}
                        <input id="link" type="url" defaultValue={initial?.onlineUrl ?? ""} placeholder="https://zoom.us/j/…" className="h-12 w-full rounded-xl border border-ink-100 pl-11 pr-4 text-forest-900 outline-none placeholder:text-ink-300 focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15" />
                      </div>
                      <p className="mt-1.5 text-xs text-ink-500">
                        <i className="fa-regular fa-lock mr-1" />
                        Only sent to registered guests, never shown on listings.
                      </p>
                    </div>
                  </div>
                  {/* stylised map */}
                  <div className="relative h-48 overflow-hidden rounded-2xl bg-[#E7EFE9] @2xl:h-auto group-data-[format-target=online]/loc:hidden">
                    <div aria-hidden="true" className="absolute inset-0 bg-[linear-gradient(#fff_2px,transparent_2px),linear-gradient(90deg,#fff_2px,transparent_2px)] bg-[size:36px_36px] opacity-70" />
                    <div aria-hidden="true" className="absolute -left-6 top-1/2 h-10 w-[140%] -rotate-12 bg-white/90" />
                    <div aria-hidden="true" className="absolute bottom-0 right-6 h-24 w-24 rounded-full bg-[#CFE3F5]" />
                    <span className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-full text-3xl text-forest-900 drop-shadow">
                      <i className="fa-solid fa-location-dot" />
                    </span>
                    {" "}
                    <span className="absolute bottom-3 left-3 rounded-lg bg-white px-2 py-1 text-[11px] font-medium text-forest-900 shadow-sm">
                      Map preview
                    </span>
                  </div>
                </div>
              </section>
              {/* 4. Tickets */}
              <section id="s-tickets" data-section="" className="@container scroll-mt-28 rounded-[28px] bg-white p-6 ring-1 ring-forest-900/10 sm:p-8">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="text-xl font-bold text-forest-900">
                      Tickets
                    </h2>
                    <p className="text-sm text-ink-500">
                      Free, paid or invite-only. Prices sync to every platform.
                    </p>
                  </div>
                  <select aria-label="Currency" value={currency} onChange={(e) => setCurrency(e.target.value as Currency)} className="h-10 rounded-full border border-ink-100 bg-white px-4 text-sm font-medium text-forest-900 outline-none focus:border-brand-500">
                    {Object.entries(CURRENCIES).map(([code, symbol]) => (
                      <option key={code} value={code}>
                        {code} {symbol}
                      </option>
                    ))}
                  </select>
                </div>
                <div data-tickets="" className="mt-6 space-y-3">
                  {tickets.map((t, i) => (
                    // The first row is the one the "Tickets" tick checks, as in the design.
                    <div key={t.key} data-ticket="" data-ticket-id={t.id} className="iv-ticket grid gap-3 rounded-2xl bg-paper p-4 @lg:grid-cols-[1.4fr_1fr_1fr_auto] @lg:items-end @lg:px-6" style={{ "--r": "10px", "--notch": "50%" }}>
                      <div>
                        <label className="mb-1 block text-xs font-medium text-ink-500">
                          Ticket name
                        </label>
                        <input data-req={i === 0 ? "" : undefined} defaultValue={t.name} placeholder={i === 0 ? undefined : "e.g. Standard"} autoFocus={t.key === focusId} className="h-11 w-full rounded-lg border border-ink-100 bg-white px-3 text-sm font-medium text-forest-900 outline-none focus:border-brand-500" />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-medium text-ink-500">
                          Price ({CURRENCIES[currency]})
                        </label>
                        <input data-price="" type="number" min="0" defaultValue={t.price} placeholder={i === 0 ? undefined : "0 = free"} className="h-11 w-full rounded-lg border border-ink-100 bg-white px-3 text-sm text-forest-900 outline-none focus:border-brand-500" />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-medium text-ink-500">
                          Quantity
                        </label>
                        <input type="number" min="1" defaultValue={t.qty} placeholder={i === 0 ? undefined : "100"} className="h-11 w-full rounded-lg border border-ink-100 bg-white px-3 text-sm text-forest-900 outline-none focus:border-brand-500" />
                      </div>
                      <button type="button" data-remove-row="" onClick={() => tickets.length > 1 && setTickets(tickets.filter((x) => x.key !== t.key))} aria-label="Remove ticket" className="grid h-11 w-11 place-items-center rounded-lg text-ink-500 hover:bg-white hover:text-forest-900">
                        <i className="fa-regular fa-trash-can" />
                      </button>
                      {/* Sale dates: optional, folded away until needed. */}
                      <details open={t.salesOpen || undefined} className="group/sale @lg:col-span-4">
                        <summary className="flex w-fit cursor-pointer list-none items-center gap-2 text-xs font-medium text-ink-500 hover:text-forest-900 [&::-webkit-details-marker]:hidden">
                          <i className="fa-regular fa-calendar-clock text-brand-600" />
                          <span data-sales-line="">{salesLine(t)}</span>
                          <span className="font-semibold text-brand-600 group-open/sale:hidden">Set dates</span>
                        </summary>
                        <div className="mt-3 grid gap-3 @md:grid-cols-2">
                          <div>
                            <label htmlFor={`sales-start-${t.key}`} className="mb-1 block text-xs font-medium text-ink-500">
                              Sales start
                            </label>
                            <input id={`sales-start-${t.key}`} data-sales-start="" type="datetime-local" value={t.salesStart} onChange={(e) => setSales(t.key, "salesStart", e.target.value)} className="h-11 w-full rounded-lg border border-ink-100 bg-white px-3 text-sm text-forest-900 outline-none focus:border-brand-500" />
                          </div>
                          <div>
                            <label htmlFor={`sales-end-${t.key}`} className="mb-1 block text-xs font-medium text-ink-500">
                              Sales end
                            </label>
                            <input id={`sales-end-${t.key}`} data-sales-end="" type="datetime-local" value={t.salesEnd} min={t.salesStart || undefined} onChange={(e) => setSales(t.key, "salesEnd", e.target.value)} className="h-11 w-full rounded-lg border border-ink-100 bg-white px-3 text-sm text-forest-900 outline-none focus:border-brand-500" />
                          </div>
                          <p className="text-xs text-ink-500 @md:col-span-2">
                            In the event&apos;s time zone. Leave empty to sell from publishing until the event ends. You can still add guests yourself at any time.
                          </p>
                          <label className="flex cursor-pointer items-start gap-3 rounded-lg bg-white p-3 text-sm @md:col-span-2">
                            <input data-ticket-hidden="" type="checkbox" checked={t.hidden} onChange={(e) => setTickets((all) => all.map((x) => (x.key === t.key ? { ...x, hidden: e.target.checked } : x)))} className="mt-0.5 h-4 w-4 shrink-0 accent-brand-600" />
                            <span>
                              <b className="block font-medium text-forest-900">Invite only</b>
                              <span className="text-xs text-ink-500">Hide it from the event page. Give it to guests yourself, by import or at the door.</span>
                            </span>
                          </label>
                        </div>
                      </details>
                    </div>
                  ))}
                </div>
                <button type="button" data-add-ticket="" onClick={addTicket} className="mt-3 flex w-full items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-forest-900/15 py-3.5 text-sm font-semibold text-forest-900 transition hover:border-brand-400 hover:bg-brand-50/50">
                  <i className="fa-regular fa-plus" />
                  Add ticket type
                </button>
                <div className="mt-6 grid gap-3 @xl:grid-cols-2">
                  <Toggle initial={initial?.showTicketsLeft ?? true} data-toggle="" data-field="showTicketsLeft" className="group flex items-center justify-between gap-3 rounded-2xl border border-ink-100 p-4 text-left transition aria-pressed:border-brand-500">
                    <span>
                      <b className="block text-sm text-forest-900">
                        Show tickets left
                      </b>
                      <span className="text-xs text-ink-500">
                        Creates urgency when under 20%
                      </span>
                    </span>
                    <span className="relative h-6 w-11 shrink-0 rounded-full bg-ink-100 transition group-aria-pressed:bg-brand-500">
                      <span className="absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition group-aria-pressed:translate-x-5" />
                    </span>
                  </Toggle>
                  <Toggle initial={initial?.absorbFees ?? false} data-toggle="" data-field="absorbFees" className="group flex items-center justify-between gap-3 rounded-2xl border border-ink-100 p-4 text-left transition aria-pressed:border-brand-500">
                    <span>
                      <b className="block text-sm text-forest-900">
                        Absorb payment fees
                      </b>
                      <span className="text-xs text-ink-500">
                        On: guests pay the ticket price only. Off: Paystack&apos;s fee is added at checkout (NGN).
                      </span>
                    </span>
                    <span className="relative h-6 w-11 shrink-0 rounded-full bg-ink-100 transition group-aria-pressed:bg-brand-500">
                      <span className="absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition group-aria-pressed:translate-x-5" />
                    </span>
                  </Toggle>
                </div>
              </section>
              {/* 5. Details & agenda */}
              <section id="s-details" data-section="" className="@container scroll-mt-28 rounded-[28px] bg-white p-6 ring-1 ring-forest-900/10 sm:p-8">
                <h2 className="text-xl font-bold text-forest-900">
                  Details &amp; agenda
                </h2>
                <p className="text-sm text-ink-500">
                  The full story. Formatting carries over to every listing.
                </p>
                <div className="mt-6 overflow-hidden rounded-xl border border-ink-100 focus-within:border-brand-500 focus-within:ring-4 focus-within:ring-brand-500/15">
                  <div className="flex flex-wrap items-center gap-1 border-b border-ink-100 bg-paper px-2 py-1.5 text-ink-500">
                    <button type="button" aria-label="Bold" className="grid h-8 w-8 place-items-center rounded-md hover:bg-white hover:text-forest-900">
                      <i className="fa-regular fa-bold" />
                    </button>
                    <button type="button" aria-label="Italic" className="grid h-8 w-8 place-items-center rounded-md hover:bg-white hover:text-forest-900">
                      <i className="fa-regular fa-italic" />
                    </button>
                    <button type="button" aria-label="Heading" className="grid h-8 w-8 place-items-center rounded-md hover:bg-white hover:text-forest-900">
                      <i className="fa-regular fa-heading" />
                    </button>
                    <span className="mx-1 h-5 w-px bg-ink-100" />
                    <button type="button" aria-label="Bullet list" className="grid h-8 w-8 place-items-center rounded-md hover:bg-white hover:text-forest-900">
                      <i className="fa-regular fa-list-ul" />
                    </button>
                    <button type="button" aria-label="Link" className="grid h-8 w-8 place-items-center rounded-md hover:bg-white hover:text-forest-900">
                      <i className="fa-regular fa-link-simple" />
                    </button>
                    <button type="button" aria-label="Image" className="grid h-8 w-8 place-items-center rounded-md hover:bg-white hover:text-forest-900">
                      <i className="fa-regular fa-image" />
                    </button>
                    <button type="button" data-ivy-write="description" onClick={() => void ivyWrite("description")} disabled={ivyBusy !== null} className="ml-auto inline-flex items-center gap-1.5 rounded-full bg-forest-900 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-forest-800 disabled:opacity-60">
                      <i className={`fa-solid fa-sparkles text-gold-400 ${ivyBusy === "description" ? "animate-pulse" : ""}`} />
                      {ivyBusy === "description" ? "Writing…" : "Write with Ivy"}
                    </button>
                  </div>
                  <textarea id="description" data-req="" rows={6} defaultValue={initial?.description ?? ""} aria-label="Event description" placeholder="What will guests learn, see or do? Who is it for?" className="block w-full resize-y px-4 py-3 text-forest-900 outline-none placeholder:text-ink-300" />
                </div>
                {ivyProblem?.target === "description" && <IvyProblem message={ivyProblem.message} />}
                <h3 className="mt-8 font-display text-lg font-bold text-forest-900">
                  Agenda
                </h3>
                <ol data-agenda="" className="mt-3 space-y-2">
                  {agenda.map((r) => (
                    <li key={r.key} data-agenda-row="" data-agenda-id={r.id} className="grid grid-cols-[96px_1fr_auto] items-center gap-2">
                      <input type="time" defaultValue={r.time} autoFocus={r.key === focusId} aria-label="Time" className="h-11 rounded-lg border border-ink-100 px-2 text-sm text-forest-900 outline-none focus:border-brand-500" />
                      <input defaultValue={r.session} aria-label="Session" className="h-11 min-w-0 rounded-lg border border-ink-100 px-3 text-sm text-forest-900 outline-none focus:border-brand-500" />
                      <button type="button" data-remove-row="" onClick={() => agenda.length > 1 && setAgenda(agenda.filter((x) => x.key !== r.key))} aria-label="Remove session" className="grid h-11 w-11 place-items-center rounded-lg text-ink-500 hover:bg-paper">
                        <i className="fa-regular fa-xmark" />
                      </button>
                    </li>
                  ))}
                </ol>
                <button type="button" data-add-agenda="" onClick={addSession} className="mt-3 inline-flex items-center gap-2 text-sm font-semibold text-brand-600 hover:text-brand-700">
                  <i className="fa-regular fa-plus" />
                  Add session
                </button>
              </section>
              {/* 6. Speakers */}
              <section id="s-speakers" data-section="" className="@container scroll-mt-28 rounded-[28px] bg-white p-6 ring-1 ring-forest-900/10 sm:p-8">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="text-xl font-bold text-forest-900">
                      Speakers &amp; hosts
                    </h2>
                    <p className="text-sm text-ink-500">
                      Optional. Great speakers sell tickets.
                    </p>
                  </div>
                  <button type="button" disabled title="Comes with email sending" className="inline-flex cursor-not-allowed items-center gap-2 rounded-full bg-paper px-4 py-2 text-sm font-semibold text-forest-900 opacity-60">
                    <i className="fa-regular fa-paper-plane-top" />
                    Request bios by email
                  </button>
                </div>
                <div className="mt-6 grid grid-cols-2 gap-3 @md:grid-cols-3 @2xl:grid-cols-4">
                  {speakers.map((p) =>
                    p.key === editing ? null : (
                      <button key={p.key} type="button" data-speaker="" onClick={() => setEditing(p.key)} aria-label={`Edit ${p.name || "speaker"}`} className="group relative overflow-hidden rounded-2xl bg-paper p-3 text-center transition hover:ring-2 hover:ring-brand-300">
                        <SpeakerPhoto photo={p.photo} name={p.name} size="h-20 w-20 text-xl" />
                        <b className="mt-2 block truncate text-sm text-forest-900">
                          {p.name || "No name yet"}
                        </b>
                        <span className="block truncate text-xs text-ink-500">
                          {p.role || "Add a role"}
                        </span>
                        <span className="absolute right-2 top-2 grid h-7 w-7 place-items-center rounded-full bg-white text-xs text-ink-500 opacity-0 shadow-sm transition group-hover:opacity-100">
                          <i className="fa-regular fa-pen" />
                        </span>
                      </button>
                    ),
                  )}
                  <button type="button" data-add-speaker="" onClick={addSpeaker} className="flex min-h-[148px] flex-col items-center justify-center rounded-2xl border-2 border-dashed border-forest-900/15 p-3 text-sm font-semibold text-forest-900 transition hover:border-brand-400 hover:bg-brand-50/50">
                    <span className="grid h-12 w-12 place-items-center rounded-full bg-forest-900 text-gold-400">
                      <i className="fa-regular fa-plus" />
                    </span>
                    <span className="mt-2">
                      Add speaker
                    </span>
                  </button>
                </div>
                {speakers.map((p) =>
                  p.key !== editing ? null : (
                    <div key={p.key} data-speaker-editor="" className="mt-4 rounded-2xl bg-paper p-4 sm:p-5">
                      <div className="flex flex-col gap-5 @lg:flex-row">
                        <div className="flex shrink-0 flex-col items-center gap-2">
                          <SpeakerPhoto photo={p.photo} name={p.name} size="h-24 w-24 text-2xl" />
                          <label className="cursor-pointer rounded-full bg-white px-3 py-1.5 text-xs font-semibold text-forest-900 ring-1 ring-forest-900/10 hover:ring-forest-900/30">
                            {uploading === String(p.key) ? (
                              <>
                                <i className="fa-regular fa-rotate fa-spin mr-1" />
                                Uploading…
                              </>
                            ) : p.photo ? "Change photo" : "Add photo"}
                            <input type="file" accept={ACCEPTED_IMAGES} className="sr-only" disabled={uploading !== null} onChange={async (e) => {
                              const ref = await uploadPicture(String(p.key), "speaker", e.currentTarget);
                              if (ref) changeSpeaker(p.key, { photo: ref });
                            }} />
                          </label>
                          {p.photo && (
                            <button type="button" onClick={() => changeSpeaker(p.key, { photo: null })} className="text-xs font-medium text-ink-500 hover:text-forest-900">
                              Remove photo
                            </button>
                          )}
                        </div>
                        <div className="grid min-w-0 flex-1 gap-4 @xl:grid-cols-2">
                          <div>
                            <label htmlFor={`spk-name-${p.key}`} className="mb-1 block text-xs font-medium text-ink-500">
                              Name
                            </label>
                            <input id={`spk-name-${p.key}`} value={p.name} maxLength={80} autoFocus onChange={(e) => changeSpeaker(p.key, { name: e.target.value })} placeholder="e.g. Ngozi Eze" className="h-11 w-full rounded-lg border border-ink-100 bg-white px-3 text-sm font-medium text-forest-900 outline-none focus:border-brand-500" />
                          </div>
                          <div>
                            <label htmlFor={`spk-role-${p.key}`} className="mb-1 block text-xs font-medium text-ink-500">
                              Role
                            </label>
                            <input id={`spk-role-${p.key}`} value={p.role} maxLength={120} onChange={(e) => changeSpeaker(p.key, { role: e.target.value })} placeholder="e.g. VP Product, Paystack" className="h-11 w-full rounded-lg border border-ink-100 bg-white px-3 text-sm text-forest-900 outline-none focus:border-brand-500" />
                          </div>
                          <div className="@xl:col-span-2">
                            <label htmlFor={`spk-bio-${p.key}`} className="mb-1 block text-xs font-medium text-ink-500">
                              Short bio <span className="font-normal">(optional)</span>
                            </label>
                            <textarea id={`spk-bio-${p.key}`} value={p.bio} maxLength={1000} rows={3} onChange={(e) => changeSpeaker(p.key, { bio: e.target.value })} placeholder="Two or three lines guests will see on your event page." className="w-full resize-y rounded-lg border border-ink-100 bg-white px-3 py-2 text-sm text-forest-900 outline-none focus:border-brand-500" />
                          </div>
                        </div>
                      </div>
                      {uploadProblem?.where === String(p.key) && (
                        <div className="mt-3">
                          <FormAlert>{uploadProblem.message}</FormAlert>
                        </div>
                      )}
                      <div className="mt-4 flex items-center justify-between gap-3">
                        <button type="button" onClick={() => removeSpeaker(p.key)} className="inline-flex items-center gap-2 text-sm font-medium text-ink-500 hover:text-red-600">
                          <i className="fa-regular fa-trash-can" />
                          Remove speaker
                        </button>
                        <button type="button" onClick={() => setEditing(null)} className="rounded-full bg-forest-900 px-5 py-2 text-sm font-semibold text-white hover:bg-forest-800">
                          Done
                        </button>
                      </div>
                    </div>
                  ),
                )}
              </section>
              {/* 7. Media */}
              <section id="s-media" data-section="" className="@container scroll-mt-28 rounded-[28px] bg-white p-6 ring-1 ring-forest-900/10 sm:p-8">
                <h2 className="text-xl font-bold text-forest-900">
                  Cover &amp; photos
                </h2>
                <p className="text-sm text-ink-500">
                  We resize your cover for each platform automatically (2160×1080 for Eventbrite, square for Luma).
                </p>
                <div className="relative mt-6 h-56 overflow-hidden rounded-2xl sm:h-72">
                  <Image data-cover="" src={coverImage(cover)} alt="Event cover" width={1600} height={800} className="h-full w-full object-cover" sizes="(min-width: 1280px) 760px, 100vw" />
                  <div className="absolute inset-0 bg-gradient-to-t from-forest-950/60 to-transparent" />
                  <div className="absolute bottom-4 left-4 right-4 flex flex-wrap items-center justify-between gap-2">
                    <span className="rounded-full bg-white/90 px-3 py-1 text-xs font-semibold text-forest-900">
                      Cover image
                    </span>
                    <label className="cursor-pointer rounded-full bg-white px-4 py-2 text-sm font-semibold text-forest-900 hover:bg-gold-300 has-[:disabled]:cursor-wait">
                      {uploading === "cover" ? (
                        <>
                          <i className="fa-regular fa-rotate fa-spin mr-1.5" />
                          Uploading…
                        </>
                      ) : (
                        <>
                          <i className="fa-regular fa-arrows-rotate mr-1.5" />
                          Replace
                        </>
                      )}
                      <input type="file" data-cover-upload="" accept={ACCEPTED_IMAGES} disabled={uploading !== null} className="sr-only" onChange={(e) => void replaceCover(e.currentTarget)} />
                    </label>
                  </div>
                </div>
                {uploadProblem?.where === "cover" ? (
                  <div className="mt-3">
                    <FormAlert>{uploadProblem.message}</FormAlert>
                  </div>
                ) : (
                  <p className="mt-2 text-xs text-ink-500">
                    JPEG, PNG or WebP, at least 800 × 400 px, up to 10 MB. Wide pictures (2:1) look best.
                  </p>
                )}
                <p className="mt-5 text-sm font-medium text-forest-900">
                  Or pick from our library
                </p>
                <div className="mt-2 grid grid-cols-4 gap-2 sm:grid-cols-6">
                  {PICKER.map((key, i) => (
                    <button key={key} type="button" data-cover-pick={key} onClick={() => { setCover(`library:${key}`); bump(); }} className={`aspect-square overflow-hidden rounded-xl ring-2 ${cover === `library:${key}` ? "ring-brand-500" : "ring-transparent"}${i > 0 ? " hover:ring-brand-300" : ""}`}>
                      <Image src={COVER_LIBRARY[key]!} alt="" className="h-full w-full object-cover" sizes="100vw" />
                    </button>
                  ))}
                </div>
              </section>
              {/* 8. Registration form */}
              <section id="s-form" data-section="" className="@container scroll-mt-28 rounded-[28px] bg-white p-6 ring-1 ring-forest-900/10 sm:p-8">
                <h2 className="text-xl font-bold text-forest-900">
                  Registration form
                </h2>
                <p className="text-sm text-ink-500">
                  What you ask guests on your page. Answers from other platforms are mapped where possible.
                </p>
                <ul className="mt-6 space-y-2">
                  <li className="flex items-center gap-3 rounded-xl bg-paper px-4 py-3 text-sm">
                    <i className="fa-regular fa-lock text-ink-300" />
                    <span className="flex-1 font-medium text-forest-900">
                      Full name
                    </span>
                    <span className="text-xs text-ink-500">
                      Always required
                    </span>
                  </li>
                  <li className="flex items-center gap-3 rounded-xl bg-paper px-4 py-3 text-sm">
                    <i className="fa-regular fa-lock text-ink-300" />
                    <span className="flex-1 font-medium text-forest-900">
                      Email
                    </span>
                    <span className="text-xs text-ink-500">
                      Always required
                    </span>
                  </li>
                  <li>
                    <Toggle initial={initial?.registrationForm.phone ?? true} data-toggle="" data-field="phone" className="group flex w-full items-center gap-3 rounded-xl border border-ink-100 px-4 py-3 text-left text-sm transition aria-pressed:border-brand-500">
                      <i className="fa-regular fa-phone text-ink-500" />
                      <span className="flex-1 font-medium text-forest-900">
                        Phone number
                      </span>
                      <span className="relative h-6 w-11 rounded-full bg-ink-100 transition group-aria-pressed:bg-brand-500">
                        <span className="absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition group-aria-pressed:translate-x-5" />
                      </span>
                    </Toggle>
                  </li>
                  <li>
                    <Toggle initial={initial?.registrationForm.company ?? true} data-toggle="" data-field="company" className="group flex w-full items-center gap-3 rounded-xl border border-ink-100 px-4 py-3 text-left text-sm transition aria-pressed:border-brand-500">
                      <i className="fa-regular fa-building text-ink-500" />
                      <span className="flex-1 font-medium text-forest-900">
                        Company &amp; job title
                      </span>
                      <span className="relative h-6 w-11 rounded-full bg-ink-100 transition group-aria-pressed:bg-brand-500">
                        <span className="absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition group-aria-pressed:translate-x-5" />
                      </span>
                    </Toggle>
                  </li>
                  <li className="flex items-center gap-3 rounded-xl border border-dashed border-brand-300 bg-brand-50/50 px-4 py-3 text-sm">
                    <i className="fa-regular fa-message-question text-brand-600" />
                    <span className="flex-1 font-medium text-forest-900">
                      “What do you hope to get out of the summit?”
                    </span>
                    <span className="rounded-full bg-white px-2 py-0.5 text-xs text-ink-500">
                      Custom · optional
                    </span>
                  </li>
                </ul>
                <button type="button" className="mt-3 inline-flex items-center gap-2 text-sm font-semibold text-brand-600 hover:text-brand-700">
                  <i className="fa-regular fa-plus" />
                  Add a question
                </button>
              </section>
              {/* 9. Publish & sync */}
              <section id="s-publish" data-section="" className="@container scroll-mt-28 overflow-hidden rounded-[28px] bg-forest-900 p-6 text-white sm:p-8">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="text-xl font-bold">
                      Publish &amp; sync
                    </h2>
                    <p className="text-sm text-white/60">
                      Choose where this event goes. The extension does the typing.
                    </p>
                  </div>
                  <span className="flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5 text-xs font-medium">
                    <span className="iv-ping relative h-2 w-2 rounded-full bg-brand-300" />
                    Extension connected
                  </span>
                </div>
                <ul className="mt-6 space-y-2.5">
                  <li className="flex items-center gap-3 rounded-2xl bg-white/[.07] p-3.5 ring-1 ring-white/10">
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand-500">
                      <i className="fa-regular fa-globe" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <b className="block text-sm">
                        Your registration page
                      </b>
                      <span className="block truncate text-xs text-white/55">
                        {workspace?.slug ?? "your-workspace"}.iventis.co/
                        {/* Published events keep their address; drafts follow the title. */}
                        <span data-preview="slug">{isPublished ? initial!.slug : snap.slug}</span>
                      </span>
                    </span>
                    <span className="text-xs font-semibold text-brand-300">
                      Always on
                    </span>
                  </li>
                  <li>
                    <label className="flex cursor-pointer items-center gap-3 rounded-2xl bg-white/[.07] p-3.5 ring-1 ring-white/10 transition has-[:checked]:ring-brand-400">
                      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#F05537] text-xs font-bold">
                        eb
                      </span>
                      <span className="min-w-0 flex-1">
                        <b className="block text-sm">
                          Eventbrite
                        </b>
                        <span className="text-xs text-white/55">
                          All required fields mapped
                        </span>
                      </span>
                      <input type="checkbox" name="platform" value="eventbrite" defaultChecked={initial ? initial.platforms.includes("eventbrite") : true} className="h-5 w-5 accent-brand-500" />
                    </label>
                  </li>
                  <li>
                    <label className="flex cursor-pointer items-center gap-3 rounded-2xl bg-white/[.07] p-3.5 ring-1 ring-white/10 transition has-[:checked]:ring-brand-400">
                      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-forest-950 text-xs font-bold ring-1 ring-white/20">
                        lu
                      </span>
                      <span className="min-w-0 flex-1">
                        <b className="block text-sm">
                          Luma
                        </b>
                        <span className="text-xs text-white/55">
                          All required fields mapped
                        </span>
                      </span>
                      <input type="checkbox" name="platform" value="luma" defaultChecked={initial ? initial.platforms.includes("luma") : true} className="h-5 w-5 accent-brand-500" />
                    </label>
                  </li>
                  <li>
                    <label className="flex cursor-pointer flex-wrap items-center gap-3 rounded-2xl bg-white/[.07] p-3.5 ring-1 ring-white/10 transition has-[:checked]:ring-brand-400">
                      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#ED1C40]">
                        <i className="fa-brands fa-meetup" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <b className="block text-sm">
                          Meetup
                        </b>
                        <span className="text-xs text-gold-300">
                          <i className="fa-regular fa-triangle-exclamation mr-1" />
                          Pick which group to post in
                        </span>
                      </span>
                      <select aria-label="Meetup group" className="h-9 rounded-lg bg-white/10 px-2 text-xs text-white outline-none ring-1 ring-white/20">
                        <option className="text-forest-900">
                          Choose group
                        </option>
                        <option className="text-forest-900">
                          Lagos Product People
                        </option>
                        <option className="text-forest-900">
                          Founders Lagos
                        </option>
                      </select>
                      <input type="checkbox" name="platform" value="meetup" defaultChecked={initial ? initial.platforms.includes("meetup") : false} className="h-5 w-5 accent-brand-500" />
                    </label>
                  </li>
                  <li>
                    <label className="flex cursor-pointer items-center gap-3 rounded-2xl bg-white/[.07] p-3.5 ring-1 ring-white/10 transition has-[:checked]:ring-brand-400">
                      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#0A66C2]">
                        <i className="fa-brands fa-linkedin-in" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <b className="block text-sm">
                          LinkedIn Events
                        </b>
                        <span className="text-xs text-white/55">
                          Posts from your company page
                        </span>
                      </span>
                      <input type="checkbox" name="platform" value="linkedin" defaultChecked={initial ? initial.platforms.includes("linkedin") : false} className="h-5 w-5 accent-brand-500" />
                    </label>
                  </li>
                </ul>
                <p className="mt-5 flex items-start gap-2 text-xs text-white/55">
                  <i className="fa-regular fa-shield-check mt-0.5 text-brand-300" />
                  You&apos;ll review each listing in its own tab before it goes live. Registrations from every platform come back to this event.
                </p>
              </section>
            </div>
            {/* ============ <LivePreview /> (xl only) ============ */}
            <aside className="hidden xl:sticky xl:top-24 xl:block xl:self-start">
              <p className="mb-3 text-xs font-bold uppercase tracking-widest text-ink-500">
                Live preview
              </p>
              <div className="overflow-hidden rounded-[28px] bg-white shadow-lift ring-1 ring-forest-900/10">
                <div className="relative h-52">
                  <Image data-cover="" src={coverImage(cover)} alt="" width={680} height={416} className="h-full w-full object-cover" sizes="340px" />
                  <div className="absolute inset-0 bg-gradient-to-t from-forest-950/90 via-forest-950/20 to-transparent" />
                  <span className="absolute left-4 top-4 rounded-full bg-gold-400 px-3 py-1 text-xs font-bold uppercase text-forest-950" data-preview="datechip">{snap.datechip}</span>
                  <div className="absolute inset-x-4 bottom-4 text-white">
                    <p className="font-display text-2xl font-bold leading-tight" data-preview="title" data-fallback="Your event title">{snap.title || "Your event title"}</p>
                  </div>
                </div>
                <div className="p-5">
                  <p className="flex items-center gap-2 text-sm text-ink-500">
                    <i className="fa-regular fa-calendar w-4 text-brand-500" />
                    <span data-preview="when" data-fallback="Pick a date">{snap.when || "Pick a date"}</span>
                  </p>
                  <p className="mt-1.5 flex items-center gap-2 text-sm text-ink-500">
                    <i className="fa-regular fa-location-dot w-4 text-brand-500" />
                    <span data-preview="venue" data-fallback="Add a venue">{snap.venue || "Add a venue"}</span>
                  </p>
                  <p className="mt-4 line-clamp-3 text-sm leading-relaxed text-ink-700" data-preview="summary" data-fallback="Your summary will appear here.">{summary.trim() || "Your summary will appear here."}</p>
                  <div className="mt-5 flex items-center justify-between border-t border-dashed border-ink-100 pt-4">
                    <span>
                      <span className="block text-xs text-ink-500">
                        From
                      </span>
                      <b className="font-display text-xl text-forest-900" data-preview="price">{snap.price}</b>
                    </span>
                    <span className="rounded-full bg-forest-900 px-4 py-2 text-xs font-bold text-white">
                      Register
                    </span>
                  </div>
                </div>
              </div>
              <div className="mt-4 rounded-2xl bg-white p-4 ring-1 ring-forest-900/10">
                <p className="text-xs font-bold uppercase tracking-widest text-ink-500">
                  Ready for
                </p>
                <ul className="mt-3 space-y-2 text-sm">
                  <li className="flex items-center justify-between">
                    <span className="text-forest-900">
                      Your page
                    </span>
                    <span data-ready="" className={`text-xs font-semibold ${snap.basicsReady ? "text-brand-600" : "text-ink-500"}`}>{snap.basicsReady ? "Ready" : "Needs basics"}</span>
                  </li>
                  <li className="flex items-center justify-between">
                    <span className="text-forest-900">
                      Eventbrite
                    </span>
                    <span data-ready="" className={`text-xs font-semibold ${snap.basicsReady ? "text-brand-600" : "text-ink-500"}`}>{snap.basicsReady ? "Ready" : "Needs basics"}</span>
                  </li>
                  <li className="flex items-center justify-between">
                    <span className="text-forest-900">
                      Luma
                    </span>
                    <span data-ready="" className={`text-xs font-semibold ${snap.basicsReady ? "text-brand-600" : "text-ink-500"}`}>{snap.basicsReady ? "Ready" : "Needs basics"}</span>
                  </li>
                </ul>
              </div>
            </aside>
          </div>
        </div>
        {/* ============ <PublishBar /> ============ */}
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-forest-900/10 bg-white/95 backdrop-blur lg:left-[272px]">
          <div className="mx-auto flex max-w-[1320px] items-center gap-4 px-4 py-3.5 sm:px-6 lg:px-8">
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between text-sm">
                <b className="text-forest-900">
                  Listing{" "}
                  <span data-completion="">{snap.pct}</span>
                  % ready
                </b>
                <span className="hidden text-ink-500 sm:inline" data-completion-note="">{snap.note}</span>
              </div>
              <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-paper">
                <div data-completion-bar="" className="h-full rounded-full bg-gradient-to-r from-brand-500 to-gold-400 transition-all duration-500" style={{ width: snap.pct + "%" }} />
              </div>
            </div>
            {!isPublished && (
              <button type="button" onClick={saveDraft} className="hidden rounded-full px-5 py-3 text-sm font-semibold text-forest-900 ring-1 ring-forest-900/15 transition hover:ring-forest-900/40 sm:block">
                Save draft
              </button>
            )}
            <button type="submit" disabled={publishing} className="inline-flex items-center gap-2 rounded-full bg-gold-400 px-5 py-3 text-sm font-semibold text-forest-950 shadow-gold transition hover:bg-gold-300 sm:px-6">
              {publishing ? (
                <>
                  <i className="fa-regular fa-rotate fa-spin" />
                  {isPublished ? "Saving…" : "Publishing…"}
                </>
              ) : isPublished ? (
                <>
                  <i className="fa-regular fa-check" />
                  Save changes
                </>
              ) : (
                <>
                  <i className="fa-regular fa-rocket-launch" />
                  Publish &amp; sync
                </>
              )}
            </button>
          </div>
          {problem && (
            <div className="mx-auto max-w-[1320px] px-4 pb-3.5 sm:px-6 lg:px-8">
              <FormAlert>{problem}</FormAlert>
            </div>
          )}
        </div>
      </form>
  );
}

/** A speaker's photo, or their initials until one is uploaded. */
function SpeakerPhoto({ photo, name, size }: { photo: string | null; name: string; size: string }) {
  const url = refToUrl(photo);
  return url ? (
    <Image src={url} alt="" width={192} height={192} className={`mx-auto rounded-full object-cover ${size}`} sizes="96px" />
  ) : (
    <span aria-hidden="true" className={`mx-auto grid place-items-center rounded-full bg-forest-900 font-display font-bold text-gold-400 ${size}`}>
      {initialsOf(name)}
    </span>
  );
}

/** Why Write with Ivy couldn't write (allowance used, Ivy unavailable, offline). */
function IvyProblem({ message }: { message: string }) {
  return (
    <p className="mt-2 flex gap-2 rounded-xl bg-gold-100 px-3 py-2 text-xs text-forest-900">
      <i className="fa-regular fa-circle-exclamation mt-0.5 text-gold-700" />
      {message}
    </p>
  );
}
