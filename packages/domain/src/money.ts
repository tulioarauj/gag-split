// Dinheiro no GagSplit: sempre inteiro, na menor unidade da moeda (centavos no real).
// Nada de ponto flutuante em valores: a conversão de texto para centavos é feita por string,
// e todo rateio que não fecha exato distribui os centavos que sobram de forma determinística.

export type CurrencyCode = string;

// Casas decimais por moeda (ISO 4217). O que não estiver aqui usa 2.
const MINOR_UNITS: Record<string, number> = {
  BRL: 2, USD: 2, EUR: 2, GBP: 2, ARS: 2, CLP: 0, COP: 2, MXN: 2, UYU: 2, PYG: 0,
  CAD: 2, AUD: 2, CHF: 2, JPY: 0, KRW: 0, CNY: 2,
};

// Moedas oferecidas na interface (a primeira é o padrão)
export const CURRENCIES: CurrencyCode[] = ['BRL', 'USD', 'EUR', 'GBP', 'ARS', 'CLP', 'MXN', 'CAD', 'AUD', 'CHF', 'JPY'];
export const DEFAULT_CURRENCY: CurrencyCode = 'BRL';

export const isCurrency = (c: unknown): c is CurrencyCode => typeof c === 'string' && /^[A-Z]{3}$/.test(c);

export function minorUnits(currency: CurrencyCode): number {
  return MINOR_UNITS[currency] ?? 2;
}

// Valor em menor unidade é válido: inteiro seguro (positivo, zero ou negativo)
export const isMinor = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n);

/**
 * Converte o que a pessoa digitou em menor unidade. Aceita "1.234,56", "1234,56", "1234.56", "R$ 12", "-3,5".
 * Regra do separador: o último "," ou "." seguido de 1 a `casas` dígitos no fim é o decimal;
 * os demais são separadores de milhar. Devolve null se o texto não for um valor ou tiver casas demais.
 */
export function parseAmount(input: string, currency: CurrencyCode = DEFAULT_CURRENCY): number | null {
  const d = minorUnits(currency);
  let s = String(input ?? '').trim().replace(/\s|R\$|[A-Z]{3}|\$|€|£/g, '');
  if (!s) return null;
  let neg = false;
  if (s.startsWith('-')) { neg = true; s = s.slice(1); }
  if (!/^[\d.,]+$/.test(s)) return null;
  let intPart = s, frac = '';
  const m = d > 0 ? s.match(/^(.*)[.,](\d+)$/) : null;
  if (m && m[2].length <= d) {
    intPart = m[1];
    frac = m[2];
  }
  // Com o decimal separado, o que sobrou só pode ter dígitos e separadores de milhar em grupos de 3
  if (intPart.includes(',') || intPart.includes('.')) {
    if (!/^\d{1,3}([.,]\d{3})+$/.test(intPart)) return null;
    intPart = intPart.replace(/[.,]/g, '');
  }
  if (!/^\d*$/.test(intPart) || (!intPart && !frac)) return null;
  if (frac.length > d) return null;
  const v = Number(intPart || '0') * 10 ** d + Number(frac.padEnd(d, '0') || '0');
  if (!Number.isSafeInteger(v)) return null;
  return neg ? -v : v;
}

const fmtCache = new Map<string, Intl.NumberFormat>();
function nf(currency: CurrencyCode, locale: string): Intl.NumberFormat {
  const k = currency + '|' + locale;
  let f = fmtCache.get(k);
  if (!f) {
    const d = minorUnits(currency);
    f = new Intl.NumberFormat(locale, { style: 'currency', currency, minimumFractionDigits: d, maximumFractionDigits: d });
    fmtCache.set(k, f);
  }
  return f;
}

