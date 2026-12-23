/** The reasons a fill report can give, with the words shown to organisers. No zod here. */
/** Why a box needs the organiser. Each reason sends them somewhere different, so they're never merged. */
export const CHECK_REASONS = {
  "not-found": "We couldn't find this box on the page.",
  "not-visible": "This box is hidden until another answer is given.",
  "no-value": "The event has no value for this.",
  "unmapped-value": "The platform has no option matching the event's value.",
  "option-not-found": "The platform's list has no matching option.",
  "menu-not-opened": "The dropdown didn't open.",
  "rejected": "The platform didn't accept the value.",
  "file-unavailable": "Iventis couldn't get the picture to upload. Add it yourself.",
  "changed": "This box changed since Iventis learned the page, so Iventis stopped here. Fill the rest yourself.",
  error: "Something went wrong filling this box.",
} as const;
export type CheckReason = keyof typeof CHECK_REASONS;

/** Why a box was left alone on purpose (nothing for the organiser to do). */
export const SKIP_REASONS = {
  "condition": "Doesn't apply to this event.",
  "already-filled": "Another rule filled this box.",
  "optional-missing": "Not on this page this time.",
} as const;
export type SkipReason = keyof typeof SKIP_REASONS;

