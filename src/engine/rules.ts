import type { Action, Candidate, Catalogue, ConversationState, ItemRef, Qty, RejectReason, Utterance } from "./types";
import { parseUtterance, type Clause, type Element } from "./parse";
import { STOPWORDS, type CueKind } from "./lexicon";
import { liveOffer, openDeal } from "./bargain";
import { deliveryDue, deliveryTalkFrom } from "./delivery";
import { rateFor, skuById } from "./stock";

// Deterministic rule-based extractor. Works with no API key and handles the
// seeded demo scripts exactly. It reads each clause of an utterance, finds the
// product mentions, and attaches the cues and quantities around each mention
// (Hindi is verb-final, so cues usually follow the product: "Kolam hi de do").

interface MentionInfo {
  ref: ItemRef;
  cues: Set<CueKind>;
  qty?: Qty;
  /** "Kolam 5 nahi": a quantity was said and immediately withdrawn. */
  qtyCancelled?: boolean;
}

/** Split a clause into per-mention scopes. Elements before the first mention belong to it. */
function scopes(clause: Clause): { mentions: MentionInfo[]; leftovers: string[] } {
  const els = clause.els;
  const mentionIdx = els.map((e, i) => (e.k === "mention" ? i : -1)).filter((i) => i >= 0);
  const mentions: MentionInfo[] = [];
  let carryQty: Qty | undefined;
  mentionIdx.forEach((mi, n) => {
    const end = n + 1 < mentionIdx.length ? mentionIdx[n + 1] : els.length;
    const pre = n === 0 ? els.slice(0, mi) : [];
    const post = els.slice(mi + 1, end);
    const ref = (els[mi] as Extract<Element, { k: "mention" }>).ref;
    const info: MentionInfo = { ref, cues: new Set() };
    if (carryQty) {
      info.qty = carryQty;
      carryQty = undefined;
    }
    const scan = (part: Element[], isPost: boolean) => {
      for (let i = 0; i < part.length; i++) {
        const e = part[i];
        if (e.k === "cue") {
          // "Kolam 5 nahi, 10 kilo": a negation right after a number cancels the number, not the item.
          const prev = part[i - 1];
          if ((e.cue === "neg") && prev && prev.k === "qty") {
            info.qty = undefined;
            info.qtyCancelled = true;
            continue;
          }
          info.cues.add(e.cue);
        } else if (e.k === "qty") {
          if (isPost && info.qty && n + 1 < mentionIdx.length && i === part.length - 1) {
            // English order "25 kilo kolam 10 packet tata namak": trailing qty belongs to the next item.
            carryQty = e.qty;
          } else {
            info.qty = e.qty;
          }
        }
      }
    };
    scan(pre, false);
    scan(post, true);
    mentions.push(info);
  });
  const leftovers = mentionIdx.length
    ? []
    : els.filter((e): e is Extract<Element, { k: "word" }> => e.k === "word").map((e) => e.w).filter((w) => !STOPWORDS.has(w) && !/^\d/.test(w));
  return { mentions, leftovers };
}

function clauseCues(clause: Clause): { cues: Set<CueKind>; qty?: Qty } {
  const cues = new Set<CueKind>();
  let qty: Qty | undefined;
  clause.els.forEach((e, i) => {
    if (e.k === "cue") {
      const prev = clause.els[i - 1];
      if (e.cue === "neg" && prev && prev.k === "qty") {
        qty = undefined;
        return;
      }
      cues.add(e.cue);
    } else if (e.k === "qty") qty = e.qty;
  });
  if (clause.question) cues.add("question");
  return { cues, qty };
}

function sameRef(a: ItemRef, b: ItemRef) {
  return a.skuIds.join() === b.skuIds.join();
}

// ---- Mol-bhav (bargaining) ----

const cueIn = (clause: Clause, kind: CueKind) => clause.els.some((e) => e.k === "cue" && e.cue === kind);

/** Prices said in a clause: explicit ones ("58 rupaye", "58 mein") and, when `bare`, unit-less numbers ("150 hai"). */
function pricesIn(clause: Clause, bare: boolean): number[] {
  const out: number[] = [];
  for (const e of clause.els) {
    if (e.k === "price") out.push(e.value);
    else if (bare && e.k === "qty" && !e.qty.unit) out.push(e.qty.value);
  }
  return out;
}

function candRef(c: Candidate): ItemRef {
  return { label: c.label, skuIds: [c.skuId!], category: c.category };
}

