# Pakka

**Phone call in, pakka bill out.** A voice-first order desk for Indian shops, built for the *India Runs on Voice* hackathon (Scaler x Wispr Flow), small business track.

A buyer phones a shop: a kirana owner ordering from a wholesaler, or a household ordering from its local kirana. Pakka follows the call and turns it into a priced bill, a packing slip and a WhatsApp confirmation. Nobody opens an app, and voice is the only input.

Everything said on the call starts **kaccha**. Only what the buyer confirms becomes **pakka**:

- Each product mentioned becomes a candidate tagged **asked-about**, **rejected** or **confirmed**. Only confirmed items reach the bill. For example, "Basmati... actually nahi, Kolam hi de do" drops Basmati and adds Kolam.
- "Rice mein kya kya hai?" brings up a **stock card** listing every rice with brand, price per kilo and stock on hand. Out-of-stock items are greyed out and the nearest alternative is shown, so the shopkeeper can read it out.
- When the seller says "Toh final: ...", a **read-back** of the confirmed list is generated. The buyer can correct it by voice ("Kolam 5 nahi, 10 kilo kar do") and the read-back updates.
- **Mol-bhav (bargaining) is pakka only when both sides agree.** The buyer can push ("Doosri dukaan mein 150 hai, thoda kam karo", "58 mein do", "thoda kami kara"). The price on the bill changes only when the seller agrees to a specific lower rate ("Aapke liye 155 laga deta hoon") **and** the buyer accepts it on their next line ("Theek hai, 155 pakka"). A demand on its own, or a refusal ("nahi, fixed rate hai"), changes nothing. The bargained item shows the struck list price and the new one, the read-back says the agreed rate, the bill and WhatsApp show the saving, and the day's insights record how much margin was given away.
- **Delivery charge: the settled figure is billed.** A customer's delivery charge can be set when the call starts (`deliveryCharge`) or stated by the seller ("delivery charge 30 rupaye lagega"). If the buyer disputes it ("delivery free kar do", "delivery 10 mein karo"), the seller's last figure is the one billed ("chalo 20 rupaye delivery", "free kar deta hoon"); a refusal keeps the charge, and a buyer's demand alone changes nothing. Only an explicit statement can raise the charge. The read-back, the bill and the WhatsApp invoice show it as its own line.
- **Nothing is billed until the shopkeeper taps Confirm.** Confirm then produces the bill, a packing slip sorted by rack, and a `wa.me` click-to-chat link carrying the WhatsApp summary (no WhatsApp API needed).
- Hesitation becomes data. Lines such as "asked for Daawat, chose Kolam on price" and "asked for India Gate, out of stock" feed a daily view of sales lost to missing stock, swaps, products asked for but not stocked, and brands people name.

> Status: Round 2 prototype. The core engine, API, demo mode and tests are complete. The frontend is deliberately minimal: it only shows what the engine is doing. The designed counter screen comes later.

## Run it

### Docker (one command)

```bash
docker compose up --build
```

Then open <http://localhost:3000>. No keys and no `.env` file are needed. The page shows "LLM key not set ... using rule-based extraction" and everything works offline.

### Node

```bash
npm install
npm run dev          # http://localhost:3000
```

Requires Node 20+ (Node 22 is used in Docker).

### Tests

```bash
npm test                         # engine unit tests (vitest)
npx playwright install chromium  # once
npx playwright test              # builds, starts on :3100, runs e2e/ (demo calls and the guided tour)
npm run bench:llm                # the 24 demo-script lines through each configured LLM provider (see below)
```

## Using the prototype

The first time a browser opens the shop screen (`/`) or Behind the call (`/behind`), a short guided tour spotlights each control and follows one demo call from Demo B to the pakka bill. It never blocks the page: every click goes through to the app, and the call plays exactly as it does without the tour. Next, Back and Skip are on the card; the arrow keys step and Esc skips. It opens on its own once per view per browser (`localStorage` keys `pakka-tour-shop` and `pakka-tour-behind`); the **Tour** button in the top bar replays it.

The page has three input modes. All three feed the same engine.

