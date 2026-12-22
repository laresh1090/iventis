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
 * Filling is stateless and repeatable: running it twice changes nothing the
 * second time (each setter skips a box that already holds the value). One
 * bad box never stops the others.
 */
import type { FieldRule, FillReport, ListingSource, PackPage, SitePack } from "@iventis/site-pack";
import { compareFingerprints } from "@iventis/site-pack/drift";
import { isEmpty, readPath } from "@iventis/site-pack/path";
import { applyTransforms, truthy } from "@iventis/site-pack/transforms";
import { conditionHolds } from "./condition.ts";
import { findControl, isHidden, waitFor } from "./dom.ts";
import { takeFingerprint } from "./fingerprint.ts";
import { press, setCheckbox, setCombobox, setRadio, setRichText, setSelect, setText, type SetResult } from "./set-value.ts";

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
    case "select":
      return setSelect(el, text, rule.optionMatch ?? "text", rule.soleOption);
    case "radio":
      return setRadio(el, text, rule.optionMatch ?? "text");
    case "checkbox":
      return setCheckbox(el, truthy(value));
    case "richtext":
      return setRichText(el, text);
    case "combobox":
      return setCombobox(el, text);
    case "click":
      return truthy(value) ? press(el) : "ok";
  }
}

export async function fillPage(doc: Document, pack: SitePack, page: PackPage, source: ListingSource): Promise<FillReport> {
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