/** Formata menor unidade para exibição: 123456 BRL -> "R$ 1.234,56" (espaço normal, não o rígido do Intl). */
export function formatMoney(minor: number, currency: CurrencyCode = DEFAULT_CURRENCY, locale = 'pt-BR'): string {
  if (!isMinor(minor)) throw new TypeError('Valor monetário precisa ser inteiro em menor unidade');
  const d = minorUnits(currency);
  // Divide por string para não depender de ponto flutuante em valores grandes
  const neg = minor < 0, abs = String(Math.abs(minor)).padStart(d + 1, '0');
  const asNumber = Number(d ? abs.slice(0, -d) + '.' + abs.slice(-d) : abs);
  return nf(currency, locale).format(neg ? -asNumber : asNumber).replace(/\u00a0|\u202f/g, ' ');
}

/** Valor para um campo de texto editável: 123456 -> "1234,56" (sem símbolo nem milhar). */
export function toInputValue(minor: number, currency: CurrencyCode = DEFAULT_CURRENCY): string {
  const d = minorUnits(currency), neg = minor < 0, abs = String(Math.abs(minor)).padStart(d + 1, '0');
  return (neg ? '-' : '') + (d ? abs.slice(0, -d) + ',' + abs.slice(-d) : abs);
}

/** Máximo de dígitos no campo de dinheiro que preenche da direita (12 = 9.999.999.999,99). */
export const MASK_DIGITS = 12;

/**
 * Campo de dinheiro estilo maquininha: os dígitos digitados entram pela direita, já com as casas decimais.
 * "100000" -> 100000 (R$ 1.000,00). Ignora tudo que não for dígito (colar "1.234,56" dá 123456).
 * Devolve null quando não há dígito nenhum (ou só zeros).
 */
export function digitsToMinor(input: string): number | null {
  const digits = String(input ?? '').replace(/\D/g, '').replace(/^0+/, '').slice(0, MASK_DIGITS);
  return digits ? Number(digits) : null;
}

/** Texto do campo estilo maquininha: 100000 -> "1.000,00"; null -> "". */
export function maskAmount(minor: number | null, currency: CurrencyCode = DEFAULT_CURRENCY): string {
  if (minor == null) return '';
  const d = minorUnits(currency), abs = Math.abs(minor);
  const int = Math.floor(abs / 10 ** d), frac = String(abs % 10 ** d).padStart(d, '0');
  return (minor < 0 ? '-' : '') + String(int).replace(/\B(?=(\d{3})+(?!\d))/g, '.') + (d ? ',' + frac : '');
}

/**
 * Divide `total` em partes proporcionais aos pesos, fechando a soma exata (método do maior resto).
 * Os centavos que sobram vão para os maiores restos; empate fica com quem vem primeiro na lista.
 * Pesos são inteiros não negativos (cotas, pontos-base de porcentagem, subtotais em centavos...).
 */
export function allocate(total: number, weights: number[]): number[] {
  if (!isMinor(total)) throw new TypeError('total precisa ser inteiro');
  if (!weights.length) throw new RangeError('sem participantes');
  if (weights.some(w => !Number.isSafeInteger(w) || w < 0)) throw new RangeError('pesos precisam ser inteiros >= 0');
  const sum = weights.reduce((a, b) => a + b, 0);
  if (sum === 0) throw new RangeError('a soma dos pesos é zero');
  const sign = total < 0 ? -1 : 1, abs = Math.abs(total);
  // BigInt evita estouro em total * peso
  const B = BigInt, babs = B(abs), bsum = B(sum);
  const base = weights.map(w => (babs * B(w)) / bsum);
  const rem = weights.map((w, i) => ({ i, r: (babs * B(w)) % bsum }));
  let left = abs - base.reduce((a, b) => a + Number(b), 0);
  rem.sort((a, b) => (a.r === b.r ? a.i - b.i : a.r > b.r ? -1 : 1));
  const out = base.map(Number);
  for (let k = 0; left > 0; k++, left--) out[rem[k % rem.length].i] += 1;
  return out.map(v => v * sign);
}

/** Divide igualmente entre n pessoas (os centavos que sobram vão para as primeiras). */
export const splitEqually = (total: number, n: number): number[] => allocate(total, Array(n).fill(1));
