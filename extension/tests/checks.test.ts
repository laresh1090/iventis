// @vitest-environment-options {"url":"http://127.0.0.1:4600/"}
/**
 * The nightly checks' page code (src/checks): the practice platform's
 * Tickets step built in jsdom, checked with the real practice pack and the
 * sample event, the way scripts/check-packs.ts runs it in Chrome.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { judgeFill, judgeVisit, listingSourceSchema, sitePackSchema, type SitePack } from "@iventis/site-pack";
import { beforeEach, describe, expect, it } from "vitest";
import { checkPage } from "../src/checks/page-check.ts";
import { sampleSource } from "../src/checks/sample.ts";

const pack: SitePack = sitePackSchema.parse(
  JSON.parse(readFileSync(resolve(import.meta.dirname, "../../backend/site-packs/practice.json"), "utf8")),
);
const tickets = pack.pages.find((p) => p.id === "tickets")!;
const source = sampleSource("practice", "http://localhost:3000", new Date("2026-12-23T02:00:00Z"));
const fast = { waitMs: 300, quietMs: 200 };

function ticketsStep(nameLabel = "Ticket name", heading = "Tickets") {
  history.replaceState(null, "", "/create/tickets");
  document.body.innerHTML = `<h1>${heading}</h1><form>
    <label for="d1">${nameLabel}</label><input id="d1" type="text">
    <label for="d2">Price (₦)</label><input id="d2" type="number">
    <label for="d3">Quantity</label><input id="d3" type="number">
    <label><input type="checkbox"> Free ticket</label></form>`;
}

beforeEach(() => {
  document.body.innerHTML = "";
});

describe("the sample event", () => {
  it("is a valid listing source, 45 days ahead, with every part a pack can fill", () => {
    expect(listingSourceSchema.safeParse(source).success).toBe(true);
    expect(source.event.startDate).toBe("2027-02-06");
    expect(source.event.title).not.toMatch(/test/i);
    expect(source.tickets[0]).toMatchObject({ free: false, currency: "GBP" });
    expect(source.event.coverUrl).toBe("http://localhost:3000/covers/festival-phones");
  });
});

describe("checking one step", () => {
  it("fills an unchanged step from the sample event: same", async () => {
    ticketsStep();
    const { visit, report } = await checkPage(document, pack, "tickets", source, fast);
    expect(visit.detected).toBe("tickets");
    expect(judgeVisit(pack, tickets, visit)).toBeNull();
    expect(report?.filled.map((f) => f.field)).toEqual(["ticket-name", "price", "quantity", "free"]);
    expect(judgeFill(report!).outcome).toBe("same");
    expect((document.getElementById("d1") as HTMLInputElement).value).toBe("General admission");
  });

  it("stops at a box whose label changed: major", async () => {
    ticketsStep("Ticket name shown on receipts");
    const { report } = await checkPage(document, pack, "tickets", source, fast);
    const result = judgeFill(report!);
    expect(result.outcome).toBe("major");
    expect(result.summary).toBe('The box that was "Ticket name" is now "Ticket name shown on receipts".');
    expect((document.getElementById("d2") as HTMLInputElement).value).toBe(""); // nothing filled
  });

  it("calls a box it can no longer find minor, and fills the rest", async () => {
    ticketsStep("Name this ticket type");
    const { report } = await checkPage(document, pack, "tickets", source, fast);
    const result = judgeFill(report!);
    expect(result.outcome).toBe("minor");
    expect(result.summary).toBe("1 box we fill is no longer on this step.");
    expect((document.getElementById("d2") as HTMLInputElement).value).toBe("28");
  });

  it("reports a step it can't recognise any more", async () => {
    ticketsStep("Ticket name", "Add your tickets");
    const { visit, report } = await checkPage(document, pack, "tickets", source, fast);
    expect(report).toBeNull();
    expect(judgeVisit(pack, tickets, visit)).toMatchObject({ outcome: "not-recognised" });
    expect(judgeVisit(pack, tickets, visit)?.summary).toContain('"Add your tickets"');
  });
});
