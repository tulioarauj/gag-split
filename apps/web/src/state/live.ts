// Leituras ao vivo do Firestore (atualizam sozinhas e funcionam offline pelo cache).
// `local` indica gravação deste aparelho ainda não confirmada pelo servidor.
import { useEffect, useState } from 'react';
import { onSnapshot, type DocumentReference, type FirestoreError, type Query } from 'firebase/firestore';

export type WithMeta<T> = T & { id: string; local: boolean };

export interface Live<T> { data: T; loading: boolean; error: Error | null }

// Um ouvinte do Firestore que dá erro para de vez. Logo depois do login (ou de entrar num squad) o erro
// pode ser passageiro: o token ainda propagando, a rede piscando. Então ele tenta de novo algumas vezes,
// com espera crescente, antes de desistir.
const RETRY_MS = [1000, 3000, 8000, 20000, 60000];
const retryable = (e: FirestoreError) => ['permission-denied', 'unavailable', 'unauthenticated', 'deadline-exceeded', 'internal'].includes(e.code);

function useRetry(key: string) {
  const [attempt, setAttempt] = useState(0);
  useEffect(() => setAttempt(0), [key]);
  const schedule = (e: FirestoreError) => {
    if (!retryable(e) || attempt >= RETRY_MS.length) return undefined;
    return setTimeout(() => setAttempt(a => a + 1), RETRY_MS[attempt]);
  };
  return { attempt, schedule };
}

export function useLiveQuery<T>(q: Query | null, key: string): Live<WithMeta<T>[]> {
  const [state, setState] = useState<Live<WithMeta<T>[]>>({ data: [], loading: !!q, error: null });
  const { attempt, schedule } = useRetry(key);
  useEffect(() => {
    if (!q) { setState({ data: [], loading: false, error: null }); return; }
    if (attempt === 0) setState(s => ({ ...s, loading: true }));
    let timer: ReturnType<typeof setTimeout> | undefined;
    const off = onSnapshot(q, { includeMetadataChanges: true }, snap => {
      setState({
        data: snap.docs.map(d => ({ ...(d.data() as T), id: d.id, local: d.metadata.hasPendingWrites })),
        loading: false, error: null,
      });
    }, error => { console.error(key, error); setState(s => ({ data: s.data, loading: false, error })); timer = schedule(error); });
    return () => { off(); if (timer) clearTimeout(timer); };
    // A consulta é recriada a cada render: `key` (e a tentativa) identificam quando ela realmente mudou
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, attempt]);
  return state;
}

export function useLiveDoc<T>(ref: DocumentReference | null, key: string): Live<WithMeta<T> | null> {
  const [state, setState] = useState<Live<WithMeta<T> | null>>({ data: null, loading: !!ref, error: null });
  const { attempt, schedule } = useRetry(key);
  useEffect(() => {
    if (!ref) { setState({ data: null, loading: false, error: null }); return; }
    if (attempt === 0) setState(s => ({ ...s, loading: true }));
    let timer: ReturnType<typeof setTimeout> | undefined;
    const off = onSnapshot(ref, { includeMetadataChanges: true }, snap => {
      setState({
        data: snap.exists() ? { ...(snap.data() as T), id: snap.id, local: snap.metadata.hasPendingWrites } : null,
        loading: false, error: null,
      });
    }, error => { console.error(key, error); setState(s => ({ data: s.data, loading: false, error })); timer = schedule(error); });
    return () => { off(); if (timer) clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, attempt]);
  return state;
}
