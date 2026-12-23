import {
  sequencePageQuerySchema,
  updateVenueSchema,
  type AuditEntryView,
  type ManagerView,
  type Page,
  type SequencePageQuery,
  type UpdateVenueInput,
  type VenueView,
} from '@aforo/contracts';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Patch,
  Put,
  Query,
} from '@nestjs/common';
import { CurrentAuth, CurrentContext, Public } from '../../access/http/guards.js';
import type { RequestContext } from '@aforo/db';
import { ValidId, Validate } from '../../http/validate.js';
import type { Authentication } from '../../identity/application/sessions.js';
import { Venues } from '../application/venues.js';

@Controller('venues')
export class VenuesController {
  constructor(@Inject(Venues) private readonly venues: Venues) {}

  @Public()
  @Get()
  list(): Promise<VenueView[]> {
    return this.venues.list();
  }

  @Public()
  @Get(':id')
  get(@Param('id', ValidId) id: string): Promise<VenueView> {
    return this.venues.get(id);
  }

  @Patch(':id')
  update(
    @CurrentAuth() auth: Authentication,
    @Param('id', ValidId) id: string,
    @Body(new Validate(updateVenueSchema)) input: UpdateVenueInput,
    @CurrentContext() context: RequestContext,
  ): Promise<VenueView> {
    return this.venues.update(auth.actor, id, input, context);
  }

  @Get(':id/managers')
  listManagers(
    @CurrentAuth() auth: Authentication,
    @Param('id', ValidId) id: string,
  ): Promise<ManagerView[]> {
    return this.venues.listManagers(auth.actor, id);
  }

  @Put(':id/managers/:userId')
  @HttpCode(204)
  addManager(
    @CurrentAuth() auth: Authentication,
    @Param('id', ValidId) id: string,
    @Param('userId', ValidId) userId: string,
    @CurrentContext() context: RequestContext,
  ): Promise<void> {
    return this.venues.addManager(auth.actor, id, userId, context);
  }

  @Delete(':id/managers/:userId')
  @HttpCode(204)
  removeManager(
    @CurrentAuth() auth: Authentication,
    @Param('id', ValidId) id: string,
    @Param('userId', ValidId) userId: string,
    @CurrentContext() context: RequestContext,
  ): Promise<void> {
    return this.venues.removeManager(auth.actor, id, userId, context);
  }

  @Get(':id/audit')
  listAudit(
    @CurrentAuth() auth: Authentication,
    @Param('id', ValidId) id: string,
    @Query(new Validate(sequencePageQuerySchema)) query: SequencePageQuery,
  ): Promise<Page<AuditEntryView>> {
    return this.venues.listAudit(auth.actor, id, query);
  }
}
