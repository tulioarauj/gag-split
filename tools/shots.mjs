// Prints de telas para revisão visual (usa o Edge instalado; não baixa navegador).
// Uso: node tools/shots.mjs <url> <saida-sem-extensao> [script-de-passos.mjs]
import { chromium } from 'playwright-core';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [url, out, steps] = process.argv.slice(2);
const browser = await chromium.launch({ channel: 'msedge' });
const sizes = { mobile: { width: 390, height: 844, isMobile: true, deviceScaleFactor: 2 }, desktop: { width: 1280, height: 800 } };
for (const [name, vp] of Object.entries(sizes)) {
  const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: vp.deviceScaleFactor ?? 1, isMobile: !!vp.isMobile, hasTouch: !!vp.isMobile, locale: 'pt-BR' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(url, { waitUntil: 'networkidle' });
  if (steps) await (await import(pathToFileURL(resolve(steps)).href)).default(page);
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${out}-${name}.png` });
  if (errors.length) console.log(name, 'ERROS:', errors.join('\n'));
  await ctx.close();
}
await browser.close();
console.log('ok');
