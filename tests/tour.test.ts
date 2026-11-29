import { describe, expect, it } from "vitest";
import { centreCard, markSeen, placeCard, shouldAutoStart, tourKey, visiblePart, type TourStorage } from "../src/ui/tour/logic";
import { BEHIND_TOUR, SHOP_TOUR } from "../src/ui/tour/steps";

function memoryStorage(): TourStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) };
}

const blocked: TourStorage = {
  getItem: () => {
    throw new Error("SecurityError");
  },
  setItem: () => {
    throw new Error("SecurityError");
  },
};

describe("first-visit tour", () => {
  it("opens on the first visit to a view, then never on its own again", () => {
    const store = memoryStorage();
    expect(shouldAutoStart(store, "shop")).toBe(true);
    markSeen(store, "shop");
    expect(shouldAutoStart(store, "shop")).toBe(false);
    expect(store.data.get(tourKey("shop"))).toBe("seen");
  });

  it("remembers each view separately", () => {
    const store = memoryStorage();
    markSeen(store, "shop");
    expect(shouldAutoStart(store, "behind")).toBe(true);
  });

  it("stays shut when storage is missing or blocked, and marking seen does not throw", () => {
    expect(shouldAutoStart(null, "shop")).toBe(false);
    expect(shouldAutoStart(undefined, "behind")).toBe(false);
    expect(shouldAutoStart(blocked, "shop")).toBe(false);
    expect(() => markSeen(blocked, "shop")).not.toThrow();
    expect(() => markSeen(null, "shop")).not.toThrow();
  });
});

describe("coach card placement", () => {
  const vp = { w: 1280, h: 720 };
  const card = { w: 340, h: 180 };

  it("sits below the target when there is room, centred on it", () => {
    const p = placeCard({ x: 500, y: 100, w: 200, h: 40 }, card, vp);
    expect(p).toEqual({ x: 430, y: 154, side: "below" });
  });

  it("goes above a target near the bottom, like the Confirm dock", () => {
    const p = placeCard({ x: 400, y: 600, w: 480, h: 90 }, card, vp);
    expect(p.side).toBe("above");
    expect(p.y + card.h).toBeLessThanOrEqual(600);
  });

  it("never leaves the screen at the edges", () => {
    const left = placeCard({ x: 0, y: 10, w: 40, h: 30 }, card, vp);
    expect(left.x).toBe(12);
    const right = placeCard({ x: 1250, y: 10, w: 30, h: 30 }, card, vp);
    expect(right.x).toBe(1280 - 340 - 12);
  });

  it("pins to the far edge when a tall target leaves no room on a phone", () => {
    const phone = { w: 375, h: 740 };
    const small = { w: 351, h: 200 };
    const lowTall = placeCard({ x: 10, y: 200, w: 355, h: 530 }, small, phone);
    expect(lowTall).toMatchObject({ side: "top", y: 12 });
    const highTall = placeCard({ x: 10, y: 20, w: 355, h: 600 }, small, phone);
    expect(highTall).toMatchObject({ side: "bottom", y: 740 - 200 - 12 });
  });

  it("floats top-right under the top bar while waiting, and centres the welcome", () => {
    expect(placeCard(null, card, vp)).toEqual({ x: 1280 - 340 - 12, y: 76, side: "float" });
    expect(centreCard(card, vp)).toEqual({ x: 470, y: 270, side: "float" });
  });

  it("clips a target to the visible screen, or drops it when off screen", () => {
    expect(visiblePart({ x: -10, y: 700, w: 100, h: 100 }, vp)).toEqual({ x: 0, y: 700, w: 90, h: 20 });
    expect(visiblePart({ x: 0, y: 800, w: 100, h: 100 }, vp)).toBeNull();
  });
});

describe("tour steps", () => {
  it("every step says something short, and the last one points at the replay button", () => {
    for (const tour of [SHOP_TOUR, BEHIND_TOUR]) {
      for (const s of tour) {
        expect(s.title.length).toBeGreaterThan(0);
        expect(s.body.length).toBeLessThanOrEqual(160);
      }
      expect(tour.at(-1)?.target).toEqual([".tour-btn"]);
    }
  });

  it("covers the controls a judge needs on the shop screen", () => {
    const targets = SHOP_TOUR.flatMap((s) => s.target ?? []).join(" ");
    for (const t of [".idle-actions", ".idle-demos", "stock-card", ".order", 'data-look="pakka"', "readback", "confirm", ".payoff-hero", "whatsapp-link", '/behind"]']) {
      expect(targets).toContain(t);
    }
  });
});
