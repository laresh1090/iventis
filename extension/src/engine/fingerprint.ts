/**
 * The live fingerprint of one step: for each box the pack fills on it, whether
 * it's there (and shown), its kind and its label; plus how many controls the
 * step has. Compared with the pack's baseline by compareFingerprints
 * (@iventis/site-pack) before anything is filled.
 */
import type { Fingerprint, ListingSource, SitePack } from "@iventis/site-pack";
import { controls, findControl, isHidden, kindOf, labelOf } from "./dom.ts";
import { conditionHolds } from "./condition.ts";

/**
 * With a source, rules that don't apply to this event (their `when` doesn't
 * hold, e.g. venue boxes for an online event) are left out, so a box the
 * platform rightly hides isn't reported as gone.
 */
export function takeFingerprint(doc: Document, pack: SitePack, pageId: string, source?: ListingSource): Fingerprint {
  const anchors = pack.fields
    .filter((f) => f.page === pageId && !f.driftExempt && f.kind !== "click")
    .filter((f) => !source || conditionHolds(f.when, source))
    .map((f) => {
      const el = findControl(doc, f.find);
      // Upload inputs are usually hidden behind a styled box: there counts as present.
      const present = !!el && (f.kind === "file" || !isHidden(el));
      return { field: f.field, present, kind: present ? kindOf(el!) : null, label: present ? labelOf(el!) : null };
    });
  return { controlCount: controls(doc).length, anchors };
}
