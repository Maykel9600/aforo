import { getAvailability } from '@aforo/booking';
import {
  availabilityQuerySchema,
  createEventSchema,
  createMaintenanceSchema,
  spacesQuerySchema,
  type AvailabilityQuery,
  type AvailabilityView,
  type CreateEventInput,
  type CreateMaintenanceInput,
  type EventView,
  type MaintenanceView,
  type Page,
  type SpaceDetailView,
  type SpaceView,
  type SpacesQuery,
} from '@aforo/contracts';
import type { Database, RequestContext } from '@aforo/db';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { CurrentAuth, CurrentContext, Public } from '../../access/http/guards.js';
import { Bookings } from '../../bookings/application/bookings.js';
import { ValidId, Validate } from '../../http/validate.js';
import type { Authentication } from '../../identity/application/sessions.js';
import { DATABASE } from '../../tokens.js';
import { Spaces } from '../application/spaces.js';

@Controller('spaces')
export class SpacesController {
  constructor(
    @Inject(Spaces) private readonly spaces: Spaces,
    @Inject(Bookings) private readonly bookings: Bookings,
    @Inject(DATABASE) private readonly db: Database,
  ) {}

  @Public()
  @Get()
  list(@Query(new Validate(spacesQuerySchema)) query: SpacesQuery): Promise<Page<SpaceView>> {
    return this.spaces.list(query);
  }

  @Public()
  @Get(':id')
  get(@Param('id', ValidId) id: string): Promise<SpaceDetailView> {
    return this.spaces.get(id);
  }

  @Public()
  @Get(':id/availability')
  availability(
    @Param('id', ValidId) id: string,
    @Query(new Validate(availabilityQuerySchema)) { from, days }: AvailabilityQuery,
  ): Promise<AvailabilityView> {
    return getAvailability(this.db, id, from, days);
  }

  @Post(':id/events')
  createEvent(
    @CurrentAuth() { actor }: Authentication,
    @Param('id', ValidId) id: string,
    @Body(new Validate(createEventSchema)) input: CreateEventInput,
    @CurrentContext() context: RequestContext,
  ): Promise<EventView> {
    return this.bookings.createEvent(actor, id, input, context);
  }

  @Get(':id/maintenance')
  listMaintenance(
    @CurrentAuth() { actor }: Authentication,
    @Param('id', ValidId) id: string,
  ): Promise<MaintenanceView[]> {
    return this.bookings.listMaintenance(actor, id);
  }

  @Post(':id/maintenance')
  createMaintenance(
    @CurrentAuth() { actor }: Authentication,
    @Param('id', ValidId) id: string,
    @Body(new Validate(createMaintenanceSchema)) input: CreateMaintenanceInput,
    @CurrentContext() context: RequestContext,
  ): Promise<MaintenanceView> {
    return this.bookings.createMaintenance(actor, id, input, context);
  }

  @Delete(':id/maintenance/:occupancyId')
  @HttpCode(204)
  releaseMaintenance(
    @CurrentAuth() { actor }: Authentication,
    @Param('id', ValidId) id: string,
    @Param('occupancyId', ValidId) occupancyId: string,
    @CurrentContext() context: RequestContext,
  ): Promise<void> {
    return this.bookings.releaseMaintenance(actor, id, occupancyId, context);
  }
}
