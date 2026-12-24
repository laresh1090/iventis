"use client";

/**
 * Ask Ivy: the chat panel opened from the top bar (AppShell). Questions go to
 * POST /ivy/ask with the last few messages and, on an event page, the event's
 * id; answers show what Ivy looked at and offer cards. An "open" card is a
 * link; a "tag_people" card changes nothing until the organiser confirms it
 * (POST /ivy/act). The conversation lives in this tab only (sessionStorage).
 */
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import type { IvyAllowanceDto } from "@iventis/backend/schemas/insights";
import type { AskIvyResult, IvyActResult, IvyCard } from "@iventis/backend/schemas/ivy";
import { api, ApiError } from "@/lib/api";

type Message =
  | { id: string; role: "user"; text: string }
  | {
      id: string;
      role: "ivy";
      text: string;
      cards: IvyCard[];
      used: AskIvyResult["used"];
    }
  | { id: string; role: "problem"; text: string };

const STORE = "iv-ask-ivy";
const HISTORY = 10; // the API takes the last 10 messages

/** The event in the address bar, if the organiser is on one of its pages. */
function eventInView(): string | undefined {
  const m = /^\/events\/([^/?#]+)/.exec(window.location.pathname);
  return m && m[1] !== "new" ? decodeURIComponent(m[1]!) : undefined;
}

const SUGGEST_EVENT = ["How is this event doing?", "How many people will really come?", "Who should I invite to this one?", "When will people arrive at the door?"];
const SUGGEST_ANY = ["Which of my events needs attention?", "Which channel brings guests who actually come?", "How did my last event go?"];

const newId = () => Math.random().toString(36).slice(2, 10);

export function AskIvy() {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [allowance, setAllowance] = useState<{
    left: number;
    limit: number;
  } | null>(null);
  const [onEvent, setOnEvent] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);

  const restored = useRef(false);
  const [mounted, setMounted] = useState(false); // the panel exists from the first open on

  /** Opens the panel; the first time, brings back this tab's conversation. */
  function openPanel() {
    if (!restored.current) {
      restored.current = true;
      try {
        const saved = sessionStorage.getItem(STORE);
        if (saved) setMessages(JSON.parse(saved) as Message[]);
      } catch {
        /* an unreadable copy is simply forgotten */
      }
    }
    setOnEvent(eventInView() !== undefined);
    setMounted(true);
    requestAnimationFrame(() => setOpen(true)); // one frame closed first, so it slides in
  }

  // The conversation survives page changes and reloads in this tab.
  useEffect(() => {
    if (!restored.current) return; // don't overwrite the saved copy before it's read
    try {
      sessionStorage.setItem(STORE, JSON.stringify(messages));
    } catch {
      /* storage full or blocked: the chat still works */
    }
  }, [messages]);

  useEffect(() => {
    if (!open) return;
    input.current?.focus();
    api<IvyAllowanceDto>("/ivy/allowance").then(
      (a) => setAllowance({ left: a.left, limit: a.limit }),
      () => undefined,
    );
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  // Braces matter: Chrome's scrollIntoView now returns a promise, and a value returned
  // from an effect is called by React as its clean-up ("h is not a function").
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [messages, busy]);

  async function ask(question: string) {
    const q = question.trim();
    if (q.length < 2 || busy) return;
    const history = messages
      .filter((m): m is Extract<Message, { role: "user" | "ivy" }> => m.role !== "problem")
      .slice(-HISTORY)
      .map((m) => ({ role: m.role, text: m.text.slice(0, 2000) }));
    setMessages((ms) => [...ms, { id: newId(), role: "user", text: q }]);
    setDraft("");
    setBusy(true);
    try {
      const r = await api<AskIvyResult>("/ivy/ask", {
        method: "POST",
        body: { question: q, history, eventId: eventInView() },
      });
      setMessages((ms) => [
        ...ms,
        {
          id: newId(),
          role: "ivy",
          text: r.answer,
          cards: r.cards,
          used: r.used,
        },
      ]);
      setAllowance(r.allowance);
    } catch (err) {
      const text = err instanceof ApiError ? err.message : "Ivy couldn't answer just now. Please try again.";
      setMessages((ms) => [...ms, { id: newId(), role: "problem", text }]);
    } finally {
      setBusy(false);
      input.current?.focus();
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    void ask(draft);
  }

  const suggestions = onEvent ? SUGGEST_EVENT : SUGGEST_ANY;

  return (
    <>
      <button
        type="button"
        data-ask-ivy=""
        onClick={openPanel}
        className="hidden items-center gap-2 rounded-full bg-white px-4 py-2.5 text-sm font-semibold text-forest-900 ring-1 ring-forest-900/10 transition hover:ring-forest-900/30 sm:inline-flex"
      >
        <i className="fa-solid fa-sparkles text-gold-500" />
        Ask Ivy
      </button>
      <button type="button" aria-label="Ask Ivy" onClick={openPanel} className="grid h-10 w-10 place-items-center rounded-full text-forest-900 hover:bg-forest-900/5 sm:hidden">
        <i className="fa-solid fa-sparkles text-gold-500" />
      </button>

      {/* On <body>: the top bar's backdrop blur would otherwise trap a fixed panel inside it. */}
      {mounted &&
        createPortal(
          <>
            <div onClick={() => setOpen(false)} className={`fixed inset-0 z-[55] bg-forest-950/50 backdrop-blur-sm ${open ? "" : "hidden"}`} />
            <aside
              id="ask-ivy"
              aria-label="Ask Ivy"
              aria-hidden={!open}
              data-open={String(open)}
              className="fixed inset-y-0 right-0 z-[60] flex w-full max-w-md translate-x-full flex-col bg-white shadow-2xl transition-transform duration-300 data-[open=true]:translate-x-0"
            >
              <header className="flex items-center gap-3 border-b border-forest-900/10 px-5 py-4">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-gold-100 text-gold-700">
                  <i className="fa-solid fa-sparkles" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="font-display text-lg font-bold leading-tight text-forest-900">Ask Ivy</p>
                  <p className="truncate text-xs text-ink-500">Answers from your own events, worked out by Iventis.</p>
                </div>
                {messages.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setMessages([])}
                    disabled={busy}
                    className="rounded-full px-3 py-1.5 text-xs font-semibold text-ink-500 hover:bg-paper hover:text-forest-900 disabled:opacity-50"
                  >
                    New chat
                  </button>
                )}
                <button type="button" aria-label="Close" onClick={() => setOpen(false)} className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-paper text-forest-900 hover:bg-ink-100">
                  <i className="fa-regular fa-xmark" />
                </button>
              </header>

              <div className="iv-scroll flex-1 space-y-4 overflow-y-auto px-5 py-5" aria-live="polite">
                {messages.length === 0 && (
                  <div className="rounded-2xl bg-paper p-5">
                    <p className="font-display text-xl font-bold leading-tight text-forest-900">What would you like to know?</p>
                    <p className="mt-2 text-sm leading-relaxed text-ink-500">Ivy reads your events, guests and past turnout, then answers in plain words. It never changes anything until you click.</p>
                  </div>
                )}
                {messages.map((m) => (
                  <Bubble key={m.id} m={m} onNavigate={() => setOpen(false)} />
                ))}
                {busy && (
                  <div className="flex items-center gap-2 text-sm text-ink-500">
                    <i className="fa-solid fa-sparkles animate-pulse text-gold-500" />
                    Ivy is looking at your numbers…
                  </div>
                )}
                <div ref={end} />
              </div>

              <div className="border-t border-forest-900/10 px-5 pb-5 pt-3">
                {!busy && (
                  <div className="iv-scroll -mx-1 mb-3 flex gap-2 overflow-x-auto px-1 pb-1">
                    {suggestions.map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => void ask(s)}
                        className="shrink-0 rounded-full bg-paper px-3 py-1.5 text-xs font-semibold text-forest-900 ring-1 ring-forest-900/10 transition hover:ring-forest-900/30"
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                )}
                <form onSubmit={submit} className="flex items-end gap-2">
                  <label className="flex-1">
                    <span className="sr-only">Your question</span>
                    <textarea
                      ref={input}
                      rows={2}
                      maxLength={600}
                      value={draft}
                      onChange={(e) => setDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.shiftKey) {
                          e.preventDefault();
                          void ask(draft);
                        }
                      }}
                      placeholder={onEvent ? "Ask about this event…" : "Ask about your events…"}
                      className="block w-full resize-none rounded-2xl bg-paper px-4 py-3 text-sm text-forest-900 outline-none ring-1 ring-forest-900/10 placeholder:text-ink-300 focus:ring-2 focus:ring-gold-400"
                    />
                  </label>
                  <button
                    type="submit"
                    aria-label="Ask"
                    disabled={busy || draft.trim().length < 2}
                    className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-forest-900 text-gold-400 transition hover:bg-forest-800 disabled:opacity-40"
                  >
                    <i className="fa-solid fa-arrow-up" />
                  </button>
                </form>
                {allowance && (
                  <p className="mt-2 text-[11px] text-ink-500">
                    {allowance.left} of {allowance.limit} questions left this month · Written by AI from Iventis&rsquo; numbers
                  </p>
                )}
              </div>
            </aside>
          </>,
          document.body,
        )}
    </>
  );
}

