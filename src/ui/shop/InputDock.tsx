"use client";

import { useState } from "react";
import type { Desk } from "../useDesk";
import { Px } from "../pixel/Sprite";

/**
 * Stand-in for the phone line on the full shop screen: a mic and an optional
 * text field. Kept small and at the bottom; the order is the focus.
 */
export function InputDock({ desk }: { desk: Desk }) {
  const [typing, setTyping] = useState(false);
  if (desk.demoState === "playing") return null;
  return (
    <div className="input-dock">
      <button type="button" className="dock-mic" data-on={desk.listening} aria-pressed={desk.listening} onClick={() => void desk.toggleMic()}>
        <Px name={desk.listening ? "stop" : "mic"} size={12} />
        <span>{desk.listening ? "Listening" : "Mic"}</span>
      </button>
      <div className="dock-speaker" role="radiogroup" aria-label="Who is speaking">
        {(["buyer", "seller"] as const).map((s) => (
          <button key={s} type="button" role="radio" aria-checked={desk.speaker === s} data-active={desk.speaker === s} onClick={() => desk.setSpeaker(s)}>
            {s === "buyer" ? "Caller" : "Me"}
          </button>
        ))}
      </div>
      {typing ? (
        <form
          className="dock-type"
          onSubmit={(e) => {
            e.preventDefault();
            void desk.sendTyped();
          }}
        >
          <input autoFocus value={desk.typed} onChange={(e) => desk.setTyped(e.target.value)} placeholder="Type what was said" aria-label="Line to send" />
        </form>
      ) : (
        <button type="button" className="dock-key" onClick={() => setTyping(true)} aria-label="Type a line">
          <Px name="keys" size={12} />
        </button>
      )}
    </div>
  );
}
