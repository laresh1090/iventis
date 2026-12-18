"use client";

import Image from "next/image";
import { useEffect, useRef, useState, type FormEvent } from "react";
import hallCrowdImg from "@/assets/images/hall-crowd.jpg";
import { setChatOpen, toggleChat, useChat } from "./chat-store";

// Scripted replies for the UI demo. Swap getReply() for an API call later; rendering stays the same.
const REPLIES: { match: RegExp; text: string }[] = [
  { match: /extension|chrome|browser/i, text: "The Iventis extension works in Chrome, Edge and Brave. You stay signed in to your own Eventbrite, Luma or Meetup account, and the extension fills in the listing form for you: title, dates, venue, tickets, images and description. You review it before it goes live." },
  { match: /sync|eventbrite|luma|meetup|facebook|platform|list(ing)? /i, text: "Create your event once in Iventis, then publish it to Eventbrite, Luma, Meetup and others with the browser extension. Sign-ups from those platforms flow back into Iventis, so you have one guest list and one source of truth." },
  { match: /domain|subdomain|page|url|link/i, text: "Every event gets a registration page. Use a free iventis.co/e/your-event link, a subdomain like yourbrand.iventis.co, or connect your own domain such as events.yourbrand.com." },
  { match: /email|follow|reminder|template|newsletter/i, text: "Turn on a follow-up sequence: confirmation, reminders, day-of directions, thank-you and a feedback survey. Pick a template for each email and edit the text and design. Iventis sends them on schedule." },
  { match: /contact|audience|crm|guest|list/i, text: "Everyone who registers, on any platform, lands in your Contacts with the events they attended. Segment them and invite the right people to your next event." },
  { match: /price|pricing|cost|free|plan/i, text: "Starter is free for your first events. Organiser is $29/month and adds every platform, custom domains and full email sequences. Agency is $99/month for teams." },
  { match: /check.?in|qr|ticket|door/i, text: "Each guest gets a QR ticket by email. On the day, your team scans tickets with any phone using the Iventis check-in app, even with weak signal." },
  { match: /^(hi|hello|hey)\b|good (morning|afternoon|evening)/i, text: "Hi! I am Ivy, the Iventis assistant. Ask me about listing on event platforms, registration pages, email follow-ups or pricing." },
];
const FALLBACK = "I can help with platform sync, registration pages, email follow-ups, contacts and pricing. For anything else, the team is at hello@iventis.co.";
const getReply = (text: string) => REPLIES.find((r) => r.match.test(text))?.text ?? FALLBACK;

const CHIPS = ["How does Eventbrite sync work?", "Can I use my own domain?", "Email follow-up templates", "Pricing"];

type Msg = { id: number; who: "user" | "bot"; text: string };

function Avatar() {
  return (
    <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-forest-800 text-[11px] text-gold-400">
      <i className="fa-solid fa-sparkles" />
    </span>
  );
}

function BotBubble({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex items-end gap-2">
      <Avatar />
      <div className="max-w-[82%] rounded-2xl rounded-bl-md bg-white px-4 py-2.5 text-sm leading-relaxed text-ink-700 shadow-sm ring-1 ring-ink-100">{children}</div>
    </div>
  );
}

