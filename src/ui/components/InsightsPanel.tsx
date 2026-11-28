"use client";

import { useState } from "react";
import type { Desk } from "../useDesk";
import { inr } from "../types";
import { Icon, Ticker } from "./parts";

function Bars<T>({ rows, value, label, right }: { rows: T[]; value: (r: T) => number; label: (r: T) => React.ReactNode; right: (r: T) => React.ReactNode }) {
  const max = Math.max(1, ...rows.map(value));
  if (!rows.length) return <p className="hint">Nothing yet today.</p>;
  return (
    <ul className="bars">
      {rows.map((r, i) => (
        <li key={i} className="bar-row">
          <span className="bar-label">{label(r)}</span>
          <span className="bar-right">{right(r)}</span>
          <span className="bar-track" aria-hidden="true">
            <span className="bar-fill" style={{ transform: `scaleX(${value(r) / max})`, "--i": i } as React.CSSProperties} />
          </span>
        </li>
      ))}
    </ul>
  );
}

export function InsightsPanel({ desk }: { desk: Desk }) {
  const ins = desk.insights;
  const [open, setOpen] = useState(false);
  return (
    <section className="insights" data-testid="insights" data-open={open} aria-label="Today's insights">
      <button type="button" className="insights-bar" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-controls="insights-body">
        <span className="eyebrow">Today</span>
        <span className="lost">
          <span className="lost-label">Lost to missing stock</span>
          {ins ? <Ticker className="lost-value" value={ins.lostSalesValue} format={inr} data-testid="lost-value" /> : <span className="lost-value dim">…</span>}
        </span>
        {ins && (
          <span className="insights-sum">
            <span>{ins.swaps.reduce((n, r) => n + r.count, 0)} swaps</span>
            <span>{ins.notStocked.reduce((n, r) => n + r.asks, 0)} asks not stocked</span>
            <span className="dim">{ins.events} events, includes seeded earlier calls</span>
          </span>
        )}
        <span className="insights-toggle">
          {open ? "Hide" : "Breakdown"} <Icon name="chevron" size={14} />
        </span>
      </button>
      <div className="insights-body" id="insights-body" inert={!open}>
        <div className="insights-inner">
          {!ins && <p className="hint">Loading…</p>}
          {ins && (
            <div className="insights-grid">
              <div className="tile">
                <h3>Lost sales</h3>
                <Bars rows={ins.lostSales} value={(r) => r.value} label={(r) => r.label} right={(r) => <>{r.asks}× · {inr(r.value)}</>} />
              </div>
              <div className="tile">
                <h3>Not stocked, asked for</h3>
                <Bars rows={ins.notStocked} value={(r) => r.asks} label={(r) => r.label} right={(r) => <>{r.asks}×</>} />
              </div>
              <div className="tile">
                <h3>Swaps</h3>
                {!ins.swaps.length && <p className="hint">Nothing yet today.</p>}
                <ul className="swaps">
                  {ins.swaps.map((r, i) => (
                    <li key={i}>
                      <span className="from">{r.from}</span>
                      <span className="arrow">→</span>
                      <span className="to">{r.to}</span>
                      <span className="why">
                        {r.reason}
                        {r.count > 1 ? ` ×${r.count}` : ""}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="tile">
                <h3>Brands asked for</h3>
                <Bars
                  rows={ins.brandAsks}
                  value={(r) => r.asks}
                  label={(r) => r.brand}
                  right={(r) => (
                    <>
                      {r.asks} asks · {r.bought} bought
                    </>
                  )}
                />
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
