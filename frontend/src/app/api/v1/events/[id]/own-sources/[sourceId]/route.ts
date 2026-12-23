import { endpoints, handle } from "@iventis/backend/api";
import { deleteOwnSource } from "@iventis/backend/services/own-sources";

export const DELETE = handle(endpoints.deleteOwnSource, ({ ctx, params }) => deleteOwnSource(ctx, params.id, params.sourceId));
