import fs from "node:fs";
import { chromium } from "playwright";
import { config } from "../src/config.js";

const outDir = "recon/chromium";
fs.mkdirSync(outDir, { recursive: true });

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({
  viewport: { width: 1365, height: 900 },
  userAgent: "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126 Safari/537.36"
});

const requests = [];
const responses = [];
const consoleLogs = [];

page.on("request", (request) => {
  const url = request.url();
  if (url.includes("solharvest") || url.includes("railway") || url.includes("helius")) {
    requests.push({ method: request.method(), url });
  }
});

page.on("response", (response) => {
  const url = response.url();
  if (url.includes("solharvest") || url.includes("railway") || url.includes("helius")) {
    responses.push({ status: response.status(), url });
  }
});

page.on("console", (message) => {
  consoleLogs.push({ type: message.type(), text: message.text().slice(0, 500) });
});

await page.goto("https://www.solharvest.xyz/", { waitUntil: "domcontentloaded" });
await page.evaluate((token) => {
  if (token) localStorage.setItem("solharvest_token", token);
}, config.token);
await page.goto("https://www.solharvest.xyz/how-it-works", { waitUntil: "networkidle" });
await page.screenshot({ path: `${outDir}/how-it-works.png`, fullPage: true });
const docsText = await page.locator("body").innerText();

await page.goto("https://www.solharvest.xyz/", { waitUntil: "networkidle" });
await page.screenshot({ path: `${outDir}/game.png`, fullPage: true });
const gameText = await page.locator("body").innerText();

const result = {
  inspectedAt: new Date().toISOString(),
  requests,
  responses,
  consoleLogs,
  docsText: docsText.slice(0, 5000),
  gameText: gameText.slice(0, 5000)
};

fs.writeFileSync(`${outDir}/inspect.json`, `${JSON.stringify(result, null, 2)}\n`);
await browser.close();

console.log(JSON.stringify({
  ok: true,
  requests: requests.length,
  responses: responses.length,
  consoleLogs: consoleLogs.length,
  outputs: [`${outDir}/inspect.json`, `${outDir}/how-it-works.png`, `${outDir}/game.png`]
}, null, 2));
