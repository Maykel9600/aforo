import {
  joinWaitlistSchema,
  type BookingView,
  type JoinWaitlistInput,
  type WaitlistEntryView,
} from '@aforo/contracts';
import type { RequestContext } from '@aforo/db';
import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Post, Res } from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import { CurrentAuth, CurrentContext, IdempotencyKey } from '../../access/http/guards.js';
import { unwrap } from '../../http/idempotent.js';
import { ValidId, Validate } from '../../http/validate.js';
import type { Authentication } from '../../identity/application/sessions.js';
import { Bookings } from '../application/bookings.js';

@Controller('waitlist')
export class WaitlistController {
  constructor(@Inject(Bookings) private readonly bookings: Bookings) {}

  @Get()
  list(@CurrentAuth() { actor }: Authentication): Promise<WaitlistEntryView[]> {
    return this.bookings.listWaitlist(actor);
  }

  @Post()
  async join(
    @CurrentAuth() { actor }: Authentication,
    @IdempotencyKey() key: string,
    @Body(new Validate(joinWaitlistSchema)) input: JoinWaitlistInput,
    @CurrentContext() context: RequestContext,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<WaitlistEntryView> {
    return unwrap(await this.bookings.joinWaitlist(actor, input, key, context), reply);
  }

  @Post(':id/accept')
  async accept(
    @CurrentAuth() { actor }: Authentication,
    @Param('id', ValidId) id: string,
    @IdempotencyKey() key: string,
    @CurrentContext() context: RequestContext,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<BookingView> {
    return unwrap(await this.bookings.acceptOffer(actor, id, key, context), reply);
  }

  @Delete(':id')
  @HttpCode(204)
  leave(
    @CurrentAuth() { actor }: Authentication,
    @Param('id', ValidId) id: string,
    @CurrentContext() context: RequestContext,
  ): Promise<void> {
    return this.bookings.leaveWaitlist(actor, id, context);
  }
}
