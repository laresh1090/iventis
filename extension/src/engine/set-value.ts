/**
 * Putting a value into one control so the platform's page notices it.
 *
 * Platforms are mostly React (or similar) apps: they keep the form in their
 * own state and only update it from input/change events. Writing `el.value`
 * alone changes what's on screen but not their state, and the value vanishes
 * on the next step. So every write here:
 *   - uses the browser's own value setter (what typing does), then
 *   - fires "input" and "change" events that bubble, like a person typing.
 * Scripted dropdowns are opened and clicked with mouse events; rich-text
 * editors get "beforeinput" events, which is how ProseMirror, Draft.js and
 * Quill learn about typed text.
 *
 * Each function returns "ok" or the reason it couldn't (see CHECK_REASONS).
 */
import type { CheckReason } from "@iventis/site-pack";
import { clean, optionLabelOf, waitFor } from "./dom.ts";

export type SetResult = "ok" | CheckReason;

/** Case, accents and spacing ignored: "  Food &amp; Drink " ~ "food & drink". */
export const norm = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

function fire(el: Element, ...types: string[]) {
  const view = el.ownerDocument.defaultView!;
  for (const type of types) el.dispatchEvent(new view.Event(type, { bubbles: true }));
}

/** The browser's own setter for `value` (bypasses any wrapper a framework put on the element). */
function setNative(el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string) {
  const view = el.ownerDocument.defaultView!;
  const proto =
    el instanceof view.HTMLTextAreaElement
      ? view.HTMLTextAreaElement.prototype
      : el instanceof view.HTMLSelectElement
        ? view.HTMLSelectElement.prototype
        : view.HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
  if (setter) setter.call(el, value);
  else el.value = value;
}

/** Text boxes, text areas, date/time/number inputs. Does nothing when the value is already there. */
export function setText(el: Element, value: string): SetResult {
  if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) return "not-found";
  if (el.value === value) return "ok";
  el.focus();
  setNative(el, value);
  fire(el, "input", "change");
  el.blur();
  // Some inputs refuse values (a date box given text, maxlength...): report it instead of claiming success.
  return el.value === value || (el.maxLength > 0 && value.startsWith(el.value)) ? "ok" : "rejected";
}

/**
 * A box that turns each typed word into a chip (tags, keywords): each value
 * is typed and Enter pressed. A tag already shown near the box (the
 * platform's own suggestions, or an earlier fill) is not added again. Stops
 * when the box refuses one (often a limit, like Eventbrite's 10 tags) or is
 * disabled (often until a category is picked).
 */
export async function setTags(el: Element, values: string[]): Promise<SetResult> {
  if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) return "not-found";
  if (el.disabled) return "not-visible";
  const view = el.ownerDocument.defaultView!;
  let area: Element = el;
  for (let i = 0; i < 4 && area.parentElement; i++) area = area.parentElement;
  const shown = () =>
    new Set(
      [...area.querySelectorAll("*")]
        .filter((n) => n !== el && n.children.length === 0)
        .map((n) => norm(n.textContent ?? ""))
        .filter(Boolean),
    );
  for (const value of values.map((v) => v.trim()).filter(Boolean)) {
    if (shown().has(norm(value))) continue;
    el.focus();
    setNative(el, value);
    fire(el, "input");
    await new Promise((r) => setTimeout(r, 150));
    for (const type of ["keydown", "keypress", "keyup"]) {
      el.dispatchEvent(new view.KeyboardEvent(type, { key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true, cancelable: true }));
    }
    const added = await waitFor(() => (el.value === "" || shown().has(norm(value)) ? true : null), 1500);
    if (!added) {
      setNative(el, "");
      fire(el, "input");
      return "rejected";
    }
  }
  el.blur();
  return "ok";
}

/** A real <select>: by visible text (default) or by value. Exact match first, then one unambiguous partial match. */
/**
 * An upload box: gives it `file` as if the organiser had chosen it.
 *   - an <input type=file> (the box itself, or one inside it): its files are
 *     set through a DataTransfer (the only way a page script can), then
 *     input and change fire, which is what the platform listens to;
 *   - a drop zone without an input: dragenter, dragover and drop fire with
 *     the file in their dataTransfer.
 * The same file (name and size) is never given twice: uploading is not
 * idempotent on platforms (each change uploads again), so "Fill again" must
 * leave a box that already got it alone.
 */
