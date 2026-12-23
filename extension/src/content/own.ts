/**
 * Put into the organiser's own page (their website's list of registrations,
 * a Google Sheet their form fills...) by the service worker (D-73). Two modes,
 * from "own:ready":
 *
 *   pick   teaching Iventis the list, once:
 *            1. "Click the list of people": hovering outlines the list under
 *               the pointer; the click is caught (the page doesn't see it)
 *            2. Iventis works out the rows and columns (engine/own-list.ts) and
 *               guesses which column is which (guessColumns); the card shows
 *               the guess with a preview, and the organiser changes what's wrong
 *            3. optional: "This list has more pages" → click its Next button
 *            4. "Bring them in": the people are read (every page), the page is
 *               saved in Iventis with what was learned, and the people join
 *               the event's guest list
 *          A Google Sheet has nothing to click (it's drawn on a canvas): its
 *          CSV is read straight away and the card starts at step 2.
 *   read   reading a page taught before ("Bring in again", or the organiser
 *          opened it): the same reader, a small card says what came in.
 *
 * Like every Iventis card on other sites: a closed shadow root, white, text
 * only ever put in as text. It reads; it never changes the organiser's page.
 */
import type { Find } from "@iventis/site-pack";
import { columnLabel, exactHeading, guessColumns, OWN_FIELD_LABELS, OWN_FIELDS, sheetCsvUrl, type OwnField, type OwnList } from "@iventis/site-pack/own-list";
import { parseCsv, rowsFromCsv, squeeze, toAttendees, type RawAttendee } from "@iventis/site-pack/attendees";
import { selectorFor, waitFor } from "../engine/dom.ts";
import { learnList, ownTableRule, type LearnedList } from "../engine/own-list.ts";
import { readRows, readTable } from "../engine/read.ts";
import { h, icon } from "../onpage/panel.ts";
import { PANEL_CSS } from "../onpage/panel-css.ts";
import { createToast } from "../onpage/toast.ts";
import { send, type OwnContext, type OwnSaved } from "../shared/messages.ts";
import { summaryLines } from "../shared/read-summary.ts";
import type { OwnRead, ReadSummary } from "../shared/state.ts";

declare global {
  interface Window {
    __iventisOwn?: boolean;
  }
}

const OWN_CSS = `${PANEL_CSS}
.card { width: 360px; }
.field { display: grid; grid-template-columns: 110px 1fr; align-items: center; gap: 8px; }
.field label { font-size: 12px; font-weight: 600; color: #2F4A50; }
select, input[type=text] { all: unset; box-sizing: border-box; width: 100%; height: 34px; line-height: 34px; padding: 0 10px; border-radius: 10px; font-size: 13px;
  background: #fff; color: #12302F; box-shadow: inset 0 0 0 1px #E2E9E7; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
select { cursor: pointer; padding-right: 26px; background-image: linear-gradient(45deg, transparent 50%, #5D7275 50%), linear-gradient(135deg, #5D7275 50%, transparent 50%);
  background-position: calc(100% - 15px) 15px, calc(100% - 10px) 15px; background-size: 5px 5px; background-repeat: no-repeat; }
select:focus-visible, input[type=text]:focus-visible { box-shadow: inset 0 0 0 2px #E8B04B; }
.fields { display: flex; flex-direction: column; gap: 6px; }
details summary { cursor: pointer; font-size: 12px; font-weight: 600; color: #0C3130; margin: 2px 0 6px; }
.preview { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 4px; background: #F7FAF9; border-radius: 12px; padding: 8px 10px; }
.preview li { font-size: 12px; color: #2F4A50; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.preview b { color: #12302F; }
.tick { display: flex; align-items: flex-start; gap: 8px; font-size: 13px; color: #2F4A50; cursor: pointer; }
.tick input { margin: 2px 0 0; accent-color: #0C3130; }
.actions { flex-wrap: nowrap; }
.actions .btn { white-space: nowrap; }
`;

/** Where the people are: a list on the page (table or repeated blocks), or a Google Sheet's CSV. */
type Found =
  | { kind: "table"; list: LearnedList; headings: string[]; values: string[][] }
  | { kind: "sheet"; csvUrl: string; csv: string; headings: string[]; values: string[][] };

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

