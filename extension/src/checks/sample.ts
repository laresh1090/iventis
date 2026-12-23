/**
 * The sample event the nightly checks fill every platform's form with.
 *
 * It is a believable real-world event (never "Test event"), and it is chosen
 * so that every rule in a pack has something to do:
 *   - in person, so the venue and address boxes are filled
 *   - a concert, the one category every pack maps (Eventbrite: "Music")
 *   - a paid ticket in pounds, a currency Eventbrite takes, so the price box is filled
 *   - a cover address, so the picture box is looked for (the checker never gives the file)
 * The date is always 45 days ahead, so date pickers that refuse the past take it.
 */
import type { ListingSource } from "@iventis/site-pack";

const day = (d: Date) => d.toISOString().slice(0, 10);

export function sampleSource(platform: string, appUrl: string, now = new Date()): ListingSource {
  const app = appUrl.replace(/\/$/, "");
  const date = day(new Date(now.getTime() + 45 * 24 * 60 * 60 * 1000));
  const description = [
    "Afrobeats Unplugged brings the songs that filled Lagos dance floors to a seated room in Camden, rearranged for a nine-piece band with strings and horns.",
    "Doors open at 7pm. The band plays two sets with a short interval. The bar and kitchen stay open all night.",
    "Over 18s only. Seats are unreserved, so come early for the front tables.",
  ];
  return {
    platform,
    event: {
      id: "evt_samplenightlycheck0",
      title: "Afrobeats Unplugged: Live at the Jazz Cafe",
      summary: "An evening of Afrobeats classics reworked for a live band, strings and horns, in the heart of Camden.",
      description: description.join("\n\n"),
      descriptionHtml: description.map((p) => `<p>${p}</p>`).join(""),
      category: "concert",
      format: "in_person",
      tags: ["afrobeats", "live music", "camden"],
      timezone: "Europe/London",
      startDate: date,
      startTime: "19:00",
      endDate: date,
      endTime: "22:30",
      startsAt: `${date}T19:00:00.000Z`,
      endsAt: `${date}T22:30:00.000Z`,
      venueName: "The Jazz Cafe",
      address: "5 Parkway",
      city: "London",
      online: false,
      coverUrl: `${app}/covers/festival-phones`,
      pageUrl: `${app}/e/afrobeats-unplugged-jazz-cafe?src=${platform}`,
      currency: "GBP",
      isFree: false,
      capacity: 250,
    },
    organiser: { name: "Lagos to London Live", workspace: "Lagos to London Live" },
    tickets: [
      {
        name: "General admission",
        price: 28,
        priceMinor: 2800,
        free: false,
        currency: "GBP",
        capacity: 250,
        salesStartDate: null,
        salesStartTime: null,
        salesEndDate: null,
        salesEndTime: null,
      },
    ],
    agenda: [
      { time: "19:00", title: "Doors and DJ set" },
      { time: "20:00", title: "First set" },
      { time: "21:15", title: "Second set" },
    ],
    speakers: [],
  };
}
