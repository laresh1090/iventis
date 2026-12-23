/** Shared by the side panel and the service worker for the organiser's own pages (D-73). */

/** Origins Iventis needs for a page: the site itself; for a Google Sheet also where Google sends the CSV from. */
export function ownOrigins(url: string): string[] {
  const u = new URL(url);
  if (u.hostname === "docs.google.com") return ["https://docs.google.com/*", "https://*.googleusercontent.com/*"];
  return [`${u.protocol}//${u.hostname}/*`];
}
