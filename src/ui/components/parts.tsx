"use client";

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";

const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

/** Segmented control with a sliding indicator (transform only). */
export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
  role = "tablist",
  size = "md",
  testId,
}: {
  value: T;
  options: Array<{ value: T; label: ReactNode; testId?: string; title?: string }>;
  onChange: (v: T) => void;
  label: string;
  role?: "tablist" | "radiogroup";
  size?: "sm" | "md";
  testId?: string;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const [ind, setInd] = useState<{ x: number; w: number } | null>(null);
  useIsoLayoutEffect(() => {
    const el = wrap.current?.querySelector<HTMLButtonElement>(`[data-value="${CSS.escape(value)}"]`);
    if (!el) return;
    const measure = () => setInd({ x: el.offsetLeft, w: el.offsetWidth });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [value, options.length]);
  const itemRole = role === "tablist" ? "tab" : "radio";
  return (
    <div className={`seg seg-${size}`} role={role} aria-label={label} ref={wrap} data-testid={testId}>
      {ind && (
        <span
          className="seg-ind"
          aria-hidden="true"
          style={{ width: ind.w, transform: `translateX(${ind.x}px)` }}
        />
      )}
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role={itemRole}
          data-value={o.value}
          data-testid={o.testId}
          title={o.title}
          aria-selected={itemRole === "tab" ? value === o.value : undefined}
          aria-checked={itemRole === "radio" ? value === o.value : undefined}
          className="seg-item"
          data-active={value === o.value}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

const reduceMotion = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Counts up to a number when it changes. The final text is exact once settled. */
export function Ticker({
  value,
  format,
  duration = 700,
  startAt,
  ...rest
}: { value: number; format: (n: number) => string; duration?: number; startAt?: number } & React.HTMLAttributes<HTMLSpanElement>) {
  const [shown, setShown] = useState(startAt ?? value);
  const from = useRef(startAt ?? value);
  useEffect(() => {
    const start = from.current;
    from.current = value;
    if (reduceMotion() || start === value) {
      setShown(value);
      return;
    }
    let raf = 0;
    const t0 = performance.now();
    const step = (t: number) => {
      const p = Math.min(1, (t - t0) / duration);
      const e = 1 - Math.pow(1 - p, 4);
      setShown(p < 1 ? Math.round(start + (value - start) * e) : value);
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(raf);
      setShown(value);
    };
  }, [value, duration]);
  return <span {...rest}>{format(shown)}</span>;
}

/** Small inline icons, 16px grid, 1.6 stroke. */
export function Icon({ name, size = 16 }: { name: IconName; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {ICONS[name]}
    </svg>
  );
}

type IconName = keyof typeof ICONS;

const ICONS = {
  play: <path d="M5 3.5v9l7.5-4.5z" fill="currentColor" stroke="none" />,
  stop: <rect x="4" y="4" width="8" height="8" rx="1.5" fill="currentColor" stroke="none" />,
  mic: (
    <>
      <rect x="5.5" y="1.75" width="5" height="8.5" rx="2.5" />
      <path d="M3 7.75a5 5 0 0 0 10 0M8 12.75v1.75" />
    </>
  ),
  keyboard: (
    <>
      <rect x="1.75" y="3.75" width="12.5" height="8.5" rx="2" />
      <path d="M4.5 6.5h.01M7 6.5h.01M9.5 6.5h.01M12 6.5h.01M5 9.5h6" />
    </>
  ),
  wave: <path d="M2 8h1.5M5 5v6M8 3v10M11 5.5v5M14 8h-.5" />,
  send: <path d="M2.5 8h10M8.5 4l4 4-4 4" />,
  plus: <path d="M8 3v10M3 8h10" />,
  check: <path d="M3.5 8.5l3 3 6-7" />,
  x: <path d="M4.5 4.5l7 7M11.5 4.5l-7 7" />,
  question: <path d="M6.25 6a1.9 1.9 0 1 1 2.6 1.75c-.55.25-.85.7-.85 1.25v.5M8 12h.01" />,
  arrowUpRight: <path d="M5 11 11 5M6 5h5v5" />,
  arrow: <path d="M3 8h9.5M9 4.5 12.5 8 9 11.5" />,
  speaker: <path d="M2.5 6v4h2.5l3.5 3V3L5 6zM11 5.5a3.5 3.5 0 0 1 0 5" />,
  bolt: <path d="M8.75 1.75 3.5 9h4l-.75 5.25L12.5 7h-4z" />,
  whatsapp: (
    <>
      <path d="M2.5 13.5l.9-2.7A5.75 5.75 0 1 1 5.6 12.9z" />
      <path d="M6 6.2c0 2 1.8 3.8 3.8 3.8l.9-.9-1.2-.7-.6.5a3 3 0 0 1-1.8-1.8l.5-.6-.7-1.2z" fill="currentColor" stroke="none" />
    </>
  ),
  box: <path d="M2.5 5 8 2.25 13.5 5v6L8 13.75 2.5 11zM2.5 5 8 7.75 13.5 5M8 7.75v6" />,
  receipt: <path d="M3.5 1.75h9v12.5l-1.5-1-1.5 1-1.5-1-1.5 1-1.5-1-1.5 1zM6 5h4M6 7.5h4M6 10h2" />,
  copy: (
    <>
      <rect x="5.25" y="5.25" width="8.5" height="8.5" rx="1.75" />
      <path d="M10.75 5.25V3.5a1.25 1.25 0 0 0-1.25-1.25h-6A1.25 1.25 0 0 0 2.25 3.5v6a1.25 1.25 0 0 0 1.25 1.25h1.75" />
    </>
  ),
  chevron: <path d="M4.5 6.25 8 9.75l3.5-3.5" />,
  external: <path d="M9.5 2.5h4v4M13.5 2.5 7.5 8.5M11.5 9.5v3a1 1 0 0 1-1 1h-7a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1h3" />,
} as const;
