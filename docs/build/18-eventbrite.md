# 18. Eventbrite: the first real platform

**Goal:** organisers can list an Iventis event on **Eventbrite** with the extension, and bring the people who booked there back into Iventis. Like the practice platform (guides 15 to 17), there is no Eventbrite API and no key: the extension works in the organiser's own browser, where they are signed in to Eventbrite.

What the organiser gets:
1. In the side panel, **List on Eventbrite**. Eventbrite's create page opens. On each of Eventbrite's three steps (Build event page, Add tickets, Publish) Iventis fills the boxes from the event, outlines them in green, and lists anything to check in amber. The organiser presses Eventbrite's own buttons ("Save and continue", "Save", "Publish now"). Iventis never presses them (D-70).
2. When Eventbrite says "You published an event", Iventis records the listing and its address.
3. On the live listing, **Bring in guests**: the extension opens Eventbrite's attendee report, presses its **Export** button, catches the CSV file Eventbrite then downloads, reads it, removes it from the Downloads folder, and sends the people to Iventis. Anyone who has gone from a later export has cancelled.
4. On the Iventis event page, **Open the extension** opens the side panel on that event.

This guide also records the engine changes Eventbrite needed. They are generic, so the next platforms reuse them:
- new box kinds: `calendar`, `autocomplete`, `tags`;
- `when` may be a list of conditions;
- exports that are buttons, not links (the download is caught);
- `absentMeansCancelled` for exports that list attending people only;
- drift checks for **accordion** forms (`later` boxes);
- dropdowns whose options load late.

**Time:** a day, most of it on Eventbrite itself.

**Before you start:**
- Guides 15, 16 and 17 are done.
- An Eventbrite account you may create and delete test events on. **Never** test publishing on a client's account. Reading guests may be tested on a client's account only with their permission: read only, keep no copies, look only at headers and counts.
- Test events use believable real-world content (a real-sounding event, venue and date), never "test" text. A platform's reviewers and its search see these.

Decision for this guide: none new. It applies D-63 (no APIs), D-67 to D-72.

## How a platform is recorded (the method)

You don't write a pack by guessing. For each step of the platform's form:

1. **Look.** Open the step in a browser where you are signed in. With DevTools, find each box: a steady `id`, `name` or `data-testid` (never generated class names), its visible label, and what kind of box it really is (a real `<select>`, or a scripted dropdown; a date box that keeps typed text, or one that only keeps a clicked day).
2. **Write the rule** in the pack JSON.
3. **Run the real engine on the real page.** Bundle the engine with the pack into one script and run it in the page (Part H). Look at the report, then at the page.
4. **Redraw check.** Click elsewhere, move to the next step and back: did the values stay? React apps drop values set the wrong way (guide 16).
5. **Record the baseline** (Part F) once the step fills cleanly.
6. Delete every test event you created.

---

## Part A: engine changes (generic)

### A1. Box kinds `calendar`, `autocomplete` and `tags`

Eventbrite's dates only keep a day **clicked** in the calendar: typed dates show, then vanish on the next redraw. Its location box is a search that suggests addresses. Its tags box turns each typed word into a chip.

In `packages/site-pack/src/schema.ts`, `INPUT_KINDS` becomes:

```ts
export const INPUT_KINDS = [
  "text", // <input> of any text-like type, typed into
  "textarea",
  "select", // a real <select>
  "radio", // a group of radio buttons; the option is picked by value or label
  "checkbox", // ticked when the value is true / "yes" / non-empty, unticked when false
  "date", // <input type="date"> (value YYYY-MM-DD), or a text box with a date transform
  "time", // <input type="time"> (value HH:mm), or a text box with a time transform
  "richtext", // a contenteditable editor (ProseMirror, Draft.js, Quill...)
  "combobox", // a scripted dropdown: opened with the mouse, option clicked by its text
  "calendar", // a date box that only takes a day clicked in its calendar: opened, moved to the month, the day clicked (value YYYY-MM-DD, no date transform)
  "autocomplete", // a search box that suggests as you type (an address): typed into, then the best suggestion clicked
  "tags", // a box that makes a chip of each typed word (tags, keywords): each value typed and Enter pressed; values already shown are skipped
  "click", // not a box: a button or tab to press (e.g. "Add ticket"); the value only decides whether to press. A toggle already on is left alone
] as const;
```

The setters live in `extension/src/engine/set-value.ts`. The whole file after this guide:

```ts
// extension/src/engine/set-value.ts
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
```

