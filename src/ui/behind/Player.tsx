"use client";

import type { Desk } from "../useDesk";
import type { InputMode } from "../types";
import { speechSupported } from "../speech";
import { Segmented } from "../components/parts";
import { Px } from "../pixel/Sprite";

/** Drives a call: replay a scripted demo, speak into the mic, or type lines. */
export function Player({ desk }: { desk: Desk }) {
  const { mode, setMode, scripts, scriptId, setScriptId, demoState, speed, setSpeed, listening } = desk;
  const playing = demoState === "playing";
  const speeds = [...new Set([0.5, 1, 2, 4, speed])].sort((a, b) => a - b);

  return (
    <section className="player" aria-label="Call player">
      <Segmented<InputMode>
        label="Input"
        value={mode}
        onChange={setMode}
        options={[
          { value: "demo", label: "Demo script" },
          { value: "live", label: "Live mic" },
          { value: "type", label: "Type a line" },
        ]}
      />

      {mode === "demo" && (
        <div className="player-body">
          <div className="demo-list" role="radiogroup" aria-label="Demo call">
            {scripts.map((s) => (
              <button
                key={s.id}
                type="button"
                role="radio"
                aria-checked={scriptId === s.id}
                data-active={scriptId === s.id}
                data-testid={`script-card-${s.id}`}
                className="demo-card"
                onClick={() => setScriptId(s.id)}
              >
                <span className="demo-id">{s.id.toUpperCase()}</span>
                <span className="demo-text">
                  <b>{s.title}</b>
                  <small>{s.summary}</small>
                </span>
              </button>
            ))}
          </div>
          <div className="transport">
            <button type="button" className="play" data-testid="play-demo" data-playing={playing} onClick={() => (playing ? desk.stopAll() : void desk.playDemo())}>
              <Px name={playing ? "stop" : "play"} size={12} /> {playing ? "Stop" : "Play call"}
            </button>
            <select value={speed} onChange={(e) => setSpeed(Number(e.target.value))} aria-label="Playback speed">
              {speeds.map((v) => (
                <option key={v} value={v}>
                  {v}×
                </option>
              ))}
            </select>
            <span className="demo-status" data-state={demoState}>
              <span data-testid="demo-status">{demoState}</span>
            </span>
          </div>
        </div>
      )}

      {mode === "live" && (
        <div className="player-body">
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
            <select value={desk.lang} onChange={(e) => desk.setLang(e.target.value)} disabled={listening} aria-label="Language">
              <option value="hi-IN">Hindi</option>
              <option value="en-IN">English (India)</option>
              <option value="mr-IN">Marathi</option>
            </select>
          </div>
          <button type="button" className="play" data-on={listening} onClick={() => void desk.toggleMic()} aria-pressed={listening}>
            <Px name={listening ? "stop" : "mic"} size={12} /> {listening ? "Stop mic" : "Start mic"}
          </button>
          <p className="hint">
            {speechSupported() ? "Play both sides: switch who is speaking." : "No Web Speech API here. Use Chrome or Edge, or type lines."}
          </p>
        </div>
      )}

      {mode === "type" && (
        <form
          className="player-body"
          onSubmit={(e) => {
            e.preventDefault();
            void desk.sendTyped();
          }}
        >
          <Segmented
            size="sm"
            role="radiogroup"
            label="Speaker"
            testId="type-speaker"
            value={desk.speaker}
            onChange={desk.setSpeaker}
            options={[
              { value: "buyer", label: "Buyer" },
              { value: "seller", label: "Seller" },
            ]}
          />
          <div className="type-row">
            <input
              value={desk.typed}
              onChange={(e) => desk.setTyped(e.target.value)}
              placeholder="Kolam 5 kilo aur Tata namak ek packet de do"
              data-testid="type-input"
              aria-label="Line to send"
              autoComplete="off"
            />
            <button type="submit" aria-label="Send" disabled={!desk.typed.trim()}>
              <Px name="send" size={12} />
            </button>
          </div>
        </form>
      )}

      <button type="button" className="link-btn" onClick={desk.startNewCall}>
        New call
      </button>
    </section>
  );
}
