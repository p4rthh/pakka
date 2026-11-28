"use client";

// A five-second pixel-art intro that doubles as the loader: it is rendered on
// the server and runs on CSS alone, so it plays while the app hydrates.
//
// Beats (choreographed in intro.css):
//   0.0s  the shop fades up; the shopkeeper rises behind the counter (lead)
//   0.5s  the phone starts ringing; walk-in customers crowd in; online orders ping
//   0.9s  order chits fly in from every side, overlapping; sweat, a box falls,
//         stock he cannot track blinks "?"; the order count races up
//   2.6s  crescendo: the whole shop shakes
//   3.2s  resolve: everything freezes, chits snap into one neat stack and the
//         PAKKA stamp slams down; the shopkeeper smiles
//   3.6s  brand: the wordmark rises; 4.6s the intro lifts away into the app
// Click, tap or any key skips. Shown once per session. Reduced motion: a short fade.

import { useCallback, useEffect, useState } from "react";
import { Sprite } from "../pixel/Sprite";
import { WordText } from "../components/Logo";
import { CHIT, CUSTOMER, KEEPER_CALM, KEEPER_PALETTE, KEEPER_STRESSED, LANDLINE, QUESTION, SMARTPHONE, SWEAT } from "./sprites";
import "./intro.css";

const KEY = "pakka-intro";
const TOTAL_MS = 5000;

const SHELVES = [16, 31, 46];
// [shelf, x, w, h, colour, unknown?]
const BOXES: Array<[number, number, number, number, string, boolean?]> = [
  [0, 20, 9, 7, "var(--px-box-a)"],
  [0, 31, 6, 9, "var(--px-box-c)", true],
  [0, 39, 10, 6, "var(--px-box-b)"],
  [0, 104, 8, 8, "var(--px-box-a)"],
  [0, 114, 11, 6, "var(--px-box-b)", true],
  [0, 127, 7, 9, "var(--px-box-c)"],
  [1, 18, 7, 8, "var(--px-box-b)"],
  [1, 27, 12, 6, "var(--px-box-a)", true],
  [1, 108, 9, 7, "var(--px-box-c)"],
  [1, 119, 6, 10, "var(--px-box-a)"],
  [1, 127, 9, 6, "var(--px-box-b)", true],
  [2, 22, 10, 7, "var(--px-box-c)"],
  [2, 34, 7, 9, "var(--px-box-a)"],
  [2, 110, 12, 6, "var(--px-box-b)"],
  [2, 124, 8, 8, "var(--px-box-c)", true],
];

// Chits: chaos pose (x, y, rotation), entry offset, entry time (ms). Non-uniform on purpose.
const CHITS: Array<{ x: number; y: number; r: number; fx: number; fy: number; t: number }> = [
  { x: 52, y: 20, r: -18, fx: -80, fy: -30, t: 900 },
  { x: 98, y: 16, r: 14, fx: 90, fy: -40, t: 1020 },
  { x: 42, y: 38, r: 22, fx: -70, fy: 20, t: 1230 },
  { x: 106, y: 36, r: -26, fx: 80, fy: 10, t: 1380 },
  { x: 62, y: 6, r: 8, fx: -20, fy: -60, t: 1600 },
  { x: 88, y: 4, r: -12, fx: 30, fy: -60, t: 1760 },
  { x: 114, y: 50, r: 30, fx: 70, fy: 50, t: 1990 },
  { x: 46, y: 50, r: -30, fx: -70, fy: 50, t: 2150 },
  { x: 76, y: 12, r: 40, fx: 0, fy: -70, t: 2300 },
];

const CUSTOMERS: Array<{ x: number; y: number; c: string; h: string; from: number; t: number }> = [
  { x: 2, y: 46, c: "#e86f8a", h: "#2b1d16", from: -30, t: 700 },
  { x: 11, y: 50, c: "#59c3a0", h: "#4a2e1c", from: -30, t: 880 },
  { x: 141, y: 47, c: "#f0b44c", h: "#1b1b1b", from: 30, t: 1100 },
  { x: 150, y: 51, c: "#9b7cf0", h: "#3a2416", from: 30, t: 1300 },
];

const PINGS = [1000, 1420, 1700, 2050, 2380];
const COUNTS = ["03", "09", "17", "28", "41", "56"];