What changed in it, and why:
- `setCalendar`: opens the calendar (clicks the box), reads the month shown, presses "next/previous month" until the wanted month shows, then clicks `[data-date="YYYY-MM-DD"]` (or the button whose label is that day). Typing into such boxes looks right but the app's state never changes.
- `setAutocomplete`: types the address, waits for suggestions, never picks an "add a new place"/"can't find it" entry, and tries shorter searches (venue and city, then the venue alone) when the full address finds nothing.
- `setCombobox`: also finds options by `data-testid*=option`, and clicks the button inside an option when there is one (Eventbrite's time lists).
- `press`: a toggle that already says it is on (`aria-checked`, `aria-pressed` or `aria-selected` is "true") is left alone, because in many toggle groups pressing it again switches it off. Eventbrite's location buttons are `role="radio"` with `aria-checked`.
- `setRichText`: a cancelled `beforeinput` means the editor took the text, so there is no paste fallback (before this, the text went in two or three times), plus a short wait after moving the cursor.
- `setTags` (new): types each value and presses Enter (keydown, keypress, keyup), and waits until the box empties or the chip shows. A value already shown near the box (the platform's own suggestions, or an earlier fill) is skipped, so filling twice adds nothing twice. A refused value (a limit, like Eventbrite's 10 tags) stops it with "rejected". A disabled box gives "not-visible" ("This box is hidden until another answer is given.").

### A2. The fill engine: `extension/src/engine/fill.ts`

```ts
// extension/src/engine/fill.ts
/**
 * Filling one step of a platform's form from the listing source.
 *
 *   1. take the step's fingerprint and compare it with the pack's baseline;
 *      a MAJOR change stops here: nothing is filled (wrong boxes are worse than empty ones)
 *   2. for each rule on this step, in order:
 *        - skip it when its `when` condition doesn't hold for this event
 *        - read the value (dotted path) and run the transforms
 *        - find the box (waiting up to waitMs if it appears late)
 *        - put the value in, the way that kind of box needs
 *   3. return the fill report: filled / to check (with the reason) / skipped
 *
 * Boxes that only show after an earlier click (an accordion: `later` in the
 * baseline) can't be checked in step 1. Each is checked just before it is
 * filled; a changed label or kind stops the step there (major drift), so the
 * boxes filled before it (each checked) stay right and nothing goes in a wrong box.
 * `observed` collects every box's kind and label as it was filled, so the
 * developer fingerprint can record such boxes (content/filler.ts).
 *
 * Filling is stateless and repeatable: running it twice changes nothing the
 * second time (each setter skips a box that already holds the value). One
 * bad box never stops the others.
 */
import type { Anchor, FieldRule, FillReport, ListingSource, PackPage, SitePack } from "@iventis/site-pack";
import { checkLaterBox, compareFingerprints } from "@iventis/site-pack/drift";
import { isEmpty, readPath } from "@iventis/site-pack/path";
import { applyTransforms, truthy } from "@iventis/site-pack/transforms";
import { conditionHolds } from "./condition.ts";
import { findControl, isHidden, kindOf, labelOf, waitFor } from "./dom.ts";
import { takeFingerprint } from "./fingerprint.ts";
import { press, setAutocomplete, setCalendar, setCheckbox, setCombobox, setRadio, setRichText, setSelect, setTags, setText, type SetResult } from "./set-value.ts";

const shown = (v: unknown) => (Array.isArray(v) ? v.join(", ") : String(v));

async function fillOne(doc: Document, rule: FieldRule, value: unknown): Promise<SetResult> {
  const el = await waitFor(() => {
    const found = findControl(doc, rule.find);
    return found && !isHidden(found) ? found : null;
  }, rule.waitMs ?? 0);
  if (!el) {
    const there = findControl(doc, rule.find);
    return there ? "not-visible" : "not-found";
  }
  const text = Array.isArray(value) ? value.join(", ") : String(value);
  switch (rule.kind) {
    case "text":
    case "textarea":
    case "date":
    case "time":
      return setText(el, text);
    case "select": {
      // Some platforms load a list's options after the list itself (Eventbrite's
      // category): keep trying for waitMs before saying no option matches.
      const pick = () => setSelect(el, text, rule.optionMatch ?? "text", rule.soleOption);
      const first = pick();
      if (first !== "unmapped-value" || !rule.waitMs) return first;
      return (await waitFor(() => (pick() === "ok" ? "ok" : null), rule.waitMs)) ?? "unmapped-value";
    }
    case "radio":
      return setRadio(el, text, rule.optionMatch ?? "text");
    case "checkbox":
      return setCheckbox(el, truthy(value));
    case "richtext":
      return setRichText(el, text);
    case "combobox":
      return setCombobox(el, text);
    case "autocomplete":
      return setAutocomplete(el, text);
    case "calendar":
      return setCalendar(el, text);
    case "click":
      return truthy(value) ? press(el) : "ok";
    case "tags": {
      // A tags box may be switched on only after an earlier answer (Eventbrite: the
      // category), and the page may swap in a new box when it does: look it up again.
      const usable = () => {
        const found = findControl(doc, rule.find) as HTMLInputElement | null;
        return found && !found.disabled && !isHidden(found) ? found : null;
      };
      const box = (rule.waitMs ? await waitFor(usable, rule.waitMs) : usable()) ?? el;
      return setTags(box, Array.isArray(value) ? value.map(String) : text.split(/\s*,\s*/));
    }
  }
}

export async function fillPage(
  doc: Document,
  pack: SitePack,
  page: PackPage,
  source: ListingSource,
  observed?: Map<string, Pick<Anchor, "kind" | "label">>,
): Promise<FillReport> {
  const later = new Map((pack.baseline[page.id]?.anchors ?? []).filter((a) => a.later && a.present).map((a) => [a.field, a]));
  const fingerprint = takeFingerprint(doc, pack, page.id, source);
  const verdict = compareFingerprints(pack.baseline[page.id], fingerprint, pack.drift);
  const report: FillReport = {
    pageId: page.id,
    pageName: page.name,
    packVersion: pack.version,
    at: new Date().toISOString(),
    drift: verdict.level,
    driftSummary: verdict.summary,
    filled: [],
    check: [],
    skipped: [],
  };
  if (verdict.level === "major") return report;

  const taken = new Set<Element>();
  for (const rule of pack.fields.filter((f) => f.page === page.id)) {
    const base = { field: rule.field, label: rule.label };
    try {
      if (!conditionHolds(rule.when, source)) {
        report.skipped.push({ ...base, reason: "condition" });
        continue;
      }
      const raw = rule.source ? readPath(source, rule.source) : rule.kind === "click" ? true : null;
      const value = applyTransforms(raw, rule.transform, source);
      if (value === null) {
        report.check.push({ ...base, reason: isEmpty(raw) ? "no-value" : "unmapped-value", ...(isEmpty(raw) ? {} : { attempted: shown(raw) }) });
        continue;
      }
      const recorded = later.get(rule.field);
      const checked = rule.kind !== "click" && !rule.driftExempt && (recorded || observed);
      if (checked) {
        const el = await waitFor(() => {
          const found = findControl(doc, rule.find);
          return found && !isHidden(found) ? found : null;
        }, rule.waitMs ?? 0);
        if (el) {
          const now = { kind: kindOf(el), label: labelOf(el) };
          observed?.set(rule.field, now);
          const changed = recorded ? checkLaterBox(recorded, now) : null;
          if (changed) {
            report.drift = "major";
            report.driftSummary = changed.summary;
            report.check.push({ ...base, reason: "changed", attempted: shown(value) });
            break;
          }
        }
      }
      const target = findControl(doc, rule.find);
      if (target && taken.has(target)) {
        report.skipped.push({ ...base, reason: "already-filled" });
        continue;
      }
      const result = await fillOne(doc, rule, value);
      if (result === "ok") {
        if (target) taken.add(target);
        report.filled.push({ ...base, value: rule.kind === "checkbox" ? (truthy(value) ? "Yes" : "No") : shown(value) });
      } else if (rule.optional && (result === "not-found" || result === "not-visible")) {
        report.skipped.push({ ...base, reason: "optional-missing" });
      } else {
        report.check.push({ ...base, reason: result, attempted: shown(value) });
      }
    } catch {
      report.check.push({ ...base, reason: "error" });
    }
  }
  return report;
}
```

Three changes, each for something Eventbrite does:
- **`select` waits for its options.** Eventbrite's Type and Category lists are in the page at once, but their options arrive a moment later. With `waitMs` on the rule, the setter keeps trying until an option matches, before saying "no matching option".
- **`tags` waits for the box to switch on, and looks it up again.** Eventbrite keeps Tags disabled until a category is picked, then swaps in a new box. Holding on to the old element would wait forever.
- **`later` boxes** (A4).

### A3. A list of conditions

The price box must only be filled when the ticket is paid **and** its currency is one Eventbrite takes. A rule's `when` may now be a list, all of which must hold. In `schema.ts`:

```ts
  /**
   * Only fill when this holds (e.g. venue boxes only when event.format is "in_person").
   * A list means every condition must hold (e.g. a paid ticket AND a currency the platform takes).
   */
  when: z.union([conditionSchema, z.array(conditionSchema).min(1)]).optional(),
```

`extension/src/engine/condition.ts`:

```ts
// extension/src/engine/condition.ts
/** Does a rule's `when` hold for this event? No condition = always; a list = every one of them. */
import type { Condition, ListingSource } from "@iventis/site-pack";
import { isEmpty, readPath } from "@iventis/site-pack/path";

export function conditionHolds(condition: Condition | Condition[] | undefined, source: ListingSource): boolean {
  if (!condition) return true;
  if (Array.isArray(condition)) return condition.every((c) => conditionHolds(c, source));
  const value = readPath(source, condition.source);
  if (condition.notEmpty !== undefined && condition.notEmpty === isEmpty(value)) return false;
  if (condition.equals !== undefined && value !== condition.equals) return false;
  if (condition.oneOf && !condition.oneOf.includes(String(value))) return false;
  return true;
}
```

### A4. Drift checks for accordion forms (`later`)

Guide 15's drift check takes the step's fingerprint **before** filling and compares it with the baseline (D-69). On Eventbrite's Build page that sees almost nothing: every box is inside a card that only opens when clicked, and opening one card closes another. So the baseline marks such boxes **`later`**: they are left out of the up-front check, and each is checked **just before it is filled**. If its label or kind has changed, the step stops there (major drift). Boxes filled before it were each checked, so nothing lands in a wrong box.

1. In `schema.ts`, the anchor gets an optional flag:

```ts
export const anchorSchema = z.object({
  field: z.string(),
  present: z.boolean(),
  kind: z.string().nullable(),
  label: z.string().nullable(),
  /**
   * The box only shows once an earlier rule has clicked something open (an
   * accordion, like Eventbrite's "Event Overview"): it is checked just before
   * it is filled, not when the step loads.
   */
  later: z.boolean().optional(),
});
```

2. `packages/site-pack/src/drift.ts` skips `later` anchors and adds `checkLaterBox`:

```ts
// packages/site-pack/src/drift.ts
/**
 * Drift: has the platform changed its form since we recorded it?
 *
 * Before filling a page the extension takes its fingerprint (every mapped box:
 * found or not, its kind, its label; plus how many controls the page has) and
 * compares it with the pack's baseline for that page.
 *
 *   none   same as recorded: fill
 *   minor  a box or two missing, or a few controls more or fewer: fill, and tell the organiser
 *   major  a box changed its label or kind, or over a third of the boxes are gone:
 *          DON'T fill. Answers in the wrong boxes are worse than empty boxes.
 *
 * Ids and class names are deliberately not part of the fingerprint: platforms
 * regenerate them on every deploy, and comparing them would cry wolf daily.
 */
import type { Anchor, DriftThresholds, Fingerprint } from "./schema.ts";

export type DriftLevel = "none" | "minor" | "major";

export type DriftChange = {
  field: string;
  kind: "vanished" | "appeared" | "kind-changed" | "label-changed" | "control-count-changed";
  expected: string | null;
  actual: string | null;
};

export type DriftVerdict = {
  level: DriftLevel;
  /** One sentence for the organiser. */
  summary: string;
  changes: DriftChange[];
  /** True when there was no baseline to compare with (never recorded). */
  unchecked: boolean;
};

const DEFAULTS: DriftThresholds = { majorMissingRatio: 0.34, controlTolerance: 3 };

/** Labels compared the way a person reads them: case, spacing, "*" and "(required)" don't count. */
export function normaliseLabel(label: string | null): string | null {
  if (label === null) return null;
  const clean = label
    .replace(/\(required\)|\(optional\)|\*/gi, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
  return clean === "" ? null : clean;
}

export function compareFingerprints(
  baseline: Fingerprint | undefined | null,
  actual: Fingerprint,
  thresholds: Partial<DriftThresholds> = {},
): DriftVerdict {
  if (!baseline) {
    return {
      level: "none",
      summary: "This step was never recorded, so it can't be checked for changes. Look over the boxes before publishing.",
      changes: [],
      unchecked: true,
    };
  }
  const limits = { ...DEFAULTS, ...thresholds };
  const live = new Map<string, Anchor>(actual.anchors.map((a) => [a.field, a]));
  const changes: DriftChange[] = [];
  let vanished = 0;
  let structural = false;

  for (const before of baseline.anchors) {
    const after = live.get(before.field);
    if (!after) continue; // a box the pack no longer maps: nothing to compare
    if (before.later) continue; // checked when it is filled (checkLaterBox)
    if (before.present && !after.present) {
      vanished += 1;
      changes.push({ field: before.field, kind: "vanished", expected: before.label, actual: null });
      continue;
    }
    if (!before.present && after.present) {
      changes.push({ field: before.field, kind: "appeared", expected: null, actual: after.label });
      continue;
    }
    if (!before.present) continue;
    if (before.kind !== after.kind) {
      structural = true;
      changes.push({ field: before.field, kind: "kind-changed", expected: before.kind, actual: after.kind });
    }
    const was = normaliseLabel(before.label);
    if (was !== null && was !== normaliseLabel(after.label)) {
      structural = true;
      changes.push({ field: before.field, kind: "label-changed", expected: before.label, actual: after.label });
    }
  }

  const countDelta = Math.abs(actual.controlCount - baseline.controlCount);
  if (countDelta > limits.controlTolerance) {
    changes.push({
      field: "(page)",
      kind: "control-count-changed",
      expected: String(baseline.controlCount),
      actual: String(actual.controlCount),
    });
  }

  const recorded = baseline.anchors.filter((a) => a.present && !a.later).length;
  const missingRatio = recorded === 0 ? 0 : vanished / recorded;

  if (structural || missingRatio > limits.majorMissingRatio) {
    return { level: "major", summary: summarise(changes, vanished), changes, unchecked: false };
  }
  if (vanished > 0 || countDelta > limits.controlTolerance) {
    return { level: "minor", summary: summarise(changes, vanished), changes, unchecked: false };
  }
  return { level: "none", summary: "This step looks the same as when it was recorded.", changes, unchecked: false };
}

/**
 * A box that shows only after an earlier click (`later` in the baseline),
 * checked when the filler gets to it. A changed kind or label is major drift:
 * the filler stops filling the step there. Gone is left to the fill itself
 * ("We couldn't find this box").
 */
export function checkLaterBox(before: Anchor, after: Pick<Anchor, "kind" | "label">): DriftVerdict | null {
  const changes: DriftChange[] = [];
  if (before.kind !== after.kind) changes.push({ field: before.field, kind: "kind-changed", expected: before.kind, actual: after.kind });
  const was = normaliseLabel(before.label);
  if (was !== null && was !== normaliseLabel(after.label)) {
    changes.push({ field: before.field, kind: "label-changed", expected: before.label, actual: after.label });
  }
  if (changes.length === 0) return null;
  return { level: "major", summary: `${summarise(changes, 0)} Iventis stopped filling this step there.`, changes, unchecked: false };
}

function summarise(changes: DriftChange[], vanished: number): string {
  const label = changes.find((c) => c.kind === "label-changed");
  if (label) return `The box that was "${label.expected}" is now "${label.actual ?? "unlabelled"}".`;
  const kind = changes.find((c) => c.kind === "kind-changed");
  if (kind) return `The "${kind.field}" box changed from ${kind.expected} to ${kind.actual}.`;
  if (vanished > 0) return `${vanished} box${vanished === 1 ? " we fill is" : "es we fill are"} no longer on this step.`;
  const count = changes.find((c) => c.kind === "control-count-changed");
  if (count) return `This step now has ${count.actual} controls (it had ${count.expected} when recorded).`;
  return "Something on this step changed since it was recorded.";
}
```

3. A new check reason in `packages/site-pack/src/reasons.ts`, after `rejected`:

```ts
  "changed": "This box changed since Iventis learned the page, so Iventis stopped here. Fill the rest yourself.",
```

4. `fillPage` (A2) takes an optional `observed` map and fills it with each box's kind and label as it is filled.

5. The filler keeps, per step, the fingerprint as the step loaded and what it observed while filling, and "Copy this step's fingerprint" (Developer details, guide 16) returns the two merged: a box missing at load but seen while filling becomes `present: true, later: true` with its label and kind. In `extension/src/content/filler.ts`:

```ts
import type { Anchor, FillReport, Fingerprint } from "@iventis/site-pack";
...
  let lastReport: FillReport | null = null;
  const recorded = new Map<string, { start: Fingerprint; observed: Map<string, Pick<Anchor, "kind" | "label">> }>();
...
      // For "Copy this step's fingerprint": the step as it loaded, and each box as it was filled.
      const observed = new Map<string, Pick<Anchor, "kind" | "label">>();
      recorded.set(page.id, { start: takeFingerprint(document, pack, page.id, source), observed });
      const report = await fillPage(document, pack, page, source, observed);
...
    if (message.type === "filler:fingerprint") {
      const page = detectPage(document, new URL(window.location.href), pack);
      reply(page ? { pageId: page.id, fingerprint: baselineFor(page.id) } : null);
    }
...
  /**
   * The fingerprint to paste into the pack's baseline: the step as it loaded,
   * plus boxes that only showed after a click while filling (accordions),
   * marked `later` so they're checked when filled (D-69).
   */
  function baselineFor(pageId: string): Fingerprint {
    const seen = recorded.get(pageId);
    if (!seen) return takeFingerprint(document, pack, pageId, source);
    return {
      controlCount: seen.start.controlCount,
      anchors: seen.start.anchors.map((a) => {
        const now = seen.observed.get(a.field);
        return !a.present && now ? { field: a.field, present: true, kind: now.kind, label: now.label, later: true } : a;
      }),
    };
  }
```

6. **Labels that change by themselves:** set the anchor's `label` to `null` and only its kind is compared. On Eventbrite: the overview editor ("… Text editor: 1", a module number) and the ticket-type radio group (its label is the option picked, "Paid" or "Free").

### A5. Exports that are buttons (the download is caught)

Eventbrite's full attendee list is only in its export, and the export is a **button**: it opens a drawer, you press "Export", Eventbrite makes the file on its servers (about 40 seconds for 40 people), then the browser **downloads** it from Eventbrite's cloud storage (`eb-reporting-export-report-data-prod.s3.amazonaws.com`). A script in the page can't read that file (another site, no CORS). So:

1. The pack's `attendees.export` gets `run` (buttons to press in order), `fileHosts` (where the file comes from), and `ignore` (Eventbrite's own columns that are not questions); `link` becomes optional (one of the two is required). In `schema.ts`:

