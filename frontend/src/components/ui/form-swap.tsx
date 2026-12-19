"use client";

/**
 * Forms that swap to a confirmation once submitted. <SwapForm> and <SwapDone>
 * share state through <SwapScope>. Pass `submit` to do real work first
 * (e.g. call the API); the confirmation shows when it finishes.
 */
import { createContext, useContext, useEffect, useRef, useState, type ComponentProps, type ReactNode } from "react";

const Ctx = createContext<[boolean, (done: boolean) => void]>([false, () => {}]);

export function SwapScope({ children }: { children: ReactNode }) {
  const state = useState(false);
  return <Ctx.Provider value={state}>{children}</Ctx.Provider>;
}

export function SwapForm({ className, submit, ...props }: ComponentProps<"form"> & { submit?: (form: HTMLFormElement) => Promise<void> }) {
  const [done, setDone] = useContext(Ctx);
  const [pending, setPending] = useState(false);
  return (
    <form
      {...props}
      className={className}
      hidden={done}
      aria-busy={pending}
      onSubmit={async (e) => {
        e.preventDefault();
        if (pending) return;
        setPending(true);
        try {
          if (submit) await submit(e.currentTarget);
          setDone(true);
        } finally {
          setPending(false);
        }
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
