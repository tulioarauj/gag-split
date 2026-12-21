import { describe, expect, it } from 'vitest';
import { avatarPath, cleanName, cleanPhoto, cleanPrefs, formatPixKey, googlePhotoLarge, isGooglePhoto, normalizePixKey, shortName } from '../src/profile';
import { dayKeyOf, formatDay, isDayKey, parseDay } from '../src/dates';

describe('chave Pix', () => {
  it('valida CPF com dígito verificador', () => {
    expect(normalizePixKey('cpf', '529.982.247-25')).toBe('52998224725');
    expect(normalizePixKey('cpf', '529.982.247-24')).toBeNull();
    expect(normalizePixKey('cpf', '111.111.111-11')).toBeNull();
  });
  it('valida CNPJ', () => {
    expect(normalizePixKey('cnpj', '11.222.333/0001-81')).toBe('11222333000181');
    expect(normalizePixKey('cnpj', '11.222.333/0001-80')).toBeNull();
  });
  it('normaliza telefone, e-mail e chave aleatória', () => {
    expect(normalizePixKey('phone', '(11) 91234-5678')).toBe('+5511912345678');
    expect(normalizePixKey('phone', '+55 11 91234-5678')).toBe('+5511912345678');
    expect(normalizePixKey('phone', '123')).toBeNull();
    expect(normalizePixKey('email', ' Diva@Exemplo.com ')).toBe('diva@exemplo.com');
    expect(normalizePixKey('random', '123E4567-E89B-12D3-A456-426614174000')).toBe('123e4567-e89b-12d3-a456-426614174000');
    expect(normalizePixKey('random', 'nao-e-uuid')).toBeNull();
  });
  it('formata para exibir', () => {
    expect(formatPixKey('cpf', '52998224725')).toBe('529.982.247-25');
    expect(formatPixKey('phone', '+5511912345678')).toBe('(11) 91234-5678');
  });
});

describe('perfil', () => {
  it('limpa o nome', () => {
    expect(cleanName('  Ana   Maria ')).toBe('Ana Maria');
    expect(cleanName('x'.repeat(100))).toHaveLength(60);
  });
  it('preferências desconhecidas voltam ao padrão', () => {
    expect(cleanPrefs({ currency: 'XXX' as string, locale: 'fr' as 'pt-BR' })).toEqual({
      currency: 'BRL', locale: 'pt-BR', reducedMotion: false, sharedDevice: false,
    });
    expect(cleanPrefs({ currency: 'USD', sharedDevice: true }).currency).toBe('USD');
  });
});

describe('datas', () => {
  it('converte DD/MM/AAAA', () => {
    expect(formatDay('2026-12-11')).toBe('11/12/2026');
    expect(parseDay('1/2/2026')).toBe('2026-02-01');
    expect(parseDay('31/02/2026')).toBeNull();
    expect(isDayKey('2026-13-01')).toBe(false);
  });
  it('usa o dia de São Paulo', () => {
    // 02:00 UTC de 11/12 ainda é 23:00 de 10/12 em São Paulo
    expect(dayKeyOf(Date.UTC(2026, 11, 11, 2, 0))).toBe('2026-12-10');
  });
});

describe('foto de perfil', () => {
  it('aceita https (e o emulador do Storage) e recusa o resto', () => {
    expect(cleanPhoto('https://firebasestorage.googleapis.com/v0/b/x/o/a?alt=media')).toBe('https://firebasestorage.googleapis.com/v0/b/x/o/a?alt=media');
    expect(cleanPhoto('http://127.0.0.1:9199/v0/b/x/o/a')).toBe('http://127.0.0.1:9199/v0/b/x/o/a');
    expect(cleanPhoto('http://exemplo.com/a.jpg')).toBe('');
    expect(cleanPhoto('javascript:alert(1)')).toBe('');
    expect(cleanPhoto('https://x.com/"onerror=1')).toBe('');
    expect(cleanPhoto(42)).toBe('');
  });
  it('reconhece a foto do Google e pede a versão maior', () => {
    const g = 'https://lh3.googleusercontent.com/a/ACg8ocK=s96-c';
    expect(isGooglePhoto(g)).toBe(true);
    expect(isGooglePhoto('https://googleusercontent.com.mal.com/a')).toBe(false);
    expect(isGooglePhoto('https://firebasestorage.googleapis.com/v0/b/x/o/a')).toBe(false);
    expect(googlePhotoLarge(g)).toBe('https://lh3.googleusercontent.com/a/ACg8ocK=s512-c');
    expect(googlePhotoLarge('https://lh3.googleusercontent.com/a/ACg8ocK')).toBe('https://lh3.googleusercontent.com/a/ACg8ocK');
  });
  it('acha o arquivo da foto só quando é da própria pessoa', () => {
    const url = (p: string) => `https://firebasestorage.googleapis.com/v0/b/gag-split.firebasestorage.app/o/${encodeURIComponent(p)}?alt=media&token=t`;
    expect(avatarPath(url('avatars/ana/AbCdEfGhIjKlMnOpQrSt.jpg'), 'ana')).toBe('avatars/ana/AbCdEfGhIjKlMnOpQrSt.jpg');
    expect(avatarPath(url('avatars/bia/AbCdEfGhIjKlMnOpQrSt.jpg'), 'ana')).toBeNull();
    expect(avatarPath(url('avatars/ana/../bia/AbCdEfGhIjKlMnOpQrSt.jpg'), 'ana')).toBeNull();
    expect(avatarPath(url('receipts/e1/AbCdEfGhIjKlMnOpQrSt.jpg'), 'ana')).toBeNull();
    expect(avatarPath('https://lh3.googleusercontent.com/a/x=s96-c', 'ana')).toBeNull();
  });
});

describe('nome curto', () => {
  it('usa primeiro nome + inicial do primeiro sobrenome', () => {
    expect(shortName('Gustavo Vidal')).toBe('Gustavo V.');
    expect(shortName('Iago Dantas')).toBe('Iago D.');
    expect(shortName('  Tulio   Araujo  Neto ')).toBe('Tulio A.');
  });
  it('pula partículas e mantém nome único', () => {
    expect(shortName('Maria da Silva')).toBe('Maria S.');
    expect(shortName('João dos Santos')).toBe('João S.');
    expect(shortName('Você')).toBe('Você');
    expect(shortName('Ana de')).toBe('Ana');
    expect(shortName('')).toBe('');
  });
  it('acentos e minúsculas', () => {
    expect(shortName('thalita gonçalves')).toBe('thalita G.');
    expect(shortName('Lia Ávila')).toBe('Lia Á.');
  });
});
