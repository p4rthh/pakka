import type { Candidate, Catalogue, ConversationState } from "./types";
import { rateFor, skuById } from "./stock";

// Mol-bhav (bargaining) rules shared by both extractors and the reducer.
// Everything said starts kaccha: a buyer's demand or a seller's offer never
// changes the bill. Only a seller's specific lower rate that the buyer accepts
// on their very next line becomes the pakka rate.

/** An agreed rate below this share of the list rate is treated as misheard and ignored. */
export const MIN_RATE_SHARE = 0.5;

/** Current list rate (per base unit) for a candidate's SKU and the call's buyer type. */
export function listRateOf(state: ConversationState, catalogue: Catalogue, c: Candidate): number | undefined {
  const sku = c.skuId ? skuById(catalogue, c.skuId) : undefined;
  return sku ? rateFor(sku, state.buyerType) : undefined;
}

/** A bargained rate must be a real discount, and not so low it is more likely a mishearing. */
export function validRate(price: number | undefined, list: number | undefined): price is number {
  return (
    typeof price === "number" &&
    Number.isFinite(price) &&
    list !== undefined &&
    price > 0 &&
    price < list &&
    price >= list * MIN_RATE_SHARE
  );
}

/** An item whose mol-bhav is still open (buyer asked, or seller offered and the buyer has not answered). */
export function openDeal(state: ConversationState): Candidate | undefined {
  return state.candidates
    .filter((c) => c.state !== "rejected" && (c.bargain?.status === "asked" || c.bargain?.status === "offered"))
    .sort((a, b) => b.bargain!.at - a.bargain!.at)[0];
}

/**
 * The seller's offer the buyer can still accept: no buyer line has been heard since it was made
 * (ignored, unclear lines do not count). `now` is the index of the line being processed.
 */
export function liveOffer(state: ConversationState, now: number): Candidate | undefined {
  const c = state.candidates
    .filter((x) => x.state !== "rejected" && x.bargain?.status === "offered" && x.bargain.offeredAt !== undefined)
    .sort((a, b) => b.bargain!.offeredAt! - a.bargain!.offeredAt!)[0];
  if (!c) return undefined;
  const at = c.bargain!.offeredAt!;
  const buyerSpoke = state.transcript.some((l) => l.index > at && l.index < now && l.speaker === "buyer" && !l.ignored);
  return buyerSpoke ? undefined : c;
}