export function ChatWidget() {
  const { open, touched } = useChat();
  const [messages, setMessages] = useState<Msg[]>([]);
  const [typing, setTyping] = useState(false);
  const [value, setValue] = useState("");
  const logRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const nextId = useRef(0);

  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => inputRef.current?.focus(), 150);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setChatOpen(false);
    document.addEventListener("keydown", onKey);
    return () => {
      clearTimeout(t);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  useEffect(() => {
    const log = logRef.current;
    if (log) log.scrollTop = log.scrollHeight;
  }, [messages, typing]);

  function send(raw: string) {
    const text = raw.trim();
    if (!text) return;
    setMessages((m) => [...m, { id: nextId.current++, who: "user", text }]);
    setValue("");
    setTyping(true);
    setTimeout(() => {
      setTyping(false);
      setMessages((m) => [...m, { id: nextId.current++, who: "bot", text: getReply(text) }]);
    }, 800);
  }

  return (
    <div className="fixed bottom-5 right-5 z-[60] flex flex-col items-end gap-3 sm:bottom-7 sm:right-7">
      <section id="iv-chat-panel" data-open={String(open)} aria-hidden={!open} aria-label="Chat with Ivy" className="flex h-[min(600px,calc(100vh-120px))] w-[calc(100vw-40px)] flex-col overflow-hidden rounded-[28px] bg-paper shadow-poster ring-1 ring-forest-900/10 sm:w-[390px]">
        <div className="relative isolate overflow-hidden px-5 pb-6 pt-5 text-white">
          <Image src={hallCrowdImg} alt="" className="absolute inset-0 -z-20 h-full w-full object-cover" sizes="390px" />
          <div aria-hidden="true" className="absolute inset-0 -z-10 bg-gradient-to-br from-forest-950/95 via-forest-900/90 to-brand-700/80" />
          <div className="flex items-start justify-between">
            <div className="flex items-center gap-3">
              <span className="relative grid h-12 w-12 place-items-center rounded-full bg-gold-400 text-lg text-forest-950">
                <i className="fa-solid fa-sparkles" />
                <span className="absolute bottom-0 right-0 h-3 w-3 rounded-full bg-brand-300 ring-2 ring-forest-900" />
              </span>
              <div>
                <p className="font-display text-xl font-bold leading-tight">Ivy</p>
                <p className="text-xs text-white/65">Iventis assistant · replies instantly</p>
              </div>
            </div>
            <button type="button" data-chat-toggle="" onClick={toggleChat} aria-label="Close chat" className="grid h-9 w-9 place-items-center rounded-full bg-white/10 hover:bg-white/20">
              <i className="fa-regular fa-xmark" />
            </button>
          </div>
          <p className="mt-5 font-display text-2xl font-bold leading-tight">
            Planning an event?
            <br />
            <span className="text-gold-300">Ask me anything.</span>
          </p>
        </div>
        <div ref={logRef} data-chat-log="" className="iv-scroll flex-1 space-y-3 overflow-y-auto p-4" aria-live="polite">
          <BotBubble>Hi 👋 I&apos;m Ivy. I can show you how Iventis lists your event everywhere, runs registration and sends your follow-ups.</BotBubble>
          {messages.length === 0 && (
            <div data-chat-chips="" className="flex flex-wrap gap-2 pl-9">
              {CHIPS.map((c) => (
                <button key={c} type="button" data-chat-chip="" onClick={() => send(c)} className="rounded-full bg-white px-3 py-1.5 text-xs font-medium text-forest-900 ring-1 ring-forest-900/15 transition hover:bg-forest-900 hover:text-white">
                  {c}
                </button>
              ))}
            </div>
          )}
          {messages.map((m) =>
            m.who === "user" ? (
              <div key={m.id} className="flex justify-end">
                <div className="max-w-[80%] rounded-2xl rounded-br-md bg-brand-500 px-4 py-2.5 text-sm leading-relaxed text-white">{m.text}</div>
              </div>
            ) : (
              <BotBubble key={m.id}>{m.text}</BotBubble>
            ),
          )}
          {typing && (
            <div className="flex items-end gap-2">
              <Avatar />
              <div className="iv-typing flex gap-1 rounded-2xl rounded-bl-md bg-white px-4 py-3.5 shadow-sm ring-1 ring-ink-100">
                <span />
                <span />
                <span />
              </div>
            </div>
          )}
        </div>
        <form
          data-chat-form=""
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            send(value);
          }}
          className="m-3 mt-0 flex items-center gap-2 rounded-full bg-white p-1.5 ring-1 ring-forest-900/10 focus-within:ring-brand-500"
        >
          <label htmlFor="iv-chat-input" className="sr-only">Message</label>
          <input ref={inputRef} id="iv-chat-input" data-chat-input="" type="text" autoComplete="off" placeholder="Ask about Iventis…" value={value} onChange={(e) => setValue(e.target.value)} className="min-w-0 flex-1 bg-transparent px-3 text-sm text-forest-900 outline-none placeholder:text-ink-300" />
          <button type="submit" aria-label="Send" className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-forest-900 text-gold-400 transition hover:bg-forest-800">
            <i className="fa-solid fa-paper-plane-top" />
          </button>
        </form>
      </section>
      <button type="button" data-chat-toggle="" data-chat-launcher="" onClick={toggleChat} aria-expanded={open} aria-label="Chat with Ivy" className="group relative flex h-16 items-center gap-3 rounded-full bg-forest-900 pl-2 pr-2 text-white shadow-poster ring-1 ring-white/10 transition hover:-translate-y-0.5 aria-expanded:pr-2 sm:pr-6">
        <span className="grid h-12 w-12 place-items-center rounded-full bg-gold-400 text-lg text-forest-950">
          <i className="fa-solid fa-sparkles group-aria-expanded:hidden" />
          <i className="fa-regular fa-xmark hidden text-xl group-aria-expanded:block" />
        </span>
        <span className="hidden text-left text-sm leading-tight sm:block sm:group-aria-expanded:hidden">
          <b className="block">Ask Ivy</b>
          <span className="text-xs text-white/55">we reply instantly</span>
        </span>
        {!touched && (
          <span data-chat-badge="" className="absolute -right-1 -top-1 grid h-6 w-6 place-items-center rounded-full bg-brand-400 text-[11px] font-bold ring-2 ring-white">1</span>
        )}
      </button>
    </div>
  );
}
