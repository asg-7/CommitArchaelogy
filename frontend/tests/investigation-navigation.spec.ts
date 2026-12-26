import { expect, test } from "@playwright/test";

test("quick investigations respond to the pointer and open their destination", async ({ page }) => {
  await page.goto("/r/encode/httpx");
  await page.getByRole("tab", { name: "Investigation" }).click();
  const link = page.getByRole("link", { name: /How does httpx work/ });
  await expect(link).toBeVisible();
  const box = await link.boundingBox();
  expect(box).not.toBeNull();
  await page.mouse.move(box!.x + box!.width * 0.85, box!.y + box!.height * 0.7);
  await expect.poll(() => link.evaluate(el => (el as HTMLElement).style.getPropertyValue("--pull-x"))).not.toBe("");
  await link.click();
  await expect(page).toHaveURL(/\/r\/encode\/httpx\/ask\?q=/);
  await expect(page.getByLabel("Question about encode/httpx")).toHaveValue("How does httpx work?");
});

test("impact and signals links navigate by keyboard", async ({ page }) => {
  await page.goto("/r/encode/httpx");
  await page.getByRole("tab", { name: "Investigation" }).click();
  const impact = page.getByRole("link", { name: "Trace dependency impact" });
  await impact.focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/impact$/);
  await page.goBack();
  await page.getByRole("tab", { name: "Investigation" }).click();
  await page.getByRole("link", { name: "View codebase signals" }).click();
  await expect(page).toHaveURL(/\/signals$/);
});

test("reduced motion keeps quick links usable without magnetic movement", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/r/encode/httpx");
  await page.getByRole("tab", { name: "Investigation" }).click();
  const link = page.getByRole("link", { name: "Trace dependency impact" });
  await link.hover();
  expect(await link.evaluate(el => (el as HTMLElement).style.getPropertyValue("--pull-x"))).toBe("");
  await link.click();
  await expect(page).toHaveURL(/\/impact$/);
});
