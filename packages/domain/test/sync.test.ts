import { describe, expect, it } from 'vitest';
import { outboxState, type OutboxEntry } from '../src';

const e = (rev = 2): OutboxEntry => ({ eid: 'e1', rev, op: 'edit', by: 'ana', label: 'Mercado', at: 0, input: {} as OutboxEntry['input'] });

describe('fila de sincronização', () => {
  it('sem conferir ainda: esperando', () => expect(outboxState(e(), null).kind).toBe('waiting'));
  it('entrou e foi lançada', () => expect(outboxState(e(), { exists: true, rev: 2, status: 'posted', updatedBy: 'ana' }).kind).toBe('done'));
  it('o servidor está conferindo', () => expect(outboxState(e(), { exists: true, rev: 2, status: 'pending', updatedBy: 'ana' }).kind).toBe('waiting'));
  it('recusada com o motivo', () => expect(outboxState(e(), { exists: true, rev: 2, status: 'rejected', rejectReason: 'Divisão não fecha', updatedBy: 'ana' }))
    .toEqual({ kind: 'rejected', reason: 'Divisão não fecha' }));
  it('outra pessoa gravou a mesma revisão antes: conflito', () => expect(outboxState(e(), { exists: true, rev: 2, status: 'posted', updatedBy: 'bia' }).kind).toBe('conflict'));
  it('as regras barraram (servidor ficou na revisão anterior, ou a despesa nova não existe)', () => {
    expect(outboxState(e(), { exists: true, rev: 1, status: 'posted', updatedBy: 'ana' }).kind).toBe('lost');
    expect(outboxState(e(1), { exists: false }).kind).toBe('lost');
  });
  it('servidor já adiante: decide pelo autor da nossa revisão', () => {
    expect(outboxState(e(), { exists: true, rev: 4, updatedBy: 'bia' }).kind).toBe('needsAuthor');
    expect(outboxState(e(), { exists: true, rev: 4, updatedBy: 'bia', revAuthor: 'ana' }).kind).toBe('done');
    expect(outboxState(e(), { exists: true, rev: 4, updatedBy: 'bia', revAuthor: 'bia' }).kind).toBe('conflict');
  });
});
