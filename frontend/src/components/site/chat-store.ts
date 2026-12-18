"use client";

import { useSyncExternalStore } from "react";

// Tiny shared store so any button on the page (data-chat-toggle) can open Ivy.
type State = { open: boolean; touched: boolean }; // touched: the "1" badge goes after the first toggle
let state: State = { open: false, touched: false };
const SERVER: State = { open: false, touched: false };
const listeners = new Set<() => void>();

export function setChatOpen(open: boolean) {
  state = { open, touched: true };
  listeners.forEach((l) => l());
}
export const toggleChat = () => setChatOpen(!state.open);

export function useChat() {
  return useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => state,
    () => SERVER,
  );
}
