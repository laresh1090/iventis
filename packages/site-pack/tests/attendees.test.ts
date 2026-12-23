/**
 * Reading guests back from a platform: CSV exports, money, dates, statuses,
 * and the attendees rule in a pack.
 */
import { describe, expect, it } from "vitest";
import {
  attendeePageId,
  attendeeRecordSchema,
  attendeesUrl,
  currencyOf,
  hostPermissions,
  parseCsv,
  parseMoneyMinor,
  parseWhen,
  rowsFromCsv,
  sitePackSchema,
  statusOf,
  summarizePack,
  toAttendees,
  type SitePackInput,
} from "../src/index.ts";

describe("parseCsv", () => {
  it("reads quotes, doubled quotes, new lines in quotes, CRLF and a BOM", () => {
    const csv = '\uFEFFName,Email,Note\r\n"Okafor, Amara",amara@x.com,"said ""hi""\nthen left"\r\n\r\nTunde,tunde@x.com,\n';
    expect(parseCsv(csv)).toEqual([
      ["Name", "Email", "Note"],
      ["Okafor, Amara", "amara@x.com", 'said "hi"\nthen left'],
      ["Tunde", "tunde@x.com", ""],
    ]);
  });
  it("uses semicolons when the header has more of them", () => {
    expect(parseCsv("Name;Email\nAda;ada@x.com")).toEqual([["Name", "Email"], ["Ada", "ada@x.com"]]);
  });
});

describe("values", () => {
  it("turns money into the smallest unit", () => {
    expect(parseMoneyMinor("₦4,500.00")).toBe(450000);
    expect(parseMoneyMinor("$12")).toBe(1200);
    expect(parseMoneyMinor("4.500,50 €")).toBe(450050);
    expect(parseMoneyMinor("Free")).toBe(0);
    expect(parseMoneyMinor("")).toBeNull();
    expect(parseMoneyMinor("n/a")).toBe(0);
    expect(parseMoneyMinor("pending")).toBeNull();
  });
  it("finds the currency", () => {
    expect(currencyOf("NGN 4,500")).toBe("NGN");
    expect(currencyOf("₦4,500")).toBe("NGN");
    expect(currencyOf("£20")).toBe("GBP");
    expect(currencyOf("4500")).toBeNull();
  });
  it("reads dates, day-first ones too", () => {
    expect(parseWhen("2026-12-22T15:05:00Z")).toBe("2026-12-22T15:05:00.000Z");
    expect(parseWhen("Dec 22, 2026 at 4:05 PM")).not.toBeNull();
    expect(parseWhen("22/12/2026 16:05")).toBe(new Date(2026, 11, 22, 16, 5).toISOString());
    expect(parseWhen("yesterday-ish")).toBeNull();
  });
  it("maps status words, refunds first", () => {
    expect(statusOf("Attending", undefined)).toBe("attending");
    expect(statusOf("Cancelled", undefined)).toBe("cancelled");
    expect(statusOf("Refunded (cancelled)", undefined)).toBe("refunded");
    expect(statusOf("Not going", { cancelled: "not going" })).toBe("cancelled");
    expect(statusOf("", undefined)).toBe("attending");
  });
});

