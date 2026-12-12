// Sessão: quem está logado e o documento users/{uid} ao vivo (atualiza em todos os aparelhos).
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { doc, onSnapshot } from 'firebase/firestore';
import { cleanPrefs, DEFAULT_PREFS, type Preferences } from '@gagsplit/domain';
import { auth, db } from '../lib/firebase';
import { applyMotion, ensureNick, ensureUserDocs, finishRedirect, syncProviderPhoto, type UserDoc } from '../lib/account';

export type SessionStatus = 'loading' | 'signedOut' | 'unverified' | 'ready';

interface Session {
  status: SessionStatus;
  user: User | null;
  data: UserDoc | null;
  prefs: Preferences;
  /** Chamado depois de confirmar o e-mail: reavalia a sessão sem recarregar a página */
  refresh: () => void;
}

const Ctx = createContext<Session | null>(null);

/**
 * Status da sessão. "Confirmado" no usuário não basta: as regras olham o token. Se a pessoa confirmou o e-mail e
 * o app fechou (ou recarregou) antes de renovar o token, o usuário volta marcado como confirmado com um token
 * antigo, e o servidor recusa tudo. Nesse caso o token é renovado antes de liberar as telas.
 */
async function statusFor(u: User | null): Promise<SessionStatus> {
  if (!u) return 'signedOut';
  if (!u.emailVerified) return 'unverified';
  try {
    const t = await u.getIdTokenResult();
    if (t.claims.email_verified !== true) await u.getIdToken(true);
  } catch (e) {
    console.warn('token', e); // sem internet: segue; as leituras tentam de novo quando a conexão voltar
  }
  return 'ready';
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [status, setStatus] = useState<SessionStatus>('loading');
  const [data, setData] = useState<UserDoc | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    void finishRedirect();
    let seq = 0;
    return onAuthStateChanged(auth, u => {
      const mine = ++seq;
      setData(null);
      void statusFor(u).then(st => { if (mine !== seq) return; setUser(u); setStatus(st); });
    });
  }, []);

  // Documento da pessoa: cria no primeiro acesso e acompanha as mudanças
  useEffect(() => {
    if (status !== 'ready' || !user) return;
    let stop = () => {};
    let alive = true;
    ensureUserDocs(user)
      .catch(e => console.error('Não foi possível preparar a conta', e))
      .finally(() => {
        if (!alive) return;
        let nickChecked = false;
        stop = onSnapshot(doc(db, 'users', user.uid), s => {
          const d = s.exists() ? (s.data() as UserDoc) : null;
          setData(d);
          // Contas antigas ganham um @nick e a foto do Google é atualizada (uma vez por sessão; offline tenta na próxima)
          if (d && !nickChecked && navigator.onLine) { nickChecked = true; ensureNick(user, d).then(() => syncProviderPhoto(user, d)).catch(e => console.warn('perfil', e)); }
        }, e => console.error(e));
      });
    return () => { alive = false; stop(); };
  }, [status, user, tick]);

  const prefs = useMemo(() => (data ? cleanPrefs(data.prefs) : DEFAULT_PREFS), [data]);
  useEffect(() => applyMotion(prefs.reducedMotion), [prefs.reducedMotion]);

  const value = useMemo<Session>(() => ({
    status, user, data, prefs,
    refresh: () => {
      const u = auth.currentUser;
      void statusFor(u).then(st => { setUser(u); setStatus(st); setTick(t => t + 1); });
    },
  }), [status, user, data, prefs]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSession(): Session {
  const s = useContext(Ctx);
  if (!s) throw new Error('useSession fora do SessionProvider');
  return s;
}
