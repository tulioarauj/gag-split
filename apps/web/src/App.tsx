// Rotas. Sem login: tela de acesso. Logada sem e-mail confirmado: confirmação. Logada: o app.
import { lazy, useEffect } from 'react';
import { BrowserRouter, Link, Route, Routes, useLocation, useNavigate } from 'react-router';
import { savePending, takePending } from './lib/pendingLink';
import { SessionProvider, useSession } from './state/session';
import { ToastProvider, useToast } from './components/Toasts';
import { AppShell } from './components/AppShell';
import { EmptyState, Spinner } from './components/ui';
import { Icon } from './components/Icon';
import { AuthPage } from './pages/Auth';
import { VerifyEmailPage } from './pages/VerifyEmail';
import { HomePage } from './pages/Home';
import { DataProvider } from './state/data';
import { SyncProvider } from './state/sync';
import { onWriteError } from './lib/expenses';
// Telas carregadas sob demanda: a primeira abertura baixa só o Início (o resto vem quando a tela é aberta)
const ProfilePage = lazy(() => import('./pages/Profile').then(m => ({ default: m.ProfilePage })));
const GroupDetailPage = lazy(() => import('./pages/Groups').then(m => ({ default: m.GroupDetailPage })));
const GroupsPage = lazy(() => import('./pages/Groups').then(m => ({ default: m.GroupsPage })));
const FriendDetailPage = lazy(() => import('./pages/Friends').then(m => ({ default: m.FriendDetailPage })));
const FriendInvitePage = lazy(() => import('./pages/Friends').then(m => ({ default: m.FriendInvitePage })));
const FriendsPage = lazy(() => import('./pages/Friends').then(m => ({ default: m.FriendsPage })));
const ClaimPage = lazy(() => import('./pages/Friends').then(m => ({ default: m.ClaimPage })));
const GroupInvitePage = lazy(() => import('./pages/Friends').then(m => ({ default: m.GroupInvitePage })));
const ExpenseFormPage = lazy(() => import('./pages/ExpenseForm').then(m => ({ default: m.ExpenseFormPage })));
const ExpenseDetailPage = lazy(() => import('./pages/ExpenseDetail').then(m => ({ default: m.ExpenseDetailPage })));
const SearchPage = lazy(() => import('./pages/Search').then(m => ({ default: m.SearchPage })));
const ReportsPage = lazy(() => import('./pages/Reports').then(m => ({ default: m.ReportsPage })));
const ActivityPage = lazy(() => import('./pages/Activity').then(m => ({ default: m.ActivityPage })));
const SyncPage = lazy(() => import('./pages/Sync').then(m => ({ default: m.SyncPage })));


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
  // Convite aberto sem login: guarda o link e, depois de entrar (por qualquer caminho, até em outra aba), volta a ele
  const loc = useLocation();
  const nav = useNavigate();
  useEffect(() => {
    if (status === 'signedOut' || status === 'unverified') savePending(loc.pathname);
    else if (status === 'ready') { const p = takePending(); if (p && p !== loc.pathname) nav(p, { replace: true }); }
  }, [status, loc.pathname, nav]);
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
