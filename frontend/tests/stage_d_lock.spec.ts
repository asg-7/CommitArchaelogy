import { expect, test } from "@playwright/test";
import path from "node:path";

const SCREENS_DIR = path.resolve(__dirname, "..", "..", "design", "screens");

test.describe("Stage D Design Lock & Motion Gate-D0", () => {
  test("captures 375/768/1280/1920 screenshots with zero horizontal overflow", async ({ page }) => {
    for (const width of [375, 768, 1280, 1920]) {
      const height = width === 375 ? 812 : width === 768 ? 1024 : width === 1280 ? 800 : 1080;
      await page.setViewportSize({ width, height });
      await page.goto("/design-lock", { waitUntil: "networkidle" });

      const overflow = await page.evaluate(() => {
        return document.documentElement.scrollWidth > window.innerWidth;
      });
      expect(overflow, `Horizontal overflow detected at width ${width}`).toBe(false);

      await page.screenshot({
        path: path.join(SCREENS_DIR, `design-lock-${width}.png`),
        fullPage: true,
      });
    }
  });

  test("M-01 cursor follower transitions states on mouse and is absent on touch", async ({
    browser,
  }) => {
    // Desktop fine pointer
    const ctxDesktop = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await ctxDesktop.newPage();
    await page.goto("/design-lock", { waitUntil: "networkidle" });

    // Hover over region -> idle
    await page.mouse.move(100, 120);
    await expect(page.locator(".ca-context-cursor")).toHaveAttribute("data-state", "idle");

    // Hover over labelled button -> labelled
    const targetBtn = page.getByRole("button", { name: "Context cursor target" });
    await targetBtn.hover();
    await expect(page.locator(".ca-context-cursor")).toHaveAttribute("data-state", "labelled");
    await expect(page.locator(".ca-context-cursor-chip")).toHaveText("Expand neighbours");

    // Pointer down -> pressed
    await page.mouse.down();
    await expect(page.locator(".ca-context-cursor")).toHaveAttribute("data-state", "pressed");
    await page.mouse.up();

    // Hover over input -> hidden
    await page.getByLabel("Repository URL").hover();
    await expect(page.locator(".ca-context-cursor")).toHaveAttribute("data-state", "hidden");
    await ctxDesktop.close();

    // Touch / coarse pointer -> absent
    const ctxTouch = await browser.newContext({
      viewport: { width: 375, height: 812 },
      hasTouch: true,
    });
    const touchPage = await ctxTouch.newPage();
    await touchPage.goto("/design-lock", { waitUntil: "networkidle" });
    await expect(touchPage.locator(".ca-context-cursor")).toHaveCount(0);
    await ctxTouch.close();
  });

  test("content remains visible with JS disabled and under reduced motion", async ({ browser }) => {
    const ctxNoJs = await browser.newContext({ javaScriptEnabled: false });
    const pageNoJs = await ctxNoJs.newPage();
    await pageNoJs.goto("/design-lock", { waitUntil: "domcontentloaded" });
    await expect(pageNoJs.getByRole("heading", { name: "How did this code get here?" })).toBeVisible();
    await expect(pageNoJs.getByText("c4600744 · feat: add auth service")).toBeVisible();
    await ctxNoJs.close();

    const ctxReduced = await browser.newContext({ reducedMotion: "reduce" });
    const pageReduced = await ctxReduced.newPage();
    await pageReduced.goto("/design-lock", { waitUntil: "networkidle" });
    await expect(pageReduced.getByText("c4600744 · feat: add auth service")).toBeVisible();
    await ctxReduced.close();
  });
});
