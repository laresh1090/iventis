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
