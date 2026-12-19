import { meSchema } from "../../schemas/me.ts";
import { defineEndpoint } from "../endpoint.ts";

export const getMe = defineEndpoint({
  id: "me.get",
  method: "GET",
  path: "/me",
  summary: "The logged-in user, current workspace, roles and permissions",
  description: "Clients (web app, extension) use this to decide what to show.",
  tag: "Me",
  access: "user",
  response: meSchema,
});