| Mode | What it does | Needs |
| --- | --- | --- |
| **Demo script** | Replays one of three seeded calls with realistic timing. Add `?speed=4` to the URL to speed it up. | Nothing. Always uses the deterministic rule-based extractor. |
| **Live mic** | Uses the browser Web Speech API (`hi-IN`, `en-IN` or `mr-IN`) on the laptop mic. Both sides of a call are simulated by speaking: switch "Speaking now" between Buyer and Seller. | Chrome or Edge, and mic permission. Uses the LLM chain if a key is set, otherwise rules. |
| **Type a line** | Type what was said, as buyer or seller. | Nothing. |

The demo scripts (`src/data/scripts.ts`):

- **(a) Wholesaler, decided buyer.** Patil Provision orders from Shah Traders in bori and dabba ("Kolam 2 bori ... Fortune tel 2 dabba"). The call ends with a read-back and a Marathi "Haan barobar ... pathva do". The bill uses wholesale rates: ₹15,430.
- **(b) Household browses, rejects on price, bargains, corrects at read-back.** The buyer asks "rice mein kya kya hai?", rejects Daawat at ₹105 as too costly, and takes Kolam 5 kilo plus salt and oil. They then bargain on the oil: "Fortune tel 165 rupaye? Doosri dukaan mein 150 hai, thoda kam karo." The seller answers "150 nahi hoga ji. Aapke liye 155 laga deta hoon," and the buyer says "Theek hai, 155 pakka." Finally they change Kolam to 10 kilo during the read-back. Bill: ₹803 (Kolam ₹620 + salt ₹28 + oil ₹155, which was ₹165 before mol-bhav, so ₹10 saved).
- **(c) Out-of-stock brand becomes a lost sale.** The buyer asks for India Gate (out of stock), declines the Daawat substitute, and asks for Amul butter (not stocked). They buy only atta. The insights view records a ₹750 lost sale and the not-stocked request.

Buyer type (household → kirana, or kirana → wholesaler) can be selected. It sets the shop name and whether retail or wholesale rates apply.

## Environment variables

All are optional. See `.env.example`, and copy it to `.env.local` for `npm run dev` or to `.env` for Docker.

| Variable | Purpose |
| --- | --- |
| `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN` | Workers AI (free tier). Open-weight model, tried first. |
| `CLOUDFLARE_MODEL` | Default `@cf/google/gemma-4-26b-a4b-it`. `@cf/qwen/qwen3.8-27b` also works, but costs about five times as many Neurons a line. |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | Google AI Studio (free tier). Default `gemini-3.5-flash-lite`; open-weight `gemma-4-26b-a4b-it` also works. |
| `GROQ_API_KEY`, `GROQ_MODEL` | Groq (free tier). Default `openai/gpt-oss-120b`. The free plan allows about 3 lines a minute, so Groq is a fallback. |
| `OPENROUTER_API_KEY`, `OPENROUTER_MODEL` | OpenRouter `:free` models. Default `google/gemma-4-26b-a4b-it:free`. Free accounts get 50 requests a day. |
| `LLM_BASE_URL`, `LLM_MODEL`, `LLM_API_KEY` | Any OpenAI-compatible server, for example a local Ollama at `http://localhost:11434/v1`. The key is optional. |
| `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL` | Anthropic, paid. Default `claude-haiku-5-5`. Tried last. |
| `PAKKA_LLM_PROVIDER` | Overrides the chain: one provider (`gemini`), an order (`cloudflare,gemini`), or `rules` (never call an LLM). |
| `PAKKA_LLM_RATE_PER_MIN`, `PAKKA_LLM_RATE_PER_DAY` | LLM lines allowed per visitor. Defaults are 20 a minute and 40 a day; `0` means no limit. Over the limit, lines use the rules. |
| `PAKKA_LLM_GLOBAL_PER_DAY` | LLM lines allowed per UTC day for all visitors together, kept under the free provider allowance. Default 200; `0` means no limit. Over it, every line uses the rules. |
| `LLM_TIMEOUT_MS` | Per-request timeout for the OpenAI-compatible providers. Default 20000 (Workers AI takes 3 to 9 seconds a line). |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | Keeps sessions and insights in Upstash Redis, so a call survives serverless cold starts. Vercel's Upstash integration sets `KV_REST_API_URL` and `KV_REST_API_TOKEN` instead, and those work too. Unset means in memory. |
| `TWILIO_*`, `EXOTEL_*` | For the telephony adapters. They are stubs, so these only change the "key not set" message. |