function Bubble({ m, onNavigate }: { m: Message; onNavigate: () => void }) {
  if (m.role === "user") {
    return (
      <div className="flex justify-end">
        <p className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-forest-900 px-4 py-2.5 text-sm text-white">{m.text}</p>
      </div>
    );
  }
  if (m.role === "problem") {
    return (
      <p className="flex gap-2 rounded-2xl bg-gold-100 px-4 py-3 text-sm text-forest-900">
        <i className="fa-regular fa-circle-exclamation mt-0.5 text-gold-700" />
        <span>{m.text}</span>
      </p>
    );
  }
  return (
    <div className="max-w-[92%] space-y-2">
      <div className="rounded-2xl rounded-bl-md bg-paper px-4 py-3">
        <p className="whitespace-pre-wrap text-sm leading-relaxed text-forest-900">{m.text}</p>
        {m.used.length > 0 && (
          <p className="mt-2 text-[11px] text-ink-500">
            <i className="fa-regular fa-magnifying-glass-chart mr-1" />
            Looked at: {m.used.map((u) => u.label).join(" · ")}
          </p>
        )}
      </div>
      {m.cards.map((c, i) => (c.kind === "open" ? <OpenCard key={i} card={c} onNavigate={onNavigate} /> : <TagCard key={i} card={c} onNavigate={onNavigate} />))}
    </div>
  );
}

