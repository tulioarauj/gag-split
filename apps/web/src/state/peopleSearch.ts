// Busca de pessoas enquanto digita (com uma pausa curta): nome ou @nick; e-mail completo busca o e-mail exato.
import { useEffect, useState } from 'react';
import { findByEmail, searchPeople, type PersonHit } from '../lib/social';
import { emailOk } from '../lib/authCopy';

export function usePeopleSearch(q: string, selfUid: string | undefined) {
  const [hits, setHits] = useState<PersonHit[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => {
    const t = q.trim();
    setErr('');
    if (t.length < 2) { setHits(null); return; }
    let alive = true;
    const timer = setTimeout(async () => {
      setSearching(true);
      try {
        const r = emailOk(t)
          ? await findByEmail(t).then(p => (p ? [{ uid: p.uid, name: p.name, photo: p.photo }] : []))
          : await searchPeople(t);
        if (alive) setHits(r.filter(h => h.uid !== selfUid));
      } catch (x) { console.error(x); if (alive) setErr('Não deu para buscar agora. Confira a conexão.'); }
      finally { if (alive) setSearching(false); }
    }, 300);
    return () => { alive = false; clearTimeout(timer); };
  }, [q, selfUid]);
  return { hits, searching, err };
}
