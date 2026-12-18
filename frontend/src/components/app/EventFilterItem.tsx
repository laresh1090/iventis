"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { useChoice } from "@/components/ui/choice";
import { useSearchMatch } from "@/components/ui/search";

type Props = { status: string; href?: string; className?: string; children?: ReactNode; [prop: string]: unknown };

/**
 * An event card that follows the status tabs ("all-only" cards show under All)
 * and the search box. Renders a Link when `href` is given, otherwise an <article>.
 */
export function EventFilterItem({ status, href, className, ...rest }: Props) {
  const [want] = useChoice("status");
  const [ref, match] = useSearchMatch();
  const hidden = !(want === "all" || status === want);
  const cls = match ? className : `${className ?? ""} !hidden`;
  const common = { ...rest, "data-event": "", "data-status": status, hidden, className: cls };
  if (href) return <Link ref={ref as React.Ref<HTMLAnchorElement>} href={href} {...common} />;
  return <article ref={ref as React.Ref<HTMLElement>} data-search-item="" {...common} />;
}
