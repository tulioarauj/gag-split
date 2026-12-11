// Comprovantes de uma despesa: foto ou PDF. Quem vê a despesa vê e envia; cada pessoa apaga os que enviou.
import { useEffect, useRef, useState } from 'react';
import { useSession } from '../state/session';
import { useData } from '../state/data';
import { useLiveQuery } from '../state/live';
import { addReceipt, openReceipt, receiptsQuery, RECEIPTS_MAX, removeReceipt, type Receipt } from '../lib/receipts';
import { Button, Sheet, Spinner } from './ui';
import { Icon } from './Icon';
import { useToast } from './Toasts';

export function Receipts({ eid }: { eid: string }) {
  const { user } = useSession();
  const data = useData();
  const toast = useToast();
  const uid = user!.uid;
  const q = useLiveQuery<Receipt>(receiptsQuery(eid), 'rcp:' + eid);
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState<Receipt | null>(null);
  const list = q.data as Receipt[];

  async function pick(files: FileList | null) {
    const f = files?.[0];
    if (!f) return;
    setBusy(true);
    try {
      const bad = await addReceipt(user!, eid, f);
      toast(bad ?? 'Comprovante anexado. 🧾', bad ? 'error' : 'success');
    } catch (e) { console.error(e); toast('Não deu para enviar o comprovante. Confira a internet.', 'error'); }
    finally { setBusy(false); if (input.current) input.current.value = ''; }
  }

  async function open(r: Receipt) {
    if (r.type.startsWith('image/')) { setView(r); return; }
    try {
      const url = URL.createObjectURL(await openReceipt(eid, r));
      const a = document.createElement('a');
      a.href = url; a.target = '_blank'; a.rel = 'noopener'; a.download = r.name.endsWith('.pdf') ? r.name : `${r.name}.pdf`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (e) { console.error(e); toast('Não deu para abrir o comprovante.', 'error'); }
  }

  return (
    <section aria-labelledby="h-rcp">
      <h2 id="h-rcp" className="section-title">Comprovantes</h2>
      <div className="card card--flush">
        {list.map(r => (
          <div className="list-item" key={r.id}>
            {r.type.startsWith('image/') ? <Thumb eid={eid} r={r} /> : <Icon name="doc" />}
            <button type="button" className="list-item__label link-btn" style={{ textAlign: 'left' }} onClick={() => void open(r)}>
              {r.name}<small>{r.by === uid ? 'Você' : data.person(r.by).name} · {Math.max(1, Math.round(r.size / 1024))} KB</small>
            </button>
            {r.by === uid ? (
              <button type="button" className="icon-btn" aria-label={`Apagar ${r.name}`} onClick={async () => {
                if (!confirm('Apagar este comprovante?')) return;
                try { await removeReceipt(eid, r); } catch (e) { console.error(e); toast('Não deu para apagar.', 'error'); }
              }}><Icon name="trash" size={18} /></button>
            ) : null}
          </div>
        ))}
        <div className="list-item">
          <input ref={input} type="file" accept="image/*,application/pdf" hidden onChange={e => void pick(e.target.files)} />
          <Button size="sm" busy={busy} disabled={list.length >= RECEIPTS_MAX} onClick={() => input.current?.click()}>
            <Icon name="camera" size={18} /> {list.length >= RECEIPTS_MAX ? `Máximo de ${RECEIPTS_MAX}` : 'Anexar foto ou PDF'}
          </Button>
        </div>
      </div>
      {view ? (
        <Sheet title={view.name} onClose={() => setView(null)}>
          <FullImage eid={eid} r={view} />
        </Sheet>
      ) : null}
    </section>
  );
}

function useBlobUrl(eid: string, r: Receipt) {
  const [url, setUrl] = useState<string | null>(null);
  const [err, setErr] = useState(false);
  useEffect(() => {
    let u: string | null = null, alive = true;
    openReceipt(eid, r).then(b => { if (alive) { u = URL.createObjectURL(b); setUrl(u); } }).catch(() => alive && setErr(true));
    return () => { alive = false; if (u) URL.revokeObjectURL(u); };
  }, [eid, r]);
  return { url, err };
}

function Thumb({ eid, r }: { eid: string; r: Receipt }) {
  const { url } = useBlobUrl(eid, r);
  return url ? <img src={url} alt="" width={40} height={40} style={{ objectFit: 'cover', borderRadius: 8 }} /> : <Icon name="camera" />;
}

function FullImage({ eid, r }: { eid: string; r: Receipt }) {
  const { url, err } = useBlobUrl(eid, r);
  if (err) return <p className="field__error">Não deu para abrir o comprovante.</p>;
  return url ? <img src={url} alt={`Comprovante: ${r.name}`} style={{ width: '100%', borderRadius: 12 }} /> : <Spinner />;
}
