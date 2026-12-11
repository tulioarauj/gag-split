// Coisas que precisam andar juntas em arquivos diferentes.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { NAME_MAX, PIX_MAX, PIX_TYPES } from '@gagsplit/domain';
import { VERSION } from '../src/version';

const root = resolve(__dirname, '../../..');
const rules = readFileSync(resolve(root, 'firestore.rules'), 'utf8');

describe('consistência', () => {
  it('a versão do app é a mesma da raiz do repositório', () => {
    const rootPkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'));
    expect(VERSION).toBe(rootPkg.version);
  });
  it('as regras usam os mesmos limites do domínio', () => {
    expect(rules).toContain(`d.name.size() <= ${NAME_MAX}`);
    expect(rules).toContain(`d.pix.key.size() <= ${PIX_MAX}`);
    for (const t of PIX_TYPES) expect(rules).toContain(`'${t.id}'`);
  });
});
