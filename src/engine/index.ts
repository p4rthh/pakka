// Public surface of the Pakka engine. Frontends, API routes and telephony
// adapters import from here only.
export * from "./types";
export { createConversation, reduce } from "./reducer";
export type { ConversationOptions } from "./reducer";
export { processUtterance, processTranscript, rulesExtractor, IGNORE_BELOW, REVIEW_BELOW } from "./session";
export type { Extractor, ExtractInput, ExtractOutcome, ProcessOptions, ProcessResult } from "./session";
export { extractRules } from "./rules";
export { parseUtterance, tokenize } from "./parse";
export { buildReadback, spokenQty } from "./readback";
export { buildBill, buildPackingSlip, confirmIssues, whatsappLink, whatsappText, MAX_LINE_QTY, NOTHING_TO_BILL } from "./bill";
export { insightsFromCall, summarize } from "./insights";
export { listRateOf, liveOffer, openDeal, validRate, MIN_RATE_SHARE } from "./bargain";
export { billDelivery, deliveryDue, validCharge, MAX_DELIVERY } from "./delivery";
export type { DailyInsights } from "./insights";
export { buildStockCard, nearestAlternative, rateFor, skuById, toBaseQty } from "./stock";
export {
  resolveLlmConfig,
  clientFor,
  clientsFromConfig,
  llmExtractor,
  llmCooldowns,
  resetLlmCooldowns,
  parseLlmActions,
  stripReasoning,
  openAiCompatibleClient,
  anthropicClient,
  geminiClient,
  envSet,
  LlmHttpError,
  DEFAULT_MODELS,
  LLM_PROVIDERS,
} from "./llm";
export type { LlmClient, LlmConfig, LlmExtractorOptions, LlmProvider, LlmTarget, OpenAiCompatibleOptions } from "./llm";
