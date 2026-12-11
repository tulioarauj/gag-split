// Estrutura das telas logadas: barra inferior no celular, lateral no computador.
// Só aparecem destinos que já funcionam (Atividade entra com as notificações, na Fase 4).
import { NavLink, Outlet } from 'react-router';
import { CelebrationHost } from './Celebrate';
import { Icon, type IconName } from './Icon';
import { Logo, Spinner, Wordmark } from './ui';
import { Suspense } from 'react';
import { InstallHint, UpdatePrompt } from './Pwa';
import { SyncBanner } from '../pages/Sync';

const NAV: { to: string; label: string; icon: IconName; fab?: boolean }[] = [
  { to: '/', label: 'Início', icon: 'home' },
  { to: '/squads', label: 'Squads', icon: 'squad' },
  { to: '/lancar', label: 'Lançar', icon: 'plus', fab: true },
  { to: '/amigas', label: 'Amizades', icon: 'users' },
  { to: '/perfil', label: 'Perfil', icon: 'user' },
];

function Links() {
  return (
    <ul>
      {NAV.map(n => (
        <li key={n.to}>
          <NavLink to={n.to} end={n.to === '/'} className={`nav-link${n.fab ? ' nav-link--fab' : ''}`}
            aria-label={n.fab ? 'Lançar uma conta' : undefined}>
            <span className="nav-link__icon"><Icon name={n.icon} /></span>
            {n.label}
          </NavLink>
        </li>
      ))}
    </ul>
  );
}

export function AppShell() {
  return (
    <div className="shell">
      <a href="#conteudo" className="sr-only">Ir para o conteúdo</a>
      <nav className="side-nav" aria-label="Menu">
        <NavLink to="/" className="side-nav__brand" aria-label="GagSplit, início"><Logo size={36} /><Wordmark /></NavLink>
        <Links />
        <p className="side-nav__foot">Dívida paga. Diva plena. ✨</p>
      </nav>
      <main className="shell__main" id="conteudo">
        <UpdatePrompt />
        <InstallHint />
        <SyncBanner />
        <Suspense fallback={<Spinner />}><Outlet /></Suspense>
      </main>
      <nav className="bottom-nav" aria-label="Menu">
        <Links />
      </nav>
      <CelebrationHost />
    </div>
  );
}
