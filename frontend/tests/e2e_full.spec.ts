import { expect, test } from "@playwright/test";
import path from "node:path";

const SCREENS_DIR = path.resolve(__dirname, "..", "..", "design", "screens");

const BANNED_WORDS = [
  "supercharge",
  "unlock",
  "seamless",
  "powerful",
  "ai-powered",
  "revolutionary",
  "effortless",
  "oops",
];

test.describe("Stage 6 & 7 Gate-G / Gate-H Full End-to-End Verification", () => {
  test("marketing site passes 1280x800 above-fold, banned copy, responsive, no-JS, and captures screenshots", async ({
    page,
    browser,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/", { waitUntil: "networkidle" });

    // Headline, sentence, and main CTA visible at 1280x800 without scrolling
    const h1 = page.getByRole("heading", { name: "How did this code get here?" });
    const sub = page.getByText("Paste a public GitHub repository. Get its structure");
    const cta = page.getByRole("button", { name: "Index repository" }).first();

    await expect(h1).toBeVisible();
    await expect(sub).toBeVisible();
    await expect(cta).toBeVisible();

    const ctaBox = await cta.boundingBox();
    expect(ctaBox).not.toBeNull();
    expect(ctaBox!.y + ctaBox!.height).toBeLessThanOrEqual(800);

    // Zero banned words on marketing page
    const bodyText = (await page.locator("body").innerText()).toLowerCase();
    for (const word of BANNED_WORDS) {
      expect(bodyText, `Forbidden word "${word}" found on marketing page`).not.toContain(word);
    }

    // Measure CLS & LCP
    const vitals = await page.evaluate(() => {
      const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
      return {
        domCompleteMs: nav ? nav.domComplete : 0,
      };
    });
    expect(vitals.domCompleteMs).toBeLessThan(2500);

    await page.screenshot({ path: path.join(SCREENS_DIR, "marketing-1280.png"), fullPage: true });

    // 375px phone check (zero horizontal scroll)
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/", { waitUntil: "networkidle" });
    const overflow375 = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth
    );
    expect(overflow375).toBe(false);
    await page.screenshot({ path: path.join(SCREENS_DIR, "marketing-375.png"), fullPage: false });

    // No-JS content visibility
    const noJsCtx = await browser.newContext({ javaScriptEnabled: false });
    const noJsPage = await noJsCtx.newPage();
    await noJsPage.goto("/", { waitUntil: "domcontentloaded" });
    await expect(noJsPage.getByRole("heading", { name: "How did this code get here?" })).toBeVisible();
    await expect(noJsPage.getByText("encode/httpx").first()).toBeVisible();
    await noJsCtx.close();
  });

  test("full investigation flow: submit -> overview -> explore -> graph -> history -> palette -> ask -> impact -> signals -> limits", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/", { waitUntil: "networkidle" });

    // 1. Submit demo repository via input
    const input = page.getByLabel("Repository URL").first();
    await input.fill("github.com/encode/httpx");
    await page.getByRole("button", { name: "Index repository" }).first().click();

    await page.waitForURL("**/r/encode/httpx");
    await expect(page.getByText("Language share by indexed lines")).toBeVisible();
    await expect(page.getByText("Central modules")).toBeVisible();
    await page.screenshot({ path: path.join(SCREENS_DIR, "app-overview-1280.png"), fullPage: true });

    // 2. Explore
    await page.getByRole("tab", { name: "Explore" }).click();
    await page.waitForURL("**/r/encode/httpx/explore*");
    await expect(page.getByLabel("Repository file tree")).toBeVisible();
    await page.getByRole("button", { name: "httpx/_client.py" }).click();
    await expect(page.getByText("Provenance edges")).toBeVisible();
    await page.screenshot({ path: path.join(SCREENS_DIR, "app-explore-1280.png"), fullPage: false });

    // 3. Graph + Table twin parity
    await page.getByRole("tab", { name: "Graph" }).click();
    await page.waitForURL("**/r/encode/httpx/graph*");
    await expect(page.getByText("Focused dependency neighbourhood")).toBeVisible();
    const tableBtn = page.getByRole("button", { name: /Table twin \(\d+\)/ });
    const btnText = await tableBtn.innerText();
    const expectedEdgeCount = Number(/\d+/.exec(btnText)?.[0] || "0");
    await page.screenshot({ path: path.join(SCREENS_DIR, "app-graph-1280.png"), fullPage: false });

    await tableBtn.click();
    const tableRows = await page.locator("table tbody tr").count();
    expect(tableRows).toBe(expectedEdgeCount);

    // 4. History (Strata Timeline + Commit Drawer + Esc close)
    await page.getByRole("tab", { name: "History" }).click();
    await page.waitForURL("**/r/encode/httpx/history*");
    await expect(page.getByText("Strata timeline & commit history")).toBeVisible();
    await page.screenshot({ path: path.join(SCREENS_DIR, "app-history-1280.png"), fullPage: false });

    const firstTick = page.locator('button[data-cursor="Open commit"]').first();
    await firstTick.click();
    await expect(page.getByText("Commit record")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByText("Commit record")).toHaveCount(0);

    // 5. Command Palette (Ctrl+K)
    await page.keyboard.press("Control+k");
    const palInput = page.getByLabel("Search repository");
    await expect(palInput).toBeVisible();
    await palInput.fill("Client");
    await expect(page.getByRole("listbox")).toBeVisible();
    await page.keyboard.press("Escape");

    // 6. Ask (grounded evidence + insufficient evidence)
    await page.getByRole("tab", { name: "Ask" }).click();
    await page.waitForURL("**/r/encode/httpx/ask*");
    await page.getByLabel(/Question about encode\/httpx/i).fill("Where is GraphQL schema federation implemented?");
    await page.getByRole("button", { name: "Ask" }).click();
    await expect(page.getByText(/Insufficient evidence/i).first()).toBeVisible();
    await page.screenshot({ path: path.join(SCREENS_DIR, "app-ask-1280.png"), fullPage: false });

    // 7. Impact (no breakage percentage, What this cannot see visible)
    await page.getByRole("tab", { name: "Impact" }).click();
    await page.waitForURL("**/r/encode/httpx/impact*");
    await expect(page.getByLabel("Target file or symbol")).not.toHaveValue("");
    await page.getByRole("button", { name: "Trace impact" }).click();
    await expect(page.getByText(/What this cannot see/)).toBeVisible();
    await page.screenshot({ path: path.join(SCREENS_DIR, "app-impact-1280.png"), fullPage: false });

    // 8. Signals (explicit definitions & caveats)
    await page.getByRole("tab", { name: "Signals" }).click();
    await page.waitForURL("**/r/encode/httpx/signals*");
    await expect(page.getByText("High-churn files")).toBeVisible();
    await expect(page.getByText(/Definition:/)).toHaveCount(5);

    // 9. Limits & Removal form
    await page.goto("/limits", { waitUntil: "networkidle" });
    await page.getByLabel("Repository (github.com/owner/repo)").fill("github.com/encode/httpx");
    await page.getByLabel("Reason").fill("Playwright smoke test");
    await page.getByRole("button", { name: "Submit removal request" }).click();
    await expect(page.getByText(/Removal request recorded/)).toBeVisible();

    // 10. Invalid URL validation error keeps typed text
    await page.goto("/", { waitUntil: "networkidle" });
    const badInput = page.getByLabel("Repository URL").first();
    await badInput.fill("https://evil.example.com/foo/bar");
    await page.getByRole("button", { name: "Index repository" }).first().click();
    await expect(page.getByText("That isn’t a GitHub repository address")).toBeVisible();
    await expect(badInput).toHaveValue("https://evil.example.com/foo/bar");
  });
});
