import { error, guarded, json, readJson } from "@/server/http";
import { createSession, sessionView } from "@/server/store";
import { MAX_DELIVERY, validCharge } from "@/engine";

/**
 * Start a call. Body: {buyerType?: "household"|"wholesaler", buyerName?, buyerPhone?,
 * mode?: "auto"|"rules", deliveryCharge?: number}. "rules" forces the deterministic extractor (demo mode);
 * "auto" uses the LLM when a key is set, else rules. deliveryCharge is this customer's delivery
 * charge in rupees (0..MAX_DELIVERY); the call can still dispute it and the settled figure is billed.
 */
export async function POST(req: Request) {
  const body = (await readJson(req)) ?? {};
  const str = (v: unknown) => (typeof v === "string" ? v.slice(0, 80) : undefined);
  if (body.buyerType !== undefined && body.buyerType !== "household" && body.buyerType !== "wholesaler") {
    return error(400, "buyerType must be household or wholesaler");
  }
  const deliveryCharge = body.deliveryCharge ?? undefined;
  if (deliveryCharge !== undefined && !validCharge(deliveryCharge)) {
    return error(400, `deliveryCharge must be a number of rupees from 0 to ${MAX_DELIVERY}`);
  }
  return guarded(async () => {
    const session = await createSession({
      buyerType: body.buyerType as "household" | "wholesaler" | undefined,
      buyerName: str(body.buyerName),
      buyerPhone: str(body.buyerPhone),
      mode: body.mode === "rules" ? "rules" : "auto",
      deliveryCharge,
    });
    return json(sessionView(session), 201);
  });
}
