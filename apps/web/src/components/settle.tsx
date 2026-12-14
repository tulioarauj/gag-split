// Acertos: sugestões de pagamento, registro de pagamento (inteiro ou parcial), Pix copia e cola e cobrança.
// O GagSplit não movimenta dinheiro: o Pix é feito no app do banco; aqui só fica registrado.
import { useEffect, useMemo, useState } from 'react';
import { doc } from 'firebase/firestore';
import { renderSVG } from 'uqr';
import {
  applyToBalances, dayKeyOf, formatPixKey, isDayKey, type DayKey, groupSettled, groupView, pairTransfers, personSettled, personView, pixPayload,
  settlementEffect, type Balances, type Transfer,
} from '@gagsplit/domain';
import { db } from '../lib/firebase';
import { savePayment } from '../lib/expenses';
import { callError, getPix } from '../lib/groups';
import { shareLink } from '../lib/social';
import { useSession } from '../state/session';
import { useData } from '../state/data';
import { useLiveDoc } from '../state/live';
import { Avatar, Button, Field, Sheet, Spinner, TextInput } from './ui';
import { MoneyInput, money } from './finance';
import { Icon } from './Icon';
import { useToast } from './Toasts';
import { celebrate } from './Celebrate';

/** Pix de quem recebe: QR e copia e cola com o valor. Só para BRL. */
function PixBox({ to, toName, amount }: { to: string; toName: string; amount: number | null }) {
  const toast = useToast();
  const [st, setSt] = useState<{ loading: boolean; error?: string; name?: string; pix?: { type: Parameters<typeof formatPixKey>[0]; key: string } | null }>({ loading: true });
  useEffect(() => {
    let alive = true;
    getPix({ uid: to })
      .then(r => alive && setSt({ loading: false, name: r.name, pix: r.pix }))
      .catch(e => alive && setSt({ loading: false, error: callError(e) }));
    return () => { alive = false; };
  }, [to]);
  const payload = useMemo(() => (st.pix ? pixPayload({ key: st.pix.key, name: st.name ?? toName, amount: amount ?? undefined }) : ''), [st, toName, amount]);
  const svg = useMemo(() => (payload ? renderSVG(payload, { ecc: 'M', border: 2, pixelSize: 5, whiteColor: '#ffffff', blackColor: '#000000' }) : ''), [payload]);

  if (st.loading) return <Spinner label="Buscando a chave Pix" />;
  if (st.error) return <p className="muted">{st.error}</p>;
  if (!st.pix) return <p className="muted">{toName} ainda não cadastrou uma chave Pix. Combinem direto.</p>;
  return (
    <div className="pix">
      <p className="card__title">Pague com Pix</p>
      {/* QR gerado aqui mesmo a partir do código (só caminhos SVG, nada vindo de fora) */}
      <div className="pix__qr" role="img" aria-label="QR code do Pix" dangerouslySetInnerHTML={{ __html: svg }} />
      <p className="ink-2" style={{ fontSize: 13 }}>Chave de {toName}: <b>{formatPixKey(st.pix.type, st.pix.key)}</b></p>
      <Button onClick={async () => {
        try { await navigator.clipboard.writeText(payload); toast('Código Pix copiado. Cole no app do seu banco.', 'success'); }
        catch { toast('Não deu para copiar. Use o QR code.', 'error'); }
      }}><Icon name="link" size={20} /> Copiar Pix copia e cola</Button>
      <p className="muted" style={{ fontSize: 12 }}>Confira o nome de quem recebe no app do banco antes de confirmar.</p>
    </div>
  );
}

/**
 * Registrar um pagamento de `from` para `to`. O valor sugerido é o que falta; dá para pagar parte.
 * `before` (saldos do squad) serve para saber se o pagamento quita alguém e celebrar.
 */
