// Pixel art drawn in code. A sprite is a list of rows; each character picks a
// colour from the palette ("." is transparent). Horizontal runs of the same
// colour merge into one <rect>, so a sprite stays a handful of DOM nodes.

import type { SVGProps } from "react";

export type Palette = Record<string, string>;

export function spriteRects(rows: string[], palette: Palette) {
  const rects: Array<{ x: number; y: number; w: number; fill: string }> = [];
  rows.forEach((row, y) => {
    let x = 0;
    while (x < row.length) {
      const ch = row[x];
      if (ch === "." || ch === " " || !palette[ch]) {
        x++;
        continue;
      }
      let w = 1;
      while (row[x + w] === ch) w++;
      rects.push({ x, y, w, fill: palette[ch] });
      x += w;
    }
  });
  return rects;
}

/** A sprite as an SVG <g>, placed at (x, y) in the parent's pixel grid. */
export function Sprite({
  rows,
  palette,
  x = 0,
  y = 0,
  ...rest
}: { rows: string[]; palette: Palette; x?: number; y?: number } & SVGProps<SVGGElement>) {
  return (
    <g transform={`translate(${x} ${y})`} {...rest}>
      {spriteRects(rows, palette).map((r, i) => (
        <rect key={i} x={r.x} y={r.y} width={r.w} height={1} fill={r.fill} />
      ))}
    </g>
  );
}

/** A standalone pixel icon: crisp at any size. */
export function PixelIcon({ rows, palette, size = 16, className }: { rows: string[]; palette: Palette; size?: number; className?: string }) {
  const w = Math.max(...rows.map((r) => r.length));
  const h = rows.length;
  return (
    <svg className={`px-icon ${className ?? ""}`} width={size} height={(size * h) / w} viewBox={`0 0 ${w} ${h}`} shapeRendering="crispEdges" aria-hidden="true">
      <Sprite rows={rows} palette={palette} />
    </svg>
  );
}

const C = { c: "currentColor" };

/** Pixel icon set: 9×9 grids, drawn in currentColor. */
export const PX = {
  mic: ["...ccc...", "..ccccc..", "..ccccc..", "..ccccc..", "c.ccccc.c", "c..ccc..c", ".c.....c.", "..ccccc..", "....c...."],
  phone: [".cc......", "cccc.....", "ccc......", ".cc......", "..cc.....", "...cc.cc.", "....ccccc", ".....cccc", "......cc."],
  check: [".........", "........c", ".......cc", "......cc.", "c....cc..", "cc..cc...", ".cccc....", "..cc.....", "........."],
  play: ["cc.......", "cccc.....", "cccccc...", "cccccccc.", "ccccccccc", "cccccccc.", "cccccc...", "cccc.....", "cc......."],
  stop: [".........", ".ccccccc.", ".ccccccc.", ".ccccccc.", ".ccccccc.", ".ccccccc.", ".ccccccc.", ".ccccccc.", "........."],
  keys: ["ccccccccc", "c.......c", "c.c.c.c.c", "c.......c", "c.c.c.c.c", "c.......c", "c.ccccc.c", "c.......c", "ccccccccc"],
  arrow: [".........", "....c....", ".....c...", "......c..", "ccccccccc", "......c..", ".....c...", "....c....", "........."],
  send: ["c........", "ccc......", "c.ccc....", "c...ccc..", "c.....ccc", "c...ccc..", "c.ccc....", "ccc......", "c........"],
  x: ["c.......c", ".c.....c.", "..c...c..", "...c.c...", "....c....", "...c.c...", "..c...c..", ".c.....c.", "c.......c"],
  box: ["..ccccc..", ".c.....c.", "ccccccccc", "c...c...c", "c...c...c", "c...c...c", "c...c...c", "c...c...c", "ccccccccc"],
  bill: ["ccccccc..", "c.....c..", "c.ccc.c..", "c.....c..", "c.ccc.c..", "c.....c..", "c.cc..c..", "c.....c..", "c.c.c.c.."],
} as const;

export function Px({ name, size = 16, className }: { name: keyof typeof PX; size?: number; className?: string }) {
  return <PixelIcon rows={[...PX[name]]} palette={C} size={size} className={className} />;
}
