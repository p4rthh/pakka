"use client";

import { useEffect, useRef, useState } from "react";
import { speechSupported } from "../speech";
import type { Desk } from "../useDesk";
import type { InputMode } from "../types";
import { Icon, Segmented } from "./parts";
import { Transcript } from "./Transcript";

const MODES: Array<{ value: InputMode; label: React.ReactNode }> = [
  { value: "demo", label: <><Icon name="wave" /> <span>Demo script</span></> },
  { value: "live", label: <><Icon name="mic" /> <span>Live mic</span></> },
  { value: "type", label: <><Icon name="keyboard" /> <span>Type a line</span></> },
];

/** A live audio meter: purely decorative, only runs while audio is flowing. */
export function Meter({ on }: { on: boolean }) {
  return (
    <span className="meter" data-on={on} aria-hidden="true">
      {[0, 1, 2, 3, 4].map((i) => (
        <i key={i} style={{ "--i": i } as React.CSSProperties} />
      ))}
    </span>
  );
}

/** Call clock: runs while audio flows, resets with each new call. */
function CallTimer({ running, callId }: { running: boolean; callId?: string }) {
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
  const mm = String(Math.floor(secs / 60)).padStart(2, "0");
  const ss = String(secs % 60).padStart(2, "0");
  return (
    <span className="timer" data-running={running} aria-label={`Call time ${mm}:${ss}`}>
      {mm}:{ss}
    </span>
  );
}

export function CallPanel({ desk }: { desk: Desk }) {
  const { mode, setMode, scripts, scriptId, setScriptId, demoState, speed, setSpeed, listening } = desk;
  const playing = demoState === "playing";
  const live = playing || listening;
  const speeds = [...new Set([0.5, 1, 2, 4, speed])].sort((a, b) => a - b);
  const selected = scripts.find((s) => s.id === scriptId);

  return (
    <section className="card call" data-testid="call" style={{ "--enter": 1 } as React.CSSProperties}>
      <header className="card-head">
        <div className="card-title">
          <span className="eyebrow">01</span>
          <h2>The call</h2>
        </div>
        <div className="call-status">
          <Meter on={live} />
          <CallTimer running={live} callId={desk.session?.id} />
          <span className="chip live-pill" data-on={live}>
            <span className="chip-dot" />
            {playing ? "On call" : listening ? "Listening" : "Idle"}
          </span>
        </div>
      </header>

      <div className="call-controls">
        <Segmented
          label="Input"
          value={mode}
          onChange={setMode}
          options={MODES.map((m) => ({ value: m.value, label: <span className="seg-label">{m.label}</span> }))}
        />

        <div className="mode-body" key={mode}>
          {mode === "demo" && (
            <div className="demo-body">
              <div className="demo-pick">
                <Segmented
                  size="sm"
                  role="radiogroup"
                  label="Demo call"
                  value={scriptId}
                  onChange={setScriptId}
                  options={scripts.map((s) => ({ value: s.id, label: `Call ${s.id.toUpperCase()}`, testId: `script-card-${s.id}`, title: s.title }))}
                />
                <label className="speed">
                  <span className="sr-only">Speed</span>
                  <select value={speed} onChange={(e) => setSpeed(Number(e.target.value))} aria-label="Playback speed">
                    {speeds.map((v) => (
                      <option key={v} value={v}>
                        {v}×
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              {selected && (
                <p className="demo-summary" key={selected.id}>
                  <b>{selected.title}.</b> {selected.summary}
                </p>
              )}
              <div className="transport">
                <button
                  type="button"
                  className="btn btn-primary btn-play"
                  data-testid="play-demo"
                  data-playing={playing}
                  onClick={() => (playing ? desk.stopAll() : void desk.playDemo())}
                >
                  <span className="swap" data-show={!playing}>
                    <Icon name="play" /> Play call
                  </span>
                  <span className="swap" data-show={playing} aria-hidden={!playing}>
                    <Icon name="stop" /> Stop
                  </span>
                </button>
                <span className="chip demo-state" data-state={demoState}>
                  <span className="chip-dot" />
                  <span data-testid="demo-status">{demoState}</span>
                </span>
              </div>
            </div>
          )}

          {mode === "live" && (
            <div className="live-body">
              <div className="row">
                <Segmented
                  size="sm"
                  role="radiogroup"
                  label="Speaking now"
                  value={desk.speaker}
                  onChange={desk.setSpeaker}
                  options={[
                    { value: "buyer", label: "Buyer" },
                    { value: "seller", label: "Seller (you)" },
                  ]}
                />
                <select className="select" value={desk.lang} onChange={(e) => desk.setLang(e.target.value)} disabled={listening} aria-label="Language">
                  <option value="hi-IN">Hindi</option>
                  <option value="en-IN">English (India)</option>
                  <option value="mr-IN">Marathi</option>
                </select>
              </div>
              <button type="button" className="mic" data-on={listening} onClick={() => void desk.toggleMic()} aria-pressed={listening}>
                <span className="mic-ring" aria-hidden="true" />
                <span className="mic-core">
                  <Icon name={listening ? "stop" : "mic"} size={20} />
                </span>
                <span className="mic-label">{listening ? "Stop mic" : "Start mic"}</span>
              </button>
              <p className="hint">
                {speechSupported()
                  ? "Play both sides of the call: switch who is speaking between buyer and seller."
                  : "This browser has no Web Speech API. Use Chrome or Edge, or type lines instead."}
              </p>
            </div>
          )}

          {mode === "type" && (
            <form
              className="type-form"
              onSubmit={(e) => {
                e.preventDefault();
                void desk.sendTyped();
              }}
            >
              <Segmented
                size="sm"
                role="radiogroup"
                testId="type-speaker"
                label="Speaker"
                value={desk.speaker}
                onChange={desk.setSpeaker}
                options={[
                  { value: "buyer", label: "Buyer" },
                  { value: "seller", label: "Seller" },
                ]}
              />
              <div className="type-input">
                <input
                  value={desk.typed}
                  onChange={(e) => desk.setTyped(e.target.value)}
                  placeholder="Kolam 5 kilo aur Tata namak ek packet de do"
                  data-testid="type-input"
                  aria-label="Line to send"
                  autoComplete="off"
                />
                <button type="submit" className="btn-icon" aria-label="Send" disabled={!desk.typed.trim()}>
                  <Icon name="send" />
                </button>
              </div>
            </form>
          )}
        </div>
      </div>

      <Transcript desk={desk} />
    </section>
  );
}