/** First product named in the line that resolves to one SKU (directly, or via the one matching item on the order). */
function namedItem(clauses: Clause[], state: ConversationState): ItemRef | undefined {
  for (const c of clauses) {
    for (const e of c.els) {
      if (e.k !== "mention" || e.ref.categoryOnly) continue;
      if (e.ref.skuIds.length === 1) return e.ref;
      const onOrder = state.candidates.filter((x) => x.skuId && x.state !== "rejected" && e.ref.skuIds.includes(x.skuId));
      if (onOrder.length === 1) return candRef(onOrder[0]);
    }
  }
  return undefined;
}

/** An open mol-bhav from the last few lines. */
function recentDeal(state: ConversationState): Candidate | undefined {
  const d = openDeal(state);
  return d && d.skuId && d.bargain!.at >= state.transcript.length - 4 ? d : undefined;
}

function listRate(ref: ItemRef, state: ConversationState, catalogue: Catalogue): number | undefined {
  const sku = skuById(catalogue, ref.skuIds[0]);
  return sku ? rateFor(sku, state.buyerType) : undefined;
}

/**
 * Seller side: a specific lower rate ("aapke liye 155 laga deta hoon", "theek hai 60" after the buyer
 * asked) is an offer; "nahi, fixed rate hai" is a refusal. Prices in refusing clauses are never offers,
 * and quoting the list rate ("Kolam 62 rupaye kilo") is not an offer either.
 */
function sellerBargain(clauses: Clause[], state: ConversationState, catalogue: Catalogue): Action | null {
  const deal = recentDeal(state);
  const ref = namedItem(clauses, state) ?? (deal ? candRef(deal) : undefined);
  if (!ref) return null;
  const onDeal = !!deal && deal.skuId === ref.skuIds[0];
  const offerCue = clauses.some((c) => cueIn(c, "offer"));
  if (!offerCue && !onDeal) return null;
  const list = listRate(ref, state, catalogue);
  if (list === undefined) return null;
  const refusing = (c: Clause) => cueIn(c, "neg") || cueIn(c, "fixed");
  const prices = clauses.filter((c) => !refusing(c)).flatMap((c) => pricesIn(c, true)).filter((n) => n < list);
  if (prices.length) return { type: "price_offer", ref, price: prices[prices.length - 1] };
  if (!onDeal) return null;
  const refused = clauses.some(refusing);
  // "Chalo theek hai" with no number agrees to the buyer's own asked price.
  if (!refused && deal!.bargain!.asked !== undefined && (offerCue || clauses.some((c) => cueIn(c, "accept")))) {
    return { type: "price_offer", ref, price: deal!.bargain!.asked };
  }
  return refused ? { type: "price_refuse", ref } : null;
}

interface BuyerBargain {
  /** Clauses left for ordinary order-taking, with the haggling parts taken out. */
  clauses: Clause[];
  before: Action[];
  after: Action[];
}

/**
 * Buyer side. Accepting the seller's live offer ("theek hai, 155 pakka") becomes price_accept and is
 * not read as "agree" or as a quantity. Pushing for less ("thoda kam karo", "58 mein do",
 * "doosri dukaan mein 150 hai") becomes price_ask; on its own it changes nothing on the bill.
 */
