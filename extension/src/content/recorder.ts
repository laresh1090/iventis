/**
 * The site recorder, put into a page by the service worker while a recording
 * is on (Options › Site recorder, then "Record this site" in the side panel).
 *
 * It captures each step of the platform's create-event form as the person
 * walks through it: every control, label, option and (redacted) value. It
 * captures again when the step changes, when a value is changed, and just
 * before a button or link is pressed (so the last answers on a step aren't
 * lost when the page moves on). Captures go to the service worker, which
 * keeps the recording in extension storage across page loads.
 *
 * A small badge on the page shows it's recording, with "Capture this page",
 * "This is the published page" and "Finish".
 */
import { scanPage, scanSuccess } from "../recorder/scan.ts";
import { send, type ToContent } from "../shared/messages.ts";
import { iconSvg } from "../ui/icons.ts";
import { mainHeading } from "../engine/dom.ts";

declare global {
  interface Window {
    __iventisRecorder?: boolean;
  }
}

function start() {
  const host = document.createElement("div");
  host.style.cssText = "all: initial; position: fixed; left: 16px; bottom: 16px; z-index: 2147483646;";
  const root = host.attachShadow({ mode: "closed" });
  root.innerHTML = `<style>
    .b { font: 600 13px/1.3 Roboto, "Segoe UI", system-ui, sans-serif; display: flex; align-items: center; gap: 6px; padding: 6px; border-radius: 999px;
      background: #0C3130; color: #fff; box-shadow: 0 12px 30px -12px rgba(6,32,31,.7); }
    .dot { color: #ef4444; display: grid; place-items: center; padding-left: 6px; animation: blink 1.4s ease-in-out infinite; }
    @keyframes blink { 50% { opacity: .35; } }
    @media (prefers-reduced-motion: reduce) { .dot { animation: none; } }
    button { all: unset; cursor: pointer; padding: 6px 10px; border-radius: 999px; background: rgba(255,255,255,.1); }
    button:hover, button:focus-visible { background: rgba(255,255,255,.18); }
    .count { padding: 0 6px; color: rgba(255,255,255,.75); font-weight: 500; }
  </style>
  <div class="b" role="region" aria-label="Iventis recorder">
    <span class="dot">${iconSvg("record", 12)}</span><span>Recording</span><span class="count" aria-live="polite"></span>
    <button type="button" data-a="capture">Capture this page</button>
    <button type="button" data-a="success">This is the published page</button>
    <button type="button" data-a="finish">Finish</button>
  </div>`;
  document.documentElement.append(host);
  const count = root.querySelector(".count")!;
  const keys = new Set<string>();
  let lastKey = "";

  function capture() {
    const page = scanPage(document, window.location.href);
    keys.add(`${window.location.pathname}|${page.heading}`);
    count.textContent = `· ${keys.size} page${keys.size === 1 ? "" : "s"}`;
    send({ type: "recorder:page", page }).catch(() => {});
  }
  function markSuccess() {
    send({ type: "recorder:success-page", success: scanSuccess(document, window.location.href) }).catch(() => {});
    count.textContent = "· published page marked";
  }

  root.querySelector('[data-a="capture"]')!.addEventListener("click", capture);
  root.querySelector('[data-a="success"]')!.addEventListener("click", markSuccess);
  root.querySelector('[data-a="finish"]')!.addEventListener("click", () => {
    capture();
    send({ type: "recorder:finish" }).catch(() => {});
  });

  // A new step (address or heading changed): capture it once it settles.
  let settle: ReturnType<typeof setTimeout> | undefined;
  const observer = new MutationObserver(() => {
    clearTimeout(settle);
    settle = setTimeout(() => {
      const key = `${window.location.pathname}|${mainHeading(document)}`;
      if (key !== lastKey) {
        lastKey = key;
        capture();
      }
    }, 800);
  });
  observer.observe(document.body, { childList: true, subtree: true });

  // Values typed: captured a second after the last change, and right before
  // any button or link press (the step may be about to change).
  let typing: ReturnType<typeof setTimeout> | undefined;
  const onChange = () => {
    clearTimeout(typing);
    typing = setTimeout(capture, 1000);
  };
  const onPress = (e: Event) => {
    if (host.contains(e.target as Node)) return;
    if ((e.target as Element | null)?.closest?.("button, a, [role=button], input[type=submit]")) capture();
  };
  document.addEventListener("change", onChange, true);
  document.addEventListener("input", onChange, true);
  document.addEventListener("pointerdown", onPress, true);

  const onMessage = (message: ToContent) => {
    if (message.type === "recorder:capture") capture();
    if (message.type === "recorder:mark-success") markSuccess();
    if (message.type === "recorder:stop") {
      observer.disconnect();
      document.removeEventListener("change", onChange, true);
      document.removeEventListener("input", onChange, true);
      document.removeEventListener("pointerdown", onPress, true);
      chrome.runtime.onMessage.removeListener(onMessage);
      host.remove();
      window.__iventisRecorder = false;
    }
  };
  chrome.runtime.onMessage.addListener(onMessage);

  lastKey = `${window.location.pathname}|${mainHeading(document)}`;
  capture();
}

if (!window.__iventisRecorder) {
  window.__iventisRecorder = true;
  start();
}
