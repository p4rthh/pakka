import { describe, expect, it } from "vitest";
import { catalogue } from "../src/data/catalogue";
import { demoScripts } from "../src/data/scripts";
import {
  buildBill,
  createConversation,
  extractRules,
  llmExtractor,
  parseLlmActions,
  processTranscript,
  processUtterance,
  whatsappText,
  type BuyerType,
  type ConversationState,
  type LlmClient,
  type Utterance,
} from "../src/engine";

const B = (text: string): Utterance => ({ speaker: "buyer", text });
const S = (text: string): Utterance => ({ speaker: "seller", text });

async function run(lines: Utterance[], opts: { buyerType?: BuyerType; deliveryCharge?: number } = {}): Promise<ConversationState> {
  return processTranscript(createConversation(opts.buyerType ?? "household", { deliveryCharge: opts.deliveryCharge }), lines, { catalogue });
}

function bill(state: ConversationState) {
  return buildBill(state, catalogue, { id: "PK-TEST", buyerName: "Test", buyerPhone: "9820012345", createdAt: "2026-11-27T10:00:00.000Z" });
}

// Kolam 5 kilo at the ₹62 household rate = ₹310.
const KOLAM = B("Kolam 5 kilo de do.");

describe("delivery charge on the bill", () => {
  it("no delivery: no delivery line, totals and WhatsApp text unchanged", async () => {
    const b = bill(await run([KOLAM]));
    expect(b.delivery).toBeUndefined();
    expect(b).toMatchObject({ subtotal: 310, total: 310, roundOff: 0 });
    expect(whatsappText(b)).not.toMatch(/delivery/i);
  });

  it("a charge set up for this customer is added to the total and shown in WhatsApp", async () => {
    const b = bill(await run([KOLAM], { deliveryCharge: 30 }));
    expect(b.delivery).toEqual({ amount: 30, stated: undefined });
    expect(b).toMatchObject({ subtotal: 310, total: 340, roundOff: 0 });
    const text = whatsappText(b);
    expect(text).toContain("• Delivery charge — ₹30");
    expect(text).toContain("*Total: ₹340*");
  });

  it("rounds off over items plus delivery", async () => {
    // Fortune tel 1 litre ₹165 + Tata namak 1 packet ₹28 = ₹193; delivery ₹25.5 -> ₹218.5 rounds to ₹219 (JS rounds .5 up).
    const b = bill(await run([B("Fortune tel 1 litre aur Tata namak 1 packet de do.")], { deliveryCharge: 25.5 }));
    expect(b).toMatchObject({ subtotal: 193, delivery: { amount: 25.5 }, total: 219, roundOff: 0.5 });
  });

  it("the seller can state the charge on the call", async () => {
    const s = await run([KOLAM, S("Delivery charge 30 rupaye lagega.")]);
    expect(s.delivery).toMatchObject({ charge: 30, status: "set" });
    expect(bill(s).total).toBe(340);
  });

  it("disputed then agreed: only the settled figure is billed and sent", async () => {
    const s = await run([KOLAM, B("Bhaiya delivery charge thoda kam karo."), S("Chalo 20 rupaye delivery."), B("Theek hai.")], { deliveryCharge: 30 });
    expect(s.delivery).toMatchObject({ charge: 30, agreed: 20, status: "settled", acceptedAt: 3 });
    const b = bill(s);
    expect(b.delivery).toEqual({ amount: 20, stated: 30 });
    expect(b.total).toBe(330);
    expect(whatsappText(b)).toContain("• Delivery charge — ₹20 (pehle ₹30)");
    // The yes answered the delivery figure; it did not touch the order or the item rates.
    expect(s.candidates).toHaveLength(1);
    expect(s.candidates[0].agreedRate).toBeUndefined();
  });

  it("waived delivery: 'delivery free kar do' ... 'chalo free kar deta hoon'", async () => {
    const s = await run([KOLAM, B("Delivery free kar do na."), S("Chalo, free kar deta hoon.")], { deliveryCharge: 30 });
    const b = bill(s);
    expect(b.delivery).toEqual({ amount: 0, stated: 30 });
    expect(b.total).toBe(310);
    expect(whatsappText(b)).toContain("• Delivery charge — free (pehle ₹30)");
  });

  it("'chalo theek hai' from the seller agrees to the buyer's own figure", async () => {
    const s = await run([KOLAM, B("Delivery 10 mein karo."), S("Chalo theek hai.")], { deliveryCharge: 30 });
    expect(s.delivery).toMatchObject({ asked: 10, agreed: 10 });
    expect(bill(s).total).toBe(320);
  });

  it("the seller's last figure wins over the buyer's demand", async () => {
    const s = await run([KOLAM, B("Delivery free kar do."), S("Free nahi hoga, 20 kar deta hoon."), B("Nahi, 10 karo."), S("Nahi bhai, 20 hi lagega.")], { deliveryCharge: 30 });
    expect(s.delivery).toMatchObject({ agreed: 20, status: "refused", asked: 10 });
    expect(bill(s).delivery).toEqual({ amount: 20, stated: 30 });
  });

  it("the seller repeating the settled figure keeps the settlement", async () => {
    const s = await run([KOLAM, B("Delivery kam karo."), S("Chalo 20 rupaye delivery."), B("Theek hai."), S("Haan, delivery 20 rupaye.")], { deliveryCharge: 30 });
    expect(bill(s).delivery).toEqual({ amount: 20, stated: 30 });
  });

  it("the seller refuses: the stated charge stays and a later yes changes nothing", async () => {
    const s = await run([KOLAM, B("Delivery charge kyun? Free kar do."), S("Nahi ji, delivery charge lagega."), B("Theek hai.")], { deliveryCharge: 30 });
    expect(s.delivery).toMatchObject({ status: "refused", asked: 0 });
    expect(bill(s).delivery).toEqual({ amount: 30, stated: undefined });
    expect(bill(s).total).toBe(340);
  });

  it("a buyer's demand alone never lowers the charge", async () => {
    const s = await run([KOLAM, B("Delivery free kar do."), B("Haan free pakka.")], { deliveryCharge: 30 });
    expect(s.delivery).toMatchObject({ status: "disputed", asked: 0 });
    expect(bill(s).total).toBe(340);
  });

  it("an offer never raises the charge; only an explicit statement does", async () => {
    const offerUp = await processTranscript(createConversation("household", { deliveryCharge: 30 }), [KOLAM], { catalogue });
    const ignored = await processUtterance(offerUp, S("x"), { catalogue, extractor: { name: "t", extract: async () => [{ type: "delivery_offer", price: 50 }] } });
    expect(bill(ignored.state).delivery).toEqual({ amount: 30, stated: undefined });
    const raised = await run([KOLAM, S("Sorry, delivery charge 40 rupaye lagega.")], { deliveryCharge: 30 });
    expect(bill(raised).delivery).toEqual({ amount: 40, stated: undefined });
  });

  it("'delivery charge kitna?' is a question, not an unknown product", async () => {
    const s = await run([KOLAM, B("Delivery charge kitna?")]);
    expect(s.candidates.map((c) => c.label)).toEqual(["Kolam"]);
    expect(s.delivery).toBeUndefined();
  });

  it("delivery talk in the same line as an order still orders the item", async () => {
    const s = await run([B("Kolam 5 kilo de do, aur delivery free kar do.")], { deliveryCharge: 30 });
    expect(s.candidates[0]).toMatchObject({ skuId: "rice-kolam", state: "confirmed", qty: { value: 5, unit: "kg" } });
    expect(s.delivery).toMatchObject({ status: "disputed", asked: 0 });
  });

  it("works in Devanagari", async () => {
    const s = await run([KOLAM, B("डिलीवरी फ्री कर दो"), S("चलो फ्री कर देता हूँ")], { deliveryCharge: 30 });
    expect(bill(s).delivery).toEqual({ amount: 0, stated: 30 });
  });

  it("read-back says the delivery figure, and a dispute during read-back is not the buyer's yes", async () => {
    const lines = [KOLAM, S("Toh final"), B("Delivery 20 mein karo."), S("Chalo 20 kar deta hoon."), B("Haan theek hai.")];
    const s = await run(lines, { deliveryCharge: 30 });
    expect(s.phase).toBe("readback");
    expect(s.readback).toBe("Toh final: Kolam 5 kilo. Delivery 20 rupaye. Sahi hai?");
    const done = await run([...lines, B("Haan sahi hai.")], { deliveryCharge: 30 });
    expect(done.phase).toBe("agreed");
    expect(bill(done).total).toBe(330);
  });

  it("a delivery change after the buyer agreed reopens the read-back", async () => {
    const s = await run([KOLAM, S("Toh final"), B("Haan sahi hai."), B("Delivery free kar do.")], { deliveryCharge: 30 });
    expect(s.phase).toBe("readback");
  });

  it("the demo scripts have no delivery and their bills are unchanged", async () => {
    for (const sc of demoScripts) {
      const s = await run(sc.lines, { buyerType: sc.buyerType });
      expect(s.delivery).toBeUndefined();
      expect(bill(s).delivery).toBeUndefined();
    }
  });

  it("does not hijack mol-bhav on items", async () => {
    const s = await run([KOLAM, B("Thoda kam karo."), S("Chalo 58 laga deta hoon."), B("Theek hai.")], { deliveryCharge: 30 });
    expect(s.candidates[0].agreedRate).toBe(58);
    expect(s.delivery).toMatchObject({ charge: 30, status: "set" });
    expect(bill(s).total).toBe(320);
  });

  it("rules: a seller's delivery line is never a product offer or an item bargain", () => {
    const s = createConversation("household", { deliveryCharge: 30 });
    expect(extractRules(S("Chalo 20 rupaye delivery."), s, catalogue)).toEqual([{ type: "delivery_offer", price: 20 }]);
  });
});

