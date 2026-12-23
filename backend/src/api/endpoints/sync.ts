/**
 * The Sync page: listings on other platforms, the browsers that do the work,
 * what needs the organiser, and what happened lately (services/sync.ts).
 */
import { syncOverviewSchema } from "../../schemas/sync.ts";
import { defineEndpoint } from "../endpoint.ts";

export const syncOverview = defineEndpoint({
  id: "sync.overview",
  method: "GET",
  path: "/sync",
  summary: "Everything on the Sync page",
  description:
    "This workspace's listings per platform (by status, with the people read back and the last read), your connected browsers, " +
    "the registration pages and the organiser's own forms, what needs attention, which parts of an event each platform's form takes " +
    "(worked out from its site pack), and the latest 20 activity rows.",
  tag: "Listings",
  access: "workspace",
  permission: { listing: ["read"] },
  response: syncOverviewSchema,
});
