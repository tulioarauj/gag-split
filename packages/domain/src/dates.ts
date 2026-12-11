// Datas de despesas são "dias de calendário" (YYYY-MM-DD) no fuso de São Paulo:
// uma conta paga dia 10 continua sendo do dia 10 em qualquer aparelho ou fuso.
export const TIME_ZONE = 'America/Sao_Paulo';

export type DayKey = string; // 'YYYY-MM-DD'

export const isDayKey = (s: unknown): s is DayKey => {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
};

/** Dia de calendário de um instante, no fuso indicado (padrão: São Paulo). */
export function dayKeyOf(instant: Date | number = Date.now(), timeZone = TIME_ZONE): DayKey {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(new Date(instant));
  const get = (t: string) => parts.find(p => p.type === t)!.value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

/** 'YYYY-MM-DD' -> 'DD/MM/AAAA' */
export function formatDay(day: DayKey): string {
  if (!isDayKey(day)) return '';
  const [y, m, d] = day.split('-');
  return `${d}/${m}/${y}`;
}

/** 'DD/MM/AAAA' -> 'YYYY-MM-DD' (ou null se a data não existir) */
export function parseDay(s: string): DayKey | null {
  const m = String(s ?? '').trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!m) return null;
  const k = `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return isDayKey(k) ? k : null;
}
