import { describe, expect, it } from 'vitest';
import { cleanName, cleanPrefs, formatPixKey, normalizePixKey } from '../src/profile';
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
