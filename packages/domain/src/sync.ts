// Fila de sincronização própria: cada alteração enviada fica anotada no aparelho com a revisão pretendida.
// Comparando com o que o servidor tem, dá para saber (mesmo depois de fechar e abrir o app) o que entrou,
// o que espera internet, o que o servidor recusou e onde outra pessoa editou antes.
import type { ExpenseInput } from './expense';

export type OutboxOp = 'create' | 'edit' | 'delete' | 'restore' | 'payment';

export interface OutboxEntry {
  eid: string;
  rev: number;          // revisão que a alteração cria
  op: OutboxOp;
  by: string;           // quem fez (uid)
  label: string;        // descrição para a tela
  input: ExpenseInput;  // o que a pessoa quis gravar (para reaplicar num conflito)
  at: number;           // quando (ms)
}

/** O que o servidor tem da despesa. null = ainda não deu para conferir (sem internet ou gravação na fila). */
export interface ServerView {
  exists: boolean;
  rev?: number;
  status?: string;
  rejectReason?: string;
  updatedBy?: string;
  /** Autor da revisão `entry.rev` no histórico, quando o servidor já está numa revisão maior */
  revAuthor?: string | null;
}

export type OutboxState =
  | { kind: 'waiting' }                      // na fila do aparelho ou sendo conferida pelo servidor
  | { kind: 'done' }                         // entrou (pode sair da fila)
  | { kind: 'rejected'; reason: string }     // o servidor conferiu e recusou (ex.: divisão inválida)
  | { kind: 'conflict' }                     // outra pessoa gravou esta revisão antes
  | { kind: 'lost' }                         // as regras não aceitaram (ex.: saiu do squad, squad encerrado)
  | { kind: 'needsAuthor' };                 // falta saber quem gravou a revisão (buscar no histórico)

export function outboxState(e: OutboxEntry, s: ServerView | null): OutboxState {
  if (!s) return { kind: 'waiting' };
  if (!s.exists || s.rev === undefined) return { kind: 'lost' };
  if (s.rev < e.rev) return { kind: 'lost' };
  if (s.rev === e.rev) {
    if (s.updatedBy && s.updatedBy !== e.by) return { kind: 'conflict' };
    if (s.status === 'rejected') return { kind: 'rejected', reason: s.rejectReason || 'O servidor não aceitou.' };
    if (s.status === 'pending') return { kind: 'waiting' };
    return { kind: 'done' };
  }
  // O servidor já está numa revisão depois da nossa: entrou se a nossa revisão é nossa no histórico
  if (s.revAuthor === undefined) return { kind: 'needsAuthor' };
  return s.revAuthor === e.by ? { kind: 'done' } : { kind: 'conflict' };
}

export const needsAttention = (s: OutboxState) => s.kind === 'rejected' || s.kind === 'conflict' || s.kind === 'lost';

/** Anotações velhas demais saem da fila (o servidor já decidiu há muito tempo). */
export const OUTBOX_MAX_AGE_MS = 30 * 864e5;
