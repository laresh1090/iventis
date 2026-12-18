"use client";

import { useRouter } from "next/navigation";
import type { ComponentProps } from "react";

/** Demo form: after native validation passes, go to `href` (no backend yet). */
export function NavigateForm({ href, ...props }: ComponentProps<"form"> & { href: string }) {
  const router = useRouter();
  return (
    <form
      {...props}
      onSubmit={(e) => {
        e.preventDefault();
        router.push(href);
      }}
    />
  );
}
