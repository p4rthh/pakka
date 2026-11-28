// The Pakka mark: two voice bars whose last stroke becomes a tick.
// What is said (kaccha) resolves into what is confirmed (pakka).

export function LogoMark({ size = 28, sealed = false }: { size?: number; sealed?: boolean }) {
  return (
    <svg className="logo-mark" data-sealed={sealed} width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="9" fill="var(--ink)" />
      <rect className="logo-bar" x="7" y="13" width="3" height="6" rx="1.5" fill="var(--paper)" opacity="0.55" />
      <rect className="logo-bar" x="12" y="9.5" width="3" height="13" rx="1.5" fill="var(--paper)" opacity="0.8" />
      <path
        className="logo-tick"
        d="M17.5 16.5 L20.5 19.5 L26 12"
        fill="none"
        stroke="var(--pakka-bright)"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
        pathLength={1}
      />
    </svg>
  );
}

export function Wordmark({ sealed }: { sealed: boolean }) {
  return (
    <span className="wordmark">
      <LogoMark sealed={sealed} />
      <span className="wordmark-text">Pakka</span>
    </span>
  );
}
