// Celebração dourada quando uma dívida zera ("Dívida paga. Diva plena."). Dourado é só para quitação.
// Com "Menos animações" (ou prefers-reduced-motion) fica só o selo, sem partículas.
import { useEffect, useState, type CSSProperties } from 'react';

type Listener = (text: string) => void;
const listeners = new Set<Listener>();

/** Mostra a celebração. Pode ser chamada de qualquer lugar (o anfitrião fica no AppShell). */
export function celebrate(text = 'Dívida paga. Diva plena.') {
  listeners.forEach(l => l(text));
}

// Posições fixas (sem aleatório): espalhadas pela largura, tamanhos e tempos variados
const SPARKS = Array.from({ length: 18 }, (_, i) => ({
  '--x': `${5 + i * 5.2}%`, '--s': `${12 + ((i * 7) % 4) * 5}px`, '--d': `${1.6 + ((i * 3) % 5) * 0.25}s`, '--delay': `${i * 45}ms`,
}) as CSSProperties);

export function CelebrationHost() {
  const [text, setText] = useState<string | null>(null);
  useEffect(() => {
    let t: number | undefined;
    const l: Listener = s => {
      setText(s);
      window.clearTimeout(t);
      t = window.setTimeout(() => setText(null), 2800);
    };
    listeners.add(l);
    return () => { listeners.delete(l); window.clearTimeout(t); };
  }, []);
  if (!text) return null;
  return (
    <div className="celebrate" role="status" aria-live="polite" onClick={() => setText(null)}>
      <div className="celebrate__sparks" aria-hidden="true">
        {SPARKS.map((st, i) => <span key={i} style={st}>✦</span>)}
      </div>
      <div className="celebrate__badge">
        <span aria-hidden="true">👑</span>
        <strong>{text}</strong>
        <small>Amizade blindada. ✨</small>
      </div>
    </div>
  );
}
