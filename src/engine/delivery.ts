import type { Action, BillDelivery, ConversationState, Delivery } from "./types";

// Delivery charge rules shared by both extractors, the reducer, the read-back
// and the bill. Modelled on mol-bhav (bargain.ts), with one difference: a
// delivery charge is one figure for the whole order, and the seller's last
// figure in the dispute is the one billed. The seller can bring the charge
// down (an offer) but only an explicit statement of the charge can raise it.

/** Upper bound on a delivery charge; anything larger is treated as misheard. */
export const MAX_DELIVERY = 2000;

/** A rupee amount usable as a delivery charge (0 = free). */
export function validCharge(price: unknown): price is number {
  return typeof price === "number" && Number.isFinite(price) && price >= 0 && price <= MAX_DELIVERY;
}

/** Figure currently due for delivery: the settled one, else the stated charge. */
export function deliveryDue(d: Delivery | undefined): number | undefined {
  if (!d) return undefined;
  return d.agreed ?? d.charge;
}

/** Delivery charge for a new call, set up for this customer before the call (e.g. by distance). */
export function initialDelivery(charge: number | undefined): Delivery | undefined {
  return validCharge(charge) && charge > 0 ? { charge, status: "set", at: -1 } : undefined;
}

/** The delivery line for the bill, or undefined when no delivery charge applies. */
export function billDelivery(d: Delivery | undefined): BillDelivery | undefined {
  const amount = deliveryDue(d);
  if (!d || amount === undefined) return undefined;
  // A delivery that was free from the start and never discussed is not worth a line.
  if (amount === 0 && d.charge === 0) return undefined;
  return { amount, stated: d.agreed !== undefined && d.agreed < d.charge ? d.charge : undefined };
}

export const isDeliveryAction = (a: Action) => a.type.startsWith("delivery_");

/**
 * The last line actually heard (ignored, unclear lines skipped), when it was the other party's
 * delivery talk. A reply to it ("theek hai", "nahi, free karo") is about delivery, not the order.
 */
export function deliveryTalkFrom(state: ConversationState, speaker: "buyer" | "seller"): boolean {
  const last = [...state.transcript].reverse().find((l) => !l.ignored);
  return !!last && last.speaker === speaker && last.actions.some(isDeliveryAction);
}
