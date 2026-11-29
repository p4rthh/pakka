"use client";

import type { Desk } from "../useDesk";
import { inr } from "../types";
import { Ticker } from "../components/parts";

/** End-of-day view the shopkeeper gets from every call: what was lost and why. */
export function Insights({ desk }: { desk: Desk }) {
  const ins = desk.insights;
  return (
    <section className="insights" data-testid="insights" aria-label="Today's insights">
      <header className="ins-head">
        <span className="ins-title">Today</span>
        <span className="ins-lost">
          Lost to missing stock{" "}
          {ins ? <Ticker className="ins-value" value={ins.lostSalesValue} format={inr} data-testid="lost-value" /> : <span className="ins-value">…</span>}
        </span>
        <span className="ins-lost">
          Given away in mol-bhav{" "}
          {ins ? <Ticker className="ins-value ins-molbhav" value={ins.bargainValue} format={inr} data-testid="bargain-value" /> : <span className="ins-value">…</span>}
        </span>
        {ins && <span className="ins-meta">{ins.events} events, includes seeded earlier calls</span>}
      </header>
      {ins && (
        <div className="ins-grid">
          <div>
            <h3>Lost sales</h3>
            <ul>
              {ins.lostSales.map((r) => (
                <li key={r.label}>
                  {r.label} <small>{r.asks}× · {inr(r.value)}</small>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h3>Not stocked, asked for</h3>
            <ul>
              {ins.notStocked.map((r) => (
                <li key={r.label}>
                  {r.label} <small>{r.asks}×</small>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h3>Swaps</h3>
            <ul>
              {ins.swaps.map((r, i) => (
                <li key={i}>
                  {r.from} → {r.to} <small>{r.reason}{r.count > 1 ? ` ×${r.count}` : ""}</small>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h3>Mol-bhav discounts</h3>
            <ul>
              {ins.bargains.map((r) => (
                <li key={r.label}>
                  {r.label} <small>{r.count}× · {inr(r.given)}</small>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h3>Brands asked for</h3>
            <ul>
              {ins.brandAsks.map((r) => (
                <li key={r.brand}>
                  {r.brand} <small>{r.asks} asks · {r.bought} bought</small>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </section>
  );
}
