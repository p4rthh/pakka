// The resolved, calm shop from the end of the intro: shelves in order, a neat
// stack of chits, the shopkeeper smiling. Used as the poster subject.

import { Sprite } from "../pixel/Sprite";
import { CHIT, KEEPER_CALM, KEEPER_PALETTE, LANDLINE, SMARTPHONE } from "./sprites";

const SHELVES = [16, 31, 46];
const BOXES: Array<[number, number, number, number, string]> = [
  [0, 20, 9, 7, "var(--px-box-a)"],
  [0, 31, 6, 9, "var(--px-box-c)"],
  [0, 39, 8, 6, "var(--px-box-b)"],
  [0, 104, 8, 8, "var(--px-box-a)"],
  [0, 114, 11, 6, "var(--px-box-b)"],
  [0, 127, 7, 9, "var(--px-box-c)"],
  [1, 18, 7, 8, "var(--px-box-b)"],
  [1, 27, 12, 6, "var(--px-box-a)"],
  [1, 108, 9, 7, "var(--px-box-c)"],
  [1, 119, 6, 10, "var(--px-box-a)"],
  [1, 127, 9, 6, "var(--px-box-b)"],
  [2, 22, 10, 7, "var(--px-box-c)"],
  [2, 34, 7, 9, "var(--px-box-a)"],
  [2, 110, 12, 6, "var(--px-box-b)"],
  [2, 124, 8, 8, "var(--px-box-c)"],
];

export function ShopScene({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="10 0 140 72" shapeRendering="crispEdges" aria-hidden="true">
      {SHELVES.map((y, i) => (
        <g key={i}>
          <rect x="14" y={y} width="34" height="2" fill="var(--px-wood)" />
          <rect x="100" y={y} width="44" height="2" fill="var(--px-wood)" />
        </g>
      ))}
      {BOXES.map(([s, x, w, h, c], i) => (
        <g key={i}>
          <rect x={x} y={SHELVES[s] - h} width={w} height={h} fill={c} />
          <rect x={x} y={SHELVES[s] - h} width={w} height="1" fill="rgba(255,255,255,0.25)" />
        </g>
      ))}
      <Sprite rows={KEEPER_CALM} palette={KEEPER_PALETTE} x={72} y={37} />
      <rect x="18" y="58" width="124" height="14" fill="var(--px-wood-dark)" />
      <rect x="18" y="58" width="124" height="2" fill="var(--px-wood)" />
      <Sprite rows={LANDLINE} palette={{ k: "var(--px-red)", w: "#ffd6d6" }} x={28} y={50} />
      {[0, 1, 2, 3, 4].map((i) => (
        <Sprite key={i} rows={CHIT} palette={{ p: "var(--px-paper)", L: "var(--px-paper-line)" }} x={50} y={49 - i * 1.2} />
      ))}
      <Sprite rows={SMARTPHONE} palette={{ d: "#2a2a2a", b: "var(--px-shirt)", w: "#cfe0ff" }} x={122} y={44} />
      <rect x="125" y="40" width="3" height="3" fill="var(--px-green)" />
    </svg>
  );
}