Keys are read only on the server and never sent to the browser. `.env*` files are git-ignored, except `.env.example`.

### LLM providers and fallback

Every configured provider is tried for each live line, in this order: Cloudflare Workers AI, Google AI Studio, Groq, OpenRouter, the custom endpoint, then Anthropic. A provider that returns HTTP 429 or 5xx, times out, or sends output that fails validation is skipped for that line, and the next one is asked. After a 429 the provider is rested for its `Retry-After` time (60 seconds if none is given), so a used-up daily quota does not slow every line down. When no provider answers, the line goes to the rule-based extractor, and a warning is shown. `GET /api/status` lists the chain, which providers are resting, the rate limit and where sessions are stored.

The free tiers need an account but no card:

1. **Cloudflare** (Gemma 4 uses 30 to 40 Neurons a line, so the free 10,000 Neurons cover about 250 to 330 lines a day): sign up at <https://dash.cloudflare.com>. Copy the Account ID from the Workers AI page, and create an API token with the *Workers AI* permission.
2. **Google AI Studio**: sign in at <https://aistudio.google.com/apikey> and create a key.
3. **Groq** (optional fallback): <https://console.groq.com/keys>.

The prompt sends the instructions and the catalogue as one fixed system prompt, and only the order, the recent lines and the new line change per call. Providers that cache prompts reuse that prefix.

The demo-script buttons always use the rule-based extractor, so a replay matches the recorded video whatever keys are set.

`npm run bench:llm` runs the 24 demo-script lines through each configured provider. It reports how many outcome checks pass: script A totals ₹15,430; script B totals ₹803 with ₹10 saved and Kolam at 10 kg; script C records a ₹750 lost sale and Amul butter as not stocked. It also reports how many lines the model answered without falling back, and the latency. Providers without keys are skipped. To compare models, set `BENCH_MODELS=cloudflare=@cf/google/gemma-4-26b-a4b-it,cloudflare=@cf/qwen/qwen3.8-27b`. To write the results to a JSON file, set `BENCH_OUT=results.json`.

## Architecture

```
src/engine/      pure TypeScript, no framework: the reusable core
  parse.ts         tokenizer (Devanagari -> Latin), numbers, units, product mentions
  lexicon.ts       Hinglish / Hindi / Marathi cue words, units, number words
  rules.ts         deterministic extractor: utterance -> actions
  llm.ts           LLM extractor: provider chain (OpenAI-compatible, Gemini, Anthropic over fetch), prompt, output validation
  reducer.ts       actions -> conversation state (candidates, focus, corrections, phase, mol-bhav)
  bargain.ts       mol-bhav rules shared by both extractors and the reducer
  delivery.ts      delivery charge rules shared by the extractors, reducer, read-back and bill
  readback.ts, bill.ts, insights.ts, stock.ts
  session.ts       processUtterance(): extractor + reducer + low-confidence handling
src/data/        seeded catalogue (42 SKUs of a Mumbai kirana/wholesaler) and demo scripts
src/server/      session + insight store (Upstash Redis or in memory), per-visitor LLM rate limit
src/app/api/     HTTP API (below)
src/telephony/   Exotel / Twilio webhook adapters (stubbed, documented)
src/ui/          the minimal console (replaceable as a whole) + Web Speech wrapper + first-visit tour (src/ui/tour/)
```

