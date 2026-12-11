// Dados que várias telas usam, assinados uma vez por sessão: squads, amigas, pedidos e saldos entre pessoas.
import { createContext, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { collection, query, where } from 'firebase/firestore';
import { DELETED_NAME, type GroupDoc } from '@gagsplit/domain';
import { db } from '../lib/firebase';
import { getProfile, type Friend, type FriendRequest } from '../lib/social';
import { useSession } from './session';
import { useLiveQuery, type WithMeta } from './live';

export type Group = WithMeta<GroupDoc>;
export type FriendRow = WithMeta<Friend>;
export type Request = WithMeta<FriendRequest>;
export interface PairBalance { ids: [string, string]; byCurrency: Record<string, number> }

interface Data {
  ready: boolean;
  groups: Group[];          // squads em que estou (ativos e encerrados)
  pastGroups: Group[];      // squads de que saí (histórico)
  friends: FriendRow[];
  incoming: Request[];
  outgoing: Request[];
  pairs: WithMeta<PairBalance>[];
  /** Saldo com cada pessoa, por moeda: > 0 ela me deve; < 0 eu devo a ela */
  balanceWith: (uid: string) => Record<string, number>;
  /** Nome e foto de qualquer pessoa conhecida (amigas, membros de squads) */
  person: (id: string) => { name: string; photo: string; ghost: boolean };
}

const Ctx = createContext<Data | null>(null);

export function DataProvider({ children }: { children: ReactNode }) {
  const { user, data: me } = useSession();
  const uid = user?.uid ?? '';
  const groupsQ = useLiveQuery<GroupDoc>(uid ? query(collection(db, 'groups'), where('memberIds', 'array-contains', uid)) : null, 'groups:' + uid);
  const pastQ = useLiveQuery<GroupDoc>(uid ? query(collection(db, 'groups'), where('pastIds', 'array-contains', uid)) : null, 'past:' + uid);
  const friendsQ = useLiveQuery<Friend>(uid ? collection(db, 'users', uid, 'friends') : null, 'friends:' + uid);
  const inQ = useLiveQuery<FriendRequest>(uid ? query(collection(db, 'friendRequests'), where('to', '==', uid)) : null, 'in:' + uid);
  const outQ = useLiveQuery<FriendRequest>(uid ? query(collection(db, 'friendRequests'), where('from', '==', uid)) : null, 'out:' + uid);
  const pairsQ = useLiveQuery<PairBalance>(uid ? query(collection(db, 'pairBalances'), where('ids', 'array-contains', uid)) : null, 'pairs:' + uid);

  // Quem não está nas amizades nem nos squads (ex-amiga, conta excluída): busca o perfil público uma vez
  const [extra, setExtra] = useState<Record<string, { name: string; photo: string; ghost: boolean }>>({});
  const asked = useRef(new Set<string>());
  const lookup = (id: string) => {
    if (!id || asked.current.has(id)) return;
    asked.current.add(id);
    getProfile(id)
      .then(p => setExtra(x => ({ ...x, [id]: { name: p?.name ?? DELETED_NAME, photo: p?.photo ?? '', ghost: false } })))
      .catch(() => asked.current.delete(id)); // offline: tenta de novo na próxima vez
  };

  const value = useMemo<Data>(() => {
    const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, 'pt-BR');
    const people = new Map<string, { name: string; photo: string; ghost: boolean }>();
    for (const g of [...pastQ.data, ...groupsQ.data]) {
      for (const [id, m] of Object.entries(g.members)) people.set(id, { name: m.name, photo: m.photo, ghost: m.kind === 'ghost' });
    }
    for (const f of friendsQ.data) people.set(f.id, { name: f.name, photo: f.photo, ghost: false });
    if (me) people.set(uid, { name: me.name, photo: me.photo, ghost: false });
    const pairMap = new Map<string, Record<string, number>>();
    for (const p of pairsQ.data) {
      const [a, b] = p.ids;
      const other = a === uid ? b : a;
      // Convenção do documento: valor > 0 = b deve a a. Para mim: > 0 = a outra pessoa me deve.
      const sign = a === uid ? 1 : -1;
      pairMap.set(other, Object.fromEntries(Object.entries(p.byCurrency).map(([c, v]) => [c, sign * v])));
    }
    return {
      ready: !groupsQ.loading && !friendsQ.loading && !pairsQ.loading,
      groups: [...groupsQ.data].sort(byName),
      pastGroups: pastQ.data.filter(g => !g.memberIds.includes(uid)).sort(byName),
      friends: [...friendsQ.data].sort(byName),
      incoming: inQ.data,
      outgoing: outQ.data,
      pairs: pairsQ.data,
      balanceWith: id => pairMap.get(id) ?? {},
      person: id => people.get(id) ?? extra[id] ?? (lookup(id), { name: '…', photo: '', ghost: false }),
    };
  }, [groupsQ, pastQ, friendsQ, inQ, outQ, pairsQ, me, uid, extra]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useData(): Data {
  const d = useContext(Ctx);
  if (!d) throw new Error('useData fora do DataProvider');
  return d;
}

/** Totais por moeda a partir dos saldos com cada pessoa: a receber, a pagar e líquido. */
export function totals(pairs: Record<string, number>[]): Record<string, { owed: number; owe: number; net: number }> {
  const out: Record<string, { owed: number; owe: number; net: number }> = {};
  for (const byCur of pairs) for (const [c, v] of Object.entries(byCur)) {
    const t = (out[c] ??= { owed: 0, owe: 0, net: 0 });
    if (v > 0) t.owed += v; else t.owe -= v;
    t.net += v;
  }
  return out;
}
