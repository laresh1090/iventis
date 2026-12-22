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

/** A button or tab to press. */
export function press(el: Element): SetResult {
  (el as HTMLElement).click();
  return "ok";
}

// ---------------------------------------------------------------------------
// Rich-text editors (contenteditable)
// ---------------------------------------------------------------------------

const editorText = (el: Element) => clean(el.textContent);

/**
 * Types paragraphs into a rich-text editor. Tries, in order:
 *   1. beforeinput events (insertText per line, insertParagraph between): what
 *      ProseMirror/Tiptap, Lexical and Draft.js listen to, so their own document stays in step
 *   2. a paste event with the text (many editors handle paste themselves)
 *   3. writing <p> elements and firing "input" (plain contenteditable)
 * Skips when the editor already says exactly this.
 */
export function setRichText(el: Element, text: string): SetResult {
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
  const input = (inputType: string, data?: string) =>
    editable.dispatchEvent(new view.InputEvent("beforeinput", { inputType, data, bubbles: true, cancelable: true }));

  // 1. beforeinput. Clear what's there first (an editor with old text).
  selectAll();
  if (editorText(editable)) input("deleteContentBackward");
  lines.forEach((line, i) => {
    if (i > 0) input("insertParagraph");
    input("insertText", line);
  });
  if (editorText(editable)) {
    fire(editable, "input", "change");
    return "ok";
  }

  // 2. paste
  try {
    selectAll();
    const data = new view.DataTransfer();
    data.setData("text/plain", lines.join("\n\n"));
    editable.dispatchEvent(new view.ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
    if (editorText(editable)) {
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

const OPTION = '[role="option"], [class*="option" i]';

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
  mouse(match, "pointerdown", "mousedown", "pointerup", "mouseup", "click");
  return "ok";
}