```ts
    export: z
      .object({
        link: findSchema.optional(),
        run: z
          .object({
            /** Pressed in order, each waited for (e.g. "Export", then "Export CSV" in the dialog that opens). */
            clicks: z.array(findSchema).min(1).max(5),
            /** How long the platform may take to make the file, in ms (default 60 s). */
            waitMs: z.int().min(1000).max(180_000).optional(),
          })
          .optional(),
        /**
         * Where the platform keeps the finished file, when it is not on one of the pack's hosts
         * (e.g. its cloud storage). The extension asks the organiser for access to these too.
         */
        fileHosts: z.array(z.string().regex(/^(\*\.)?[a-z0-9-]+(\.[a-z0-9-]+)+$/, "A host name.")).max(5).optional(),
        columns: z.partialRecord(attendeeFieldSchema, regex),
        answers: z.union([z.literal("rest"), z.array(regex)]).optional(),
        /** With answers "rest": columns that are never questions (the platform's own: event name, seating...). */
        ignore: z.array(regex).optional(),
      })
      .refine((e) => e.link || e.run, "Give the export's link or the buttons to press (run).")
      .optional(),
```

   The pack summary gains `fileHosts: pack.attendees?.export?.fileHosts ?? []` (and the API's `siteSummarySchema` a `fileHosts: z.array(z.string())`). `hostPermissions()` in `packages/site-pack/src/hosts.ts` adds them, always over https:

```ts
export function hostPermissions(pack: Pick<SitePack, "hosts" | "startUrl"> & { fileHosts?: string[] }): string[] {
  const scheme = new URL(pack.startUrl).protocol === "http:" ? "http" : "https";
  // Export files kept elsewhere (cloud storage) are always fetched over https.
  return [...pack.hosts.map((h) => `${scheme}://${h}/*`), ...(pack.fileHosts ?? []).map((h) => `https://${h}/*`)];
}
```

   In `rowsFromCsv` (`packages/site-pack/src/attendees.ts`), "rest" leaves out ignored columns:

```ts
  const ignored = (rule.ignore ?? []).map((p) => new RegExp(p, "i"));
  const answerCols: number[] =
    rule.answers === "rest"
      ? heads.map((_, i) => i).filter((i) => !used.has(i) && heads[i] && !ignored.some((re) => re.test(heads[i]!)))
      : ...
```

2. The reading engine presses the buttons (`pressInOrder`) inside a `catchFile` the content script supplies. `extension/src/engine/read.ts`:

```ts
// extension/src/engine/read.ts
/**
 * Reading a platform's attendee list (two-way listing, D-72): the DOM part.
 * What the values mean, and turning them into records, is pure and lives in
 * @iventis/site-pack (attendees.ts).
 *
 *   readExport()  finds the pack's "Export CSV" link and downloads it with the
 *                 organiser's own sign-in (a content script's fetch to the
 *                 page's own site carries its cookies), then reads the columns.
 *                 Or, for platforms whose export is a button that makes the
 *                 file in the background (Eventbrite): presses the buttons in
 *                 order while the service worker catches the browser's
 *                 download (catchFile), and reads that file
 *   readTable()   reads the rows shown, presses "Next", waits for the rows to
 *                 change, and repeats until the last page (or maxPages)
 *   readAttendees()  the export first, the table when there's no export or it fails
 */
import type { AttendeesRule, Cell, RawAttendee } from "@iventis/site-pack";
import { rowsFromCsv, squeeze } from "@iventis/site-pack/attendees";
import { findControl, isHidden, waitFor } from "./dom.ts";
import { press } from "./set-value.ts";

type Export = NonNullable<AttendeesRule["export"]>;

/**
 * Catches the file the browser downloads while `trigger` presses the export
 * buttons, and returns its text. Given by the content script (it asks the
 * service worker, which sees downloads); tests give a fake.
 */
export type CatchFile = (trigger: () => Promise<void>, waitMs: number, fileHosts: string[]) => Promise<string>;

/** How long each export button may take to appear (a dialog opening). */
const BUTTON_WAIT_MS = 10_000;
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Presses the export buttons in order, each once it is on the page and visible. */
async function pressInOrder(doc: Document, clicks: NonNullable<Export["run"]>["clicks"]): Promise<void> {
  for (const [n, find] of clicks.entries()) {
    const el = await waitFor(() => {
      const found = findControl(doc, find);
      return found && !isHidden(found) ? found : null;
    }, BUTTON_WAIT_MS);
    if (!el) throw new Error(n === 0 ? "The export button isn't on the page." : "The export didn't open as expected.");
    press(el);
    await pause(600);
  }
}

/** The export's text as a list of people; a web page instead of a file means the organiser was signed out. */
function rowsOfFile(text: string, rule: Export): RawAttendee[] {
  if (/^\s*</.test(text)) throw new Error("The export came back as a web page, not a file.");
  return rowsFromCsv(text.replace(/^\uFEFF/, ""), rule);
}

type Table = NonNullable<AttendeesRule["table"]>;

/** One value in a row: the element's text (or attribute), cut with the cell's pattern. "" when missing. */
export function readCell(row: Element, cell: Cell): string {
  let el: Element | null = row;
  if (cell.selector) {
    try {
      el = row.querySelector(cell.selector);
    } catch {
      el = null;
    }
  }
  if (!el) return "";
  const raw = cell.attr ? (el.getAttribute(cell.attr) ?? "") : squeeze(el.textContent);
  if (!cell.pattern) return raw;
  const m = new RegExp(cell.pattern, "i").exec(raw);
  return m ? (m[1] ?? m[0]) : "";
}

function rowsOf(doc: Document, table: Table): Element[] {
  try {
    return Array.from(doc.querySelectorAll(table.row));
  } catch {
    return [];
  }
}

/** The people on the page shown now. */
export function readRows(doc: Document, table: Table): RawAttendee[] {
  return rowsOf(doc, table).map((row) => {
    const fields: RawAttendee["fields"] = {};
    for (const [field, cell] of Object.entries(table.cells) as [keyof RawAttendee["fields"], Cell][]) fields[field] = readCell(row, cell);
    const answers: Record<string, string> = {};
    for (const a of table.answers ?? []) {
      const v = readCell(row, a.cell);
      if (v) answers[a.label] = v;
    }
    return { fields, answers };
  });
}

/** What the rows say, to notice the page has changed after "Next". */
const signature = (doc: Document, table: Table) =>
  rowsOf(doc, table)
    .map((r) => squeeze(r.textContent))
    .join("|");

/** The "Next page" control, when it can still be pressed. */
function nextButton(doc: Document, table: Table): HTMLElement | null {
  if (!table.next) return null;
  const el = findControl(doc, table.next);
  if (!el || isHidden(el)) return null;
  if ((el as HTMLButtonElement).disabled || el.getAttribute("aria-disabled") === "true") return null;
  return el;
}

/** Every page of the table. `onPage` is told the page number as each is read (for "Reading page 2…"). */
export async function readTable(doc: Document, table: Table, onPage?: (page: number) => void): Promise<{ raws: RawAttendee[]; pages: number }> {
  const raws: RawAttendee[] = [];
  const max = table.maxPages ?? 50;
  let pages = 0;
  for (;;) {
    pages++;
    onPage?.(pages);
    raws.push(...readRows(doc, table));
    const next = pages < max ? nextButton(doc, table) : null;
    if (!next) break;
    const before = signature(doc, table);
    next.click();
    // The platform swaps the rows without a page load; wait for them to differ (5 s at most).
    const changed = await waitFor(() => {
      const now = signature(doc, table);
      return now && now !== before ? true : null;
    }, 5000);
    if (!changed) break;
  }
  return { raws, pages };
}

