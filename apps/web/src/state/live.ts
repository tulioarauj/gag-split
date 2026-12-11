// Leituras ao vivo do Firestore (atualizam sozinhas e funcionam offline pelo cache).
// `local` indica gravação deste aparelho ainda não confirmada pelo servidor.
import { useEffect, useState } from 'react';
import { onSnapshot, type DocumentReference, type Query } from 'firebase/firestore';

export type WithMeta<T> = T & { id: string; local: boolean };

export interface Live<T> { data: T; loading: boolean; error: Error | null }

export function useLiveQuery<T>(q: Query | null, key: string): Live<WithMeta<T>[]> {
  const [state, setState] = useState<Live<WithMeta<T>[]>>({ data: [], loading: !!q, error: null });
  useEffect(() => {
    if (!q) { setState({ data: [], loading: false, error: null }); return; }
    setState(s => ({ ...s, loading: true }));
    return onSnapshot(q, { includeMetadataChanges: true }, snap => {
      setState({
        data: snap.docs.map(d => ({ ...(d.data() as T), id: d.id, local: d.metadata.hasPendingWrites })),
        loading: false, error: null,
      });
    }, error => { console.error(key, error); setState({ data: [], loading: false, error }); });
    // A consulta é recriada a cada render: `key` identifica quando ela realmente mudou
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return state;
}

export function useLiveDoc<T>(ref: DocumentReference | null, key: string): Live<WithMeta<T> | null> {
  const [state, setState] = useState<Live<WithMeta<T> | null>>({ data: null, loading: !!ref, error: null });
  useEffect(() => {
    if (!ref) { setState({ data: null, loading: false, error: null }); return; }
    setState(s => ({ ...s, loading: true }));
    return onSnapshot(ref, { includeMetadataChanges: true }, snap => {
      setState({
        data: snap.exists() ? { ...(snap.data() as T), id: snap.id, local: snap.metadata.hasPendingWrites } : null,
        loading: false, error: null,
      });
    }, error => { console.error(key, error); setState({ data: null, loading: false, error }); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return state;
}