describe("delivery charge via the LLM extractor", () => {
  const fake = (reply: string): LlmClient => ({ name: "fake", complete: async () => reply });

  it("validates delivery actions; 0 is a valid (free) charge, a negative one is not", () => {
    const ok = parseLlmActions('{"actions":[{"type":"delivery_ask","price":0},{"type":"delivery_offer","price":"₹20"},{"type":"delivery_refuse"},{"type":"delivery_accept"}]}', catalogue);
    expect(ok).toEqual({
      actions: [{ type: "delivery_ask", price: 0 }, { type: "delivery_offer", price: 20 }, { type: "delivery_refuse" }, { type: "delivery_accept", price: undefined }],
      dropped: 0,
    });
    expect(parseLlmActions('{"actions":[{"type":"delivery_set","price":-5},{"type":"delivery_set"}]}', catalogue).dropped).toBe(2);
  });

  it("a buyer line can never set or lower the delivery charge", async () => {
    const state = createConversation("household", { deliveryCharge: 30 });
    const out = await llmExtractor(fake('{"actions":[{"type":"delivery_offer","price":0},{"type":"delivery_set","price":0},{"type":"delivery_ask","price":0}]}')).extract({
      utterance: B("delivery free karo"),
      index: 0,
      state,
      catalogue,
    });
    expect(out).toEqual({ actions: [{ type: "delivery_ask", price: 0 }], by: "fake" });
  });
});
