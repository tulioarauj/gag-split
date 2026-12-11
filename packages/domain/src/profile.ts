// Perfil e preferências da pessoa: validação compartilhada entre o app e as regras (os limites aqui
// são os mesmos de firestore.rules; um teste confere).
import { CURRENCIES, DEFAULT_CURRENCY, type CurrencyCode } from './money';

export const NAME_MAX = 60;
export const PIX_MAX = 140;
export const LOCALES = ['pt-BR'] as const;
export type Locale = (typeof LOCALES)[number];

export type PixKeyType = 'cpf' | 'cnpj' | 'email' | 'phone' | 'random';

export interface Preferences {
  currency: CurrencyCode;
  locale: Locale;
  reducedMotion: boolean; // além do que o sistema pede
  sharedDevice: boolean;  // não guardar dados no aparelho ao sair
}

export const DEFAULT_PREFS: Preferences = { currency: DEFAULT_CURRENCY, locale: 'pt-BR', reducedMotion: false, sharedDevice: false };

export const cleanName = (s: unknown): string => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, NAME_MAX);

export function cleanPrefs(p: Partial<Preferences> | undefined | null): Preferences {
  const x = p ?? {};
  return {
    currency: CURRENCIES.includes(x.currency as string) ? (x.currency as string) : DEFAULT_CURRENCY,
    locale: (LOCALES as readonly string[]).includes(x.locale as string) ? (x.locale as Locale) : 'pt-BR',
    reducedMotion: x.reducedMotion === true,
    sharedDevice: x.sharedDevice === true,
  };
}

const digits = (s: string) => s.replace(/\D/g, '');

function cpfOk(c: string): boolean {
  if (!/^\d{11}$/.test(c) || /^(\d)\1{10}$/.test(c)) return false;
  for (const n of [9, 10]) {
    let s = 0;
    for (let i = 0; i < n; i++) s += Number(c[i]) * (n + 1 - i);
    const dv = ((s * 10) % 11) % 10;
    if (dv !== Number(c[n])) return false;
  }
  return true;
}

function cnpjOk(c: string): boolean {
  if (!/^\d{14}$/.test(c) || /^(\d)\1{13}$/.test(c)) return false;
  const calc = (len: number) => {
    const w = len === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const s = w.reduce((a, wi, i) => a + Number(c[i]) * wi, 0);
    const r = s % 11;
    return r < 2 ? 0 : 11 - r;
  };
  return calc(12) === Number(c[12]) && calc(13) === Number(c[13]);
}

/**
 * Normaliza uma chave Pix no formato que o Banco Central usa:
 * CPF/CNPJ só dígitos, e-mail em minúsculas, telefone +55DDDNÚMERO, aleatória (EVP) UUID minúsculo.
 * Devolve null se a chave não for válida para o tipo.
 */
export function normalizePixKey(type: PixKeyType, raw: string): string | null {
  const s = String(raw ?? '').trim();
  switch (type) {
    case 'cpf': { const c = digits(s); return cpfOk(c) ? c : null; }
    case 'cnpj': { const c = digits(s); return cnpjOk(c) ? c : null; }
    case 'email': {
      const e = s.toLowerCase();
      return e.length <= 77 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) ? e : null;
    }
    case 'phone': {
      let d = digits(s);
      if (d.startsWith('55') && (d.length === 12 || d.length === 13)) d = d.slice(2);
      return /^[1-9]{2}9?\d{8}$/.test(d) ? '+55' + d : null;
    }
    case 'random': {
      const u = s.toLowerCase();
      return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(u) ? u : null;
    }
    default: return null;
  }
}

/** Formata a chave para mostrar: CPF 123.456.789-09, CNPJ 12.345.678/0001-95, telefone (11) 91234-5678 */
export function formatPixKey(type: PixKeyType, key: string): string {
  if (type === 'cpf' && /^\d{11}$/.test(key)) return key.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4');
  if (type === 'cnpj' && /^\d{14}$/.test(key)) return key.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, '$1.$2.$3/$4-$5');
  if (type === 'phone' && /^\+55\d{10,11}$/.test(key)) {
    const d = key.slice(3);
    return d.length === 11 ? `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}` : `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  }
  return key;
}

export const PIX_TYPES: { id: PixKeyType; label: string }[] = [
  { id: 'cpf', label: 'CPF' },
  { id: 'cnpj', label: 'CNPJ' },
  { id: 'email', label: 'E-mail' },
  { id: 'phone', label: 'Celular' },
  { id: 'random', label: 'Chave aleatória' },
];
