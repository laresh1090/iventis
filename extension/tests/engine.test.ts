/**
 * The filling engine against forms built in jsdom that behave like real
 * platforms: state updated only by events, a scripted dropdown, a rich-text
 * editor that listens to beforeinput, and a box that appears after an answer.
 * The pack is the practice platform's real pack (backend/site-packs/practice.json).
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { sitePackSchema, type ListingSource, type SitePack } from "@iventis/site-pack";
import { beforeEach, describe, expect, it } from "vitest";
import { detectPage, readSuccess } from "../src/engine/detect.ts";
import { controls, findControl, kindOf, labelOf, looksGenerated, selectorFor } from "../src/engine/dom.ts";
import { fillPage } from "../src/engine/fill.ts";
import { takeFingerprint } from "../src/engine/fingerprint.ts";
import { scanPage, scanSuccess } from "../src/recorder/scan.ts";

const pack: SitePack = sitePackSchema.parse(
  JSON.parse(readFileSync(resolve(import.meta.dirname, "../../backend/site-packs/practice.json"), "utf8")),
);

const source: ListingSource = {
  platform: "practice",
  event: {
    id: "evt_1",
    title: "Lagos Product Summit",
    summary: "Builders and product people, one evening.",
    description: "First paragraph.\n\nSecond paragraph.",
    descriptionHtml: "<p>First paragraph.</p><p>Second paragraph.</p>",
    category: "meetup",
    format: "in_person",
    tags: ["product", "ai"],
    timezone: "Africa/Lagos",
    startDate: "2030-06-01",
    startTime: "20:00",
    endDate: "2030-06-01",
    endTime: "23:30",
    startsAt: "2030-06-01T19:00:00.000Z",
    endsAt: "2030-06-01T22:30:00.000Z",
    venueName: "The Hall",
    address: "12 Admiralty Way",
    city: "Lagos",
    online: false,
    coverUrl: null,
    pageUrl: "http://localhost:3000/e/lagos/summit?src=practice",
    currency: "NGN",
    isFree: false,
    capacity: 50,
  },
  organiser: { name: "Amara", workspace: "Lagos Founders" },
  tickets: [
    { name: "Early bird", price: 4500, priceMinor: 450_000, free: false, currency: "NGN", capacity: 50, salesStartDate: null, salesStartTime: null, salesEndDate: null, salesEndTime: null },
  ],
  agenda: [],
  speakers: [],
};

/** The page's own state, like a React app's: only events change it. */
let state: Record<string, unknown>;
let events: number;

const TIMES = ["7:30 PM", "8:00 PM", "8:30 PM", "11:30 PM"];

