"use client";

/** Live text filter: <SearchInput> hides any <SearchItem> whose text doesn't match. */
import { createContext, useContext, useLayoutEffect, useRef, useState, type ComponentProps, type ElementType, type ReactNode } from "react";

const Ctx = createContext<[string, (q: string) => void]>(["", () => {}]);

export function SearchScope({ children }: { children: ReactNode }) {
  const state = useState("");
  return <Ctx.Provider value={state}>{children}</Ctx.Provider>;
}

export function SearchInput(props: ComponentProps<"input">) {
  const [q, setQ] = useContext(Ctx);
  return <input data-search="" {...props} value={q} onChange={(e) => setQ(e.target.value)} />;
}

export function useSearchMatch() {
  const [q] = useContext(Ctx);
  const ref = useRef<HTMLElement>(null);
  const [match, setMatch] = useState(true);
  const query = q.trim().toLowerCase();
  useLayoutEffect(() => {
    setMatch(!query || (ref.current?.textContent ?? "").toLowerCase().includes(query));
  }, [query]);
  return [ref, match] as const;
}

type Poly = { as?: ElementType; children?: ReactNode; className?: string; [prop: string]: unknown };

export function SearchItem({ as: Tag = "div", className, ...rest }: Poly) {
  const [ref, match] = useSearchMatch();
  return <Tag ref={ref} data-search-item="" {...rest} className={match ? className : `${className ?? ""} !hidden`} />;
}
