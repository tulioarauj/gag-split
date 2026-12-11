// Conta criada por e-mail: só entra depois de confirmar pelo link (as regras do banco exigem).
import { useState } from 'react';
import { checkVerified, logout, resendVerification } from '../lib/account';
import { authMsg } from '../lib/authCopy';
import { Button } from '../components/ui';
import { Icon } from '../components/Icon';
import { useToast } from '../components/Toasts';
import { useSession } from '../state/session';

export function VerifyEmailPage() {
  const { user, refresh } = useSession();
  const toast = useToast();
  const [busy, setBusy] = useState<'' | 'check' | 'send'>('');

  async function check() {
    setBusy('check');
    try {
      if (await checkVerified()) refresh();
      else toast('Ainda não confirmado. Abra o link do e-mail que enviamos.');
    } catch (e) { toast(authMsg((e as { code?: string }).code), 'error'); } finally { setBusy(''); }
  }
  async function resend() {
    setBusy('send');
    try { await resendVerification(); toast('Enviamos o link de novo.', 'success'); }
    catch (e) { toast(authMsg((e as { code?: string }).code), 'error'); } finally { setBusy(''); }
  }

  return (
    <div className="auth">
      <header className="auth__brand">
        <div className="empty__art"><Icon name="mail" size={44} /></div>
        <h1>Confirme seu e-mail</h1>
        <p className="ink-2">
          Enviamos um link para <b>{user?.email}</b>. Abra o e-mail, toque no link e volte aqui.
          Confira também o spam: às vezes o babado vai parar lá.
        </p>
      </header>
      <div className="stack">
        <Button variant="primary" onClick={check} busy={busy === 'check'}>Já confirmei</Button>
        <Button onClick={resend} busy={busy === 'send'}>Reenviar e-mail</Button>
        <Button variant="ghost" onClick={() => void logout()}>Usar outra conta</Button>
      </div>
    </div>
  );
}
