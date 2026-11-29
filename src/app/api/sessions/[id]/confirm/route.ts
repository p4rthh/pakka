import { error, guarded, json, readJson } from "@/server/http";
import { confirmSession, sessionView } from "@/server/store";

/**
 * Shopkeeper tapped Confirm. Nothing is billed before this. Returns the bill,
 * packing slip and WhatsApp click-to-chat link, or 409 with the open issues
 * (ambiguous product, missing quantity). Body {force: true} bills what is clear.
 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const id = (await ctx.params).id;
  const body = (await readJson(req)) ?? {};
  return guarded(async () => {
    const r = await confirmSession(id, body.force === true);
    if (!r) return error(404, "no such session");
    if (!r.result) return error(409, "order has open issues", { issues: r.issues });
    return json({ ...r.result, session: sessionView(r.session) });
  });
}
