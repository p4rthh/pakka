"use client";

import { useDesk } from "./useDesk";
import { ShopScreen } from "./shop/ShopScreen";
import { Player } from "./behind/Player";
import { Pipeline } from "./behind/Pipeline";
import { Insights } from "./behind/Insights";
import { Toast, TopBar } from "./Chrome";
import { Intro } from "./intro/Intro";
import { Tour, useTour } from "./tour/Tour";
import { BEHIND_TOUR } from "./tour/steps";

/**
 * Route "/behind": the demo player, the shopkeeper's phone screen and the
 * pipeline that turns each line of the call into the order, side by side.
 */
export default function BehindApp() {
  const desk = useDesk();
  const tour = useTour("behind", BEHIND_TOUR);
  return (
    <div className="app app-behind">
      <TopBar desk={desk} current="behind" onTour={tour.start} />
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
      <Tour tour={tour} />
    </div>
  );
}
