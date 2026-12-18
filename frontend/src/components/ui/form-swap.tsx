"use client";

/**
 * Demo forms with no backend: submitting hides the form and shows its
 * confirmation. <SwapForm> and <SwapDone> share state through <SwapScope>.
 */
import { createContext, useContext, useEffect, useRef, useState, type ComponentProps, type ReactNode } from "react";

const Ctx = createContext<[boolean, (done: boolean) => void]>([false, () => {}]);

export function SwapScope({ children }: { children: ReactNode }) {
  const state = useState(false);
  return <Ctx.Provider value={state}>{children}</Ctx.Provider>;
}

export function SwapForm({ className, ...props }: ComponentProps<"form">) {
  const [done, setDone] = useContext(Ctx);
  return (
    <form
      {...props}
      className={className}
      hidden={done}
      onSubmit={(e) => {
        e.preventDefault();
        setDone(true);
      }}
    />
  );
}

export function SwapDone({ scroll = false, ...props }: ComponentProps<"div"> & { scroll?: boolean }) {
  const [done] = useContext(Ctx);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (done && scroll) ref.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [done, scroll]);
  return <div ref={ref} {...props} hidden={!done} />;
}

/** "Try again" style links: puts the form back. */
export function SwapReset(props: ComponentProps<"button">) {
  const [, setDone] = useContext(Ctx);
  return <button type="button" {...props} onClick={() => setDone(false)} />;
}
