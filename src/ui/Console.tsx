"use client";

// The Pakka order desk. State and API calls live in useDesk; this file lays out
// the call, the order, the stock card, the pakka bill and today's insights.

import { useEffect } from "react";
import type { BuyerType } from "@/engine/types";
import { useDesk } from "./useDesk";
import { Wordmark } from "./components/Logo";
import { Icon } from "./components/parts";
import { CallPanel } from "./components/CallPanel";
import { OrderPanel } from "./components/OrderPanel";
import { StockPanel } from "./components/StockPanel";
import { ResultPanel } from "./components/ResultPanel";
import { InsightsPanel } from "./components/InsightsPanel";

/** "LLM key not set (A or B): using rule-based extraction" → short head, quieter tail. */
function StatusText({ message }: { message: string }) {
  const i = message.indexOf(":");
  const head = (i >= 0 ? message.slice(0, i) : message).replace(/\s*\([^)]*\)/g, "");
  const tail = i >= 0 ? message.slice(i + 1).trim() : "";
  return (
    <>
      <span className="status-head">{head}</span>
      {tail && <span className="status-tail">{tail}</span>}
    </>
  );
}

export default function Console() {
  const desk = useDesk();
  const { status, session, message, setMessage } = desk;
  const billed = !!session?.result;

  // Errors dismiss themselves; a click dismisses sooner.
  useEffect(() => {
    if (!message) return;
    const t = setTimeout(() => setMessage(null), 6000);
    return () => clearTimeout(t);
  }, [message, setMessage]);

  return (
    <div className="app">
      <header className="topbar">
        <div className="topbar-left">
          <Wordmark sealed={billed} />
          <span className="shop-badge">{session?.shopName ?? "Order desk"}</span>
        </div>
        <form className="buyer" onSubmit={(e) => e.preventDefault()} aria-label="Buyer">
          <select
            className="select select-quiet"
            value={desk.buyerType}
            onChange={(e) => desk.setBuyerType(e.target.value as BuyerType)}
            data-testid="buyer-type"
            aria-label="Buyer type"
          >
            <option value="household">Household → kirana</option>
            <option value="wholesaler">Kirana → wholesaler</option>
          </select>
          <input className="input" value={desk.buyerName} onChange={(e) => desk.setBuyerName(e.target.value)} placeholder="Buyer name" aria-label="Buyer name" autoComplete="off" />
          <input
            className="input input-phone"
            value={desk.buyerPhone}
            onChange={(e) => desk.setBuyerPhone(e.target.value)}
            placeholder="98xxxxxxxx"
            aria-label="Buyer phone"
            inputMode="tel"
            autoComplete="off"
          />
          <button type="button" className="btn btn-ghost btn-small" onClick={desk.startNewCall}>
            <Icon name="plus" size={14} /> New call
          </button>
        </form>
        <span
          className="status"
          data-testid="llm-status"
          data-ok={!!status?.llm.configured}
          data-loading={!status}
          title={status ? [status.llm.message, ...status.telephony.map((t) => `${t.provider}: ${t.message}`)].join("\n") : undefined}
        >
          <span className="status-dot" />
          {status ? <StatusText message={status.llm.message} /> : "loading status…"}
        </span>
      </header>

      <div className="intro">
        <p>
          Phone call in, <em>pakka</em> bill out.
        </p>
        <span>Everything said stays kaccha until the buyer confirms. Nothing is billed until you tap Confirm.</span>
      </div>

      <main className="board">
        <div className="col col-call">
          <CallPanel desk={desk} />
          <StockPanel desk={desk} />
        </div>
        <div className="col col-order">
          <OrderPanel desk={desk} />
          <ResultPanel desk={desk} />
        </div>
      </main>

      <InsightsPanel desk={desk} />

      <footer className="foot">
        <span>
          Telephony: {status ? status.telephony.map((t) => `${t.provider}: ${t.message}`).join(" · ") : "…"}
        </span>
        <span>Pakka · voice-first order desk</span>
      </footer>

      <div className="toast-region" aria-live="assertive">
        {message && (
          <button type="button" className="toast" onClick={() => setMessage(null)}>
            {message}
            <Icon name="x" size={14} />
          </button>
        )}
      </div>
    </div>
  );
}