function buyerBargain(clauses: Clause[], state: ConversationState, catalogue: Catalogue): BuyerBargain {
  const live = liveOffer(state, state.transcript.length);
  if (live?.skuId) {
    const offered = live.bargain!.offered!;
    const accepting = clauses.filter((c) => {
      const mentions = c.els.filter((e): e is Extract<Element, { k: "mention" }> => e.k === "mention");
      if (mentions.some((m) => !m.ref.skuIds.includes(live.skuId!))) return false;
      if (c.question || (["neg", "priceneg", "bargain", "swap", "question"] as CueKind[]).some((k) => cueIn(c, k))) return false;
      if (pricesIn(c, true).some((n) => n !== offered)) return false;
      return cueIn(c, "accept") || cueIn(c, "commit");
    });
    if (accepting.length) {
      const ref = candRef(live);
      const before: Action[] = [{ type: "price_accept", ref, price: offered }];
      // "theek hai, 5 kilo de do": the quantity part still goes through ordinary order-taking.
      const withQty = (c: Clause) => c.els.some((e) => e.k === "qty" && e.qty.unit);
      const consumed = accepting.filter((c) => !withQty(c));
      if (live.state !== "confirmed" && consumed.some((c) => cueIn(c, "commit"))) before.push({ type: "confirm", ref });
      return { clauses: clauses.filter((c) => !consumed.includes(c)), before, after: [] };
    }
  }

  const deal = recentDeal(state);
  const focus = state.candidates.find((c) => c.id === state.focusId && c.skuId && c.state !== "rejected");
  // The item named where the haggling is said wins over one named elsewhere in the line
  // ("Kolam theek hai, Fortune tel thoda kam karo" haggles over the oil).
  const hagglingSaid = clauses.filter((c) => cueIn(c, "bargain") || c.els.some((e) => e.k === "price"));
  const ref = namedItem(hagglingSaid, state) ?? namedItem(clauses, state) ?? (deal ? candRef(deal) : focus ? candRef(focus) : undefined);
  const list = ref && listRate(ref, state, catalogue);
  if (!ref || list === undefined) return { clauses, before: [], after: [] };
  const haggling = (c: Clause) => cueIn(c, "bargain") || c.els.some((e) => e.k === "price" && e.value < list);
  // A bare number repeating the price under negotiation ("haan 58 pakka") is that price, never 58 units.
  const dealNums = new Set([deal?.bargain?.asked, deal?.bargain?.offered].filter((n): n is number => n !== undefined));
  const echo = (e: Element) => e.k === "qty" && !e.qty.unit && dealNums.has(e.qty.value);
  if (!clauses.some(haggling)) {
    if (!clauses.some((c) => c.els.some(echo))) return { clauses, before: [], after: [] };
    return { clauses: clauses.map((c) => ({ ...c, els: c.els.filter((e) => !echo(e)) })), before: [], after: [] };
  }

  const asked = clauses.flatMap((c) => pricesIn(c, haggling(c))).filter((n) => n < list);
  const price = asked.length ? Math.min(...asked) : undefined;
  // Strip the haggling out so ordinary rules do not read "150" as a quantity, "mehenga" as a
  // rejection, or "nahi" (to the price) as dropping the item.
  const cleaned = clauses.map((c) => {
    // In a haggling line, any clause quoting a price ("Fortune tel 165 rupaye?") is part of the haggle.
    const h = haggling(c) || c.els.some((e) => e.k === "price");
    const hasMention = c.els.some((e) => e.k === "mention");
    // "Fortune tel 165 rupaye?" only names what is being haggled over: not a fresh ask.
    const ordering = cueIn(c, "commit") || c.els.some((e) => e.k === "qty" && e.qty.unit);
    const els = c.els.filter((e) => {
      if (h && !ordering && e.k === "mention" && e.ref.skuIds.includes(ref.skuIds[0])) return false;
      if (e.k === "price") return false;
      if (h && e.k === "qty" && !e.qty.unit) return false;
      if (e.k === "cue" && (e.cue === "bargain" || e.cue === "priceneg")) return false;
      if (e.k === "cue" && e.cue === "neg" && !hasMention) return false;
      return true;
    });
    return { els, question: c.question && els.some((e) => e.k === "mention") };
  });
  return { clauses: cleaned, before: [], after: [{ type: "price_ask", ref, price }] };
}

// ---- Delivery charge ----

const hasMention = (c: Clause) => c.els.some((e) => e.k === "mention");
const anyCue = (c: Clause, kinds: CueKind[]) => kinds.some((k) => cueIn(c, k));

/**
 * Separate a line's delivery talk from its order talk, so "delivery free kar do" is never read as
 * confirming an item and "chalo 20 rupaye delivery" never as a mol-bhav offer. A clause saying
 * "delivery" is delivery talk. In such a line, or right after the other party's delivery talk,
 * a clause naming no product that haggles, says "free" or answers yes / no is delivery talk too.
 */
function splitDelivery(clauses: Clause[], state: ConversationState, speaker: "buyer" | "seller"): { delivery: Clause[]; rest: Clause[] } {
  const named = clauses.some((c) => cueIn(c, "delivery"));
  const live = deliveryTalkFrom(state, speaker === "buyer" ? "seller" : "buyer");
  if (!named && !live) return { delivery: [], rest: clauses };
  const haggle: CueKind[] = ["free", "bargain", "priceneg", "neg", "fixed", "offer"];
  const reply: CueKind[] = live ? [...haggle, "accept", "commit"] : haggle;
  const delivery: Clause[] = [];
  const rest: Clause[] = [];
  for (const c of clauses) {
    if (cueIn(c, "delivery")) {
      if (!hasMention(c)) {
        delivery.push(c);
        continue;
      }
      // "Kolam 5 kilo de do delivery free" said without a pause: the delivery part starts at the cue
      // (or at a price said just before it) and runs up to the next product.
      const at = c.els.findIndex((e) => e.k === "cue" && e.cue === "delivery");
      let start = at;
      while (start > 0 && c.els[start - 1].k === "price") start--;
      let end = c.els.findIndex((e, j) => j > at && e.k === "mention");
      if (end < 0) end = c.els.length;
      delivery.push({ els: c.els.slice(start, end), question: c.question });
      rest.push({ els: [...c.els.slice(0, start), ...c.els.slice(end)], question: c.question });
      continue;
    }
    const order = hasMention(c) || anyCue(c, ["done", "readback", "question"]) || c.els.some((e) => e.k === "qty" && e.qty.unit);
    const talk = anyCue(c, reply) || c.els.some((e) => e.k === "price" || (e.k === "qty" && !e.qty.unit));
    if (!order && talk) delivery.push(c);
    else rest.push(c);
  }
  return { delivery, rest };
}

