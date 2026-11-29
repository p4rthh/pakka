"use client";

import type { Candidate } from "@/engine/types";
import type { Desk } from "../useDesk";

/** A confirmed item still missing a quantity or a variant is not pakka yet. */
export const isPakka = (c: Candidate) => c.state === "confirmed" && c.needs.length === 0;

export type ItemLook = "kaccha" | "pakka" | "dropped";

export function lookOf(c: Candidate): ItemLook {
  if (c.state === "rejected") return "dropped";
  return isPakka(c) ? "pakka" : "kaccha";
}

export function qtyText(c: Candidate) {
  if (!c.qty) return null;
  return `${c.qty.value}${c.qty.unit ? " " + c.qty.unit : ""}`;
}

const REASON: Record<string, string> = {
  price: "price",
  "changed-mind": "changed mind",
  swapped: "swapped",
  "declined-substitute": "declined substitute",
  other: "other",
};

/** One short line telling the shopkeeper what still needs saying, if anything. */
function hint(c: Candidate, skuName: (id: string) => string): string | null {
  if (c.state === "rejected") return `Dropped · reason: ${REASON[c.reason ?? "other"] ?? c.reason}`;
  if (c.unavailable) return "Out of stock";
  if (c.unknown) return "Not stocked";
  if (c.needs.includes("sku") && c.options) return `Which one? ${c.options.map(skuName).join(" / ")}`;
  if (c.needs.includes("qty")) return "needs quantity";
  if (c.needsReview) return "Heard unclearly, check";
  if (c.bargain?.status === "offered") return `Mol-bhav: offered ₹${c.bargain.offered}, waiting for buyer`;
  if (c.bargain?.status === "asked") return `Mol-bhav: buyer wants ${c.bargain.asked ? `₹${c.bargain.asked}` : "less"}`;
  if (c.bargain?.status === "refused" && c.bargain.at === c.history[c.history.length - 1]?.utterance) return "Mol-bhav: rate stays";
  if (c.state === "asked") return "Asked about";
  return null;
}

export function OrderStack({ desk }: { desk: Desk }) {
  const { session, skuName } = desk;
  const cands = session?.state.candidates ?? [];

  if (!cands.length) {
    return (
      <div className="order-wait">
        <p className="order-wait-title">Listening for the order…</p>
        <p className="order-wait-sub">Items appear here the moment they are said.</p>
      </div>
    );
  }

  return (
    <ol className="order" aria-label="Order">
      {cands.map((c) => {
        const look = lookOf(c);
        const q = qtyText(c);
        const h = hint(c, skuName);
        return (
          <li
            key={`${session?.id}-${c.id}`}
            className="item"
            data-look={look}
            data-state={c.state}
            data-testid={`candidate-${c.skuId ?? c.label}`}
            data-cid={c.id}
          >
            <div className="item-main">
              <span className="item-name">{c.label}</span>
              {c.skuId && <span className="item-sku">{skuName(c.skuId)}</span>}
              {c.agreedRate !== undefined && c.listRate !== undefined && c.state !== "rejected" && (
                // Keyed by the rate, so a further drop replays the animation.
                <span className="item-price" key={c.agreedRate} data-testid="bargain-price">
                  <s className="item-price-old">₹{c.listRate}</s>
                  <b className="item-price-new">₹{c.agreedRate}</b>
                  <span className="molbhav">Mol-bhav</span>
                </span>
              )}
              {h && <span className="item-hint">{h}</span>}
            </div>
            <span className="item-qty" key={q ?? "none"}>
              {q ?? "—"}
            </span>
            <span className="stamp" aria-hidden={look !== "pakka"}>
              {look === "pakka" ? "Pakka" : look === "dropped" ? "Nahi" : "Kaccha"}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
