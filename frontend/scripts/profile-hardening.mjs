import { chromium } from "@playwright/test";
import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const out = resolve("../design/screens/hardening");
await mkdir(out, { recursive: true });
const server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1", "-p", "3187"], { stdio: "ignore" });
let browser;
try {
  const base = "http://127.0.0.1:3187";
  let ready = false;
  for (let i = 0; i < 60; i++) {
    try { if ((await fetch(base)).ok) { ready = true; break; } } catch {}
    await new Promise(resolve => setTimeout(resolve, 500));
  }
  if (!ready) throw new Error("Local production server did not start");
  browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await page.addInitScript(() => {
    window.longTasks = [];
    try { new PerformanceObserver(list => window.longTasks.push(...list.getEntries().map(e => e.duration))).observe({ type: "longtask", buffered: true }); } catch {}
  });
  for (const [path, name] of [["/", "home"], ["/limits", "limits"], ["/r/encode/httpx", "graph"]]) {
    await page.goto(base + path);
    if (name === "graph") await page.getByRole("img", { name: /Architecture graph for/ }).waitFor();
    await page.screenshot({ path: resolve(out, name + ".png") });
  }
  const graph = page.getByRole("img", { name: /Architecture graph for/ });
  const node = graph.locator("[data-graph-interactive]").first();
  const start = Date.now();
  await node.hover();
  const hoverMs = Date.now() - start;
  const clickStart = Date.now();
  await node.click();
  await page.getByLabel("Component inspector").waitFor();
  const selectionMs = Date.now() - clickStart;
  const longTasks = await page.evaluate(() => window.longTasks);
  await writeFile(resolve(out, "profile.json"), JSON.stringify({ viewport: "1280x800", repository: "encode/httpx", hoverMs, selectionMs, longTasks, note: "Single local Chromium run including Playwright action overhead; no comparable baseline captured." }, null, 2));
} finally {
  await browser?.close();
  server.kill();
}
