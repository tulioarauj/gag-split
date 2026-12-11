import { describe, expect, it } from 'vitest';
import { authMsg, checkAuthForm, checkNewPassword, confirmOk, isCancel } from '../src/lib/authCopy';

describe('formulário de acesso', () => {
  it('confere e-mail, nome e senha conforme o modo', () => {
    expect(checkAuthForm('in', { email: 'x', pw: '123' })).toBe('E-mail inválido.');
    expect(checkAuthForm('in', { email: 'a@b.co', pw: '' })).toBe('Digite sua senha.');
    expect(checkAuthForm('in', { email: 'a@b.co', pw: '1' })).toBe('');
    expect(checkAuthForm('up', { email: 'a@b.co', pw: '12345678' })).toBe('Digite seu nome.');
    expect(checkAuthForm('up', { name: 'Ana', email: 'a@b.co', pw: '1234567' })).toMatch(/8 caracteres/);
    expect(checkAuthForm('up', { name: 'Ana', email: 'a@b.co', pw: '12345678' })).toBe('');
    expect(checkAuthForm('reset', { email: 'a@b.co' })).toBe('');
  });
  it('confere a senha nova', () => {
    expect(checkNewPassword('1234567', '1234567')).toMatch(/8 caracteres/);
    expect(checkNewPassword('12345678', '12345679')).toBe('As senhas não são iguais.');
    expect(checkNewPassword('12345678', '12345678')).toBe('');
  });
});

describe('mensagens do Firebase Auth', () => {
  it('traduz códigos conhecidos e tem um padrão para o resto', () => {
    expect(authMsg('auth/invalid-credential')).toBe('E-mail ou senha incorretos.');
    expect(authMsg('auth/network-request-failed')).toMatch(/conexão/);
    expect(authMsg('auth/algo-novo')).toBe('Não foi possível concluir. Tente de novo.');
    expect(authMsg(undefined)).toBe('Não foi possível concluir. Tente de novo.');
  });
  it('fechar a janela do Google não é erro', () => {
    expect(isCancel('auth/popup-closed-by-user')).toBe(true);
    expect(isCancel('auth/invalid-credential')).toBe(false);
  });
  it('confirmação da exclusão exige a palavra', () => {
    expect(confirmOk(' excluir ')).toBe(true);
    expect(confirmOk('apagar')).toBe(false);
  });
});
