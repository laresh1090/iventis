/**
 * The small card Iventis shows on a platform's attendee page while it reads
 * the guests (two-way listing, D-72): "Reading your guests…", then what was
 * brought in, or what went wrong. Bottom-right, like the filling panel, in a
 * closed shadow root with the same styles; text only ever goes in as text.
 */
import { h, icon } from "./panel.ts";
import { PANEL_CSS } from "./panel-css.ts";

export type ToastState =
  | { status: "reading"; page: number }
  | { status: "saving"; people: number }
  | { status: "done"; lines: string[]; good: boolean }
  | { status: "failed"; message: string };

export type ToastOptions = { platformName: string; eventTitle: string; onOpenGuests: () => void };

const TOAST_CSS = `${PANEL_CSS}
.card { width: 300px; }
.body { gap: 8px; }
.lines { margin: 0; padding: 0 0 0 18px; display: flex; flex-direction: column; gap: 2px; font-size: 13px; color: rgba(255,255,255,.85); }
`;

export function createToast(options: ToastOptions) {
  const host = document.createElement("div");
  host.id = "iventis-toast-host";
  host.style.cssText = "all: initial; position: fixed; right: 16px; bottom: 16px; z-index: 2147483646;";
  const root = host.attachShadow({ mode: "closed" });
  const style = document.createElement("style");
  style.textContent = TOAST_CSS;
  const container = h("div", { class: "wrap" });
  root.append(style, container);
  document.documentElement.append(host);

  let state: ToastState = { status: "reading", page: 1 };
  let timer: ReturnType<typeof setTimeout> | undefined;

  function body(): HTMLElement {
    switch (state.status) {
      case "reading":
        return h("div", { class: "body" },
          h("p", { class: "lead row" }, h("span", { class: "spinner" }), state.page > 1 ? `Reading your guests… page ${state.page}` : "Reading your guests…"),
          h("p", { class: "small" }, `"${options.eventTitle}" on ${options.platformName}. Leave this tab open for a moment.`),
        );
      case "saving":
        return h("div", { class: "body" }, h("p", { class: "lead row" }, h("span", { class: "spinner" }), `Saving ${state.people} ${state.people === 1 ? "person" : "people"} to Iventis…`));
      case "done":
        return h("div", { class: "body" },
          h("div", { class: `notice ${state.good ? "good" : "warn"}` }, icon(state.good ? "check" : "alert"), h("div", {},
            h("b", {}, state.good ? "Guests brought in" : "Read, with a problem"),
            h("ul", { class: "lines" }, ...state.lines.map((l) => h("li", {}, l))),
          )),
          h("div", { class: "actions" }, h("button", { class: "btn", type: "button", onclick: options.onOpenGuests }, icon("users", 14), "See them in Iventis")),
        );
      case "failed":
        return h("div", { class: "body" },
          h("div", { class: "notice warn" }, icon("alert"), h("div", {}, h("b", {}, "Couldn't read the guests"), h("p", {}, state.message))),
        );
    }
  }

  function draw() {
    container.replaceChildren(
      h("div", { class: "card", role: "status", "aria-live": "polite" },
        h("header", {},
          h("div", { class: "brand" }, h("span", { class: "mark" }, icon("ticket", 14)), h("span", { class: "word" }, "iventis"), h("span", { class: "chip" }, options.platformName)),
          h("button", { class: "iconBtn", type: "button", "aria-label": "Close", onclick: () => remove() }, icon("close", 14)),
        ),
        body(),
      ),
    );
  }

  function remove() {
    clearTimeout(timer);
    host.remove();
  }

  draw();
  return {
    set(next: ToastState, closeAfterMs?: number) {
      state = next;
      draw();
      clearTimeout(timer);
      if (closeAfterMs) timer = setTimeout(remove, closeAfterMs);
    },
    remove,
  };
}
