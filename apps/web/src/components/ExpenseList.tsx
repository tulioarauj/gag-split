// Lista de despesas agrupada por mês, com o efeito de cada uma para quem está vendo.
import { Link } from 'react-router';
import type { Expense } from '../lib/expenses';
import { SyncBadge, money, syncStateOf } from './finance';

const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const monthTitle = (d: string) => {
  const [y, m] = d.split('-');
  return new Date(Number(y), Number(m) - 1, 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
};

export function ExpenseList({ items, me, nameOf, showGroup }: {
  items: Expense[]; me: string; nameOf: (id: string) => string; showGroup?: (gid: string | null) => string;
}) {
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
        const payerText = e.payers.length > 1 ? `${e.payers.length} pessoas pagaram` : `${e.payers[0]?.id === me ? 'Você' : nameOf(e.payers[0]?.id)} pagou ${money(e.amount, e.currency)}`;
        const [, mm, dd] = e.date.split('-');
        const st = syncStateOf(e);
        if (e.kind === 'payment') {
          const from = e.payers[0]?.id ?? '', to = e.shares[0]?.id ?? '';
          return [header, (
            <Link key={e.id} to={`/despesa/${e.id}`} className={`exp exp--payment${e.deleted ? ' exp--deleted' : ''}`}>
              <span className="exp__date" aria-hidden="true"><b>{dd}</b>{MONTHS[Number(mm) - 1]}</span>
              <span className="exp__main">
                <span className="exp__title"><span>💸 {from === me ? 'Você' : nameOf(from)} pagou {to === me ? 'você' : nameOf(to)}</span><SyncBadge state={st} /></span>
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
              <span className="exp__title"><span>{e.description}</span><SyncBadge state={st} /></span>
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
