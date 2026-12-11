// Comentários de uma despesa ou pagamento. Gravam offline (fila do Firestore) e avisam quem está na conta.
import { useState, type FormEvent } from 'react';
import { addDoc, collection, deleteDoc, doc, orderBy, query, serverTimestamp } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { useSession } from '../state/session';
import { useData } from '../state/data';
import { useLiveQuery } from '../state/live';
import { Avatar } from './ui';
import { Icon } from './Icon';
import { useToast } from './Toasts';

interface Comment { by: string; text: string; at?: { toDate: () => Date } | null }
const MAX = 500;

export function Comments({ eid }: { eid: string }) {
  const { user } = useSession();
  const data = useData();
  const toast = useToast();
  const uid = user!.uid;
  const q = useLiveQuery<Comment>(query(collection(db, 'expenses', eid, 'comments'), orderBy('at', 'asc')), 'com:' + eid);
  const [text, setText] = useState('');

  function send(e: FormEvent) {
    e.preventDefault();
    const t = text.trim();
    if (!t) return;
    setText('');
    // Sem await: offline fica na fila e já aparece na lista (marcado como enviando)
    addDoc(collection(db, 'expenses', eid, 'comments'), { by: uid, text: t.slice(0, MAX), at: serverTimestamp() })
      .catch(err => { console.error(err); toast('Não deu para enviar o comentário.', 'error'); setText(t); });
  }

  return (
    <section aria-labelledby="h-com">
      <h2 id="h-com" className="section-title">Comentários</h2>
      <div className="card stack-sm">
        {q.data.length ? (
          <ul className="comments">
            {q.data.map(c => {
              const p = c.by === uid ? { name: 'Você', photo: data.person(uid).photo } : data.person(c.by);
              return (
                <li key={c.id} className="comment">
                  <Avatar name={p.name} photo={p.photo} size="sm" />
                  <div className="grow">
                    <p className="comment__head">
                      <b>{p.name}</b>
                      <small className="muted">{c.local ? 'enviando…' : c.at ? c.at.toDate().toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' }) : ''}</small>
                    </p>
                    <p className="comment__text">{c.text}</p>
                  </div>
                  {c.by === uid ? (
                    <button className="icon-btn icon-btn--sm" aria-label="Apagar comentário" onClick={() => {
                      if (confirm('Apagar este comentário?')) deleteDoc(doc(db, 'expenses', eid, 'comments', c.id)).catch(() => toast('Não deu para apagar.', 'error'));
                    }}><Icon name="trash" size={18} /></button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        ) : <p className="muted">Nenhum comentário ainda. Pix feito? Conta errada? Fala aqui. 💬</p>}
        <form className="comment-form" onSubmit={send}>
          <textarea className="input" rows={1} maxLength={MAX} placeholder="Escreva um comentário" aria-label="Novo comentário"
            value={text} onChange={e => setText(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); e.currentTarget.form?.requestSubmit(); } }} />
          <button className="btn btn--primary btn--inline" type="submit" aria-label="Enviar comentário" disabled={!text.trim()}><Icon name="chat" size={20} /></button>
        </form>
      </div>
    </section>
  );
}
