// Perfil: dados, @nick, busca por nome, chave Pix, preferências, segurança, seus dados (LGPD) e sair.
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { CURRENCIES, DELETED_NAME, formatPixKey, NICK_MAX, PIX_TYPES, type PixKeyType } from '@gagsplit/domain';
import { doc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { useSession } from '../state/session';
import { useLiveDoc } from '../state/live';
import {
  accountKind, changePassword, deleteAccount, downloadJson, exportData, logout, saveName, saveNick, savePix, savePrefs,
  sendReset, setSearchable, type PublicProfile,
} from '../lib/account';
import { authMsg, checkNewPassword, CONFIRM_WORD, confirmOk, isCancel } from '../lib/authCopy';
import { Avatar, Button, Field, Sheet, Spinner, Switch, TextInput } from '../components/ui';
import { Icon } from '../components/Icon';
import { useToast } from '../components/Toasts';
import { VERSION } from '../version';
import { callError } from '../lib/groups';
import { disablePush, enablePush, pushAvailability, pushDeviceId } from '../lib/push';
import { removeAvatar, uploadAvatar } from '../lib/avatar';
import { openCropper } from '../lib/cropper';

type SheetKind = '' | 'photo' | 'name' | 'nick' | 'pix' | 'password' | 'delete';
const errCode = (e: unknown) => (e as { code?: string }).code;

const CURRENCY_NAMES: Record<string, string> = {
  BRL: 'Real (R$)', USD: 'Dólar americano (US$)', EUR: 'Euro (€)', GBP: 'Libra (£)', ARS: 'Peso argentino', CLP: 'Peso chileno',
  MXN: 'Peso mexicano', CAD: 'Dólar canadense', AUD: 'Dólar australiano', CHF: 'Franco suíço', JPY: 'Iene',
};

export function ProfilePage() {
  const { user, data, prefs } = useSession();
  const toast = useToast();
  const [sheet, setSheet] = useState<SheetKind>('');
  const [exporting, setExporting] = useState(false);
  const uid = user?.uid;
  // Perfil público (@nick, aparecer na busca) ao vivo: sai do cache do aparelho na hora, sem o @nick piscar ao abrir,
  // e acompanha as mudanças (trocar o @nick, ligar a busca) sem ler de novo
  const pub = useLiveDoc<PublicProfile>(uid ? doc(db, 'profiles', uid) : null, 'pub:' + uid).data;

  // Link direto para a chave Pix (/perfil#pix, vindo do Início)
  useEffect(() => { if (location.hash === '#pix') setSheet('pix'); if (location.hash === '#nick') setSheet('nick'); }, []);

  if (!user || !data) return <Spinner />;
  const kind = accountKind(user);
  const close = () => setSheet('');

  return (
    <div>
      <header className="profile-head">
        <button type="button" className="avatar-edit" onClick={() => setSheet('photo')} aria-label="Trocar foto">
          <Avatar name={data.name} photo={data.photo} size="lg" />
          <span className="avatar-edit__badge" aria-hidden="true"><Icon name="camera" size={16} /></span>
        </button>
        <div>
          <h1>{data.name}</h1>
          {pub?.nick ? <p className="ink-2">@{pub.nick}</p> : null}
          <p className="muted">{data.email}</p>
        </div>
      </header>

      <h2 className="section-title">Seus dados</h2>
      <div className="card card--flush">
        <button className="list-item" onClick={() => setSheet('photo')}>
          <Icon name="camera" />
          <span className="list-item__label">Foto<small>{data.photo ? 'Toque para trocar' : 'Nenhuma: aparecem suas iniciais'}</small></span>
          <Icon name="chevron" className="list-item__chev" />
        </button>
        <button className="list-item" onClick={() => setSheet('name')}>
          <Icon name="user" />
          <span className="list-item__label">Nome<small>{data.name}</small></span>
          <Icon name="chevron" className="list-item__chev" />
        </button>
        <button className="list-item" onClick={() => setSheet('nick')}>
          <Icon name="sparkle" />
          <span className="list-item__label">@nick<small>{pub?.nick ? `@${pub.nick}` : 'Escolha o seu'}</small></span>
          <Icon name="chevron" className="list-item__chev" />
        </button>
        <button className="list-item" onClick={() => setSheet('pix')} id="pix">
          <Icon name="pix" />
          <span className="list-item__label">
            Chave Pix
            <small>{data.pix ? `${PIX_TYPES.find(t => t.id === data.pix!.type)?.label}: ${formatPixKey(data.pix.type, data.pix.key)}` : 'Nenhuma cadastrada'}</small>
          </span>
          <Icon name="chevron" className="list-item__chev" />
        </button>
      </div>

      <h2 className="section-title">Preferências</h2>
      <div className="card">
        <div className="stack">
          <Field label="Moeda padrão" hint="Usada em despesas novas fora de squads. Cada squad pode ter a sua.">
            {(id, d) => (
              <select id={id} aria-describedby={d} className="select" value={prefs.currency}
                onChange={e => void savePrefs(user, { currency: e.target.value }, prefs)}>
                {CURRENCIES.map(c => <option key={c} value={c}>{CURRENCY_NAMES[c] ?? c}</option>)}
              </select>
            )}
          </Field>
          <Field label="Idioma" hint="Inglês e espanhol chegam depois.">
            {(id, d) => (
              <select id={id} aria-describedby={d} className="select" value={prefs.locale} disabled>
                <option value="pt-BR">Português (Brasil)</option>
              </select>
            )}
          </Field>
          <Switch label="Aparecer na busca por nome" hint="Deixa as pessoas te acharem pelo nome ou @nick. Desligado, só te acham pelo e-mail exato ou pelo seu link."
            checked={pub?.searchable ?? true} onChange={v => {
              setSearchable(user, data, v).catch(() => toast('Não foi possível salvar. Verifique a conexão.', 'error'));
            }} />
          <PushSwitch />
          <Switch label="Menos animações" hint="Desliga confetes e transições (o sistema também pode pedir isso)."
            checked={prefs.reducedMotion} onChange={v => void savePrefs(user, { reducedMotion: v }, prefs)} />
          <Switch label="Aparelho compartilhado" hint="Não guarda seus dados neste aparelho. Funciona só com internet. Vale a partir da próxima abertura."
            checked={prefs.sharedDevice} onChange={v => void savePrefs(user, { sharedDevice: v }, prefs)} />
        </div>
      </div>

      <h2 className="section-title">Segurança</h2>
      <div className="card card--flush">
        {kind.password ? (
          <button className="list-item" onClick={() => setSheet('password')}>
            <Icon name="lock" />
            <span className="list-item__label">Alterar senha</span>
            <Icon name="chevron" className="list-item__chev" />
          </button>
        ) : null}
        <div className="list-item">
          <Icon name="shield" />
          <span className="list-item__label">
            Forma de entrar
            <small>{[kind.google && 'Google', kind.password && 'E-mail e senha'].filter(Boolean).join(' e ')}</small>
          </span>
        </div>
      </div>

      <h2 className="section-title">Privacidade (LGPD)</h2>
      <div className="card card--flush">
        <button className="list-item" disabled={exporting} aria-busy={exporting} onClick={async () => {
          setExporting(true);
          try {
            downloadJson(await exportData(user, data), `gagsplit-meus-dados-${new Date().toISOString().slice(0, 10)}.json`);
            toast('Arquivo com seus dados baixado.', 'success');
          } catch (e) {
            console.error(e);
            toast('Não deu para juntar seus dados agora. Confira a internet e tente de novo.', 'error');
          } finally { setExporting(false); }
        }}>
          <Icon name="download" />
          <span className="list-item__label">Baixar meus dados<small>Tudo o que o GagSplit guarda de você, em JSON</small></span>
        </button>
        <a className="list-item" href="/privacidade.html" target="_blank" rel="noopener">
          <Icon name="doc" />
          <span className="list-item__label">Política de privacidade</span>
          <Icon name="chevron" className="list-item__chev" />
        </a>
        <a className="list-item" href="/termos.html" target="_blank" rel="noopener">
          <Icon name="doc" />
          <span className="list-item__label">Termos de uso</span>
          <Icon name="chevron" className="list-item__chev" />
        </a>
        <button className="list-item" onClick={() => setSheet('delete')} style={{ color: 'var(--danger)' }}>
          <Icon name="trash" />
          <span className="list-item__label">Excluir minha conta</span>
        </button>
      </div>

      <div className="stack" style={{ marginTop: 32 }}>
        <Button onClick={() => void logout()}><Icon name="logout" size={20} /> Sair</Button>
        <p className="center muted" style={{ fontSize: 12 }}>GagSplit v{VERSION} · Dívida paga. Diva plena. ✨</p>
      </div>

      {sheet === 'photo' ? <PhotoSheet onClose={close} /> : null}
      {sheet === 'name' ? <NameSheet onClose={close} /> : null}
      {sheet === 'nick' ? <NickSheet current={pub?.nick ?? ''} onClose={close} /> : null}
      {sheet === 'pix' ? <PixSheet onClose={close} /> : null}
      {sheet === 'password' ? <PasswordSheet onClose={close} /> : null}
      {sheet === 'delete' ? <DeleteSheet onClose={close} /> : null}
    </div>
  );
}

function PhotoSheet({ onClose }: { onClose: () => void }) {
  const { user, data } = useSession();
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<'' | 'up' | 'rm'>('');
  const [err, setErr] = useState('');
  if (!user || !data) return null;
  async function pick(files: FileList | null) {
    const f = files?.[0];
    if (input.current) input.current.value = '';
    if (!f || !user || !data) return;
    if (!f.type.startsWith('image/')) { setErr('Escolha uma imagem.'); return; }
    if (!navigator.onLine) { setErr('Para trocar a foto, precisa de internet.'); return; }
    setErr('');
    // Ajustar: a pessoa posiciona e dá zoom na foto dentro do círculo
    let cut: Blob | null;
    try { cut = await openCropper(f); } catch { setErr('Não deu para abrir essa imagem. Tente uma foto em JPG ou PNG.'); return; }
    if (!cut) return;
    setBusy('up');
    try {
      await uploadAvatar(user, data, cut);
      toast('Foto atualizada.', 'success');
      onClose();
    } catch (e) { console.error(e); setErr('Não foi possível enviar. Verifique a conexão.'); } finally { setBusy(''); }
  }
  async function remove() {
    if (!user || !data) return;
    setBusy('rm'); setErr('');
    try { await removeAvatar(user, data); toast('Foto removida.', 'success'); onClose(); }
    catch (e) { console.error(e); setErr('Não foi possível remover. Verifique a conexão.'); } finally { setBusy(''); }
  }
  return (
    <Sheet title="Sua foto" onClose={onClose}>
      <div className="stack">
        <div className="profile-head"><Avatar name={data.name} photo={data.photo} size="lg" /></div>
        <p className="ink-2">Aparece para suas amizades e nos seus squads.</p>
        <input ref={input} type="file" accept="image/*" hidden aria-label="Escolher foto" onChange={e => void pick(e.target.files)} />
        <Button variant="primary" busy={busy === 'up'} disabled={!!busy} onClick={() => input.current?.click()}>
          <Icon name="camera" size={18} /> {data.photo ? 'Trocar foto' : 'Escolher foto'}
        </Button>
        {data.photo ? <Button busy={busy === 'rm'} disabled={!!busy} onClick={() => void remove()}>Remover foto</Button> : null}
        {err ? <p className="field__error" role="alert">{err}</p> : null}
      </div>
    </Sheet>
  );
}

function NameSheet({ onClose }: { onClose: () => void }) {
  const { user, data } = useSession();
  const toast = useToast();
  const [name, setName] = useState(data?.name ?? '');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!user || !data) return;
    setBusy(true);
    try {
      const bad = await saveName(user, data, name);
      if (bad) { setErr(bad); return; }
      toast('Nome atualizado.', 'success');
      onClose();
    } catch (e2) { console.error(e2); setErr('Não foi possível salvar. Verifique a conexão.'); } finally { setBusy(false); }
  }
  return (
    <Sheet title="Seu nome" onClose={onClose}>
      <form className="stack" onSubmit={submit} noValidate>
        <TextInput label="Nome" value={name} onChange={e => setName(e.target.value)} maxLength={60} autoComplete="name" error={err}
          hint="É assim que suas amizades e os squads veem você." />
        <Button type="submit" variant="primary" busy={busy}>Salvar</Button>
      </form>
    </Sheet>
  );
}

