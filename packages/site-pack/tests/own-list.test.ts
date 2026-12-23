/** Guessing columns and Google Sheet addresses for lists on organisers' own pages (own-list.ts, D-73). */
import { describe, expect, it } from "vitest";
import { exactHeading, guessColumns, ownListSchema, sheetCsvUrl } from "../src/index.ts";

describe("guessColumns", () => {
  it("a Google Form's responses sheet", () => {
    const headings = ["Timestamp", "Email Address", "First name", "Last name", "WhatsApp number", "Company name", "Which sessions?"];
    const rows = [["12/20/2026 14:05:00", "ngozi@eze.ng", "Ngozi", "Eze", "08031234567", "Andela", "Keynote, Panel"]];
    expect(guessColumns(headings, rows)).toEqual({ orderedAt: 0, email: 1, firstName: 2, lastName: 3, phone: 4 });
  });

  it("no headings: what the values look like", () => {
    const rows = [
      ["Ngozi Eze", "ngozi@eze.ng", "+234 803 123 4567"],
      ["Tunde Bakare", "tunde@bakare.ng", "0803 555 0101"],
    ];
    expect(guessColumns(["", "", ""], rows)).toEqual({ email: 1, phone: 2, name: 0 });
  });

  it("an email heading over values that aren't addresses isn't the email", () => {
    expect(guessColumns(["Email me updates", "Contact"], [["Yes", "a@b.ng"], ["No", "c@d.ng"]])).toEqual({ email: 1 });
  });
});

describe("sheetCsvUrl", () => {
  it("the open tab's CSV, the first tab without a gid, nothing for other sites", () => {
    const id = "1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789";
    expect(sheetCsvUrl(`https://docs.google.com/spreadsheets/d/${id}/edit#gid=184720`)).toBe(`https://docs.google.com/spreadsheets/d/${id}/export?format=csv&gid=184720`);
    expect(sheetCsvUrl(`https://docs.google.com/spreadsheets/d/${id}/edit`)).toBe(`https://docs.google.com/spreadsheets/d/${id}/export?format=csv&gid=0`);
    expect(sheetCsvUrl("https://docs.google.com/document/d/abc/edit")).toBeNull();
    expect(sheetCsvUrl("https://example.com/spreadsheets/d/x")).toBeNull();
  });

  it("the saved sheet is checked by the API", () => {
    const csvUrl = sheetCsvUrl("https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789/edit")!;
    expect(ownListSchema.safeParse({ kind: "sheet", csvUrl, columns: { email: exactHeading("Email Address (work)") } }).success).toBe(true);
    expect(new RegExp(exactHeading("Email Address (work)")).test("Email Address (work)")).toBe(true);
    expect(ownListSchema.safeParse({ kind: "sheet", csvUrl, columns: { name: "^Name$" } }).success).toBe(false);
  });
});
