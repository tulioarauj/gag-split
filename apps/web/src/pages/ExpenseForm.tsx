// Lançar uma conta (ou editar). As partes são calculadas ao vivo pelo domínio, o mesmo código que o servidor usa.
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Navigate, useNavigate, useParams, useSearchParams } from 'react-router';
import { doc } from 'firebase/firestore';
import {
  computeShares, CURRENCIES, dayKeyOf, isDayKey, itemsTotal, parseAmount, PERCENT_TOTAL, SPLIT_MODES, toInputValue,
  activeMemberIds, CATEGORIES, changedFields, suggestCategory, buildInstallment, formatDay, FREQS, installmentsPlan, RECUR_COUNT_MAX,
  type AmountMode, type Freq, type RecurrenceRule, type CategoryId, type ExpenseDoc, type SplitItem, type SplitMode, type SplitSpec,
} from '@gagsplit/domain';
import { db } from '../lib/firebase';
import { saveExpense, type Expense, type ExpenseDraft } from '../lib/expenses';
import { createRecurrence } from '../lib/recurrences';
import { callError } from '../lib/groups';
import { useSession } from '../state/session';
import { useData, type Group } from '../state/data';
import { useLiveDoc } from '../state/live';
import { usePeopleSearch } from '../state/peopleSearch';
import { Avatar, Button, Field, Spinner, TextInput, EmptyState } from '../components/ui';
import { AmountBox, MoneyInput, PeoplePicker, money, type PersonOpt } from '../components/finance';
import { Icon } from '../components/Icon';
import { useToast } from '../components/Toasts';

let itemSeq = 0;
const newItem = (): SplitItem => ({ id: 'i' + ++itemSeq + Date.now().toString(36), name: '', amount: 0, ids: [] });

export function ExpenseFormPage() {
  const { id } = useParams();
  const ex = useLiveDoc<ExpenseDoc>(id ? doc(db, 'expenses', id) : null, 'exp:' + id);
  const [params] = useSearchParams();
  const data = useData();
  if (id) {
    if (ex.loading || !data.ready) return <Spinner />;
    if (!ex.data) return <EmptyState art={<Icon name="receipt" size={44} />} title="Despesa não encontrada." />;
    // Pagamento não se edita: estorna e registra de novo (fica tudo no histórico)
    if (ex.data.kind === 'payment') return <Navigate to={`/despesa/${id}`} replace />;
    const g = ex.data.groupId ? data.groups.find(x => x.id === ex.data!.groupId) ?? data.pastGroups.find(x => x.id === ex.data!.groupId) : undefined;
    return <ExpenseForm key={id} existing={ex.data as Expense} group={g ?? null} />;
  }
  const squad = params.get('squad'), friend = params.get('amiga');
  if (!data.ready) return <Spinner />;
  if (squad) {
    const g = data.groups.find(x => x.id === squad);
    if (!g) return <EmptyState art={<Icon name="squad" size={44} />} title="Squad não encontrado." />;
    return <ExpenseForm key={'g' + squad} group={g} />;
  }
  if (params.has('amiga') || params.get('sem') === 'squad') return <ExpenseForm key={'f' + friend} group={null} friend={friend ?? undefined} />;
  return <PickContext />;
}

/** Sem contexto: escolher o squad ou "sem squad". */
function PickContext() {
  const { groups } = useData();
  const nav = useNavigate();
  const active = groups.filter(g => g.status === 'active');
  return (
    <div className="stack">
      <h1>Lançar uma conta</h1>
      <p className="ink-2">Onde vamos dividir esse babado?</p>
      <div className="card card--flush">
        {active.map(g => (
          <button key={g.id} className="list-item" onClick={() => nav(`/lancar?squad=${g.id}`)}>
            <Icon name="squad" /><span className="list-item__label">{g.name}<small>{Object.values(g.members).filter(m => m.active).length} pessoas</small></span>
            <Icon name="chevron" className="list-item__chev" />
          </button>
        ))}
        <button className="list-item" onClick={() => nav('/lancar?sem=squad')}>
          <Icon name="users" /><span className="list-item__label">Sem squad<small>Com suas amizades ou qualquer pessoa do GagSplit</small></span>
          <Icon name="chevron" className="list-item__chev" />
        </button>
      </div>
    </div>
  );
}

type ValueMap = Record<string, string>;

