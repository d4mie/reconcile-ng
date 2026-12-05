import { chromium } from "playwright";
const [path, theme, w, h, out, n] = process.argv.slice(2);
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: +w, height: +h }, deviceScaleFactor: 2 });
await ctx.addInitScript((t) => localStorage.setItem("wtc-theme", t), theme);
const page = await ctx.newPage();
await page.goto("http://localhost:3400" + path, { waitUntil: "networkidle" });
await page.waitForTimeout(900);
const H = await page.evaluate(() => document.documentElement.scrollHeight);
const count = Math.min(+n || 99, Math.ceil(H / +h));
for (let i = 0; i < count; i++) {
  await page.evaluate((y) => window.scrollTo(0, y), i * (+h - 60));
  await page.waitForTimeout(250);
  await page.screenshot({ path: `${out}-${i}.png` });
}
console.log("height", H, "slices", count, "overflow", await page.evaluate(() => document.documentElement.scrollWidth - innerWidth));
await browser.close();