function OpenCard({ card, onNavigate }: { card: Extract<IvyCard, { kind: "open" }>; onNavigate: () => void }) {
  return (
    <Link href={card.href} onClick={onNavigate} className="flex items-center gap-3 rounded-2xl bg-white px-4 py-3 text-sm ring-1 ring-forest-900/10 transition hover:ring-forest-900/30">
      <i className="fa-regular fa-arrow-up-right-from-square text-gold-700" />
      <span className="min-w-0 flex-1">
        <span className="block font-semibold text-forest-900">{card.label}</span>
        {card.eventTitle && <span className="block truncate text-xs text-ink-500">{card.eventTitle}</span>}
      </span>
    </Link>
  );
}

/** Tags a radar group in Contacts: only on the organiser's click. */
function TagCard({ card, onNavigate }: { card: Extract<IvyCard, { kind: "tag_people" }>; onNavigate: () => void }) {
  const [state, setState] = useState<{
    step: "offer" | "working" | "done" | "failed";
    result?: IvyActResult;
    message?: string;
  }>({ step: "offer" });
  async function confirm() {
    setState({ step: "working" });
    try {
      const result = await api<IvyActResult>("/ivy/act", {
        method: "POST",
        body: {
          kind: "tag_people",
          eventId: card.eventId,
          group: card.group,
          tag: card.tag,
        },
      });
      setState({ step: "done", result });
    } catch (err) {
      setState({
        step: "failed",
        message: err instanceof ApiError ? err.message : "That didn't work. Please try again.",
      });
    }
  }
  return (
    <div className="rounded-2xl bg-white p-4 text-sm ring-1 ring-gold-300">
      <p className="flex items-center gap-2 font-semibold text-forest-900">
        <i className="fa-regular fa-tags text-gold-700" />
        {state.step === "done" ? `Tagged ${state.result!.updated} people "${state.result!.tag}"` : card.label}
      </p>
      <p className="mt-1 text-xs leading-relaxed text-ink-500">
        {state.step === "done" ? "They're in Contacts under that tag, ready for your invite." : `Your ${card.groupLabel} for ${card.eventTitle}. Nothing changes until you confirm.`}
      </p>
      {state.step === "failed" && <p className="mt-2 text-xs text-gold-700">{state.message}</p>}
      <div className="mt-3 flex items-center gap-2">
        {state.step === "done" ? (
          <Link href={state.result!.href} onClick={onNavigate} className="inline-flex items-center gap-2 rounded-full bg-forest-900 px-4 py-2 text-xs font-semibold text-white hover:bg-forest-800">
            Open in Contacts
            <i className="fa-regular fa-arrow-right text-gold-400" />
          </Link>
        ) : (
          <button
            type="button"
            onClick={() => void confirm()}
            disabled={state.step === "working"}
            className="inline-flex items-center gap-2 rounded-full bg-forest-900 px-4 py-2 text-xs font-semibold text-white hover:bg-forest-800 disabled:opacity-50"
          >
            <i className="fa-regular fa-check text-gold-400" />
            {state.step === "working" ? "Tagging…" : `Tag ${card.count} people`}
          </button>
        )}
      </div>
    </div>
  );
}
