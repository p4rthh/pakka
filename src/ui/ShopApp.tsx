"use client";

import { useDesk } from "./useDesk";
import { ShopScreen } from "./shop/ShopScreen";
import { Toast, TopBar } from "./Chrome";
import { Intro } from "./intro/Intro";
import { Tour, useTour } from "./tour/Tour";
import { SHOP_TOUR } from "./tour/steps";

/** Route "/": the shopkeeper's screen, full size. */
export default function ShopApp() {
  const desk = useDesk();
  const tour = useTour("shop", SHOP_TOUR);
  return (
    <div className="app app-shop">
      <TopBar desk={desk} current="shop" onTour={tour.start} />
      <main className="shop-stage">
        <ShopScreen desk={desk} variant="full" />
      </main>
      <Toast desk={desk} />
      <Intro />
      <Tour tour={tour} />
    </div>
  );
}
