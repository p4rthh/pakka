"use client";

// The shopkeeper's screen: exactly what is on the counter during a real call.
// Caller and timer, the order building itself, the stock answer when asked,
// the read-back, one Confirm, then the bill / WhatsApp payoff.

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

  return (
    <div className="shop" data-variant={variant} data-stage={!session ? "idle" : result ? "billed" : "call"}>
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
