// Fila de sincronização no aparelho: anota cada alteração de despesa/pagamento enviada (ver domínio: sync.ts).
// Fica no localStorage (sobrevive a fechar o app); em "aparelho compartilhado", só enquanto a aba está aberta.
import { OUTBOX_MAX_AGE_MS, type OutboxEntry } from '@gagsplit/domain';
import { isSharedDevice } from './firebase';

const KEY = 'gs.outbox';
const store = () => (isSharedDevice() ? sessionStorage : localStorage);
const listeners = new Set<() => void>();

export function readOutbox(uid: string): OutboxEntry[] {
  try {
    const all = JSON.parse(store().getItem(KEY) ?? '[]') as OutboxEntry[];
    return all.filter(e => e.by === uid && Date.now() - e.at < OUTBOX_MAX_AGE_MS);
  } catch { return []; }
}

function write(list: OutboxEntry[]) {
  try { store().setItem(KEY, JSON.stringify(list.slice(-200))); } catch { /* cheio: segue sem anotar */ }
  listeners.forEach(l => l());
}

const all = (): OutboxEntry[] => { try { return JSON.parse(store().getItem(KEY) ?? '[]'); } catch { return []; } };

/** Anota (ou troca) a alteração de uma despesa: vale a mais recente de cada despesa. */
export function recordOutbox(e: OutboxEntry) {
  write([...all().filter(x => x.eid !== e.eid), e]);
}

export function dropOutbox(eid: string, rev?: number) {
  write(all().filter(x => !(x.eid === eid && (rev === undefined || x.rev === rev))));
}

export function clearOutbox() { store().removeItem(KEY); listeners.forEach(l => l()); }

export const onOutbox = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