export function PaymentSheet({ groupId, from, to, suggested, currency, nameOf, photoOf, before, simplify, date: initialDate, onClose, onDone }: {
  groupId: string | null; from: string; to: string; suggested: number; currency: string;
  /** Data sugerida do pagamento (ao quitar um mês que já passou, o último dia dele); sem ela, hoje */
  date?: DayKey;
  nameOf: (id: string) => string; photoOf?: (id: string) => string; before?: Balances; simplify?: boolean; onClose: () => void;
  /** Depois de registrar: fecha tudo e volta para a tela de baixo (sem isso, só esta janela fecha) */
  onDone?: () => void;
}) {
  const { user, data: meDoc } = useSession();
  const data = useData();
  const toast = useToast();
  // Foto: a que o squad guarda (quando vem de lá) ou a do perfil; sem foto ficam as iniciais
  const photo = (id: string) => photoOf?.(id) || data.person(id).photo;
  const [amount, setAmount] = useState<number | null>(suggested);
  const [notes, setNotes] = useState('');
  const [date, setDate] = useState<DayKey>(initialDate ?? dayKeyOf());
  const [err, setErr] = useState('');
  const me = user!.uid;
  const partial = amount != null && amount > 0 && amount < suggested;
  const over = amount != null && amount > suggested;

  function save() {
    if (!amount || amount <= 0) { setErr('Digite o valor pago.'); return; }
    if (!isDayKey(date)) { setErr('Escolha a data do pagamento.'); return; }
    const r = savePayment(user!, { groupId, from, to, amount, currency, date, notes });
    if (!r.ok) { setErr(r.error); return; }
    toast(partial ? 'Pagamento parcial registrado.' : 'Pagamento registrado.', 'success');
    if (before) {
      const after = applyToBalances(before, currency, settlementEffect(from, to, amount));
      const s = !!simplify;
      if (!groupSettled(before, s) && groupSettled(after, s)) celebrate('Squad quite! Dívida paga. Diva plena.');
      else if ((me === from || me === to) && !personSettled(before, me, s) && personSettled(after, me, s)) celebrate();
    } else if (!partial && !over) celebrate();
    (onDone ?? onClose)();
  }

  async function charge() {
    const lines = [
      `Amiga, eu te amo, mas me paga 💅`,
      `Faltam ${money(amount ?? suggested, currency)} para a gente ficar quite no GagSplit.`,
    ];
    if (currency === 'BRL' && meDoc?.pix) {
      lines.push('', 'Pix copia e cola:', pixPayload({ key: meDoc.pix.key, name: meDoc.name, amount: amount ?? suggested }));
    }
    const r = await shareLink('Cobrança GagSplit', lines.join('\n'), `${location.origin}/`);
    if (r === 'copied') toast('Mensagem copiada. Cole no WhatsApp.', 'success');
  }

  return (
    <Sheet title="Registrar pagamento" onClose={onClose}>
      <div className="stack">
        <div className="pay-route">
          <span><Avatar name={nameOf(from)} photo={photo(from)} size="sm" /> <b>{nameOf(from)}</b></span>
          <Icon name="chevron" />
          <span><Avatar name={nameOf(to)} photo={photo(to)} size="sm" /> <b>{nameOf(to)}</b></span>
        </div>
        <MoneyInput label="Valor pago" value={amount} currency={currency} onChange={v => { setAmount(v); setErr(''); }} big
          hint={partial ? `Pagamento parcial: ainda faltarão ${money(suggested - (amount ?? 0), currency)}.` : over ? 'Passa do que é devido: a diferença vira crédito de quem pagou.' : `Devido: ${money(suggested, currency)}`}
          error={err} />
        <Field label="Data do pagamento" hint={date !== dayKeyOf() ? 'O pagamento entra no mês desta data.' : undefined}>
          {fid => <input id={fid} className="input" type="date" value={date} max={dayKeyOf()} onChange={e => { setDate(e.target.value); setErr(''); }} />}
        </Field>
        <TextInput label="Observação (opcional)" value={notes} onChange={e => setNotes(e.target.value)} maxLength={200} placeholder="Ex.: Pix do mercado" />
        {me === from && currency === 'BRL' ? <PixBox to={to} toName={nameOf(to)} amount={amount} /> : null}
        <Button variant="gold" onClick={save}><Icon name="check" size={20} /> {me === from ? 'Já paguei, registrar' : me === to ? 'Recebi, registrar' : 'Registrar pagamento'}</Button>
        {me === to ? <Button variant="ghost" onClick={charge}><Icon name="share" size={20} /> Cobrar pelo WhatsApp</Button> : null}
        <p className="muted" style={{ fontSize: 12 }}>O GagSplit não move dinheiro: o Pix é feito no app do banco. Aqui fica só o registro, que dá para estornar depois.</p>
      </div>
    </Sheet>
  );
}

