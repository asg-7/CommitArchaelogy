import { expect, test } from "@playwright/test";

for (const repo of ["encode/httpx", "fastapi/full-stack-fastapi-template"]) {
  test(`indexed demo graph and interactions: ${repo}`, async ({ page }, testInfo) => {
    await page.addInitScript(() => {
      const w = window as Window & { longTasks?: number[] };
      w.longTasks = [];
      if (typeof PerformanceObserver !== "undefined") {
        try {
          new PerformanceObserver(list => {
            for (const entry of list.getEntries()) w.longTasks?.push(entry.duration);
          }).observe({ type: "longtask", buffered: true });
        } catch { /* Long task API may be unavailable. */ }
      }
    });
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    const start = Date.now();
    await page.goto(`/r/${repo}`);
    const graph = page.getByRole("img", { name: /Architecture graph for/ });
    await expect(graph).toBeVisible({ timeout: 30000 });
    const nodes = graph.locator("[data-graph-interactive]");
    expect(await nodes.count()).toBeGreaterThan(2);
    await expect(graph.locator("text")).toHaveCount((await nodes.count()) * 2);
    expect(await graph.locator(".ca-arch-idle-flow").count()).toBe(0);
    const positions = await nodes.evaluateAll(els => els.map(el => el.getAttribute("transform")));
    expect(await graph.locator(".ca-arch-pulse-beam").count()).toBe(0);
    await nodes.first().hover();
    expect(await graph.locator(".ca-arch-pulse-beam").count()).toBeGreaterThan(0);
    await nodes.first().click();
    await expect(page.getByLabel("Component inspector")).toBeVisible();
    expect(await graph.locator(".ca-arch-pulse-beam").count()).toBeGreaterThan(0);
    const after = await nodes.evaluateAll(els => els.map(el => el.getAttribute("transform")));
    expect(after).toEqual(positions);
    await page.getByLabel("Component inspector").getByRole("button", { name: "Why does this exist?" }).click();
    await expect(page.getByLabel("Component inspector").getByText("Why does this exist?", { exact: true })).toBeVisible();
    await page.getByLabel("Component inspector").getByRole("button", { name: /Back to/ }).first().click();
    await page.getByRole("tab", { name: "Structure" }).focus();
    await page.keyboard.press("ArrowRight");
    await expect(page.getByRole("tab", { name: "Investigation" })).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("Home");
    await expect(graph).toBeVisible();
    await page.getByLabel("Repository introduction").scrollIntoViewIfNeeded();
    await expect(page.getByLabel("Repository introduction")).toContainText(repo);
    expect(errors).toEqual([]);
    await testInfo.attach("profile", {
      body: JSON.stringify({ repo, elapsedMs: Date.now() - start,
        longTasks: await page.evaluate(() => (window as Window & { longTasks?: number[] }).longTasks || []) }),
      contentType: "application/json",
    });
  });
}

test("reduced motion disables edge animation", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/r/encode/httpx");
  const graph = page.getByRole("img", { name: /Architecture graph for/ });
  await graph.locator("[data-graph-interactive]").first().hover();
  const animation = await graph.locator(".ca-arch-pulse-beam").first().evaluate(el => getComputedStyle(el).animationName);
  expect(animation).toBe("none");
});
