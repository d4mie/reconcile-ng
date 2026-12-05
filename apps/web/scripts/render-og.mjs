// Renders public/og.png (1200x630) and app/apple-icon.png (180x180) from HTML.
// Made with code, not an image model. Run: node scripts/render-og.mjs
import { chromium } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');
const icon = readFileSync(join(root, 'app', 'icon.svg'), 'utf8');
// Fonts are inlined as data URLs; a page set with setContent cannot read file:// URLs.
const font = (pkg, file) => readFileSync(join(root, '..', '..', 'node_modules', '@fontsource-variable', pkg, 'files', file)).toString('base64');
const geist = `data:font/woff2;base64,${font('geist', 'geist-latin-wght-normal.woff2')}`;
const geistMono = `data:font/woff2;base64,${font('geist-mono', 'geist-mono-latin-wght-normal.woff2')}`;

// Figures from the synthetic sample run (samples/expected-exceptions.json, as of 2026-11-07).
const bars = [
  ['Ledger', 181900], ['Processor', -72500], ['Bank', -525317], ['Dupes', 713027],
  ['Fees', -900], ['Amount', 500], ['Partial', -5000], ['Transfers', 67500],
];

function waterfall() {
  const W = 486, H = 250, top = 20, bottom = 40;
  let run = 0;
  const steps = bars.map(([label, v]) => { const from = run; run += v; return { label, from, to: run }; });
  steps.push({ label: 'Net', from: 0, to: run, net: true });
  const vals = steps.flatMap((s) => [s.from, s.to, 0]);
  const min = Math.min(...vals) * 1.1, max = Math.max(...vals) * 1.15;
  const y = (v) => top + ((max - v) / (max - min)) * (H - top - bottom);
  const slot = W / steps.length, bw = slot * 0.56;
  return `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">
    <line x1="0" x2="${W}" y1="${y(0)}" y2="${y(0)}" stroke="rgba(255,255,255,.16)"/>
    ${steps.map((s, i) => {
      const x = i * slot + (slot - bw) / 2, t = y(Math.max(s.from, s.to)), h = Math.max(3, Math.abs(y(s.from) - y(s.to)));
      const d = s.to - s.from;
      const fill = s.net ? '#34e0a1' : d < 0 ? '#ff6b81' : '#f5b94d';
      return `<rect x="${x}" y="${t}" width="${bw}" height="${h}" rx="5" fill="${fill}" opacity="${s.net ? 1 : 0.85}"/>
        <text x="${x + bw / 2}" y="${H - 14}" text-anchor="middle" fill="#96a2ae" font-size="12" font-family="Geist">${s.label}</text>`;
    }).join('')}
  </svg>`;
}

const html = `<!doctype html><html><head><style>
@font-face{font-family:Geist;src:url('${geist}') format('woff2');font-weight:100 900}
@font-face{font-family:'Geist Mono';src:url('${geistMono}') format('woff2');font-weight:100 900}
*{box-sizing:border-box;margin:0}
body{width:1200px;height:630px;background:#05070a;color:#e6ebf0;font-family:Geist;overflow:hidden;position:relative}
.glow{position:absolute;inset:0;background:radial-gradient(700px 420px at 8% -10%,rgba(16,185,129,.32),transparent 70%),radial-gradient(600px 400px at 100% 0%,rgba(56,189,248,.12),transparent 70%)}
.grid{position:absolute;inset:0;background-image:linear-gradient(rgba(255,255,255,.05) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,.05) 1px,transparent 1px);background-size:56px 56px;-webkit-mask-image:radial-gradient(ellipse 80% 70% at 30% 0%,#000 20%,transparent 75%)}
.wrap{position:absolute;inset:0;padding:64px 68px;display:grid;grid-template-columns:1fr 540px;align-items:start;gap:40px}
.brand{display:flex;align-items:center;gap:14px;font-size:30px;font-weight:650;letter-spacing:-.02em;color:#fff}
.brand svg{width:56px;height:56px}
.ng{font:600 15px 'Geist Mono';color:#34e0a1;background:rgba(52,224,161,.12);padding:3px 8px;border-radius:7px;letter-spacing:.06em}
h1{margin-top:52px;font-size:56px;line-height:1.02;letter-spacing:-.045em;font-weight:650;color:#fff}
h1 span{background:linear-gradient(100deg,#8af5cf,#34e0a1);-webkit-background-clip:text;color:transparent}
p.sub{margin-top:22px;font-size:22px;line-height:1.45;color:#96a2ae;max-width:520px}
.chips{display:flex;gap:8px;margin-top:30px;flex-wrap:wrap}
.chip{font:600 13px Geist;letter-spacing:.06em;text-transform:uppercase;padding:7px 12px;border-radius:999px}
.card{align-self:center;padding:26px 26px 18px;border-radius:26px;background:linear-gradient(180deg,rgba(255,255,255,.07),rgba(255,255,255,.02));box-shadow:inset 0 1px 0 rgba(255,255,255,.1),inset 0 0 0 1px rgba(255,255,255,.08),0 40px 100px -30px rgba(0,0,0,.9)}
.eyebrow{font:600 12px Geist;letter-spacing:.16em;text-transform:uppercase;color:#96a2ae}
.net{font:600 52px 'Geist Mono';letter-spacing:-.05em;color:#f5b94d;margin:6px 0 10px}
.foot{position:absolute;left:68px;bottom:40px;font:500 15px 'Geist Mono';color:#6b7682}
</style></head><body><div class="glow"></div><div class="grid"></div>
<div class="wrap"><div>
<div class="brand">${icon.replace('<svg', '<svg width="56" height="56"')}Reconcile <span class="ng">NG</span></div>
<h1>Find the naira that <span>didn&rsquo;t add up.</span></h1>
<p class="sub">Processor settlements, bank statement and ledger, matched in your browser. Missing, doubled, short or stuck, in naira.</p>
<div class="chips"><span class="chip" style="color:#ff6b81;background:rgba(255,107,129,.13)">Missing</span><span class="chip" style="color:#b8a6ff;background:rgba(184,166,255,.14)">Duplicates</span><span class="chip" style="color:#f5b94d;background:rgba(245,185,77,.13)">Fees</span><span class="chip" style="color:#f5b94d;background:rgba(245,185,77,.13)">Stuck transfers</span></div>
</div>
<div class="card"><div class="eyebrow">Net variance · synthetic sample</div><div class="net">₦359,210.00</div>${waterfall()}</div></div>
<div class="foot">d4mie.github.io/reconcile-ng</div>
</body></html>`;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
await page.setContent(html, { waitUntil: 'load' });
await page.evaluate('document.fonts.ready'); // runs in the page
await page.screenshot({ path: join(root, 'public', 'og.png') });
const iconPage = await browser.newPage({ viewport: { width: 180, height: 180 } });
await iconPage.setContent(`<body style="margin:0">${icon.replace('<svg', '<svg width="180" height="180"')}</body>`);
await iconPage.screenshot({ path: join(root, 'app', 'apple-icon.png'), omitBackground: true });
await browser.close();
console.log('wrote public/og.png and app/apple-icon.png');