function render(step: string) {
  document.body.innerHTML = "";
  history.replaceState(null, "", `/create/${step}`);
  const html: Record<string, string> = {
    basics: `<h1>Basic info</h1><form>
      <label for="a1">Event title *</label><input id="a1" type="text" data-key="title" maxlength="75">
      <label for="a2">Summary</label><textarea id="a2" data-key="summary"></textarea>
      <label for="a3">Category</label><select id="a3" data-key="category"><option value="">Choose</option><option value="c1">Business</option><option value="c5">Community</option><option value="c6">Other</option></select>
      <input type="text" aria-label="Tags" data-key="tags">
      <div role="radiogroup" aria-label="Where will it happen?">
        <label><input type="radio" name="format" value="venue"> At a venue</label>
        <label><input type="radio" name="format" value="online"> Online</label>
      </div></form>`,
    when: `<h1>Date and location</h1><form>
      <label for="b1">Start date</label><input id="b1" type="text" data-key="startDate">
      <span id="st">Start time</span>
      <div class="pv-select"><div class="pv-select__control"><input role="combobox" aria-labelledby="st" readonly></div></div>
      <label for="b2">End date</label><input id="b2" type="text" data-key="endDate">
      <label for="b3">End time</label><select id="b3" data-key="endTime"><option value="">Select</option>${TIMES.map((t) => `<option>${t}</option>`).join("")}</select>
      <label for="b4">Venue name</label><input id="b4" type="text" data-key="venue">
      <div id="addr" style="display:none"><label for="b5">Address</label><input id="b5" type="text" data-key="address"></div>
      <label for="b6">City</label><input id="b6" type="text" data-key="city"></form>`,
    details: `<h1>Details</h1><form><span id="dl">Description</span><div class="editor" contenteditable="true" role="textbox" aria-labelledby="dl"></div>
      <label for="c1">Website or registration link</label><input id="c1" type="text" data-key="website"></form>`,
    tickets: `<h1>Tickets</h1><form>
      <label for="d1">Ticket name</label><input id="d1" type="text" data-key="ticketName">
      <label for="d2">Price (₦)</label><input id="d2" type="number" data-key="price">
      <label for="d3">Quantity</label><input id="d3" type="number" data-key="quantity">
      <label><input type="checkbox" data-key="free"> Free ticket</label></form>`,
  };
  document.body.innerHTML = html[step]!;
  const form = document.querySelector("form")!;
  const onChange = (e: Event) => {
    events += 1;
    const el = e.target as HTMLInputElement;
    if (el.name === "format") {
      state.format = el.value;
      // The address appears only for venue events (in a moment, like a real app re-rendering).
      setTimeout(() => {
        const addr = document.getElementById("addr");
        if (addr) addr.style.display = state.format === "venue" ? "" : "none";
      }, 50);
      return;
    }
    if (el.dataset.key) state[el.dataset.key] = el.type === "checkbox" ? el.checked : el.value;
  };
  form.addEventListener("input", onChange);
  form.addEventListener("change", onChange);
  // Address visible already when the format was chosen on the earlier step.
  if (state.format === "venue") document.getElementById("addr")?.style.removeProperty("display");

  const box = document.querySelector(".pv-select");
  box?.querySelector(".pv-select__control")!.addEventListener("mousedown", () => {
    if (box.querySelector('[role="listbox"]')) return box.querySelector('[role="listbox"]')!.remove();
    const menu = document.createElement("div");
    menu.setAttribute("role", "listbox");
    menu.id = "menu-1";
    menu.innerHTML = TIMES.map((t) => `<div role="option">${t}</div>`).join("");
    box.appendChild(menu);
    box.querySelector("input")!.setAttribute("aria-controls", "menu-1");
    menu.addEventListener("mousedown", (ev) => {
      const opt = (ev.target as Element).closest('[role="option"]');
      if (!opt) return;
      state.startTime = opt.textContent;
      (box.querySelector("input") as HTMLInputElement).value = opt.textContent!;
      menu.remove();
    });
  });

  const editor = document.querySelector<HTMLElement>(".editor");
  editor?.addEventListener("beforeinput", (e) => {
    const ev = e as InputEvent;
    e.preventDefault();
    const paras = (state.description as string[] | undefined) ?? [];
    if (ev.inputType === "deleteContentBackward") paras.length = 0;
    if (ev.inputType === "insertParagraph") paras.push("");
    if (ev.inputType === "insertText") {
      if (!paras.length) paras.push("");
      paras[paras.length - 1] += ev.data ?? "";
    }
    state.description = paras;
    editor.innerHTML = paras.map((p) => `<p>${p}</p>`).join("");
  });
}

const url = () => new URL(location.href);
const page = (id: string) => pack.pages.find((p) => p.id === id)!;

beforeEach(() => {
  state = {};
  events = 0;
});

