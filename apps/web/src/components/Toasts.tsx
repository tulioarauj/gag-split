// Avisos rápidos (toast). Lidos por leitores de tela (role="status" / "alert").
import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';

type Kind = 'info' | 'success' | 'error';
interface Toast { id: number; kind: Kind; text: string }
type Show = (text: string, kind?: Kind) => void;

const Ctx = createContext<Show>(() => {});

export function ToastProvider({ children }: { children: ReactNode }) {
  const [list, setList] = useState<Toast[]>([]);
  const seq = useRef(0);
  const show = useCallback<Show>((text, kind = 'info') => {
    const id = ++seq.current;
    setList(l => [...l.slice(-2), { id, kind, text }]);
    setTimeout(() => setList(l => l.filter(t => t.id !== id)), kind === 'error' ? 6000 : 4000);
  }, []);
  const value = useMemo(() => show, [show]);
  return (
    <Ctx.Provider value={value}>
      {children}
      <div className="toasts">
        {list.map(t => (
          <div key={t.id} className={`toast toast--${t.kind}`} role={t.kind === 'error' ? 'alert' : 'status'}>
            <span className="toast__dot" aria-hidden="true" />
            <span className="toast__msg">{t.text}</span>
          </div>
        ))}
      </div>
    </Ctx.Provider>
  );
}

export const useToast = () => useContext(Ctx);
