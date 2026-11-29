import { createHash } from "node:crypto";

// Small helpers shared by the API route handlers.

export function json(data: unknown, status = 200): Response {
  return Response.json(data, { status, headers: { "cache-control": "no-store" } });
}

export function error(status: number, message: string, extra: Record<string, unknown> = {}): Response {
  return json({ error: message, ...extra }, status);
}

/** Parse a JSON object body; returns null for anything else. */
export async function readJson(req: Request): Promise<Record<string, unknown> | null> {
  try {
    const body = await req.json();
    return body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export const MAX_TEXT = 2000;

/** Thrown by the store when another request holds a session for too long. */
export const SESSION_BUSY = "session busy, try again";

/**
 * Run a route handler. A storage outage (Redis down or over quota) or a session still busy with
 * another line answers a JSON 503 the page can show, instead of a bare 500 with no body.
 */
export async function guarded(fn: () => Promise<Response>): Promise<Response> {
  try {
    return await fn();
  } catch (err) {
    console.error("pakka api error:", (err as Error)?.message ?? err);
    const busy = (err as Error)?.message === SESSION_BUSY;
    return error(503, busy ? SESSION_BUSY : "service unavailable, try again in a moment");
  }
}

/**
 * A stable, non-reversible id for the caller, used only to key the per-visitor LLM limit.
 * Vercel and most proxies put the client address first in x-forwarded-for.
 */
export function visitorId(req: Request): string {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip")?.trim() || "local";
  return createHash("sha256").update(`pakka:${ip}`).digest("hex").slice(0, 16);
}
