// Estrutura das telas logadas: barra inferior no celular, lateral no computador.
// Só aparecem destinos que já funcionam: Squads, Amigas e Atividade entram com as Fases 2 a 4.
import { NavLink, Outlet } from 'react-router';
import { Icon, type IconName } from './Icon';
import { Logo, Wordmark } from './ui';
import { InstallHint, UpdatePrompt } from './Pwa';

const NAV: { to: string; label: string; icon: IconName }[] = [
  { to: '/', label: 'Início', icon: 'home' },
  { to: '/perfil', label: 'Perfil', icon: 'user' },
];

function Links() {
  return (
    <ul>
      {NAV.map(n => (
        <li key={n.to}>
          <NavLink to={n.to} end className="nav-link">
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
        <Outlet />
      </main>
      <nav className="bottom-nav" aria-label="Menu">
        <Links />
      </nav>
    </div>
  );
}
