"use client";

// What happens behind each line of the call, as a stream of steps:
// heard (speech to text) → understood (extracted actions) → order changed
// (kaccha / pakka / dropped) → stock looked up.

import { useEffect, useRef } from "react";
import type { Action, Candidate, TranscriptLine } from "@/engine/types";
import type { Desk } from "../useDesk";
import { lookOf } from "../shop/OrderStack";

const ACTION_LABEL: Record<Action["type"], string> = {
  browse: "Browse stock",
  ask: "Asked about",
  confirm: "Wants",
  reject: "Dropped",
  set_qty: "Change quantity",
  accept_focus: "Accepted",
  reject_focus: "Declined",
  set_focus_qty: "Quantity for last item",
  suggest: "Seller offered",
  unknown_product: "Not in catalogue",
  readback: "Read-back",
  agree: "Buyer agreed",
  price_ask: "Mol-bhav · buyer asks less",
  price_offer: "Mol-bhav · seller offers",
  price_refuse: "Mol-bhav · seller refuses",
  price_accept: "Mol-bhav · buyer accepts",
  delivery_set: "Delivery · seller states charge",
  delivery_ask: "Delivery · buyer disputes",
  delivery_offer: "Delivery · seller comes down",
  delivery_refuse: "Delivery · seller keeps charge",
  delivery_accept: "Delivery · buyer accepts",
};

function actionDetail(a: Action, skuName: (id: string) => string): string {
  const ref = "ref" in a ? a.ref : undefined;
  const refText = ref ? (ref.skuIds.length === 1 ? skuName(ref.skuIds[0]) : ref.label) : "";
  const qty = "qty" in a && a.qty ? ` · ${a.qty.value}${a.qty.unit ? " " + a.qty.unit : ""}` : "";
  switch (a.type) {
    case "browse":
      return a.label;
    case "suggest":
      return a.skuIds.map(skuName).join(", ");
    case "unknown_product":
      return a.label + qty;
    case "price_ask":
    case "price_offer":
    case "price_accept":
      return `${refText || "item under discussion"}${a.price !== undefined ? ` · ₹${a.price}` : ""}`;
    case "delivery_set":
    case "delivery_ask":
    case "delivery_offer":
    case "delivery_accept":
      return a.price === undefined ? "" : a.price === 0 ? "free" : `₹${a.price}`;
    case "reject":
    case "reject_focus":
      return `${refText}${refText ? " · " : ""}${a.reason}`;
    default:
      return refText + qty;
  }
}

function changesFor(line: TranscriptLine, cands: Candidate[]) {
  return cands.flatMap((c) => c.history.filter((h) => h.utterance === line.index).map((h) => ({ c, note: h.note })));
}

export function Pipeline({ desk }: { desk: Desk }) {
  const { session, interim, status, skuName } = desk;
  const state = session?.state;
  const lines = state?.transcript ?? [];
  const cands = state?.candidates ?? [];
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    end.current?.scrollIntoView({ block: "nearest" });
  }, [lines.length, interim?.text]);

  return (
    <section className="pipeline" data-testid="transcript" aria-label="Behind the call">
      <header className="pipe-head">
        <span className="pipe-title">Behind the call</span>
        <span className="pipe-engine" data-testid="llm-status" data-ok={!!status?.llm.configured}>
          {status ? status.llm.message.replace(/\s*\([^)]*\)/, "") : "loading status…"}
        </span>
      </header>

      {!lines.length && !interim && <p className="pipe-empty">Play a call. Each line shows up here with what Pakka heard, understood and changed.</p>}

      <ol className="pipe-lines">
        {lines.map((l) => {
          const changes = changesFor(l, cands);
          const stock = state?.stockCard?.utterance === l.index ? state.stockCard : null;
          return (
            <li key={`${session?.id}-${l.index}`} className="pipe-line" data-speaker={l.speaker} data-ignored={!!l.ignored}>
              <div className="step step-heard">
                <span className="step-tag">Heard · {l.speaker}</span>
                <p className="step-text">
                  {l.text}
                  {l.lowConfidence && <em className="low"> low confidence{l.ignored ? ", ignored" : ""}</em>}
                </p>
              </div>
              {l.actions.length > 0 && (
                <div className="step step-understood">
                  <span className="step-tag">Understood · {l.extractor}</span>
                  <ul>
                    {l.actions.map((a, i) => (
                      <li key={i} data-bargain={a.type.startsWith("price_")}>
                        <b>{ACTION_LABEL[a.type] ?? a.type}</b> {actionDetail(a, skuName)}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {changes.length > 0 && (
                <div className="step step-order">
                  <span className="step-tag">Order</span>
                  <ul>
                    {changes.map(({ c, note }, i) => (
                      <li key={i} data-look={lookOf(c)}>
                        <b>{c.label}</b> {note}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {stock && (
                <div className="step step-stock">
                  <span className="step-tag">Stock lookup</span>
                  <p>
                    {stock.title}: {stock.items.filter((i) => i.inStock).length} of {stock.items.length} in stock
                  </p>
                </div>
              )}
            </li>
          );
        })}
        {interim && (
          <li className="pipe-line pipe-interim" data-speaker={interim.speaker}>
            <div className="step step-heard">
              <span className="step-tag">Hearing · {interim.speaker}</span>
              <p className="step-text">
                {interim.text}
                <span className="caret" aria-hidden="true" />
              </p>
            </div>
          </li>
        )}
      </ol>
      {state && state.warnings.length > 0 && (
        <ul className="pipe-warnings">
          {state.warnings.map((w, i) => (
            <li key={i}>{w}</li>
          ))}
        </ul>
      )}
      <div ref={end} />
    </section>
  );
}
