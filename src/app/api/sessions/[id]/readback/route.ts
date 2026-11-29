import { error, guarded, json, visitorId } from "@/server/http";
import { sessionView, startReadback } from "@/server/store";

/** Shopkeeper pressed "Read back": generates the read-back text from confirmed items. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const id = (await ctx.params).id;
  return guarded(async () => {
    const r = await startReadback(id, visitorId(req));
    if (!r.ok) return error(r.status, r.error);
    return json(sessionView(r.session));
  });
}
