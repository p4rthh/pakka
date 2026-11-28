"use client";

import { useDesk } from "./useDesk";
import { ShopScreen } from "./shop/ShopScreen";
import { Toast, TopBar } from "./Chrome";
import { Intro } from "./intro/Intro";

/** Route "/": the shopkeeper's screen, full size. */
export default function ShopApp() {
  const desk = useDesk();
  return (
    <div className="app app-shop">
      <TopBar desk={desk} current="shop" />
      <main className="shop-stage">
        <ShopScreen desk={desk} variant="full" />
      </main>
      <Toast desk={desk} />
      <Intro />
    </div>
  );
}
