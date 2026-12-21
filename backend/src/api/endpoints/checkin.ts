import {
  checkinStatsSchema,
  recordScansResultSchema,
  recordScansSchema,
  rosterQuery,
  rosterSchema,
  scanOutcomeSchema,
  undoCheckinSchema,
  walkInSchema,
} from "../../schemas/checkin.ts";
import { eventParamsSchema } from "../../schemas/event.ts";
import { defineEndpoint } from "../endpoint.ts";

const tag = "Check-in";

export const checkinRoster = defineEndpoint({
  id: "checkin.roster",
  method: "GET",
  path: "/events/{id}/checkin/roster",
  summary: "The guest list a door phone keeps for offline check-in",
  description:
    "Every guest with a SHA-256 fingerprint (`codeHash`) of their ticket code, never the code itself. " +
    "Send the last `asOf` as `since` to get only what changed.",
  tag,
  access: "workspace",
  permission: { checkin: ["scan"] },
  params: eventParamsSchema,
  query: rosterQuery,
  response: rosterSchema,
  rateLimit: { max: 60, window: 60 },
});

export const recordScans = defineEndpoint({
  id: "checkin.scans",
  method: "POST",
  path: "/events/{id}/checkin/scans",
  summary: "Record scans (one, or a phone's offline queue)",
  description:
    "Each scan has the phone's own `key`; a key sent again gets the same answer and changes nothing. " +
    "The earliest scan of a guest is their check-in time.",
  tag,
  access: "workspace",
  permission: { checkin: ["scan"] },
  params: eventParamsSchema,
  body: recordScansSchema,
  response: recordScansResultSchema,
  successStatus: 200,
  rateLimit: { max: 600, window: 60 },
});

export const walkIn = defineEndpoint({
  id: "checkin.walk_in",
  method: "POST",
  path: "/events/{id}/checkin/walk-in",
  summary: "Register someone at the door and check them in",
  description:
    "409 `already_registered` (with `guestId`) if they are on the list already; 422 `sold_out` if the ticket is full.",
  tag,
  access: "workspace",
  permission: { checkin: ["walk_in"] },
  params: eventParamsSchema,
  body: walkInSchema,
  response: scanOutcomeSchema,
  rateLimit: { max: 120, window: 60 },
});

export const undoCheckin = defineEndpoint({
  id: "checkin.undo",
  method: "POST",
  path: "/events/{id}/checkin/undo",
  summary: "Undo a check-in",
  tag,
  access: "workspace",
  permission: { checkin: ["scan"] },
  params: eventParamsSchema,
  body: undoCheckinSchema,
  response: scanOutcomeSchema,
  successStatus: 200,
});

export const checkinStats = defineEndpoint({
  id: "checkin.stats",
  method: "GET",
  path: "/events/{id}/checkin/stats",
  summary: "Live check-in numbers",
  description: "Arrived, per ticket, arrivals per 15 minutes, latest arrivals and who is scanning.",
  tag,
  access: "workspace",
  permission: { checkin: ["scan"] },
  params: eventParamsSchema,
  response: checkinStatsSchema,
  rateLimit: { max: 240, window: 60 },
});
