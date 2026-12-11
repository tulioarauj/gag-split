// Squads (grupos): tipos, membros (com ou sem conta) e regras de entrada e saída.
import type { Balances } from './ledger';

export type GroupType = 'trip' | 'home' | 'couple' | 'family' | 'friends' | 'event' | 'other';

export const GROUP_TYPES: { id: GroupType; label: string; emoji: string }[] = [
  { id: 'trip', label: 'Viagem', emoji: '✈️' },
  { id: 'home', label: 'Casa', emoji: '🏠' },
  { id: 'couple', label: 'Casal', emoji: '💞' },
  { id: 'family', label: 'Família', emoji: '👨‍👩‍👧' },
  { id: 'friends', label: 'Galera', emoji: '💅' },
  { id: 'event', label: 'Evento', emoji: '🎉' },
  { id: 'other', label: 'Outro', emoji: '✨' },
];

export const GROUP_NAME_MAX = 60;
export const GROUP_DESC_MAX = 300;
export const GROUP_MEMBERS_MAX = 50;

export interface GroupMember {
  name: string;
  photo: string;
  kind: 'user' | 'ghost';   // ghost = pessoa sem conta, cadastrada pelo nome
  role: 'admin' | 'member';
  active: boolean;          // false = saiu do squad (continua no histórico)
  /** Pessoa sem conta que assumiu uma conta: o id dela virou este (continua aqui só para o histórico). */
  mergedInto?: string;
}

export interface GroupDoc {
  name: string;
  description: string;
  type: GroupType;
  currency: string;
  createdBy: string;
  memberIds: string[];      // pessoas com conta ativas no squad (usado nas regras)
  pastIds: string[];        // pessoas com conta que saíram (ainda leem o histórico)
  members: Record<string, GroupMember>;
  status: 'active' | 'archived';
  simplify: boolean;
}

export const GHOST_PREFIX = 'g_';
export const isGhost = (id: string) => id.startsWith(GHOST_PREFIX);

/** Id de membro sem conta: "g_" + 16 caracteres aleatórios (ids do Firebase Auth não têm "_"). */
export function newGhostId(rand: () => number = Math.random): string {
  const abc = 'abcdefghijklmnopqrstuvwxyz0123456789';
  let s = '';
  for (let i = 0; i < 16; i++) s += abc[Math.floor(rand() * abc.length)];
  return GHOST_PREFIX + s;
}

/** Ids que podem aparecer em despesas novas do squad (membros ativos, com ou sem conta). */
export const activeMemberIds = (g: Pick<GroupDoc, 'members'>) =>
  Object.entries(g.members).filter(([, m]) => m.active).map(([id]) => id);

/** Ids que podem aparecer em despesas já existentes (inclui quem saiu: edição de histórico). */
export const allMemberIds = (g: Pick<GroupDoc, 'members'>) => Object.keys(g.members);

/** Só sai (ou é removida) quem está com saldo zerado em todas as moedas do squad. */
export function balanceIsZero(b: Balances | undefined, id: string): boolean {
  if (!b) return true;
  return Object.values(b).every(e => !(e.net[id] ?? 0));
}

export const cleanGroupName = (s: unknown) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, GROUP_NAME_MAX);

/** Nome que fica no lugar de quem excluiu a conta (o histórico das outras pessoas continua de pé). */
export const DELETED_NAME = 'Conta excluída';

/**
 * Quem herda o papel de admin quando `leaving` sai: ninguém, se ainda sobra outro admin ativo;
 * senão, a primeira pessoa com conta ainda ativa na lista. null quando não há a quem passar.
 */
export function nextAdmin(g: Pick<GroupDoc, 'members'>, leaving: string): string | null {
  const rest = Object.entries(g.members).filter(([id, m]) => m.active && m.kind === 'user' && id !== leaving);
  if (g.members[leaving]?.role !== 'admin' || rest.some(([, m]) => m.role === 'admin')) return null;
  return rest[0]?.[0] ?? null;
}
