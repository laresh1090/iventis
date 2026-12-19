/**
 * Every API endpoint, in one list. The OpenAPI document is built from it,
 * so an endpoint missing here is missing from the docs.
 */
import { getMe } from "./me.ts";
import { health } from "./system.ts";
import { getCurrentWorkspace, listWorkspaces, updateCurrentWorkspace } from "./workspaces.ts";

export const endpoints = {
  health,
  getMe,
  listWorkspaces,
  getCurrentWorkspace,
  updateCurrentWorkspace,
};
