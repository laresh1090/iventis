"use client";

import { createContext, useContext, useState, type ComponentProps, type ReactNode } from "react";
import { useChoice } from "@/components/ui/choice";

/** Phone preview on the Registration pages screen: follows the look + button colour pickers. */
export function PagePreview(props: ComponentProps<"div">) {
  const [theme] = useChoice("theme");
  const [accent] = useChoice("accent");
  return <div data-page-preview="" data-theme={theme} style={{ "--accent": accent }} {...props} />;
}

// ---------- custom domain: "Check now" flips the SSL step to active ----------
const Verified = createContext<[boolean, () => void]>([false, () => {}]);

export function VerifyScope({ children }: { children: ReactNode }) {
  const [ok, setOk] = useState(false);
  return <Verified.Provider value={[ok, () => setOk(true)]}>{children}</Verified.Provider>;
}

export function VerifyButton(props: ComponentProps<"button">) {
  const [, verify] = useContext(Verified);
  return <button type="button" data-verify="" {...props} onClick={verify} />;
}

export function SslStep({ children }: { children: ReactNode }) {
  const [ok] = useContext(Verified);
  return (
    <li data-ssl-step="" className={`flex items-center gap-3 rounded-xl bg-white p-3.5 text-sm ring-1 ${ok ? "ring-ink-100" : "ring-gold-300"}`}>
      {ok ? (
        <span data-ssl-icon="" className="grid h-8 w-8 place-items-center rounded-full bg-brand-500 text-xs text-white">
          <i className="fa-solid fa-check" />
        </span>
      ) : (
        <span data-ssl-icon="" className="grid h-8 w-8 place-items-center rounded-full bg-gold-100 text-xs text-gold-700">
          <i className="fa-regular fa-rotate fa-spin" />
        </span>
      )}
      <span className="flex-1">
        <b className="block text-forest-900">{children}</b>
        <span data-ssl-text="" className="text-xs text-ink-500">
          {ok ? "Active · your pages are secure" : "Issuing, usually under 10 minutes"}
        </span>
      </span>
    </li>
  );
}