describe("rowsFromCsv + toAttendees", () => {
  const rule = {
    link: { selector: "a.export" },
    columns: { ref: "^attendee #", orderRef: "^order #", firstName: "^first name", lastName: "^last name", email: "^email", ticket: "^ticket", orderedAt: "^order date", amountPaid: "^paid", status: "^status" },
    answers: "rest" as const,
  };
  const csv = [
    "Order #,Attendee #,First Name,Last Name,Email,Ticket Type,Order Date,Paid,Status,Company,How did you hear?",
    "5001,A1,Amara,Okafor,AMARA@x.com ,Early bird,2026-12-20T10:00:00Z,₦4500.00,Attending,Paystack,Twitter",
    "5002,,Kemi,Bello,kemi@x.com,Regular,2026-12-21T11:00:00Z,₦6000.00,Refunded,,",
    "5003,A3,No,Email,,Regular,,,Attending,,",
    "5004,A4,Bad,Email,not-an-email,Regular,,,Attending,,",
    "5001,A1,Amara,Okafor,amara@x.com,Early bird,2026-12-20T10:00:00Z,₦4500.00,Cancelled,Paystack,Twitter",
  ].join("\n");

  it("reads columns by header and keeps the other columns as answers", () => {
    const raws = rowsFromCsv(csv, rule);
    expect(raws).toHaveLength(5);
    expect(raws[0]!.fields.email).toBe("AMARA@x.com ");
    expect(raws[0]!.answers).toEqual({ Company: "Paystack", "How did you hear?": "Twitter" });
  });

  it("checks people, skips rows without a usable email and keeps the last row per person", () => {
    const { attendees, skipped } = toAttendees(rowsFromCsv(csv, rule), {});
    expect(skipped).toEqual([
      { row: 3, reason: "No email" },
      { row: 4, reason: '"not-an-email" isn\'t an email address' },
    ]);
    expect(attendees.map((a) => [a.ref, a.status])).toEqual([
      ["5002:kemi@x.com", "refunded"],
      ["A1", "cancelled"],
    ]);
    const amara = attendees[1]!;
    expect(amara).toMatchObject({ name: "Amara Okafor", email: "amara@x.com", ticket: "Early bird", amountPaid: 450000, currency: "NGN" });
    expect(attendeeRecordSchema.safeParse(amara).success).toBe(true);
  });

  it("explains an export without an email column", () => {
    expect(() => rowsFromCsv("Name\nAda", rule)).toThrow(/no email column/);
  });
});

describe("the attendees rule in a pack", () => {
  const base: SitePackInput = {
    schema: 1,
    id: "demo",
    name: "Demo",
    version: "2026-12-22.1",
    status: "published",
    hosts: ["*.demo.test"],
    startUrl: "https://www.demo.test/create",
    pages: [{ id: "basics", name: "Basics", match: { url: "^/create" } }],
    fields: [],
    success: { match: { url: "^/done" } },
  };
  const attendees = {
    urlTemplate: "https://www.demo.test/manage/{{id}}/attendees",
    page: { url: "^/manage/\\d+/attendees" },
    idPattern: "/manage/(\\d+)/attendees",
    table: { row: "tr.attendee", cells: { email: { selector: ".email" } } },
  };

  it("accepts a good rule and builds the address", () => {
    const pack = sitePackSchema.parse({ ...base, attendees });
    expect(attendeesUrl(pack.attendees!, "42")).toBe("https://www.demo.test/manage/42/attendees");
    expect(attendeePageId(pack.attendees!, "https://www.demo.test/manage/42/attendees?page=2")).toBe("42");
  });

  it("refuses a rule without {{id}}, an email, or on another site", () => {
    const issues = (a: object) => sitePackSchema.safeParse({ ...base, attendees: a }).error?.issues.map((i) => i.message) ?? [];
    expect(issues({ ...attendees, urlTemplate: "https://www.demo.test/attendees" })).toContain("urlTemplate needs {{id}}.");
    expect(issues({ ...attendees, table: { row: "tr", cells: { name: {} } } })).toContain("Map the email cell.");
    expect(issues({ ...attendees, urlTemplate: "https://evil.test/{{id}}" })).toContain("attendees.urlTemplate is not on one of the pack's hosts.");
    expect(issues({ urlTemplate: attendees.urlTemplate, page: attendees.page })).toContain("Give export, table, or both.");
    expect(issues({ ...attendees, export: { columns: { email: "^email" } } })).toContain("Give the export's link or the buttons to press (run).");
  });

  it("takes an export made by buttons (Eventbrite), its file hosts, and leaves the platform's own columns out of the answers", () => {
    const pack = sitePackSchema.parse({
      ...base,
      attendees: {
        ...attendees,
        export: {
          run: { clicks: [{ testId: "export-button" }, { selector: "button.submit" }] },
          fileHosts: ["files.demo-storage.test"],
          columns: { email: "^attendee email$", ref: "^barcode" },
          answers: "rest",
          ignore: ["^event name$", "^seating"],
        },
        absentMeansCancelled: true,
      },
    });
    expect(summarizePack(pack).fileHosts).toEqual(["files.demo-storage.test"]);
    expect(hostPermissions(summarizePack(pack))).toEqual(["https://*.demo.test/*", "https://files.demo-storage.test/*"]);
    const raws = rowsFromCsv("Barcode,Attendee email,Event name,Seating location 1,Company\n1,a@x.com,Demo night,,Paystack", pack.attendees!.export!);
    expect(raws[0]!.answers).toEqual({ Company: "Paystack" });
  });
});
