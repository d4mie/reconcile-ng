import { chromium } from "playwright";
const base = "http://localhost:3400";
const pages = (process.env.PAGES || "/").split(",");
const outPrefix = process.env.OUT || "/tmp/wtc";
const full = process.env.FULL === "1";
const browser = await chromium.launch();
const results = [];
for (const [vw, vh, tag] of [[1440, 900, "desk"], [390, 844, "mob"]]) {
  for (const theme of ["dark", "light"]) {
    const ctx = await browser.newContext({ viewport: { width: vw, height: vh }, deviceScaleFactor: 1 });
    await ctx.addInitScript((t) => localStorage.setItem("wtc-theme", t), theme);
    const page = await ctx.newPage();
    const errors = [];
    page.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") errors.push(m.text().slice(0, 300)); });
    page.on("pageerror", (e) => errors.push("PAGEERROR " + e.message));
    for (const p of pages) {
      await page.goto(base + p, { waitUntil: "networkidle" });
      await page.waitForTimeout(900);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      const name = `${outPrefix}-${p.replace(/[^a-z0-9]+/gi, "_")}-${tag}-${theme}.png`;
      await page.screenshot({ path: name, fullPage: full });
      results.push({ name, overflow, errors: [...errors] });
      errors.length = 0;
    }
    await ctx.close();
  }
}
await browser.close();
console.log(JSON.stringify(results, null, 1));
