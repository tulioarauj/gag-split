// Link de convite aberto sem login: guardado no aparelho para o app voltar a ele depois de entrar.
// Sem isso, quem cria a conta por e-mail confirma o e-mail em outra aba e cai no Início, sem entrar no squad.
const KEY = 'gs.next';
const KEEP_MS = 24 * 3600e3;
const PATH = /^\/(convite|assumir|amiga)\/[\w-]{1,128}$/;

export const isInvitePath = (p: string) => PATH.test(p);

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** Guarda o caminho, se for um link de convite. */
export function savePending(path: string, now = Date.now(), s: Store = localStorage) {
  if (isInvitePath(path)) try { s.setItem(KEY, JSON.stringify({ p: path, t: now })); } catch { /* sem armazenamento */ }
}

/** O caminho guardado (sem apagar), se ainda vale. */
export function peekPending(now = Date.now(), s: Store = localStorage): string | null {
  try {
    const v = JSON.parse(s.getItem(KEY) || 'null') as { p?: unknown; t?: unknown } | null;
    if (v && typeof v.p === 'string' && isInvitePath(v.p) && typeof v.t === 'number' && now - v.t < KEEP_MS) return v.p;
  } catch { /* valor estragado */ }
  return null;
}

/** Tira o caminho guardado (uma vez só) e devolve, se ainda vale. */
export function takePending(now = Date.now(), s: Store = localStorage): string | null {
  const p = peekPending(now, s);
  try { s.removeItem(KEY); } catch { /* sem armazenamento */ }
  return p;
}