/** Linha de sugestão "Fulana paga R$ X a Ciclana". */
function TransferRow({ t, currency, me, nameOf, photoOf, onPick }: {
  t: Transfer; currency: string; me: string; nameOf: (id: string) => string; photoOf: (id: string) => string; onPick: () => void;
}) {
  const mine = t.from === me || t.to === me;
  return (
    <button className={`list-item${mine ? ' list-item--mine' : ''}`} onClick={onPick}>
      <Avatar name={nameOf(t.from)} photo={photoOf(t.from)} size="sm" />
      <span className="list-item__label">
        <span><b>{nameOf(t.from)}</b> paga <b>{nameOf(t.to)}</b></span>
        <small>{t.from === me ? 'você paga' : t.to === me ? 'você recebe' : 'entre elas'}</small>
      </span>
      <span className={`money ${t.from === me ? 'tone-owe' : t.to === me ? 'tone-owed' : ''}`}>{money(t.amount, currency)}</span>
      <Icon name="chevron" className="list-item__chev" />
    </button>
  );
}

/** "Quitar contas" do squad: os pagamentos que zeram todo mundo (simplificados se o squad simplifica). */
export function GroupSettleSheet({ groupId, balances, simplify, nameOf, photoOf, date, period = '', onClose }: {
  groupId: string; balances: Balances; simplify: boolean; nameOf: (id: string) => string; photoOf: (id: string) => string;
  /** Data sugerida para os pagamentos; `period` (ex.: "novembro de 2026"): os saldos são só desse mês */
  date?: DayKey; period?: string; onClose: () => void;
}) {
  const { user } = useSession();
  const me = user!.uid;
  const [pick, setPick] = useState<{ t: Transfer; currency: string } | null>(null);
  const view = groupView(balances, simplify);
  const byCur = Object.entries(view).map(([c, e]) => {
    const ts = pairTransfers(e.pairs);
    // As minhas primeiro
    ts.sort((a, b) => Number(b.from === me || b.to === me) - Number(a.from === me || a.to === me));
    return [c, ts] as const;
  }).filter(([, ts]) => ts.length);

  if (pick) {
    return <PaymentSheet groupId={groupId} from={pick.t.from} to={pick.t.to} suggested={pick.t.amount} currency={pick.currency}
      nameOf={nameOf} photoOf={photoOf} before={balances} simplify={simplify} date={date} onClose={() => setPick(null)} onDone={onClose} />;
  }
  return (
    <Sheet title={period ? `Quitar ${period}` : 'Quitar contas'} onClose={onClose}>
      {byCur.length ? (
        <div className="stack">
          {period ? <p className="ink-2">Só as contas e os pagamentos com data em {period}.</p> : null}
          <p className="ink-2">{simplify
            ? 'Com as dívidas simplificadas, estes são os pagamentos que zeram o squad, com o menor número de Pix.'
            : 'Cada pessoa acerta o que deve a cada outra. Para menos pagamentos, ligue “Simplificar dívidas” nas configurações.'}</p>
          {byCur.map(([c, ts]) => (
            <div className="stack-sm" key={c}>
              {byCur.length > 1 ? <h3>{c}</h3> : null}
              <div className="card card--flush">
                {ts.map(t => <TransferRow key={t.from + t.to} t={t} currency={c} me={me} nameOf={nameOf} photoOf={photoOf} onPick={() => setPick({ t, currency: c })} />)}
              </div>
            </div>
          ))}
          <p className="muted" style={{ fontSize: 12 }}>Toque num pagamento para pagar com Pix ou registrar. Pode ser parcial.</p>
        </div>
      ) : (
        <p className="ink-2">Ninguém deve nada a ninguém {period ? `em ${period}` : 'neste squad'}. Amizade blindada. ✨</p>
      )}
    </Sheet>
  );
}

