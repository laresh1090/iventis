/**
 * Reading a platform's page: which controls it has, what each is called (its
 * label), what kind it is, whether it can be seen, and finding the one a
 * field rule describes.
 *
 * Used by the filler, the drift fingerprint and the recorder, so all three see
 * a page the same way. Works in a real browser and in jsdom (tests), which is
 * why visibility is decided from attributes and styles, never from layout
 * (jsdom doesn't lay pages out).
 */
import type { Find, RecordedKind } from "@iventis/site-pack";

export type Control = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | HTMLElement;

const SKIPPED_INPUT_TYPES = new Set(["hidden", "submit", "button", "image", "reset", "password"]);

/** Collapses spaces and trims. */
export const clean = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim();

/** Every control a person could fill on the page, in page order. A scripted dropdown counts once. */
export function controls(root: ParentNode): Control[] {
  const found = root.querySelectorAll<HTMLElement>(
    'input, textarea, select, [contenteditable="true"], [contenteditable=""], [role="combobox"], [role="textbox"]',
  );
  const out: Control[] = [];
  const seen = new Set<Element>();
  for (const el of found) {
    if (el instanceof HTMLInputElement && SKIPPED_INPUT_TYPES.has(el.type)) continue;
    // A contenteditable inside another (editor internals) is the same box.
    const editable = el.parentElement?.closest('[contenteditable="true"], [contenteditable=""]');
    if (editable && editable !== el) continue;
    if (seen.has(el)) continue;
    seen.add(el);
    out.push(el);
  }
  return out;
}

/** What kind of control this is, in the recorder's words (see RECORDED_KINDS). */
export function kindOf(el: Element): RecordedKind {
  if (el instanceof HTMLTextAreaElement) return "textarea";
  if (el instanceof HTMLSelectElement) return "select";
  if (el.getAttribute("role") === "combobox") return "combobox";
  if (el instanceof HTMLInputElement) {
    switch (el.type) {
      case "radio":
      case "checkbox":
      case "date":
      case "time":
      case "number":
      case "email":
      case "url":
      case "tel":
      case "file":
        return el.type;
      case "datetime-local":
        return "datetime";
      case "text":
      case "search":
      case "":
        return "text";
      default:
        return "unknown";
    }
  }
  if ((el as HTMLElement).isContentEditable || el.getAttribute("contenteditable") === "true" || el.getAttribute("contenteditable") === "") {
    return "richtext";
  }
  if (el.getAttribute("role") === "textbox") return "richtext";
  if (el instanceof HTMLButtonElement || el.getAttribute("role") === "button") return "button";
  return "unknown";
}

/** Text of an element without the text of any control inside it (a <label> wrapping its checkbox). */
function ownText(el: Element): string {
  let text = "";
  for (const node of Array.from(el.childNodes)) {
    if (node.nodeType === 3) text += node.textContent ?? "";
    else if (node.nodeType === 1) {
      const child = node as Element;
      if (child.matches("input, select, textarea, [contenteditable]")) continue;
      text += ` ${ownText(child)} `;
    }
  }
  return clean(text);
}

/**
 * The control's label, as a person reads it:
 *   aria-labelledby, then aria-label, then <label for=id>, then a wrapping
 *   <label>. For a radio button: its group's label first (role=radiogroup's
 *   label, or the fieldset's legend). null when it has none.
 */
export function labelOf(el: Element): string | null {
  const doc = el.ownerDocument;
  // A radio button's own text is its option ("Online"); the box's label is the group's question.
  if (el instanceof HTMLInputElement && el.type === "radio") {
    const group = groupLabelOf(el);
    if (group) return group;
  }
  const byIds = el.getAttribute("aria-labelledby");
  if (byIds) {
    const text = clean(byIds.split(/\s+/).map((id) => doc.getElementById(id)?.textContent ?? "").join(" "));
    if (text) return text;
  }
  const aria = clean(el.getAttribute("aria-label"));
  if (aria) return aria;
  const id = el.getAttribute("id");
  if (id) {
    for (const label of Array.from(doc.querySelectorAll("label"))) {
      if (label.htmlFor === id) {
        const text = ownText(label);
        if (text) return text;
      }
    }
  }
  const wrapping = el.closest("label");
  if (wrapping) {
    const text = ownText(wrapping);
    if (text) return text;
  }
  return null;
}

/** For a radio button: the label of its whole group ("Where will it happen?"). */
export function groupLabelOf(el: Element): string | null {
  const group = el.closest('[role="radiogroup"]');
  if (group) {
    const text = labelOf(group);
    if (text) return text;
  }
  const legend = el.closest("fieldset")?.querySelector("legend");
  return legend ? clean(legend.textContent) || null : null;
}

/** A radio's own option text ("At a venue"). */
export function optionLabelOf(el: HTMLInputElement): string {
  const wrapping = el.closest("label");
  if (wrapping) return ownText(wrapping);
  const id = el.getAttribute("id");
  if (id) {
    const label = Array.from(el.ownerDocument.querySelectorAll("label")).find((l) => l.htmlFor === id);
    if (label) return ownText(label);
  }
  return clean(el.getAttribute("aria-label")) || el.value;
}

