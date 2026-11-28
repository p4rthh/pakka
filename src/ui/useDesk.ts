"use client";

// All of the order desk's client state and its calls to /api. The view layer
// (Console and its components) only renders what this hook returns.

import { useCallback, useEffect, useRef, useState } from "react";
import type { BuyerType, ConfirmIssue, Speaker } from "@/engine/types";
import type { DailyInsights } from "@/engine/insights";
import { startSpeech, type SpeechHandle } from "./speech";
import type { DemoState, InputMode, ScriptFull, ScriptMeta, SessionView, Status } from "./types";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function api<T>(path: string, init?: RequestInit): Promise<{ ok: boolean; status: number; data: T }> {
  const res = await fetch(path, { ...init, headers: { "content-type": "application/json", ...(init?.headers ?? {}) } });
  return { ok: res.ok, status: res.status, data: (await res.json()) as T };
}

export function useDesk() {
  const [status, setStatus] = useState<Status | null>(null);
  const [scripts, setScripts] = useState<ScriptMeta[]>([]);
  const [scriptId, setScriptId] = useState("b");
  const [speed, setSpeed] = useState(1);
  const [mode, setMode] = useState<InputMode>("demo");
  const [buyerType, setBuyerType] = useState<BuyerType>("household");
  const [buyerName, setBuyerName] = useState("");
  const [buyerPhone, setBuyerPhone] = useState("");
  const [session, setSession] = useState<SessionView | null>(null);
  const [demoState, setDemoState] = useState<DemoState>("idle");
  const [interim, setInterim] = useState<{ speaker: Speaker; text: string } | null>(null);
  const [speaker, setSpeaker] = useState<Speaker>("buyer");
  const [lang, setLang] = useState("hi-IN");
  const [listening, setListening] = useState(false);
  const [typed, setTyped] = useState("");
  const [issues, setIssues] = useState<ConfirmIssue[] | null>(null);
  const [insights, setInsights] = useState<DailyInsights | null>(null);
  const [skuNames, setSkuNames] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(null);
  const runToken = useRef(0);
  /** Bumped whenever the current call is abandoned; late responses from older calls are dropped. */
  const callGen = useRef(0);
  const speech = useRef<SpeechHandle | null>(null);
  const sessionRef = useRef<SessionView | null>(null);
  const speakerRef = useRef<Speaker>("buyer");
  sessionRef.current = session;
  speakerRef.current = speaker;

  const loadInsights = useCallback(async () => {
    setInsights((await api<DailyInsights>("/api/insights")).data);
  }, []);

  useEffect(() => {
    const q = Number(new URLSearchParams(window.location.search).get("speed"));
    if (q > 0) setSpeed(q);
    void api<Status>("/api/status").then((r) => setStatus(r.data));
    void api<ScriptMeta[]>("/api/demo-scripts").then((r) => setScripts(r.data));
    void api<{ skus: Array<{ id: string; name: string }> }>("/api/catalogue").then((r) =>
      setSkuNames(Object.fromEntries(r.data.skus.map((s) => [s.id, s.name]))),
    );
    void loadInsights();
  }, [loadInsights]);

  const skuName = useCallback((id: string) => skuNames[id] ?? id, [skuNames]);

  const newSession = useCallback(
    async (opts: { buyerType: BuyerType; buyerName: string; buyerPhone: string; mode: "auto" | "rules" }) => {
      const gen = ++callGen.current;
      const r = await api<SessionView>("/api/sessions", { method: "POST", body: JSON.stringify(opts) });
      if (gen !== callGen.current) return null;
      sessionRef.current = r.data;
      setSession(r.data);
      setIssues(null);
      return r.data;
    },
    [],
  );

  const ensureSession = async () =>
    sessionRef.current && !sessionRef.current.result
      ? sessionRef.current
      : newSession({ buyerType, buyerName, buyerPhone, mode: "auto" });

  const send = useCallback(async (s: SessionView, sp: Speaker, text: string, confidence?: number) => {
    const r = await api<{ session: SessionView; error?: string }>(`/api/sessions/${s.id}/utterances`, {
      method: "POST",
      body: JSON.stringify({ speaker: sp, text, confidence }),
    });
    if (sessionRef.current?.id !== s.id) return; // call was replaced meanwhile
    if (r.ok) {
      sessionRef.current = r.data.session;
      setSession(r.data.session);
    } else setMessage(r.data.error ?? `error ${r.status}`);
  }, []);

  const stopAll = () => {
    runToken.current++;
    callGen.current++;
    speech.current?.stop();
    speech.current = null;
    setListening(false);
    setInterim(null);
    if (demoState === "playing") setDemoState("stopped");
  };

  const playDemo = async (id: string = scriptId) => {
    stopAll();
    setScriptId(id);
    const token = ++runToken.current;
    const script = (await api<ScriptFull>(`/api/demo-scripts/${id}`)).data;
    if (token !== runToken.current) return;
    setBuyerType(script.buyerType);
    setBuyerName(script.buyerName);
    setBuyerPhone(script.buyerPhone);
    const s = await newSession({ buyerType: script.buyerType, buyerName: script.buyerName, buyerPhone: script.buyerPhone, mode: "rules" });
    if (!s || token !== runToken.current) return;
    setDemoState("playing");
    for (const line of script.lines) {
      await sleep(line.pauseMs / speed);
      // Stream the words in, like live captions, then hand the full line to the engine.
      const words = line.text.split(" ");
      for (let i = 1; i <= words.length; i++) {
        if (token !== runToken.current) return;
        setInterim({ speaker: line.speaker, text: words.slice(0, i).join(" ") });
        await sleep(110 / speed);
      }
      if (token !== runToken.current) return;
      setInterim(null);
      await send(s, line.speaker, line.text);
    }
    if (token === runToken.current) setDemoState("finished");
  };

  const toggleMic = async () => {
    if (listening) {
      speech.current?.stop();
      speech.current = null;
      setListening(false);
      setInterim(null);
      return;
    }
    const s = await ensureSession();
    if (!s) return;
    const gen = callGen.current;
    const handle = startSpeech({
      lang,
      onFinal: (text, confidence) => {
        if (gen !== callGen.current) return; // mic belonged to a call that was replaced
        setInterim(null);
        if (text.trim()) void send(s, speakerRef.current, text, confidence);
      },
      onInterim: (text) => {
        if (gen === callGen.current) setInterim(text ? { speaker: speakerRef.current, text } : null);
      },
      onError: (m) => setMessage(m),
      onStopped: () => {
        speech.current = null;
        setListening(false);
        setInterim(null);
      },
    });
    if (!handle) {
      setMessage("This browser has no Web Speech API. Use Chrome or Edge, or type lines instead.");
      return;
    }
    speech.current = handle;
    setListening(true);
  };

  const sendTyped = async () => {
    const submitted = typed;
    if (!submitted.trim()) return;
    const s = await ensureSession();
    if (!s) return;
    await send(s, speaker, submitted);
    // Keep anything typed while the request was in flight.
    setTyped((cur) => (cur === submitted ? "" : cur));
  };

  const readBack = async () => {
    if (!session) return;
    const r = await api<SessionView>(`/api/sessions/${session.id}/readback`, { method: "POST" });
    if (r.ok && sessionRef.current?.id === session.id) {
      sessionRef.current = r.data;
      setSession(r.data);
    }
  };

  const confirm = async (force = false) => {
    if (!session) return;
    const r = await api<{ session?: SessionView; issues?: ConfirmIssue[] }>(`/api/sessions/${session.id}/confirm`, {
      method: "POST",
      body: JSON.stringify({ force }),
    });
    if (sessionRef.current?.id !== session.id) return;
    if (r.ok && r.data.session) {
      sessionRef.current = r.data.session;
      setSession(r.data.session);
      setIssues(null);
      void loadInsights();
    } else setIssues(r.data.issues ?? []);
  };

  const startNewCall = () => {
    stopAll();
    setDemoState("idle");
    void newSession({ buyerType, buyerName, buyerPhone, mode: "auto" });
  };

  return {
    status,
    scripts,
    scriptId,
    setScriptId,
    speed,
    setSpeed,
    mode,
    setMode,
    buyerType,
    setBuyerType,
    buyerName,
    setBuyerName,
    buyerPhone,
    setBuyerPhone,
    session,
    demoState,
    interim,
    speaker,
    setSpeaker,
    lang,
    setLang,
    listening,
    typed,
    setTyped,
    issues,
    insights,
    skuName,
    message,
    setMessage,
    stopAll,
    playDemo,
    toggleMic,
    sendTyped,
    readBack,
    confirm,
    startNewCall,
  };
}

export type Desk = ReturnType<typeof useDesk>;
