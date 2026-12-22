/**
 * The panel Iventis shows on the platform's own page while filling: what was
 * filled on this step, what the organiser should check, and the buttons
 * "Fill again" and "Stop". Bottom-right, collapsible to a small pill.
 *
 * Built with plain DOM (no React) to keep the script put into every platform
 * page small, inside a CLOSED shadow root: the platform's CSS can't reach in
 * and ours can't leak out. All text goes in with textContent, never as HTML,
 * so nothing from the event or the platform can inject markup.
 *
 * It also outlines the boxes it touched on the page itself: green = filled,
 * amber dashes = check this one (see markFields).
 */
import type { FillReport } from "@iventis/site-pack";
import { CHECK_REASONS } from "@iventis/site-pack/reasons";
import { iconSvg, type IconName } from "../ui/icons.ts";
import { PANEL_CSS } from "./panel-css.ts";

export type PanelState =
  | { status: "waiting" }
  | { status: "filling"; pageName: string }
  | { status: "filled"; report: FillReport }
  | { status: "blocked"; report: FillReport }
  | { status: "published"; url: string | null; saved: boolean };

export type PanelOptions = {
  platformName: string;
  eventTitle: string;
  onRefill: () => void;
  onStop: () => void;
  /** Scrolls to and focuses a box from the "check" list. */
  onFocusField: (field: string) => void;
};

type Child = Node | string | null | false | undefined;

/** Tiny element builder: h("button", { class: "x", onclick }, "Text"). */
export function h(tag: string, attrs: Record<string, string | ((e: Event) => void) | boolean | undefined> = {}, ...children: Child[]): HTMLElement {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === false) continue;
    if (typeof v === "function") el.addEventListener(k.replace(/^on/, ""), v);
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const c of children) if (c) el.append(c);
  return el;
}

/** An icon (our own fixed SVG markup, never text from a page). */
export function icon(name: IconName, size = 16): HTMLElement {
  const span = h("span", { class: "icon" });
  span.innerHTML = iconSvg(name, size);
  return span;
}

export function createPanel(options: PanelOptions) {
  const host = document.createElement("div");
  host.id = "iventis-panel-host";
  // The host itself must never be affected by the page's CSS.
  host.style.cssText = "all: initial; position: fixed; right: 16px; bottom: 16px; z-index: 2147483646;";
  const root = host.attachShadow({ mode: "closed" });
  const style = document.createElement("style");
  style.textContent = PANEL_CSS;
  const container = h("div", { class: "wrap" });
  root.append(style, container);
  document.documentElement.append(host);

  let collapsed = false;
  let state: PanelState = { status: "waiting" };

  const brand = () =>
    h("div", { class: "brand" }, h("span", { class: "mark" }, icon("ticket", 14)), h("span", { class: "word" }, "iventis"), h("span", { class: "chip" }, options.platformName));

  function body(): HTMLElement {
    switch (state.status) {
      case "waiting":
        return h("div", { class: "body" },
          h("p", { class: "lead" }, `Listing "${options.eventTitle}".`),
          h("p", { class: "muted" }, `Go through ${options.platformName}'s create-event form. Iventis fills each step as it opens.`),
        );
      case "filling":
        return h("div", { class: "body" }, h("p", { class: "lead row" }, h("span", { class: "spinner" }), `Filling ${state.pageName}…`));
      case "blocked":
        return h("div", { class: "body" },
          h("div", { class: "notice warn" }, icon("alert"), h("div", {},
            h("b", {}, `${options.platformName} changed this step`),
            h("p", {}, `So Iventis didn't fill "${state.report.pageName}": answers could land in the wrong boxes. Please fill it yourself. We've been told and will update the map.`),
            h("p", { class: "small" }, state.report.driftSummary),
          )),
          actions(),
        );
      case "filled": {
        const r = state.report;
        return h("div", { class: "body" },
          h("p", { class: "lead" }, h("span", { class: "ok" }, icon("check")), `${r.pageName}: ${r.filled.length} box${r.filled.length === 1 ? "" : "es"} filled`),
          r.check.length
            ? h("div", { class: "check" },
                h("p", { class: "label" }, `${r.check.length} to check`),
                h("ul", {}, ...r.check.map((c) =>
                  h("li", {},
                    h("button", { class: "linkish", type: "button", onclick: () => options.onFocusField(c.field) }, c.label),
                    h("span", { class: "why" }, CHECK_REASONS[c.reason]),
                  ),
                )),
              )
            : h("p", { class: "muted" }, "Nothing on this step needs you."),
          r.drift === "minor" ? h("p", { class: "small warnText" }, r.driftSummary) : null,
          actions(),
          h("p", { class: "foot" }, `Check the form, then press ${options.platformName}'s own Publish button. Iventis never publishes for you.`),
        );
      }
      case "published":
        return h("div", { class: "body" },
          h("div", { class: "notice good" }, icon("check"), h("div", {},
            h("b", {}, `Listed on ${options.platformName}`),
            h("p", {}, state.saved ? "The link is saved to your event in Iventis." : "Saving the link to Iventis…"),
          )),
          state.url ? h("a", { class: "btn primary", href: state.url, target: "_blank", rel: "noopener" }, "Open the listing", icon("external", 14)) : null,
        );
    }
  }

  function actions(): HTMLElement {
    return h("div", { class: "actions" },
      h("button", { class: "btn", type: "button", onclick: options.onRefill }, icon("refresh", 14), "Fill again"),
      h("button", { class: "btn ghost", type: "button", onclick: options.onStop }, "Stop"),
    );
  }

  function pillText(): string {
    if (state.status === "filled") return state.report.check.length ? `${state.report.check.length} to check` : "Step filled";
    if (state.status === "blocked") return "Fill this step yourself";
    if (state.status === "published") return "Listed";
    if (state.status === "filling") return "Filling…";
    return "Ready";
  }

  function render() {
    container.replaceChildren(
      collapsed
        ? h("button", { class: "pill", type: "button", onclick: () => { collapsed = false; render(); }, "aria-label": "Show the Iventis panel" },
            h("span", { class: "mark" }, icon("ticket", 12)), `iventis · ${pillText()}`)
        : h("section", { class: "card", role: "region", "aria-label": "Iventis" },
            h("header", {}, brand(),
              h("button", { class: "iconBtn", type: "button", "aria-label": "Minimise", onclick: () => { collapsed = true; render(); } }, icon("minus"))),
            body(),
          ),
    );
  }

  render();
  return {
    update(next: PanelState) {
      state = next;
      render();
    },
    remove() {
      host.remove();
    },
  };
}

const MARK = "data-iventis-fill";

/** Outlines the boxes on the page: filled (green) and to check (amber). Removes old marks first. */
export function markFields(report: FillReport, find: (field: string) => Element | null) {
  unmarkFields();
  if (!document.getElementById("iventis-marks")) {
    const style = document.createElement("style");
    style.id = "iventis-marks";
    style.textContent = `[${MARK}="ok"]{outline:2px solid #2FB683 !important;outline-offset:2px !important}[${MARK}="check"]{outline:2px dashed #E8B04B !important;outline-offset:2px !important}`;
    document.head.append(style);
  }
  for (const f of report.filled) find(f.field)?.setAttribute(MARK, "ok");
  for (const c of report.check) find(c.field)?.setAttribute(MARK, "check");
}

export function unmarkFields() {
  for (const el of Array.from(document.querySelectorAll(`[${MARK}]`))) el.removeAttribute(MARK);
}

export function removeMarkStyle() {
  unmarkFields();
  document.getElementById("iventis-marks")?.remove();
}
