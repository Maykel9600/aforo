import { hash, verify } from '@node-rs/argon2';

/** Argon2id con los parámetros mínimos recomendados por OWASP. */
const OPTIONS = { algorithm: 2, memoryCost: 19_456, timeCost: 2, parallelism: 1 } as const;

/** Así la misma contraseña coincide aunque cada teclado codifique los acentos a su manera. */
const normalize = (password: string) => password.normalize('NFKC');

/** `salt` solo se fija en el seed, para que sea reproducible. */
export const hashPassword = (password: string, salt?: Uint8Array): Promise<string> =>
  hash(normalize(password), salt ? { ...OPTIONS, salt } : OPTIONS);

export const verifyPassword = (passwordHash: string, password: string): Promise<boolean> =>
  verify(passwordHash, normalize(password));