/** Push neste aparelho: liga/desliga; no iPhone explica que precisa instalar o app. */
function PushSwitch() {
  const { user } = useSession();
  const toast = useToast();
  const [avail, setAvail] = useState<'ok' | 'install' | 'unsupported' | null>(null);
  const [on, setOn] = useState(() => !!pushDeviceId() && typeof Notification !== 'undefined' && Notification.permission === 'granted');
  const [busy, setBusy] = useState(false);
  useEffect(() => { void pushAvailability().then(setAvail); }, []);
  if (!avail || avail === 'unsupported') return null;
  if (avail === 'install') {
    return <p className="field__hint" style={{ margin: 0 }}>Para receber notificações no iPhone, instale o GagSplit: no Safari, toque em Compartilhar e depois em “Adicionar à Tela de Início”.</p>;
  }
  return (
    <Switch label={busy ? 'Notificações neste aparelho…' : 'Notificações neste aparelho'}
      hint="Avisos de contas novas, comentários, pedidos de amizade e squads, mesmo com o app fechado."
      checked={on} onChange={async v => {
        if (busy || !user) return;
        setBusy(true);
        try {
          if (v) { const bad = await enablePush(user); if (bad) toast(bad, 'error'); else { setOn(true); toast('Notificações ligadas. 🔔', 'success'); } }
          else { await disablePush(user); setOn(false); }
        } catch (e) { console.error(e); toast('Não deu para mudar as notificações agora.', 'error'); }
        finally { setBusy(false); }
      }} />
  );
}

