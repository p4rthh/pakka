import { expect, test, type Page } from "@playwright/test";

// The first-visit guided tour. The intro is marked seen; the tour flags are
// left unset, so each test is a judge opening Pakka for the first time.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => sessionStorage.setItem("pakka-intro", "seen"));
});

// Screenshots for a human layout check; CI uploads this folder.
const shot = (page: Page, name: string) => page.screenshot({ path: `test-results/tour-shots/${name}.png` });

const title = (page: Page) => page.locator("#tour-title");
const next = (page: Page) => page.getByTestId("tour-next");

/** The coach card is fully on screen. */
async function cardOnScreen(page: Page) {
  const box = await page.getByRole("dialog").boundingBox();
  const vp = page.viewportSize();
  expect(box && vp).toBeTruthy();
  if (!box || !vp) return;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(vp.width);
  expect(box.y + box.height).toBeLessThanOrEqual(vp.height);
}

test("first visit: the tour follows a demo call to the bill without changing it, then stays closed", async ({ page }) => {
  await page.goto("/?speed=40");

  await expect(title(page)).toHaveText("Welcome to Pakka");
  await expect(page.getByRole("dialog")).toContainText("01/13");
  await shot(page, "shop-01-welcome");

  // Arrow keys step through; Back returns.
  await page.keyboard.press("ArrowRight");
  await expect(title(page)).toHaveText("Answer a real call");
  await page.keyboard.press("ArrowLeft");
  await expect(title(page)).toHaveText("Welcome to Pakka");
  await next(page).click();
  await expect(title(page)).toHaveText("Answer a real call");
  await cardOnScreen(page);
  await shot(page, "shop-02-mic");

  // The demo step's Next plays Demo B, and the tour moves on once the call starts.
  await next(page).click();
  await expect(title(page)).toHaveText("Three demo calls");
  await expect(next(page)).toHaveText("Play Demo B");
  await shot(page, "shop-03-demos");
  await next(page).click();
  await expect(title(page)).toHaveText("On the call");

  for (const t of ["Stock answer", "Kaccha items", "Pakka or nahi", "Read-back", "Confirm"]) {
    await next(page).click();
    await expect(title(page)).toHaveText(t);
  }
  await expect(page.locator(".caller-state")).toHaveText("Call ended", { timeout: 60_000 });
  await cardOnScreen(page);
  await shot(page, "shop-09-confirm");

  // The real Confirm button is clickable through the spotlight; the tour moves on to the bill.
  await page.getByTestId("confirm").click();
  await expect(title(page)).toHaveText("The pakka bill");
  // Same outcome as the call without the tour (demo.spec.ts).
  await expect(page.getByTestId("bill-total")).toHaveText("₹803");
  await shot(page, "shop-10-bill");

  await next(page).click();
  await expect(title(page)).toHaveText("Send on WhatsApp");
  await next(page).click();
  await expect(title(page)).toHaveText("Behind the call");
  await next(page).click();
  await expect(title(page)).toHaveText("Replay any time");
  await expect(next(page)).toHaveText("Done");
  await next(page).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  // A reload does not bring it back on its own...
  await page.reload();
  await expect(page.getByRole("button", { name: /Demo B/ })).toBeVisible();
  await page.waitForTimeout(1500);
  await expect(page.getByRole("dialog")).toHaveCount(0);

  // ...but the Tour button replays it, and Esc closes it.
  await page.getByRole("button", { name: "Replay the guided tour" }).click();
  await expect(title(page)).toHaveText("Welcome to Pakka");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("first visit to Behind the call gets its own tour, and Skip closes it for good", async ({ page }) => {
  await page.goto("/behind?speed=40");
  await expect(title(page)).toHaveText("Behind the call");
  await shot(page, "behind-01-welcome");
  await next(page).click();
  await expect(title(page)).toHaveText("Pick a call");
  await next(page).click();
  await expect(title(page)).toHaveText("Play the call");
  await expect(next(page)).toHaveText("Play call");
  await next(page).click();
  await expect(title(page)).toHaveText("Shopkeeper's screen");
  await expect(page.getByTestId("demo-status")).toHaveText("playing");
  await next(page).click();
  await expect(title(page)).toHaveText("The trace");
  await cardOnScreen(page);
  await shot(page, "behind-05-trace");

  await page.getByRole("button", { name: "Skip tour" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByTestId("demo-status")).toHaveText("finished", { timeout: 60_000 });
  await page.reload();
  await page.waitForTimeout(1500);
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("on a phone-sized screen the coach card stays on screen", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 740 });
  await page.goto("/");
  await expect(title(page)).toHaveText("Welcome to Pakka");
  await cardOnScreen(page);
  await next(page).click();
  await expect(title(page)).toHaveText("Answer a real call");
  await cardOnScreen(page);
  await shot(page, "phone-02-mic");
  await next(page).click();
  await expect(title(page)).toHaveText("Three demo calls");
  await cardOnScreen(page);
  await shot(page, "phone-03-demos");
  await expect(page.getByRole("button", { name: "Replay the guided tour" })).toBeVisible();
});
