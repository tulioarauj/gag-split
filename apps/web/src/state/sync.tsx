// Acompanha a fila de sincronização: para cada alteração anotada, confere no servidor como ela ficou.
// Some sozinha da fila quando entra; o que precisa de atenção (recusada, conflito, barrada) fica até a pessoa decidir.
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { doc, getDoc, onSnapshot } from 'firebase/firestore';
import { needsAttention, outboxState, type OutboxEntry, type OutboxState, type ServerView } from '@gagsplit/domain';
import { db } from '../lib/firebase';
import { dropOutbox, onOutbox, readOutbox } from '../lib/outbox';

export interface SyncItem { entry: OutboxEntry; state: OutboxState; server: ServerView | null }
interface Sync { items: SyncItem[]; waiting: number; attention: number }
const Ctx = createContext<Sync>({ items: [], waiting: 0, attention: 0 });
export const useSync = () => useContext(Ctx);

const RETRIES = 5;
const RETRY_MS = 2000;

export function SyncProvider({ uid, children }: { uid: string; children: ReactNode }) {
  const [entries, setEntries] = useState(() => readOutbox(uid));
  const [views, setViews] = useState<Record<string, ServerView | null>>({});
  useEffect(() => { setEntries(readOutbox(uid)); return onOutbox(() => setEntries(readOutbox(uid))); }, [uid]);

  // Um ouvinte por despesa anotada. Só decide com a resposta do servidor (sem gravação pendente e fora do cache).
  const ids = entries.map(e => `${e.eid}@${e.rev}`).join(',');
  // Uma despesa nova ainda não existe no servidor quando o ouvinte começa, e as regras recusam ler o que
  // não existe: a recusa não quer dizer que a gravação foi barrada. Tenta de novo algumas vezes antes de concluir.
  const [retry, setRetry] = useState(0);
  const fails = useRef<Record<string, number>>({});
  useEffect(() => {
    const timers: ReturnType<typeof setTimeout>[] = [];
    const offs = entries.map(e => onSnapshot(doc(db, 'expenses', e.eid), { includeMetadataChanges: true }, async snap => {
      const key = `${e.eid}@${e.rev}`;
      if (snap.metadata.hasPendingWrites || snap.metadata.fromCache) { setViews(v => ({ ...v, [key]: null })); return; }
      const d = snap.data();
      const view: ServerView = d
        ? { exists: true, rev: d.rev, status: d.status, rejectReason: d.rejectReason, updatedBy: d.updatedBy }
        : { exists: false };
      if (d && d.rev > e.rev) {
        const h = await getDoc(doc(db, 'expenses', e.eid, 'history', `r${e.rev}`)).catch(() => null);
        view.revAuthor = h?.exists() ? (h.data().by as string) : null;
      }
      delete fails.current[key];
      if (outboxState(e, view).kind === 'done') { dropOutbox(e.eid, e.rev); return; }
      setViews(v => ({ ...v, [key]: view }));
    }, () => {
      const key = `${e.eid}@${e.rev}`;
      const n = (fails.current[key] ?? 0) + 1;
      fails.current[key] = n;
      if (n >= RETRIES) { setViews(v => ({ ...v, [key]: { exists: false } })); return; }
      setViews(v => ({ ...v, [key]: null }));
      timers.push(setTimeout(() => setRetry(r => r + 1), RETRY_MS * n));
    }));
    return () => { offs.forEach(o => o()); timers.forEach(clearTimeout); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ids, retry]);

  const value = useMemo<Sync>(() => {
    const items = entries.map(entry => {
      const server = views[`${entry.eid}@${entry.rev}`] ?? null;
      return { entry, server, state: outboxState(entry, server) };
    }).filter(i => i.state.kind !== 'done');
    return {
      items,
      waiting: items.filter(i => i.state.kind === 'waiting' || i.state.kind === 'needsAuthor').length,
      attention: items.filter(i => needsAttention(i.state)).length,
    };
  }, [entries, views]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
