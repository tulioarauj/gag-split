// Ajustar a foto de perfil: a foto aparece atrás de um círculo; a pessoa arrasta para posicionar e ajusta o zoom
// (controle deslizante, pinça no celular, roda do mouse ou teclado). Só o que está dentro do círculo é salvo,
// em JPEG quadrado. Mesmo componente do Xilo Lib (public/js/cropper.js), com o visual do GagSplit.
// Fica fora do React de propósito: abre por cima de tudo (inclusive da folha "Sua foto") e devolve uma Promise.

export const ZOOM_MAX = 4;

/** Posição da imagem (canto superior esquerdo, relativo à moldura) que não deixa sobrar espaço vazio na moldura. */
export function clampOffset(x: number, y: number, w: number, h: number, k: number, S: number) {
  const minX = S - w * k, minY = S - h * k;
  return { x: Math.min(0, Math.max(minX, x)), y: Math.min(0, Math.max(minY, y)) };
}

/** Escala que cobre a moldura com o lado menor da imagem (zoom 1). */
export const coverScale = (w: number, h: number, S: number) => S / Math.min(w, h);

/** Novo canto da imagem ao mudar a escala de k0 para k1 mantendo o ponto (cx, cy) da moldura parado. */
export function zoomAround(x: number, y: number, k0: number, k1: number, cx: number, cy: number) {
  return { x: cx - (cx - x) * (k1 / k0), y: cy - (cy - y) * (k1 / k0) };
}

/** Parte da imagem original que está na moldura (+ 0 troca -0 por 0). */
export function sourceRect(x: number, y: number, k: number, S: number) {
  return { sx: -x / k + 0, sy: -y / k + 0, size: S / k };
}

