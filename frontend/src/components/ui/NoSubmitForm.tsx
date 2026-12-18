"use client";

import type { ComponentProps } from "react";

/** A demo form that does nothing on submit (there is no backend yet). */
export function NoSubmitForm(props: ComponentProps<"form">) {
  return <form {...props} onSubmit={(e) => e.preventDefault()} />;
}
