"use client";

import { useEffect, useRef } from "react";

/** One floating tooltip for every [data-tip] element on the page (charts, icons). */
export function Tooltip() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const tip = ref.current;
    if (!tip) return;
    const show = (el: Element) => {
      tip.textContent = el.getAttribute("data-tip");
      tip.classList.remove("hidden");
      const r = el.getBoundingClientRect();
      const t = tip.getBoundingClientRect();
      tip.style.left = Math.min(window.innerWidth - t.width - 8, Math.max(8, r.left + r.width / 2 - t.width / 2)) + "px";
      tip.style.top = Math.max(8, r.top - t.height - 8) + "px";
    };
    const hide = () => tip.classList.add("hidden");
    const target = (e: Event) => (e.target instanceof Element ? e.target.closest("[data-tip]") : null);
    const onOver = (e: Event) => {
      const el = target(e);
      if (el) show(el);
    };
    const onOut = (e: Event) => {
      const el = target(e);
      if (el && !(e instanceof MouseEvent && e.relatedTarget instanceof Node && el.contains(e.relatedTarget))) hide();
    };
    document.addEventListener("mouseover", onOver);
    document.addEventListener("mouseout", onOut);
    document.addEventListener("focusin", onOver);
    document.addEventListener("focusout", onOut);
    window.addEventListener("scroll", hide, { passive: true });
    return () => {
      document.removeEventListener("mouseover", onOver);
      document.removeEventListener("mouseout", onOut);
      document.removeEventListener("focusin", onOver);
      document.removeEventListener("focusout", onOut);
      window.removeEventListener("scroll", hide);
    };
  }, []);
  return <div ref={ref} data-tooltip="" role="tooltip" className="pointer-events-none fixed z-[70] hidden rounded-lg bg-forest-900 px-2.5 py-1.5 text-xs font-medium text-white shadow-lift" />;
}
