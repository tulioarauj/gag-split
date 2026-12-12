import { describe, expect, it } from 'vitest';
import { clampOffset, coverScale, sourceRect, zoomAround } from '../src/lib/cropper';

describe('ajustar foto', () => {
  it('zoom 1 cobre a moldura com o lado menor da foto', () => {
    expect(coverScale(1000, 500, 250)).toBe(0.5);
    expect(coverScale(400, 800, 200)).toBe(0.5);
  });
  it('a foto nunca deixa espaço vazio na moldura', () => {
    expect(clampOffset(10, 10, 1000, 500, 0.5, 250)).toEqual({ x: 0, y: 0 });
    expect(clampOffset(-400, -50, 1000, 500, 0.5, 250)).toEqual({ x: -250, y: 0 });
    expect(clampOffset(-100, 0, 1000, 500, 0.5, 250)).toEqual({ x: -100, y: 0 });
  });
  it('zoom mantém parado o ponto sob o dedo', () => {
    const p = zoomAround(-100, -50, 0.5, 1, 125, 125);
    expect(125 - p.x).toBe((125 + 100) / 0.5);
    expect(125 - p.y).toBe((125 + 50) / 0.5);
  });
  it('recorte: a parte da foto original que está na moldura', () => {
    expect(sourceRect(-250, 0, 0.5, 250)).toEqual({ sx: 500, sy: 0, size: 500 });
    expect(sourceRect(-100, -40, 2, 200)).toEqual({ sx: 50, sy: 20, size: 100 });
  });
});
