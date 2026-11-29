import type { Bill, BuyerType, ConfirmIssue, ConversationState, PackingSlip, Speaker } from "@/engine/types";

export interface SessionView {
  id: string;
  buyerName: string;
  buyerPhone: string;
  mode: "auto" | "rules";
  shopName: string;
  state: ConversationState;
  issues: ConfirmIssue[];
  result: { bill: Bill; packingSlip: PackingSlip; whatsapp: { text: string; url: string } } | null;
}

export interface ScriptMeta {
  id: string;
  title: string;
  summary: string;
  buyerType: BuyerType;
  buyerName: string;
  buyerPhone: string;
}

export interface ScriptFull extends ScriptMeta {
  lines: Array<{ speaker: Speaker; text: string; pauseMs: number }>;
}

export interface Status {
  llm: { configured: boolean; message: string };
  telephony: Array<{ provider: string; message: string }>;
}

export type InputMode = "demo" | "live" | "type";
export type DemoState = "idle" | "playing" | "finished" | "stopped";

export const inr = (n: number) => `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