describe("reading the page", () => {
  it("finds labels the ways platforms write them", () => {
    render("basics");
    const title = findControl(document, { label: "^Event title" })!;
    expect(labelOf(title)).toBe("Event title *");
    expect(labelOf(findControl(document, { label: "^Tags$" })!)).toBe("Tags");
    const radio = findControl(document, { name: "format" })!;
    expect(labelOf(radio)).toBe("Where will it happen?");
    expect(kindOf(title)).toBe("text");
    expect(controls(document)).toHaveLength(6);
  });

  it("recognises steps and the published page", () => {
    render("when");
    expect(detectPage(document, url(), pack)?.id).toBe("when");
    document.body.innerHTML = '<h1>Your event is live!</h1><a id="view" href="/e/100004">View</a>';
    history.replaceState(null, "", "/events/100004");
    expect(detectPage(document, url(), pack)).toBeNull();
    expect(readSuccess(document, url(), pack)).toEqual({ url: "http://127.0.0.1:4600/e/100004", externalId: "100004" });
  });

  it("avoids ids that change every load", () => {
    expect(looksGenerated("f-k3j9x2")).toBe(true);
    expect(looksGenerated(":r1:")).toBe(true);
    expect(looksGenerated("event-title")).toBe(false);
    document.body.innerHTML = '<input id="f-k3j9x2" name="title"><input id="eventTitle">';
    expect(selectorFor(document.querySelector("[name=title]")!)).toBe('input[name="title"]');
    expect(selectorFor(document.getElementById("eventTitle")!)).toBe("#eventTitle");
  });
});

describe("filling", () => {
  it("fills every step so the page's own state has the values", async () => {
    render("basics");
    const basics = await fillPage(document, pack, page("basics"), source);
    expect(basics.check).toEqual([]);
    expect(state).toMatchObject({ title: "Lagos Product Summit", summary: "Builders and product people, one evening.", category: "c5", tags: "product, ai", format: "venue" });

    render("when");
    const when = await fillPage(document, pack, page("when"), source);
    expect(when.check).toEqual([]);
    expect(state).toMatchObject({ startDate: "06/01/2030", startTime: "8:00 PM", endDate: "06/01/2030", endTime: "11:30 PM", venue: "The Hall", address: "12 Admiralty Way", city: "Lagos" });

    render("details");
    const details = await fillPage(document, pack, page("details"), source);
    expect(details.check).toEqual([]);
    expect(state.description).toEqual(["First paragraph.", "Second paragraph."]);
    expect(state.website).toBe("http://localhost:3000/e/lagos/summit?src=practice");

    render("tickets");
    const tickets = await fillPage(document, pack, page("tickets"), source);
    expect(tickets.filled.map((f) => [f.field, f.value])).toEqual([
      ["ticket-name", "Early bird"],
      ["price", "4500"],
      ["quantity", "50"],
      ["free", "No"],
    ]);
    expect(state).toMatchObject({ ticketName: "Early bird", price: "4500", quantity: "50" });
  });

  it("waits for a box that appears after an answer, and reports it when it never does", async () => {
    state.format = "online"; // address hidden; this event says in person though
    render("when");
    const online = { ...source, event: { ...source.event, format: "online" } };
    const skipped = await fillPage(document, pack, page("when"), online);
    expect(skipped.skipped.map((s) => [s.field, s.reason])).toEqual([["venue", "condition"], ["address", "condition"]]);

    state.format = "online";
    render("when");
    const stuck = await fillPage(document, pack, page("when"), source);
    expect(stuck.check).toEqual([{ field: "address", label: "Address", reason: "not-visible", attempted: "12 Admiralty Way" }]);
  });

  it("changes nothing the second time", async () => {
    render("basics");
    await fillPage(document, pack, page("basics"), source);
    const after = events;
    const again = await fillPage(document, pack, page("basics"), source);
    expect(events).toBe(after);
    expect(again.filled).toHaveLength(5);
  });

  it("names the reason for every box it can't fill", async () => {
    render("basics");
    document.querySelector('[aria-label="Tags"]')!.remove();
    const odd = {
      ...source,
      event: { ...source.event, summary: "", category: "rave", format: "boat" },
    };
    const custom: SitePack = {
      ...pack,
      fields: pack.fields.map((f) => (f.field === "category" ? { ...f, transform: [{ name: "map" as const, table: { meetup: "Community" } }] } : f)),
    };
    const report = await fillPage(document, custom, page("basics"), odd);
    expect(report.check.map((c) => [c.field, c.reason, c.attempted])).toEqual([
      ["summary", "no-value", undefined],
      ["category", "unmapped-value", "rave"],
      ["tags", "not-found", "product, ai"],
      ["format", "unmapped-value", "boat"],
    ]);
    expect(report.filled.map((f) => f.field)).toEqual(["title"]);
  });
});

