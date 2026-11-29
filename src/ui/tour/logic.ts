// Pure parts of the first-visit tour: whether it should open on its own, and
// where the coach card goes next to the thing it points at. No DOM here, so
// both are unit tested.

export type TourId = "shop" | "behind";

/** The slice of Web Storage the tour needs; localStorage in the browser. */
export type TourStorage = Pick<Storage, "getItem" | "setItem">;

export const tourKey = (id: TourId) => `pakka-tour-${id}`;

/**
 * True only on the first visit to this view in this browser. Storage that is
 * missing or blocked (private mode, sandboxed iframe) counts as seen: a tour
 * that pops up on every load is worse than one that waits for the Tour button.
 */
export function shouldAutoStart(storage: TourStorage | null | undefined, id: TourId): boolean {
  if (!storage) return false;
  try {
    return storage.getItem(tourKey(id)) !== "seen";
  } catch {
    return false;
  }
}

export function markSeen(storage: TourStorage | null | undefined, id: TourId): void {
  try {
    storage?.setItem(tourKey(id), "seen");
  } catch {
    /* storage blocked: nothing to remember it in */
  }
}

export type Rect = { x: number; y: number; w: number; h: number };
export type Size = { w: number; h: number };
export type Placement = { x: number; y: number; side: "below" | "above" | "top" | "bottom" | "float" };

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), Math.max(lo, hi));

/** The part of a rect that is on screen, or null when none of it is. */
export function visiblePart(r: Rect, vp: Size): Rect | null {
  const x = Math.max(r.x, 0);
  const y = Math.max(r.y, 0);
  const w = Math.min(r.x + r.w, vp.w) - x;
  const h = Math.min(r.y + r.h, vp.h) - y;
  return w > 0 && h > 0 ? { x, y, w, h } : null;
}

/**
 * Put the card below the target if it fits, else above it. When neither side
 * has room (a tall target on a phone), pin the card to the screen edge away
 * from the target's centre. With no target (still waiting for it) the card
 * floats in the top-right corner under the top bar, clear of the order and
 * the Confirm dock.
 */
export function placeCard(target: Rect | null, card: Size, vp: Size, opts: { gap?: number; margin?: number; top?: number } = {}): Placement {
  const { gap = 14, margin = 12, top = 76 } = opts;
  const maxX = vp.w - card.w - margin;
  const maxY = vp.h - card.h - margin;
  if (!target) return { x: clamp(maxX, margin, maxX), y: clamp(top, margin, maxY), side: "float" };

  const x = clamp(target.x + target.w / 2 - card.w / 2, margin, maxX);
  const below = vp.h - (target.y + target.h) - gap - margin;
  const above = target.y - gap - margin;
  if (below >= card.h) return { x, y: target.y + target.h + gap, side: "below" };
  if (above >= card.h) return { x, y: target.y - gap - card.h, side: "above" };
  const lowHalf = target.y + target.h / 2 > vp.h / 2;
  return lowHalf ? { x, y: margin, side: "top" } : { x, y: clamp(maxY, margin, maxY), side: "bottom" };
}

/** A card with nothing to point at (the welcome step) sits in the middle. */
export function centreCard(card: Size, vp: Size, margin = 12): Placement {
  return { x: clamp((vp.w - card.w) / 2, margin, vp.w - card.w - margin), y: clamp((vp.h - card.h) / 2, margin, vp.h - card.h - margin), side: "float" };
}
