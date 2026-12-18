"use client";

import { useSyncExternalStore, type ComponentProps } from "react";

// One toast at a time, callable from any client component: toast("Saved").
type State = { text: string; visible: boolean };
let state: State = { text: "", visible: false };
let timer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();
const emit = (next: State) => {
  state = next;
  listeners.forEach((l) => l());
};

export function toast(text: string) {
  emit({ text, visible: true });
  clearTimeout(timer);
  timer = setTimeout(() => emit({ ...state, visible: false }), 1800);
}

const SERVER: State = { text: "", visible: false };

export function Toast({ initialText }: { initialText: string }) {
  const s = useSyncExternalStore((l) => (listeners.add(l), () => listeners.delete(l)), () => state, () => SERVER);
  return (
    <div data-toast="" hidden={!s.visible} role="status" className="fixed bottom-6 left-1/2 z-[70] -translate-x-1/2 rounded-full bg-forest-900 px-5 py-3 text-sm font-medium text-white shadow-poster">
      <i className="fa-solid fa-circle-check mr-2 text-brand-300" />
      <span data-toast-text="">{s.text || initialText}</span>
    </div>
  );
}

/** Copies `text` to the clipboard and confirms with a toast. */
export function CopyButton({ text, ...rest }: ComponentProps<"button"> & { text: string }) {
  return (
    <button
      type="button"
      data-copy={text}
      {...rest}
      onClick={() => {
        navigator.clipboard?.writeText(text).catch(() => {});
        toast("Copied " + text);
      }}
    />
  );
}

/** A button whose only job (for now) is to confirm with a toast. */
export function ToastButton({ message, ...rest }: ComponentProps<"button"> & { message: string }) {
  return <button type="button" {...rest} onClick={() => toast(message)} />;
}

/** Demo form: confirms with a toast and clears itself. */
export function ToastForm({ message, ...rest }: ComponentProps<"form"> & { message: string }) {
  return (
    <form
      {...rest}
      onSubmit={(e) => {
        e.preventDefault();
        toast(message);
        e.currentTarget.reset();
      }}
    />
  );
}
