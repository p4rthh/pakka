// The shop as a pixel scene, in two moods: "calm" (the end of the intro:
// shelves in order, a neat stack of chits, a smiling shopkeeper) and "chaos"
// (the kaccha days: chits everywhere, stock he cannot track, phone ringing).

import type { ReactNode } from "react";
import { Sprite } from "../pixel/Sprite";
import { CHIT, KEEPER_CALM, KEEPER_PALETTE, KEEPER_STRESSED, LANDLINE, QUESTION, SMARTPHONE, SWEAT } from "./sprites";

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

const CHAOS_CHITS: Array<[number, number, number]> = [
  [50, 20, -18],
  [98, 14, 14],
  [40, 36, 22],
  [104, 34, -26],
  [62, 6, 8],
  [88, 4, -12],
  [114, 50, 30],
  [56, 48, -30],
  [76, 12, 40],
];

const UNKNOWN = [1, 7, 10, 14];
const CHIT_PAL = { p: "var(--px-paper)", L: "var(--px-paper-line)" };

export function ShopScene({
  mood = "calm",
  className,
  mask,
  children,
}: {
  mood?: "calm" | "chaos";
  className?: string;
  /** id of an SVG mask (declared in children) applied to the whole scene */
  mask?: string;
  children?: ReactNode;
}) {
  const chaos = mood === "chaos";
  return (
    <svg className={className} viewBox="10 0 140 72" shapeRendering="crispEdges" aria-hidden="true">
      {children}
      <g mask={mask ? `url(#${mask})` : undefined}>
        {SHELVES.map((y, i) => (
          <g key={i}>
            <rect x="14" y={y} width="34" height="2" fill="var(--px-wood)" />
            <rect x="100" y={y} width="44" height="2" fill="var(--px-wood)" />
          </g>
        ))}
        {BOXES.map(([s, x, w, h, c], i) => (
          <g key={i} transform={chaos && i === 9 ? `rotate(24 ${x + w / 2} ${SHELVES[s]})` : undefined}>
            <rect x={x} y={SHELVES[s] - h} width={w} height={h} fill={c} />
            <rect x={x} y={SHELVES[s] - h} width={w} height="1" fill="rgba(255,255,255,0.25)" />
            {chaos && UNKNOWN.includes(i) && <Sprite rows={QUESTION} palette={{ q: "var(--px-red)" }} x={x + Math.floor(w / 2) - 2} y={SHELVES[s] - h - 8} />}
          </g>
        ))}
        <Sprite rows={chaos ? KEEPER_STRESSED : KEEPER_CALM} palette={KEEPER_PALETTE} x={72} y={37} />
        {chaos && (
          <>
            <Sprite rows={SWEAT} palette={{ s: "var(--px-sweat)" }} x={69} y={42} />
            <Sprite rows={SWEAT} palette={{ s: "var(--px-sweat)" }} x={89} y={45} />
          </>
        )}
        <rect x="18" y="58" width="124" height="14" fill="var(--px-wood-dark)" />
        <rect x="18" y="58" width="124" height="2" fill="var(--px-wood)" />
        <Sprite rows={LANDLINE} palette={{ k: "var(--px-red)", w: "#ffd6d6" }} x={28} y={50} />
        {chaos ? (
          <>
            {CHAOS_CHITS.map(([x, y, r], i) => (
              <g key={i} transform={`rotate(${r} ${x + 3.5} ${y + 4.5})`}>
                <Sprite rows={CHIT} palette={CHIT_PAL} x={x} y={y} />
              </g>
            ))}
            <text x="24" y="46" className="scene-word scene-ring">
              RING
            </text>
            <text x="124" y="40" className="scene-word scene-ping">
              +9
            </text>
          </>
        ) : (
          [0, 1, 2, 3, 4].map((i) => <Sprite key={i} rows={CHIT} palette={CHIT_PAL} x={50} y={49 - i * 1.2} />)
        )}
        <Sprite rows={SMARTPHONE} palette={{ d: "#2a2a2a", b: "var(--px-shirt)", w: "#cfe0ff" }} x={122} y={44} />
        {!chaos && <rect x="125" y="40" width="3" height="3" fill="var(--px-green)" />}
      </g>
    </svg>
  );
}
