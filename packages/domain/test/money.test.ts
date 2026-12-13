import { describe, expect, it } from 'vitest';
import { allocate, digitsToMinor, formatMoney, maskAmount, minorUnits, parseAmount, splitEqually, toInputValue } from '../src/money';

describe('parseAmount', () => {
  it('lê o formato brasileiro', () => {
    expect(parseAmount('1.234,56')).toBe(123456);
    expect(parseAmount('R$ 1.234,56')).toBe(123456);
    expect(parseAmount('1234,5')).toBe(123450);
    expect(parseAmount('12')).toBe(1200);
    expect(parseAmount('0,01')).toBe(1);
    expect(parseAmount(',5')).toBe(50);
  });
  it('aceita ponto como decimal quando não é milhar', () => {
    expect(parseAmount('1234.56')).toBe(123456);
    expect(parseAmount('1,234.56')).toBe(123456);
  });
  it('trata 3 dígitos depois do separador como milhar', () => {
    expect(parseAmount('1.234')).toBe(123400);
    expect(parseAmount('1.234.567')).toBe(123456700);
  });
  it('recusa entradas inválidas ou com casas demais', () => {
    expect(parseAmount('')).toBeNull();
    expect(parseAmount('abc')).toBeNull();
    expect(parseAmount('1,2,3')).toBeNull();
    expect(parseAmount('12.34.5')).toBeNull();
    expect(parseAmount('1,234', 'JPY')).toBe(1234);
    expect(parseAmount('1,5', 'JPY')).toBeNull();
  });
  it('aceita negativos', () => {
    expect(parseAmount('-3,50')).toBe(-350);
  });
});

describe('formatMoney', () => {
  it('usa R$ 1.234,56', () => {
    expect(formatMoney(123456)).toBe('R$ 1.234,56');
    expect(formatMoney(5)).toBe('R$ 0,05');
    expect(formatMoney(-990)).toBe('-R$ 9,90');
  });
  it('respeita as casas de cada moeda', () => {
    expect(minorUnits('JPY')).toBe(0);
    expect(formatMoney(1500, 'JPY')).toMatch(/1\.500/);
    expect(formatMoney(1050, 'USD')).toBe('US$ 10,50');
  });
  it('recusa valores que não são inteiros', () => {
    expect(() => formatMoney(10.5)).toThrow();
  });
  it('gera o valor para edição', () => {
    expect(toInputValue(123456)).toBe('1234,56');
    expect(toInputValue(7)).toBe('0,07');
  });
});

describe('allocate (maior resto)', () => {
  it('divide R$ 100 entre 3 fechando a soma', () => {
    const p = splitEqually(10000, 3);
    expect(p).toEqual([3334, 3333, 3333]);
    expect(p.reduce((a, b) => a + b)).toBe(10000);
  });
  it('é determinístico no desempate', () => {
    expect(splitEqually(1, 3)).toEqual([1, 0, 0]);
    expect(splitEqually(2, 3)).toEqual([1, 1, 0]);
  });
  it('divide por cotas', () => {
    expect(allocate(30000, [2, 1])).toEqual([20000, 10000]);
    expect(allocate(1000, [1, 1, 1])).toEqual([334, 333, 333]);
  });
  it('dá os centavos aos maiores restos', () => {
    // 33,33% / 33,33% / 33,34% em pontos-base
    expect(allocate(100, [3333, 3333, 3334])).toEqual([33, 33, 34]);
  });
  it('funciona com totais negativos (estornos)', () => {
    expect(allocate(-10000, [1, 1, 1])).toEqual([-3334, -3333, -3333]);
  });
  it('não estoura com valores grandes', () => {
    const t = 9_000_000_000_000;
    const p = allocate(t, [1, 2, 3]);
    expect(p.reduce((a, b) => a + b)).toBe(t);
  });
  it('recusa pesos inválidos', () => {
    expect(() => allocate(100, [])).toThrow();
    expect(() => allocate(100, [0, 0])).toThrow();
    expect(() => allocate(100, [1.5])).toThrow();
    expect(() => allocate(1.5, [1])).toThrow();
  });
});

describe('campo estilo maquininha', () => {
  it('os dígitos entram pela direita, já com os centavos', () => {
    expect(digitsToMinor('1')).toBe(1);
    expect(digitsToMinor('100000')).toBe(100000);
    expect(maskAmount(100000)).toBe('1.000,00');
    expect(maskAmount(7)).toBe('0,07');
    expect(maskAmount(155625)).toBe('1.556,25');
    expect(maskAmount(123456789012)).toBe('1.234.567.890,12');
  });
  it('apagar o último dígito volta uma casa; colar com pontuação funciona', () => {
    expect(digitsToMinor('1.000,0')).toBe(10000);
    expect(digitsToMinor('R$ 1.234,56')).toBe(123456);
  });
  it('vazio ou só zeros é null; limita o tamanho', () => {
    expect(digitsToMinor('')).toBeNull();
    expect(digitsToMinor('0,00')).toBeNull();
    expect(maskAmount(null)).toBe('');
    expect(digitsToMinor('9'.repeat(20))).toBe(999999999999);
  });
  it('moedas sem centavos', () => {
    expect(maskAmount(1500, 'JPY')).toBe('1.500');
  });
});
