import { MikroOrmModule } from '@mikro-orm/nestjs';
import { Module } from '@nestjs/common';
import { TripGuides } from '../../db/entities/TripGuides.entity';
import { PermissionsModule } from '../permissions/permissions.module';
import { RealtimeModule } from '../realtime/realtime.module';
import { TripMembershipModule } from '../trip-membership/trip-membership.module';
import { McpSharedModule } from '../mcp-shared/mcp-shared.module';
import { GuidesController } from './guides.controller';
import { GuidesService } from './guides.service';
import { GuidesMcp } from './guides.mcp';
import { StorageModule } from '../storage/storage.module';
import { GuidesImportService } from './guides-import.service';

@Module({
  imports: [MikroOrmModule.forFeature([TripGuides]), PermissionsModule, RealtimeModule, TripMembershipModule, McpSharedModule, StorageModule],
  controllers: [GuidesController], providers: [GuidesService, GuidesMcp, GuidesImportService], exports: [GuidesService],
})
export class GuidesModule {}
