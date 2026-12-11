// Mensagens das funções do servidor: chegam limpas na tela.
import { describe, expect, it, vi } from 'vitest';
vi.mock('../src/lib/firebase', () => ({ db: {}, functions: {} }));
import { callError } from '../src/lib/groups';

describe('callError', () => {
  it('tira o status HTTP que o SDK acrescenta', () => {
    expect(callError({ code: 'functions/failed-precondition', message: 'Ainda há saldo em aberto neste squad. [400]' }))
      .toBe('Ainda há saldo em aberto neste squad.');
  });
  it('erro interno vira mensagem genérica', () => {
    expect(callError({ code: 'functions/internal', message: 'INTERNAL' })).toBe('Não foi possível concluir. Tente de novo.');
  });
});