/**
 * Is this control there but not shown? Only says yes on clear evidence
 * (hidden attribute, aria-hidden, display:none, visibility:hidden on it or a
 * parent). Anything unclear counts as visible, so a page this misreads still
 * fills rather than silently filling nothing.
 */
export function isHidden(el: Element): boolean {
  const view = el.ownerDocument.defaultView;
  for (let node: Element | null = el; node; node = node.parentElement) {
    if (node.hasAttribute("hidden") || node.getAttribute("aria-hidden") === "true") return true;
    const style = (node as HTMLElement).style;
    if (style && (style.display === "none" || style.visibility === "hidden")) return true;
    const computed = view?.getComputedStyle?.(node);
    if (computed && (computed.display === "none" || computed.visibility === "hidden")) return true;
  }
  return false;
}

/** A value safe inside a CSS attribute selector [name="..."]. */
const attr = (v: string) => v.replace(/\\/g, "\\\\").replace(/"/g, '\\"');

/**
 * The control a rule's `find` describes, or null.
 * Strategies in order: selector, name, testId, label, placeholder; the first
 * that matches anything wins, then `nth` picks among its matches.
 */
export function findControl(doc: Document, find: Find): Control | null {
  let root: ParentNode = doc;
  if (find.within) {
    const scope = safeQuery(doc, find.within);
    if (!scope) return null;
    root = scope;
  }
  const pick = (list: Element[]) => (list.length ? ((list[find.nth ?? 0] as Control | undefined) ?? null) : null);

  if (find.selector) {
    const hit = pick(safeQueryAll(root, find.selector));
    if (hit) return hit;
  }
  if (find.name) {
    const hit = pick(safeQueryAll(root, `[name="${attr(find.name)}"]`));
    if (hit) return hit;
  }
  if (find.testId) {
    const v = attr(find.testId);
    const hit = pick(safeQueryAll(root, `[data-testid="${v}"], [data-test="${v}"], [data-qa="${v}"], [data-automation="${v}"]`));
    if (hit) return hit;
  }
  if (find.label) {
    const re = new RegExp(find.label, "i");
    const hit = pick(controls(root).filter((c) => re.test(labelOf(c) ?? "")));
    if (hit) return hit;
  }
  if (find.placeholder) {
    const re = new RegExp(find.placeholder, "i");
    const hit = pick(controls(root).filter((c) => re.test(c.getAttribute("placeholder") ?? "")));
    if (hit) return hit;
  }
  return null;
}

function safeQuery(root: ParentNode, selector: string): Element | null {
  try {
    return root.querySelector(selector);
  } catch {
    return null; // a selector this browser can't parse finds nothing; it never throws
  }
}

function safeQueryAll(root: ParentNode, selector: string): Element[] {
  try {
    return Array.from(root.querySelectorAll(selector));
  } catch {
    return [];
  }
}

/** The page's main heading: the first visible h1, else the first visible h2. */
export function mainHeading(doc: Document): string | null {
  for (const tag of ["h1", "h2"]) {
    for (const h of Array.from(doc.querySelectorAll(tag))) {
      if (!isHidden(h)) {
        const text = clean(h.textContent);
        if (text) return text;
      }
    }
  }
  return null;
}

/** A short, steady CSS selector for a control: id (unless it looks generated), name, test id, else its path. */
export function selectorFor(el: Element): string {
  const id = el.getAttribute("id");
  if (id && !looksGenerated(id)) return `#${cssIdent(id)}`;
  const name = el.getAttribute("name");
  if (name) return `${el.tagName.toLowerCase()}[name="${attr(name)}"]`;
  for (const a of ["data-testid", "data-test", "data-qa", "data-automation"]) {
    const v = el.getAttribute(a);
    if (v) return `[${a}="${attr(v)}"]`;
  }
  const parts: string[] = [];
  for (let node: Element | null = el; node && node.tagName !== "BODY" && parts.length < 6; node = node.parentElement) {
    const parent: Element | null = node.parentElement;
    const tag = node.tagName.toLowerCase();
    const same = parent ? Array.from(parent.children).filter((c) => c.tagName === node!.tagName) : [];
    parts.unshift(same.length > 1 ? `${tag}:nth-of-type(${same.indexOf(node) + 1})` : tag);
  }
  return parts.join(" > ");
}

const cssIdent = (s: string) => s.replace(/([^\w-])/g, "\\$1");

/**
 * Ids that change on every page load or deploy: long numbers or hex, letters
 * and digits mixed like "k3j9x2", or a framework's prefix (":r1:", "react-",
 * "mui-", "radix-"). A pack must never depend on one.
 */
export function looksGenerated(id: string): boolean {
  return /\d{3,}|[a-f0-9]{8,}|^:|^(react|mui|radix|headlessui|ember|ext-gen)/i.test(id) || /[a-z]\d[a-z]|\d[a-z]\d/i.test(id);
}

/** Waits until `check` returns something (polled every 100 ms), or gives up after `ms`. */
export async function waitFor<T>(check: () => T | null | undefined, ms: number): Promise<T | null> {
  const first = check();
  if (first) return first;
  const until = Date.now() + ms;
  while (Date.now() < until) {
    await new Promise((r) => setTimeout(r, 100));
    const found = check();
    if (found) return found;
  }
  return null;
}
