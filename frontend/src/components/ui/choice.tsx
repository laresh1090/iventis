"use client";

/**
 * Single-choice state shared across a region of a page: tab groups,
 * radio-style chips and everything that reacts to them (panels, prices,
 * URLs, filters). Replaces the [data-tabs] / [data-single] DOM scripts.
 *
 *   <ChoiceScope name="billing" initial="monthly">
 *     <ChoiceOption scope="billing" value="yearly" className="…">Yearly</ChoiceOption>
 *     <ChoiceText scope="billing" map={{ monthly: "$29", yearly: "$24" }} />
 *   </ChoiceScope>
 *
 * Options, panels and texts can sit anywhere inside the scope, so most of the
 * markup between them stays server-rendered.
 */
import { createContext, useContext, useMemo, useState, type ElementType, type ReactNode } from "react";

type Entry = readonly [string, (v: string) => void];
const Ctx = createContext<Record<string, Entry>>({});

export function ChoiceScope({ name, initial, children }: { name: string; initial: string; children: ReactNode }) {
  const parent = useContext(Ctx);
  const [value, setValue] = useState(initial);
  const store = useMemo(() => ({ ...parent, [name]: [value, setValue] as const }), [parent, name, value]);
  return <Ctx.Provider value={store}>{children}</Ctx.Provider>;
}

export function useChoice(scope: string): Entry {
  const entry = useContext(Ctx)[scope];
  if (!entry) throw new Error(`No <ChoiceScope name="${scope}"> above this component`);
  return entry;
}

type Poly = { as?: ElementType; children?: ReactNode; className?: string; [prop: string]: unknown };

/** A tab (aria-selected) or radio chip (aria-checked) that selects `value`. */
export function ChoiceOption({ scope, value, kind = "tab", as: Tag = "button", onSelect, ...rest }: Poly & { scope: string; value: string; kind?: "tab" | "radio"; onSelect?: (v: string) => void }) {
  const [current, set] = useChoice(scope);
  const on = current === value;
  const state = kind === "tab" ? { "aria-selected": on } : { "aria-checked": on };
  return (
    <Tag
      {...(Tag === "button" ? { type: "button" } : null)}
      {...rest}
      {...state}
      onClick={() => {
        set(value);
        onSelect?.(value);
      }}
    />
  );
}

const withHidden = (className: string | undefined, hide: boolean) => {
  const base = (className ?? "").split(/\s+/).filter((c) => c && c !== "hidden");
  if (hide) base.push("hidden");
  return base.join(" ");
};

/**
 * Shown only while the scope's value is one of `values`.
 * mode "class" toggles Tailwind's `hidden` class, "attr" the hidden attribute.
 */
export function ChoiceShow({ scope, values, mode = "class", as: Tag = "div", className, ...rest }: Poly & { scope: string; values: string[]; mode?: "class" | "attr" }) {
  const [current] = useChoice(scope);
  const show = values.includes(current);
  if (mode === "attr") return <Tag {...rest} className={className} hidden={!show} />;
  return <Tag {...rest} className={withHidden(className, !show)} />;
}

/** Text that follows the scope's value. */
export function ChoiceText({ scope, map, as: Tag = "span", ...rest }: Poly & { scope: string; map: Record<string, string> }) {
  const [current] = useChoice(scope);
  return <Tag {...rest}>{map[current]}</Tag>;
}

/** Mirrors the scope's value into an attribute, e.g. data-view="grid". */
export function ChoiceAttr({ scope, attr, as: Tag = "div", ...rest }: Poly & { scope: string; attr: string }) {
  const [current] = useChoice(scope);
  return <Tag {...rest} {...{ [attr]: current }} />;
}

/** A native radio input bound to the scope (e.g. colour swatches). */
export function ChoiceInput({ scope, value, ...rest }: React.ComponentProps<"input"> & { scope: string; value: string }) {
  const [current, set] = useChoice(scope);
  return <input type="radio" {...rest} value={value} checked={current === value} onChange={() => set(value)} />;
}