/** Seller's delivery talk: states the charge, comes down ("chalo 20 rupaye delivery", "free kar deta hoon") or refuses. */
function sellerDelivery(clauses: Clause[], state: ConversationState): Action | null {
  if (!clauses.length) return null;
  const d = state.delivery;
  const due = deliveryDue(d);
  const disputed = d?.status === "disputed";
  const refusing = (c: Clause) => anyCue(c, ["neg", "fixed"]);
  const free = clauses.some((c) => cueIn(c, "free") && !refusing(c));
  // "Free nahi hoga, 20 kar deta hoon": prices in a refusing clause are not the offer.
  const prices = clauses.filter((c) => !refusing(c)).flatMap((c) => pricesIn(c, true));
  const price = prices.length ? prices[prices.length - 1] : free ? 0 : undefined;
  if (price !== undefined) {
    const offerCue = clauses.some((c) => cueIn(c, "offer"));
    if (due !== undefined && price < due && (offerCue || disputed || free)) return { type: "delivery_offer", price };
    if (price === due) return disputed ? { type: "delivery_refuse" } : null; // "delivery 30 hi lagega": the figure stands
    // "Chalo 40 rupaye delivery" is offer phrasing: an offer never raises the charge, so a higher
    // figure said that way changes nothing (the seller keeps the charge if it was disputed).
    if (due !== undefined && price > due && offerCue) return disputed ? { type: "delivery_refuse" } : null;
    // Stating the charge, or explicitly raising it.
    return { type: "delivery_set", price };
  }
  if (!disputed) return null;
  const refused = clauses.some(refusing);
  // "Chalo theek hai" with no figure agrees to the buyer's own asked figure.
  if (!refused && d!.asked !== undefined && clauses.some((c) => anyCue(c, ["offer", "accept"]))) return { type: "delivery_offer" };
  return refused ? { type: "delivery_refuse" } : null;
}

/** Buyer's delivery talk: disputing the charge ("delivery free kar do", "10 mein karo") or saying yes to the seller's figure. */
function buyerDelivery(clauses: Clause[], state: ConversationState): Action[] {
  if (!clauses.length) return [];
  const due = deliveryDue(state.delivery);
  const free = clauses.some((c) => cueIn(c, "free"));
  const prices = clauses.flatMap((c) => pricesIn(c, true)).filter((n) => due === undefined || n < due);
  if (free || prices.length || clauses.some((c) => anyCue(c, ["bargain", "priceneg", "neg"]))) {
    return [{ type: "delivery_ask", price: free ? 0 : prices.length ? Math.min(...prices) : undefined }];
  }
  if (deliveryTalkFrom(state, "seller") && clauses.some((c) => anyCue(c, ["accept", "commit"]))) return [{ type: "delivery_accept" }];
  // "Delivery charge kitna?", "home delivery kar doge?": nothing to change on the bill.
  return [];
}

