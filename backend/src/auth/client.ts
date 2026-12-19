/**
 * Browser-side login client. Used by the login, signup, password and
 * onboarding screens. It calls the endpoints set up in auth.ts.
 */
import { createAuthClient } from "better-auth/react";
import { inferOrgAdditionalFields, magicLinkClient, organizationClient } from "better-auth/client/plugins";
import { ac, roles } from "./permissions.ts";
import type { auth } from "./auth.ts";

export const authClient = createAuthClient({
  // Same site as the app, so only the path is needed.
  basePath: "/api/v1/auth",
  plugins: [
    magicLinkClient(),
    organizationClient({ ac, roles, schema: inferOrgAdditionalFields<typeof auth>() }),
  ],
});
