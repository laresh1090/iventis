import { dashboardQuery, dashboardSchema } from "../../schemas/dashboard.ts";
import { defineEndpoint } from "../endpoint.ts";

export const getDashboard = defineEndpoint({
  id: "dashboard.get",
  method: "GET",
  path: "/dashboard",
  summary: "The numbers on the dashboard",
  description:
    "Registrations per day for the last `range` days (and the range before, for the change), upcoming events, " +
    "check-ins and turnout, contacts, where sign-ups came from, the next 4 events and the latest activity. " +
    "Days are counted in the time zone given in `timezone`.",
  tag: "Dashboard",
  access: "workspace",
  permission: { event: ["read"], guest: ["read"] },
  query: dashboardQuery,
  response: dashboardSchema,
});
