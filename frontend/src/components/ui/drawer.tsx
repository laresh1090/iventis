"use client";

/**
 * Slide-over panels (<Drawer />). <DrawerOpen id> buttons open <Drawer id>;
 * an optional `payload` travels with the click (e.g. which email to edit).
 */
import { createContext, useContext, useEffect, useState, type ComponentProps, type ReactNode } from "react";

type Payload = Record<string, string>;
type Store = { openId: string | null; payload: Payload; open: (id: string, payload?: Payload) => void; close: () => void };
const Ctx = createContext<Store | null>(null);
export const useDrawer = () => {
  const s = useContext(Ctx);
  if (!s) throw new Error("Missing <DrawerScope>");
  return s;
};

export function DrawerScope({ children }: { children: ReactNode }) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [payload, setPayload] = useState<Payload>({});
  useEffect(() => {
    document.body.classList.toggle("overflow-hidden", openId !== null);
    if (openId === null) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpenId(null);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [openId]);
  const store: Store = {
    openId,
    payload,
    open: (id, p = {}) => {
      setPayload({ ...p }); // fresh object: reopening reloads the same email
      setOpenId(id);
    },
    close: () => setOpenId(null),
  };
  return <Ctx.Provider value={store}>{children}</Ctx.Provider>;
}

export function DrawerOpen({ target, payload, ...rest }: ComponentProps<"button"> & { target: string; payload?: Payload }) {
  const { open } = useDrawer();
  return <button type="button" data-drawer-open={target} {...rest} onClick={() => open(target, payload)} />;
}

export function DrawerClose(props: ComponentProps<"button">) {
  const { close } = useDrawer();
  return <button type="button" data-drawer-close="" {...props} onClick={close} />;
}

export function DrawerScrim({ className }: { className: string }) {
  const { openId, close } = useDrawer();
  const cls = className.split(" ").filter((c) => c !== "hidden");
  if (openId === null) cls.push("hidden");
  return <div data-drawer-scrim="" onClick={close} className={cls.join(" ")} />;
}

export function Drawer({ id, ...rest }: ComponentProps<"aside"> & { id: string }) {
  const { openId } = useDrawer();
  const on = openId === id;
  return <aside id={id} {...rest} data-open={String(on)} aria-hidden={!on} />;
}
