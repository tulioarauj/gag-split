// Busca nas suas despesas e pagamentos: palavras, categoria, squad, período e tipo.
// Os filtros ficam na URL (?q=&cat=&sq=&de=&ate=&tipo=), então dá para voltar e para abrir a busca já filtrada.
import { useMemo } from 'react';
import { useSearchParams } from 'react-router';
import {
  CATEGORIES, dayKeyOf, expensesTable, isCategory, isDayKey, matchesFilter, monthRange, myShareOf, shiftMonth,
  type CategoryId, type SearchFilter,
} from '@gagsplit/domain';
import { useSession } from '../state/session';
import { useData } from '../state/data';
import { useMyExpenses } from '../state/mine';
import { ExportButtons } from '../components/ExportButtons';
import { EmptyState, Field, Spinner } from '../components/ui';
import { ExpenseList } from '../components/ExpenseList';
import { Icon } from '../components/Icon';
import { money } from '../components/finance';

type Period = '' | 'mes' | 'mes-passado' | '3m' | 'ano';
const PERIODS: { id: Period; label: string }[] = [
  { id: '', label: 'Qualquer data' }, { id: 'mes', label: 'Este mês' }, { id: 'mes-passado', label: 'Mês passado' },
  { id: '3m', label: 'Últimos 3 meses' }, { id: 'ano', label: 'Este ano' },
];

function periodRange(p: Period, today = dayKeyOf()): { from?: string; to?: string } {
  const month = today.slice(0, 7);
  if (p === 'mes') return monthRange(month);
  if (p === 'mes-passado') return monthRange(shiftMonth(month, -1));
  if (p === '3m') return { from: monthRange(shiftMonth(month, -2)).from, to: today };
  if (p === 'ano') return { from: `${today.slice(0, 4)}-01-01`, to: today };
  return {};
}

export function SearchPage() {
  const { user } = useSession();
  const data = useData();
  const uid = user!.uid;
  const mine = useMyExpenses(uid);
  const [sp, setSp] = useSearchParams();

  const text = sp.get('q') ?? '';
  const cats = (sp.get('cat') ?? '').split(',').filter(isCategory) as CategoryId[];
  const sq = sp.get('sq') ?? 'any';
  const kind = (sp.get('tipo') ?? 'any') as SearchFilter['kind'];
  const period = (sp.get('p') ?? '') as Period;
  const de = sp.get('de'), ate = sp.get('ate');
  const range = de && ate && isDayKey(de) && isDayKey(ate) ? { from: de, to: ate } : periodRange(period);

  const set = (k: string, v: string | null) => setSp(prev => {
    const n = new URLSearchParams(prev);
    if (v) n.set(k, v); else n.delete(k);
    if (k === 'p') { n.delete('de'); n.delete('ate'); }
    return n;
  }, { replace: true });

  const filter: SearchFilter = { text, categories: cats, groupId: sq === 'any' ? 'any' : sq === 'none' ? null : sq, kind, ...range };
  const fkey = JSON.stringify(filter); // o filtro é refeito a cada render: a chave estável evita refiltrar à toa
  const results = useMemo(() => mine.items.filter(e => matchesFilter(e, JSON.parse(fkey) as SearchFilter)), [mine.items, fkey]);
  const myTotal: Record<string, number> = {};
  for (const e of results) if (e.kind !== 'payment' && e.status !== 'rejected' && e.status !== 'awaiting') myTotal[e.currency] = (myTotal[e.currency] ?? 0) + myShareOf(e, uid);

  const groupName = (gid: string | null) => (gid ? data.groups.find(g => g.id === gid)?.name ?? data.pastGroups.find(g => g.id === gid)?.name ?? 'Squad' : 'Sem squad');
  const allGroups = [...data.groups, ...data.pastGroups];
  const anyFilter = text || cats.length || sq !== 'any' || kind !== 'any' || period || de;

  return (
    <div className="stack">
      <header className="topbar"><div className="topbar__titles"><h1>Buscar</h1></div></header>

      <div className="search-box">
        <Icon name="search" />
        <input type="search" className="input" placeholder="Mercado, Uber, aniversário…" aria-label="Buscar nas despesas"
          value={text} onChange={e => set('q', e.target.value)} autoFocus />
      </div>

      <div className="chips" role="group" aria-label="Categorias">
        {CATEGORIES.map(c => {
          const on = cats.includes(c.id);
          return (
            <button key={c.id} type="button" aria-pressed={on} className={`chip${on ? ' chip--on' : ''}`}
              onClick={() => set('cat', (on ? cats.filter(x => x !== c.id) : [...cats, c.id]).join(','))}>
              <span aria-hidden="true">{c.emoji}</span> {c.label}
            </button>
          );
        })}
      </div>

      <div className="filters">
        <Field label="Squad">{id => (
          <select id={id} className="select" value={sq} onChange={e => set('sq', e.target.value === 'any' ? null : e.target.value)}>
            <option value="any">Todos</option>
            <option value="none">Fora de squads</option>
            {allGroups.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}
          </select>
        )}</Field>
        <Field label="Período">{id => (
          <select id={id} className="select" value={de ? 'custom' : period} onChange={e => set('p', e.target.value || null)}>
            {de ? <option value="custom">{`${de.split('-').reverse().join('/')} a ${ate?.split('-').reverse().join('/')}`}</option> : null}
            {PERIODS.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}
          </select>
        )}</Field>
        <Field label="Tipo">{id => (
          <select id={id} className="select" value={kind} onChange={e => set('tipo', e.target.value === 'any' ? null : e.target.value)}>
            <option value="any">Tudo</option><option value="expense">Despesas</option><option value="payment">Pagamentos</option>
          </select>
        )}</Field>
      </div>

      {mine.loading ? <Spinner /> : results.length ? (
        <>
          <p className="muted" aria-live="polite">
            {results.length} {results.length === 1 ? 'resultado' : 'resultados'}
            {Object.keys(myTotal).length ? ` · sua parte: ${Object.entries(myTotal).map(([c, v]) => money(v, c)).join(' · ')}` : ''}
          </p>
          <ExportButtons label="Exportar resultados (CSV)" base={`gagsplit-busca-${dayKeyOf()}`} table={() => expensesTable(
            [...results].sort((a, b) => a.date.localeCompare(b.date)), uid, id => (id === uid ? 'Você' : data.person(id).name), groupName)} />
          <ExpenseList items={results} me={uid} nameOf={id => (id === uid ? 'Você' : data.person(id).name)} showGroup={groupName} />
        </>
      ) : (
        <EmptyState art={<Icon name="search" size={44} />} title={anyFilter ? 'Nada encontrado.' : 'Nenhuma despesa ainda.'}>
          {anyFilter ? 'Tente outras palavras ou tire algum filtro.' : 'Quando você lançar contas, elas aparecem aqui.'}
        </EmptyState>
      )}
    </div>
  );
}