function ExpenseForm({ group, existing, friend }: { group: Group | null; existing?: Expense; friend?: string }) {
  const { user, data: me, prefs } = useSession();
  const data = useData();
  const nav = useNavigate();
  const toast = useToast();
  const uid = user!.uid;

  // Quem não é amizade, escolhido pela busca (só fora de squad): precisa aceitar a conta
  const [guests, setGuests] = useState<PersonOpt[]>([]);
  // Quem pode participar
  const pool: PersonOpt[] = useMemo(() => {
    const ids = group
      ? [...new Set([...activeMemberIds(group), ...(existing?.involved ?? [])])].filter(x => group.members[x])
      : [...new Set([uid, ...data.friends.map(f => f.id), ...(existing?.involved ?? []), ...guests.map(x => x.id)])];
    const opts = ids.map(id => {
      const p = guests.find(x => x.id === id) ?? data.person(id);
      return { id, name: id === uid ? 'Você' : p.name, photo: p.photo, ghost: p.ghost };
    });
    return opts.sort((a, b) => (a.id === uid ? -1 : b.id === uid ? 1 : a.name.localeCompare(b.name, 'pt-BR')));
  }, [group, existing, data, uid, guests]);

  const e = existing;
  const [description, setDescription] = useState(e?.description ?? '');
  const [amount, setAmount] = useState<number | null>(e?.amount ?? null);
  const [currency, setCurrency] = useState(e?.currency ?? group?.currency ?? prefs.currency);
  const [date, setDate] = useState(e?.date ?? dayKeyOf());
  const [notes, setNotes] = useState(e?.notes ?? '');
  // Categoria: palpite pela descrição até a pessoa escolher uma (aí vale a escolha)
  const [picked, setPicked] = useState<CategoryId | null>(e?.category ?? null);
  const [pickedByHand, setPickedByHand] = useState(!!e?.category);
  const category = pickedByHand ? picked : suggestCategory(description);
  const [multiPay, setMultiPay] = useState((e?.payers.length ?? 1) > 1);
  const [payer, setPayer] = useState(e?.payers[0]?.id ?? uid);
  const [payVals, setPayVals] = useState<ValueMap>(() => Object.fromEntries((e?.payers ?? []).map(p => [p.id, toInputValue(p.amount, e!.currency)])));
  const [mode, setMode] = useState<SplitMode>(e?.split.mode ?? 'equal');
  const [selected, setSelected] = useState<string[]>(() =>
    e ? e.split.entries.map(x => x.id) : group ? pool.map(p => p.id) : [uid, ...(friend ? [friend] : [])]);
  const [vals, setVals] = useState<ValueMap>(() => initialVals(e));
  const [items, setItems] = useState<SplitItem[]>(() => e?.split.items ?? [newItem()]);
  const [extras, setExtras] = useState(() => e?.split.extras ?? { tax: 0, tip: 0, discount: 0 });
  const [err, setErr] = useState('');
  // Repetir: nunca, ou toda semana/mês/ano; sem fim ou N vezes (parcelas)
  const [freq, setFreq] = useState<Freq | ''>('');
  const [times, setTimes] = useState('');
  const [amountMode, setAmountMode] = useState<AmountMode>('total');
  const [busy, setBusy] = useState(false);
  // Conflito: alguém salvou esta conta enquanto a tela estava aberta. Não sobrescreve sem perguntar.
  const [baseRev, setBaseRev] = useState(e?.rev ?? 0);
  const changedMeanwhile = !!e && e.rev !== baseRev;

  // Conta nova num squad: até a pessoa mexer na divisão, ela acompanha os membros (quem entra com a tela aberta entra junto)
  const [splitTouched, setSplitTouched] = useState(false);
  const poolKey = pool.map(p => p.id).join(',');
  useEffect(() => {
    if (!e && group && !splitTouched) setSelected(poolKey ? poolKey.split(',') : []);
  }, [e, group, splitTouched, poolKey]);
  const toggle = (id: string) => { setSplitTouched(true); setSelected(s => (s.includes(id) ? s.filter(x => x !== id) : [...s, id])); };
  const ordered = pool.filter(p => selected.includes(p.id));

  // Total: na divisão por itens vem dos itens
  const total = mode === 'items' ? itemsTotal(items, extras) : amount ?? 0;

  const spec: SplitSpec = useMemo(() => {
    if (mode === 'items') return { mode, entries: [], items, extras };
    return {
      mode,
      entries: ordered.map(p => ({ id: p.id, value: entryValue(mode, vals[p.id], currency) })),
    };
  }, [mode, ordered, vals, items, extras, currency]);
  const preview = total > 0 ? computeShares(total, spec) : null;

  const payers = multiPay
    ? pool.filter(p => (parseAmount(payVals[p.id] ?? '', currency) ?? 0) > 0).map(p => ({ id: p.id, amount: parseAmount(payVals[p.id], currency)! }))
    : total > 0 ? [{ id: payer, amount: total }] : [];
  const paidSum = payers.reduce((a, p) => a + p.amount, 0);

  // Quem está na conta e não é amizade: precisa aceitar antes de ela entrar nos saldos
  const inBill = new Set([...payers.map(p => p.id), ...(preview?.ok ? preview.shares.map(s => s.id) : mode === 'items' ? items.flatMap(i => i.ids) : ordered.map(p => p.id))]);
  const strangers = group ? [] : pool.filter(p => p.id !== uid && inBill.has(p.id) && !data.friends.some(f => f.id === p.id));

  function addGuest(p: PersonOpt) {
    if (!pool.some(x => x.id === p.id)) setGuests(g => [...g, p]);
    setSelected(s => (s.includes(p.id) ? s : [...s, p.id]));
  }

  const count = times.trim() ? Number(times) : null;
  const rule: RecurrenceRule | null = freq ? { freq, count, amountMode: count ? amountMode : 'each' } : null;

  async function submit(ev: FormEvent) {
    ev.preventDefault();
    setErr('');
    if (!isDayKey(date)) { setErr('Data inválida.'); return; }
    const draft: ExpenseDraft = {
      groupId: group?.id ?? null, description: description.trim(), amount: total, currency, date,
      payers, split: spec, notes: notes.trim(), deleted: e?.deleted ?? false,
      ...(category ? { category } : {}),
    };
    if (changedMeanwhile) { setErr(''); document.getElementById('conflict')?.focus(); return; }
    if (rule && !e && strangers.length) { setErr('Para repetir uma conta sem squad, todo mundo nela precisa ser sua amizade.'); return; }
    if (rule && !e) {
      const first = buildInstallment(draft, rule, 0);
      if (!first.ok) { setErr(first.error); return; }
      if (!navigator.onLine) { setErr('Para criar uma repetição, precisa de internet.'); return; }
      setBusy(true);
      try {
        const res = await createRecurrence({ template: draft, freq: rule.freq, count: rule.count, amountMode: rule.amountMode });
        toast(res.posted ? 'Repetição criada! A primeira já foi lançada. 💅' : `Repetição criada! A primeira entra em ${formatDay(date)}.`, 'success');
        nav(group ? `/squads/${group.id}` : '/', { replace: true });
      } catch (x) { setErr(callError(x)); } finally { setBusy(false); }
      return;
    }
    const r = saveExpense(user!, draft, e);
    if (!r.ok) { setErr(r.error); return; }
    toast(e ? 'Despesa atualizada.' : strangers.length ? `Conta lançada! Agora falta ${strangers.map(p => p.name.split(' ')[0]).join(', ')} aceitar.` : 'Conta lançada! Serviu. 💅', 'success');
    nav(group ? `/squads/${group.id}` : `/despesa/${r.id}`, { replace: true });
  }

  if (!me) return <Spinner />;
  return (
    <form className="stack" onSubmit={submit} noValidate>
      <header>
        <p className="topbar__eyebrow">{group ? group.name : 'Sem squad'}</p>
        <h1>{e ? 'Editar despesa' : 'Lançar uma conta'}</h1>
      </header>

      <div className="card stack">
        <TextInput label="Descrição" value={description} onChange={x => setDescription(x.target.value)} maxLength={120}
          placeholder="Mercado, Uber, jantar…" autoFocus={!e} />
        <div className="field">
          <span className="field__label" id="cat-label">Categoria{!pickedByHand && category ? ' (sugerida)' : ''}</span>
          <div className="chips" role="radiogroup" aria-labelledby="cat-label">
            {CATEGORIES.map(c => (
              <button type="button" key={c.id} role="radio" aria-checked={category === c.id}
                className={`chip${category === c.id ? ' chip--on' : ''}`}
                onClick={() => { setPickedByHand(true); setPicked(category === c.id ? null : c.id); }}>
                <span aria-hidden="true">{c.emoji}</span> {c.label}
              </button>
            ))}
          </div>
        </div>
        {mode === 'items' ? (
          <div className="split-sum"><span>Total (soma dos itens)</span><b className="money">{money(total, currency)}</b></div>
        ) : (
          <MoneyInput label="Valor" value={amount} currency={currency} onChange={setAmount} big />
        )}
        <div className="row" style={{ alignItems: 'flex-start' }}>
          <div className="grow">
            <Field label="Data">{fid => <input id={fid} className="input" type="date" value={date} onChange={x => setDate(x.target.value)} />}</Field>
          </div>
          <div style={{ width: 120 }}>
            <Field label="Moeda">{fid => (
              <select id={fid} className="select" value={currency} onChange={x => setCurrency(x.target.value)}>
                {CURRENCIES.map(c => <option key={c}>{c}</option>)}
              </select>
            )}</Field>
          </div>
        </div>
      </div>

      {!group ? <GuestSearch uid={uid} inBill={id => selected.includes(id)} onAdd={addGuest} /> : null}

      <section className="card stack" aria-labelledby="h-pay">
        <div className="row"><h2 id="h-pay" className="grow" style={{ fontSize: 17 }}>Quem pagou</h2>
          <button type="button" className="link-btn" onClick={() => setMultiPay(m => !m)}>{multiPay ? 'Uma pessoa só' : 'Mais de uma pessoa'}</button>
        </div>
        {!multiPay ? (
          <Field label="Pagou">{fid => (
            <select id={fid} className="select" value={payer} onChange={x => setPayer(x.target.value)}>
              {pool.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          )}</Field>
        ) : (
          <div>
            {pool.map(p => (
              <div className="split-row" key={p.id}>
                <span className="split-row__name">{p.name}</span>
                <AmountBox label={`Quanto ${p.name} pagou`} currency={currency} value={parseAmount(payVals[p.id] ?? '', currency)}
                  onChange={n => setPayVals(v => ({ ...v, [p.id]: n == null ? '' : toInputValue(n, currency) }))} />
              </div>
            ))}
            <SumLine label="Pago" have={paidSum} want={total} currency={currency} />
          </div>
        )}
      </section>

      <section className="card stack" aria-labelledby="h-split">
        <h2 id="h-split" style={{ fontSize: 17 }}>Dividir esse babado</h2>
        <div className="seg" role="group" aria-label="Forma de divisão" style={{ gridAutoColumns: 'minmax(0,1fr)' }}>
          {SPLIT_MODES.map(m => <button type="button" key={m.id} aria-pressed={mode === m.id} onClick={() => setMode(m.id)}>{m.label}</button>)}
        </div>
        {mode !== 'items' ? (
          <>
            <PeoplePicker label="Quem divide" people={pool} selected={selected} onToggle={toggle} />
            {mode !== 'equal' && ordered.length ? (
              <div>
                {ordered.map(p => (
                  <div className="split-row" key={p.id}>
                    <span className="split-row__name">{p.name}</span>
                    {mode === 'exact' || mode === 'adjust' ? (
                      <AmountBox label={`${modeHint(mode)} de ${p.name}`} currency={currency} signed={mode === 'adjust'} value={parseAmount(vals[p.id] ?? '', currency)}
                        onChange={n => setVals(v => ({ ...v, [p.id]: n == null ? '' : toInputValue(n, currency) }))} />
                    ) : <input className="input" inputMode={mode === 'shares' ? 'numeric' : 'decimal'}
                      placeholder={mode === 'shares' ? '1' : '0'}
                      aria-label={`${modeHint(mode)} de ${p.name}`}
                      value={vals[p.id] ?? ''} onChange={x => setVals(v => ({ ...v, [p.id]: x.target.value }))} />}
                  </div>
                ))}
                {mode === 'exact' ? <SumLine label="Soma das partes" have={ordered.reduce((a, p) => a + (parseAmount(vals[p.id] ?? '', currency) ?? 0), 0)} want={total} currency={currency} /> : null}
                {mode === 'percent' ? <PercentLine have={ordered.reduce((a, p) => a + (parseAmount(vals[p.id] ?? '', 'BRL') ?? 0), 0)} /> : null}
                <p className="field__hint">{modeHelp(mode)}</p>
              </div>
            ) : null}
          </>
        ) : (
          <ItemsEditor items={items} setItems={setItems} extras={extras} setExtras={setExtras} pool={pool} currency={currency} />
        )}

        {preview ? (
          preview.ok ? (
            <div className="card card--flush" style={{ background: 'var(--surface-2)' }} aria-live="polite">
              {preview.shares.map(s => (
                <div className="debt-line" key={s.id}>
                  <span className="grow">{pool.find(p => p.id === s.id)?.name ?? data.person(s.id).name}</span>
                  <b className="money">{money(s.amount, currency)}</b>
                </div>
              ))}
            </div>
          ) : <p className="field__error" role="alert">{preview.error}</p>
        ) : null}
        {strangers.length ? (
          <p className="field__hint" style={{ margin: 0 }} aria-live="polite">
            {strangers.map(p => p.name).join(', ')} {strangers.length > 1 ? 'não estão nas suas amizades' : 'não está nas suas amizades'}{e
              ? ': quem entrar agora, ou tiver o valor alterado, precisa aceitar antes de a mudança valer nos saldos.'
              : `${strangers.length > 1 ? ' e precisam' : ' e precisa'} aceitar a conta antes de ela entrar nos saldos.`}
          </p>
        ) : null}
      </section>

      {!e ? (
        <section className="card stack" aria-labelledby="h-rep">
          <h2 id="h-rep" style={{ fontSize: 17 }}>Repetir</h2>
          <div className="chips" role="radiogroup" aria-labelledby="h-rep">
            {[{ id: '' as const, label: 'Não repete' }, ...FREQS].map(f => (
              <button type="button" key={f.id || 'no'} role="radio" aria-checked={freq === f.id}
                className={`chip${freq === f.id ? ' chip--on' : ''}`} onClick={() => setFreq(f.id)}>{f.label}</button>
            ))}
          </div>
          {freq ? (
            <>
              <TextInput label="Quantas vezes (opcional)" inputMode="numeric" value={times} placeholder="Sem fim"
                onChange={x => setTimes(x.target.value.replace(/\D/g, '').slice(0, 3))}
                hint={`Deixe vazio para repetir até você parar. De 2 a ${RECUR_COUNT_MAX} para parcelas.`} />
              {count ? (
                <div className="chips" role="radiogroup" aria-label="O valor digitado é">
                  {([['total', `É o total (dividido em ${count})`], ['each', 'É o de cada parcela']] as const).map(([id, label]) => (
                    <button type="button" key={id} role="radio" aria-checked={amountMode === id}
                      className={`chip${amountMode === id ? ' chip--on' : ''}`} onClick={() => setAmountMode(id)}>{label}</button>
                  ))}
                </div>
              ) : null}
              {rule && total > 0 && isDayKey(date) ? <p className="ink-2" aria-live="polite">{planText(rule, total, date, currency)}</p> : null}
              {mode === 'items' ? <p className="field__error">A divisão por itens não dá para repetir. Use outra forma de dividir.</p> : null}
              <p className="field__hint" style={{ margin: 0 }}>Cada parcela é lançada sozinha na data dela. Dá para mudar ou parar as próximas no card "Próximas parcelas".</p>
            </>
          ) : null}
        </section>
      ) : null}

      <div className="card">
        <Field label="Observações (opcional)">{fid => (
          <textarea id={fid} className="input" style={{ minHeight: 80, paddingTop: 12 }} maxLength={1000} value={notes} onChange={x => setNotes(x.target.value)} />
        )}</Field>
      </div>

      {changedMeanwhile ? (
        <div id="conflict" tabIndex={-1} className="banner banner--danger stack-sm" role="alert" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
          <span>{data.person(e!.updatedBy).name} salvou esta conta enquanto você editava
            {changedFields(e!, { ...e!, description: description.trim(), amount: total, currency, date, payers, split: spec, notes: notes.trim() }).length
              ? '. Se você salvar, a sua versão substitui a que foi salva.' : ', mas o que você mudou continua igual.'}</span>
          <div className="row" style={{ gap: 'var(--s-2)', flexWrap: 'wrap' }}>
            <Button size="sm" variant="ghost" onClick={() => nav(`/despesa/${e!.id}`, { replace: true })}>Ver a versão nova</Button>
            <Button size="sm" variant="primary" onClick={() => setBaseRev(e!.rev)}>Manter a minha (depois toque em Salvar)</Button>
          </div>
        </div>
      ) : null}
      {err ? <p className="field__error" role="alert">{err}</p> : null}
      <Button type="submit" variant="primary" busy={busy}>{e ? 'Salvar alterações' : rule ? 'Criar repetição' : 'Lançar uma conta'}</Button>
      <Button variant="ghost" onClick={() => nav(-1)}>Cancelar</Button>
    </form>
  );
}

/** Fora de squad: buscar qualquer pessoa com conta no GagSplit para pôr na conta. */
function GuestSearch({ uid, inBill, onAdd }: { uid: string; inBill: (id: string) => boolean; onAdd: (p: PersonOpt) => void }) {
  const [q, setQ] = useState('');
  const { hits, searching, err } = usePeopleSearch(q, uid);
  return (
    <section className="card stack" aria-labelledby="h-guest">
      <h2 id="h-guest" style={{ fontSize: 17 }}>Com quem</h2>
      <div className="search-box">
        <Icon name="search" />
        <input type="search" className="input" value={q} onChange={x => setQ(x.target.value)} autoComplete="off" autoCapitalize="none" spellCheck={false}
          onKeyDown={x => { if (x.key === 'Enter') x.preventDefault(); }}
          placeholder="Nome, @nick ou e-mail" aria-label="Buscar pessoas com conta por nome, @nick ou e-mail" aria-describedby="h-guest-hint" />
      </div>
      <p id="h-guest-hint" className="field__hint" style={{ margin: 0 }}>Dá para dividir com qualquer pessoa do GagSplit. Quem não é sua amizade só precisa aceitar a conta.</p>
      {err ? <p className="field__error" role="alert">{err}</p> : null}
      {searching && !hits ? <Spinner label="Buscando" /> : hits?.length ? (
        <div className="card card--flush" aria-live="polite">
          {hits.map(h => (
            <button type="button" key={h.uid} className="list-item" disabled={inBill(h.uid)} onClick={() => { onAdd({ id: h.uid, name: h.name, photo: h.photo }); setQ(''); }}>
              <Avatar name={h.name} photo={h.photo} />
              <span className="list-item__label">{h.name}{h.nick ? <small>@{h.nick}</small> : null}</span>
              {inBill(h.uid) ? <small className="muted">já está na conta</small> : <Icon name="plus" />}
            </button>
          ))}
        </div>
      ) : hits ? <p className="muted" aria-live="polite">Ninguém encontrado. Quem desligou a busca por nome só aparece pelo e-mail exato.</p> : null}
    </section>
  );
}

function planText(rule: RecurrenceRule, total: number, date: string, currency: string): string {
  const p = installmentsPlan(rule, total, date);
  const every = FREQS.find(f => f.id === rule.freq)!.label.toLowerCase();
  if (!rule.count) return `${money(total, currency)} ${every}, a partir de ${formatDay(date)}.`;
  if (rule.count < 2) return '';
  const each = rule.amountMode === 'total'
    ? `${rule.count}x de ${money(p.rest!, currency)}${p.first !== p.rest ? ` (a 1ª de ${money(p.first, currency)})` : ''}`
    : `${rule.count}x de ${money(total, currency)} (total ${money(total * rule.count, currency)})`;
  return `${each}, ${every}. Última em ${formatDay(p.last!)}.`;
}

function initialVals(e?: Expense): ValueMap {
  if (!e) return {};
  const m = e.split.mode;
  return Object.fromEntries(e.split.entries.map(x => [x.id,
    m === 'exact' || m === 'adjust' ? toInputValue(x.value, e.currency)
      : m === 'percent' ? toInputValue(x.value, 'BRL').replace(/,00$/, '')
        : String(x.value)]));
}

/** Texto digitado -> valor inteiro da entrada conforme o modo. */
function entryValue(mode: SplitMode, raw: string | undefined, currency: string): number {
  const s = (raw ?? '').trim();
  switch (mode) {
    case 'equal': return 1;
    case 'exact': return parseAmount(s || '0', currency) ?? NaN;
    case 'adjust': return parseAmount(s || '0', currency) ?? NaN;
    case 'percent': return parseAmount(s || '0', 'BRL') ?? NaN; // "33,33" -> 3333 pontos-base
    case 'shares': return s ? (/^\d+$/.test(s) ? Number(s) : NaN) : 1;
    default: return 0;
  }
}

const modeHint = (m: SplitMode) => ({ exact: 'Valor', percent: 'Porcentagem', shares: 'Cotas', adjust: 'Ajuste', equal: '', items: '' }[m]);
const modeHelp = (m: SplitMode) => ({
  exact: 'Quanto cada pessoa paga. A soma precisa dar o total.',
  percent: 'Porcentagem de cada pessoa. Precisa somar 100%.',
  shares: 'Cotas: quem tem 2 paga o dobro de quem tem 1.',
  adjust: 'Valor a mais (ou a menos, com "-") além da parte igual.',
  equal: '', items: '',
}[m]);

function SumLine({ label, have, want, currency }: { label: string; have: number; want: number; currency: string }) {
  const diff = want - have;
  return (
    <div className={`split-sum ${diff === 0 ? 'split-sum--ok' : 'split-sum--bad'}`} aria-live="polite">
      <span>{label}: {money(have, currency)} de {money(want, currency)}</span>
      <b>{diff === 0 ? 'Fechou ✓' : diff > 0 ? `Falta ${money(diff, currency)}` : `Passou ${money(-diff, currency)}`}</b>
    </div>
  );
}

function PercentLine({ have }: { have: number }) {
  const diff = PERCENT_TOTAL - have;
  const pct = (n: number) => (n / 100).toLocaleString('pt-BR', { maximumFractionDigits: 2 }) + '%';
  return (
    <div className={`split-sum ${diff === 0 ? 'split-sum--ok' : 'split-sum--bad'}`} aria-live="polite">
      <span>Soma: {pct(have)}</span>
      <b>{diff === 0 ? 'Fechou ✓' : diff > 0 ? `Falta ${pct(diff)}` : `Passou ${pct(-diff)}`}</b>
    </div>
  );
}

function ItemsEditor({ items, setItems, extras, setExtras, pool, currency }: {
  items: SplitItem[]; setItems: (f: (x: SplitItem[]) => SplitItem[]) => void;
  extras: { tax: number; tip: number; discount: number }; setExtras: (f: (x: { tax: number; tip: number; discount: number }) => { tax: number; tip: number; discount: number }) => void;
  pool: PersonOpt[]; currency: string;
}) {
  const upd = (id: string, patch: Partial<SplitItem>) => setItems(xs => xs.map(i => (i.id === id ? { ...i, ...patch } : i)));
  return (
    <div className="stack-sm">
      {items.map((it, n) => (
        <div className="item-card" key={it.id}>
          <div className="row">
            <input className="input grow" placeholder={`Item ${n + 1}`} aria-label={`Nome do item ${n + 1}`} maxLength={60}
              value={it.name} onChange={x => upd(it.id, { name: x.target.value })} />
            <AmountBox label={`Valor do item ${n + 1}`} currency={currency} style={{ width: 120 }} value={it.amount || null}
              onChange={v => upd(it.id, { amount: v ?? 0 })} />
            {items.length > 1 ? (
              <button type="button" className="icon-btn" aria-label={`Remover item ${n + 1}`} onClick={() => setItems(xs => xs.filter(i => i.id !== it.id))}><Icon name="close" size={18} /></button>
            ) : null}
          </div>
          <PeoplePicker label="Quem consumiu" people={pool} selected={it.ids}
            onToggle={id => upd(it.id, { ids: it.ids.includes(id) ? it.ids.filter(x => x !== id) : [...it.ids, id] })} />
        </div>
      ))}
      <Button size="sm" inline onClick={() => setItems(xs => [...xs, newItem()])}><Icon name="plus" size={18} /> Adicionar item</Button>
      <div className="row" style={{ alignItems: 'flex-start' }}>
        <div className="grow"><MoneyInput label="Taxa" value={extras.tax || null} currency={currency} onChange={v => setExtras(x => ({ ...x, tax: v ?? 0 }))} /></div>
        <div className="grow"><MoneyInput label="Gorjeta" value={extras.tip || null} currency={currency} onChange={v => setExtras(x => ({ ...x, tip: v ?? 0 }))} /></div>
        <div className="grow"><MoneyInput label="Desconto" value={extras.discount || null} currency={currency} onChange={v => setExtras(x => ({ ...x, discount: v ?? 0 }))} /></div>
      </div>
      <p className="field__hint">Taxa, gorjeta e desconto são divididos na proporção do que cada pessoa consumiu.</p>
    </div>
  );
}