/** O que uma pessoa e eu temos em aberto num squad (na visão do squad), por moeda. > 0: ela me deve. */
export function squadDebtWith(b: Balances | undefined, simplify: boolean, me: string, other: string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [c, e] of Object.entries(groupView(b ?? {}, simplify))) {
    const v = personView(e, me).find(x => x.id === other)?.amount ?? 0;
    if (v) out[c] = v;
  }
  return out;
}

/** Uma linha por squad em comum: assina o saldo do squad e informa ao pai quanto há em aberto. */
function SquadDebt({ gid, simplify, me, other, report }: { gid: string; simplify: boolean; me: string; other: string; report: (gid: string, v: Record<string, number> | null) => void }) {
  const b = useLiveDoc<{ byCurrency: Balances }>(doc(db, 'groupBalances', gid), 'gb:' + gid);
  const key = JSON.stringify(b.loading ? null : squadDebtWith(b.data?.byCurrency, simplify, me, other));
  useEffect(() => { report(gid, JSON.parse(key)); }, [gid, key, report]);
  return null;
}

/** Acertar com uma amizade: o que está em aberto em cada squad em comum e fora de squads. */
export function FriendSettleSheet({ fid, onClose }: { fid: string; onClose: () => void }) {
  const { user } = useSession();
  const data = useData();
  const me = user!.uid;
  const shared = data.groups.filter(g => g.members[fid] && g.members[me]);
  const [bySquad, setBySquad] = useState<Record<string, Record<string, number> | null>>({});
  const [pick, setPick] = useState<{ groupId: string | null; currency: string; amount: number } | null>(null);
  const report = useMemo(() => (gid: string, v: Record<string, number> | null) => setBySquad(s => ({ ...s, [gid]: v })), []);
  const loading = shared.some(g => bySquad[g.id] === undefined || bySquad[g.id] === null);

  // Fora de squad = saldo total com a pessoa menos o que está nos squads
  const outside: Record<string, number> = { ...data.balanceWith(fid) };
  for (const v of Object.values(bySquad)) for (const [c, x] of Object.entries(v ?? {})) {
    outside[c] = (outside[c] ?? 0) - x;
    if (!outside[c]) delete outside[c];
  }
  const rows: { groupId: string | null; label: string; currency: string; amount: number }[] = [];
  for (const g of shared) for (const [c, v] of Object.entries(bySquad[g.id] ?? {})) rows.push({ groupId: g.id, label: g.name, currency: c, amount: v });
  if (!loading) for (const [c, v] of Object.entries(outside)) rows.push({ groupId: null, label: 'Fora de squads', currency: c, amount: v });

  const name = (id: string) => (id === me ? 'Você' : data.person(id).name);
  if (pick) {
    const from = pick.amount > 0 ? fid : me, to = pick.amount > 0 ? me : fid;
    return <PaymentSheet groupId={pick.groupId} from={from} to={to} suggested={Math.abs(pick.amount)} currency={pick.currency}
      nameOf={name} onClose={() => setPick(null)} onDone={onClose} />;
  }
  return (
    <Sheet title={`Acertar com ${data.person(fid).name.split(' ')[0]}`} onClose={onClose}>
      {shared.map(g => <SquadDebt key={g.id} gid={g.id} simplify={g.simplify} me={me} other={fid} report={report} />)}
      {loading ? <Spinner /> : rows.length ? (
        <div className="stack">
          <div className="card card--flush">
            {rows.map(r => (
              <button key={(r.groupId ?? '-') + r.currency} className="list-item" onClick={() => setPick(r)}>
                <Icon name={r.groupId ? 'squad' : 'users'} />
                <span className="list-item__label">{r.label}<small>{r.amount > 0 ? 'te deve' : 'você deve'}</small></span>
                <span className={`money ${r.amount > 0 ? 'tone-owed' : 'tone-owe'}`}>{money(Math.abs(r.amount), r.currency)}</span>
                <Icon name="chevron" className="list-item__chev" />
              </button>
            ))}
          </div>
          <p className="muted" style={{ fontSize: 12 }}>Cada squad acerta separado, para os saldos de todo mundo no squad continuarem certos.</p>
        </div>
      ) : <p className="ink-2">Vocês estão quites. Amizade blindada. ✨</p>}
    </Sheet>
  );
}
