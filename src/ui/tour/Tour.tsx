"use client";

// First-visit guided tour: a spotlight on one real control at a time and a
// small coach card beside it. It never blocks the page (every click goes
// through to the app underneath), never changes what a call does, and opens on
// its own only once per browser; the Tour button in the top bar replays it.

import { useCallback, useEffect, useRef, useState } from "react";
import { centreCard, markSeen, placeCard, shouldAutoStart, visiblePart, type Rect, type TourId } from "./logic";
import type { TourStep } from "./steps";
import "./tour.css";

const PAD = 6;
const AUTO_START_DELAY = 700;

function localStore(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export type TourState = ReturnType<typeof useTour>;

export function useTour(id: TourId, steps: TourStep[]) {
  const [index, setIndex] = useState<number | null>(null);
  const start = useCallback(() => setIndex(0), []);
  const close = useCallback(() => {
    markSeen(localStore(), id);
    setIndex(null);
  }, [id]);

  // First visit only, and only once the intro has lifted away.
  useEffect(() => {
    const store = localStore();
    if (!shouldAutoStart(store, id)) return;
    const html = document.documentElement;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const open = () => {
      timer ??= setTimeout(() => {
        markSeen(store, id);
        setIndex((i) => i ?? 0);
      }, AUTO_START_DELAY);
    };
    if (html.classList.contains("intro-seen")) {
      open();
      return () => clearTimeout(timer);
    }
    const mo = new MutationObserver(() => {
      if (!html.classList.contains("intro-seen")) return;
      mo.disconnect();
      open();
    });
    mo.observe(html, { attributes: true, attributeFilter: ["class"] });
    return () => {
      mo.disconnect();
      clearTimeout(timer);
    };
  }, [id]);

  return { id, steps, index, setIndex, start, close };
}

export function TourButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" className="tour-btn" onClick={onClick} aria-label="Replay the guided tour">
      Tour
    </button>
  );
}

export function Tour({ tour }: { tour: TourState }) {
  if (tour.index === null) return null;
  return <TourOverlay tour={tour} index={tour.index} />;
}

/** First match of any selector that is actually rendered (not hidden). */
function findTarget(selectors: string[] | undefined): HTMLElement | null {
  for (const sel of selectors ?? []) {
    for (const el of document.querySelectorAll<HTMLElement>(sel)) {
      if (el.getClientRects().length > 0) return el;
    }
  }
  return null;
}

const isTyping = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT");

