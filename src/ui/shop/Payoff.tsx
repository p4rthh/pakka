"use client";

import { useState } from "react";
import type { Desk } from "../useDesk";
import { inr } from "../types";
import { Ticker } from "../components/parts";
import { WordText } from "../components/Logo";
import { Px } from "../pixel/Sprite";

type Tab = "bill" | "slip" | "whatsapp";

/** The branded moment after Confirm: the order is pakka, priced, packed and sent. */
export function Payoff({ desk }: { desk: Desk }) {
  const result = desk.session?.result;
  const [tab, setTab] = useState<Tab>("bill");
  if (!result) return null;
  const { bill, packingSlip, whatsapp } = result;

  return (
    <section className="payoff" key={bill.id} aria-label="Pakka bill">
      <div className="payoff-hero">
        <span className="payoff-stamp" aria-hidden="true">
          <span>Pakka</span>
        </span>
        <span className="payoff-mask">
          <WordText className="payoff-word" />
        </span>
        <p className="payoff-total">
          <Ticker value={bill.total} format={inr} startAt={0} duration={900} data-testid="bill-total" />
        </p>
        <p className="payoff-sub">
          {bill.lines.length} item{bill.lines.length === 1 ? "" : "s"} · {bill.id}
        </p>
      </div>

      <div className="payoff-tabs" role="tablist" aria-label="Output">
        {(["bill", "slip", "whatsapp"] as Tab[]).map((t) => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} data-active={tab === t} onClick={() => setTab(t)}>
            {t === "bill" ? "Bill" : t === "slip" ? "Packing slip" : "WhatsApp"}
          </button>
        ))}
      </div>

      {/* All three stay in the DOM so the bill can be printed or checked at once. */}
      <div className="payoff-panel" data-testid="bill" hidden={tab !== "bill"}>
        <p className="bill-shop">
          <b>{bill.shopName}</b> · {bill.buyerName || "Walk-in"} {bill.buyerPhone} · {bill.buyerType} rates
        </p>
        <ul className="bill-lines">
          {bill.lines.map((l) => (
            <li key={l.skuId} data-testid="bill-line" className="bill-line">
              <span className="bill-name">
                {l.name}
                <small>
                  {l.qty.value} {l.qty.unit}
                  {l.qty.unit !== l.baseUnit && ` = ${l.baseQty} ${l.baseUnit}`} × {inr(l.rate)}/{l.baseUnit}
                  {l.listRate !== undefined && (
                    <>
                      {" "}
                      <s className="bill-was">{inr(l.listRate)}</s> <span className="bill-molbhav">mol-bhav</span>
                    </>
                  )}
                  {l.shortBy ? ` · short by ${l.shortBy}` : ""}
                </small>
              </span>
              <span className="bill-amt" data-testid="bill-amount">
                {inr(l.amount)}
              </span>
            </li>
          ))}
          {bill.delivery && (
            <li className="bill-line" data-testid="bill-delivery">
              <span className="bill-name">
                Delivery
                {bill.delivery.stated !== undefined && (
                  <small>
                    <s className="bill-was">{inr(bill.delivery.stated)}</s> settled on call
                  </small>
                )}
              </span>
              <span className="bill-amt">{bill.delivery.amount ? inr(bill.delivery.amount) : "Free"}</span>
            </li>
          )}
          {bill.roundOff !== 0 && (
            <li className="bill-line bill-round">
              <span>Round off</span>
              <span>{inr(bill.roundOff)}</span>
            </li>
          )}
        </ul>
        {bill.saving > 0 && (
          <p className="bill-saving" data-testid="bill-saving">
            Mol-bhav: buyer saved {inr(bill.saving)}
          </p>
        )}
        {bill.notAvailable.length > 0 && <p className="bill-na">Not on bill: {bill.notAvailable.join(", ")}</p>}
      </div>

      <div className="payoff-panel" hidden={tab !== "slip"}>
        <ol className="slip" data-testid="packing-slip">
          {packingSlip.lines.map((l, i) => (
            <li key={i} className="slip-row">
              <span className="rack">{l.rack}</span>
              <span className="slip-name">
                {l.name}
                <small>{l.pack}</small>
              </span>
              <span className="slip-qty">
                {l.qty}
                {l.note && <small>{l.note}</small>}
              </span>
            </li>
          ))}
        </ol>
      </div>

      <div className="payoff-panel" hidden={tab !== "whatsapp"}>
        <pre className="wa-bubble">{whatsapp.text}</pre>
      </div>

      <div className="payoff-actions">
        <a className="send" href={whatsapp.url} target="_blank" rel="noreferrer" data-testid="whatsapp-link">
          <Px name="send" size={14} /> Send on WhatsApp
        </a>
        <button type="button" className="link-btn" onClick={desk.startNewCall}>
          Next call
        </button>
      </div>
    </section>
  );
}
