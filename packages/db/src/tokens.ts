import { createHash, randomBytes } from 'node:crypto';

/** 256 bits aleatorios: basta un hash rápido, porque no se pueden adivinar. */
export const generateToken = (): string => randomBytes(32).toString('base64url');

export const hashToken = (token: string): Buffer => createHash('sha256').update(token).digest();
