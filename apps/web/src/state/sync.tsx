// Acompanha a fila de sincronização: para cada alteração anotada, confere no servidor como ela ficou.
// Some sozinha da fila quando entra; o que precisa de atenção (recusada, conflito, barrada) fica até a pessoa decidir.
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { doc, getDoc, onSnapshot } from 'firebase/firestore';
import { needsAttention, outboxState, type OutboxEntry, type OutboxState, type ServerView } from '@gagsplit/domain';
import { db } from '../lib/firebase';
import { dropOutbox, onOutbox, readOutbox } from '../lib/outbox';

export interface SyncItem { entry: OutboxEntry; state: OutboxState; server: ServerView | null }
interface Sync { items: SyncItem[]; waiting: number; attention: number }
const Ctx = createContext<Sync>({ items: [], waiting: 0, attention: 0 });
export const useSync = () => useContext(Ctx);

export function SyncProvider({ uid, children }: { uid: string; children: ReactNode }) {
  const [entries, setEntries] = useState(() => readOutbox(uid));
  const [views, setViews] = useState<Record<string, ServerView | null>>({});
  useEffect(() => { setEntries(readOutbox(uid)); return onOutbox(() => setEntries(readOutbox(uid))); }, [uid]);

  // Um ouvinte por despesa anotada. Só decide com a resposta do servidor (sem gravação pendente e fora do cache).
  const ids = entries.map(e => `${e.eid}@${e.rev}`).join(',');
  useEffect(() => {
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
      if (outboxState(e, view).kind === 'done') { dropOutbox(e.eid, e.rev); return; }
      setViews(v => ({ ...v, [key]: view }));
    }, () => setViews(v => ({ ...v, [`${e.eid}@${e.rev}`]: { exists: false } }))));
    return () => offs.forEach(o => o());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ids]);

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
