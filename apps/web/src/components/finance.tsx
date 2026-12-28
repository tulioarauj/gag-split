// Componentes financeiros: valores, campo de dinheiro, escolha de pessoas, saldos e status de despesa.
import { useId, useState, type CSSProperties } from 'react';
import { digitsToMinor, formatDay, formatMoney, maskAmount } from '@gagsplit/domain';
import { Avatar } from './ui';
import { Icon } from './Icon';

export const money = (v: number, c = 'BRL') => formatMoney(v, c);

/** Valor com cor de saldo: dourado = você recebe; magenta = você deve; cinza = zerado. */
export function Amount({ value, currency = 'BRL', signed, className = '' }: { value: number; currency?: string; signed?: boolean; className?: string }) {
  const tone = value > 0 ? 'owed' : value < 0 ? 'owe' : 'settled';
  return <span className={`money tone-${tone} ${className}`}>{money(signed ? value : Math.abs(value), currency)}</span>;
}

/**
 * Campo de dinheiro estilo maquininha: cada dígito entra pela direita, já com os centavos
 * (para R$ 1.000,00 digite 100000). Devolve centavos (ou null com o campo vazio).
 */
export function MoneyInput({ label, value, currency, onChange, hint, error, autoFocus, big }: {
  label: string; value: number | null; currency: string; onChange: (v: number | null) => void;
  hint?: string; error?: string; autoFocus?: boolean; big?: boolean;
}) {
  const id = useId();
  // O texto sempre sai do valor: muda por fora (ex.: "dividir o resto") e o campo acompanha
  const text = maskAmount(value, currency);
  return (
    <div className="field">
      <label className="field__label" htmlFor={id}>{label}</label>
      <div className={`money-input${big ? ' money-input--big' : ''}`}>
        <span aria-hidden="true">{currency === 'BRL' ? 'R$' : currency}</span>
        <input id={id} className="input" inputMode="numeric" autoComplete="off" autoFocus={autoFocus} placeholder={maskAmount(0, currency)}
          value={text} aria-invalid={!!error || undefined}
          onChange={e => onChange(digitsToMinor(e.target.value))}
          // O cursor fica sempre no fim: os dígitos entram pela direita
          onFocus={e => { const el = e.currentTarget; requestAnimationFrame(() => el.setSelectionRange(el.value.length, el.value.length)); }} />
      </div>
      {hint ? <span className="field__hint">{hint}</span> : null}
      {error ? <span className="field__error" role="alert">{error}</span> : null}
    </div>
  );
}

/**
 * O mesmo campo estilo maquininha, compacto e sem rótulo (linhas de divisão, itens, quem pagou).
 * `signed`: aceita valor negativo (ajustes): um "-" digitado em qualquer ponto troca o sinal.
 */
export function AmountBox({ value, currency, onChange, signed, label, style }: {
  value: number | null; currency: string; onChange: (v: number | null) => void; signed?: boolean; label: string; style?: CSSProperties;
}) {
  // Sinal digitado antes dos números (o valor ainda é vazio e não guarda o "-")
  const [minus, setMinus] = useState(false);
  const neg = signed && (value != null ? value < 0 : minus);
  const text = value == null ? (neg ? '-' : '') : maskAmount(value, currency);
  return (
    <input className="input" inputMode={signed ? 'text' : 'numeric'} autoComplete="off" aria-label={label} style={{ textAlign: 'right', ...style }}
      placeholder={maskAmount(0, currency)} value={text}
      onChange={e => {
        const raw = e.target.value;
        // Um "-" novo (ou apagado) troca o sinal; os dígitos continuam entrando pela direita
        const flip = signed && (raw.split('-').length - 1) % 2 !== (text.startsWith('-') ? 1 : 0);
        const n = flip ? !neg : neg;
        const v = digitsToMinor(raw);
        setMinus(!!n);
        onChange(v == null ? null : n ? -v : v);
      }}
      onFocus={e => { const el = e.currentTarget; requestAnimationFrame(() => el.setSelectionRange(el.value.length, el.value.length)); }} />
  );
}

export interface PersonOpt { id: string; name: string; photo: string; ghost?: boolean }

/** Escolha de pessoas por chips (várias). */
export function PeoplePicker({ people, selected, onToggle, label }: { people: PersonOpt[]; selected: string[]; onToggle: (id: string) => void; label: string }) {
  return (
    <fieldset className="people">
      <legend className="field__label">{label}</legend>
      <div className="people__chips">
        {people.map(p => {
          const on = selected.includes(p.id);
          return (
            <button type="button" key={p.id} className={`pchip${on ? ' pchip--on' : ''}`} aria-pressed={on} onClick={() => onToggle(p.id)}>
              <Avatar name={p.name} photo={p.photo} size="sm" />
              <span>{p.name}{p.ghost ? ' ·' : ''}</span>
              {on ? <Icon name="check" size={16} /> : null}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

/** Linha "Fulana te deve R$ X" / "Você deve R$ X a Fulana". */
export function BalanceRow({ name, photo, byCurrency, onClick, sub }: { name: string; photo: string; byCurrency: Record<string, number>; onClick?: () => void; sub?: string }) {
  const entries = Object.entries(byCurrency).filter(([, v]) => v !== 0);
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag className="list-item" onClick={onClick}>
      <Avatar name={name} photo={photo} />
      <span className="list-item__label">
        {name}
        <small>{sub ?? (entries.length ? entries.map(([c, v]) => (v > 0 ? `te deve ${money(v, c)}` : `você deve ${money(-v, c)}`)).join(' · ') : 'Tudo certo entre vocês ✨')}</small>
      </span>
      {entries.length === 1 ? <Amount value={entries[0][1]} currency={entries[0][0]} /> : null}
      {onClick ? <Icon name="chevron" className="list-item__chev" /> : null}
    </Tag>
  );
}

export type SyncState = 'local' | 'pending' | 'awaiting' | 'posted' | 'rejected' | 'deleted';

export function syncStateOf(e: { local: boolean; status: string; deleted: boolean }): SyncState {
  if (e.local) return 'local';
  if (e.status === 'rejected') return 'rejected';
  if (e.status === 'pending') return 'pending';
  if (e.status === 'awaiting') return 'awaiting';
  return e.deleted ? 'deleted' : 'posted';
}

/** Selo de sincronização: a despesa só conta no saldo depois de confirmada pelo servidor. */
export function SyncBadge({ state }: { state: SyncState }) {
  if (state === 'posted') return null;
  const map: Record<Exclude<SyncState, 'posted'>, [string, string]> = {
    local: ['pill--offline', 'No aparelho'],
    pending: ['pill--pending', 'Conferindo…'],
    awaiting: ['pill--pending', 'Aguardando aceite'],
    rejected: ['pill--danger', 'Recusada'],
    deleted: ['', 'Excluída'],
  };
  const [cls, label] = map[state];
  return <span className={`pill ${cls}`}>{label}</span>;
}

export const dayLabel = (d: string) => formatDay(d);