function NickSheet({ current, onClose }: { current: string; onClose: () => void }) {
  const { user, data } = useSession();
  const toast = useToast();
  const [nick, setNick] = useState(current);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!user || !data) return;
    setBusy(true); setErr('');
    try {
      const bad = await saveNick(user, data, nick);
      if (bad) { setErr(bad); return; }
      toast('@nick atualizado.', 'success');
      onClose();
    } catch (e2) { console.error(e2); setErr('Não foi possível salvar. Verifique a conexão.'); } finally { setBusy(false); }
  }
  return (
    <Sheet title="Seu @nick" onClose={onClose}>
      <form className="stack" onSubmit={submit} noValidate>
        <TextInput label="@nick" value={nick} onChange={e => setNick(e.target.value.replace(/^@/, '').toLowerCase())} maxLength={NICK_MAX}
          autoCapitalize="none" autoComplete="username" spellCheck={false} error={err}
          hint="Único no GagSplit. Letras sem acento, números, ponto ou _ (3 a 20)." />
        <Button type="submit" variant="primary" busy={busy}>Salvar</Button>
      </form>
    </Sheet>
  );
}

function PixSheet({ onClose }: { onClose: () => void }) {
  const { user, data } = useSession();
  const toast = useToast();
  const [type, setType] = useState<PixKeyType>(data?.pix?.type ?? 'cpf');
  const [key, setKey] = useState(data?.pix ? formatPixKey(data.pix.type, data.pix.key) : '');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!user) return;
    setBusy(true); setErr('');
    try {
      const bad = await savePix(user, type, key);
      if (bad) { setErr(bad); return; }
      toast(key.trim() ? 'Chave Pix salva. Agora é só esperar o Pix cair. 💜' : 'Chave Pix removida.', 'success');
      onClose();
    } catch (e2) { console.error(e2); setErr('Não foi possível salvar. Verifique a conexão.'); } finally { setBusy(false); }
  }
  return (
    <Sheet title="Chave Pix" onClose={onClose}>
      <form className="stack" onSubmit={submit} noValidate>
        <p className="ink-2">
          A chave aparece para quem precisa te pagar, a partir da próxima atualização. O GagSplit não faz
          transferências: ele só mostra a chave e registra os pagamentos.
        </p>
        <Field label="Tipo de chave">
          {id => (
            <select id={id} className="select" value={type} onChange={e => { setType(e.target.value as PixKeyType); setErr(''); }}>
              {PIX_TYPES.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
            </select>
          )}
        </Field>
        <TextInput label="Chave" value={key} onChange={e => setKey(e.target.value)} error={err}
          inputMode={type === 'cpf' || type === 'cnpj' ? 'numeric' : type === 'phone' ? 'tel' : type === 'email' ? 'email' : 'text'}
          autoCapitalize="none" spellCheck={false} hint="Deixe em branco e salve para remover." />
        <Button type="submit" variant="primary" busy={busy}>Salvar chave</Button>
      </form>
    </Sheet>
  );
}

