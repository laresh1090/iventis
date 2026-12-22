/**
 * The recorder's eyes: turns the page in front of it into a RecordedPage
 * (see @iventis/site-pack, recording.ts): every control with its kind, label,
 * a steady selector, options, whether it's required and shown, and the value
 * typed so far, redacted (no passwords, card numbers, tokens; emails and phone
 * numbers become [email] / [phone]).
 */
import type { RecordedControl, RecordedPage, Recording } from "@iventis/site-pack";
import { redactValue } from "@iventis/site-pack/redact";
import { clean, controls, isHidden, kindOf, labelOf, mainHeading, optionLabelOf, selectorFor } from "../engine/dom.ts";

function valueOf(el: Element): string | string[] | boolean | null {
  if (el instanceof HTMLInputElement) {
    if (el.type === "checkbox") return el.checked;
    if (el.type === "radio") return el.checked ? optionLabelOf(el) : null;
    return el.value || null;
  }
  if (el instanceof HTMLTextAreaElement) return el.value || null;
  if (el instanceof HTMLSelectElement) {
    const picked = Array.from(el.selectedOptions).filter((o) => o.value !== "").map((o) => clean(o.text));
    return el.multiple ? picked : (picked[0] ?? null);
  }
  return clean(el.textContent) || null;
}

function optionsOf(el: Element): RecordedControl["options"] {
  if (el instanceof HTMLSelectElement) {
    return Array.from(el.options).slice(0, 300).map((o) => ({ value: o.value, text: clean(o.text) }));
  }
  if (el.getAttribute("role") === "combobox") {
    const id = el.getAttribute("aria-controls");
    const menu = id ? el.ownerDocument.getElementById(id) : null;
    const opts = menu ? Array.from(menu.querySelectorAll('[role="option"]')) : [];
    return opts.length ? opts.slice(0, 300).map((o) => ({ value: o.getAttribute("data-value") ?? clean(o.textContent), text: clean(o.textContent) })) : undefined;
  }
  return undefined;
}

export function scanPage(doc: Document, url: string): RecordedPage {
  const all = controls(doc);
  const out: RecordedControl[] = [];
  const radioGroups = new Set<string>();
  all.forEach((el, i) => {
    const kind = kindOf(el);
    // A radio group is one control: recorded once, with its options.
    let options = optionsOf(el);
    let value = valueOf(el);
    if (el instanceof HTMLInputElement && el.type === "radio") {
      const group = el.name || `radio-${i}`;
      if (radioGroups.has(group)) return;
      radioGroups.add(group);
      const members = all.filter((r): r is HTMLInputElement => r instanceof HTMLInputElement && r.type === "radio" && r.name === el.name);
      options = members.map((r) => ({ value: r.value, text: optionLabelOf(r) }));
      value = members.find((r) => r.checked) ? optionLabelOf(members.find((r) => r.checked)!) : null;
    }
    const label = labelOf(el);
    const type = el instanceof HTMLInputElement ? el.type : null;
    out.push({
      key: el.getAttribute("name") ?? el.getAttribute("id") ?? el.getAttribute("data-testid") ?? `control-${i}`,
      kind,
      selector: selectorFor(el),
      label,
      name: el.getAttribute("name"),
      id: el.getAttribute("id"),
      placeholder: el.getAttribute("placeholder"),
      testId: el.getAttribute("data-testid") ?? el.getAttribute("data-test") ?? el.getAttribute("data-qa"),
      required: el.hasAttribute("required") || el.getAttribute("aria-required") === "true" || /\*\s*$/.test(label ?? ""),
      visible: !isHidden(el),
      maxLength: el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement ? (el.maxLength > 0 ? el.maxLength : null) : null,
      ...(options ? { options } : {}),
      value: redactValue({ kind, type, name: el.getAttribute("name"), label }, value),
    });
  });
  return {
    url,
    title: clean(doc.title),
    heading: mainHeading(doc),
    capturedAt: new Date().toISOString(),
    controlCount: all.length,
    controls: out,
  };
}

/** The "published" page: its address, heading and links (one of them is usually the public listing). */
export function scanSuccess(doc: Document, url: string): NonNullable<Recording["success"]> {
  const links = Array.from(doc.querySelectorAll<HTMLAnchorElement>("a[href]"))
    .filter((a) => !isHidden(a))
    .slice(0, 200)
    .map((a) => ({ href: new URL(a.getAttribute("href")!, url).href, text: clean(a.textContent).slice(0, 120) }));
  return { url, heading: mainHeading(doc), links };
}
