import {
  changeRoleSchema,
  idPageQuerySchema,
  type ChangeRoleInput,
  type IdPageQuery,
  type Page,
  type UserView,
} from '@aforo/contracts';
import { Body, Controller, Get, HttpCode, Inject, Param, Put, Query } from '@nestjs/common';
import { CurrentAuth, CurrentContext } from '../../access/http/guards.js';
import type { RequestContext } from '@aforo/db';
import { ValidId, Validate } from '../../http/validate.js';
import type { Authentication } from '../../identity/application/sessions.js';
import { Users } from '../application/users.js';

@Controller('users')
export class UsersController {
  constructor(@Inject(Users) private readonly users: Users) {}

  @Get()
  list(
    @CurrentAuth() auth: Authentication,
    @Query(new Validate(idPageQuerySchema)) query: IdPageQuery,
  ): Promise<Page<UserView>> {
    return this.users.list(auth.actor, query);
  }

  @Put(':id/role')
  @HttpCode(204)
  changeRole(
    @CurrentAuth() auth: Authentication,
    @Param('id', ValidId) id: string,
    @Body(new Validate(changeRoleSchema)) input: ChangeRoleInput,
    @CurrentContext() context: RequestContext,
  ): Promise<void> {
    return this.users.changeRole(auth.actor, id, input.role, context);
  }
}
