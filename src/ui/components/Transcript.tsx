"use client";

import { useEffect, useRef } from "react";
import type { Desk } from "../useDesk";

const ACTION_LABEL: Record<string, string> = {
  browse: "stock card",
  ask: "asked",
  confirm: "wants",
  reject: "dropped",
  set_qty: "qty changed",
  accept_focus: "accepted",
  reject_focus: "dropped",
  set_focus_qty: "qty",
  suggest: "offered",
  unknown_product: "not stocked",
  readback: "read-back",
  agree: "agreed",
};

export function Transcript({ desk }: { desk: Desk }) {
  const { session, interim } = desk;
  const state = session?.state;
  const transcript = state?.transcript ?? [];
  const scroller = useRef<HTMLDivElement>(null);
  const stick = useRef(true);

  // Follow the conversation, unless the shopkeeper has scrolled up to read.
  // The jump is instant on purpose: each new line already rises in.
  useEffect(() => {
    const el = scroller.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [transcript.length, interim?.text, session?.id]);

  return (
    <div className="transcript" data-testid="transcript">
      <div className="transcript-head">
        <span className="label">Transcript</span>
        {session && (
          <span className="meta">
            {session.shopName} · {session.mode === "rules" ? "rule-based" : "auto"} extraction
          </span>
        )}
      </div>
      <div
        className="transcript-scroll"
        ref={scroller}
        onScroll={(e) => {
          const el = e.currentTarget;
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
        }}
      >
        {!transcript.length && !interim && (
          <div className="empty">
            <p>No call yet.</p>
            <p className="hint">Play a demo call, speak into the mic, or type a line. Every line lands here as it is heard.</p>
          </div>
        )}
        <ol className="lines">
          {transcript.map((l) => (
            <li key={`${session?.id}-${l.index}`} className="line" data-speaker={l.speaker} data-ignored={!!l.ignored}>
              <span className="line-who">{l.speaker === "seller" ? "Seller" : "Buyer"}</span>
              <p className="bubble">
                {l.text}
                {l.lowConfidence && <span className="low"> low confidence{l.ignored ? ", ignored" : ""}</span>}
              </p>
              {l.actions.length > 0 && (
                <span className="line-actions">
                  {l.actions.map((a, i) => (
                    <span key={i} className="act" title={a.type}>
                      {ACTION_LABEL[a.type] ?? a.type.replace(/_/g, " ")}
                    </span>
                  ))}
                  <span className="act-src">{l.extractor}</span>
                </span>
              )}
            </li>
          ))}
          {interim && (
            <li className="line line-interim" data-speaker={interim.speaker} aria-live="polite">
              <span className="line-who">{interim.speaker === "seller" ? "Seller" : "Buyer"}</span>
              <p className="bubble">
                {interim.text}
                <span className="caret" aria-hidden="true" />
              </p>
            </li>
          )}
        </ol>
        {state && state.warnings.length > 0 && (
          <ul className="warnings">
            {state.warnings.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