/** The CSV export, or null when the page has no export link (and no export buttons). Throws when the download fails or isn't a CSV. */
export async function readExport(doc: Document, url: URL, rule: Export, catchFile?: CatchFile): Promise<RawAttendee[] | null> {
  const href = rule.link ? findControl(doc, rule.link)?.getAttribute("href") : null;
  if (href) {
    const target = new URL(href, url);
    if (target.origin !== url.origin) throw new Error("The export link points at another site.");
    const res = await fetch(target.href, { credentials: "include" });
    if (!res.ok) throw new Error(`The export didn't download (${res.status}).`);
    return rowsOfFile(await res.text(), rule);
  }
  if (!rule.run) return null;
  if (!catchFile) throw new Error("This export needs the browser's download, which only the extension can catch.");
  const run = rule.run;
  const text = await catchFile(() => pressInOrder(doc, run.clicks), run.waitMs ?? 60_000, rule.fileHosts ?? []);
  return rowsOfFile(text, rule);
}

export type ReadOutcome = { raws: RawAttendee[]; method: "export" | "table"; pages: number; exportError: string | null };

/** The export first (complete, and one request), the table when there's no export or it failed. */
export async function readAttendees(
  doc: Document,
  url: URL,
  rule: AttendeesRule,
  onPage?: (page: number) => void,
  catchFile?: CatchFile,
): Promise<ReadOutcome> {
  let exportError: string | null = null;
  if (rule.export) {
    try {
      const raws = await readExport(doc, url, rule.export, catchFile);
      if (raws) return { raws, method: "export", pages: 1, exportError: null };
      exportError = "No export link on the page.";
    } catch (err) {
      exportError = err instanceof Error ? err.message : String(err);
      if (!rule.table) throw err;
    }
  }
  if (!rule.table) throw new Error(exportError ?? "The site pack says nothing about how to read this list.");
  const { raws, pages } = await readTable(doc, rule.table, onPage);
  return { raws, method: "table", pages, exportError };
}
```

3. The content script (`extension/src/content/reader.ts`) supplies `catchFile`: it tells the service worker to watch for a download, presses the buttons, then asks for the file's text:

```ts
import { readAttendees, type CatchFile } from "../engine/read.ts";
...
/** Presses the export buttons (trigger) while the service worker watches for the download from the platform or its file hosts. */
const catchFile: CatchFile = async (trigger, waitMs, fileHosts) => {
  await send({ type: "reader:expect-download", hosts: [location.hostname, ...fileHosts], waitMs });
  try {
    await trigger();
  } catch (err) {
    await send({ type: "reader:cancel-download" }).catch(() => {});
    throw err;
  }
  return send<string>({ type: "reader:take-download" });
};
...
    const outcome = await readAttendees(document, new URL(location.href), job.rule, (page) => toast.set({ status: "reading", page }), catchFile);
```

4. The service worker catches the download: `extension/src/background/downloads.ts` (new):

```ts
// extension/src/background/downloads.ts
/**
 * Catching a platform's export file (two-way listing, D-72).
 *
 * Some platforms (Eventbrite) have no export link: "Export" makes the file in
 * the background and then the browser downloads it from the platform's cloud
 * storage. The reader on the page presses the buttons; this, in the service
 * worker (the only part of the extension that sees downloads), catches that
 * download:
 *
 *   expectDownload()  before the buttons are pressed: starts watching
 *                     chrome.downloads for a new download from the platform
 *                     (its hosts, or the pack's fileHosts)
 *   takeDownload()    after: waits for it, stops the browser's own copy (and
 *                     removes it from the Downloads folder: it holds people's
 *                     details), fetches the same address itself and returns
 *                     the text
 *
 * The fetch works because the organiser allowed the pack's hosts and
 * fileHosts (hostPermissions), so the storage's address isn't blocked as
 * another site. Signed storage addresses (Amazon S3) need no cookies.
 */
import { hostMatches } from "@iventis/site-pack/hosts";

type Pending = { promise: Promise<string>; stop: () => void };
const pending = new Map<number, Pending>();

/** Removes the browser's copy: stopped if still going, deleted from disk if finished, and taken off the downloads list. */
async function forget(id: number) {
  await chrome.downloads.cancel(id).catch(() => {});
  const [item] = await chrome.downloads.search({ id }).catch(() => [] as chrome.downloads.DownloadItem[]);
  if (item?.state === "complete" && item.exists) await chrome.downloads.removeFile(id).catch(() => {});
  await chrome.downloads.erase({ id }).catch(() => {});
}

function hostOf(url: string): string | null {
  try {
    return new URL(url).hostname;
  } catch {
    return null;
  }
}

/** Starts watching for the export download of the reader in this tab. `hosts`: where the file may come from. */
export function expectDownload(tabId: number, hosts: string[], waitMs: number): void {
  pending.get(tabId)?.stop();
  let stop = () => {};
  const promise = new Promise<string>((resolve, reject) => {
    const onCreated = (item: chrome.downloads.DownloadItem) => {
      const url = item.finalUrl || item.url;
      const host = hostOf(url);
      if (!host || !/^https?:/.test(url) || !hosts.some((h) => hostMatches(h, host))) return;
      stop();
      void forget(item.id);
      fetch(url, { credentials: "include" })
        .then(async (res) => {
          if (!res.ok) throw new Error(`The export didn't download (${res.status}).`);
          resolve(await res.text());
        })
        .catch((err) => reject(err instanceof Error ? err : new Error(String(err))));
    };
    const timer = setTimeout(() => {
      stop();
      reject(new Error("The platform didn't give the export file in time. Try again in a minute."));
    }, waitMs);
    stop = () => {
      clearTimeout(timer);
      chrome.downloads.onCreated.removeListener(onCreated);
      pending.delete(tabId);
    };
    chrome.downloads.onCreated.addListener(onCreated);
  });
  promise.catch(() => {}); // taken (and reported) by takeDownload
  pending.set(tabId, { promise, stop });
}

/** The caught file's text. Throws when nothing was being watched, or the download failed or never came. */
export async function takeDownload(tabId: number): Promise<string> {
  const p = pending.get(tabId);
  if (!p) throw new Error("Iventis wasn't waiting for an export in this tab.");
  return p.promise;
}

/** The reader gave up (a button was missing): stop watching. */
export function cancelDownload(tabId: number): void {
  pending.get(tabId)?.stop();
}
```

   It needs the `downloads` permission (`extension/scripts/build.mjs`):

```js
  // downloads: to catch a platform's attendee export that the browser downloads (Eventbrite), read it and remove the copy.
  permissions: ["storage", "scripting", "sidePanel", "downloads", "activeTab"],
```

   and three messages in `extension/src/shared/messages.ts` (`ToWorker`):

```ts
  /** Before pressing an export button that downloads a file: watch for it (hosts: where it may come from). */
  | { type: "reader:expect-download"; hosts: string[]; waitMs: number }
  /** After pressing it: the file's text, once it came. */
  | { type: "reader:take-download" }
  | { type: "reader:cancel-download" }
```

   handled in `service-worker.ts`:

```ts
import { cancelDownload, expectDownload, takeDownload } from "./downloads.ts";
...
    case "reader:expect-download":
      if (tabId === undefined) return null;
      expectDownload(tabId, message.hosts, message.waitMs);
      return true;
    case "reader:take-download":
      if (tabId === undefined) return null;
      return takeDownload(tabId);
    case "reader:cancel-download":
      if (tabId !== undefined) cancelDownload(tabId);
      return null;
```

   `startRead` in `background/reads.ts` checks the file hosts were allowed too (the side panel asks for them with the pack's hosts, from the click):

```ts
  const origins = hostPermissions({ ...p, fileHosts: p.attendees.export?.fileHosts });
  if (!(await chrome.permissions.contains({ origins }))) throw new Error(`Allow Iventis to work on ${p.name} first.`);
```

Why the service worker can fetch the file: the file host is in the extension's granted host permissions, so its request isn't blocked by CORS, and Eventbrite's address is a presigned link (it carries its own permission for a few minutes). The browser's own copy is cancelled and erased (`chrome.downloads.cancel`, `erase`, and `removeFile` if it had finished), so nothing is left in the organiser's Downloads.

### A6. Missing from a complete export means cancelled (`absentMeansCancelled`)

Eventbrite's export lists **attending** people only. Cancelled and refunded orders simply aren't in it. So the attendee rule may say `absentMeansCancelled: true`:

```ts
    /**
     * The export lists only people who are attending (cancelled and refunded bookings are left out,
     * as on Eventbrite): someone Iventis saw attending before who is missing from a complete export
     * has cancelled. Only applied to a full export, never to a table read, and never when the export is empty.
     */
    absentMeansCancelled: z.boolean().optional(),
