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
import { GroupDetailPage, GroupsPage } from './pages/Groups';
import { FriendDetailPage, FriendInvitePage, FriendsPage, ClaimPage, GroupInvitePage } from './pages/Friends';
import { ExpenseFormPage } from './pages/ExpenseForm';
import { ExpenseDetailPage } from './pages/ExpenseDetail';
import { DataProvider } from './state/data';
import { SyncProvider } from './state/sync';
import { SyncPage } from './pages/Sync';
import { SearchPage } from './pages/Search';
import { ReportsPage } from './pages/Reports';
import { ActivityPage } from './pages/Activity';
import { onWriteError } from './lib/expenses';

function NotFound() {
  return (
    <EmptyState art={<Icon name="sparkle" size={44} />} title="Gaggei: essa página não existe."
      action={<Link className="btn btn--brand btn--inline" to="/">Voltar ao início</Link>}>
      O link pode estar errado ou a página mudou de lugar.
    </EmptyState>
  );
}

function Gate() {
  const { status, user } = useSession();
  const toast = useToast();
  useEffect(() => {
    if (sessionStorage.getItem('gs.bye')) {
      sessionStorage.removeItem('gs.bye');
      toast('Sua conta foi excluída. Foi lindo enquanto durou. 💜', 'success');
    }
  }, [toast]);
  useEffect(() => onWriteError(m => toast(m, 'error')), [toast]);
  if (status === 'loading') return <Spinner label="Abrindo o GagSplit" />;
  if (status === 'signedOut') return <AuthPage />;
  if (status === 'unverified') return <VerifyEmailPage />;
  return (
    <DataProvider>
    <SyncProvider uid={user!.uid}>
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<HomePage />} />
        <Route path="perfil" element={<ProfilePage />} />
        <Route path="squads" element={<GroupsPage />} />
        <Route path="squads/:gid" element={<GroupDetailPage />} />
        <Route path="amigas" element={<FriendsPage />} />
        <Route path="amigas/:uid" element={<FriendDetailPage />} />
        <Route path="amiga/:uid" element={<FriendInvitePage />} />
        <Route path="convite/:token" element={<GroupInvitePage />} />
        <Route path="assumir/:token" element={<ClaimPage />} />
        <Route path="lancar" element={<ExpenseFormPage />} />
        <Route path="despesa/:id" element={<ExpenseDetailPage />} />
        <Route path="despesa/:id/editar" element={<ExpenseFormPage />} />
        <Route path="buscar" element={<SearchPage />} />
        <Route path="relatorios" element={<ReportsPage />} />
        <Route path="atividade" element={<ActivityPage />} />
        <Route path="sincronizacao" element={<SyncPage />} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
    </SyncProvider>
    </DataProvider>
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
