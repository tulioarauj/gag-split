// Lista de despesas agrupada por mês, com o efeito de cada uma para quem está vendo.
import { useState } from 'react';
import { Link } from 'react-router';
import type { Expense } from '../lib/expenses';
import { categoryOf } from '@gagsplit/domain';
import { SyncBadge, money, syncStateOf } from './finance';

const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const monthTitle = (d: string) => {
  const [y, m] = d.split('-');
  return new Date(Number(y), Number(m) - 1, 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
};

type ListProps = { items: Expense[]; me: string; nameOf: (id: string) => string; showGroup?: (gid: string | null) => string };

/** Lista de despesas. As excluídas ficam escondidas atrás de "Ver excluídas" (dá para abrir e restaurar). */
export function ExpenseList(p: ListProps) {
  const [showDeleted, setShowDeleted] = useState(false);
  const gone = p.items.filter(e => e.deleted).length;
  const items = showDeleted ? p.items : p.items.filter(e => !e.deleted);
  return (
    <>
      {items.length ? <ExpenseRows {...p} items={items} /> : <p className="muted center">Só tem contas excluídas por aqui.</p>}
      {gone ? (
        <button type="button" className="link-btn" style={{ marginTop: 8 }} onClick={() => setShowDeleted(v => !v)}>
          {showDeleted ? 'Esconder excluídas' : `Ver excluídas (${gone})`}
        </button>
      ) : null}
    </>
  );
}

function ExpenseRows({ items, me, nameOf, showGroup }: ListProps) {
  // Só o primeiro nome: a linha é estreita no celular e o valor ao lado não pode ser coberto
  const first = (id: string) => nameOf(id).trim().split(/\s+/)[0];
  let lastMonth = '';
  return (
    <div className="card card--flush">
      {items.map(e => {
        const month = e.date.slice(0, 7);
        const header = month !== lastMonth ? <div className="month" key={'m' + month}>{monthTitle(e.date)}</div> : null;
        lastMonth = month;
        const paid = e.payers.find(p => p.id === me)?.amount ?? 0;
        const share = e.shares.find(s => s.id === me)?.amount ?? 0;
        const mine = paid - share;
        const payerText = e.payers.length > 1 ? `${e.payers.length} pessoas pagaram` : `${e.payers[0]?.id === me ? 'Você' : first(e.payers[0]?.id ?? '')} pagou ${money(e.amount, e.currency)}`;
        const [, mm, dd] = e.date.split('-');
        const st = syncStateOf(e);
        if (e.kind === 'payment') {
          const from = e.payers[0]?.id ?? '', to = e.shares[0]?.id ?? '';
          return [header, (
            <Link key={e.id} to={`/despesa/${e.id}`} className={`exp exp--payment${e.deleted ? ' exp--deleted' : ''}`}>
              <span className="exp__date" aria-hidden="true"><b>{dd}</b>{MONTHS[Number(mm) - 1]}</span>
              <span className="exp__main">
                <span className="exp__title"><span>💸 {from === me ? 'Você' : first(from)} pagou {to === me ? 'você' : first(to)}</span><SyncBadge state={st} /></span>
                <span className="exp__sub">{showGroup ? `${showGroup(e.groupId)} · ` : ''}Pagamento</span>
              </span>
              <span className="exp__amt">
                {e.deleted ? <small>estornado</small> : <>
                  <small>{from === me ? 'você pagou' : to === me ? 'você recebeu' : 'acerto'}</small>
                  <span className="money tone-settled">{money(e.amount, e.currency)}</span>
                </>}
              </span>
            </Link>
          )];
        }
        return [header, (
          <Link key={e.id} to={`/despesa/${e.id}`} className={`exp${e.deleted ? ' exp--deleted' : ''}`}>
            <span className="exp__date" aria-hidden="true"><b>{dd}</b>{MONTHS[Number(mm) - 1]}</span>
            <span className="exp__main">
              <span className="exp__title"><span><span aria-hidden="true">{categoryOf(e.category).emoji} </span>{e.description}</span><SyncBadge state={st} /></span>
              <span className="exp__sub">{showGroup ? `${showGroup(e.groupId)} · ` : ''}{payerText}</span>
            </span>
            <span className="exp__amt">
              {e.deleted ? <small>excluída</small>
                : mine > 0 ? <><small>você recebe</small><span className="money tone-owed">{money(mine, e.currency)}</span></>
                  : mine < 0 ? <><small>você deve</small><span className="money tone-owe">{money(-mine, e.currency)}</span></>
                    : <small>{share || paid ? 'quite' : 'fora da divisão'}</small>}
            </span>
          </Link>
        )];
      })}
    </div>
  );
}
