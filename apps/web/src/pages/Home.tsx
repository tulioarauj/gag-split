// Início. Na Fase 1 ainda não há despesas: a tela mostra só o que já existe de verdade
// (nada de saldo inventado) e leva a pessoa a completar o perfil.
import { Link } from 'react-router';
import { formatPixKey } from '@gagsplit/domain';
import { useSession } from '../state/session';
import { Avatar, EmptyState, Spinner } from '../components/ui';
import { Icon } from '../components/Icon';
import { OfflinePill } from '../components/Pwa';

const firstName = (n: string) => n.trim().split(/\s+/)[0] || 'diva';

function greeting(h = new Date().getHours()) {
  return h < 5 ? 'Boa madrugada' : h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite';
}

export function HomePage() {
  const { data } = useSession();
  if (!data) return <Spinner />;
  return (
    <div className="stack">
      <header className="topbar">
        <div className="topbar__titles">
          <p className="topbar__eyebrow">{greeting()}, {firstName(data.name)} 💅</p>
          <h1>Seu império financeiro.</h1>
        </div>
        <Link to="/perfil" aria-label="Seu perfil"><Avatar name={data.name} photo={data.photo} /></Link>
      </header>
      <OfflinePill />

      <section className="card card--hero" aria-labelledby="h-empty">
        <EmptyState art={<Icon name="sparkle" size={48} style={{ color: 'var(--gold)' }} />} title="Tudo pronto para o close.">
          <span id="h-empty">Sua conta está criada. Squads, despesas e acertos chegam nas próximas atualizações do GagSplit.</span>
        </EmptyState>
      </section>

      <section className="card card--flush" aria-label="Complete seu perfil">
        <Link to="/perfil#pix" className="list-item">
          <Icon name="pix" />
          <span className="list-item__label">
            {data.pix ? 'Sua chave Pix' : 'Cadastre sua chave Pix'}
            <small>{data.pix ? formatPixKey(data.pix.type, data.pix.key) : 'Para as amigas saberem para onde mandar o seu dinheiro.'}</small>
          </span>
          <Icon name="chevron" className="list-item__chev" />
        </Link>
      </section>
    </div>
  );
}
