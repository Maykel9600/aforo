import {
  bookEventSchema,
  eventsQuerySchema,
  type BookEventInput,
  type BookingView,
  type EventView,
  type EventsQuery,
  type Page,
} from '@aforo/contracts';
import type { RequestContext } from '@aforo/db';
import { Body, Controller, Get, HttpCode, Inject, Param, Post, Query, Res } from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import { CurrentAuth, CurrentContext, IdempotencyKey, Public } from '../../access/http/guards.js';
import { unwrap } from '../../http/idempotent.js';
import { ValidId, Validate } from '../../http/validate.js';
import type { Authentication } from '../../identity/application/sessions.js';
import { Bookings } from '../application/bookings.js';

@Controller('events')
export class EventsController {
  constructor(@Inject(Bookings) private readonly bookings: Bookings) {}

  @Public()
  @Get()
  list(@Query(new Validate(eventsQuerySchema)) query: EventsQuery): Promise<Page<EventView>> {
    return this.bookings.listEvents(query);
  }

  @Public()
  @Get(':id')
  get(@Param('id', ValidId) id: string): Promise<EventView> {
    return this.bookings.getEvent(id);
  }

  @Post(':id/bookings')
  async book(
    @CurrentAuth() { actor }: Authentication,
    @Param('id', ValidId) id: string,
    @IdempotencyKey() key: string,
    @Body(new Validate(bookEventSchema)) input: BookEventInput,
    @CurrentContext() context: RequestContext,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<BookingView> {
    return unwrap(await this.bookings.bookEvent(actor, id, input, key, context), reply);
  }

  @Post(':id/cancel')
  @HttpCode(200)
  cancel(
    @CurrentAuth() { actor }: Authentication,
    @Param('id', ValidId) id: string,
    @CurrentContext() context: RequestContext,
  ): Promise<EventView> {
    return this.bookings.cancelEvent(actor, id, context);
  }
}
