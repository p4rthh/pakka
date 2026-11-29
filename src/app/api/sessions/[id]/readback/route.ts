import { error, json, visitorId } from "@/server/http";
import { sessionView, startReadback } from "@/server/store";

/** Shopkeeper pressed "Read back": generates the read-back text from confirmed items. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const r = await startReadback((await ctx.params).id, visitorId(req));
  if (!r.ok) return error(r.status, r.error);
  return json(sessionView(r.session));
}
