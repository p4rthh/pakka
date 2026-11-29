"use client";

import { useEffect, useRef, useState } from "react";
import type { Desk } from "../useDesk";

/** Call clock: runs while audio flows, resets with each new call. */
export function useCallClock(running: boolean, callId?: string) {
  const [secs, setSecs] = useState(0);
  const base = useRef(0);
  useEffect(() => {
    setSecs(0);
    base.current = 0;
  }, [callId]);
  useEffect(() => {
    if (!running) return;
    const t0 = Date.now() - base.current * 1000;
    const id = setInterval(() => {
      base.current = Math.floor((Date.now() - t0) / 1000);
      setSecs(base.current);
    }, 250);
    return () => clearInterval(id);
  }, [running]);
  return `${String(Math.floor(secs / 60)).padStart(2, "0")}:${String(secs % 60).padStart(2, "0")}`;
}

function initials(name: string) {
  const parts = name.replace(/^(mrs?|ms|dr)\.?\s+/i, "").split(/\s+/).filter(Boolean);
  return (parts[0]?.[0] ?? "?").toUpperCase() + (parts[1]?.[0] ?? "").toUpperCase();
}

export function CallHeader({ desk }: { desk: Desk }) {
  const { session, demoState, listening } = desk;
  const live = demoState === "playing" || listening;
  const clock = useCallClock(live, session?.id);
  const billed = !!session?.result;
  const name = session?.buyerName || "Unknown caller";
  const phone = session?.buyerPhone;

  return (
    <header className="caller" data-live={live}>
      <span className="caller-avatar" aria-hidden="true">
        {initials(name)}
        {live && <span className="caller-ring" />}
      </span>
      <div className="caller-id">
        <span className="caller-name">{name}</span>
        <span className="caller-meta">
          {phone ? `+91 ${phone.slice(0, 5)} ${phone.slice(5)}` : "No number"}
          <span className="caller-sep">·</span>
          {session?.state.buyerType === "wholesaler" ? "Kirana order" : "Household order"}
        </span>
      </div>
      <div className="caller-clock" data-live={live}>
        <span className="caller-state">
          {live && <span className="live-dot" />}
          {billed ? "Billed" : live ? "On call" : demoState === "finished" ? "Call ended" : "On hold"}
        </span>
        <span className="caller-time">{clock}</span>
      </div>
    </header>
  );
}
