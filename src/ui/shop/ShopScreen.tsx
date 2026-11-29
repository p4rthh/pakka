"use client";

// The shopkeeper's screen: exactly what is on the counter during a real call.
// Caller and timer, the order building itself, the stock answer when asked,
// the read-back, one Confirm, then the bill / WhatsApp payoff.

import { useEffect, useLayoutEffect, useRef } from "react";
import type { Desk } from "../useDesk";
import { CallHeader } from "./CallHeader";
import { OrderStack } from "./OrderStack";
import { StockAnswer } from "./StockAnswer";
import { ConfirmDock } from "./ConfirmDock";
import { Payoff } from "./Payoff";
import { IdleScreen } from "./IdleScreen";
import { InputDock } from "./InputDock";

export type ShopVariant = "full" | "phone";

export function ShopScreen({ desk, variant }: { desk: Desk; variant: ShopVariant }) {
  const { session } = desk;
  const result = session?.result;
  const onCall = !!session && !result;
  const shopRef = useKeepItemInView(desk);

  return (
    <div ref={shopRef} className="shop" data-variant={variant} data-stage={!session ? "idle" : result ? "billed" : "call"}>
      {!session && <IdleScreen desk={desk} variant={variant} />}
      {session && (
        <>
          <CallHeader desk={desk} />
          {!result && (
            <div className="shop-body">
              <StockAnswer desk={desk} />
              <OrderStack desk={desk} />
            </div>
          )}
          {onCall && <ConfirmDock desk={desk} />}
          {result && <Payoff desk={desk} />}
          {variant === "full" && onCall && <InputDock desk={desk} />}
        </>
      )}
    </div>
  );
}

/**
 * The Confirm dock is sticky over the bottom of the order, so a card that just
 * arrived or changed (a quantity, a stamp, a mol-bhav price row) could sit
 * underneath it. Publish the dock's height as --dock-h (cards keep that much
 * scroll margin) and scroll the last changed card into view whenever it or the
 * dock changes size.
 */
function useKeepItemInView(desk: Desk) {
  const shopRef = useRef<HTMLDivElement>(null);
  const seen = useRef(new Map<string, string>());
  const lastChanged = useRef<string | null>(null);
  const sessionId = desk.session?.id;
  const cands = desk.session?.state.candidates;

  const reveal = () => {
    const shop = shopRef.current;
    const id = lastChanged.current;
    if (!shop || !id) return;
    const el = shop.querySelector<HTMLElement>(`.item[data-cid="${CSS.escape(id)}"]`);
    if (!el) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollIntoView({ block: "nearest", behavior: still ? "auto" : "smooth" });
  };

  const seenFor = useRef<string | undefined>(undefined);

  useLayoutEffect(() => {
    if (seenFor.current !== sessionId) {
      seenFor.current = sessionId;
      seen.current.clear();
      lastChanged.current = null;
    }
    let changed: string | null = null;
    for (const c of cands ?? []) {
      const sig = JSON.stringify(c);
      if (seen.current.get(c.id) !== sig) changed = c.id;
      seen.current.set(c.id, sig);
    }
    if (!changed) return;
    lastChanged.current = changed;
    const raf = requestAnimationFrame(reveal);
    return () => cancelAnimationFrame(raf);
  }, [sessionId, cands]);

  // The dock grows when the read-back or the issues list appears; keep the card clear of it.
  useEffect(() => {
    const shop = shopRef.current;
    const dock = shop?.querySelector<HTMLElement>(".dock");
    if (!shop || !dock) return;
    const ro = new ResizeObserver(() => {
      shop.style.setProperty("--dock-h", `${dock.offsetHeight}px`);
      reveal();
    });
    ro.observe(dock);
    return () => {
      ro.disconnect();
      shop.style.removeProperty("--dock-h");
    };
  }, [sessionId, !!desk.session?.result]);

  return shopRef;
}