function PasswordSheet({ onClose }: { onClose: () => void }) {
  const { user } = useSession();
  const toast = useToast();
  const [cur, setCur] = useState('');
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!user) return;
    const bad = checkNewPassword(pw, pw2);
    if (bad) { setErr(bad); return; }
    setBusy(true); setErr('');
    try {
      await changePassword(user, cur, pw);
      toast('Senha alterada.', 'success');
      onClose();
    } catch (e2) { setErr(authMsg(errCode(e2))); } finally { setBusy(false); }
  }
  return (
    <Sheet title="Alterar senha" onClose={onClose}>
      <form className="stack" onSubmit={submit} noValidate>
        <TextInput label="Senha atual" type="password" value={cur} onChange={e => setCur(e.target.value)} autoComplete="current-password" />
        <TextInput label="Senha nova" type="password" value={pw} onChange={e => setPw(e.target.value)} autoComplete="new-password" hint="Pelo menos 8 caracteres." />
        <TextInput label="Repita a senha nova" type="password" value={pw2} onChange={e => setPw2(e.target.value)} autoComplete="new-password" error={err} />
        <Button type="submit" variant="primary" busy={busy}>Alterar senha</Button>
        <button type="button" className="link-btn" onClick={async () => {
          if (!user?.email) return;
          try { await sendReset(user.email); toast('Enviamos um link para criar uma senha nova.', 'success'); onClose(); }
          catch (e2) { setErr(authMsg(errCode(e2))); }
        }}>Esqueci a senha atual</button>
      </form>
    </Sheet>
  );
}