/** Abre o ajuste. Devolve um JPEG quadrado (até `side` px) ou null se a pessoa cancelar. Rejeita se a imagem não abrir. */
export function openCropper(file: Blob, side = 512): Promise<Blob | null> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.decoding = 'async';
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('decode')); };
    img.onload = () => {
      const w = img.naturalWidth, h = img.naturalHeight;
      const back = document.activeElement as HTMLElement | null;
      const root = document.createElement('div');
      root.className = 'crop';
      root.setAttribute('role', 'dialog');
      root.setAttribute('aria-modal', 'true');
      root.setAttribute('aria-labelledby', 'crop-title');
      root.innerHTML = `<div class="crop__box"><h2 id="crop-title" class="crop__title">Ajustar foto</h2>
        <p class="crop__hint">Arraste para posicionar. Use o zoom para aproximar.</p>
        <div class="crop__frame" role="group" tabindex="0" aria-label="Foto: use as setas para mover e + ou - para o zoom"><div class="crop__ring" aria-hidden="true"></div></div>
        <label class="crop__zoom"><span>Zoom</span><input type="range" min="1" max="${ZOOM_MAX}" step="0.01" value="1"></label>
        <div class="crop__actions"><button type="button" class="btn btn--ghost crop__cancel">Cancelar</button><button type="button" class="btn btn--primary crop__use">Usar foto</button></div></div>`;
      const frame = root.querySelector<HTMLElement>('.crop__frame')!, range = root.querySelector<HTMLInputElement>('input')!;
      img.alt = '';
      img.draggable = false;
      frame.insertBefore(img, root.querySelector('.crop__ring'));
      document.body.appendChild(root);

      let S = frame.clientWidth, base = coverScale(w, h, S), z = 1, k = base;
      let pos = clampOffset((S - w * k) / 2, (S - h * k) / 2, w, h, k, S);
      const draw = () => { img.style.width = `${w * k}px`; img.style.height = `${h * k}px`; img.style.transform = `translate(${pos.x}px, ${pos.y}px)`; };
      const setZoom = (nz: number, cx = S / 2, cy = S / 2) => {
        z = Math.min(ZOOM_MAX, Math.max(1, nz));
        const k1 = base * z, p = zoomAround(pos.x, pos.y, k, k1, cx, cy);
        k = k1; pos = clampOffset(p.x, p.y, w, h, k, S); range.value = String(z); draw();
      };
      const move = (dx: number, dy: number) => { pos = clampOffset(pos.x + dx, pos.y + dy, w, h, k, S); draw(); };
      draw();

      // Arrastar (1 dedo ou mouse) e pinça (2 dedos)
      const pts = new Map<number, { x: number; y: number }>();
      let pinch: { d: number; z: number } | null = null;
      const local = (e: { clientX: number; clientY: number }) => { const r = frame.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
      const two = () => { const [a, b] = [...pts.values()]; return { a, b, d: Math.hypot(a.x - b.x, a.y - b.y) }; };
      frame.addEventListener('pointerdown', e => { frame.setPointerCapture(e.pointerId); pts.set(e.pointerId, local(e)); if (pts.size === 2) pinch = { d: two().d, z }; });
      frame.addEventListener('pointermove', e => {
        const prev = pts.get(e.pointerId);
        if (!prev) return;
        const cur = local(e); pts.set(e.pointerId, cur);
        if (pts.size === 1) move(cur.x - prev.x, cur.y - prev.y);
        else if (pts.size === 2 && pinch) { const { a, b, d } = two(); setZoom(pinch.z * d / pinch.d, (a.x + b.x) / 2, (a.y + b.y) / 2); }
      });
      const up = (e: PointerEvent) => { pts.delete(e.pointerId); if (pts.size < 2) pinch = null; };
      frame.addEventListener('pointerup', up);
      frame.addEventListener('pointercancel', up);
      frame.addEventListener('wheel', e => { e.preventDefault(); const p = local(e); setZoom(z * Math.exp(-e.deltaY / 500), p.x, p.y); }, { passive: false });
      range.addEventListener('input', () => setZoom(+range.value));
      frame.addEventListener('keydown', e => {
        const step = e.shiftKey ? 40 : 10;
        const m = ({ ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] } as Record<string, number[]>)[e.key];
        if (m) { e.preventDefault(); move(m[0], m[1]); }
        else if (e.key === '+' || e.key === '=') { e.preventDefault(); setZoom(z + 0.1); }
        else if (e.key === '-' || e.key === '_') { e.preventDefault(); setZoom(z - 0.1); }
      });
      // A moldura muda de tamanho se a tela girar: mantém o mesmo enquadramento
      const onResize = () => {
        const S1 = frame.clientWidth;
        if (!S1 || S1 === S) return;
        const f = S1 / S; S = S1; base = coverScale(w, h, S); k = base * z; pos = clampOffset(pos.x * f, pos.y * f, w, h, k, S); draw();
      };
      addEventListener('resize', onResize);

      // Teclas na fase de captura e sem propagar: a folha "Sua foto", que fica embaixo, não fecha nem rouba o foco
      const onKey = (e: KeyboardEvent) => {
        if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); close(null); }
        else if (e.key === 'Tab') {
          e.preventDefault(); e.stopImmediatePropagation();
          const f: HTMLElement[] = [frame, range, ...root.querySelectorAll<HTMLElement>('button')];
          const i = f.indexOf(document.activeElement as HTMLElement);
          f[(i + (e.shiftKey ? f.length - 1 : 1)) % f.length].focus();
        }
      };
      const close = (result: Blob | null) => {
        removeEventListener('resize', onResize); document.removeEventListener('keydown', onKey, true);
        root.remove(); URL.revokeObjectURL(url); back?.focus?.(); resolve(result);
      };
      document.addEventListener('keydown', onKey, true);
      root.querySelector<HTMLButtonElement>('.crop__cancel')!.onclick = () => close(null);
      root.querySelector<HTMLButtonElement>('.crop__use')!.onclick = () => {
        const r = sourceRect(pos.x, pos.y, k, S), out = Math.max(1, Math.min(side, Math.round(r.size)));
        const c = document.createElement('canvas'); c.width = c.height = out;
        c.getContext('2d')!.drawImage(img, r.sx, r.sy, r.size, r.size, 0, 0, out, out);
        c.toBlob(b => close(b), 'image/jpeg', 0.85);
      };
      frame.focus();
    };
    img.src = url;
  });
}
