// The Pakka mark, in pixels: two voice bars step into a tick.
// Kaccha: the tick is broken (every other pixel missing). Pakka: it is solid.

import { Sprite, type Palette } from "../pixel/Sprite";

const MARK = [
  "....ww........",
  "....ww.......p",
  "....ww......qp",
  ".ww.ww.....pq.",
  ".ww.ww.p..qp..",
  ".ww.ww.qp.p...",
  ".ww.ww..pq....",
  "....ww........",
  "....ww........",
];

export function LogoMark({ size = 28, sealed = false }: { size?: number; sealed?: boolean }) {
  const palette: Palette = sealed
    ? { w: "var(--ink)", p: "var(--pakka-b)", q: "var(--pakka-a)" }
    : { w: "var(--ink)", p: "var(--ink-3)" };
  return (
    <svg
      className="logo-mark"
      data-sealed={sealed}
      width={size}
      height={(size * 9) / 14}
      viewBox="0 0 14 9"
      shapeRendering="crispEdges"
      aria-hidden="true"
    >
      <Sprite rows={MARK} palette={palette} />
    </svg>
  );
}

/** PAK in white, KA in the pakka gradient: kaccha becoming pakka. */
export function WordText({ className }: { className?: string }) {
  return (
    <span className={`word ${className ?? ""}`} aria-label="Pakka">
      <span className="word-a" aria-hidden="true">
        PAK
      </span>
      <span className="word-b" aria-hidden="true">
        KA
      </span>
    </span>
  );
}

export function Wordmark({ sealed }: { sealed: boolean }) {
  return (
    <span className="wordmark">
      <LogoMark sealed={sealed} />
      <WordText />
    </span>
  );
}
