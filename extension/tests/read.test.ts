/**
 * Reading a platform's attendee list (engine/read.ts): cells, a table read
 * page by page with a script-driven "Next" button, and the CSV export with
 * the table as the fallback. Pages are built in jsdom.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { sitePackSchema, toAttendees, type AttendeesRule } from "@iventis/site-pack";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { readAttendees, readCell, readRows, readTable } from "../src/engine/read.ts";
import { summaryLines } from "../src/shared/read-summary.ts";

// The practice platform's real pack: what the extension reads there in the end-to-end test.
const practice = sitePackSchema.parse(JSON.parse(readFileSync(resolve(import.meta.dirname, "../../backend/site-packs/practice.json"), "utf8")));
const rule = practice.attendees!;

const PEOPLE = Array.from({ length: 12 }, (_, i) => ({
  id: `A1-${i + 1}`,
  order: 5001 + i,
  first: `Person${i + 1}`,
  last: "Test",
  email: `person${i + 1}@example.com`,
  status: i === 11 ? "Refunded" : "Attending",
}));

/** A page like the practice platform's: 5 rows a page, "Next" swaps them without a page load. */
function drawList(page = 0) {
  const rows = PEOPLE.slice(page * 5, page * 5 + 5)
    .map(
      (p) => `<tr class="attendee" data-attendee-id="${p.id}"><td class="order">#${p.order}</td>
      <td><b><span class="first">${p.first}</span> <span class="last">${p.last}</span></b><div class="email">${p.email}</div><div class="phone">+234 800</div></td>
      <td class="ticket">General admission</td><td class="date">Dec 22, 2026, 4:05 PM</td><td class="paid">₦4,500.00</td><td class="status">${p.status}</td>
      <td><dl><dt>Company</dt><dd data-q="company">Co ${p.order}</dd><dt>Heard from</dt><dd data-q="heard">Twitter</dd></dl></td></tr>`,
    )
    .join("");
  const last = (page + 1) * 5 >= PEOPLE.length;
  document.body.innerHTML = `<main><h1>Attendees</h1><a data-testid="export-csv" href="/manage/100001/attendees.csv">Export CSV</a>
    <table class="attendees"><tbody>${rows}</tbody></table>
    <nav><button type="button" aria-label="Next page" ${last ? "disabled" : ""}>Next</button></nav></main>`;
  document.querySelector("button[aria-label='Next page']")!.addEventListener("click", () => setTimeout(() => drawList(page + 1), 30));
}

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

describe("cells and rows", () => {
  it("reads text, attributes and patterns", () => {
    drawList();
    const row = document.querySelector("tr.attendee")!;
    expect(readCell(row, { attr: "data-attendee-id" })).toBe("A1-1");
    expect(readCell(row, { selector: ".order", pattern: "\\d+" })).toBe("5001");
    expect(readCell(row, { selector: ".nothing" })).toBe("");
    expect(readCell(row, { selector: "[[bad" })).toBe("");
  });

  it("reads a row's fields and answers with the practice pack", () => {
    drawList();
    const [first] = readRows(document, rule.table!);
    expect(first).toEqual({
      fields: {
        ref: "A1-1",
        orderRef: "5001",
        firstName: "Person1",
        lastName: "Test",
        email: "person1@example.com",
        phone: "+234 800",
        ticket: "General admission",
        orderedAt: "Dec 22, 2026, 4:05 PM",
        amountPaid: "₦4,500.00",
        status: "Attending",
      },
      answers: { Company: "Co 5001", "How did you hear about us?": "Twitter" },
    });
  });
});

describe("the table, page by page", () => {
  it("presses Next until it's disabled, and reads every page", async () => {
    drawList();
    const pages: number[] = [];
    const { raws, pages: n } = await readTable(document, rule.table!, (p) => pages.push(p));
    expect(n).toBe(3);
    expect(pages).toEqual([1, 2, 3]);
    expect(raws.map((r) => r.fields.ref)).toEqual(PEOPLE.map((p) => p.id));
    const { attendees } = toAttendees(raws, rule);
    expect(attendees.at(-1)).toMatchObject({ status: "refunded", amountPaid: 450000, currency: "NGN", name: "Person12 Test" });
  });

  it("stops at maxPages", async () => {
    drawList();
    const { raws, pages } = await readTable(document, { ...rule.table!, maxPages: 2 });
    expect(pages).toBe(2);
    expect(raws).toHaveLength(10);
  });
});

