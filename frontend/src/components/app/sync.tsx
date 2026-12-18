"use client";

import { createContext, useContext, useState, type ComponentProps, type ReactNode } from "react";

/** "Sync everything now": spins for a moment, then reports back (demo). */
export function SyncAllButton() {
  const [state, setState] = useState<"idle" | "busy" | "done">("idle");
  return (
    <button
      type="button"
      data-sync-all=""
      data-busy={state === "busy" ? "true" : undefined}
      onClick={() => {
        setState("busy");
        setTimeout(() => setState("done"), 1600);
      }}
      className="group inline-flex items-center justify-center gap-2 rounded-full bg-forest-900 px-6 py-3 font-semibold text-white transition hover:bg-forest-800"
    >
      <i className="fa-regular fa-arrows-rotate text-gold-400 group-data-[busy=true]:animate-spin" />
      <span>{state === "idle" ? "Sync everything now" : state === "busy" ? "Syncing…" : "Synced just now"}</span>
    </button>
  );
}

// ---------- <NeedsAttention />: conflicts disappear once resolved ----------
type Store = { resolved: Set<string>; resolve: (id: string) => void; total: number };
const Ctx = createContext<Store | null>(null);
const ItemCtx = createContext<string>("");

export function ConflictScope({ total, children }: { total: number; children: ReactNode }) {
  const [resolved, setResolved] = useState<Set<string>>(new Set());
  return <Ctx.Provider value={{ resolved, total, resolve: (id) => setResolved((r) => new Set(r).add(id)) }}>{children}</Ctx.Provider>;
}

export function Conflict({ id, ...rest }: ComponentProps<"article"> & { id: string }) {
  const store = useContext(Ctx)!;
  if (store.resolved.has(id)) return null;
  return (
    <ItemCtx.Provider value={id}>
      <article data-conflict="" {...rest} />
    </ItemCtx.Provider>
  );
}

export function ResolveButton(props: ComponentProps<"button">) {
  const store = useContext(Ctx)!;
  const id = useContext(ItemCtx);
  return <button type="button" data-resolve="" {...props} onClick={() => store.resolve(id)} />;
}

export function AllClear(props: ComponentProps<"p">) {
  const store = useContext(Ctx)!;
  return <p data-all-clear="" {...props} hidden={store.resolved.size < store.total} />;
}
