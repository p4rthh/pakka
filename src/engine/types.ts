// Core domain types for the Pakka conversation engine.
// Pure data: no framework, DOM or network dependencies, so the engine can be
// reused by any frontend, an API route, a telephony webhook or a test.

/** Base unit a SKU is priced and stocked in. */
export type BaseUnit = "kg" | "litre" | "packet" | "piece";

/** Every unit a speaker may use. Converted to a SKU's base unit via `unitFactors`. */
export type Unit = BaseUnit | "gram" | "bori" | "dabba";

export type BuyerType = "household" | "wholesaler";

export type Speaker = "buyer" | "seller";

export interface Sku {
  id: string;
  brand: string;
  name: string;
  category: string;
  /** Short name as a shopkeeper says it out loud, used in read-back ("Tata namak"). */
  spoken: string;
  /** Pack description shown on screen, e.g. "1 kg pouch". */
  pack: string;
  baseUnit: BaseUnit;
  /** How many base units one of each other unit holds. Base unit itself is always 1. */
  unitFactors: Partial<Record<Unit, number>>;
  price: { retail: number; wholesale: number };
  /** Stock on hand in base units. 0 means out of stock. */
  stock: number;
  /** Words that identify this SKU specifically (brand names, variety names). */
  aliases: string[];
  /** Variety tags used to find the nearest alternative (e.g. "basmati"). */
  tags: string[];
  /** Rack/shelf label printed on the packing slip. */
  rack: string;
}

export interface Category {
  id: string;
  label: string;
  /** Spoken words for the category in Hindi, Marathi and English. */
  words: string[];
}

export interface Catalogue {
  shopName: Record<BuyerType, string>;
  categories: Category[];
  skus: Sku[];
}

export interface Utterance {
  speaker: Speaker;
  text: string;
  /** Speech-recognition confidence, 0..1. Omitted means fully trusted (typed or scripted). */
  confidence?: number;
}

export interface Qty {
  value: number;
  /** Omitted when the speaker gave a bare number; the engine assumes the base unit. */
  unit?: Unit;
}

/** Reference to a product as spoken. `skuIds` holds every SKU it could mean. */
export interface ItemRef {
  /** Words as spoken, e.g. "tata namak". */
  label: string;
  skuIds: string[];
  /** True when the words named only a category ("chawal", "tel"). */
  categoryOnly?: boolean;
  category?: string;
}

export type RejectReason = "price" | "changed-mind" | "swapped" | "declined-substitute" | "other";

/**
 * Engine actions. Extractors (rule-based or LLM) turn one utterance into a
 * list of actions; the reducer applies them. Keeping this vocabulary small and
 * explicit is what lets the two extractors be swapped freely.
 */
