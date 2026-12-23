import { describe, expect, it } from 'vitest';
import { hashPassword, verifyPassword } from '../src/passwords.js';

describe('contraseñas', () => {
  it('usa Argon2id y una sal distinta cada vez', async () => {
    const [a, b] = await Promise.all([hashPassword('misma clave'), hashPassword('misma clave')]);
    expect(a).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    expect(a).not.toBe(b);
  });

  it('acepta la misma contraseña con acentos codificados de otra forma', async () => {
    const hash = await hashPassword('caf\u00e9 con le\u00f1a');
    expect(await verifyPassword(hash, 'cafe\u0301 con len\u0303a')).toBe(true);
    expect(await verifyPassword(hash, 'cafe con lena')).toBe(false);
  });
});
