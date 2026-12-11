// Gera os ícones do PWA a partir de assets/brand/logo.svg (npm run icons).
// - icon-*.png: o logo inteiro (cantos arredondados, fundo transparente fora deles)
// - icon-maskable-*.png: fundo preto até a borda e o logo em 80% (zona segura do Android)
// - apple-touch-icon.png: fundo preto, sem transparência (o iOS arredonda sozinho)
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import sharp from 'sharp';

const src = readFileSync(new URL('../assets/brand/logo.svg', import.meta.url));
const out = new URL('../apps/web/public/', import.meta.url);
mkdirSync(out, { recursive: true });
const png = (buf, size) => sharp(buf, { density: 384 }).resize(size, size).png({ compressionLevel: 9 }).toBuffer();

// Versão sem cantos arredondados para maskable/apple (o sistema aplica a máscara)
const square = Buffer.from(String(src).replace('rx="112"', 'rx="0"'));

async function maskable(size) {
  const inner = Math.round(size * 0.8);
  const logo = await png(square, inner);
  return sharp({ create: { width: size, height: size, channels: 4, background: '#000000ff' } })
    .composite([{ input: logo, gravity: 'center' }]).png({ compressionLevel: 9 }).toBuffer();
}

const jobs = {
  'icon-192.png': () => png(src, 192),
  'icon-512.png': () => png(src, 512),
  'favicon-32.png': () => png(src, 32),
  'icon-maskable-192.png': () => maskable(192),
  'icon-maskable-512.png': () => maskable(512),
  'apple-touch-icon.png': async () => sharp(await png(square, 180)).flatten({ background: '#000000' }).png().toBuffer(),
};
for (const [name, make] of Object.entries(jobs)) {
  writeFileSync(new URL(name, out), await make());
  console.log('ok', name);
}
writeFileSync(new URL('favicon.svg', out), src);
console.log('ok favicon.svg');