export type Action =
  | { type: "browse"; category: string; skuIds: string[]; label: string }
  | { type: "ask"; ref: ItemRef; qty?: Qty }
  | { type: "confirm"; ref: ItemRef; qty?: Qty }
  | { type: "reject"; ref: ItemRef; reason: RejectReason }
  /** Change the quantity of an item already on the order (correction). */
  | { type: "set_qty"; ref: ItemRef; qty: Qty }
  /** Accept or reject whatever was being discussed, without naming it ("chalega", "nahi"). */
  | { type: "accept_focus"; qty?: Qty }
  | { type: "reject_focus"; reason: RejectReason }
  | { type: "set_focus_qty"; qty: Qty }
  /** Seller mentioned items (offering / listing). Updates the suggestion focus only. */
  | { type: "suggest"; skuIds: string[] }
  | { type: "unknown_product"; label: string; qty?: Qty; asked: boolean }
  | { type: "readback" }
  | { type: "agree" }
  /**
   * Mol-bhav (bargaining). Prices are rupees per base unit. `ref` names the item; when it is
   * omitted the reducer uses the item under negotiation (or the item last talked about).
   * Buyer asks for a lower price ("thoda kam karo", "58 mein do", "doosri dukaan mein 55 hai").
   */
  | { type: "price_ask"; ref?: ItemRef; price?: number }
  /** Seller agrees to a specific lower rate ("chalo 58 laga deta hoon"). Price omitted = the buyer's asked price. */
  | { type: "price_offer"; ref?: ItemRef; price?: number }
  /** Seller refuses to go lower ("nahi, fixed rate hai"). */
  | { type: "price_refuse"; ref?: ItemRef }
  /** Buyer accepts the seller's live offer ("theek hai, 58 pakka"). Only this changes the billed rate. */
  | { type: "price_accept"; ref?: ItemRef; price?: number }
  /**
   * Delivery charge for this customer, in rupees for the whole order (0 = free delivery).
   * Seller states (or explicitly raises) the charge ("delivery charge 30 rupaye lagega").
   */
  | { type: "delivery_set"; price: number }
  /** Buyer disputes the delivery charge ("delivery free kar do" = 0, "delivery charge kam karo", "10 mein karo"). */
  | { type: "delivery_ask"; price?: number }
  /** Seller settles on a lower delivery charge ("chalo 20 rupaye delivery"). Price omitted = the buyer's asked figure. */
  | { type: "delivery_offer"; price?: number }
  /** Seller keeps the delivery charge ("delivery to lagega"). */
  | { type: "delivery_refuse" }
  /** Buyer says yes to the seller's delivery figure ("theek hai"). */
  | { type: "delivery_accept"; price?: number };

export type CandidateState = "asked" | "rejected" | "confirmed";

export type NeedsFlag = "qty" | "sku";

/** One item's mol-bhav (price negotiation). Rates are rupees per base unit. */
export interface Bargain {
  /** asked: buyer wants lower · offered: seller named a rate, waiting for the buyer · agreed · refused. */
  status: "asked" | "offered" | "agreed" | "refused";
  /** Rate the buyer asked for, when they named one. */
  asked?: number;
  /** Rate the seller offered (kept after agreement). */
  offered?: number;
  /** Transcript line of the seller's offer: it is live only until the buyer's next line. */
  offeredAt?: number;
  /** Transcript line of the latest step. */
  at: number;
}

/**
 * The delivery charge for this order and its dispute, if any. Rupees for the whole order.
 * The bill charges `agreed` when the seller settled on a lower figure, else `charge`.
 */
export interface Delivery {
  /** Charge stated by the seller (or set up for this customer before the call). 0 = free delivery. */
  charge: number;
  /** set: stated, not disputed · disputed: buyer pushes back · settled: seller came down · refused: seller kept it. */
  status: "set" | "disputed" | "settled" | "refused";
  /** Figure the buyer asked for, when they named one (0 = free). */
  asked?: number;
  /** Lower figure the seller settled on; always below `charge`. */
  agreed?: number;
  /** Transcript line of the latest step (-1 when set up before the call). */
  at: number;
  /** Transcript line where the buyer said yes to the seller's figure. */
  acceptedAt?: number;
}

export interface CandidateEvent {
  utterance: number;
  note: string;
}

export interface Candidate {
  id: string;
  /** Resolved SKU, or null while ambiguous / unknown. */
  skuId: string | null;
  label: string;
  category?: string;
  state: CandidateState;
  qty?: Qty;
  /** Bare number given with no unit: the engine assumed the base unit. */
  unitAssumed?: boolean;
  reason?: RejectReason;
  /** Ordering key of the latest rejection (line index * 1000 + order within the line). */
  rejectedAt?: number;
  /** Possible SKUs while the reference is ambiguous. */
  options?: string[];
  /** The SKU is out of stock: the buyer wanted it but it cannot be billed. */
  unavailable?: boolean;
  /** Not in the catalogue at all. */
  unknown?: boolean;
  /** Touched by a low-confidence speech line: shopkeeper should double-check. */
  needsReview?: boolean;
  needs: NeedsFlag[];
  history: CandidateEvent[];
  /** Latest mol-bhav on this item, if any. */
  bargain?: Bargain;
  /** Rate (per base unit) the buyer accepted after the seller agreed. Set only by an accepted offer. */
  agreedRate?: number;
  /** List rate at the time of agreement, kept for the bill and the read-back. */
  listRate?: number;
}

