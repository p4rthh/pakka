"use client";

// Orbit's morph-reveal trail, Pakka's way: the poster shows the calm, pakka
// shop; moving over it paints a trail of pixel blobs that reveals the kaccha
// chaos underneath, which then heals back. Decorative, pointer-only, off for
// reduced motion. Blobs are written straight to the SVG mask each frame, so
// React never re-renders while the trail runs.

import { useEffect, useRef } from "react";
import { ShopScene } from "./ShopScene";

const VB = { x: 10, y: 0, w: 140, h: 72 };
const HEAD = 11; // blob radius in scene pixels
const FADE = 0.92;
const MAX = 60;

type Pt = { x: number; y: number; life: number; seed: number };

export function MorphPoster({ className }: { className?: string }) {
  const wrap = useRef<HTMLDivElement>(null);
  const blobs = useRef<SVGGElement>(null);
  const holes = useRef<SVGGElement>(null);

  useEffect(() => {
    const el = wrap.current;
    const g = blobs.current;
    const h = holes.current;
    if (!el || !g || !h) return;
    const fine = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!fine || reduce) return;
    el.dataset.trail = "on";

    const pts: Pt[] = [];
    let last: { x: number; y: number } | null = null;
    let raf = 0;
    let running = false;

    const toScene = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      // The SVG keeps its aspect ratio and fills the wrapper's width.
      const scale = r.width / VB.w;
      const h = VB.h * scale;
      const top = r.top + (r.height - h) / 2;
      return { x: VB.x + (e.clientX - r.left) / scale, y: VB.y + (e.clientY - top) / scale };
    };

    const draw = (t: number) => {
      let html = "";
      let holesHtml = "";
      for (let i = pts.length - 1; i >= 0; i--) {
        const p = pts[i];
        p.life *= FADE;
        if (p.life < 0.04) {
          pts.splice(i, 1);
          continue;
        }
        const wobble = Math.sin(t / 180 + p.seed) * 2;
        const r = Math.max(1, Math.round((HEAD + wobble) * Math.sqrt(p.life)));
        const c = `cx="${Math.round(p.x)}" cy="${Math.round(p.y)}" r="${r}"`;
        html += `<circle ${c} fill="#fff"/>`;
        holesHtml += `<circle ${c} fill="#000"/>`;
      }
      g.innerHTML = html;
      h.innerHTML = holesHtml;
      if (pts.length) raf = requestAnimationFrame(draw);
      else running = false;
    };

    const onMove = (e: PointerEvent) => {
      const p = toScene(e);
      if (last && Math.hypot(p.x - last.x, p.y - last.y) < 2.5) return;
      last = p;
      pts.push({ ...p, life: 1, seed: Math.random() * 6 });
      if (pts.length > MAX) pts.shift();
      if (!running) {
        running = true;
        raf = requestAnimationFrame(draw);
      }
    };
    const onLeave = () => {
      last = null;
    };

    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerleave", onLeave);
    return () => {
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerleave", onLeave);
      cancelAnimationFrame(raf);
    };
  }, []);

  return (
    <div className={`morph ${className ?? ""}`} ref={wrap}>
      <ShopScene mood="calm" className="morph-calm" mask="pakka-trail-inv">
        <defs>
          <mask id="pakka-trail-inv" maskUnits="userSpaceOnUse" x={VB.x} y={VB.y} width={VB.w} height={VB.h}>
            <rect x={VB.x} y={VB.y} width={VB.w} height={VB.h} fill="#fff" />
            <g ref={holes} />
          </mask>
        </defs>
      </ShopScene>
      <ShopScene mood="chaos" className="morph-chaos" mask="pakka-trail">
        <defs>
          <mask id="pakka-trail" maskUnits="userSpaceOnUse" x={VB.x} y={VB.y} width={VB.w} height={VB.h}>
            <rect x={VB.x} y={VB.y} width={VB.w} height={VB.h} fill="#000" />
            <g ref={blobs} />
          </mask>
        </defs>
      </ShopScene>
    </div>
  );
}
