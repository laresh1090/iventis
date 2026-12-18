"use client";

import { useSearchParams } from "next/navigation";
import { useEffect } from "react";
import { useChoice } from "./choice";

/**
 * Preselects a choice from the URL (?topic=demo). Render inside <Suspense>
 * so the rest of the page stays static.
 */
export function ChoiceFromQuery({ scope, param, allowed, alias = {} }: { scope: string; param: string; allowed: string[]; alias?: Record<string, string> }) {
  const raw = useSearchParams().get(param);
  const [, set] = useChoice(scope);
  useEffect(() => {
    const want = raw ? (alias[raw] ?? raw) : null;
    if (want && allowed.includes(want)) set(want);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run when the query changes
  }, [raw]);
  return null;
}
