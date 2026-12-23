import {
  loginSchema,
  registerSchema,
  requestPasswordLinkSchema,
  setPasswordSchema,
  type LoginInput,
  type RegisterInput,
  type RequestPasswordLinkInput,
  type SetPasswordInput,
} from '@aforo/contracts';
import { Body, Controller, HttpCode, Inject, Post, Req, Res } from '@nestjs/common';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { CurrentClient, CurrentContext, Public } from '../../access/http/guards.js';
import type { RequestContext } from '@aforo/db';
import { Validate } from '../../http/validate.js';
import { Accounts } from '../application/accounts.js';
import type { Client } from '../application/sessions.js';
import { clearSessionToken, readSessionToken, writeSessionToken } from './cookie.js';

@Public()
@Controller('auth')
export class AuthController {
  constructor(@Inject(Accounts) private readonly accounts: Accounts) {}

  @Post('register')
  @HttpCode(202)
  register(
    @Body(new Validate(registerSchema)) input: RegisterInput,
    @CurrentClient() client: Client,
    @CurrentContext() context: RequestContext,
  ): Promise<void> {
    return this.accounts.register(input, client, context);
  }

  @Post('password-link')
  @HttpCode(202)
  requestPasswordLink(
    @Body(new Validate(requestPasswordLinkSchema)) input: RequestPasswordLinkInput,
    @CurrentClient() client: Client,
  ): Promise<void> {
    return this.accounts.requestPasswordLink(input, client);
  }

  @Post('password')
  @HttpCode(204)
  setPassword(
    @Body(new Validate(setPasswordSchema)) input: SetPasswordInput,
    @CurrentClient() client: Client,
    @CurrentContext() context: RequestContext,
  ): Promise<void> {
    return this.accounts.setPassword(input, client, context);
  }

  @Post('login')
  @HttpCode(204)
  async login(
    @Body(new Validate(loginSchema)) input: LoginInput,
    @CurrentClient() client: Client,
    @CurrentContext() context: RequestContext,
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<void> {
    const token = await this.accounts.login(input, client, readSessionToken(request), context);
    writeSessionToken(reply, token);
  }

  /** Pública a propósito: salir debe funcionar aunque la sesión ya haya caducado. */
  @Post('logout')
  @HttpCode(204)
  async logout(
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<void> {
    const token = readSessionToken(request);
    if (token) await this.accounts.logout(token);
    clearSessionToken(reply);
  }
}
