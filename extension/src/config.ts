/**
 * Build-time settings, filled in by scripts/build.mjs (esbuild `define`).
 *
 *   APP_URL   the Iventis web app this build talks to, e.g. http://localhost:3000
 *             or https://app.iventis.com. Set with IVENTIS_APP_URL when building.
 *   VERSION   the extension's version, from package.json
 */
declare const __APP_URL__: string;
declare const __VERSION__: string;

export const APP_URL: string = __APP_URL__;
export const VERSION: string = __VERSION__;
/** All API calls go here. */
export const API_URL = `${APP_URL}/api/v1`;
