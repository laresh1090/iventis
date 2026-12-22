/** When is a ticket type on sale? (src/shared/tickets.ts) */
import { describe, expect, it } from "vitest";
import { saleState } from "../src/shared/tickets.ts";

const now = new Date("2030-05-01T12:00:00Z");
const open = { salesStart: null, salesEnd: null, capacity: 100, sold: 10 };

describe("saleState", () => {
  it("is on sale with no dates set, until the event is over", () => {
    expect(saleState(open, "2030-05-10T20:00:00Z", now)).toBe("on_sale");
    expect(saleState(open, "2030-04-30T20:00:00Z", now)).toBe("ended");
    expect(saleState(open, null, now)).toBe("on_sale");
  });

  it("waits for the start and stops at the end", () => {
    expect(saleState({ ...open, salesStart: "2030-05-02T00:00:00Z" }, null, now)).toBe("scheduled");
    expect(saleState({ ...open, salesStart: "2030-05-01T12:00:00Z" }, null, now)).toBe("on_sale"); // opens on the minute
    expect(saleState({ ...open, salesEnd: "2030-05-01T12:00:00Z" }, null, now)).toBe("ended"); // closes on the minute
  });

  it("says sold out when every place is taken, but ended wins once sales are over", () => {
    expect(saleState({ ...open, sold: 100 }, null, now)).toBe("sold_out");
    expect(saleState({ ...open, capacity: null, sold: 5000 }, null, now)).toBe("on_sale");
    expect(saleState({ ...open, sold: 100, salesEnd: "2030-04-01T00:00:00Z" }, null, now)).toBe("ended");
  });
});
