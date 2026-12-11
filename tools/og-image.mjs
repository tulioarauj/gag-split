// Gera a miniatura de compartilhamento (Open Graph, 1200x630) em apps/web/public/og-image.jpg.
// Usa o Edge instalado para desenhar com as fontes da marca (Sora e Inter). Uso: npm run og
import { chromium } from 'playwright-core';
import { readFileSync, writeFileSync } from 'node:fs';
import sharp from 'sharp';

const file = p => new URL(p, import.meta.url);
const b64 = p => readFileSync(file(p)).toString('base64');
const logo = b64('../assets/brand/logo.svg');
const sora = b64('../node_modules/@fontsource-variable/sora/files/sora-latin-wght-normal.woff2');
const inter = b64('../node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2');

const html = `<!doctype html><html><head><meta charset="utf-8"><style>
@font-face { font-family: Sora; src: url(data:font/woff2;base64,${sora}) format('woff2'); font-weight: 100 900; }
@font-face { font-family: Inter; src: url(data:font/woff2;base64,${inter}) format('woff2'); font-weight: 100 900; }
* { margin: 0; box-sizing: border-box; }
body { width: 1200px; height: 630px; overflow: hidden; background: #000; color: #fff; font-family: Inter, sans-serif; position: relative; }
.glow { position: absolute; border-radius: 50%; filter: blur(90px); }
.g1 { width: 620px; height: 620px; left: -160px; top: -180px; background: rgba(106, 13, 173, .55); }
.g2 { width: 520px; height: 520px; right: -140px; bottom: -220px; background: rgba(255, 0, 127, .32); }
.wrap { position: relative; display: flex; align-items: center; gap: 64px; height: 100%; padding: 0 88px; }
.logo { width: 300px; height: 300px; flex: none; filter: drop-shadow(0 18px 48px rgba(255, 0, 127, .35)); }
h1 { font: 800 92px/1 Sora, sans-serif; letter-spacing: -0.04em; }
.slogan { font: 700 44px/1.15 Sora, sans-serif; letter-spacing: -0.02em; margin-top: 22px; }
.slogan b { color: #ffd700; font-weight: 700; }
.tag { margin-top: 30px; font-size: 28px; color: #d9c7f2; }
.tag span { color: #ff4fa3; font-weight: 600; }
.url { position: absolute; right: 88px; bottom: 44px; font: 600 22px Inter, sans-serif; color: #9a8bb0; letter-spacing: .02em; }
.bar { position: absolute; left: 0; right: 0; bottom: 0; height: 8px; background: linear-gradient(90deg, #6a0dad, #b0109a 55%, #ff007f); }
</style></head><body>
<div class="glow g1"></div><div class="glow g2"></div>
<div class="wrap">
  <img class="logo" src="data:image/svg+xml;base64,${logo}" alt="">
  <div>
    <h1>GagSplit</h1>
    <p class="slogan">Dívida paga.<br><b>Diva plena.</b> ✨</p>
    <p class="tag">Amiga, eu te amo, <span>mas me paga.</span> 💅</p>
  </div>
</div>
<p class="url">gag-split.web.app</p>
<div class="bar"></div>
</body></html>`;

const browser = await chromium.launch({ channel: 'msedge' });
const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
await page.setContent(html, { waitUntil: 'load' });
await page.evaluate(() => document.fonts.ready);
const shot = await page.screenshot({ type: 'png' });
await browser.close();
// JPEG de boa qualidade: menor (o WhatsApp ignora miniaturas acima de ~300 KB)
const out = await sharp(shot).jpeg({ quality: 86, mozjpeg: true }).toBuffer();
writeFileSync(file('../apps/web/public/og-image.jpg'), out);
console.log('ok og-image.jpg', Math.round(out.length / 1024), 'KB');
