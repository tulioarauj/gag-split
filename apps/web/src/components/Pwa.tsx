// PWA: atualização controlada, aviso de offline e convite para instalar.
import { useEffect, useState } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { Button } from './ui';
import { Icon } from './Icon';

/** "Nova versão disponível": a versão nova só entra quando a pessoa toca em Atualizar. */
export function UpdatePrompt() {
  const { needRefresh: [need, setNeed], updateServiceWorker } = useRegisterSW({
    onRegisteredSW(_url, reg) {
      // Confere se há versão nova a cada hora com o app aberto
      if (!reg) return;
      const check = () => { if (navigator.onLine) void reg.update(); };
      setInterval(check, 60 * 60 * 1000);
      // E toda vez que o app volta para a frente (no celular, o app instalado fica aberto por dias)
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
    },
  });
  if (!need) return null;
  return (
    <div className="banner banner--brand" role="status" style={{ marginBottom: 16 }}>
      <Icon name="sparkle" />
      <span className="grow">Tem versão nova do GagSplit. Serviu!</span>
      <Button size="sm" variant="brand" onClick={() => void updateServiceWorker(true)}>Atualizar</Button>
      <button className="icon-btn" onClick={() => setNeed(false)} aria-label="Depois"><Icon name="close" size={18} /></button>
    </div>
  );
}

export function useOnline() {
  const [on, setOn] = useState(() => navigator.onLine);
  useEffect(() => {
    const up = () => setOn(true), down = () => setOn(false);
    addEventListener('online', up); addEventListener('offline', down);
    return () => { removeEventListener('online', up); removeEventListener('offline', down); };
  }, []);
  return on;
}

export function OfflinePill() {
  const on = useOnline();
  if (on) return null;
  return (
    <span className="pill pill--offline" role="status">
      <Icon name="wifiOff" size={14} /> Sem internet: o que você fizer será enviado quando a conexão voltar
    </span>
  );
}

// ---------- Instalar ----------
interface BIP extends Event { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> }
const LATER_KEY = 'gs.installLater';
const ua = navigator.userAgent;
const IOS = /iphone|ipad|ipod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const STANDALONE = matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
const later = () => Number(localStorage.getItem(LATER_KEY) || 0) > Date.now();

/** Convite para instalar: Android/desktop usam o prompt nativo; iOS recebe a instrução do Safari. */
export function InstallHint() {
  const [bip, setBip] = useState<BIP | null>(null);
  const [hidden, setHidden] = useState(() => STANDALONE || later());
  useEffect(() => {
    const onBip = (e: Event) => { e.preventDefault(); setBip(e as BIP); };
    const onInstalled = () => setHidden(true);
    addEventListener('beforeinstallprompt', onBip);
    addEventListener('appinstalled', onInstalled);
    return () => { removeEventListener('beforeinstallprompt', onBip); removeEventListener('appinstalled', onInstalled); };
  }, []);
  if (hidden || (!bip && !IOS)) return null;
  const dismiss = () => { localStorage.setItem(LATER_KEY, String(Date.now() + 14 * 864e5)); setHidden(true); };
  return (
    <div className="banner" style={{ marginBottom: 16 }}>
      <Icon name="phone" />
      <span className="grow">
        {bip ? 'Instale o GagSplit: abre em tela cheia e funciona sem internet.'
          : <>No Safari, toque em Compartilhar e depois em <b>Adicionar à Tela de Início</b>.</>}
      </span>
      {bip ? (
        <Button size="sm" variant="brand" onClick={async () => {
          await bip.prompt();
          const r = await bip.userChoice.catch(() => null);
          setBip(null);
          if (r?.outcome === 'accepted') setHidden(true); else dismiss();
        }}>Instalar</Button>
      ) : null}
      <button className="icon-btn" onClick={dismiss} aria-label="Agora não"><Icon name="close" size={18} /></button>
    </div>
  );
}
