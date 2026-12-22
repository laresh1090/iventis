import { memberWorkspaceSchema, updateWorkspaceSchema, workspaceSchema } from "../../schemas/workspace.ts";
import { defineEndpoint } from "../endpoint.ts";
import { pageOf, pageQuery } from "../pagination.ts";

export const listWorkspaces = defineEndpoint({
  id: "workspaces.list",
  method: "GET",
  path: "/workspaces",
  summary: "Workspaces the user belongs to",
  tag: "Workspaces",
  access: "user",
  query: pageQuery,
  response: pageOf(memberWorkspaceSchema),
});

export const getCurrentWorkspace = defineEndpoint({
  id: "workspaces.getCurrent",
  method: "GET",
  path: "/workspaces/current",
  summary: "The current workspace",
  tag: "Workspaces",
  access: "workspace",
  response: workspaceSchema,
});

export const updateCurrentWorkspace = defineEndpoint({
  id: "workspaces.updateCurrent",
  method: "PATCH",
  path: "/workspaces/current",
  summary: "Change the current workspace's name, web address, colour, logo link, time zone or currency",
  tag: "Workspaces",
  access: "workspace",
  permission: { organization: ["update"] },
  body: updateWorkspaceSchema,
  response: workspaceSchema,
  rateLimit: { max: 30, window: 60 },
});