export function Intro() {
  const [done, setDone] = useState(false);
  const [leaving, setLeaving] = useState(false);

  const finish = useCallback(() => {
    try {
      sessionStorage.setItem(KEY, "seen");
    } catch {
      /* storage blocked: the intro simply plays again next time */
    }
    document.documentElement.classList.add("intro-seen");
    setDone(true);
  }, []);

  const skip = useCallback(() => {
    setLeaving(true);
    setTimeout(finish, 220);
  }, [finish]);

  useEffect(() => {
    let seen = false;
    try {
      seen = sessionStorage.getItem(KEY) === "seen";
    } catch {
      /* ignore */
    }
    if (seen) {
      setDone(true);
      return;
    }
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const t = setTimeout(finish, reduce ? 1400 : TOTAL_MS);
    const onKey = () => skip();
    window.addEventListener("keydown", onKey);
    return () => {
      clearTimeout(t);
      window.removeEventListener("keydown", onKey);
    };
  }, [finish, skip]);

  if (done) return null;

  return (
    <div className="intro" data-leaving={leaving} onClick={skip} role="presentation">
      <svg className="intro-scene" viewBox="0 0 160 90" preserveAspectRatio="xMidYMid meet" shapeRendering="crispEdges" aria-hidden="true">
        <g className="scene">
          {/* Back wall and shelves */}
          <rect className="i-fade" x="0" y="0" width="160" height="90" fill="var(--bg-2)" />
          {SHELVES.map((y, i) => (
            <g key={i} className="i-fade">
              <rect x="14" y={y} width="34" height="2" fill="var(--px-wood)" />
              <rect x="100" y={y} width="44" height="2" fill="var(--px-wood)" />
            </g>
          ))}
          {BOXES.map(([s, x, w, h, c, unknown], i) => (
            <g key={i} className={i === 9 ? "i-fade box-fall" : "i-fade"}>
              <rect x={x} y={SHELVES[s] - h} width={w} height={h} fill={c} />
              <rect x={x} y={SHELVES[s] - h} width={w} height="1" fill="rgba(255,255,255,0.25)" />
              {unknown && <Sprite className="q-blink" rows={QUESTION} palette={{ q: "var(--px-red)" }} x={x + Math.floor(w / 2) - 2} y={SHELVES[s] - h - 8} />}
            </g>
          ))}

          {/* Customers crowding in */}
          {CUSTOMERS.map((p, i) => (
            <g key={i} className="cust" style={{ "--from": `${p.from}px`, "--t": `${p.t}ms` } as React.CSSProperties}>
              <Sprite rows={CUSTOMER} palette={{ h: p.h, s: "var(--px-skin)", e: "#151515", c: p.c }} x={p.x} y={p.y} />
              <text className="bang" x={p.x + 3} y={p.y - 2} style={{ "--t": `${p.t + 260}ms` } as React.CSSProperties}>
                !
              </text>
            </g>
          ))}

          {/* The shopkeeper */}
          <g className="keeper">
            <g className="keeper-stressed">
              <Sprite rows={KEEPER_STRESSED} palette={KEEPER_PALETTE} x={72} y={37} />
            </g>
            <g className="keeper-calm">
              <Sprite rows={KEEPER_CALM} palette={KEEPER_PALETTE} x={72} y={37} />
            </g>
            <g className="sweat sweat-a">
              <Sprite rows={SWEAT} palette={{ s: "var(--px-sweat)" }} x={69} y={40} />
            </g>
            <g className="sweat sweat-b">
              <Sprite rows={SWEAT} palette={{ s: "var(--px-sweat)" }} x={89} y={43} />
            </g>
            <g className="stress">
              <rect x="76" y="31" width="1" height="2" fill="var(--px-red)" />
              <rect x="77" y="30" width="1" height="1" fill="var(--px-red)" />
              <rect x="80" y="29" width="1" height="3" fill="var(--px-red)" />
              <rect x="83" y="30" width="1" height="1" fill="var(--px-red)" />
              <rect x="84" y="31" width="1" height="2" fill="var(--px-red)" />
            </g>
          </g>

          {/* Counter */}
          <g className="i-fade">
            <rect x="18" y="58" width="124" height="32" fill="var(--px-wood-dark)" />
            <rect x="18" y="58" width="124" height="2" fill="var(--px-wood)" />
            <rect x="18" y="66" width="124" height="1" fill="rgba(0,0,0,0.25)" />
          </g>

          {/* Landline ringing off the hook */}
          <g className="phone-ring">
            <Sprite rows={LANDLINE} palette={{ k: "var(--px-red)", w: "#ffd6d6" }} x={28} y={50} />
          </g>
          {[600, 1250, 1950].map((t, i) => (
            <text key={t} className="ring-word" x={22 + i * 7} y={46 - i * 4} style={{ "--t": `${t}ms` } as React.CSSProperties}>
              RING
            </text>
          ))}

          {/* Online orders */}
          <g className="mobile">
            <Sprite rows={SMARTPHONE} palette={{ d: "#2a2a2a", b: "var(--px-shirt)", w: "#cfe0ff" }} x={122} y={60 - 14} />
          </g>
          {PINGS.map((t, i) => (
            <text key={t} className="ping" x={124 + (i % 2) * 6} y={42 - i * 3} style={{ "--t": `${t}ms` } as React.CSSProperties}>
              +1
            </text>
          ))}

          {/* Order chits flying in, then snapping into one neat stack */}
          {CHITS.map((c, i) => (
            <g key={i} transform={`translate(${c.x} ${c.y})`}>
              <g className="chit-snap" style={{ "--sx": `${50 - c.x}px`, "--sy": `${48 - i * 1.2 - c.y}px` } as React.CSSProperties}>
                <g className="chit-fly" style={{ "--fx": `${c.fx}px`, "--fy": `${c.fy}px`, "--r": `${c.r}deg`, "--t": `${c.t}ms` } as React.CSSProperties}>
                  <Sprite rows={CHIT} palette={{ p: "var(--px-paper)", L: "var(--px-paper-line)" }} />
                </g>
              </g>
            </g>
          ))}
        </g>
      </svg>

      <div className="intro-hud" aria-hidden="true">
        <span className="hud-label">Orders</span>
        <span className="hud-count">
          {COUNTS.map((n, i) => (
            <span key={n} style={{ "--i": i } as React.CSSProperties}>
              {n}
            </span>
          ))}
        </span>
      </div>

      <div className="intro-stamp" aria-hidden="true">
        <span>Pakka</span>
      </div>

      <div className="intro-brand">
        <span className="intro-mask">
          <WordText className="intro-word" />
        </span>
        <p className="intro-tag">Phone calls in. Pakka bills out.</p>
      </div>

      <button type="button" className="intro-skip" onClick={skip}>
        Skip
      </button>
    </div>
  );
}
