"use client";

import type { Desk } from "../useDesk";
import { inr } from "../types";

/**
 * The stock answer appears only when the buyer asks ("rice mein kya kya hai?").
 * While it is the latest thing said it is open; once the call moves on it
 * folds into a one-line pill the shopkeeper can reopen.
 */
export function StockAnswer({ desk }: { desk: Desk }) {
  const state = desk.session?.state;
  const card = state?.stockCard;
  if (!card || !state) return null;
  const last = state.transcript.length - 1;
  const fresh = last - card.utterance <= 2;
  const inStock = card.items.filter((i) => i.inStock).length;

  return (
    <details className="stock" data-testid="stock-card" open={fresh} key={`${card.utterance}-${fresh}`}>
      <summary className="stock-head">
        <span className="stock-title">{card.title}</span>
        <span className="stock-count">
          {inStock}/{card.items.length} in stock
        </span>
      </summary>
      <ul className="stock-list">
        {card.items.map((i) => (
          <li key={i.skuId} className="stock-row" data-instock={i.inStock}>
            <span className="stock-name">
              {i.name}
              {!i.inStock && i.alternativeId && <small className="stock-alt">Out of stock · try {desk.skuName(i.alternativeId)}</small>}
            </span>
            <span className="stock-price">
              {inr(i.pricePerUnit)}
              <small>/{i.baseUnit}</small>
            </span>
          </li>
        ))}
      </ul>
    </details>
  );
}