Extractors share one small action vocabulary: `browse`, `ask`, `confirm`, `reject`, `set_qty`, `accept_focus`, `reject_focus`, `suggest`, `unknown_product`, `readback` and `agree`, plus four mol-bhav actions: `price_ask` (buyer), `price_offer` and `price_refuse` (seller), and `price_accept` (buyer), and five delivery-charge actions: `delivery_set`, `delivery_offer` and `delivery_refuse` (seller), and `delivery_ask` and `delivery_accept` (buyer). The rule-based and LLM paths are therefore interchangeable, and the reducer, bill and insights code is shared. Seller lines can only offer products, start the read-back, offer or refuse a price, or state, lower or keep the delivery charge. They never confirm anything or accept a price on the buyer's behalf. Buyer lines can never make a price offer or set the delivery charge.

Mol-bhav guards live in the shared reducer (`src/engine/bargain.ts`), so they apply whichever extractor ran:

- An offer has to be below the list rate and at least half of it. Anything lower is treated as misheard and ignored with a warning.
- An offer can be accepted only on the buyer's next heard line, and the accepted price must match the offer.
- The candidate keeps both its `listRate` and its `agreedRate`.
- Bill lines carry `listRate` and `saving`.

The engine handles:

- browsing a category
- price rejections ("bahut mehenga hai")
- mol-bhav: a buyer asking for less, a seller offering a lower rate or refusing, and the buyer accepting. This works on kaccha or confirmed items, during read-back, and in Marathi ("thoda kami kara", "lavto", "barobar")
- brand switches, including "X ki jagah Y", which carries the quantity over
- quantity corrections, during read-back too
- ambiguous references ("basmati" stays unresolved until the buyer names one)
- a missing quantity (Confirm is blocked) or a missing unit (the base unit is assumed and flagged)
- unknown products (recorded, not billed)
- low-confidence speech: below 45% the line is ignored; below 70% the item is flagged for review

### HTTP API

| Method and path | Body / query | Returns |
| --- | --- | --- |
| `GET /api/status` |  | LLM chain or "key not set", rate limit, session storage; telephony status |
| `GET /api/catalogue` | `?buyerType=` | SKUs with the applicable price |
| `GET /api/demo-scripts`, `GET /api/demo-scripts/:id` |  | Script list / full script |
| `POST /api/sessions` | `{buyerType, buyerName?, buyerPhone?, mode?: "auto" or "rules", deliveryCharge?: rupees}` | New call session |
| `GET /api/sessions/:id` |  | Session: transcript, candidates, stock card, read-back, issues |
| `POST /api/sessions/:id/utterances` | `{speaker: "buyer" or "seller", text, confidence?}` | Processed line plus session |
| `POST /api/sessions/:id/readback` |  | Session with the read-back text |
| `POST /api/sessions/:id/confirm` | `{force?}` | Bill, packing slip and WhatsApp link, or `409 {issues}` |
| `GET /api/insights` | `?date=YYYY-MM-DD` | Daily lost sales, swaps, not-stocked asks, brand asks, mol-bhav discounts given |
| `POST /api/interpret` | `{buyerType, utterances[]}` | Stateless: final state and a draft bill for a whole transcript (at most 50 lines of 500 characters) |
| `POST /api/telephony/:provider` | provider webhook | `501`: stub that parses the payload (see below) |

Sessions and insights are kept in Upstash Redis when it is configured (calls expire after a day, insights after a week). Otherwise they are kept in memory and cleared on restart. The insights view is seeded with a few earlier calls from "today" so it is not empty on first load.

## Real phone calls (telephony path)

Third-party apps cannot hear ordinary phone calls. Real capture works by forwarding the shop's number to a cloud telephony number (Exotel, Twilio or Bolna). That number bridges the call to the shop's phone and streams live transcripts to a webhook, which feeds the same engine session. The adapter interface and the Exotel and Twilio payload parsers are in `src/telephony/adapter.ts`. They are stubbed, not wired, because wiring them needs paid accounts. The steps are in [docs/TELEPHONY.md](docs/TELEPHONY.md).

## Asset licences

- No images, icons or fonts are bundled. The UI uses the system font stack: Noto Sans and Noto Sans Devanagari where they are installed (SIL Open Font License).
- Catalogue brand names are used only to describe stocked products. Prices are illustrative, not real quotes.
- Dependencies: Next.js (MIT), React (MIT), TypeScript (Apache-2.0), Vitest (MIT), Playwright (Apache-2.0).
