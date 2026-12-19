/**
 * Fast "is there a session cookie?" check for the Next.js proxy.
 *
 * It only looks at the cookie; it does NOT check the database. That makes it
 * fast enough to run on every request, but it is only a first filter: real
 * access checks happen in the API and server code with getSession().
 */
export { getSessionCookie } from "better-auth/cookies";
