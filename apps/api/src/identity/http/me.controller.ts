import {
  changePasswordSchema,
  type ChangePasswordInput,
  type Me,
  type SessionView,
} from '@aforo/contracts';
import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Post, Res } from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import { CurrentAuth, CurrentClient, CurrentContext } from '../../access/http/guards.js';
import type { RequestContext } from '@aforo/db';
import { ValidId, Validate } from '../../http/validate.js';
import { Accounts } from '../application/accounts.js';
import { Sessions, type Authentication, type Client } from '../application/sessions.js';
import { writeSessionToken } from './cookie.js';

@Controller('me')
export class MeController {
  constructor(
    @Inject(Accounts) private readonly accounts: Accounts,
    @Inject(Sessions) private readonly sessions: Sessions,
  ) {}

  @Get()
  me(@CurrentAuth() auth: Authentication): Me {
    return auth.me;
  }

  @Post('password')
  @HttpCode(204)
  async changePassword(
    @CurrentAuth() auth: Authentication,
    @Body(new Validate(changePasswordSchema)) input: ChangePasswordInput,
    @CurrentClient() client: Client,
    @CurrentContext() context: RequestContext,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<void> {
    writeSessionToken(
      reply,
      await this.accounts.changePassword(auth.actor, input, client, context),
    );
  }

  @Get('sessions')
  listSessions(@CurrentAuth() auth: Authentication): Promise<SessionView[]> {
    return this.sessions.list(auth);
  }

  /** Cierra todas las sesiones salvo la actual. */
  @Delete('sessions')
  @HttpCode(204)
  revokeOtherSessions(@CurrentAuth() auth: Authentication): Promise<void> {
    return this.sessions.revokeOthers(auth);
  }

  @Delete('sessions/:id')
  @HttpCode(204)
  revokeSession(
    @CurrentAuth() auth: Authentication,
    @Param('id', ValidId) id: string,
  ): Promise<void> {
    return this.sessions.revokeOwn(auth.actor, id);
  }
}
