// Relatórios: quanto VOCÊ gastou (a sua parte em cada despesa), por mês, categoria e squad.
// Gráficos de uma série só: uma cor (violeta claro, validada sobre o fundo), sem legenda, valor escrito
// ao lado de cada barra, dica no foco/toque e a opção de ver tudo como tabela.
import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { categoryOf, countsAsSpending, dayKeyOf, expensesTable, monthlySpending, monthRange, shiftMonth, spendingReport } from '@gagsplit/domain';
import { ExportButtons } from '../components/ExportButtons';
import { useSession } from '../state/session';
import { useData } from '../state/data';
import { useMyExpenses } from '../state/mine';
import { EmptyState, Spinner } from '../components/ui';
import { Icon } from '../components/Icon';
import { money } from '../components/finance';

const monthLabel = (m: string, style: 'long' | 'short' = 'long') => {
  const [y, mm] = m.split('-').map(Number);
  const s = new Date(y, mm - 1, 1).toLocaleDateString('pt-BR', style === 'long' ? { month: 'long', year: 'numeric' } : { month: 'short' });
  return style === 'short' ? s.replace('.', '') : s;
};
const pct = (v: number, total: number) => (total ? Math.round((v / total) * 100) : 0);

export function ReportsPage() {
  const { user, data: me } = useSession();
  const data = useData();
  const nav = useNavigate();
  const uid = user!.uid;
  const mine = useMyExpenses(uid);
  const thisMonth = dayKeyOf().slice(0, 7);
  const [month, setMonth] = useState(thisMonth);
  const currencies = useMemo(() => [...new Set(mine.items.filter(e => e.kind !== 'payment').map(e => e.currency))], [mine.items]);
  const [cur, setCur] = useState<string | null>(null);
  const currency = cur ?? (currencies.includes(me?.prefs.currency ?? 'BRL') ? me?.prefs.currency ?? 'BRL' : currencies[0] ?? 'BRL');
  const [asTable, setAsTable] = useState(false);

  const { from, to } = monthRange(month);
  const rep = useMemo(() => spendingReport(mine.items, uid, currency, from, to), [mine.items, uid, currency, from, to]);
  const trend = useMemo(() => monthlySpending(mine.items, uid, currency, month, 6), [mine.items, uid, currency, month]);
  const prev = trend[trend.length - 2]?.amount ?? 0;
  const maxCat = Math.max(1, ...rep.byCategory.map(c => c.amount));
  const maxMonth = Math.max(1, ...trend.map(t => t.amount));
  const groupName = (gid: string | null) => (gid ? data.groups.find(g => g.id === gid)?.name ?? data.pastGroups.find(g => g.id === gid)?.name ?? 'Squad' : 'Fora de squads');
  const searchLink = (extra: Record<string, string>) => `/buscar?${new URLSearchParams({ de: from, ate: to, tipo: 'expense', ...extra })}`;

  if (mine.loading) return <Spinner />;
  return (
    <div className="stack">
      <header className="topbar"><div className="topbar__titles"><h1>Relatórios</h1></div></header>

      <div className="month-nav">
        <button className="icon-btn" aria-label="Mês anterior" onClick={() => setMonth(shiftMonth(month, -1))}><Icon name="back" /></button>
        <strong>{monthLabel(month)}</strong>
        <button className="icon-btn" aria-label="Próximo mês" disabled={month >= thisMonth} onClick={() => setMonth(shiftMonth(month, 1))}><Icon name="chevron" /></button>
        {currencies.length > 1 ? (
          <select className="select select--sm" aria-label="Moeda" value={currency} onChange={e => setCur(e.target.value)}>
            {currencies.map(c => <option key={c}>{c}</option>)}
          </select>
        ) : null}
      </div>

      <section className="card card--hero" aria-label="Total do mês">
        <p className="hero-balance__label">Sua parte nas despesas</p>
        <p className="amount">{money(rep.total, currency)}</p>
        <p className="muted" style={{ marginTop: 8 }}>
          {rep.count} {rep.count === 1 ? 'despesa' : 'despesas'}
          {prev || rep.total ? ` · mês anterior: ${money(prev, currency)}` : ''}
        </p>
      </section>

      {!rep.total && !trend.some(t => t.amount) ? (
        <EmptyState art={<Icon name="chart" size={44} />} title="Sem gastos por aqui.">
          Lance contas e o GagSplit mostra para onde vai o seu dinheiro. Pagamentos (acertos) não contam como gasto.
        </EmptyState>
      ) : (
        <>
          <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 'var(--s-2)' }}>
            {rep.count ? (
              <ExportButtons label="Exportar o mês (CSV)" base={`gagsplit-${month}-${currency}`} table={() => expensesTable(
                mine.items.filter(e => countsAsSpending(e) && e.currency === currency && e.date >= from && e.date <= to).sort((a, b) => a.date.localeCompare(b.date)),
                uid, id => (id === uid ? 'Você' : data.person(id).name), groupName)} />
            ) : <span />}
            <button className="btn btn--ghost btn--sm" aria-pressed={asTable} onClick={() => setAsTable(!asTable)}>
              {asTable ? 'Ver gráficos' : 'Ver como tabela'}
            </button>
          </div>

          <section aria-labelledby="h-cat">
            <h2 id="h-cat" className="section-title">Por categoria</h2>
            {!rep.byCategory.length ? <p className="muted">Nenhuma despesa neste mês.</p> : asTable ? (
              <table className="data-table">
                <thead><tr><th scope="col">Categoria</th><th scope="col">Sua parte</th><th scope="col">%</th></tr></thead>
                <tbody>{rep.byCategory.map(c => (
                  <tr key={c.id}><td>{categoryOf(c.id).emoji} {categoryOf(c.id).label}</td><td>{money(c.amount, currency)}</td><td>{pct(c.amount, rep.total)}%</td></tr>
                ))}</tbody>
              </table>
            ) : (
              <div className="card hbars">
                {rep.byCategory.map(c => {
                  const k = categoryOf(c.id);
                  return (
                    <Link key={c.id} to={searchLink({ cat: c.id })} className="hbar"
                      aria-label={`${k.label}: ${money(c.amount, currency)}, ${pct(c.amount, rep.total)}% do mês. Ver despesas`}>
                      <span className="hbar__label"><span aria-hidden="true">{k.emoji}</span> {k.label}</span>
                      <span className="hbar__track" aria-hidden="true">
                        <span className="hbar__fill" style={{ width: `${Math.max(2, (c.amount / maxCat) * 100)}%` }} />
                        <span className="tip">{pct(c.amount, rep.total)}% do mês</span>
                      </span>
                      <span className="hbar__value money">{money(c.amount, currency)}</span>
                    </Link>
                  );
                })}
              </div>
            )}
          </section>

          <section aria-labelledby="h-trend">
            <h2 id="h-trend" className="section-title">Últimos 6 meses</h2>
            {asTable ? (
              <table className="data-table">
                <thead><tr><th scope="col">Mês</th><th scope="col">Sua parte</th></tr></thead>
                <tbody>{trend.map(t => <tr key={t.month}><td>{monthLabel(t.month)}</td><td>{money(t.amount, currency)}</td></tr>)}</tbody>
              </table>
            ) : (
              <div className="card vbars" role="group" aria-label="Gasto por mês">
                {trend.map(t => (
                  <button key={t.month} className={`vbar${t.month === month ? ' vbar--on' : ''}`} onClick={() => setMonth(t.month)}
                    aria-pressed={t.month === month} aria-label={`${monthLabel(t.month)}: ${money(t.amount, currency)}`}>
                    <span className="vbar__track" aria-hidden="true">
                      <span className="vbar__fill" style={{ height: `${t.amount ? Math.max(3, (t.amount / maxMonth) * 100) : 0}%` }} />
                      <span className="tip">{money(t.amount, currency)}</span>
                    </span>
                    <span className="vbar__label" aria-hidden="true">{monthLabel(t.month, 'short')}</span>
                  </button>
                ))}
              </div>
            )}
          </section>

          {rep.byGroup.length ? (
            <section aria-labelledby="h-grp">
              <h2 id="h-grp" className="section-title">Por squad</h2>
              <div className="card card--flush">
                {rep.byGroup.map(g => (
                  <button key={g.groupId ?? '-'} className="list-item" onClick={() => nav(searchLink({ sq: g.groupId ?? 'none' }))}>
                    <Icon name={g.groupId ? 'squad' : 'users'} />
                    <span className="list-item__label">{groupName(g.groupId)}<small>{pct(g.amount, rep.total)}% do mês</small></span>
                    <span className="money">{money(g.amount, currency)}</span>
                    <Icon name="chevron" className="list-item__chev" />
                  </button>
                ))}
              </div>
            </section>
          ) : null}
          <p className="muted" style={{ fontSize: 12 }}>Conta a sua parte em cada despesa (não o que você pagou pelas outras). Pagamentos não entram.</p>
        </>
      )}
    </div>
  );
}
