/**
 * Paystack's fee, and what to charge a guest so the organiser still receives
 * the full ticket price when they pass the fee on ("Absorb fees" off in the builder).
 *
 * Paystack's local (NGN) pricing: 1.5% + ₦100, the ₦100 waived under ₦2,500,
 * the whole fee capped at ₦2,000. Other currencies have their own pricing;
 * we only pass the fee on for NGN and otherwise charge the ticket price (the
 * organiser absorbs it). All amounts are in kobo (smallest unit).
 *
 * Pure code: the event page imports it to show "₦25,000 + ₦475 fee".
 */
const RATE = 0.015;
const FLAT = 10_000; // ₦100
const FLAT_FROM = 250_000; // ₦2,500
const CAP = 200_000; // ₦2,000

/** Paystack's fee on a charge of `amount` kobo in NGN. */
export function paystackFee(amount: number): number {
  const fee = Math.ceil(amount * RATE) + (amount >= FLAT_FROM ? FLAT : 0);
  return Math.min(fee, CAP);
}

/**
 * The fee to add to a ticket price so that, after Paystack's fee, the organiser
 * gets `price`. 0 for free tickets, other currencies, or when fees are absorbed.
 */
export function feeForGuest(price: number, currency: string, absorbFees: boolean): number {
  if (price <= 0 || absorbFees || currency !== "NGN") return 0;
  // Smallest total whose fee leaves the full price. Start from the formula, then
  // step up a kobo at a time if rounding left it a little short.
  const candidates = [Math.ceil(price / (1 - RATE)), Math.ceil((price + FLAT) / (1 - RATE)), price + CAP];
  let best = Number.POSITIVE_INFINITY;
  for (let total of candidates) {
    while (total - paystackFee(total) < price) total++;
    best = Math.min(best, total);
  }
  return best - price;
}
