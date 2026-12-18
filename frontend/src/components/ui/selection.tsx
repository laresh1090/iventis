"use client";

/** Row checkboxes + "select all" + the floating bulk bar (<SelectableTable />). */
import { createContext, useContext, useEffect, useRef, useState, type ComponentProps, type ReactNode } from "react";

type Store = { selected: Set<string>; total: number; set: (ids: Set<string>) => void; all: string[] };
const Ctx = createContext<Store | null>(null);
const useSel = () => {
  const s = useContext(Ctx);
  if (!s) throw new Error("Missing <SelectionScope>");
  return s;
};

export function SelectionScope({ ids, children }: { ids: string[]; children: ReactNode }) {
  const [selected, set] = useState<Set<string>>(new Set());
  return <Ctx.Provider value={{ selected, set, total: ids.length, all: ids }}>{children}</Ctx.Provider>;
}

export function SelectRow({ id, ...rest }: ComponentProps<"input"> & { id: string }) {
  const { selected, set } = useSel();
  return (
    <input
      type="checkbox"
      data-select-row=""
      {...rest}
      checked={selected.has(id)}
      onChange={(e) => {
        const next = new Set(selected);
        if (e.target.checked) next.add(id);
        else next.delete(id);
        set(next);
      }}
    />
  );
}

export function SelectAll(props: ComponentProps<"input">) {
  const { selected, set, total, all } = useSel();
  const ref = useRef<HTMLInputElement>(null);
  const n = selected.size;
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = n > 0 && n < total;
  }, [n, total]);
  return <input ref={ref} type="checkbox" data-select-all="" {...props} checked={n > 0 && n === total} onChange={(e) => set(new Set(e.target.checked ? all : []))} />;
}

export function BulkBar(props: ComponentProps<"div">) {
  const { selected } = useSel();
  return <div data-bulk-bar="" {...props} hidden={selected.size === 0} />;
}

export function BulkCount(props: ComponentProps<"span">) {
  const { selected } = useSel();
  return <span data-bulk-count="" {...props}>{selected.size}</span>;
}

export function BulkClear(props: ComponentProps<"button">) {
  const { set } = useSel();
  return <button type="button" data-bulk-clear="" {...props} onClick={() => set(new Set())} />;
}