describe("the export first, the table as the fallback", () => {
  const csv = "Order #,Attendee ID,First name,Last name,Email,Status,Company\r\n5001,A1-1,Ada,Obi,ada@example.com,Attending,Paystack\r\n";

  it("downloads the export with the organiser's sign-in", async () => {
    drawList();
    const fetchMock = vi.fn(async () => new Response(`\uFEFF${csv}`));
    vi.stubGlobal("fetch", fetchMock);
    const out = await readAttendees(document, new URL("http://127.0.0.1:4600/manage/100001/attendees"), rule);
    expect(fetchMock).toHaveBeenCalledWith("http://127.0.0.1:4600/manage/100001/attendees.csv", { credentials: "include" });
    expect(out).toMatchObject({ method: "export", pages: 1, exportError: null });
    expect(out.raws).toEqual([{ fields: { ref: "A1-1", orderRef: "5001", firstName: "Ada", lastName: "Obi", email: "ada@example.com", status: "Attending" }, answers: { Company: "Paystack" } }]);
  });

  it("reads the table when the export comes back as a sign-in page", async () => {
    drawList();
    vi.stubGlobal("fetch", vi.fn(async () => new Response("<!doctype html><h1>Sign in</h1>")));
    const out = await readAttendees(document, new URL("http://127.0.0.1:4600/manage/100001/attendees"), rule);
    expect(out.method).toBe("table");
    expect(out.exportError).toBe("The export came back as a web page, not a file.");
    expect(out.raws).toHaveLength(12);
  });

  it("refuses an export link to another site, and fails without a table to fall back on", async () => {
    document.body.innerHTML = `<a data-testid="export-csv" href="https://evil.test/x.csv">Export</a>`;
    const exportOnly: AttendeesRule = { ...rule, table: undefined };
    await expect(readAttendees(document, new URL("http://127.0.0.1:4600/manage/1/attendees"), exportOnly)).rejects.toThrow("another site");
  });
});

describe("an export made by buttons (Eventbrite)", () => {
  const eventbrite = sitePackSchema.parse(JSON.parse(readFileSync(resolve(import.meta.dirname, "../../backend/site-packs/eventbrite.json"), "utf8"))).attendees!;
  const csv =
    "Order ID,Order date,Attendee first name,Attendee last name,Attendee email,Phone number,Event name,Ticket type,Currency,Ticket price,Barcode number,Seating location 1,Guest,What do you build?\n" +
    "15412089583,2026-07-30 23:23:41,Ada,Obi,ada@example.com,,The Creative Founder's Circle,General Admission,USD,0.00,1541208958322792773475001,,No,Fashion";

  /** Eventbrite's report page: "Export" opens a drawer with CSV/XLSX and "Export CSV". */
  function drawReport() {
    document.body.innerHTML = `<main><button data-testid="export-button">Export</button></main>`;
    document.querySelector("[data-testid=export-button]")!.addEventListener("click", () => {
      document.body.insertAdjacentHTML(
        "beforeend",
        `<div role="dialog"><input type="radio" name="attendees-export-format" value="csv"><input type="radio" name="attendees-export-format" value="xlsx" checked>
        <button data-heap-id="reports-attendees-export-drawer-submit">Export CSV</button></div>`,
      );
    });
  }

  it("presses the buttons in order while the download is caught, then reads the file", async () => {
    drawReport();
    const pressed: string[] = [];
    document.addEventListener("click", (e) => pressed.push((e.target as Element).getAttribute("data-testid") ?? (e.target as Element).getAttribute("value") ?? "submit"), true);
    const catchFile = vi.fn(async (trigger: () => Promise<void>, waitMs: number, hosts: string[]) => {
      await trigger();
      expect([waitMs, hosts]).toEqual([90_000, ["eb-reporting-export-report-data-prod.s3.amazonaws.com"]]);
      expect((document.querySelector("input[value=csv]") as HTMLInputElement).checked).toBe(true); // CSV, not the remembered XLSX
      return `\uFEFF${csv}`;
    });
    const out = await readAttendees(document, new URL("https://www.eventbrite.com/myevent/1/reports/attendees"), eventbrite, undefined, catchFile);
    expect(pressed).toEqual(["export-button", "csv", "submit"]);
    expect(out.method).toBe("export");
    const { attendees } = toAttendees(out.raws, eventbrite);
    expect(attendees).toEqual([
      expect.objectContaining({ ref: "1541208958322792773475001", name: "Ada Obi", email: "ada@example.com", ticket: "General Admission", amountPaid: 0, currency: "USD", answers: { "What do you build?": "Fashion" } }),
    ]);
  });

  it("says so when the export button is missing", async () => {
    document.body.innerHTML = "<main></main>";
    vi.useFakeTimers();
    const pending = readAttendees(document, new URL("https://www.eventbrite.com/myevent/1/reports/attendees"), eventbrite, undefined, async (trigger) => {
      await trigger();
      return "";
    });
    const check = expect(pending).rejects.toThrow("The export button isn't on the page.");
    await vi.advanceTimersByTimeAsync(11_000);
    await check;
    vi.useRealTimers();
  });
});

describe("what the panel and the card say", () => {
  it("puts the outcome in words", () => {
    const lines = summaryLines(
      { received: 9, newGuests: 3, alreadyGuests: 1, cancelled: 1, keptOnList: 0, newContacts: 3, skipped: 2, method: "export", pages: 1, guests: { attending: 7, cancelled: 1, refunded: 1, paidMinor: 0, currency: null, readAt: null } },
      "Practice platform",
    );
    expect(lines).toEqual([
      "3 new guests on your list",
      "1 taken off (cancelled or refunded on Practice platform)",
      "1 already on your list",
      "7 attending from Practice platform in all",
      "2 rows without a usable email skipped",
    ]);
  });
});