```

When the read used the export (not the table), found at least one person, and the pack says so, the extension sends every attending ref with the **last** part (`readerResult` in `background/reads.ts`):

```ts
    // A complete export of attending people only (Eventbrite): the last part carries every ref read,
    // so Iventis can tell who is no longer there (cancelled). Never for a table read or an empty file.
    const complete = method === "export" && job.rule.absentMeansCancelled === true && attendees.length > 0;
    for (let i = 0; i === 0 || i < attendees.length; i += PART) {
      const last = i + PART >= attendees.length;
      const part = await api<SaveAttendeesResult>(`/extension/events/${job.eventId}/listings/${job.platform}/attendees`, {
        method: "POST",
        body: {
          packVersion: job.packVersion,
          attendees: attendees.slice(i, i + PART),
          skipped: i === 0 ? skipped : 0,
          via: job.via,
          ...(complete && last ? { attendingRefs: attendees.filter((a) => a.status === "attending").map((a) => a.ref) } : {}),
        },
      });
```

The API accepts it (`saveAttendeesSchema` in `backend/src/schemas/extension.ts`):

```ts
    /**
     * Sent with the last part when the platform's export is complete and lists only attending people
     * (the pack says absentMeansCancelled): every attending ref in it. Anyone Iventis saw attending on
     * this platform who is not here has cancelled there. Never empty (an empty file cancels no one).
     */
    attendingRefs: z.array(z.string().min(1).max(200)).min(1).max(50_000).optional(),
```

and `saveAttendees` (`backend/src/services/attendees.ts`, shown whole in guide 19, Part C) adds, for each booking previously attending on this listing whose ref is not in `attendingRefs`, a person with status `cancelled`. They then go through the normal cancellation rules (guide 17): kept on the list when checked in, when they came another way, or when they hold another booking.

---

## Part B: the Eventbrite pack

`backend/site-packs/eventbrite.json`, the whole file:

```json
{
  "schema": 1,
  "id": "eventbrite",
  "name": "Eventbrite",
  "version": "2026-12-23.2",
  "status": "published",
  "hosts": [
    "www.eventbrite.com",
    "*.eventbrite.com"
  ],
  "startUrl": "https://www.eventbrite.com/organizations/events/all",
  "color": "#F05537",
  "tips": [
    "Eventbrite charges in the currency set for the event and cannot convert. The first time you save a paid ticket it asks for the payout country and currency: press Continue if they are right, or set them under Payments & tax. Paid tickets in a currency Eventbrite does not take (such as naira) cannot be sold there: their price is left for you to decide.",
    "Press “Save and continue” on the first page and “Save” on the ticket yourself: Iventis fills the boxes, you check and save.",
    "On the Publish page Eventbrite opens Tags only once a category is picked. Pick the category that fits your topic if Iventis left it empty, then press “Fill again” to add your tags. Eventbrite suggests a few tags of its own; remove any you don't want. Then press “Publish now”."
  ],
  "limits": {
    "title": 75,
    "summary": 140
  },
  "pages": [
    {
      "id": "build",
      "name": "Build event page",
      "match": {
        "url": "^/manage/events/",
        "selector": "[data-testid=EventOverviewSection]"
      }
    },
    {
      "id": "tickets",
      "name": "Add tickets",
      "match": {
        "url": "^/manage/events/\\d+/tickets"
      }
    },
    {
      "id": "publish",
      "name": "Publish",
      "match": {
        "url": "^/manage/events/\\d+/preview_publish",
        "selector": "#eventSearchSettingsType"
      }
    }
  ],
  "fields": [
    {
      "field": "open-overview",
      "label": "Open “Event Overview”",
      "page": "build",
      "kind": "click",
      "find": {
        "testId": "EventOverviewSection"
      },
      "driftExempt": true
    },
    {
      "field": "title",
      "label": "Event title",
      "page": "build",
      "source": "event.title",
      "kind": "text",
      "find": {
        "selector": "#details-form-event-title",
        "label": "^Event title"
      },
      "waitMs": 3000,
      "transform": [
        {
          "name": "text",
          "maxLength": 75,
          "singleLine": true
        }
      ]
    },
    {
      "field": "summary",
      "label": "Summary",
      "page": "build",
      "source": "event.summary",
      "kind": "textarea",
      "find": {
        "selector": "#details-form-summary",
        "label": "^Summary"
      },
      "waitMs": 3000,
      "transform": [
        {
          "name": "text",
          "maxLength": 140,
          "singleLine": true,
          "stripHtml": true
        }
      ]
    },
    {
      "field": "open-when",
      "label": "Open “Date and location”",
      "page": "build",
      "kind": "click",
      "find": {
        "testId": "DateAndVenueSection"
      },
      "driftExempt": true
    },
    {
      "field": "single-event",
      "label": "Single event",
      "page": "build",
      "kind": "click",
      "find": {
        "selector": "input[data-testid=single-event-type]"
      },
      "waitMs": 3000,
      "optional": true,
      "driftExempt": true
    },
    {
      "field": "start-date",
      "label": "Start date",
      "page": "build",
      "source": "event.startDate",
      "kind": "calendar",
      "find": {
        "selector": "#form-start-date-field",
        "label": "^Start date"
      },
      "waitMs": 3000
    },
    {
      "field": "start-time",
      "label": "Start time",
      "page": "build",
      "source": "event.startTime",
      "kind": "combobox",
      "find": {
        "selector": "#form-start-time-field",
        "label": "^Start time"
      },
      "transform": [
        {
          "name": "time",
          "format": "h:mm A"
        }
      ]
    },
    {
      "field": "end-date",
      "label": "End date",
      "page": "build",
      "source": "event.endDate",
      "kind": "calendar",
      "find": {
        "selector": "#form-end-date-field",
        "label": "^End date"
      }
    },
    {
      "field": "end-time",
      "label": "End time",
      "page": "build",
      "source": "event.endTime",
      "kind": "combobox",
      "find": {
        "selector": "#form-end-time-field",
        "label": "^End time"
      },
      "transform": [
        {
          "name": "time",
          "format": "h:mm A"
        }
      ]
    },
    {
      "field": "at-venue",
      "label": "Location type: Venue",
      "page": "build",
      "kind": "click",
      "find": {
        "selector": "button[aria-label='Venue location type']"
      },
      "when": {
        "source": "event.format",
        "oneOf": [
          "in_person",
          "hybrid"
        ]
      },
      "driftExempt": true
    },
    {
      "field": "online",
      "label": "Location type: Online event",
      "page": "build",
      "kind": "click",
      "find": {
        "selector": "button[aria-label='Online location type']"
      },
      "when": {
        "source": "event.format",
        "equals": "online"
      },
      "driftExempt": true
    },
    {
      "field": "location",
      "label": "Location",
      "page": "build",
      "kind": "autocomplete",
      "find": {
        "selector": "#VenueLocationField",
        "label": "^Location"
      },
      "waitMs": 3000,
      "transform": [
        {
          "name": "template",
          "template": "{{event.venueName}}, {{event.address}}, {{event.city}}"
        }
      ],
      "when": {
        "source": "event.format",
        "oneOf": [
          "in_person",
          "hybrid"
        ]
      }
    },
    {
      "field": "open-overview-text",
      "label": "Open “Overview”",
      "page": "build",
      "kind": "click",
      "find": {
        "testId": "AboutThisEventSection"
      },
      "driftExempt": true
    },
    {
      "field": "description",
      "label": "Overview",
      "page": "build",
      "source": "event.description",
      "kind": "richtext",
      "find": {
        "selector": "[data-testid=TextModuleFormRoot] [contenteditable=true]",
        "label": "^Enter your text"
      },
      "waitMs": 3000
    },
    {
      "field": "open-ticket",
      "label": "Open a new ticket",
      "page": "tickets",
      "kind": "click",
      "find": {
        "selector": "button[data-heap-id=CTA_for_Free_Ticket_click]"
      },
      "waitMs": 5000,
      "optional": true,
      "driftExempt": true
    },
    {
      "field": "ticket-type",
      "label": "Ticket type (Paid or Free)",
      "page": "tickets",
      "source": "tickets.0.free",
      "kind": "radio",
      "find": {
        "name": "ticketType"
      },
      "waitMs": 5000,
      "transform": [
        {
          "name": "boolean",
          "yes": "free",
          "no": "paid"
        }
      ]
    },
    {
      "field": "ticket-name",
      "label": "Ticket name",
      "page": "tickets",
      "source": "tickets.0.name",
      "kind": "text",
      "find": {
        "selector": "#ticket-name",
        "name": "ticketName"
      },
      "transform": [
        {
          "name": "text",
          "maxLength": 50,
          "singleLine": true
        }
      ]
    },
    {
      "field": "quantity",
      "label": "Available quantity",
      "page": "tickets",
      "source": "tickets.0.capacity",
      "kind": "text",
      "find": {
        "selector": "#ticket-quantity",
        "name": "quantity"
      }
    },
    {
      "field": "price",
      "label": "Price",
      "page": "tickets",
      "source": "tickets.0.priceMinor",
      "kind": "text",
      "find": {
        "selector": "#ticket-cost",
        "name": "cost"
      },
      "when": [
        {
          "source": "tickets.0.free",
          "equals": false
        },
        {
          "source": "tickets.0.currency",
          "oneOf": [
            "USD",
            "GBP",
            "EUR",
            "CAD",
            "AUD",
            "NZD",
            "SGD",
            "HKD",
            "CHF",
            "SEK",
            "NOK",
            "DKK",
            "PLN",
            "CZK",
            "ILS",
            "MXN",
            "BRL",
            "ARS",
            "PHP",
            "MYR",
            "THB"
          ]
        }
      ],
      "transform": [
        {
          "name": "money",
          "decimals": 2,
          "thousands": true
        }
      ]
    },
    {
      "field": "organizer",
      "label": "Organizer profile",
      "page": "publish",
      "source": "organiser.workspace",
      "kind": "select",
      "find": {
        "selector": "#eventOrganizerId",
        "name": "organizer.id",
        "label": "^Organizer"
      },
      "waitMs": 5000,
      "optional": true,
      "soleOption": true
    },
    {
      "field": "event-type",
      "label": "Event type",
      "page": "publish",
      "source": "event.category",
      "kind": "select",
      "find": {
        "selector": "#eventSearchSettingsType",
        "name": "event.eventType"
      },
      "waitMs": 5000,
      "transform": [
        {
          "name": "map",
          "table": {
            "conference": "Conference",
            "meetup": "Meeting or Networking Event",
            "workshop": "Class, Training, or Workshop",
            "concert": "Concert or Performance",
            "party": "Party or Social Gathering",
            "panel": "Seminar or Talk"
          }
        }
      ]
    },
    {
      "field": "event-category",
      "label": "Event category",
      "page": "publish",
      "source": "event.category",
      "kind": "select",
      "find": {
        "selector": "#eventSearchSettingsCategory",
        "name": "event.eventTopic"
      },
      "transform": [
        {
          "name": "map",
          "table": {
            "concert": "Music",
            "party": "Community & Culture"
          }
        }
      ],
      "waitMs": 5000
    },
    {
      "field": "tags",
      "label": "Tags",
      "page": "publish",
      "source": "event.tags",
      "kind": "tags",
      "find": {
        "selector": "#eventTags",
        "name": "event.tags",
        "label": "^Add search keywords"
      },
      "waitMs": 3000
    }
  ],
  "success": {
    "match": {
      "url": "^/myevent/\\d+/invite-and-promote",
      "text": "you published an event"
    },
    "idPattern": "/myevent/(\\d+)/",
    "listingUrlTemplate": "https://www.eventbrite.com/e/{{id}}"
  },
  "baseline": {
    "build": {
      "controlCount": 15,
      "anchors": [
        {
          "field": "title",
          "present": true,
          "kind": "text",
          "label": "Event title*",
          "later": true
        },
        {
          "field": "summary",
          "present": true,
          "kind": "textarea",
          "label": "Summary*",
          "later": true
        },
        {
          "field": "start-date",
          "present": true,
          "kind": "text",
          "label": "Start date",
          "later": true
        },
        {
          "field": "start-time",
          "present": true,
          "kind": "combobox",
          "label": "Start time",
          "later": true
        },
        {
          "field": "end-date",
          "present": true,
          "kind": "text",
          "label": "End date",
          "later": true
        },
        {
          "field": "end-time",
          "present": true,
          "kind": "combobox",
          "label": "End time",
          "later": true
        },
        {
          "field": "location",
          "present": true,
          "kind": "combobox",
          "label": "Location*",
          "later": true
        },
        {
          "field": "description",
          "present": true,
          "kind": "richtext",
          "label": null,
          "later": true
        }
      ]
    },
    "tickets": {
      "controlCount": 0,
      "anchors": [
        {
          "field": "ticket-type",
          "present": true,
          "kind": "radio",
          "label": null,
          "later": true
        },
        {
          "field": "ticket-name",
          "present": true,
          "kind": "text",
          "label": "Name * (required)",
          "later": true
        },
        {
          "field": "quantity",
          "present": true,
          "kind": "tel",
          "label": "Available quantity * (required)",
          "later": true
        },
        {
          "field": "price",
          "present": true,
          "kind": "text",
          "label": "Price * (required)",
          "later": true
        }
      ]
    },
    "publish": {
      "controlCount": 15,
      "anchors": [
        {
          "field": "organizer",
          "present": true,
          "kind": "select",
          "label": "Organizer*"
        },
        {
          "field": "event-type",
          "present": true,
          "kind": "select",
          "label": "Type"
        },
        {
          "field": "event-category",
          "present": true,
          "kind": "select",
          "label": "Category"
        },
        {
          "field": "tags",
          "present": true,
          "kind": "combobox",
          "label": "Add search keywords to your event"
        }
      ]
    }
  },
  "attendees": {
    "urlTemplate": "https://www.eventbrite.com/myevent/{{id}}/reports/attendees",
    "page": {
      "url": "^/myevent/\\d+/reports/attendees",
      "selector": "[data-testid=export-button]"
    },
    "idPattern": "/myevent/(\\d+)/reports/attendees",
    "waitMs": 20000,
    "export": {
      "run": {
        "clicks": [
          {
            "testId": "export-button"
          },
          {
            "selector": "input[name=attendees-export-format][value=csv]"
          },
          {
            "selector": "button[data-heap-id=reports-attendees-export-drawer-submit]"
          }
        ],
        "waitMs": 90000
      },
      "fileHosts": [
        "eb-reporting-export-report-data-prod.s3.amazonaws.com"
      ],
      "columns": {
        "ref": "^Barcode number$",
        "orderRef": "^Order ID$",
        "firstName": "^Attendee first name$",
        "lastName": "^Attendee last name$",
        "email": "^Attendee email$",
        "phone": "^Phone number$",
        "ticket": "^Ticket type$",
        "orderedAt": "^Order date$",
        "amountPaid": "^Ticket price$",
        "currency": "^Currency$"
      },
      "answers": "rest",
      "ignore": [
        "^Event (name|ID|start date|start time|timezone|location)$",
        "^Ticket (quantity|tier)$",
        "^Buyer (first name|last name|email)$",
        "^Purchaser (city|state|country)$",
        "^Seating location \\d$",
        "^Guest$"
      ]
    },
    "absentMeansCancelled": true
  }
}
```

### B1. Build event page (`build`)

Eventbrite's editor is one page, `/manage/events/create` (and `/manage/events/<id>/...` once saved), made of cards: "Event Overview" (title, summary), "Date and location", "Overview" (the long text). Each card's boxes are `display:none` until the card is clicked, and opening one card closes the others. So:
- **click rules open each card** right before its boxes (`open-overview` → `[data-testid=EventOverviewSection]`, `open-when` → `DateAndVenueSection`, `open-overview-text` → `AboutThisEventSection`), all `driftExempt`;
- title `#details-form-event-title` (max 75) and summary `#details-form-summary` (max 140), with `truncate` transforms;
- **Single event** `input[data-testid=single-event-type]` (optional: only on new events);
- dates are `calendar` boxes (`#form-start-date-field`, `#form-end-date-field`); times are `combobox` lists in 30-minute steps, written "h:mm A" (`time` transform);
- the **location type** is a toggle group: `button[aria-label='Venue location type']` when `event.format` is in_person or hybrid, `button[aria-label='Online location type']` when online. For an online event Eventbrite shows no address box ("Online events have unique event pages where you can add links to livestreams and more"): the organiser adds the stream link on Eventbrite's online event page after publishing;
- location `#VenueLocationField` (`autocomplete`) from "venue, address, city", only for in-person/hybrid, `waitMs` 3000 (Google's suggestions take a moment);
- the overview is a Lexical editor: `[data-testid=TextModuleFormRoot] [contenteditable=true]` (`richtext`).

The organiser presses **Save and continue**. Eventbrite saves the draft and moves to `/manage/events/<id>/tickets`.

### B2. Add tickets (`tickets`)

- `open-ticket` clicks the "Free"/"Paid" card `button[data-heap-id=CTA_for_Free_Ticket_click]` (optional: once a ticket exists the cards are gone and the organiser opens the form with "Add tickets");
- `ticket-type`: the radio group `name=ticketType` (values free/paid/donation) from `tickets.0.free` through a `boolean` transform (`true` → "free", `false` → "paid");
- `#ticket-name` (max 50), `#ticket-quantity`;
- `#ticket-cost` only when the ticket is paid **and** its currency is one Eventbrite takes (the list in the rule). Eventbrite charges in the event's currency and **cannot convert**: filling ₦5,000 into a `$` box would sell the ticket for $5,000. The `money` transform uses `thousands: true` because Eventbrite reformats "2500" as "2,500.00";
- sales start and end are left as Eventbrite fills them (on sale now until the event starts). Its "Pricing method" (Fixed / Dynamic) is left on Fixed.

The organiser presses **Save**. The first time a paid ticket is saved on an account, Eventbrite asks for the **payout country and currency** (often fixed by the account, all greyed out). The organiser presses Continue. A tip says so.

### B3. Publish (`publish`, `/manage/events/<id>/preview_publish`)

- **Organizer profile** `#eventOrganizerId`: a `<select>` of the account's organiser profiles. `soleOption: true` picks the only one; with several, the one named like the workspace; optional.
- **Type** `#eventSearchSettingsType` from the category through a `map` (meetup → "Meeting or Networking Event", conference → Conference, workshop → "Class, Training, or Workshop", concert → "Concert or Performance", party → "Party or Social Gathering", panel → "Seminar or Talk").
- **Category** `#eventSearchSettingsCategory` (Eventbrite's *topic*: Music, Business & Professional…) only for concert → Music and party → "Community & Culture". Anything else is left for the organiser ("The platform has no option matching"): a workshop could be about anything.
- **Tags** `#eventTags` (`tags`), from `event.tags`, `waitMs` 3000. Eventbrite keeps it **disabled until a category is chosen**, then adds about five tags of its own made from the title (for example "lagosproductsummit"), up to 10 in all. When Iventis left the category to the organiser, Tags shows "This box is hidden until another answer is given": they pick the category and press **Fill again**.
- Public/Private, "Publish now / Schedule", and the refund policy are left to the organiser, as is the **Publish now** button (D-70).

### B4. The published page (`success`)

After Publish, Eventbrite goes to `/myevent/<id>/invite-and-promote/?isImmediatelyPostPublish=true` and says "You published an event". `success.match` recognises that, `idPattern` `/myevent/(\d+)/` takes the id, and the listing's address is `https://www.eventbrite.com/e/{{id}}` (Eventbrite redirects it to the event's named page).

### B5. Reading guests (`attendees`)

- Where: Reporting → Event Reports → Attendees, `/myevent/<id>/reports/attendees` (`url` template with `{{id}}`, `match` on the path and `[data-testid=export-button]`). One row per attendee.
- The page's table and its data stop at 25 rows ("Export to view full report"). The old `/orders-csv/` is one row per order. Only the export is complete, so there is **no table rule**.
- `export.run`: `[data-testid=export-button]` (opens the drawer), the CSV radio (`input[name=attendees-export-format][value=csv]`, remembered per account), then `button[data-heap-id=reports-attendees-export-drawer-submit]`. `run.waitMs` 90000 (Eventbrite took about 40 seconds for 42 rows). The page itself gets `waitMs` 20000 to load.
- `fileHosts`: `eb-reporting-export-report-data-prod.s3.amazonaws.com`.
- `columns` (exact headings): ref = "Barcode number" (unique per attendee), orderRef = "Order ID", "Attendee first name", "Attendee last name", "Attendee email", "Phone number", "Ticket type", "Order date" ("2026-07-30 23:23:41"), amountPaid = "Ticket price" ("0.00"), "Currency". `answers: "rest"` with `ignore` for Eventbrite's own columns: event name/ID/dates/location, ticket quantity/tier, buyer name/email, purchaser city/state/country, seating locations, Guest. What is left are the organiser's order-form questions.
- `absentMeansCancelled: true` (A6).

Tested on a client's real event with permission (headers and counts only; the file was never kept): 42 rows caught, 41 people read, 1 skipped (no email), nothing left in Downloads.

### B6. Tips

`tips` are shown in the side panel above "List on Eventbrite": the currency and payout window, "press Save yourself", and the category/Fill again/Publish now order.

### B7. Status and sync

`status` is `draft` while recording (never served), `published` when every step, the success page, the attendee rule and the baseline are done. Then:

```bash
npm run packs:sync --workspace backend
```

prints `✓ eventbrite.json  eventbrite 2026-12-23.2`. The running app must be built with the same `@iventis/site-pack` the pack uses: an older build rejects new kinds or fields, logs `[extension] site pack eventbrite is invalid and was skipped`, and offers only the practice platform. Rebuild (`npx next build` in `frontend`) and restart.

Every change to the pack changes `version` (same date, next number).

---

## Part C: "Open the extension" from the web app

Organisers start in Iventis, not in the browser's toolbar. On the event page (Where it's listed, and Your own website and forms) a button opens the side panel on that event.

A web page can't open an extension. But the extension's `connect.js` runs on Iventis pages (guide 16), and Chrome lets an extension open its side panel **during a click**. So:

1. The page posts `{ source: "iventis-app", type: "open-panel", eventId }` to its own window when the organiser clicks.
2. `connect.ts` receives it (only from this window and origin) and sends `panel:open` to the service worker at once, still inside the click:

```ts
  if (data.type === "open-panel") {
    const eventId = typeof (data as { eventId?: unknown }).eventId === "string" ? (data as { eventId: string }).eventId : null;
    // Sent at once, inside the organiser's click: Chrome only opens the side panel for a click.
    send({ type: "panel:open", eventId }).then(
      () => post({ type: "panel-opened" }),
      (err) => post({ type: "panel-failed", message: err instanceof Error ? err.message : "The extension couldn't open." }),
    );
    return;
  }
```

3. The service worker opens the panel **before any `await`** (after an await the click no longer counts) and remembers the event in session storage:

```ts
    case "panel:open": {
      // Only the Iventis web app's own pages. sidePanel.open must run before any await, while the
      // organiser's click still counts as theirs (Chrome passes the click along with the message).
      if (!sender.url || new URL(sender.url).origin !== appOrigin || tabId === undefined) throw new Error("Not from the Iventis app.");
      const opening = chrome.sidePanel.open({ tabId });
      await chrome.storage.session.set({ [KEYS.panelEvent]: message.eventId });
      await opening;
      return null;
    }
```

   (`messages.ts`: `| { type: "panel:open"; eventId: string | null }`; `state.ts` `KEYS`: `panelEvent: "panelEvent",`.)

4. The side panel (`sidepanel/App.tsx`) shows that event once, then forgets the request:

```tsx
  // "Open the extension" on an event in the web app: show that event (once), then forget the request.
  const panelEvent = useStored<string | null>("session", KEYS.panelEvent, null);
  useEffect(() => {
    if (!panelEvent || !connection) return;
    void chrome.storage.session.remove(KEYS.panelEvent);
    setShowRecorder(false);
    send<ExtensionEvent[]>({ type: "events:list" })
      .then((events) => setEvent(events.find((e) => e.id === panelEvent) ?? null))
      .catch(() => {});
  }, [panelEvent, connection]);
```

5. The web app's button (`frontend/src/components/app/extension.tsx`) pings the extension (`connect.js` answers "hello" with whether it is connected). Connected: a dark pill **Open the extension** with a gold puzzle icon. Installed but not connected: **Connect the extension**. Not installed: **Get the extension** (both go to `/extension/connect`).

```tsx
// frontend/src/components/app/extension.tsx (part)
/**
 * One button that opens the extension's side panel on this event. The page
 * can't open an extension itself: the extension's script on this page passes
 * the click on, and Chrome opens the panel because the organiser clicked.
 */
export function OpenExtension({ eventId, className = "" }: { eventId: string; className?: string }) {
  const [found, setFound] = useState<Found>({ state: "looking" });
  const [handler] = useState(() => (data: Record<string, unknown>) => {
    if (data.type === "hello") setFound({ state: "found", ...(data as unknown as Hello) });
    if (data.type === "panel-failed") toast(String(data.message ?? "The extension couldn’t open."));
  });
  useExtensionMessages(handler);

  useEffect(() => {
    let tries = 0;
    const timer = setInterval(() => {
      tries += 1;
      postToExtension({ type: "ping" });
      if (tries >= 6) {
        clearInterval(timer);
        setFound((f) => (f.state === "looking" ? { state: "missing" } : f));
      }
    }, 400);
    postToExtension({ type: "ping" });
    return () => clearInterval(timer);
  }, []);

  const base = `inline-flex h-10 items-center gap-2 rounded-full px-4 text-sm font-semibold ${className}`;
  if (found.state === "found" && found.connected) {
    return (
      <button type="button" onClick={() => postToExtension({ type: "open-panel", eventId })} className={`${base} bg-forest-900 text-white hover:bg-forest-800`}>
        <i className="fa-solid fa-puzzle-piece text-gold-400" />
        Open the extension
      </button>
    );
  }
  return (
    <Link href="/extension/connect" className={`${base} bg-white text-forest-900 ring-1 ring-forest-900/15 hover:bg-paper`}>
      <i className="fa-solid fa-puzzle-piece" />
      {found.state === "found" ? "Connect the extension" : found.state === "looking" ? "Extension" : "Get the extension"}
    </Link>
  );
}
```

It is placed in the event page's "Where it's listed" header, next to Sync settings, in one row (`frontend/src/app/(app)/events/[id]/page.tsx`: `<OpenExtension eventId={e.id} />`).

---

## Part D: the on-page look (white, never blue)

Owner's rule: the extension's cards on platforms' pages have **white** backgrounds, and no blue text anywhere. Platforms' own pages (Eventbrite's blue links, its green "View Exports" toast) are theirs and stay as they are.

- `extension/src/onpage/panel-css.ts`: the filling panel, the guest card and the recorder bar are white cards (white background, 1px `#E6E1D6` border, 14px radius, soft shadow), forest-green text (`#0F2A22`), gold primary buttons, green and amber notices, links forest green:

```ts
// extension/src/onpage/panel-css.ts
/**
 * Styles of the on-page panel, inside its shadow root (so they only apply to
 * the panel). A white card with Iventis's colours: forest-green text, gold
 * mark and main button, brand green for "done", amber for "check this".
 * Never blue: links are forest-green and underlined, so nothing here looks
 * like the platform's own links.
 * System fonts here: the panel lives on the platform's page, where the
 * extension's bundled fonts aren't loaded.
 */
export const PANEL_CSS = `
:host { all: initial; }
* { box-sizing: border-box; }
.wrap { font: 14px/1.45 Roboto, "Segoe UI", system-ui, -apple-system, Helvetica, Arial, sans-serif; color: #12302F; }
.card { width: 320px; max-height: min(70vh, 560px); overflow: auto; background: #fff; border-radius: 18px;
  box-shadow: 0 24px 50px -20px rgba(6,32,31,.35), 0 0 0 1px rgba(12,49,48,.1); }
header { display: flex; align-items: center; justify-content: space-between; padding: 12px 12px 10px 14px;
  border-bottom: 1px solid #E2E9E7; position: sticky; top: 0; background: #fff; }
.brand { display: flex; align-items: center; gap: 8px; min-width: 0; }
.mark { display: grid; place-items: center; width: 24px; height: 24px; border-radius: 999px; background: #E8B04B; color: #06201F; flex: none; }
.mark svg { transform: rotate(-12deg); }
.word { font: 700 17px/1 "K2D", Roboto, system-ui, sans-serif; letter-spacing: -.01em; color: #0C3130; }
.chip { font-size: 11px; font-weight: 600; padding: 3px 8px; border-radius: 999px; background: #F5F1E8; color: #2F4A50;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 150px; }
.iconBtn { all: unset; cursor: pointer; display: grid; place-items: center; width: 28px; height: 28px; border-radius: 8px; color: #5D7275; }
.iconBtn:hover, .iconBtn:focus-visible { background: #F5F1E8; color: #0C3130; }
.body { padding: 12px 14px 14px; display: flex; flex-direction: column; gap: 10px; }
p { margin: 0; }
.lead { font-weight: 600; display: flex; align-items: center; gap: 8px; }
.row { display: flex; align-items: center; gap: 8px; }
.muted { color: #5D7275; }
.small { font-size: 12px; color: #5D7275; }
.warnText { color: #8A5F0D; }
.ok { display: grid; place-items: center; width: 22px; height: 22px; border-radius: 999px; background: #2FB683; color: #06201F; flex: none; }
.icon { display: inline-grid; place-items: center; flex: none; }
.check { background: #FBF0D9; border: 1px solid rgba(232,176,75,.55); border-radius: 12px; padding: 10px 12px; }
.check .label { font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: .04em; color: #8A5F0D; margin-bottom: 6px; }
.check ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.check li { display: flex; flex-direction: column; }
.linkish { all: unset; cursor: pointer; font-weight: 600; color: #0C3130; text-decoration: underline; text-decoration-color: rgba(12,49,48,.35); text-underline-offset: 2px; }
.linkish:hover, .linkish:focus-visible { text-decoration-color: #E8B04B; }
.why { font-size: 12px; color: #5D7275; }
.notice { display: flex; gap: 10px; padding: 10px 12px; border-radius: 12px; }
.notice b { display: block; margin-bottom: 2px; }
.notice p { font-size: 13px; color: #2F4A50; }
.notice.warn { background: #FBF0D9; border: 1px solid rgba(232,176,75,.55); color: #8A5F0D; }
.notice.good { background: #EBF8F2; border: 1px solid rgba(47,182,131,.45); color: #086244; }
.notice .icon { margin-top: 2px; }
.actions { display: flex; gap: 8px; }
.btn { all: unset; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; gap: 6px; height: 36px; padding: 0 14px;
  border-radius: 10px; font-weight: 600; font-size: 13px; background: #fff; color: #0C3130; box-shadow: inset 0 0 0 1px #E2E9E7; }
.btn:hover, .btn:focus-visible { background: #F5F1E8; }
.btn.primary { background: #E8B04B; color: #06201F; box-shadow: none; }
.btn.primary:hover, .btn.primary:focus-visible { background: #F0C977; }
.btn.ghost { background: transparent; color: #5D7275; box-shadow: none; }
.btn.ghost:hover, .btn.ghost:focus-visible { background: #F5F1E8; color: #0C3130; }
.foot { font-size: 12px; color: #5D7275; border-top: 1px solid #E2E9E7; padding-top: 10px; }
.pill { all: unset; cursor: pointer; display: inline-flex; align-items: center; gap: 8px; padding: 8px 14px 8px 8px; border-radius: 999px;
  background: #fff; color: #0C3130; font-weight: 600; font-size: 13px; box-shadow: 0 12px 30px -12px rgba(6,32,31,.35), 0 0 0 1px rgba(12,49,48,.1); }
.pill .mark { width: 22px; height: 22px; }
.spinner { width: 16px; height: 16px; border-radius: 999px; border: 2px solid #E2E9E7; border-top-color: #E8B04B; animation: spin .8s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .spinner { animation: none; } }
`;
```

- `extension/src/onpage/toast.ts` (the guest card) uses the same CSS:

```ts
// extension/src/onpage/toast.ts
/**
 * The small card Iventis shows on a platform's attendee page while it reads
 * the guests (two-way listing, D-72): "Reading your guests…", then what was
 * brought in, or what went wrong. Bottom-right, like the filling panel, in a
 * closed shadow root with the same styles; text only ever goes in as text.
 */
import { h, icon } from "./panel.ts";
import { PANEL_CSS } from "./panel-css.ts";

export type ToastState =
  | { status: "reading"; page: number }
  | { status: "saving"; people: number }
  | { status: "done"; lines: string[]; good: boolean }
  | { status: "failed"; message: string };

export type ToastOptions = { platformName: string; eventTitle: string; onOpenGuests: () => void };

const TOAST_CSS = `${PANEL_CSS}
.card { width: 300px; }
.body { gap: 8px; }
.lines { margin: 0; padding: 0 0 0 18px; display: flex; flex-direction: column; gap: 2px; font-size: 13px; color: #2F4A50; }
`;

export function createToast(options: ToastOptions) {
  const host = document.createElement("div");
  host.id = "iventis-toast-host";
  host.style.cssText = "all: initial; position: fixed; right: 16px; bottom: 16px; z-index: 2147483646;";
  const root = host.attachShadow({ mode: "closed" });
  const style = document.createElement("style");
  style.textContent = TOAST_CSS;
  const container = h("div", { class: "wrap" });
  root.append(style, container);
  document.documentElement.append(host);

  let state: ToastState = { status: "reading", page: 1 };
  let timer: ReturnType<typeof setTimeout> | undefined;

  function body(): HTMLElement {
    switch (state.status) {
      case "reading":
        return h("div", { class: "body" },
          h("p", { class: "lead row" }, h("span", { class: "spinner" }), state.page > 1 ? `Reading your guests… page ${state.page}` : "Reading your guests…"),
          h("p", { class: "small" }, `"${options.eventTitle}" on ${options.platformName}. Leave this tab open for a moment.`),
        );
      case "saving":
        return h("div", { class: "body" }, h("p", { class: "lead row" }, h("span", { class: "spinner" }), `Saving ${state.people} ${state.people === 1 ? "person" : "people"} to Iventis…`));
      case "done":
        return h("div", { class: "body" },
          h("div", { class: `notice ${state.good ? "good" : "warn"}` }, icon(state.good ? "check" : "alert"), h("div", {},
            h("b", {}, state.good ? "Guests brought in" : "Read, with a problem"),
            h("ul", { class: "lines" }, ...state.lines.map((l) => h("li", {}, l))),
          )),
          h("div", { class: "actions" }, h("button", { class: "btn", type: "button", onclick: options.onOpenGuests }, icon("users", 14), "See them in Iventis")),
        );
      case "failed":
        return h("div", { class: "body" },
          h("div", { class: "notice warn" }, icon("alert"), h("div", {}, h("b", {}, "Couldn't read the guests"), h("p", {}, state.message))),
        );
    }
  }

  function draw() {
    container.replaceChildren(
      h("div", { class: "card", role: "status", "aria-live": "polite" },
        h("header", {},
          h("div", { class: "brand" }, h("span", { class: "mark" }, icon("ticket", 14)), h("span", { class: "word" }, "iventis"), h("span", { class: "chip" }, options.platformName)),
          h("button", { class: "iconBtn", type: "button", "aria-label": "Close", onclick: () => remove() }, icon("close", 14)),
        ),
        body(),
      ),
    );
  }

  function remove() {
    clearTimeout(timer);
    host.remove();
  }

  draw();
  return {
    set(next: ToastState, closeAfterMs?: number) {
      state = next;
      draw();
      clearTimeout(timer);
      if (closeAfterMs) timer = setTimeout(remove, closeAfterMs);
    },
    remove,
  };
}
```

- `extension/src/ui/theme.css`: `body { … background: #fff; }` (was the paper colour), so the side panel, popup and options are white too.

Check for blue: `grep -rniE "blue|#1d4ed8|#2563eb|#3b82f6|rgb\(37, ?99, ?235" extension/src` finds nothing.

---

## Part E: tests

Engine tests in `extension/tests/engine.test.ts` (jsdom), added by this guide:
- "conditions": a list holds only when every condition does;
- "checks a box that shows only after a click (later) when it gets there, and stops the step if it changed";
- "boxes that behave like Eventbrite's Publish step": a category list whose options arrive late, a tags box that is off until a category is picked and then replaced, the platform's own suggested tag already there; then the platform refusing a tag over its limit.

Reading tests in `extension/tests/read.test.ts`: a button export (the buttons are pressed in order and the caught file is read), and a missing export button (falls back or says so).

`packages/site-pack/tests/site-pack.test.ts`: `later` anchors are left out of the up-front check, and `checkLaterBox` says what changed.

Backend (`backend/tests/attendees.test.ts`): a complete export without someone cancels them, through the normal rules.

```bash
cd packages/site-pack && npx vitest run && npx tsc --noEmit
cd ../../extension && npx vitest run && npx tsc --noEmit && npm run build
cd ../backend && npx vitest run
```

When this guide was written: site-pack 33, extension 30, backend 190.

---

## Part F: recording the baseline

1. Load the extension with **Developer details** on (Options).
2. List an in-person event with a paid ticket in USD on Eventbrite (so the venue and price boxes take part).
3. On each step, after the fill, press **Copy this step's fingerprint** in the side panel and paste it into `baseline` under the step's id.
4. Set `label` to `null` on anchors whose label changes by itself (A4, step 6).
5. Change `version`, run `packs:sync`.

What it gives on Eventbrite:
- `build`: every box `later` (title, summary, the four date/time boxes, location, overview), `controlCount` 15;
- `tickets`: every box `later` (they show after "Paid"/"Free"), `controlCount` 0;
- `publish`: four boxes visible at load (organizer, type, category, tags), `controlCount` 15.

An online event's fill leaves the venue anchors out of its own fingerprint (their `when` doesn't hold), so the same baseline serves both.

---

## Part G: try it

1. Rebuild and reload the extension; run `packs:sync`; restart the app if it was built before this guide.
2. In Iventis, open an online event (the demo "UX Workshop: Research Sprints") → **Open the extension** → **List on Eventbrite**. Chrome asks for eventbrite.com once.
3. Build page: everything green, "Online event" selected, the panel says "This step looks the same as when it was recorded." Press **Save and continue**.
4. Tickets: the ticket is filled. A naira price is left for you (amber). Press **Save**, then Continue in "Country & currency" if Eventbrite asks.
5. Publish: organiser profile and type filled; category left (amber) for a workshop; tags "hidden until another answer". Pick a category, press **Fill again**: your tags appear next to Eventbrite's suggestions. Press **Publish now** only on a test account, and delete the event afterwards.
6. On a live listing with bookings: **Bring in guests**. The attendee report opens, "Export" is pressed, about 40 seconds later the card says how many came in. Downloads stays empty.

Deleting a test event: Events → the event's "…" → Delete, or, from a page on eventbrite.com while signed in, `DELETE /api/v3/events/<id>/` with the `X-CSRFToken` header (from the `csrftoken` cookie). Check it says `"status":"deleted"`.

## Part H: running the engine on a live page while recording

While writing rules, you don't want to rebuild and reload the extension for every change. Bundle the engine and the pack into one script and run it in the page with DevTools (or any tool that runs a script in a tab):

```ts
// extension/src/__probe.ts  (temporary: delete it after building)
import { fillPage } from "./engine/fill.ts";
import { detectPage } from "./engine/detect.ts";
import { sitePackSchema } from "@iventis/site-pack";
import raw from "../../backend/site-packs/eventbrite.json";
const pack = sitePackSchema.parse(raw);
(window as any).__iv = {
  page: () => detectPage(document, new URL(location.href), pack)?.id ?? null,
  fill: async (source: any) => {
    const p = detectPage(document, new URL(location.href), pack);
    return p ? fillPage(document, pack, p, source) : "no page";
  },
};
```

```bash
cd extension
npx esbuild src/__probe.ts --bundle --format=iife --outfile=../probe.js
rm src/__probe.ts
```

Paste `probe.js` into the page's console, then run `await __iv.fill(source)` with a listing source: get one for any event from the app while signed in, `GET /api/v1/extension/events/<id>/listing-source?platform=practice` (a draft pack isn't served, but the source is the same for every platform), and change `platform`. Never keep `probe.js` in the repository.

## What can go wrong

| What you see | Why | Fix |
|---|---|---|
| Only "Practice platform" in the side panel | The pack is `draft`, not synced, or the running app is older than the pack. | Set `published`, `packs:sync`, rebuild and restart the app (B7). |
| Dates show, then vanish after Save | The date was typed into a calendar box. | Kind `calendar`. |
| The overview text is there two or three times | The editor took the text and the paste fallback ran too. | Use this guide's `setRichText`. |
| "Online event" switched off again | A toggle pressed twice. | `press` leaves a selected toggle alone (A1). |
| Type/Category "no matching option" though the option exists | The options arrived after the fill tried. | `waitMs` on the select rule (A2). |
| Tags "hidden until another answer is given" | Eventbrite enables Tags only after a category. | Pick the category, press Fill again. |
| "This box changed since Iventis learned the page…" | A `later` box's label or kind changed: Eventbrite redesigned the step. | Re-record the step (Part F); fix the rule if the box moved. |
| Price left empty | The ticket is in a currency Eventbrite doesn't take (naira). | Intended; the tip explains. |
| "Bring in guests" ends with "export not found" | Not on the attendee report page, or Eventbrite moved the button. | Check `attendees.match` and `run.clicks` on the live page. |
| The export never arrives | `fileHosts` not allowed, or Eventbrite took longer than `waitMs`. | Press Bring in guests again (the side panel asks for the hosts); raise `waitMs`. |
| A file is left in Downloads | The download finished before it was caught. | `downloads.ts` removes finished files too; check the `downloads` permission is in the manifest. |

## Checklist

- [ ] `calendar`, `autocomplete`, `tags` kinds; `when` lists; `later` anchors and `checkLaterBox`; `changed` reason.
- [ ] Button exports: `run`, `fileHosts`, `ignore`; `downloads.ts`; `downloads` permission; `absentMeansCancelled` and `attendingRefs`.
- [ ] `eventbrite.json` with build, tickets, publish, success, attendees, tips, baseline; `published`; synced.
- [ ] "Open the extension" on the event page.
- [ ] On-page cards white, no blue.
- [ ] Tests pass; Part G tried on a test account; test events deleted.
