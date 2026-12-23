/**
 * Learning a list on an organiser's own page (engine/own-list.ts, D-73): the
 * click finds the rows and columns, the guess says which column is which,
 * and the saved rule reads the same people again (read.ts).
 */
import { describe, expect, it } from "vitest";
import { guessColumns, toAttendees } from "@iventis/site-pack";
import { learnList, ownTableRule } from "../src/engine/own-list.ts";
import { readRows } from "../src/engine/read.ts";

describe("a table on the organiser's admin page", () => {
  it("rows without the header, a column per cell, headings from the header row", () => {
    document.body.innerHTML = `<div class="wrap"><h1>Registrations</h1>
      <table class="wp-list-table"><thead><tr><th>Name</th><th>Email address</th><th>Phone</th><th>Company</th><th>Registered</th></tr></thead>
      <tbody>
        <tr><td>Ngozi Eze</td><td><a href="mailto:ngozi@eze.ng">ngozi@eze.ng</a></td><td>+234 803 123 4567</td><td>Andela</td><td>2026-12-20 14:05</td></tr>
        <tr><td>Tunde Bakare</td><td><a href="mailto:tunde@bakare.ng">tunde@bakare.ng</a></td><td>0803 555 0101</td><td>Paystack</td><td>2026-12-21 09:30</td></tr>
        <tr><td>Halima Yusuf</td><td><a href="mailto:halima@yusuf.ng">halima@yusuf.ng</a></td><td></td><td>Kuda</td><td>2026-12-22 18:10</td></tr>
      </tbody></table></div>`;
    const list = learnList(document.querySelectorAll("td")[6]!)!;
    expect(list.rows).toHaveLength(3);
    expect(list.headings).toEqual(["Name", "Email address", "Phone", "Company", "Registered"]);
    const fields = guessColumns(list.headings, list.values);
    expect(fields).toEqual({ email: 1, name: 0, phone: 2, orderedAt: 4 });
    const rule = ownTableRule(list, fields, [3]);
    // The saved rule finds the same rows again, the header left out.
    const { attendees, skipped } = toAttendees(readRows(document, rule), {});
    expect(skipped).toEqual([]);
    expect(attendees.map((a) => [a.name, a.email, a.phone, a.answers])).toEqual([
      ["Ngozi Eze", "ngozi@eze.ng", "+234 803 123 4567", { Company: "Andela" }],
      ["Tunde Bakare", "tunde@bakare.ng", "0803 555 0101", { Company: "Paystack" }],
      ["Halima Yusuf", "halima@yusuf.ng", null, { Company: "Kuda" }],
    ]);
  });
});

describe("repeated blocks (cards)", () => {
  it("finds the card as the row, reads labelled pieces, uses the label as the heading", () => {
    const card = (n: string, e: string, t: string) => `<div class="entry card"><h3 class="who">${n}</h3>
      <p><span class="lbl">Email:</span> <span class="val">${e}</span></p>
      <p><span class="lbl">Ticket:</span> <span class="val">${t}</span></p><p class="when">Registered Dec 21, 2026</p></div>`;
    document.body.innerHTML = `<main><section id="entries">${card("Kemi Adeyemi", "kemi@adeyemi.co", "VIP")}${card("Femi Ola", "femi@ola.ng", "Regular")}${card("Ada Obi", "ada@obi.ng", "Regular")}</section></main>`;
    const list = learnList(document.querySelectorAll(".val")[2]!)!;
    expect(list.row).toBe("#entries > div.entry.card");
    // The date line has no label: its first word becomes the heading, and only the date is read.
    expect(list.headings).toEqual(["", "Email", "Ticket", "Registered"]);
    expect(list.values[0]![3]).toBe("Dec 21, 2026");
    const fields = guessColumns(list.headings, list.values);
    expect(fields).toMatchObject({ email: 1, name: 0, ticket: 2, orderedAt: 3 });
    const { attendees } = toAttendees(readRows(document, ownTableRule(list, fields, [])), {});
    expect(attendees.map((a) => [a.name, a.email, a.ticket, a.orderedAt?.slice(0, 4)])).toEqual([
      ["Kemi Adeyemi", "kemi@adeyemi.co", "VIP", "2026"],
      ["Femi Ola", "femi@ola.ng", "Regular", "2026"],
      ["Ada Obi", "ada@obi.ng", "Regular", "2026"],
    ]);
  });

  it("leaves out a header row of the same shape, and takes the address out of a longer cell", () => {
    const row = (a: string, b: string) => `<li class="r"><span>${a}</span><span>${b}</span></li>`;
    document.body.innerHTML = `<ul id="people">${row("Name", "Contact")}${row("Bisi Ade", "Email bisi@ade.ng")}${row("Chidi Okeke", "Email chidi@okeke.ng")}</ul>`;
    const list = learnList(document.querySelectorAll("span")[3]!)!;
    expect(list.rows).toHaveLength(2);
    expect(list.headings).toEqual(["Name", "Contact"]);
    const { attendees } = toAttendees(readRows(document, ownTableRule(list, guessColumns(list.headings, list.values), [])), {});
    expect(attendees.map((a) => a.email)).toEqual(["bisi@ade.ng", "chidi@okeke.ng"]);
  });

  it("a click outside anything that repeats finds nothing", () => {
    document.body.innerHTML = `<main><h1>Welcome</h1><p>Nothing here</p></main>`;
    expect(learnList(document.querySelector("h1")!)).toBeNull();
  });
});
