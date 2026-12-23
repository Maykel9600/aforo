import {
  bookSpaceSchema,
  bookingsQuerySchema,
  type BookSpaceInput,
  type BookingView,
  type BookingsQuery,
  type Page,
  type VenueBookingView,
} from '@aforo/contracts';
import type { RequestContext } from '@aforo/db';
import { Body, Controller, Get, HttpCode, Inject, Param, Post, Query, Res } from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import { CurrentAuth, CurrentContext, IdempotencyKey } from '../../access/http/guards.js';
import { unwrap } from '../../http/idempotent.js';
import { ValidId, Validate } from '../../http/validate.js';
import type { Authentication } from '../../identity/application/sessions.js';
import { Bookings } from '../application/bookings.js';

@Controller()
export class BookingsController {
  constructor(@Inject(Bookings) private readonly bookings: Bookings) {}

  @Post('bookings')
  async create(
    @CurrentAuth() { actor }: Authentication,
    @IdempotencyKey() key: string,
    @Body(new Validate(bookSpaceSchema)) input: BookSpaceInput,
    @CurrentContext() context: RequestContext,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<BookingView> {
    return unwrap(await this.bookings.bookSpace(actor, input, key, context), reply);
  }

  @Get('bookings')
  listMine(
    @CurrentAuth() { actor }: Authentication,
    @Query(new Validate(bookingsQuerySchema)) query: BookingsQuery,
  ): Promise<Page<BookingView>> {
    return this.bookings.listMine(actor, query);
  }

  @Get('bookings/:id')
  get(
    @CurrentAuth() { actor }: Authentication,
    @Param('id', ValidId) id: string,
  ): Promise<BookingView> {
    return this.bookings.get(actor, id);
  }

  @Post('bookings/:id/cancel')
  @HttpCode(200)
  cancel(
    @CurrentAuth() { actor }: Authentication,
    @Param('id', ValidId) id: string,
    @CurrentContext() context: RequestContext,
  ): Promise<BookingView> {
    return this.bookings.cancel(actor, id, context);
  }

  @Get('venues/:id/bookings')
  listForVenue(
    @CurrentAuth() { actor }: Authentication,
    @Param('id', ValidId) id: string,
    @Query(new Validate(bookingsQuerySchema)) query: BookingsQuery,
  ): Promise<Page<VenueBookingView>> {
    return this.bookings.listForVenue(actor, id, query);
  }
}
