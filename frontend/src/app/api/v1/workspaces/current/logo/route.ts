/** PUT and DELETE /api/v1/workspaces/current/logo */
import { endpoints, handle } from "@iventis/backend/api";
import { readUpload, removeLogo, setLogo } from "@iventis/backend/services/files";

export const PUT = handle(endpoints.setWorkspaceLogo, async ({ ctx, request }) => setLogo(ctx, await readUpload(request)));

export const DELETE = handle(endpoints.removeWorkspaceLogo, ({ ctx }) => removeLogo(ctx));
