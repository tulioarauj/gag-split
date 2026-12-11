// Rotas. Sem login: tela de acesso. Logada sem e-mail confirmado: confirmação. Logada: o app.
import { useEffect } from 'react';
import { BrowserRouter, Link, Route, Routes } from 'react-router';
import { SessionProvider, useSession } from './state/session';
import { ToastProvider, useToast } from './components/Toasts';
import { AppShell } from './components/AppShell';
import { EmptyState, Spinner } from './components/ui';
import { Icon } from './components/Icon';
import { AuthPage } from './pages/Auth';
import { VerifyEmailPage } from './pages/VerifyEmail';
import { HomePage } from './pages/Home';
import { ProfilePage } from './pages/Profile';

function NotFound() {
  return (
    <EmptyState art={<Icon name="sparkle" size={44} />} title="Gaggei: essa página não existe."
      action={<Link className="btn btn--brand btn--inline" to="/">Voltar ao início</Link>}>
      O link pode estar errado ou a página mudou de lugar.
    </EmptyState>
  );
}

function Gate() {
  const { status } = useSession();
  const toast = useToast();
  useEffect(() => {
    if (sessionStorage.getItem('gs.bye')) {
      sessionStorage.removeItem('gs.bye');
      toast('Sua conta foi excluída. Foi lindo enquanto durou. 💜', 'success');
    }
  }, [toast]);
  if (status === 'loading') return <Spinner label="Abrindo o GagSplit" />;
  if (status === 'signedOut') return <AuthPage />;
  if (status === 'unverified') return <VerifyEmailPage />;
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<HomePage />} />
        <Route path="perfil" element={<ProfilePage />} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <ToastProvider>
        <SessionProvider>
          <Gate />
        </SessionProvider>
      </ToastProvider>
    </BrowserRouter>
  );
}
