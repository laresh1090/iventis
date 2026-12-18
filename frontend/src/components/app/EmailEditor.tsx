"use client";

/**
 * <EmailEditor /> drawer: one draft drives both the controls and the live preview.
 * Opened from any "Edit" button with the email's subject, headline and template.
 */
import Image from "next/image";
import { useRef, useState } from "react";
import festivalPhonesImg from "@/assets/images/festival-phones.jpg";
import keynoteScreenImg from "@/assets/images/keynote-screen.jpg";
import peopleP1Img from "@/assets/images/people/p1.jpg";
import peopleP4Img from "@/assets/images/people/p4.jpg";
import { Drawer, DrawerClose, DrawerScrim, useDrawer } from "@/components/ui/drawer";

// sample values used to render merge tags in the preview
const SAMPLE: Record<string, string> = { "{first_name}": "Amara", "{event_name}": "Lagos Product Summit 2026", "{ticket_type}": "VIP", "{event_date}": "Sat 28 Nov" };
const render = (text: string) => Object.entries(SAMPLE).reduce((t, [k, v]) => t.split(k).join(v), text);

type Block = "details" | "qr" | "button" | "speakers";

export function EmailEditor() {
  const { openId, payload } = useDrawer();
  const [subject, setSubject] = useState("See you tomorrow, {first_name} 👋");
  const [heading, setHeading] = useState("Tomorrow's the day");
  const [body, setBody] = useState("Hi {first_name}, we can't wait to see you at Lagos Product Summit tomorrow. Doors open at 8:30 AM. Bring the QR code below and you'll be straight in.");
  const [template, setTemplate] = useState("bold");
  const [accent, setAccent] = useState("#0E8F62");
  const [device, setDevice] = useState<"desktop" | "mobile">("desktop");
  const [blocks, setBlocks] = useState<Record<Block, boolean>>({ details: true, qr: true, button: true, speakers: false });
  const subjectRef = useRef<HTMLInputElement>(null);

  // load the clicked email into the editor each time it opens
  const [loaded, setLoaded] = useState(payload);
  if (openId === "email-editor" && payload !== loaded) {
    setLoaded(payload);
    if (payload.subject) setSubject(payload.subject);
    if (payload.heading) setHeading(payload.heading);
    if (payload.template) setTemplate(payload.template);
  }

  const toggleBlock = (k: Block) => setBlocks((b) => ({ ...b, [k]: !b[k] }));

  // merge-tag chips insert at the cursor of the subject line
  function insertToken(tok: string) {
    const el = subjectRef.current;
    const start = el?.selectionStart ?? subject.length;
    const end = el?.selectionEnd ?? start;
    setSubject(subject.slice(0, start) + tok + subject.slice(end));
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(start + tok.length, start + tok.length);
    });
  }

  return (
    <>
      <DrawerScrim className="fixed inset-0 z-[55] hidden bg-forest-950/50 backdrop-blur-sm" />
      <Drawer id="email-editor" aria-label="Edit email" className="fixed inset-y-0 right-0 z-[60] flex w-full max-w-6xl translate-x-full flex-col bg-paper shadow-2xl transition-transform duration-300 data-[open=true]:translate-x-0">
        <header className="flex items-center justify-between gap-3 border-b border-forest-900/10 bg-white px-5 py-4 sm:px-6">
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-wider text-ink-500">
              Edit email
            </p>
            <p className="truncate font-display text-lg font-bold text-forest-900" data-editor-title="">
              {heading || "Untitled email"}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button type="button" className="hidden rounded-full px-4 py-2.5 text-sm font-semibold text-forest-900 ring-1 ring-forest-900/15 hover:ring-forest-900/40 sm:block">
              <i className="fa-regular fa-paper-plane-top mr-1.5" />
              Send test
            </button>
            <DrawerClose className="rounded-full bg-forest-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-forest-800">
              Save
            </DrawerClose>
            <DrawerClose aria-label="Close editor" className="grid h-10 w-10 place-items-center rounded-full text-ink-500 hover:bg-paper">
              <i className="fa-regular fa-xmark text-lg" />
            </DrawerClose>
          </div>
        </header>
        <div className="grid min-h-0 flex-1 overflow-y-auto lg:grid-cols-[400px_1fr] lg:overflow-hidden">
          {/* controls */}
          <div className="space-y-7 border-forest-900/10 bg-white p-5 sm:p-6 lg:overflow-y-auto lg:border-r">
            <div>
              <label htmlFor="ed-subject" className="mb-1.5 block text-sm font-medium text-forest-900">
                Subject line
              </label>
              <input ref={subjectRef} id="ed-subject" data-ed="subject" value={subject} onChange={(e) => setSubject(e.target.value)} className="h-11 w-full rounded-xl border border-ink-100 px-3.5 text-sm text-forest-900 outline-none focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15" />
              <div className="mt-2 flex flex-wrap gap-1.5">
                <button type="button" data-token="{first_name}" onClick={() => insertToken("{first_name}")} className="rounded-md bg-brand-50 px-2 py-1 font-mono text-[11px] text-brand-700 hover:bg-brand-100">
                  &#123;first_name&#125;
                </button>
                <button type="button" data-token="{event_name}" onClick={() => insertToken("{event_name}")} className="rounded-md bg-brand-50 px-2 py-1 font-mono text-[11px] text-brand-700 hover:bg-brand-100">
                  &#123;event_name&#125;
                </button>
                <button type="button" data-token="{ticket_type}" onClick={() => insertToken("{ticket_type}")} className="rounded-md bg-brand-50 px-2 py-1 font-mono text-[11px] text-brand-700 hover:bg-brand-100">
                  &#123;ticket_type&#125;
                </button>
                <button type="button" data-token="{event_date}" onClick={() => insertToken("{event_date}")} className="rounded-md bg-brand-50 px-2 py-1 font-mono text-[11px] text-brand-700 hover:bg-brand-100">
                  &#123;event_date&#125;
                </button>
              </div>
            </div>
            <div>
              <p className="mb-2 text-sm font-medium text-forest-900">
                Template
              </p>
              <div data-single="" data-template-pick="" role="radiogroup" aria-label="Template" className="grid grid-cols-3 gap-2">
                <button type="button" role="radio" aria-checked={template === "bold"} onClick={() => setTemplate("bold")} data-value="bold" className="rounded-xl p-1.5 text-center ring-2 ring-transparent transition aria-checked:ring-brand-500">
                  <span className="block overflow-hidden rounded-lg bg-paper">
                    <Image src={festivalPhonesImg} alt="" className="h-10 w-full object-cover" sizes="100vw" />
                    <span className="block h-3 bg-forest-900" />
                    <span className="block space-y-1 p-1.5">
                      <span className="block h-1 rounded bg-ink-100" />
                      <span className="block h-1 w-2/3 rounded bg-ink-100" />
                    </span>
                  </span>
                  <span className="mt-1 block text-xs font-medium text-forest-900">
                    Bold
                  </span>
                </button>
                <button type="button" role="radio" aria-checked={template === "minimal"} onClick={() => setTemplate("minimal")} data-value="minimal" className="rounded-xl p-1.5 text-center ring-2 ring-transparent transition aria-checked:ring-brand-500">
                  <span className="block rounded-lg bg-paper p-1.5">
                    <span className="block h-2 w-2 rounded bg-brand-500" />
                    <span className="mt-1.5 block h-1.5 w-3/4 rounded bg-forest-900" />
                    <span className="mt-1.5 block space-y-1">
                      <span className="block h-1 rounded bg-ink-100" />
                      <span className="block h-1 rounded bg-ink-100" />
                      <span className="block h-1 w-1/2 rounded bg-ink-100" />
                    </span>
                  </span>
                  <span className="mt-1 block text-xs font-medium text-forest-900">
                    Minimal
                  </span>
                </button>
                <button type="button" role="radio" aria-checked={template === "ticket"} onClick={() => setTemplate("ticket")} data-value="ticket" className="rounded-xl p-1.5 text-center ring-2 ring-transparent transition aria-checked:ring-brand-500">
                  <span className="block rounded-lg bg-forest-900 p-1.5">
                    <span className="block rounded bg-paper p-1.5">
                      <span className="block h-1.5 w-2/3 rounded bg-forest-900" />
                      <span className="mt-1.5 block border-t border-dashed border-forest-900/30 pt-1.5">
                        <span className="ml-auto block h-3 w-3 rounded-sm bg-forest-900" />
                      </span>
                    </span>
                  </span>
                  <span className="mt-1 block text-xs font-medium text-forest-900">
                    Ticket
                  </span>
                </button>
              </div>
            </div>
            <fieldset>
              <legend className="mb-2 text-sm font-medium text-forest-900">
                Accent colour
              </legend>
              <div className="flex flex-wrap gap-2.5">
                <label className="cursor-pointer">
                  <input type="radio" name="accent" value="#0E8F62" data-accent="" checked={accent === "#0E8F62"} onChange={() => setAccent("#0E8F62")} className="peer sr-only" />
                  <span className="block h-9 w-9 rounded-full bg-[#0E8F62] ring-2 ring-transparent ring-offset-2 peer-checked:ring-forest-900" />
                </label>
                <label className="cursor-pointer">
                  <input type="radio" name="accent" value="#103C3B" data-accent="" checked={accent === "#103C3B"} onChange={() => setAccent("#103C3B")} className="peer sr-only" />
                  <span className="block h-9 w-9 rounded-full bg-[#103C3B] ring-2 ring-transparent ring-offset-2 peer-checked:ring-forest-900" />
                </label>
                <label className="cursor-pointer">
                  <input type="radio" name="accent" value="#E8B04B" data-accent="" checked={accent === "#E8B04B"} onChange={() => setAccent("#E8B04B")} className="peer sr-only" />
                  <span className="block h-9 w-9 rounded-full bg-[#E8B04B] ring-2 ring-transparent ring-offset-2 peer-checked:ring-forest-900" />
                </label>
                <label className="cursor-pointer">
                  <input type="radio" name="accent" value="#C2255C" data-accent="" checked={accent === "#C2255C"} onChange={() => setAccent("#C2255C")} className="peer sr-only" />
                  <span className="block h-9 w-9 rounded-full bg-[#C2255C] ring-2 ring-transparent ring-offset-2 peer-checked:ring-forest-900" />
                </label>
                <label className="cursor-pointer">
                  <input type="radio" name="accent" value="#1864AB" data-accent="" checked={accent === "#1864AB"} onChange={() => setAccent("#1864AB")} className="peer sr-only" />
                  <span className="block h-9 w-9 rounded-full bg-[#1864AB] ring-2 ring-transparent ring-offset-2 peer-checked:ring-forest-900" />
                </label>
              </div>
            </fieldset>
            <div>
              <label htmlFor="ed-heading" className="mb-1.5 block text-sm font-medium text-forest-900">
                Headline
              </label>
              <input id="ed-heading" data-ed="heading" value={heading} onChange={(e) => setHeading(e.target.value)} className="h-11 w-full rounded-xl border border-ink-100 px-3.5 text-sm text-forest-900 outline-none focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15" />
            </div>
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label htmlFor="ed-body" className="text-sm font-medium text-forest-900">
                  Message
                </label>
                <button type="button" className="inline-flex items-center gap-1.5 text-xs font-semibold text-forest-900">
                  <i className="fa-solid fa-sparkles text-gold-500" />
                  Rewrite with Ivy
                </button>
              </div>
              <textarea id="ed-body" data-ed="body" rows={4} className="w-full resize-y rounded-xl border border-ink-100 px-3.5 py-3 text-sm text-forest-900 outline-none focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15" value={body} onChange={(e) => setBody(e.target.value)} />
            </div>
            <div>
              <p className="mb-2 text-sm font-medium text-forest-900">
                Blocks
              </p>
              <div className="space-y-2">
                <button type="button" data-block="details" aria-pressed={blocks.details} onClick={() => toggleBlock("details")} className="group flex w-full items-center gap-3 rounded-xl border border-ink-100 px-3.5 py-2.5 text-left text-sm transition aria-pressed:border-brand-500">
                  <i className="fa-regular fa-calendar w-4 text-ink-500" />
                  <span className="flex-1 font-medium text-forest-900">
                    Event details
                  </span>
                  <span className="relative h-5 w-9 rounded-full bg-ink-100 transition group-aria-pressed:bg-brand-500">
                    <span className="absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-white shadow transition group-aria-pressed:translate-x-4" />
                  </span>
                </button>
                <button type="button" data-block="qr" aria-pressed={blocks.qr} onClick={() => toggleBlock("qr")} className="group flex w-full items-center gap-3 rounded-xl border border-ink-100 px-3.5 py-2.5 text-left text-sm transition aria-pressed:border-brand-500">
                  <i className="fa-regular fa-qrcode w-4 text-ink-500" />
                  <span className="flex-1 font-medium text-forest-900">
                    QR ticket
                  </span>
                  <span className="relative h-5 w-9 rounded-full bg-ink-100 transition group-aria-pressed:bg-brand-500">
                    <span className="absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-white shadow transition group-aria-pressed:translate-x-4" />
                  </span>
                </button>
                <button type="button" data-block="button" aria-pressed={blocks.button} onClick={() => toggleBlock("button")} className="group flex w-full items-center gap-3 rounded-xl border border-ink-100 px-3.5 py-2.5 text-left text-sm transition aria-pressed:border-brand-500">
                  <i className="fa-regular fa-hand-pointer w-4 text-ink-500" />
                  <span className="flex-1 font-medium text-forest-900">
                    Button: Get directions
                  </span>
                  <span className="relative h-5 w-9 rounded-full bg-ink-100 transition group-aria-pressed:bg-brand-500">
                    <span className="absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-white shadow transition group-aria-pressed:translate-x-4" />
                  </span>
                </button>
                <button type="button" data-block="speakers" aria-pressed={blocks.speakers} onClick={() => toggleBlock("speakers")} className="group flex w-full items-center gap-3 rounded-xl border border-ink-100 px-3.5 py-2.5 text-left text-sm transition aria-pressed:border-brand-500">
                  <i className="fa-regular fa-microphone-lines w-4 text-ink-500" />
                  <span className="flex-1 font-medium text-forest-900">
                    Speakers
                  </span>
                  <span className="relative h-5 w-9 rounded-full bg-ink-100 transition group-aria-pressed:bg-brand-500">
                    <span className="absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-white shadow transition group-aria-pressed:translate-x-4" />
                  </span>
                </button>
              </div>
            </div>
            <div className="rounded-2xl bg-paper p-4">
              <p className="text-sm font-medium text-forest-900">
                When it sends
              </p>
              <div className="mt-2 grid grid-cols-[80px_1fr] gap-2">
                <input type="number" defaultValue="1" min="0" aria-label="Amount" className="h-10 rounded-lg border border-ink-100 bg-white px-3 text-sm text-forest-900 outline-none focus:border-brand-500" />
                <select aria-label="Timing" className="h-10 rounded-lg border border-ink-100 bg-white px-3 text-sm text-forest-900 outline-none focus:border-brand-500">
                  <option>
                    day before the event
                  </option>
                  <option>
                    hours before the event
                  </option>
                  <option>
                    day after the event
                  </option>
                  <option>
                    after registration
                  </option>
                </select>
              </div>
              <select aria-label="Who receives it" className="mt-2 h-10 w-full rounded-lg border border-ink-100 bg-white px-3 text-sm text-forest-900 outline-none focus:border-brand-500">
                <option>
                  Everyone registered
                </option>
                <option>
                  Checked-in guests only
                </option>
                <option>
                  No-shows only
                </option>
                <option>
                  VIP ticket holders
                </option>
              </select>
            </div>
          </div>
          {/* preview */}
          <div className="flex min-h-[640px] flex-col bg-paper-200/60 p-4 sm:p-6 lg:min-h-0 lg:overflow-y-auto">
            <div className="flex items-center justify-between">
              <p className="text-xs font-bold uppercase tracking-widest text-ink-500">
                Preview · as Amara sees it
              </p>
              <div data-tabs="device" role="tablist" aria-label="Device" className="flex rounded-full bg-white p-1 ring-1 ring-forest-900/10">
                <button type="button" role="tab" aria-selected={device === "desktop"} onClick={() => setDevice("desktop")} data-device="desktop" aria-label="Desktop" className="grid h-8 w-8 place-items-center rounded-full text-ink-500 transition aria-selected:bg-forest-900 aria-selected:text-white">
                  <i className="fa-regular fa-desktop" />
                </button>
                <button type="button" role="tab" aria-selected={device === "mobile"} onClick={() => setDevice("mobile")} data-device="mobile" aria-label="Mobile" className="grid h-8 w-8 place-items-center rounded-full text-ink-500 transition aria-selected:bg-forest-900 aria-selected:text-white">
                  <i className="fa-regular fa-mobile" />
                </button>
              </div>
            </div>
            {/* inbox line */}
            <div data-email-frame="" className={`mx-auto mt-4 w-full ${device === "mobile" ? "max-w-[360px]" : "max-w-[600px]"} transition-all duration-300`}>
              <div className="rounded-t-2xl bg-white px-4 py-3 ring-1 ring-forest-900/10">
                <p className="text-xs text-ink-500">
                  From{" "}
                  <b className="text-forest-900">
                    Lagos Founders Meetup
                  </b>
                  {" "}&lt;hello@lagosfounders.com&gt;
                </p>
                <p className="mt-0.5 truncate text-sm font-semibold text-forest-900" data-out="subject">
                  {render(subject)}
                </p>
              </div>
              {/* email body: data-template switches layouts via group variants */}
              <div data-email-preview="" data-template={template} style={{ "--accent": accent }} className="group/e overflow-hidden rounded-b-2xl bg-white ring-1 ring-forest-900/10">
                {/* bold: photo hero */}
                <div className="relative hidden group-data-[template=bold]/e:block">
                  <Image src={keynoteScreenImg} alt="" className="h-48 w-full object-cover" sizes="100vw" />
                  <div className="bg-[var(--accent)] px-7 py-5 text-white">
                    <p className="font-display text-2xl font-bold leading-tight" data-out="heading">{render(heading)}</p>
                    <p className="mt-1 text-sm text-white/80">
                      Lagos Product Summit 2026
                    </p>
                  </div>
                </div>
                {/* minimal: letter head */}
                <div className="hidden px-7 pt-7 group-data-[template=minimal]/e:block">
                  <span className="grid h-10 w-10 place-items-center rounded-xl bg-[var(--accent)] font-display text-sm font-bold text-white">
                    LF
                  </span>
                  <p className="mt-5 font-display text-2xl font-bold leading-tight text-forest-900" data-out="heading">{render(heading)}</p>
                </div>
                {/* ticket: stub header */}
                <div className="hidden bg-forest-900 p-6 group-data-[template=ticket]/e:block">
                  <div className="iv-ticket rounded-2xl bg-paper" style={{ "--notch": "96px" }}>
                    <div className="h-24 p-5">
                      <p className="text-xs font-bold uppercase tracking-wider text-[var(--accent)]">
                        Admit one · VIP
                      </p>
                      <p className="mt-1 font-display text-xl font-bold text-forest-900" data-out="heading">{render(heading)}</p>
                    </div>
                    <div className="flex items-center justify-between border-t-2 border-dashed border-forest-900/15 p-5">
                      <div>
                        <p className="font-display font-bold text-forest-900">
                          Lagos Product Summit
                        </p>
                        <p className="text-xs text-ink-500">
                          Sat 28 Nov · Row B
                        </p>
                      </div>
                      <span className="grid h-16 w-16 place-items-center rounded-xl bg-white text-4xl text-forest-900 ring-1 ring-ink-100">
                        <i className="fa-regular fa-qrcode" />
                      </span>
                    </div>
                  </div>
                </div>
                <div className="space-y-5 px-7 py-6 text-[15px] leading-relaxed text-ink-700">
                  <p data-out="body">{render(body)}</p>
                  <div data-block-out="details" hidden={!blocks.details} className="rounded-2xl bg-paper p-4 text-sm">
                    <p className="flex items-center gap-2 text-forest-900">
                      <i className="fa-regular fa-calendar w-4 text-[var(--accent)]" />
                      Sat 28 Nov · 9:00 AM – 5:00 PM
                    </p>
                    <p className="mt-1.5 flex items-center gap-2 text-forest-900">
                      <i className="fa-regular fa-location-dot w-4 text-[var(--accent)]" />
                      Landmark Centre, Victoria Island
                    </p>
                    <p className="mt-1.5 flex items-center gap-2 text-forest-900">
                      <i className="fa-regular fa-car w-4 text-[var(--accent)]" />
                      Free parking at Gate 2
                    </p>
                  </div>
                  <div data-block-out="qr" hidden={!blocks.qr} className="flex items-center gap-4 rounded-2xl p-4 ring-1 ring-ink-100 group-data-[template=ticket]/e:hidden">
                    <span className="grid h-16 w-16 place-items-center rounded-xl bg-paper text-4xl text-forest-900">
                      <i className="fa-regular fa-qrcode" />
                    </span>
                    <span className="text-sm">
                      <b className="block text-forest-900">
                        Your ticket · VIP
                      </b>
                      Show this at the door
                    </span>
                  </div>
                  <div data-block-out="speakers" hidden={!blocks.speakers} className="flex items-center gap-3">
                    <Image src={peopleP1Img} alt="" className="h-10 w-10 rounded-full object-cover" sizes="40px" />
                    <Image src={peopleP4Img} alt="" className="-ml-5 h-10 w-10 rounded-full object-cover ring-2 ring-white" sizes="40px" />
                    <span className="text-sm">
                      With{" "}
                      <b className="text-forest-900">
                        Ngozi Eze
                      </b>
                      ,{" "}
                      <b className="text-forest-900">
                        Marco Bianchi
                      </b>
                      {" "}and 6 more
                    </span>
                  </div>
                  <p data-block-out="button" hidden={!blocks.button}>
                    <span className="inline-block rounded-full bg-[var(--accent)] px-6 py-3 text-sm font-bold text-white">
                      Get directions
                    </span>
                  </p>
                  <p className="text-sm">
                    See you soon,
                    <br />
                    <b className="text-forest-900">
                      Ngozi &amp; the Lagos Founders team
                    </b>
                  </p>
                </div>
                <div className="border-t border-ink-100 px-7 py-4 text-center text-[11px] text-ink-300">
                  You&apos;re receiving this because you registered for Lagos Product Summit 2026.{" "}
                  <u>
                    Unsubscribe
                  </u>
                </div>
              </div>
            </div>
          </div>
        </div>
      </Drawer>
    </>
  );
}
