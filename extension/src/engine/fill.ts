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
import { press, setAutocomplete, setCalendar, setCheckbox, setCombobox, setFile, setRadio, setRichText, setSelect, setTags, setText, type SetResult } from "./set-value.ts";

/**
 * Gets a file to upload (the event's cover) from its address, or null when it
 * can't. The page can't fetch from Iventis itself, so the filler asks the
 * service worker (content/filler.ts); tests pass their own.
 */
export type FileLoader = (url: string) => Promise<File | null>;

/** Upload inputs are usually hidden (a styled box is shown instead): they count as there when present. */
const usableBox = (rule: FieldRule, el: Element | null) => (el && (rule.kind === "file" || !isHidden(el)) ? el : null);

const shown = (v: unknown) => (Array.isArray(v) ? v.join(", ") : String(v));

async function fillOne(doc: Document, rule: FieldRule, value: unknown, files?: FileLoader): Promise<SetResult> {
  const el = await waitFor(() => usableBox(rule, findControl(doc, rule.find)), rule.waitMs ?? 0);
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
    case "file": {
      const file = files ? await files(text).catch(() => null) : null;
      return file ? setFile(el, file) : "file-unavailable";
    }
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
  files?: FileLoader,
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
        const el = await waitFor(() => usableBox(rule, findControl(doc, rule.find)), rule.waitMs ?? 0);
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
      const result = await fillOne(doc, rule, value, files);
      if (result === "ok") {
        if (target) taken.add(target);
        report.filled.push({ ...base, value: rule.kind === "checkbox" ? (truthy(value) ? "Yes" : "No") : rule.kind === "file" ? "Picture added" : shown(value) });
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
