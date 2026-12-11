// Componentes básicos do design system GagSplit.
import { useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from 'react';
import { Icon } from './Icon';

type Variant = 'primary' | 'brand' | 'gold' | 'ghost' | 'danger' | 'google' | 'default';

export function Button({ variant = 'default', size, busy, inline, children, className = '', ...rest }:
  { variant?: Variant; size?: 'sm'; busy?: boolean; inline?: boolean } & ButtonHTMLAttributes<HTMLButtonElement>) {
  const cls = ['btn', variant !== 'default' && `btn--${variant}`, size === 'sm' && 'btn--sm', inline && 'btn--inline', className]
    .filter(Boolean).join(' ');
  return (
    <button type="button" className={cls} disabled={busy || rest.disabled} aria-busy={busy || undefined} {...rest}>
      {busy ? <span className="spinner" aria-hidden="true" /> : null}
      {children}
    </button>
  );
}

export function Field({ label, hint, error, children, id }: { label: string; hint?: ReactNode; error?: string; children: (id: string, describedBy?: string) => ReactNode; id?: string }) {
  const auto = useId();
  const fid = id ?? auto;
  const hid = hint ? fid + '-h' : undefined, eid = error ? fid + '-e' : undefined;
  const describedBy = [hid, eid].filter(Boolean).join(' ') || undefined;
  return (
    <div className="field">
      <label className="field__label" htmlFor={fid}>{label}</label>
      {children(fid, describedBy)}
      {hint ? <span className="field__hint" id={hid}>{hint}</span> : null}
      {error ? <span className="field__error" id={eid} role="alert">{error}</span> : null}
    </div>
  );
}

export function TextInput({ label, hint, error, ...rest }: { label: string; hint?: ReactNode; error?: string } & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <Field label={label} hint={hint} error={error}>
      {(id, describedBy) => <input id={id} className="input" aria-invalid={!!error || undefined} aria-describedby={describedBy} {...rest} />}
    </Field>
  );
}

export function Switch({ label, hint, checked, onChange }: { label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void }) {
  const id = useId();
  return (
    <label className="switch" htmlFor={id}>
      <span className="grow">
        <span style={{ display: 'block', fontWeight: 600 }}>{label}</span>
        {hint ? <small className="muted" style={{ fontSize: 13 }}>{hint}</small> : null}
      </span>
      <input id={id} type="checkbox" role="switch" checked={checked} onChange={e => onChange(e.target.checked)} />
    </label>
  );
}

export function Avatar({ name, photo, size }: { name: string; photo?: string; size?: 'sm' | 'lg' }) {
  const initials = (name || '?').trim().split(/\s+/).slice(0, 2).map(s => s[0]?.toUpperCase() ?? '').join('');
  // Foto do provedor (ex.: Google) pode expirar ou falhar: aí ficam as iniciais, nunca o ícone de imagem quebrada.
  const [failed, setFailed] = useState('');
  const show = photo && failed !== photo;
  return (
    // As iniciais são desenho (CSS), não texto: assim não entram no nome acessível do link ou botão em volta.
    <span className={`avatar${size ? ' avatar--' + size : ''}`} aria-hidden="true" data-initials={show ? undefined : initials}>
      {show ? <img src={photo} alt="" referrerPolicy="no-referrer" onError={() => setFailed(photo)} /> : null}
    </span>
  );
}

export function EmptyState({ art, title, children, action }: { art: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty">
      <div className="empty__art" aria-hidden="true">{art}</div>
      <p className="empty__title">{title}</p>
      {children ? <p className="empty__text">{children}</p> : null}
      {action}
    </div>
  );
}

export function Spinner({ label = 'Carregando' }: { label?: string }) {
  return <div className="page-loading" role="status"><span className="spinner" /><span className="sr-only">{label}</span></div>;
}

/** Folha inferior (no computador vira modal centralizado). Fecha com Esc e no fundo; o foco fica dentro. */
export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const tid = useId();
  // onClose numa ref: o efeito roda só ao abrir (senão o foco voltaria ao primeiro campo a cada render)
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const el = ref.current;
    el?.querySelector<HTMLElement>('input, select, textarea, button:not([data-close])')?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close.current();
      if (e.key === 'Tab' && el) {
        const f = [...el.querySelectorAll<HTMLElement>('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')].filter(x => !x.hasAttribute('disabled'));
        if (!f.length) return;
        const first = f[0], last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    };
    document.addEventListener('keydown', onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = overflow; prev?.focus(); };
  }, []);
  return (
    <div className="sheet-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="sheet" role="dialog" aria-modal="true" aria-labelledby={tid} ref={ref}>
        <div className="sheet__grab" aria-hidden="true" />
        <div className="sheet__head">
          <h2 id={tid}>{title}</h2>
          <button className="icon-btn" data-close onClick={onClose} aria-label="Fechar"><Icon name="close" /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Logo({ size = 40 }: { size?: number }) {
  return <img src="/favicon.svg" width={size} height={size} alt="" style={{ borderRadius: size * 0.22 }} />;
}

export function Wordmark() {
  return <span className="wordmark">Gag<b>Split</b></span>;
}
