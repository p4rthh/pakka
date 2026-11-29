"use client";

// Shared frame for both views: brand, view switch, tour replay and the error toast.

import Link from "next/link";
import { useEffect } from "react";
import type { Desk } from "./useDesk";
import { Wordmark } from "./components/Logo";
import { Px } from "./pixel/Sprite";
import { TourButton } from "./tour/Tour";

export function ViewSwitch({ current }: { current: "shop" | "behind" }) {
  return (
    <nav className="switch" aria-label="View">
      <Link href="/" data-active={current === "shop"} aria-current={current === "shop" ? "page" : undefined}>
        Shop<span className="hide-sm"> screen</span>
      </Link>
      <Link href="/behind" data-active={current === "behind"} aria-current={current === "behind" ? "page" : undefined}>
        Behind<span className="hide-sm"> the call</span>
      </Link>
    </nav>
  );
}

export function TopBar({ desk, current, onTour }: { desk: Desk; current: "shop" | "behind"; onTour: () => void }) {
  return (
    <header className="top">
      <Wordmark sealed={!!desk.session?.result} />
      <div className="top-end">
        <ViewSwitch current={current} />
        <TourButton onClick={onTour} />
      </div>
    </header>
  );
}

export function Toast({ desk }: { desk: Desk }) {
  const { message, setMessage } = desk;
  useEffect(() => {
    if (!message) return;
    const t = setTimeout(() => setMessage(null), 6000);
    return () => clearTimeout(t);
  }, [message, setMessage]);
  return (
    <div className="toast-region" aria-live="assertive">
      {message && (
        <button type="button" className="toast" onClick={() => setMessage(null)}>
          {message}
          <Px name="x" size={10} />
        </button>
      )}
    </div>
  );
}
