/**
 * Every kind of email the app sends, and its category. The category decides
 * who may skip it and which account sends it (D-81):
 *
 *   account        Iventis's own emails to people using Iventis (login links,
 *                  password resets, team invitations, alerts to the Iventis
 *                  team). Always from Iventis's Brevo; never skipped.
 *   transactional  what a guest must get because of something they did (their
 *                  ticket, a refund notice) and the organiser's test email.
 *                  From the organiser's Brevo when linked, else from Iventis's
 *                  ("<Workspace> via Iventis"). Skipped only for an address
 *                  that bounced for good or complained.
 *   reminder       automatic emails about an event the guest registered for
 *                  (confirmation, 7 days, 1 day, 2 hours before). Organiser's
 *                  Brevo only; skipped if the guest unsubscribed.
 *   marketing      everything else to guests (thank-you, "we missed you",
 *                  next-event invites, one-off emails). Organiser's Brevo only;
 *                  skipped if the guest unsubscribed.
 *
 * Reminder and marketing emails carry an unsubscribe link and the one-click
 * unsubscribe headers (RFC 8058) that Gmail and Yahoo require of bulk senders.
 */
export const EMAIL_CATEGORIES = ["account", "transactional", "reminder", "marketing"] as const;
export type EmailCategory = (typeof EMAIL_CATEGORIES)[number];

export const EMAIL_KINDS = {
  magic_link: "account",
  reset_password: "account",
  invitation: "account",
  pack_check: "account", // to TEAM_ALERT_EMAIL
  ai_spend: "account", // to TEAM_ALERT_EMAIL
  ticket: "transactional",
  refund: "transactional",
  test: "transactional", // Settings › Email sending › Send a test email
} as const satisfies Record<string, EmailCategory>;

export type EmailKind = keyof typeof EMAIL_KINDS;

export const categoryOf = (kind: EmailKind): EmailCategory => EMAIL_KINDS[kind];

/** Categories that only an organiser's own Brevo account may send. */
export const needsOwnSender = (c: EmailCategory) => c === "reminder" || c === "marketing";

/** Categories a guest can unsubscribe from. */
export const unsubscribable = (c: EmailCategory) => c === "reminder" || c === "marketing";