export async function setFile(el: Element, file: File): Promise<SetResult> {
  const view = el.ownerDocument.defaultView!;
  if (typeof view.DataTransfer !== "function") return "error";
  const input = el instanceof view.HTMLInputElement && el.type === "file" ? el : el.querySelector<HTMLInputElement>("input[type=file]");
  const holder = (input ?? el) as HTMLElement;
  const mark = `${file.name}:${file.size}`;
  const current = input?.files?.[0];
  if (holder.dataset.iventisFile === mark || (current && current.name === file.name && current.size === file.size)) return "ok";
  const dt = new view.DataTransfer();
  dt.items.add(file);
  if (input) {
    if (input.disabled) return "not-visible";
    input.files = dt.files;
    fire(input, "input", "change");
  } else {
    for (const type of ["dragenter", "dragover", "drop"]) {
      const ev = new view.Event(type, { bubbles: true, cancelable: true });
      Object.defineProperty(ev, "dataTransfer", { value: dt });
      el.dispatchEvent(ev);
    }
  }
  holder.dataset.iventisFile = mark;
  return "ok";
}

export function setSelect(el: Element, value: string, by: "text" | "value" = "text", soleOption = false): SetResult {
  if (!(el instanceof HTMLSelectElement)) return "not-found";
  const options = Array.from(el.options).filter((o) => o.value !== "" && !o.disabled);
  let pick: HTMLOptionElement | undefined;
  if (soleOption && options.length === 1) pick = options[0];
  else if (by === "value") pick = options.find((o) => o.value === value);
  else {
    const wanted = norm(value);
    pick = options.find((o) => norm(o.text) === wanted);
    if (!pick) {
      const partial = options.filter((o) => norm(o.text).startsWith(wanted) || wanted.startsWith(norm(o.text)));
      if (partial.length === 1) pick = partial[0];
    }
  }
  if (!pick) return "unmapped-value";
  if (el.value === pick.value) return "ok";
  setNative(el, pick.value);
  fire(el, "input", "change");
  return "ok";
}

/** A radio group: the button whose value or option text matches. Clicked, as a person would. */
export function setRadio(el: Element, value: string, by: "text" | "value" = "text"): SetResult {
  if (!(el instanceof HTMLInputElement) || el.type !== "radio") return "not-found";
  const doc = el.ownerDocument;
  const group = el.name
    ? Array.from(doc.querySelectorAll<HTMLInputElement>(`input[type="radio"]`)).filter((r) => r.name === el.name && r.form === el.form)
    : [el];
  const wanted = norm(value);
  const pick =
    by === "value"
      ? group.find((r) => r.value === value)
      : (group.find((r) => norm(optionLabelOf(r)) === wanted) ?? group.find((r) => norm(r.value) === wanted));
  if (!pick) return "unmapped-value";
  if (!pick.checked) pick.click();
  return pick.checked ? "ok" : "rejected";
}

/** A checkbox: ticked for true / "yes" / any text, unticked for false. Clicked only when it must change. */
export function setCheckbox(el: Element, want: boolean): SetResult {
  if (!(el instanceof HTMLInputElement) || el.type !== "checkbox") return "not-found";
  if (el.checked !== want) el.click();
  return el.checked === want ? "ok" : "rejected";
}

/**
 * A button or tab to press. A toggle that already says it is on
 * (aria-checked, aria-pressed or aria-selected "true") is left alone: pressing
 * it again would turn it off in many toggle groups.
 */
export function press(el: Element): SetResult {
  const on = ["aria-checked", "aria-pressed", "aria-selected"].some((a) => el.getAttribute(a) === "true");
  if (!on) (el as HTMLElement).click();
  return "ok";
}

// ---------------------------------------------------------------------------
// Rich-text editors (contenteditable)
// ---------------------------------------------------------------------------

const editorText = (el: Element) => clean(el.textContent);

/** How long an editor gets to show typed text before the next way is tried. */
const SETTLE_MS = 1500;

/** How long an editor gets to notice the cursor moved before text is sent. */
const SELECTION_MS = 120;

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Types paragraphs into a rich-text editor. Tries, in order:
 *   1. beforeinput events (insertText per line, insertParagraph between): what
 *      ProseMirror/Tiptap, Lexical and Draft.js listen to, so their own document stays in step
 *   2. a paste event with the text (many editors handle paste themselves)
 *   3. writing <p> elements and firing "input" (plain contenteditable)
 * Skips when the editor already says exactly this.
 *
 * An editor that takes an event over cancels it (preventDefault), and may
 * only show the text a moment later (Lexical waits for the next frame, which
 * a background tab delays). So a cancelled event means "the editor has it":
 * the next way is never tried, or the text would go in twice.
 */
