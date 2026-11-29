"use client";

// All of the order desk's client state and its calls to /api. The view layer
// (Console and its components) only renders what this hook returns.

import { useCallback, useEffect, useRef, useState } from "react";
import type { BuyerType, ConfirmIssue, Speaker } from "@/engine/types";
import type { DailyInsights } from "@/engine/insights";
import { startSpeech, type SpeechHandle } from "./speech";
import type { DemoState, InputMode, ScriptFull, ScriptMeta, SessionView, Status } from "./types";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type ApiResult<T> = { ok: true; status: number; data: T } | { ok: false; status: number; data: Partial<T> & { error?: string }; error: string };

/**
 * Call the API. Never throws: a network failure, a non-JSON body (a platform error page) or a
 * non-2xx status comes back as ok:false with a message the page can show.
 */
export async function api<T>(path: string, init?: RequestInit): Promise<ApiResult<T>> {
  let res: Response;
  try {
    res = await fetch(path, { ...init, headers: { "content-type": "application/json", ...(init?.headers ?? {}) } });
  } catch {
    return { ok: false, status: 0, data: {}, error: "No connection to the server. Check the network and try again." };
  }
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    /* not JSON */
  }
  const body = (data && typeof data === "object" ? data : {}) as Partial<T> & { error?: string };
  if (res.ok && data !== null) return { ok: true, status: res.status, data: data as T };
  return { ok: false, status: res.status, data: body, error: body.error ?? `The server had a problem (error ${res.status}). Try again.` };
}

/** Calls are kept for a day; after that (or a server restart without Redis) the session is gone. */
const EXPIRED = "This call has expired. Start a new call to carry on.";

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
    const r = await api<DailyInsights>("/api/insights");
    if (r.ok) setInsights(r.data);
  }, []);

  useEffect(() => {
    const q = Number(new URLSearchParams(window.location.search).get("speed"));
    if (q > 0) setSpeed(q);
    void api<Status>("/api/status").then((r) => r.ok && setStatus(r.data));
    void api<ScriptMeta[]>("/api/demo-scripts").then((r) => r.ok && setScripts(r.data));
    void api<{ skus: Array<{ id: string; name: string }> }>("/api/catalogue").then(
      (r) => r.ok && setSkuNames(Object.fromEntries(r.data.skus.map((s) => [s.id, s.name]))),
    );
    void loadInsights();
  }, [loadInsights]);

  const skuName = useCallback((id: string) => skuNames[id] ?? id, [skuNames]);

  const newSession = useCallback(
    async (opts: { buyerType: BuyerType; buyerName: string; buyerPhone: string; mode: "auto" | "rules" }) => {
      const gen = ++callGen.current;
      const r = await api<SessionView>("/api/sessions", { method: "POST", body: JSON.stringify(opts) });
      if (gen !== callGen.current) return null;
      if (!r.ok) {
        setMessage(r.error);
        return null;
      }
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

  /** The server no longer has this call: stop listening and clear it, so the next line starts a fresh call. */
  const dropExpired = () => {
    callGen.current++;
    runToken.current++;
    speech.current?.stop();
    speech.current = null;
    setListening(false);
    setInterim(null);
    sessionRef.current = null;
    setSession(null);
    setIssues(null);
    setMessage(EXPIRED);
  };

  const send = useCallback(async (s: SessionView, sp: Speaker, text: string, confidence?: number): Promise<boolean> => {
    const r = await api<{ session: SessionView; error?: string }>(`/api/sessions/${s.id}/utterances`, {
      method: "POST",
      body: JSON.stringify({ speaker: sp, text, confidence }),
    });
    if (sessionRef.current?.id !== s.id) return false; // call was replaced meanwhile
    if (r.ok) {
      sessionRef.current = r.data.session;
      setSession(r.data.session);
      return true;
    }
    if (r.status === 404) dropExpired();
    else setMessage(r.error);
    return false;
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
    const r = await api<ScriptFull>(`/api/demo-scripts/${id}`);
    if (token !== runToken.current) return;
    if (!r.ok) {
      setMessage(r.error);
      return;
    }
    const script = r.data;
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
      if (!(await send(s, line.speaker, line.text))) {
        if (token === runToken.current) setDemoState("stopped");
        return;
      }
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
    // On failure the line stays in the box so it can be sent again.
    if (!(await send(s, speaker, submitted))) return;
    // Keep anything typed while the request was in flight.
    setTyped((cur) => (cur === submitted ? "" : cur));
  };

  const readBack = async () => {
    if (!session) return;
    const r = await api<SessionView>(`/api/sessions/${session.id}/readback`, { method: "POST" });
    if (sessionRef.current?.id !== session.id) return;
    if (r.ok) {
      sessionRef.current = r.data;
      setSession(r.data);
    } else if (r.status === 404) dropExpired();
    else setMessage(r.error);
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
    } else if (!r.ok && r.status === 409 && r.data.issues) setIssues(r.data.issues);
    else if (!r.ok && r.status === 404) dropExpired();
    else setMessage(r.ok ? "The server had a problem. Try again." : r.error);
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
