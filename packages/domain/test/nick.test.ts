import { describe, expect, it } from 'vitest';
import { cleanNick, searchKeys, searchTerm, suggestNick } from '../src';

describe('@nick', () => {
  it('valida e normaliza', () => {
    expect(cleanNick('@TulioAraujo')).toBe('tulioaraujo');
    expect(cleanNick('túlio.araujo')).toBe('tulio.araujo');
    expect(cleanNick('ab')).toBe(null);
    expect(cleanNick('.tulio')).toBe(null);
    expect(cleanNick('tulio..a')).toBe(null);
    expect(cleanNick('tulio araujo')).toBe(null);
    expect(cleanNick('a'.repeat(21))).toBe(null);
  });
  it('sugere a partir do nome', () => {
    expect(suggestNick('Tulio Araújo')).toBe('tulioaraujo');
    expect(suggestNick('Jô')).toBe('jodiva');
    expect(suggestNick('Maria da Conceição Aparecida dos Santos')).toBe('mariasantos');
    expect(suggestNick('Carolina Anastácia de Souza Pedrosa')).toBe('carolinapedrosa');
    expect(suggestNick("Joana D'Arc")).toBe('joanaarc');
  });
});

describe('busca por nome', () => {
  it('acha por começo de qualquer palavra, do nome junto e do nick', () => {
    const k = searchKeys('Tulio Araújo', 'tuts');
    for (const q of ['Tu', 'arau', 'TULIOAR', '@tuts', 'Túlio Ara']) expect(k).toContain(searchTerm(q));
    expect(k).not.toContain(searchTerm('ulio'));
    expect(k).not.toContain('t'); // mínimo de 2 letras
  });
});
