"use client";

import type { Desk } from "../useDesk";
import { inr } from "../types";
import { Icon } from "./parts";

export function StockPanel({ desk }: { desk: Desk }) {
  const card = desk.session?.state.stockCard;
  return (
    <section className="card stock" data-testid="stock-card" style={{ "--enter": 3 } as React.CSSProperties}>
      <header className="card-head">
        <div className="card-title">
          <span className="eyebrow">03</span>
          <h2>Stock card</h2>
        </div>
        {card && <span className="count">{card.items.filter((i) => i.inStock).length}/{card.items.length} in stock</span>}
      </header>
      {!card && (
        <div className="empty">
          <p>Opens when the buyer asks “rice mein kya kya hai?” or names a product.</p>
          <p className="hint">Prices, live stock and the nearest alternative for anything out of stock.</p>
        </div>
      )}
      {card && (
        <div className="stock-body" key={`${card.utterance}-${card.category}`}>
          <p className="stock-title">{card.title}</p>
          <ul className="stock-list">
            {card.items.map((i, n) => (
              <li key={i.skuId} className="stock-item" data-instock={i.inStock} style={{ "--i": n } as React.CSSProperties}>
                <div className="stock-main">
                  <span className="stock-name">{i.name}</span>
                  <span className="stock-meta">
                    {i.brand} · {i.pack}
                  </span>
                  {!i.inStock && i.alternativeId && (
                    <span className="stock-alt">
                      <Icon name="arrow" size={12} /> Out of stock. Nearest: {desk.skuName(i.alternativeId)}
                    </span>
                  )}
                </div>
                <div className="stock-nums">
                  <span className="stock-price">
                    {inr(i.pricePerUnit)}
                    <small>/{i.baseUnit}</small>
                  </span>
                  <span className="stock-qty">{i.inStock ? `${i.stock} ${i.baseUnit}` : "out of stock"}</span>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
