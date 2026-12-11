// Entrar, criar conta e recuperar senha. Google ou e-mail e senha (conta por e-mail só entra após confirmar).
import { useState, type FormEvent } from 'react';
import { authMsg, checkAuthForm, type AuthMode } from '../lib/authCopy';
import { sendReset, signInEmail, signInGoogle, signUpEmail } from '../lib/account';
import { Button, TextInput } from '../components/ui';
import { GoogleLogo, Icon } from '../components/Icon';
import { useToast } from '../components/Toasts';
import { useSession } from '../state/session';

function Brand() {
  return (
    <header className="auth__brand">
      <img src="/favicon.svg" alt="" />
      <h1 className="auth__title">GagSplit</h1>
      <p className="auth__slogan">Amiga, eu te amo, <em>mas me paga.</em></p>
    </header>
  );
}

function Legal({ signup }: { signup?: boolean }) {
  return (
    <p className="auth__legal">
      {signup ? 'Ao criar a conta' : 'Ao entrar'}, você concorda com os{' '}
      <a href="/termos.html" target="_blank" rel="noopener">Termos de uso</a> e a{' '}
      <a href="/privacidade.html" target="_blank" rel="noopener">Política de privacidade</a>.
    </p>
  );
}

export function AuthPage() {
  const [mode, setMode] = useState<AuthMode | ''>('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const { refresh } = useSession();

  const go = (m: AuthMode | '') => { setMode(m); setErr(''); setPw(''); };

  async function google() {
    setBusy(true); setErr('');
    // Se a pessoa fechar a janela do Google, o Firebase só avisa ~10 s depois (espera um login atrasado).
    // Quando o app volta a ter foco, o botão já é liberado; se o login deu certo, a tela troca sozinha.
    // No celular a janela do Google é outra aba: a volta chega como visibilitychange.
    const release = () => setTimeout(() => setBusy(false), 500);
    const onVisible = () => { if (document.visibilityState === 'visible') release(); };
    window.addEventListener('focus', release);
    document.addEventListener('visibilitychange', onVisible);
    try { await signInGoogle(); } catch (e) { setErr(authMsg((e as { code?: string }).code)); } finally {
      window.removeEventListener('focus', release);
      document.removeEventListener('visibilitychange', onVisible);
      setBusy(false);
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!mode) return;
    const bad = checkAuthForm(mode, { name, email, pw });
    if (bad) { setErr(bad); return; }
    setBusy(true); setErr('');
    try {
      if (mode === 'reset') {
        await sendReset(email);
        toast('Se houver uma conta com esse e-mail, enviamos um link para criar uma senha nova.', 'success');
        go('in');
      } else if (mode === 'in') {
        await signInEmail(email, pw);
      } else {
        await signUpEmail(name, email, pw);
        refresh();
      }
    } catch (e2) {
      setErr(authMsg((e2 as { code?: string }).code));
    } finally {
      setBusy(false);
    }
  }

  if (!mode) {
    return (
      <div className="auth">
        <Brand />
        <div className="stack">
          <p className="center ink-2">Divida as contas, não a amizade. Grupos, despesas e Pix sem migué e sem climão.</p>
          <Button variant="google" onClick={google} busy={busy}><GoogleLogo /> Entrar com Google</Button>
          <Button onClick={() => go('in')}><Icon name="mail" size={20} /> Entrar com e-mail</Button>
          <div className="divider">ou</div>
          <Button variant="primary" onClick={() => go('up')}>Criar conta com e-mail</Button>
          {err ? <p className="field__error center" role="alert">{err}</p> : null}
        </div>
        <Legal />
      </div>
    );
  }

  return (
    <div className="auth">
      <Brand />
      <form className="stack" onSubmit={submit} noValidate>
        {mode === 'reset' ? (
          <>
            <h2>Esqueci a senha</h2>
            <p className="ink-2">Digite seu e-mail e enviaremos um link para criar uma senha nova.</p>
          </>
        ) : (
          <div className="seg" role="group" aria-label="Entrar ou criar conta">
            <button type="button" aria-pressed={mode === 'in'} onClick={() => go('in')}>Entrar</button>
            <button type="button" aria-pressed={mode === 'up'} onClick={() => go('up')}>Criar conta</button>
          </div>
        )}
        {mode === 'up' ? (
          <TextInput label="Nome" value={name} onChange={e => setName(e.target.value)} autoComplete="name" maxLength={60} required />
        ) : null}
        <TextInput label="E-mail" type="email" value={email} onChange={e => setEmail(e.target.value)}
          autoComplete="email" inputMode="email" autoCapitalize="none" spellCheck={false} required />
        {mode !== 'reset' ? (
          <TextInput label="Senha" type="password" value={pw} onChange={e => setPw(e.target.value)}
            autoComplete={mode === 'up' ? 'new-password' : 'current-password'}
            hint={mode === 'up' ? 'Pelo menos 8 caracteres.' : undefined} required />
        ) : null}
        <p className="field__error" role="alert">{err}</p>
        <Button type="submit" variant="primary" busy={busy}>
          {mode === 'up' ? 'Criar conta' : mode === 'reset' ? 'Enviar link' : 'Entrar'}
        </Button>
        {mode === 'in' ? <button type="button" className="link-btn" onClick={() => go('reset')}>Esqueci a senha</button> : null}
        <Button variant="ghost" onClick={() => go(mode === 'reset' ? 'in' : '')}>
          <Icon name="back" size={18} /> Voltar
        </Button>
      </form>
      {mode !== 'reset' ? <Legal signup={mode === 'up'} /> : null}
    </div>
  );
}
