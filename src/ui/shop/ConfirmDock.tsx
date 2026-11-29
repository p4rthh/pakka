"use client";

import type { Desk } from "../useDesk";
import { isPakka } from "./OrderStack";
import { Px } from "../pixel/Sprite";
import { NOTHING_TO_BILL } from "@/engine/bill";

export function ConfirmDock({ desk }: { desk: Desk }) {
  const { session, issues } = desk;
  const state = session?.state;
  const cands = state?.candidates ?? [];
  const pakka = cands.filter(isPakka).length;
  const ready = pakka > 0;

  return (
    <div className="dock" data-ready={ready}>
      <div className="readback" data-testid="readback" data-on={!!state?.readback}>
        <p className="readback-text" data-testid="readback-text" key={state?.readback ?? "none"}>
          {state?.readback ?? "Say “toh final…” to read the order back."}
        </p>
        {!state?.readback && (
          <button type="button" className="link-btn" onClick={() => void desk.readBack()} disabled={!session}>
            Read it back for me
          </button>
        )}
      </div>

      {issues && issues.length > 0 && (
        <div className="issues" data-testid="issues" role="alert">
          <p className="issues-title">Not ready to bill</p>
          <ul>
            {issues.map((i, n) => (
              <li key={n}>
                <b>{i.label}</b> {i.problem}
              </li>
            ))}
          </ul>
          {!issues.some((i) => NOTHING_TO_BILL.includes(i.problem)) && (
            <button type="button" className="link-btn" onClick={() => void desk.confirm(true)}>
              Bill what is clear
            </button>
          )}
        </div>
      )}

      <button type="button" className="confirm" data-testid="confirm" onClick={() => void desk.confirm(false)} disabled={!session}>
        <span className="confirm-label">
          <Px name="check" size={18} /> Confirm order
        </span>
        <span className="confirm-sub">{ready ? `${pakka} item${pakka === 1 ? "" : "s"} pakka` : "Nothing pakka yet"}</span>
      </button>
    </div>
  );
}
