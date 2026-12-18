"use client";

/**
 * On/off buttons (aria-pressed). A bare <Toggle> keeps its own state;
 * inside a <ToggleScope>, a named Toggle also drives <ToggleShow name>.
 */
import { createContext, useContext, useState, type ElementType, type ReactNode } from "react";

type Store = { on: Record<string, boolean>; flip: (name: string) => void };
const Ctx = createContext<Store | null>(null);

export function ToggleScope({ initial, children }: { initial: Record<string, boolean>; children: ReactNode }) {
  const [on, setOn] = useState(initial);
  const flip = (name: string) => setOn((s) => ({ ...s, [name]: !s[name] }));
  return <Ctx.Provider value={{ on, flip }}>{children}</Ctx.Provider>;
}

type Poly = { as?: ElementType; children?: ReactNode; className?: string; [prop: string]: unknown };

export function Toggle({ name, initial = false, as: Tag = "button", ...rest }: Poly & { name?: string; initial?: boolean }) {
  const store = useContext(Ctx);
  const [own, setOwn] = useState(initial);
  const linked = name !== undefined && store !== null;
  const pressed = linked ? !!store.on[name] : own;
  return (
    <Tag
      {...(Tag === "button" ? { type: "button" } : null)}
      {...rest}
      aria-pressed={pressed}
      onClick={() => (linked ? store.flip(name) : setOwn((p) => !p))}
    />
  );
}

/** Rendered with the hidden attribute while its toggle is off. */
export function ToggleShow({ name, as: Tag = "div", ...rest }: Poly & { name: string }) {
  const store = useContext(Ctx);
  return <Tag {...rest} hidden={!store?.on[name]} />;
}
