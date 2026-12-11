// Pix "copia e cola" (BR Code estático, padrão EMV do Banco Central) a partir de uma chave já normalizada.
// O GagSplit não movimenta dinheiro: só monta o código para o app do banco de quem paga.
import type { PixKeyType } from './profile';

const field = (id: string, value: string) => id + String(value.length).padStart(2, '0') + value;

/** Texto só com letras e números sem acento, como o padrão pede para nome e cidade. */
export function pixText(s: string, max: number): string {
  return String(s ?? '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim().toUpperCase().slice(0, max).trim();
}

/** CRC16-CCITT (polinômio 0x1021, início 0xFFFF), em 4 dígitos hexadecimais maiúsculos. */
export function crc16(s: string): string {
  let crc = 0xffff;
  for (const byte of new TextEncoder().encode(s)) {
    crc ^= byte << 8;
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

export interface PixInput {
  key: string;          // chave no formato do DICT (+55..., só dígitos, e-mail minúsculo, UUID)
  type?: PixKeyType;
  name: string;         // nome de quem recebe (até 25 caracteres)
  city?: string;        // até 15 caracteres; o app não pede a cidade, então vai "BRASIL"
  amount?: number;      // centavos; sem valor, quem paga digita no banco
  message?: string;     // aparece para quem recebe (opcional, curto)
}

/** Centavos em "123.45" sem passar por número quebrado. */
const decimal = (cents: number) => `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, '0')}`;

/** Monta o código copia e cola. Valor em centavos vira "123.45". */
export function pixPayload({ key, name, city = 'BRASIL', amount, message }: PixInput): string {
  const msg = message ? pixText(message, 40) : '';
  const account = field('00', 'br.gov.bcb.pix') + field('01', key) + (msg ? field('02', msg) : '');
  let p = field('00', '01')
    + field('26', account)
    + field('52', '0000')
    + field('53', '986')
    + (amount && amount > 0 ? field('54', decimal(amount)) : '')
    + field('58', 'BR')
    + field('59', pixText(name, 25) || 'GAGSPLIT')
    + field('60', pixText(city, 15) || 'BRASIL')
    + field('62', field('05', '***'));
  p += '6304';
  return p + crc16(p);
}
