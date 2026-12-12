import { describe, expect, it } from 'vitest';
import { downloadUrl, fileId } from '../src/profiles';

describe('cópia da foto do Google', () => {
  it('monta o link de download no mesmo formato do app', () => {
    expect(downloadUrl('gag-split.firebasestorage.app', 'avatars/ana/AbCdEfGhIjKlMnOpQrSt.jpg', 'tok', ''))
      .toBe('https://firebasestorage.googleapis.com/v0/b/gag-split.firebasestorage.app/o/avatars%2Fana%2FAbCdEfGhIjKlMnOpQrSt.jpg?alt=media&token=tok');
    expect(downloadUrl('b', 'avatars/ana/x.jpg', 't', '127.0.0.1:9199')).toBe('http://127.0.0.1:9199/v0/b/b/o/avatars%2Fana%2Fx.jpg?alt=media&token=t');
  });
  it('nome de arquivo com 20 letras e números (o formato que as regras aceitam)', () => {
    expect(fileId()).toMatch(/^[A-Za-z0-9]{20}$/);
  });
});
