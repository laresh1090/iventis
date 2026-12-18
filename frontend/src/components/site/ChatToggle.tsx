"use client";

import type { ComponentProps } from "react";
import { toggleChat } from "./chat-store";

/** Any in-page button that opens or closes the Ivy chat. */
export function ChatToggle(props: ComponentProps<"button">) {
  return <button type="button" data-chat-toggle="" {...props} onClick={toggleChat} />;
}