export async function setRichText(el: Element, text: string): Promise<SetResult> {
  const editable = (el.matches('[contenteditable="true"], [contenteditable=""]') ? el : el.querySelector('[contenteditable="true"]')) as HTMLElement | null;
  if (!editable) return "not-found";
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return "no-value";
  if (editorText(editable) === clean(lines.join(" "))) return "ok";

  const view = editable.ownerDocument.defaultView!;
  editable.focus();
  const selectAll = () => {
    const selection = view.getSelection();
    if (!selection) return;
    const range = editable.ownerDocument.createRange();
    range.selectNodeContents(editable);
    selection.removeAllRanges();
    selection.addRange(range);
  };
  /** Fires one beforeinput event; true when the editor took it over (cancelled it). */
  const input = (inputType: string, data?: string) =>
    !editable.dispatchEvent(new view.InputEvent("beforeinput", { inputType, data, bubbles: true, cancelable: true }));
  const shows = () => waitFor(() => editorText(editable), SETTLE_MS);

  // 1. beforeinput. Clear what's there first (an editor with old text).
  // The editor learns about the cursor from "selectionchange", which comes a
  // moment later: give it that moment, or it may ignore the first events.
  selectAll();
  await pause(SELECTION_MS);
  if (editorText(editable)) input("deleteContentBackward");
  let taken = false;
  lines.forEach((line, i) => {
    if (i > 0) input("insertParagraph");
    if (input("insertText", line)) taken = true;
  });
  if (taken || (await shows())) {
    await shows();
    fire(editable, "input", "change");
    return "ok";
  }

  // 2. paste. Never on top of text the editor showed late (it would go in twice).
  if (editorText(editable).includes(clean(lines[0]))) {
    fire(editable, "input", "change");
    return "ok";
  }
  try {
    selectAll();
    await pause(SELECTION_MS);
    const data = new view.DataTransfer();
    data.setData("text/plain", lines.join("\n\n"));
    const pasted = !editable.dispatchEvent(new view.ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
    if (pasted || (await shows())) {
      await shows();
      fire(editable, "input", "change");
      return "ok";
    }
  } catch {
    // DataTransfer or ClipboardEvent missing (older browsers, jsdom): next way.
  }

  // 3. write paragraphs
  editable.replaceChildren(
    ...lines.map((line) => {
      const p = editable.ownerDocument.createElement("p");
      p.textContent = line;
      return p;
    }),
  );
  fire(editable, "input", "change");
  return editorText(editable) ? "ok" : "rejected";
}

// ---------------------------------------------------------------------------
// Scripted dropdowns (react-select, MUI Autocomplete, headless UI listboxes...)
// ---------------------------------------------------------------------------

/** An option in an open menu: by role, by class, or by test id ("timepickerOption"). */
const OPTION = '[role="option"], [class*="option" i], [data-testid*="option" i]';

/** What to click on an option: the button inside it when it has one (the button holds the click handler). */
const clickTarget = (option: Element) => option.querySelector("button") ?? option;

/** This dropdown's own open menu: by aria-controls, else inside its wrapper. Never another dropdown's. */
function menuOf(doc: Document, wrapper: Element, input: Element | null): Element | null {
  const controlsId = (input ?? wrapper).getAttribute("aria-controls") ?? wrapper.querySelector("[aria-controls]")?.getAttribute("aria-controls");
  if (controlsId) {
    const menu = doc.getElementById(controlsId);
    if (menu?.querySelector(OPTION)) return menu;
  }
  for (const candidate of Array.from(wrapper.querySelectorAll('[role="listbox"], [class*="menu" i]'))) {
    if (candidate.querySelector(OPTION)) return candidate;
  }
  return null;
}

function mouse(el: Element, ...types: string[]) {
  const view = el.ownerDocument.defaultView!;
  const init = { bubbles: true, cancelable: true, button: 0, composed: true };
  for (const type of types) {
    if (type.startsWith("pointer") && typeof view.PointerEvent === "function") {
      el.dispatchEvent(new view.PointerEvent(type, { ...init, isPrimary: true, pointerType: "mouse" }));
    } else if (!type.startsWith("pointer")) {
      el.dispatchEvent(new view.MouseEvent(type, init));
    }
  }
}

/**
 * Opens the dropdown like a mouse would, waits for its menu, and clicks the
 * option whose text matches (exact, else the only one starting with it).
 * Skips when it already shows the value.
 */
export async function setCombobox(el: Element, value: string): Promise<SetResult> {
  const doc = el.ownerDocument;
  const input = el.matches("input") ? el : el.querySelector("input");
  // The wrapper: the nearest ancestor that looks like the dropdown's container.
  const wrapper =
    el.closest('[class*="select" i], [class*="combobox" i], [class*="dropdown" i], [class*="autocomplete" i]') ?? el.parentElement ?? el;
  const wanted = norm(value);
  if (input instanceof HTMLInputElement && norm(input.value) === wanted) return "ok";
  const shown = wrapper.querySelector('[class*="single-value" i], [class*="singleValue" i]');
  if (shown && norm(shown.textContent ?? "") === wanted) return "ok";

  const opener = wrapper.querySelector('[class*="control" i]') ?? input ?? el;
  (input as HTMLElement | null)?.focus();
  mouse(opener, "pointerdown", "mousedown", "pointerup", "mouseup");
  let menu = await waitFor(() => menuOf(doc, wrapper, input), 300);
  if (!menu && input) {
    // Some dropdowns open with the arrow key instead.
    const view = doc.defaultView!;
    for (const type of ["keydown", "keyup"]) input.dispatchEvent(new view.KeyboardEvent(type, { key: "ArrowDown", bubbles: true }));
    menu = await waitFor(() => menuOf(doc, wrapper, input), 1500);
  }
  if (!menu) return "menu-not-opened";

  const options = Array.from(menu.querySelectorAll(OPTION));
  const exact = options.find((o) => norm(o.textContent ?? "") === wanted);
  const starts = options.filter((o) => norm(o.textContent ?? "").startsWith(wanted));
  const match = exact ?? (starts.length === 1 ? starts[0] : undefined);
  if (!match) {
    mouse(opener, "mousedown"); // close it again
    return "option-not-found";
  }
  match.scrollIntoView?.({ block: "nearest" });
  mouse(clickTarget(match), "pointerdown", "mousedown", "pointerup", "mouseup", "click");
  return "ok";
}

// ---------------------------------------------------------------------------
// Search boxes that suggest as you type (addresses, places)
// ---------------------------------------------------------------------------

/** How long to wait for suggestions (they come from the platform's server). */
const SUGGEST_MS = 4000;

/** The open suggestion list of a search box: its aria-controls list, else the nearest listbox. */
function suggestionsOf(doc: Document, input: HTMLInputElement): Element[] {
  const id = input.getAttribute("aria-controls") ?? input.getAttribute("aria-owns");
  const list = (id && doc.getElementById(id)) || input.closest("div")?.parentElement?.querySelector('[role="listbox"]') || null;
  return list ? Array.from(list.querySelectorAll('[role="option"]')) : [];
}

const optionText = (o: Element) => clean(o.getAttribute("aria-label") || o.textContent);

/** Not a place: the list's own way out ("Can't find it? Add a new venue", "Enter address manually"). */
const NOT_A_PLACE = /can.?t find|add (a )?new|enter (the )?(address|location) manually|not (in the )?list(ed)?|no results/i;

/**
 * The searches to try, longest first: the whole text, then its first part with
 * its last ("Eko Hotel and Suites, Lagos"), then the first part alone. Place
 * search often finds nothing for a full street address but knows the venue.
 */
export function searchesFor(value: string): string[] {
  const parts = value.split(",").map((p) => p.trim()).filter(Boolean);
  const tries = [parts.join(", "), parts.length > 2 ? `${parts[0]}, ${parts[parts.length - 1]}` : "", parts[0] ?? ""];
  return [...new Set(tries.filter(Boolean))];
}

/**
 * Types the text into a search box, keeps it focused (blurring closes the
 * list), waits for the suggestions and clicks the best one: one that starts
 * with the text, else one that contains its first part (the venue's name),
 * else the first (the platform's own best guess). A list's "can't find it,
 * add a new one" entry is never picked: when a search finds no real place,
 * a shorter one is tried (see searchesFor).
 * Skips when the box already holds a picked value: something other than one
 * of the searches typed (the platform keeps just the place's name).
 * The box is clicked and given focus events first: some only start searching
 * after them, and a tab without window focus doesn't send them by itself.
 */
export async function setAutocomplete(el: Element, value: string): Promise<SetResult> {
  if (!(el instanceof HTMLInputElement)) return "not-found";
  const doc = el.ownerDocument;
  const view = doc.defaultView!;
  const searches = searchesFor(value);
  const now = norm(el.value);
  if (now && norm(value).includes(now) && !searches.some((q) => norm(q) === now)) return "ok";

  el.focus();
  el.dispatchEvent(new view.FocusEvent("focus"));
  el.dispatchEvent(new view.FocusEvent("focusin", { bubbles: true }));
  mouse(el, "pointerdown", "mousedown", "pointerup", "mouseup", "click");

  const head = norm(searches[searches.length - 1] ?? value);
  for (const query of searches) {
    setNative(el, "");
    el.dispatchEvent(new view.InputEvent("input", { bubbles: true, inputType: "deleteContentBackward" }));
    await pause(SELECTION_MS);
    setNative(el, query);
    el.dispatchEvent(new view.InputEvent("input", { bubbles: true, inputType: "insertText", data: query }));
    const places = await waitFor(() => {
      const found = suggestionsOf(doc, el).filter((o) => !NOT_A_PLACE.test(optionText(o)));
      return found.length ? found : null;
    }, SUGGEST_MS);
    if (!places) continue;

    const wanted = norm(query);
    const pick =
      places.find((o) => norm(optionText(o)).startsWith(wanted)) ?? places.find((o) => norm(optionText(o)).includes(head)) ?? places[0]!;
    pick.scrollIntoView?.({ block: "nearest" });
    mouse(clickTarget(pick), "pointerdown", "mousedown", "pointerup", "mouseup", "click");
    await waitFor(() => (suggestionsOf(doc, el).length === 0 ? true : null), 1500);
    return "ok";
  }
  return "option-not-found";
}

// ---------------------------------------------------------------------------
// Calendars (a date box that keeps only a day clicked in its calendar)
// ---------------------------------------------------------------------------

/** How many months the calendar may be moved to reach the date (both ways). */
const MAX_MONTHS = 36;

/** A day in an open calendar, found by its machine date: data-date="2027-03-14" or <time datetime="2027-03-14">. */
function dayCell(root: ParentNode, iso: string): HTMLElement | null {
  const hit = root.querySelector<HTMLElement>(`[data-date="${iso}"], [data-day="${iso}"], time[datetime="${iso}"]`);
  return hit ? ((hit.closest("button, [role='button'], [role='gridcell']") as HTMLElement | null) ?? hit) : null;
}

/** The dates the open calendar shows now, for knowing which way to move. */
function shownDates(root: ParentNode): string[] {
  return Array.from(root.querySelectorAll("[data-date], [data-day], time[datetime]"))
    .map((e) => e.getAttribute("data-date") ?? e.getAttribute("data-day") ?? e.getAttribute("datetime") ?? "")
    .filter((d) => /^\d{4}-\d{2}-\d{2}/.test(d))
    .sort();
}

/**
 * Picks a day in the box's calendar: opens it (click, then the down arrow),
 * finds the calendar (the box's aria-controls, else the open dialog), moves
 * month by month with its "Next month" / "Previous month" buttons until the
 * day is there, and clicks it. The value is the date as YYYY-MM-DD.
 */
export async function setCalendar(el: Element, iso: string): Promise<SetResult> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return "unmapped-value";
  const doc = el.ownerDocument;
  const view = doc.defaultView!;

  (el as HTMLElement).focus();
  mouse(el, "pointerdown", "mousedown", "pointerup", "mouseup", "click");
  const calendar = () => {
    const id = el.getAttribute("aria-controls");
    const own = id ? doc.getElementById(id) : null;
    if (own && shownDates(own).length) return own;
    return Array.from(doc.querySelectorAll('[role="dialog"], [role="grid"], [class*="calendar" i], [class*="picker" i]')).find((c) => shownDates(c).length) ?? null;
  };
  let root = await waitFor(calendar, 500);
  if (!root) {
    for (const type of ["keydown", "keyup"]) el.dispatchEvent(new view.KeyboardEvent(type, { key: "ArrowDown", bubbles: true }));
    root = await waitFor(calendar, 1500);
  }
  if (!root) return "menu-not-opened";

  for (let i = 0; i <= MAX_MONTHS; i++) {
    const day = dayCell(root, iso);
    if (day) {
      mouse(day, "pointerdown", "mousedown", "pointerup", "mouseup", "click");
      await pause(SELECTION_MS);
      return "ok";
    }
    const dates = shownDates(root);
    const forward = !dates.length || iso > dates[dates.length - 1]!;
    const label = forward ? /next month|next/i : /previous month|prev/i;
    const arrow = Array.from(root.querySelectorAll<HTMLElement>("button, [role='button']")).find((b) => label.test(b.getAttribute("aria-label") ?? b.textContent ?? ""));
    if (!arrow) return "option-not-found";
    const first = dates[0];
    mouse(arrow, "pointerdown", "mousedown", "pointerup", "mouseup", "click");
    await waitFor(() => (shownDates(root!)[0] !== first ? true : null), 1000);
    root = calendar() ?? root;
  }
  return "option-not-found";
}
