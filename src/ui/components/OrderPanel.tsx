"use client";

import type { Candidate } from "@/engine/types";
import type { Desk } from "../useDesk";
import { Icon } from "./parts";

const STEPS = ["Call", "Kaccha", "Read-back", "Pakka"] as const;

const STATE_LABEL: Record<Candidate["state"], string> = { asked: "Kaccha", confirmed: "Pakka", rejected: "Dropped" };

function qtyLabel(c: Candidate): string {
  if (!c.qty) return "—";
  return `${c.qty.value}${c.qty.unit ? " " + c.qty.unit : ""}`;
}

function flags(c: Candidate, skuName: (id: string) => string): Array<{ text: string; tone: "warn" | "muted" | "bad" }> {
  const f: Array<{ text: string; tone: "warn" | "muted" | "bad" }> = [];
  if (c.reason) f.push({ text: `reason: ${c.reason}`, tone: "muted" });
  if (c.unavailable) f.push({ text: "out of stock", tone: "bad" });
  if (c.unknown) f.push({ text: "not in catalogue", tone: "bad" });
  if (c.needs.includes("qty")) f.push({ text: "needs quantity", tone: "warn" });
  if (c.needs.includes("sku") && c.options) f.push({ text: `which one? ${c.options.map(skuName).join(" / ")}`, tone: "warn" });
  if (c.unitAssumed) f.push({ text: "unit assumed", tone: "muted" });
  if (c.needsReview) f.push({ text: "heard unclearly: check", tone: "warn" });
  return f;
}

/** Call → Kaccha → Read-back → Pakka, with one marker that glides between steps. */
export function PhaseSteps({ at }: { at: number }) {
  return (
    <ol className="steps" aria-label="Order progress">
      <span className="steps-track" aria-hidden="true">
        <span className="steps-fill" style={{ transform: `scaleX(${at / (STEPS.length - 1)})` }} />
      </span>
      <span className="steps-marker" aria-hidden="true" style={{ transform: `translateX(${at * 100}%)` }}>
        <span />
      </span>
      {STEPS.map((label, i) => (
        <li key={label} className="step" data-done={i < at} data-current={i === at} aria-current={i === at ? "step" : undefined}>
          <span className="step-num">{String(i + 1).padStart(2, "0")}</span>
          <span className="step-label">{label}</span>
        </li>
      ))}
    </ol>
  );
}

function StateMark({ state }: { state: Candidate["state"] }) {
  return (
    <span className="mark" data-state={state} aria-hidden="true">
      <svg viewBox="0 0 20 20" width="20" height="20">
        <circle className="mark-ring" cx="10" cy="10" r="8.25" pathLength={1} />
        <path className="mark-tick" d="M6.25 10.25l2.5 2.5 5-5.5" pathLength={1} />
        <path className="mark-x" d="M7 7l6 6M13 7l-6 6" />
      </svg>
    </span>
  );
}