function DeleteSheet({ onClose }: { onClose: () => void }) {
  const { user } = useSession();
  const [word, setWord] = useState('');
  const [pw, setPw] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  if (!user) return null;
  const kind = accountKind(user);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!user || !confirmOk(word)) return;
    setBusy(true); setErr('');
    try {
      await deleteAccount(user, kind.password ? pw : undefined);
    } catch (e2) {
      const c = errCode(e2);
      if (!isCancel(c)) setErr(c?.startsWith('functions/') ? callError(e2) : authMsg(c));
      setBusy(false);
    }
  }
  return (
    <Sheet title="Excluir minha conta" onClose={onClose}>
      <form className="stack" onSubmit={submit} noValidate>
        <p className="ink-2">
          Isso apaga seu perfil, suas preferências, sua chave Pix, suas amizades e o seu login. <b>Não dá para desfazer.</b>{' '}
          Se quiser guardar uma cópia, baixe seus dados antes.
        </p>
        <p className="ink-2">
          As despesas que você dividiu continuam no histórico das outras pessoas, sem seu nome nem foto
          (aparece “{DELETED_NAME}”). Saldos em aberto não somem: o certo é acertar antes.
        </p>
        <TextInput label={`Digite ${CONFIRM_WORD} para confirmar`} value={word} onChange={e => setWord(e.target.value)} autoCapitalize="characters" autoComplete="off" />
        {kind.password ? (
          <TextInput label="Sua senha" type="password" value={pw} onChange={e => setPw(e.target.value)} autoComplete="current-password" />
        ) : (
          <p className="muted" style={{ fontSize: 13 }}>Vamos pedir para você entrar com o Google de novo, por segurança.</p>
        )}
        <p className="field__error" role="alert">{err}</p>
        <Button type="submit" variant="danger" busy={busy} disabled={!confirmOk(word) || (kind.password && !pw)}>
          <Icon name="trash" size={20} /> Excluir para sempre
        </Button>
      </form>
    </Sheet>
  );
}
