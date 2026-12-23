import { endpoints, handle } from "@iventis/backend/api";
import { createOwnPage } from "@iventis/backend/services/own-sources";

export const POST = handle(endpoints.createOwnPage, ({ ctx, params, body }) => createOwnPage(ctx, params.id, body));
