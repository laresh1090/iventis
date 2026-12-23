import { endpoints, handle } from "@iventis/backend/api";
import { ownPages } from "@iventis/backend/services/own-sources";

export const GET = handle(endpoints.ownPages, ({ ctx }) => ownPages(ctx));