export function extractRules(utt: Utterance, state: ConversationState, catalogue: Catalogue): Action[] {
  let clauses = parseUtterance(utt.text, catalogue);
  const actions: Action[] = [];

  if (utt.speaker === "seller") {
    const split = splitDelivery(clauses, state, "seller");
    clauses = split.rest;
    const delivery = sellerDelivery(split.delivery, state);
    if (delivery) actions.push(delivery);
    const offered: string[] = [];
    let readback = false;
    for (const c of clauses) {
      for (const e of c.els) {
        if (e.k === "mention" && !e.ref.categoryOnly && e.ref.skuIds.length === 1) offered.push(e.ref.skuIds[0]);
        if (e.k === "cue" && e.cue === "readback") readback = true;
      }
    }
    if (readback) {
      actions.push({ type: "readback" });
      return actions;
    }
    const price = sellerBargain(clauses, state, catalogue);
    if (price) actions.push(price);
    else if (offered.length) actions.push({ type: "suggest", skuIds: offered });
    return actions;
  }

  // Seller-only cues mean nothing from the buyer; "nahi hoga" from the buyer is a plain "nahi".
  clauses = clauses.map((c) => ({
    ...c,
    els: c.els.flatMap((e): Element[] => (e.k !== "cue" ? [e] : e.cue === "offer" ? [] : e.cue === "fixed" ? [{ ...e, cue: "neg" }] : [e])),
  }));
  const split = splitDelivery(clauses, state, "buyer");
  clauses = split.rest;
  actions.push(...buyerDelivery(split.delivery, state));
  const bargain = buyerBargain(clauses, state, catalogue);
  clauses = bargain.clauses;
  actions.push(...bargain.before);

  let lastRef: ItemRef | null = null;
  let pending: ItemRef[] = []; // mentioned with no intent yet; a later "de do" confirms them
  let agreed = false;
  const inReadback = state.phase !== "ordering";

  const commitPending = () => {
    for (const ref of pending) actions.push({ type: "confirm", ref });
    pending = [];
  };

  for (const clause of clauses) {
    const { mentions, leftovers } = scopes(clause);

    if (!mentions.length) {
      const { cues, qty } = clauseCues(clause);
      const asked = cues.has("question");
      // Only an explicit "hai kya" / "milega" counts here; a bare "?" is often small talk ("kaise ho?").
      const askedExplicit = clause.els.some((e) => e.k === "cue" && e.cue === "question");
      if (leftovers.length && (qty || askedExplicit) && !cues.has("neg")) {
        // Something we do not stock: "Amul butter 2 bhi de do", "Maggi hai kya?"
        actions.push({ type: "unknown_product", label: leftovers.slice(0, 3).join(" "), qty, asked: asked && !cues.has("commit") });
        continue;
      }
      if (cues.has("done")) {
        agreed = true;
        actions.push({ type: "agree" });
        continue;
      }
      if (cues.has("neg") || cues.has("priceneg") || cues.has("swap")) {
        const reason: RejectReason = cues.has("priceneg") ? "price" : "changed-mind";
        if (lastRef) {
          actions.push({ type: "reject", ref: lastRef, reason });
          pending = pending.filter((p) => !sameRef(p, lastRef!));
        } else actions.push({ type: "reject_focus", reason });
        if (qty) actions.push({ type: "set_focus_qty", qty });
        continue;
      }
      const committing = cues.has("commit") || cues.has("accept") || cues.has("readback");
      if (committing || (qty && qty.unit)) {
        if (pending.length && committing && !qty) {
          commitPending();
          continue;
        }
        if (lastRef) {
          actions.push(qty ? { type: "set_qty", ref: lastRef, qty } : { type: "confirm", ref: lastRef });
          pending = pending.filter((p) => !sameRef(p, lastRef!));
        } else if ((inReadback || agreed) && !qty) {
          agreed = true;
          actions.push({ type: "agree" });
        } else if (qty) {
          actions.push({ type: "set_focus_qty", qty });
        } else {
          actions.push({ type: "accept_focus" });
        }
      }
      continue;
    }

    for (const m of mentions) {
      const { ref, cues, qty } = m;
      lastRef = ref;
      if (cues.has("question") || (clause.question && !cues.has("commit"))) {
        if (ref.categoryOnly || (ref.skuIds.length > 1 && !qty)) {
          actions.push({ type: "browse", category: ref.category ?? "", skuIds: ref.skuIds, label: ref.label });
        } else actions.push({ type: "ask", ref, qty });
        continue;
      }
      // A named drop also takes the item off the pending list, so a later "de do" in the same line
      // ("Kolam aur Daawat, Kolam nahi, Daawat de do") does not put it back.
      if (cues.has("swap")) {
        actions.push({ type: "reject", ref, reason: "swapped" });
        pending = pending.filter((p) => !sameRef(p, ref));
        continue;
      }
      if (cues.has("neg") || cues.has("priceneg")) {
        actions.push({ type: "reject", ref, reason: cues.has("priceneg") ? "price" : "changed-mind" });
        pending = pending.filter((p) => !sameRef(p, ref));
        continue;
      }
      if (cues.has("commit") || cues.has("accept") || qty) {
        actions.push({ type: "confirm", ref, qty });
        if (cues.has("commit")) commitPending();
        continue;
      }
      if (ref.categoryOnly) {
        actions.push({ type: "browse", category: ref.category ?? "", skuIds: ref.skuIds, label: ref.label });
        continue;
      }
      if (m.qtyCancelled) continue; // the correction that follows will carry the new quantity
      actions.push({ type: "ask", ref });
      pending.push(ref);
    }
  }
  actions.push(...bargain.after);
  return actions;
}
