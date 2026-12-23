import { endpoints, handle } from "@iventis/backend/api";
import { createInbox, listOwnSources } from "@iventis/backend/services/own-sources";

export const GET = handle(endpoints.listOwnSources, ({ ctx, params }) => listOwnSources(ctx, params.id));
export const POST = handle(endpoints.createInbox, ({ ctx, params, body }) => createInbox(ctx, params.id, body));