function TourOverlay({ tour, index }: { tour: TourState; index: number }) {
  const { steps, setIndex, close } = tour;
  const step = steps[index];
  const last = index === steps.length - 1;
  const holeRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  const [found, setFound] = useState(true);
  const [canAct, setCanAct] = useState(false);
  const [acted, setActed] = useState(false);
  const [glide, setGlide] = useState(false);

  const go = useCallback(
    (to: number) => {
      if (to < 0) return;
      if (to >= steps.length) close();
      else setIndex(to);
    },
    [steps.length, setIndex, close],
  );

  // Hand focus to the card, and give it back to the page when the tour ends.
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    nextRef.current?.focus({ preventScroll: true });
    return () => {
      // Only if focus went down with the card; never pull it off a control the visitor moved to.
      const now = document.activeElement;
      if (before?.isConnected && (!now || now === document.body)) before.focus({ preventScroll: true });
    };
  }, []);

  // Esc skips, arrows step; typing into the app's own fields is left alone.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey || isTyping(e.target)) return;
      if (e.key === "Escape") close();
      else if (e.key === "ArrowRight") go(index + 1);
      else if (e.key === "ArrowLeft") go(index - 1);
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [close, go, index]);

  // Slide the spotlight to the new target, then let it track without lag.
  useEffect(() => {
    setActed(false);
    if (index === 0) return;
    setGlide(true);
    const t = setTimeout(() => setGlide(false), 420);
    return () => clearTimeout(t);
  }, [index]);

  // Each frame: find the target, keep the spotlight and the card on it, and
  // move on once the visitor has done what the step asks.
  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let doneBefore = step.advanceOn ? !!document.querySelector(step.advanceOn) : false;
    let revealed = false;
    let lastFound: boolean | null = null;
    let lastAct: boolean | null = null;
    let raf = 0;

    const tick = () => {
      if (step.advanceOn) {
        const done = !!document.querySelector(step.advanceOn);
        if (done && !doneBefore) return go(index + 1);
        doneBefore = done;
      }
      const vp = { w: document.documentElement.clientWidth, h: window.innerHeight };
      const el = findTarget(step.target);
      if (el && !revealed) {
        revealed = true;
        const r = el.getBoundingClientRect();
        if (r.top < 64 || r.bottom > vp.h) el.scrollIntoView({ block: r.height < vp.h * 0.6 ? "center" : "start", behavior: reduce ? "auto" : "smooth" });
      }
      let spot: Rect | null = null;
      if (el) {
        const r = el.getBoundingClientRect();
        const seen = visiblePart({ x: r.left, y: r.top, w: r.width, h: r.height }, vp);
        if (seen) spot = { x: seen.x - PAD, y: seen.y - PAD, w: seen.w + PAD * 2, h: seen.h + PAD * 2 };
      }
      const isFound = !step.target || !!spot;
      if (isFound !== lastFound) setFound((lastFound = isFound));
      const act = !!step.action && !!document.querySelector(step.action.click);
      if (act !== lastAct) setCanAct((lastAct = act));

      const hole = holeRef.current;
      if (hole && spot) {
        hole.style.transform = `translate(${spot.x}px, ${spot.y}px)`;
        hole.style.width = `${spot.w}px`;
        hole.style.height = `${spot.h}px`;
      }
      const card = cardRef.current;
      if (card) {
        const size = { w: card.offsetWidth, h: card.offsetHeight };
        const p = step.target ? placeCard(spot, size, vp) : centreCard(size, vp);
        card.style.transform = `translate(${Math.round(p.x)}px, ${Math.round(p.y)}px)`;
        card.dataset.side = p.side;
        card.dataset.placed = "true";
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [step, index, go]);

  const doAction = step.action && canAct && !acted;
  const onNext = () => {
    if (doAction && step.action) {
      const el = document.querySelector<HTMLElement>(step.action.click);
      setActed(true);
      el?.click();
      // The step moves on by itself when the call starts.
      if (step.advanceOn) return;
    }
    go(index + 1);
  };

  const spotlit = !!step.target && found;
  return (
    <div className="tour" data-glide={glide} data-mode={!step.target ? "intro" : spotlit ? "spot" : "wait"}>
      {!step.target && <div className="tour-veil" />}
      <div ref={holeRef} className="tour-hole" hidden={!spotlit} />
      <div
        ref={cardRef}
        className="tour-card"
        role="dialog"
        aria-modal="false"
        aria-labelledby="tour-title"
        aria-describedby="tour-body"
      >
        <div className="tour-head">
          <span className="tour-count" aria-label={`Step ${index + 1} of ${steps.length}`}>
            {String(index + 1).padStart(2, "0")}
            <span className="tour-of">/{String(steps.length).padStart(2, "0")}</span>
          </span>
          <button type="button" className="link-btn tour-skip" onClick={close}>
            Skip tour
          </button>
        </div>
        <div aria-live="polite">
          <p className="tour-title" id="tour-title">
            {step.title}
          </p>
          <p className="tour-body" id="tour-body">
            {step.body}
          </p>
          {!found && step.wait && (
            <p className="tour-wait">
              <span className="idle-dot" aria-hidden="true" /> {step.wait}
            </p>
          )}
        </div>
        <div className="tour-nav">
          <span className="tour-keys" aria-hidden="true">
            ← → · Esc
          </span>
          <button type="button" className="pill pill-ghost tour-back" onClick={() => go(index - 1)} disabled={index === 0}>
            Back
          </button>
          <button type="button" ref={nextRef} className="pill pill-white tour-next" onClick={onNext} data-testid="tour-next">
            {doAction && step.action ? step.action.label : last ? "Done" : "Next"}
          </button>
        </div>
      </div>
    </div>
  );
}