// ---------------------------------------------------------------------------
// Reading a page taught before
// ---------------------------------------------------------------------------

/** The people on the page (or in the sheet) as taught. */
async function readTaught(reader: OwnList, onPage?: (page: number) => void): Promise<{ raws: RawAttendee[]; pages: number }> {
  if (reader.kind === "sheet") {
    const csv = await send<string>({ type: "own:sheet", csvUrl: reader.csvUrl });
    return { raws: rowsFromCsv(csv, { columns: reader.columns, answers: "rest", ignore: reader.ignore }), pages: 1 };
  }
  // The list may be drawn by a script after the page loads.
  const ready = await waitFor(() => (document.querySelector(reader.row) ? true : null), 15_000);
  if (!ready) throw new Error("Iventis couldn't find the list on this page. If the site asked you to sign in, sign in and try again. If the page has changed, teach Iventis the list again.");
  return readTable(document, reader, onPage);
}

async function runRead(read: OwnRead) {
  const toast = createToast({
    platformName: read.name,
    eventTitle: read.eventTitle,
    onOpenGuests: () => send({ type: "app:open", path: `/events/${read.eventId}#guests` }).catch(() => {}),
  });
  try {
    const { raws, pages } = await readTaught(read.reader, (page) => toast.set({ status: "reading", page }));
    const { attendees, skipped } = toAttendees(raws, {});
    toast.set({ status: "saving", people: attendees.length });
    const saved = await send<ReadSummary>({ type: "own:result", attendees, skipped: skipped.length, pages });
    toast.set({ status: "done", lines: summaryLines(saved, read.name), good: true }, read.via === "auto" ? 12_000 : undefined);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    toast.set({ status: "failed", message });
    send({ type: "own:failed", message }).catch(() => {});
  }
}

// ---------------------------------------------------------------------------
// Teaching a list
// ---------------------------------------------------------------------------