describe("drift", () => {
  it("fills when the step matches its baseline", async () => {
    render("basics");
    const recorded: SitePack = { ...pack, baseline: { basics: takeFingerprint(document, pack, "basics", source) } };
    expect((await fillPage(document, recorded, page("basics"), source)).drift).toBe("none");
  });

  it("a box found by its label that is relabelled just goes missing: nothing lands in the wrong box", async () => {
    render("basics");
    const recorded: SitePack = { ...pack, baseline: { basics: takeFingerprint(document, pack, "basics", source) } };
    render("basics");
    document.querySelector('label[for="a1"]')!.textContent = "Organiser name";
    const report = await fillPage(document, recorded, page("basics"), source);
    expect(report.drift).toBe("minor");
    expect(report.check).toEqual([{ field: "title", label: "Event title", reason: "not-found", attempted: "Lagos Product Summit" }]);
    expect(state.title).toBeUndefined();
  });

  it("a box found by selector whose label changed blocks the whole step", async () => {
    const bySelector: SitePack = {
      ...pack,
      fields: pack.fields.map((f) => (f.field === "title" ? { ...f, find: { selector: "#a1" } } : f)),
    };
    render("basics");
    const recorded: SitePack = { ...bySelector, baseline: { basics: takeFingerprint(document, bySelector, "basics", source) } };
    render("basics");
    document.querySelector('label[for="a1"]')!.textContent = "Organiser name";
    const blocked = await fillPage(document, recorded, page("basics"), source);
    expect(blocked).toMatchObject({ drift: "major", driftSummary: 'The box that was "Event title *" is now "Organiser name".', filled: [] });
    expect(state).toEqual({});
  });
});

describe("recording", () => {
  it("records controls once per radio group, with labels and redacted values", () => {
    render("basics");
    (document.getElementById("a1") as HTMLInputElement).value = "My Summit";
    const tags = document.querySelector('[aria-label="Tags"]') as HTMLInputElement;
    tags.value = "amara@example.com";
    (document.querySelector('input[value="online"]') as HTMLInputElement).checked = true;
    const scanned = scanPage(document, "http://127.0.0.1:4600/create/basics");
    expect(scanned.heading).toBe("Basic info");
    expect(scanned.controlCount).toBe(6);
    expect(scanned.controls.map((c) => [c.label, c.kind, c.value])).toEqual([
      ["Event title *", "text", "My Summit"],
      ["Summary", "textarea", null],
      ["Category", "select", null],
      ["Tags", "text", "[email]"],
      ["Where will it happen?", "radio", "Online"],
    ]);
    expect(scanned.controls[0]).toMatchObject({ required: true, maxLength: 75, selector: "#a1" });
    expect(scanned.controls[2]!.options).toHaveLength(4);
    expect(scanned.controls[4]!.options).toEqual([
      { value: "venue", text: "At a venue" },
      { value: "online", text: "Online" },
    ]);
  });

  it("records the published page's links", () => {
    document.body.innerHTML = '<h1>Your event is live!</h1><a href="/e/7">View your event</a>';
    expect(scanSuccess(document, "http://127.0.0.1:4600/events/7")).toEqual({
      url: "http://127.0.0.1:4600/events/7",
      heading: "Your event is live!",
      links: [{ href: "http://127.0.0.1:4600/e/7", text: "View your event" }],
    });
  });
});
