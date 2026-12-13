import { describe, expect, it } from 'vitest';
import { isInvitePath, peekPending, savePending, takePending } from '../src/lib/pendingLink';

const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }; };

describe('link de convite guardado durante o login', () => {
  it('só caminhos de convite', () => {
    expect(isInvitePath('/convite/abc_DEF-123')).toBe(true);
    expect(isInvitePath('/assumir/x1')).toBe(true);
    expect(isInvitePath('/amiga/uid123')).toBe(true);
    expect(isInvitePath('/')).toBe(false);
    expect(isInvitePath('/squads/g1')).toBe(false);
    expect(isInvitePath('//evil.com/convite/x')).toBe(false);
    expect(isInvitePath('/convite/a/b')).toBe(false);
  });
  it('guarda, devolve uma vez e apaga', () => {
    const s = mem();
    savePending('/convite/tok', 1000, s);
    expect(peekPending(2000, s)).toBe('/convite/tok');
    expect(takePending(2000, s)).toBe('/convite/tok');
    expect(takePending(3000, s)).toBeNull();
  });
  it('ignora o que não é convite e o que passou de 24 h', () => {
    const s = mem();
    savePending('/perfil', 1000, s);
    expect(takePending(1000, s)).toBeNull();
    savePending('/convite/tok', 0, s);
    expect(takePending(24 * 3600e3 + 1, s)).toBeNull();
  });
  it('valor estragado não quebra', () => {
    const s = mem(); s.setItem('gs.next', '{oops');
    expect(takePending(0, s)).toBeNull();
  });
});