function runPick(ctx: Extract<NonNullable<OwnContext>, { mode: "pick" }>) {
  const host = document.createElement("div");
  host.id = "iventis-own-host";
  host.style.cssText = "all: initial; position: fixed; right: 16px; bottom: 16px; z-index: 2147483647;";
  const root = host.attachShadow({ mode: "closed" });
  const style = document.createElement("style");
  style.textContent = OWN_CSS;
  const container = h("div", { class: "wrap" });
  root.append(style, container);
  // The outline drawn over the list under the pointer (never catches clicks itself).
  const outline = document.createElement("div");
  outline.style.cssText =
    "all: initial; position: fixed; z-index: 2147483646; pointer-events: none; border: 2px solid #E8B04B; border-radius: 8px; background: rgba(232,176,75,.10); display: none;";
  document.documentElement.append(host, outline);

  const sheetUrl = sheetCsvUrl(location.href);
  let eventId = ctx.eventId ?? ctx.events[0]?.id ?? null;
  let eventTitle = ctx.eventTitle ?? ctx.events[0]?.title ?? "";
  let found: Found | null = null;
  let fields: Partial<Record<OwnField, number>> = {};
  let keepAnswers = true;
  let next: Find | undefined;
  let name = sheetUrl ? squeeze(document.title.replace(/\s*-\s*Google Sheets\s*$/i, "")) || "Google Sheet" : location.hostname.replace(/^www\./, "");
  type Step = "pick" | "next" | "loading" | "confirm" | "saving" | "done" | "error";
  let step: Step = sheetUrl ? "loading" : "pick";
  let message = "";
  let saved: OwnSaved | null = null;

  // --- Catching the click on the list (and on its Next button) ---------------
  const ours = (e: Event) => e.composedPath().includes(host);
  const picking = () => step === "pick" || step === "next";
  const onMove = (e: MouseEvent) => {
    if (!picking() || ours(e)) return void (outline.style.display = "none");
    const target = e.target as Element;
    const el = step === "pick" ? learnList(target)?.container : (target.closest("button, a, [role=button]") ?? target);
    if (!el) return void (outline.style.display = "none");
    const r = el.getBoundingClientRect();
    Object.assign(outline.style, { display: "block", left: `${r.left - 3}px`, top: `${r.top - 3}px`, width: `${r.width + 6}px`, height: `${r.height + 6}px` });
  };
  const swallow = (e: Event) => {
    if (!picking() || ours(e)) return;
    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();
  };
  const onClick = (e: MouseEvent) => {
    if (!picking() || ours(e)) return;
    swallow(e);
    const target = e.target as Element;
    if (step === "next") {
      next = { selector: selectorFor(target.closest("button, a, [role=button]") ?? target) };
      step = "confirm";
      outline.style.display = "none";
      return draw();
    }
    const list = learnList(target);
    if (!list || !list.values.length) {
      message = "That isn't a list Iventis can read. Click on one of the people in the list.";
      return draw();
    }
    message = "";
    found = { kind: "table", list, headings: list.headings, values: list.values };
    fields = guessColumns(found.headings, found.values);
    step = "confirm";
    outline.style.display = "none";
    draw();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape" && picking()) close();
  };
  document.addEventListener("mousemove", onMove, true);
  for (const type of ["mousedown", "mouseup", "pointerdown", "pointerup"]) document.addEventListener(type, swallow, true);
  document.addEventListener("click", onClick, true);
  document.addEventListener("keydown", onKey, true);

  function close() {
    for (const type of ["mousedown", "mouseup", "pointerdown", "pointerup"]) document.removeEventListener(type, swallow, true);
    document.removeEventListener("mousemove", onMove, true);
    document.removeEventListener("click", onClick, true);
    document.removeEventListener("keydown", onKey, true);
    host.remove();
    outline.remove();
    window.__iventisOwn = false;
    send({ type: "own:done" }).catch(() => {});
  }

  // --- Reading what was confirmed ------------------------------------------
  const columnCount = () => (found ? Math.max(found.headings.length, ...found.values.map((r) => r.length)) : 0);
  const answerColumns = () => {
    const used = new Set(Object.values(fields));
    return Array.from({ length: columnCount() }, (_, i) => i).filter((i) => !used.has(i) && (found!.kind === "table" || found!.headings[i]));
  };

  function reader(): OwnList {
    const f = found!;
    if (f.kind === "sheet") {
      const columns: Record<string, string> = {};
      for (const [field, i] of Object.entries(fields)) if (i !== undefined) columns[field] = exactHeading(f.headings[i]!);
      return { kind: "sheet", csvUrl: f.csvUrl, columns, ...(keepAnswers ? {} : { ignore: answerColumns().map((i) => exactHeading(f.headings[i]!)) }) };
    }
    const rule = ownTableRule(f.list, fields, keepAnswers ? answerColumns() : []);
    return next ? { ...rule, next } : rule;
  }

  async function people(r: OwnList): Promise<{ raws: RawAttendee[]; pages: number }> {
    if (r.kind === "sheet") return { raws: rowsFromCsv((found as Extract<Found, { kind: "sheet" }>).csv, { columns: r.columns, answers: "rest", ignore: r.ignore }), pages: 1 };
    if (r.next) return readTable(document, r);
    return { raws: readRows(document, r), pages: 1 };
  }

  async function bringIn() {
    if (!eventId) return;
    step = "saving";
    draw();
    try {
      const r = reader();
      const { raws } = await people(r);
      const { attendees, skipped } = toAttendees(raws, {});
      if (!attendees.length) throw new Error("None of the rows has an email address in the column you chose as Email.");
      saved = await send<OwnSaved>({ type: "own:save", eventId, eventTitle, name: name.trim() || location.hostname, url: location.href, reader: r, attendees, skipped: skipped.length });
      step = "done";
    } catch (err) {
      message = err instanceof Error ? err.message : String(err);
      step = "error";
    }
    draw();
  }

  // --- The card --------------------------------------------------------------
  function columnSelect(field: OwnField) {
    const f = found!;
    const select = h("select", {
      "aria-label": OWN_FIELD_LABELS[field],
      onchange: (e) => {
        const v = (e.target as HTMLSelectElement).value;
        // A column is used for one field: taking it here frees it elsewhere.
        for (const k of Object.keys(fields) as OwnField[]) if (String(fields[k]) === v) delete fields[k];
        if (v === "") delete fields[field];
        else fields[field] = Number(v);
        draw();
      },
    }) as HTMLSelectElement;
    select.append(h("option", { value: "" }, "Not in this list"));
    for (let i = 0; i < columnCount(); i++) {
      if (f.kind === "sheet" && !f.headings[i]) continue;
      const sample = f.values.find((r) => r[i])?.[i] ?? "";
      select.append(h("option", { value: String(i) }, cut(`${columnLabel(f.headings, i)}${sample && f.headings[i] ? ` · ${sample}` : sample ? `: ${sample}` : ""}`, 60)));
    }
    select.value = fields[field] === undefined ? "" : String(fields[field]);
    return h("div", { class: "field" }, h("label", {}, OWN_FIELD_LABELS[field]), select);
  }

  function preview() {
    const f = found!;
    const at = (row: string[], k: OwnField) => (fields[k] === undefined ? "" : squeeze(row[fields[k]!]));
    const items = f.values.slice(0, 3).map((row) => {
      const who = at(row, "name") || squeeze(`${at(row, "firstName")} ${at(row, "lastName")}`) || "No name";
      const email = at(row, "email");
      return h("li", {}, h("b", {}, who), email ? ` · ${email}` : " · no email");
    });
    return h("ul", { class: "preview", "aria-label": "The first people" }, ...items);
  }

  function header(chip: string) {
    return h("header", {},
      h("div", { class: "brand" }, h("span", { class: "mark" }, icon("ticket", 14)), h("span", { class: "word" }, "iventis"), h("span", { class: "chip" }, chip)),
      h("button", { class: "iconBtn", type: "button", "aria-label": "Close", onclick: () => close() }, icon("close", 14)),
    );
  }

  function eventChoice() {
    if (ctx.eventId || !ctx.events.length) return null;
    const select = h("select", {
      "aria-label": "Event",
      onchange: (e) => {
        eventId = (e.target as HTMLSelectElement).value;
        eventTitle = ctx.events.find((ev) => ev.id === eventId)?.title ?? "";
      },
    }) as HTMLSelectElement;
    for (const ev of ctx.events) select.append(h("option", { value: ev.id }, cut(ev.title, 60)));
    select.value = eventId ?? "";
    return h("div", { class: "field" }, h("label", {}, "Bring them into"), select);
  }

  function body(): HTMLElement {
    switch (step) {
      case "pick":
        return h("div", { class: "body" },
          h("p", { class: "lead" }, "Click the list of people on this page"),
          h("p", { class: "small" }, "The list where your registrations show. Iventis reads the names and emails in it; it never changes your page."),
          message ? h("div", { class: "notice warn" }, icon("alert"), h("p", {}, message)) : null,
          h("div", { class: "actions" }, h("button", { class: "btn ghost", type: "button", onclick: () => close() }, "Cancel")),
        );
      case "next":
        return h("div", { class: "body" },
          h("p", { class: "lead" }, "Click the list's Next page button"),
          h("p", { class: "small" }, "Iventis presses it to read every page of the list."),
          h("div", { class: "actions" }, h("button", { class: "btn ghost", type: "button", onclick: () => ((step = "confirm"), (outline.style.display = "none"), draw()) }, "Back")),
        );
      case "loading":
        return h("div", { class: "body" }, h("p", { class: "lead row" }, h("span", { class: "spinner" }), "Reading your sheet…"));
      case "saving":
        return h("div", { class: "body" }, h("p", { class: "lead row" }, h("span", { class: "spinner" }), next ? "Reading every page and bringing people in…" : "Bringing people into Iventis…"));
      case "error":
        return h("div", { class: "body" },
          h("div", { class: "notice warn" }, icon("alert"), h("div", {}, h("b", {}, "That didn't work"), h("p", {}, message))),
          h("div", { class: "actions" },
            found ? h("button", { class: "btn primary", type: "button", onclick: () => ((step = "confirm"), draw()) }, "Back to the columns") : null,
            h("button", { class: "btn ghost", type: "button", onclick: () => close() }, "Close"),
          ),
        );
      case "done": {
        const s = saved!;
        return h("div", { class: "body" },
          h("div", { class: "notice good" }, icon("check"), h("div", {},
            h("b", {}, "Brought into Iventis"),
            h("ul", { class: "lines" }, ...summaryLines(s.summary, s.source.name).map((l) => h("li", {}, l))),
          )),
          h("p", { class: "small" }, "Iventis remembers this list. New people come in when you open this page again, or press \u201CBring in again\u201D in the Iventis panel."),
          h("div", { class: "actions" },
            h("button", { class: "btn primary", type: "button", onclick: () => send({ type: "app:open", path: `/events/${eventId}#guests` }).catch(() => {}) }, icon("users", 14), "See them in Iventis"),
            h("button", { class: "btn ghost", type: "button", onclick: () => close() }, "Close"),
          ),
        );
      }
      case "confirm": {
        const f = found!;
        const ready = fields.email !== undefined && !!eventId;
        const extra = answerColumns().length;
        return h("div", { class: "body" },
          h("p", { class: "lead" }, `Found ${plural(f.values.length, "person", "people")}${f.kind === "table" && next ? " on this page" : ""}`),
          eventChoice(),
          h("p", { class: "small" }, "Check which column is which. Iventis guessed; change anything that's wrong."),
          h("div", { class: "fields" }, columnSelect("email"), columnSelect("name"), columnSelect("phone")),
          h("details", {}, h("summary", {}, "More columns"), h("div", { class: "fields" }, ...OWN_FIELDS.filter((k) => !["email", "name", "phone"].includes(k)).map(columnSelect))),
          fields.email === undefined ? h("div", { class: "notice warn" }, icon("alert"), h("p", {}, "Choose the column with their email: Iventis finds people by it.")) : preview(),
          extra
            ? h("label", { class: "tick" },
                h("input", { type: "checkbox", checked: keepAnswers, onchange: (e) => ((keepAnswers = (e.target as HTMLInputElement).checked), draw()) }),
                `Keep the other ${plural(extra, "column")} as their answers`,
              )
            : null,
          f.kind === "table"
            ? h("p", { class: "small" },
                next ? "Every page will be read. " : "",
                h("button", { class: "linkish", type: "button", onclick: () => ((step = "next"), draw()) }, next ? "Pick the Next button again" : "This list has more pages"),
              )
            : null,
          h("div", { class: "field" }, h("label", {}, "Call it"), h("input", { type: "text", value: name, "aria-label": "Name", oninput: (e) => (name = (e.target as HTMLInputElement).value) })),
          h("div", { class: "actions" },
            h("button", { class: "btn primary", type: "button", disabled: !ready, onclick: () => ready && bringIn() }, "Bring them in"),
            f.kind === "table" ? h("button", { class: "btn", type: "button", onclick: () => ((found = null), (next = undefined), (step = "pick"), draw()) }, "Pick again") : null,
            h("button", { class: "btn ghost", type: "button", onclick: () => close() }, "Cancel"),
          ),
        );
      }
    }
  }

  function draw() {
    const chip = eventTitle ? cut(eventTitle, 28) : "Your list";
    container.replaceChildren(h("div", { class: "card", role: "dialog", "aria-label": "Bring people into Iventis" }, header(chip), body()));
  }

  draw();

  // A Google Sheet: nothing to click, its CSV is read at once.
  if (sheetUrl) {
    send<string>({ type: "own:sheet", csvUrl: sheetUrl }).then(
      (csv) => {
        const [heads = [], ...rows] = parseCsv(csv);
        const headings = heads.map((x) => squeeze(x));
        if (!rows.length) throw new Error("This sheet has no rows under its headings yet.");
        found = { kind: "sheet", csvUrl: sheetUrl, csv, headings, values: rows };
        fields = guessColumns(headings, rows);
        step = "confirm";
        draw();
      },
    ).catch((err: unknown) => {
      message = err instanceof Error ? err.message : String(err);
      step = "error";
      draw();
    });
  }
}

async function start() {
  const ctx = await send<OwnContext>({ type: "own:ready" }).catch(() => null);
  if (!ctx) {
    window.__iventisOwn = false;
    return;
  }
  if (ctx.mode === "read") await runRead(ctx.read);
  else runPick(ctx);
}

// Put in again after a page load, or twice close together: run once.
if (!window.__iventisOwn) {
  window.__iventisOwn = true;
  start().catch((err) => console.warn("[iventis] own list:", err));
}
