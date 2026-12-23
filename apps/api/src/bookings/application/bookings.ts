import {
  BookingEngine,
  getBooking,
  getEvent,
  listActiveEntries,
  listEvents,
  listMaintenance,
  listUserBookings,
  listVenueBookings,
  type Caller,
  type Idempotent,
} from '@aforo/booking';
import type {
  BookEventInput,
  BookSpaceInput,
  BookingView,
  BookingsQuery,
  CreateEventInput,
  CreateMaintenanceInput,
  EventView,
  EventsQuery,
  JoinWaitlistInput,
  MaintenanceView,
  Page,
  VenueBookingView,
  WaitlistEntryView,
} from '@aforo/contracts';
import type { Database, RequestContext } from '@aforo/db';
import { Inject, Injectable } from '@nestjs/common';
import { can, type Actor } from '../../access/domain/policies.js';
import { AppError } from '../../http/problem.js';
import { RateLimiter } from '../../rate-limit/rate-limiter.js';
import { Spaces } from '../../spaces/application/spaces.js';
import { DATABASE } from '../../tokens.js';
import { Venues } from '../../venues/application/venues.js';

/** Autoriza y delega en el motor, que no sabe de roles. */
@Injectable()
export class Bookings {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(BookingEngine) private readonly engine: BookingEngine,
    @Inject(RateLimiter) private readonly limiter: RateLimiter,
    @Inject(Spaces) private readonly spaces: Spaces,
    @Inject(Venues) private readonly venues: Venues,
  ) {}

  async bookSpace(
    actor: Actor,
    input: BookSpaceInput,
    key: string,
    context: RequestContext,
  ): Promise<Idempotent<BookingView>> {
    return this.engine.bookSpace(await this.#admit(actor, context), input, key);
  }

  async bookEvent(
    actor: Actor,
    eventId: string,
    input: BookEventInput,
    key: string,
    context: RequestContext,
  ): Promise<Idempotent<BookingView>> {
    return this.engine.bookEvent(await this.#admit(actor, context), eventId, input, key);
  }

  listMine(actor: Actor, { when, ...page }: BookingsQuery): Promise<Page<BookingView>> {
    return listUserBookings(this.db, actor.userId, when, new Date(), page);
  }

  async get(actor: Actor, id: string): Promise<BookingView> {
    return (await this.#findVisible(actor, id)).view;
  }

  async cancel(actor: Actor, id: string, context: RequestContext): Promise<BookingView> {
    const { userId, view } = await this.#findVisible(actor, id);
    const isOwner = userId === actor.userId;
    if (!isOwner && !can(actor, 'venue.bookings.cancel', view.venue.id)) {
      throw new AppError('forbidden');
    }
    // Quien gestiona la sede y cancela lo suyo sigue las mismas reglas que el resto.
    return this.engine.cancelBooking(toCaller(actor, context), id, { byVenue: !isOwner });
  }

  async listForVenue(
    actor: Actor,
    venueId: string,
    { when, ...page }: BookingsQuery,
  ): Promise<Page<VenueBookingView>> {
    await this.venues.get(venueId);
    if (!can(actor, 'venue.bookings.read', venueId)) throw new AppError('forbidden');
    return listVenueBookings(this.db, venueId, when, new Date(), page);
  }

  listEvents(query: EventsQuery): Promise<Page<EventView>> {
    return listEvents(this.db, new Date(), query);
  }

  getEvent(id: string): Promise<EventView> {
    return getEvent(this.db, id);
  }

  async createEvent(
    actor: Actor,
    spaceId: string,
    input: CreateEventInput,
    context: RequestContext,
  ): Promise<EventView> {
    await this.#assertSchedules(actor, spaceId);
    return this.engine.createEvent(toCaller(actor, context), spaceId, input);
  }

  async cancelEvent(actor: Actor, id: string, context: RequestContext): Promise<EventView> {
    const event = await getEvent(this.db, id);
    if (!can(actor, 'venue.schedule.change', event.venue.id)) throw new AppError('forbidden');
    return this.engine.cancelEvent(toCaller(actor, context), id);
  }

  async listMaintenance(actor: Actor, spaceId: string): Promise<MaintenanceView[]> {
    await this.#assertSchedules(actor, spaceId);
    return listMaintenance(this.db, spaceId, new Date());
  }

  async createMaintenance(
    actor: Actor,
    spaceId: string,
    input: CreateMaintenanceInput,
    context: RequestContext,
  ): Promise<MaintenanceView> {
    await this.#assertSchedules(actor, spaceId);
    return this.engine.createMaintenance(toCaller(actor, context), spaceId, input);
  }

  async releaseMaintenance(
    actor: Actor,
    spaceId: string,
    occupancyId: string,
    context: RequestContext,
  ): Promise<void> {
    await this.#assertSchedules(actor, spaceId);
    await this.engine.releaseMaintenance(toCaller(actor, context), spaceId, occupancyId);
  }

  listWaitlist(actor: Actor): Promise<WaitlistEntryView[]> {
    return listActiveEntries(this.db, actor.userId, new Date());
  }

  async joinWaitlist(
    actor: Actor,
    input: JoinWaitlistInput,
    key: string,
    context: RequestContext,
  ): Promise<Idempotent<WaitlistEntryView>> {
    return this.engine.joinWaitlist(await this.#admit(actor, context), input, key);
  }

  async acceptOffer(
    actor: Actor,
    entryId: string,
    key: string,
    context: RequestContext,
  ): Promise<Idempotent<BookingView>> {
    return this.engine.acceptOffer(await this.#admit(actor, context), entryId, key);
  }

  leaveWaitlist(actor: Actor, entryId: string, context: RequestContext): Promise<void> {
    return this.engine.leaveWaitlist(toCaller(actor, context), entryId);
  }

  async #admit(actor: Actor, context: RequestContext): Promise<Caller> {
    await this.limiter.hit('bookingUser', actor.userId);
    return toCaller(actor, context);
  }

  /** Una reserva ajena no se distingue de una inexistente. */
  async #findVisible(actor: Actor, id: string) {
    const booking = await getBooking(this.db, id);
    if (
      booking.userId !== actor.userId &&
      !can(actor, 'venue.bookings.read', booking.view.venue.id)
    ) {
      throw new AppError('not_found');
    }
    return booking;
  }

  async #assertSchedules(actor: Actor, spaceId: string): Promise<void> {
    const { venueId } = await this.spaces.get(spaceId);
    if (!can(actor, 'venue.schedule.change', venueId)) throw new AppError('forbidden');
  }
}

const toCaller = ({ userId }: Actor, { requestId }: RequestContext): Caller => ({
  userId,
  requestId,
});
