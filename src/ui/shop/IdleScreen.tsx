"use client";

import Link from "next/link";
import type { Desk } from "../useDesk";
import { WordText } from "../components/Logo";
import { Px } from "../pixel/Sprite";
import { MorphPoster } from "../intro/MorphPoster";
import type { ShopVariant } from "./ShopScreen";

/**
 * Between calls: an Orbit-style poster. The giant wordmark sits behind a big
 * pixel shopkeeper; two corner captions; one clear way to start a call.
 */
export function IdleScreen({ desk, variant }: { desk: Desk; variant: ShopVariant }) {
  return (
    <div className="idle">
      <div className="poster">
        <span className="poster-mask">
          <WordText className="poster-word" />
        </span>
        <MorphPoster className="poster-keeper" />
      </div>

      <p className="idle-status">
        <span className="idle-dot" /> Waiting for a call
      </p>

      {variant === "full" && (
        <div className="idle-actions">
          <button
            type="button"
            className="pill pill-white"
            onClick={() => {
              desk.setMode("live");
              void desk.toggleMic();
            }}
          >
            <Px name="mic" size={14} /> Answer with mic
          </button>
          <div className="idle-demos" aria-label="Play a demo call">
            {desk.scripts.map((s) => (
              <button key={s.id} type="button" className="pill pill-ghost" onClick={() => void desk.playDemo(s.id)} title={s.summary}>
                <Px name="play" size={10} /> Demo {s.id.toUpperCase()} <small>{s.buyerName}</small>
              </button>
            ))}
          </div>
        </div>
      )}

      {variant === "full" && (
        <>
          <p className="corner corner-l">
            Every phone order,
            <br />
            kaccha until confirmed.
          </p>
          <p className="corner corner-r">
            One tap.
            <br />
            <Link href="/behind">See behind the call →</Link>
          </p>
        </>
      )}
    </div>
  );
}
