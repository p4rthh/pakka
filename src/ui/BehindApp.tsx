"use client";

import { useDesk } from "./useDesk";
import { ShopScreen } from "./shop/ShopScreen";
import { Player } from "./behind/Player";
import { Pipeline } from "./behind/Pipeline";
import { Insights } from "./behind/Insights";
import { Toast, TopBar } from "./Chrome";
import { Intro } from "./intro/Intro";

/**
 * Route "/behind": the demo player, the shopkeeper's phone screen and the
 * pipeline that turns each line of the call into the order, side by side.
 */
export default function BehindApp() {
  const desk = useDesk();
  return (
    <div className="app app-behind">
      <TopBar desk={desk} current="behind" />
      <main className="behind">
        <Player desk={desk} />
        <div className="phone" aria-label="Shopkeeper's screen">
          <ShopScreen desk={desk} variant="phone" />
        </div>
        <Pipeline desk={desk} />
      </main>
      <Insights desk={desk} />
      <footer className="foot">
        Telephony: {desk.status ? desk.status.telephony.map((t) => `${t.provider}: ${t.message}`).join(" · ") : "…"}
      </footer>
      <Toast desk={desk} />
      <Intro />
    </div>
  );
}
