import { MikroOrmModule } from '@mikro-orm/nestjs';
import { Module } from '@nestjs/common';
import { ShoppingLists } from '../../db/entities/ShoppingLists.entity';
import { ShoppingItems } from '../../db/entities/ShoppingItems.entity';
import { AddonsModule } from '../addons/addons.module';
import { PermissionsModule } from '../permissions/permissions.module';
import { RealtimeModule } from '../realtime/realtime.module';
import { TripMembershipModule } from '../trip-membership/trip-membership.module';
import { StorageModule } from '../storage/storage.module';
import { McpSharedModule } from '../mcp-shared/mcp-shared.module';
import { ShoppingController } from './shopping.controller';
import { ShoppingService } from './shopping.service';
import { ShoppingMcp } from './shopping.mcp';
import { BudgetModule } from '../budget/budget.module';

@Module({
  imports: [MikroOrmModule.forFeature([ShoppingLists, ShoppingItems]), AddonsModule, PermissionsModule,
    RealtimeModule, TripMembershipModule, StorageModule, McpSharedModule, BudgetModule],
  controllers: [ShoppingController],
  providers: [ShoppingService, ShoppingMcp],
  exports: [ShoppingService],
})
export class ShoppingModule {}
