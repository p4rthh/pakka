"use client";

import { useEffect, useRef, useState } from "react";
import type { Desk } from "../useDesk";
import { inr } from "../types";
import { Icon, Ticker } from "./parts";

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 1800);
    return () => clearTimeout(t);
  }, [copied]);
  return (
    <button
      type="button"
      className="btn btn-ghost btn-copy"
      onClick={() => {
        void navigator.clipboard?.writeText(text).then(() => setCopied(true), () => undefined);
      }}
    >
      <span className="swap" data-show={!copied}>
        <Icon name="copy" size={14} /> Copy text
      </span>
      <span className="swap" data-show={copied} aria-hidden={!copied}>
        <Icon name="check" size={14} /> Copied
      </span>
    </button>
  );
}

export function ResultPanel({ desk }: { desk: Desk }) {
  const result = desk.session?.result;
  const ref = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!result || !ref.current) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    ref.current.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
  }, [result?.bill.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!result) return null;
  const { bill, packingSlip, whatsapp } = result;
  const time = new Date(bill.createdAt).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });

  return (
    <section className="result" ref={ref} aria-label="Pakka bill" key={bill.id}>
      <div className="result-head">
        <svg className="seal" viewBox="0 0 28 28" width="28" height="28" aria-hidden="true">
          <circle className="seal-ring" cx="14" cy="14" r="12.5" pathLength={1} />
          <path className="seal-tick" d="M8.75 14.5l3.5 3.5 7-7.5" pathLength={1} />
        </svg>
        <h2>
          Order is <em>pakka</em>
        </h2>
        <span className="result-meta">
          {bill.id} · {time}
        </span>
      </div>

      <div className="result-grid">
        <article className="sheet receipt" data-testid="bill" style={{ "--i": 0 } as React.CSSProperties}>
          <header className="sheet-head">
            <span className="sheet-kind">
              <Icon name="receipt" size={14} /> Bill
            </span>
            <span className="sheet-id">{bill.id}</span>
          </header>
          <div className="receipt-shop">
            <b>{bill.shopName}</b>
            <span>
              {bill.buyerName || "Walk-in"} {bill.buyerPhone} · {bill.buyerType} rates
            </span>
          </div>
          <table className="receipt-table">
            <thead>
              <tr>
                <th>Item</th>
                <th>Qty</th>
                <th className="num">Rate</th>
                <th className="num">Amount</th>
              </tr>
            </thead>
            <tbody>
              {bill.lines.map((l, n) => (
                <tr key={l.skuId} data-testid="bill-line" style={{ "--i": n } as React.CSSProperties}>
                  <td>{l.name}</td>
                  <td>
                    {l.qty.value} {l.qty.unit}
                    {l.qty.unit !== l.baseUnit && (
                      <small className="dim">
                        {" "}
                        = {l.baseQty} {l.baseUnit}
                      </small>
                    )}
                    {l.shortBy && <small className="short"> short by {l.shortBy}</small>}
                  </td>
                  <td className="num">
                    {inr(l.rate)}/{l.baseUnit}
                  </td>
                  <td className="num" data-testid="bill-amount">
                    {inr(l.amount)}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              {bill.roundOff !== 0 && (
                <tr className="roundoff">
                  <td colSpan={3}>Round off</td>
                  <td className="num">{inr(bill.roundOff)}</td>
                </tr>
              )}
              <tr className="total">
                <td colSpan={3}>Total</td>
                <td className="num">
                  <Ticker value={bill.total} format={inr} data-testid="bill-total" />
                </td>
              </tr>
            </tfoot>
          </table>
          {bill.notAvailable.length > 0 && <p className="not-avail">Not on bill: {bill.notAvailable.join(", ")}</p>}
        </article>

        <article className="sheet slip" style={{ "--i": 1 } as React.CSSProperties}>
          <header className="sheet-head">
            <span className="sheet-kind">
              <Icon name="box" size={14} /> Packing slip
            </span>
            <span className="sheet-id sheet-id-plain">{packingSlip.buyerName}</span>
          </header>
          <ol className="slip-list" data-testid="packing-slip">
            {packingSlip.lines.map((l, i) => (
              <li key={i} className="slip-row">
                <span className="rack">{l.rack}</span>
                <span className="slip-name">
                  {l.name}
                  <small>{l.pack}</small>
                </span>
                <span className="slip-qty">
                  {l.qty}
                  {l.note && <small className="short">{l.note}</small>}
                </span>
              </li>
            ))}
          </ol>
        </article>

        <article className="sheet wa" style={{ "--i": 2 } as React.CSSProperties}>
          <header className="sheet-head">
            <span className="sheet-kind">
              <Icon name="whatsapp" size={14} /> WhatsApp confirmation
            </span>
          </header>
          <div className="wa-chat">
            <pre className="wa-bubble">{whatsapp.text}</pre>
          </div>
          <div className="wa-actions">
            <CopyButton text={whatsapp.text} />
            <a className="btn btn-wa" href={whatsapp.url} target="_blank" rel="noreferrer" data-testid="whatsapp-link">
              Open WhatsApp
              <span className="btn-square" aria-hidden="true">
                <Icon name="arrowUpRight" size={14} />
              </span>
            </a>
          </div>
          {!bill.buyerPhone && <p className="hint">No buyer phone: WhatsApp will ask for a contact.</p>}
        </article>
      </div>
    </section>
  );
}