/** Before the first call: the three demo calls as peer cards, one click to play. */
function QuickStart({ desk }: { desk: Desk }) {
  return (
    <div className="quick">
      <p className="quick-lede">
        Start with a demo call, or speak and type on the left. Items land here <em>kaccha</em>, then turn pakka.
      </p>
      <div className="quick-grid">
        {desk.scripts.map((s, i) => (
          <button
            key={s.id}
            type="button"
            className="quick-card"
            style={{ "--i": i } as React.CSSProperties}
            onClick={() => void desk.playDemo(s.id)}
            data-testid={`quick-play-${s.id}`}
          >
            <span className="quick-top">
              <span className="quick-id">Call {s.id.toUpperCase()}</span>
              <span className="quick-tag">{s.buyerType === "wholesaler" ? "Kirana → wholesaler" : "Household → kirana"}</span>
            </span>
            <span className="quick-title">{s.title}</span>
            <span className="quick-sum">{s.summary}</span>
            <span className="quick-play">
              Play call
              <span className="btn-square" aria-hidden="true">
                <Icon name="play" size={12} />
              </span>
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

export function OrderPanel({ desk }: { desk: Desk }) {
  const { session, skuName, issues } = desk;
  const state = session?.state;
  const result = session?.result;
  const cands = state?.candidates ?? [];
  // A confirmed item still missing a quantity or a variant is not pakka yet.
  const isPakka = (c: Candidate) => c.state === "confirmed" && c.needs.length === 0;
  const pakka = cands.filter(isPakka).length;
  const pending = cands.filter((c) => c.state !== "rejected" && !isPakka(c)).length;
  const at = result ? 3 : state?.phase === "readback" || state?.phase === "agreed" ? 2 : cands.length ? 1 : 0;

  return (
    <section className="card order" data-testid="order" style={{ "--enter": 2 } as React.CSSProperties}>
      <header className="card-head">
        <div className="card-title">
          <span className="eyebrow">02</span>
          <h2>
            Order <span className="title-sub">kaccha → pakka</span>
          </h2>
        </div>
        <span className="chips">
          {result ? (
            <span className="chip" data-tone="pakka">
              <span className="chip-dot" />
              Pakka · billed
            </span>
          ) : (
            cands.length > 0 && (
              <>
                <span className="chip" data-tone="pakka">
                  {pakka} pakka
                </span>
                {pending > 0 && (
                  <span className="chip" data-tone="kaccha" data-pulse="true">
                    <span className="chip-dot" />
                    Kaccha · {pending} pending
                  </span>
                )}
              </>
            )
          )}
        </span>
      </header>

      <PhaseSteps at={at} />

      {!session && <QuickStart desk={desk} />}
      {session && !cands.length && (
        <div className="empty order-empty">
          <div className="ghost-rows" aria-hidden="true">
            <span />
            <span />
            <span />
          </div>
          <p>Items appear here as they are mentioned.</p>
          <p className="hint">Everything said starts kaccha. Only what the buyer confirms turns pakka.</p>
        </div>
      )}

      <ul className="cands">
        {cands.map((c) => {
          const f = flags(c, skuName);
          const look: Candidate["state"] = c.state === "confirmed" && !isPakka(c) ? "asked" : c.state;
          const last = c.history[c.history.length - 1]?.note;
          // One-word notes ("confirmed") repeat the state; keep the ones that explain a change.
          const note = last && /\s/.test(last.trim()) ? last : undefined;
          return (
            <li
              key={`${session?.id}-${c.id}`}
              className="cand"
              data-testid={`candidate-${c.skuId ?? c.label}`}
              data-state={c.state}
              data-look={look}
            >
              <StateMark state={look} />
              <div className="cand-main">
                <div className="cand-top">
                  <span className="cand-label">{c.label}</span>
                  <span className="cand-qty" key={qtyLabel(c)}>
                    {qtyLabel(c)}
                  </span>
                </div>
                <div className="cand-sub">
                  <span className="cand-sku">{c.skuId ? skuName(c.skuId) : c.unknown ? "unknown" : "ambiguous"}</span>
                  <span className="cand-state">{STATE_LABEL[look]}</span>
                </div>
                {(f.length > 0 || note) && (
                  <div className="cand-flags">
                    {f.map((x) => (
                      <span key={x.text} className="flag" data-tone={x.tone}>
                        {x.text}
                      </span>
                    ))}
                    {note && <span className="cand-note">{note}</span>}
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ul>

      <div className="readback" data-testid="readback">
        <span className="label">
          <Icon name="speaker" size={14} /> Read-back
        </span>
        <p className="readback-text" data-testid="readback-text" key={state?.readback ?? "none"} data-empty={!state?.readback}>
          {state?.readback ?? "Say “toh final…” or press Read back."}
        </p>
        <div className="actions">
          <button type="button" className="btn btn-ghost" onClick={() => void desk.readBack()} disabled={!session || !!result}>
            Read back
          </button>
          <button
            type="button"
            className="btn btn-primary btn-confirm"
            onClick={() => void desk.confirm(false)}
            disabled={!session || !!result}
            data-testid="confirm"
          >
            Confirm order
            <span className="btn-square" aria-hidden="true">
              <Icon name="check" size={14} />
            </span>
          </button>
        </div>
        {issues && issues.length > 0 && (
          <div className="issues" data-testid="issues" role="alert">
            <p className="issues-title">Cannot bill yet</p>
            <ul>
              {issues.map((i, n) => (
                <li key={n}>
                  <b>{i.label}</b> {i.problem}
                </li>
              ))}
            </ul>
            {!issues.some((i) => i.problem === "nothing confirmed yet") && (
              <button type="button" className="btn btn-small" onClick={() => void desk.confirm(true)}>
                Bill what is clear
              </button>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
