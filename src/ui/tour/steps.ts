// What the tour says on each view, in order. Each step points at a real
// control; steps for things that only exist mid-call wait for them to appear.

export type TourStep = {
  /** CSS selectors; the first one on screen is spotlit. None: a centred card. */
  target?: string[];
  title: string;
  body: string;
  /** Shown while the target is not on screen yet. */
  wait?: string;
  /** The Next button presses this real control instead (same as tapping it). */
  action?: { label: string; click: string };
  /** Move on by itself once this appears (the visitor did the step). */
  advanceOn?: string;
};

export const SHOP_TOUR: TourStep[] = [
  {
    title: "Welcome to Pakka",
    body: "A phone order becomes a priced bill while the call is still on. This tour follows one demo call, start to bill.",
  },
  {
    target: [".idle-actions .pill-white"],
    title: "Answer a real call",
    body: "Speak an order in Hindi, English or Marathi and Pakka listens. Works in Chrome or Edge.",
    wait: "Shown between calls. Tap Next call to get back here.",
  },
  {
    target: [".idle-demos"],
    title: "Three demo calls",
    body: "Recorded shop calls: a kirana's bulk list, a household that bargains, a brand that is out of stock. Play Demo B to follow along.",
    wait: "Shown between calls. Tap Next call to get back here.",
    action: { label: "Play Demo B", click: ".idle-demos button:nth-child(2)" },
    advanceOn: '.shop[data-stage="call"]',
  },
  {
    target: [".caller"],
    title: "On the call",
    body: "Who is calling and for how long. Pakka hears each line the moment it is said.",
    wait: "Starts when a call comes in. Play a demo call.",
  },
  {
    target: ['[data-testid="stock-card"]'],
    title: "Stock answer",
    body: "The buyer asked what rice there is. What is in stock, with prices, is up on the screen at once.",
    wait: "Appears when the buyer asks what is in stock.",
  },
  {
    target: [".order"],
    title: "Kaccha items",
    body: "Every item lands here as it is said, marked KACCHA: heard, not yet agreed.",
    wait: "Appears when the buyer names an item.",
  },
  {
    target: ['.item[data-look="pakka"]', '.item[data-look="dropped"]'],
    title: "Pakka or nahi",
    body: "Once the buyer agrees the item and the quantity it is stamped PAKKA. A dropped item gets NAHI and the reason.",
    wait: "Watch for the first stamp.",
  },
  {
    target: ['[data-testid="readback"]'],
    title: "Read-back",
    body: "On “toh final…” Pakka reads the whole order back, so the buyer can correct it before anything is billed.",
    wait: "Shown during a call.",
  },
  {
    target: ['[data-testid="confirm"]'],
    title: "Confirm",
    body: "When the call ends, tap Confirm. Only pakka items go on the bill; nothing is billed before this tap.",
    wait: "Shown during a call.",
    advanceOn: ".payoff",
  },
  {
    target: [".payoff-hero"],
    title: "The pakka bill",
    body: "The total at the shop's rates, mol-bhav included. The tabs below hold the line items, the packing slip and the WhatsApp text.",
    wait: "Appears after Confirm.",
  },
  {
    target: ['[data-testid="whatsapp-link"]'],
    title: "Send on WhatsApp",
    body: "Opens WhatsApp with the bill typed out for the buyer's number. Next call clears the counter.",
    wait: "Appears after Confirm.",
  },
  {
    target: ['.switch a[href="/behind"]'],
    title: "Behind the call",
    body: "The same call, with everything Pakka heard, understood and changed, line by line.",
  },
  {
    target: [".tour-btn"],
    title: "Replay any time",
    body: "Tap Tour to see this again.",
  },
];

export const BEHIND_TOUR: TourStep[] = [
  {
    title: "Behind the call",
    body: "Drive a call, watch the shopkeeper's screen, and see every step Pakka takes to turn it into an order.",
  },
  {
    target: [".demo-list"],
    title: "Pick a call",
    body: "Three recorded calls. B is a household that bargains on oil and changes the rice at read-back.",
    wait: "Choose Demo script under Input to see these.",
  },
  {
    target: ['[data-testid="play-demo"]'],
    title: "Play the call",
    body: "Plays the call line by line. The menu beside it sets the speed.",
    wait: "Choose Demo script under Input to see this.",
    action: { label: "Play call", click: '[data-testid="play-demo"][data-playing="false"]' },
    advanceOn: '.demo-status[data-state="playing"]',
  },
  {
    target: [".phone"],
    title: "Shopkeeper's screen",
    body: "Exactly what is on the counter: items turn from kaccha to pakka as the call goes on, then one Confirm bills it.",
  },
  {
    target: ['[data-testid="transcript"]'],
    title: "The trace",
    body: "For each line: what Pakka heard, what it understood, and what changed in the order.",
  },
  {
    target: ['[data-testid="insights"]'],
    title: "Today",
    body: "What the shop lost to missing stock and gave away in mol-bhav, across today's calls.",
  },
  {
    target: ['.player > .seg [data-value="live"]'],
    title: "Live mic",
    body: "Play both sides of a call yourself, switching who is speaking. Works in Chrome or Edge.",
  },
  {
    target: ['.player > .seg [data-value="type"]'],
    title: "Type a line",
    body: "No mic? Type what the buyer or seller says and press Enter. Same engine, same order.",
  },
  {
    target: [".tour-btn"],
    title: "Replay any time",
    body: "Tap Tour to see this again.",
  },
];
