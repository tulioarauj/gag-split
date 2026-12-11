// Exclusão de conta: como fica o squad de quem sai (anonimização, herança de admin, encerramento).
import { describe, expect, it } from 'vitest';
import { DELETED_NAME, type GroupDoc, type GroupMember } from '@gagsplit/domain';
import { groupChangesOnDelete } from '../src/account';

const user = (role: 'admin' | 'member', active = true): GroupMember => ({ name: 'X', photo: 'https://f', kind: 'user', role, active });
const ghost: GroupMember = { name: 'Tia', photo: '', kind: 'ghost', role: 'member', active: true };
const g = (members: Record<string, GroupMember>): Pick<GroupDoc, 'members' | 'memberIds' | 'status'> =>
  ({ members, memberIds: Object.keys(members).filter(id => members[id].active && members[id].kind === 'user'), status: 'active' });

describe('exclusão de conta nos squads', () => {
  it('troca nome e foto por "Conta excluída" e desativa', () => {
    const u = groupChangesOnDelete(g({ a: user('admin'), b: user('member') }), 'b')!;
    expect(u['members.b']).toEqual({ name: DELETED_NAME, photo: '', kind: 'user', role: 'member', active: false });
    expect(u.status).toBeUndefined();
    expect(Object.keys(u).some(k => k.endsWith('.role'))).toBe(false);
  });
  it('o último admin passa o papel para a próxima pessoa com conta', () => {
    const u = groupChangesOnDelete(g({ a: user('admin'), t: ghost, b: user('member') }), 'a')!;
    expect(u['members.b.role']).toBe('admin');
  });
  it('sem mais ninguém com conta, o squad é encerrado', () => {
    const u = groupChangesOnDelete(g({ a: user('admin'), t: ghost }), 'a')!;
    expect(u.status).toBe('archived');
  });
  it('quem já tinha saído só é anonimizado', () => {
    const u = groupChangesOnDelete(g({ a: user('admin'), b: user('member', false) }), 'b')!;
    expect(u.status).toBeUndefined();
    expect((u['members.b'] as GroupMember).name).toBe(DELETED_NAME);
  });
  it('quem nunca esteve no squad não muda nada', () => {
    expect(groupChangesOnDelete(g({ a: user('admin') }), 'z')).toBeNull();
  });
});
