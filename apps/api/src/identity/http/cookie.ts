import type { FastifyReply, FastifyRequest } from 'fastify';
import { SESSION_ABSOLUTE_MS } from '../domain/session-policy.js';

/** `__Host-` obliga al navegador a exigir Secure, Path=/ y ningún Domain. */
export const SESSION_COOKIE = '__Host-aforo_session';
const ATTRIBUTES = { httpOnly: true, secure: true, sameSite: 'lax', path: '/' } as const;

export const readSessionToken = (request: FastifyRequest): string | null =>
  request.cookies[SESSION_COOKIE] ?? null;

export function writeSessionToken(reply: FastifyReply, token: string): void {
  void reply.setCookie(SESSION_COOKIE, token, {
    ...ATTRIBUTES,
    maxAge: SESSION_ABSOLUTE_MS / 1000,
  });
}

export function clearSessionToken(reply: FastifyReply): void {
  void reply.clearCookie(SESSION_COOKIE, ATTRIBUTES);
}