export interface StockCardItem {
  skuId: string;
  name: string;
  brand: string;
  pack: string;
  pricePerUnit: number;
  baseUnit: BaseUnit;
  stock: number;
  inStock: boolean;
  /** For out-of-stock items: the nearest in-stock alternative. */
  alternativeId?: string;
}

export interface StockCard {
  title: string;
  category: string;
  items: StockCardItem[];
  /** Utterance index that raised it. */
  utterance: number;
}

export type Phase = "ordering" | "readback" | "agreed";

export interface TranscriptLine extends Utterance {
  index: number;
  /** Actions the extractor produced for this line (for display / debugging). */
  actions: Action[];
  /** Which extractor produced them. */
  extractor: string;
  lowConfidence?: boolean;
  ignored?: boolean;
}

export interface ConversationState {
  buyerType: BuyerType;
  transcript: TranscriptLine[];
  candidates: Candidate[];
  stockCard: StockCard | null;
  phase: Phase;
  /** Read-back text, regenerated after any change once read-back has started. */
  readback: string | null;
  /** Candidate the buyer most recently talked about. */
  focusId: string | null;
  /** SKU the seller most recently offered, with the utterance index. */
  suggestion: { skuId: string; utterance: number } | null;
  /** Delivery charge for this customer and any dispute over it. Absent when none applies. */
  delivery?: Delivery;
  warnings: string[];
  nextCandidateId: number;
}

export interface BillLine {
  skuId: string;
  name: string;
  qty: Qty;
  baseQty: number;
  baseUnit: BaseUnit;
  /** Rate billed per base unit: the agreed mol-bhav rate when there is one. */
  rate: number;
  amount: number;
  /** Original list rate, present only when the line was bargained down. */
  listRate?: number;
  /** Rupees given away on this line by mol-bhav. */
  saving?: number;
  /** Stock is short of what was ordered. */
  shortBy?: number;
}

/** Delivery line on the bill. */
export interface BillDelivery {
  /** Rupees billed: the figure the buyer and seller settled on, else the stated charge. 0 = free. */
  amount: number;
  /** Charge first stated, present only when the dispute brought it down. */
  stated?: number;
}

export interface Bill {
  id: string;
  shopName: string;
  buyerType: BuyerType;
  buyerName: string;
  buyerPhone: string;
  createdAt: string;
  lines: BillLine[];
  /** Sum of the item lines (delivery not included). */
  subtotal: number;
  /** Delivery charge, omitted when none applies to this customer or order. Counted in `total`. */
  delivery?: BillDelivery;
  roundOff: number;
  total: number;
  /** Total given away by mol-bhav across lines (0 when nothing was bargained). */
  saving: number;
  /** Things the buyer wanted that are not on the bill. */
  notAvailable: string[];
}

export interface PackingSlipLine {
  rack: string;
  name: string;
  pack: string;
  qty: string;
  note?: string;
}

export interface PackingSlip {
  billId: string;
  buyerName: string;
  lines: PackingSlipLine[];
}

export type InsightKind = "lost_sale" | "swap" | "brand_ask" | "not_stocked" | "bargain";

export interface InsightEvent {
  kind: InsightKind;
  at: string;
  buyerType: BuyerType;
  /** SKU asked for (or label for not-stocked items). */
  skuId?: string;
  label: string;
  brand?: string;
  /** For swaps: what the buyer took instead. */
  chosenSkuId?: string;
  reason?: string;
  qty?: Qty;
  /** Estimated rupee value lost (for bargains: margin given away). */
  value?: number;
  seeded?: boolean;
}

export interface ConfirmIssue {
  candidateId: string;
  label: string;
  problem: string;
}
