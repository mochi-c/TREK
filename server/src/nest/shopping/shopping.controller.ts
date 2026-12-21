import {
  Body, Controller, Delete, Get, Headers, HttpException, Param, Post, Put, Res,
  UploadedFile, UseGuards, UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { shoppingStateSchema, shoppingListResponseSchema, shoppingItemResponseSchema, successResponseSchema } from '@trek/shared';
import type { Response } from 'express';
import { ADDON_IDS } from '../../addons';
import { RequireAddon } from '../addons/require-addon.decorator';
import { TripAddonGuard } from '../addons/trip-addon.guard';
import { JwtAuthGuard } from '../auth-core/jwt-auth.guard';
import { ResponseContract } from '../common/response-contract';
import { toRowId } from '../common/row-id';
import { RequirePermission, TripAccessGuard } from '../permissions/trip-access.guard';
import { StorageService } from '../storage/storage.service';
import { StorageNotFoundError } from '../storage/storage.types';
import { ShoppingItemDto, ShoppingItemPatchDto, ShoppingListDto, ShoppingReopenDto, ShoppingExpenseDto, ShoppingExpenseLinkDto } from './shopping.dto';
import { ShoppingService } from './shopping.service';
import { CurrentUser } from '../auth-core/current-user.decorator';
import type { User } from '../../types';
import { restTripWriter } from '../common/trip-writer';
import { RealtimeService } from '../realtime/realtime.service';

const rowId = (value: string) => {
  const id = toRowId(value);
  if (id === null) throw new HttpException({ error: 'Shopping record not found' }, 404);
  return id;
};
@Controller('api/trips/:tripId/shopping')
@UseGuards(JwtAuthGuard, TripAccessGuard, TripAddonGuard)
@RequireAddon(ADDON_IDS.PACKING, 'Packing')
export class ShoppingController {
  constructor(private readonly shopping: ShoppingService, private readonly storage: StorageService, private readonly realtime: RealtimeService) {}
  @Post('items/:id/expense')
  @RequirePermission('packing_edit')
  async createExpense(@Param('tripId') trip: string, @Param('id') id: string, @Body() body: ShoppingExpenseDto, @CurrentUser() user: User, @Headers('x-socket-id') socket?: string) {
    return this.shopping.createExpense(rowId(trip), rowId(id), body, restTripWriter(this.realtime, trip, user, socket));
  }
  @Put('items/:id/expense')
  @RequirePermission('packing_edit')
  @ResponseContract(shoppingItemResponseSchema)
  async linkExpense(@Param('tripId') trip: string, @Param('id') id: string, @Body() body: ShoppingExpenseLinkDto, @CurrentUser() user: User, @Headers('x-socket-id') socket?: string) {
    return { item: await this.shopping.linkExpense(rowId(trip), rowId(id), body.budget_item_id, restTripWriter(this.realtime, trip, user, socket)) };
  }
  @Post('items/:id/reopen')
  @RequirePermission('packing_edit')
  @ResponseContract(shoppingItemResponseSchema)
  async reopen(@Param('tripId') trip: string, @Param('id') id: string, @Body() body: ShoppingReopenDto, @CurrentUser() user: User, @Headers('x-socket-id') socket?: string) {
    return { item: await this.shopping.reopen(rowId(trip), rowId(id), body.delete_expense, restTripWriter(this.realtime, trip, user, socket)) };
  }
  @Get()
  @ResponseContract(shoppingStateSchema)
  state(@Param('tripId') tripId: string) { return this.shopping.state(rowId(tripId)); }

  @Post('lists')
  @RequirePermission('packing_edit')
  @ResponseContract(shoppingListResponseSchema)
  async createList(@Param('tripId') trip: string, @Body() body: ShoppingListDto, @Headers('x-socket-id') socket?: string) {
    const list = await this.shopping.saveList(rowId(trip), null, body);
    this.shopping.broadcast(rowId(trip), socket);
    return { list };
  }
  @Put('lists/:id')
  @RequirePermission('packing_edit')
  @ResponseContract(shoppingListResponseSchema)
  async updateList(@Param('tripId') trip: string, @Param('id') id: string, @Body() body: ShoppingListDto, @Headers('x-socket-id') socket?: string) {
    const list = await this.shopping.saveList(rowId(trip), rowId(id), body);
    this.shopping.broadcast(rowId(trip), socket);
    return { list };
  }
  @Delete('lists/:id')
  @RequirePermission('packing_edit')
  @ResponseContract(successResponseSchema)
  async deleteList(@Param('tripId') trip: string, @Param('id') id: string, @Headers('x-socket-id') socket?: string) {
    await this.shopping.removeList(rowId(trip), rowId(id));
    this.shopping.broadcast(rowId(trip), socket);
    return { success: true };
  }
  @Post('lists/:listId/items')
  @RequirePermission('packing_edit')
  @ResponseContract(shoppingItemResponseSchema)
  async createItem(@Param('tripId') trip: string, @Param('listId') list: string, @Body() body: ShoppingItemDto, @Headers('x-socket-id') socket?: string) {
    const item = await this.shopping.saveItem(rowId(trip), rowId(list), null, body);
    this.shopping.broadcast(rowId(trip), socket);
    return { item };
  }
  @Put('items/:id')
  @RequirePermission('packing_edit')
  @ResponseContract(shoppingItemResponseSchema)
  async updateItem(@Param('tripId') trip: string, @Param('id') id: string, @Body() body: ShoppingItemPatchDto, @Headers('x-socket-id') socket?: string) {
    const item = await this.shopping.patchItem(rowId(trip), rowId(id), body);
    this.shopping.broadcast(rowId(trip), socket);
    return { item };
  }
  @Delete('items/:id')
  @RequirePermission('packing_edit')
  @ResponseContract(successResponseSchema)
  async deleteItem(@Param('tripId') trip: string, @Param('id') id: string, @Headers('x-socket-id') socket?: string) {
    await this.shopping.removeItem(rowId(trip), rowId(id));
    this.shopping.broadcast(rowId(trip), socket);
    return { success: true };
  }
  @Post('items/:id/photos')
  @RequirePermission('packing_edit')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 10 * 1024 * 1024 } }))
  @ResponseContract(shoppingItemResponseSchema)
  async uploadPhoto(@Param('tripId') trip: string, @Param('id') id: string, @UploadedFile() file: Express.Multer.File, @Headers('x-socket-id') socket?: string) {
    const item = await this.shopping.addPhoto(rowId(trip), rowId(id), file);
    this.shopping.broadcast(rowId(trip), socket);
    return { item };
  }
  @Get('items/:id/photos/:photoId')
  async getPhoto(@Param('tripId') trip: string, @Param('id') id: string, @Param('photoId') photoId: string, @Res() res: Response) {
    const photo = await this.shopping.photo(rowId(trip), rowId(id), photoId);
    res.setHeader('Cache-Control', 'private, max-age=3600');
    try {
      await this.storage.sendToResponse('files', photo.key, res, { contentType: photo.mime });
    } catch (error) {
      if (error instanceof StorageNotFoundError && !res.headersSent) {
        throw new HttpException({ error: 'Shopping photo file not found' }, 404);
      }
      throw error;
    }
  }
  @Delete('items/:id/photos/:photoId')
  @RequirePermission('packing_edit')
  @ResponseContract(shoppingItemResponseSchema)
  async deletePhoto(@Param('tripId') trip: string, @Param('id') id: string, @Param('photoId') photoId: string, @Headers('x-socket-id') socket?: string) {
    const item = await this.shopping.removePhoto(rowId(trip), rowId(id), photoId);
    this.shopping.broadcast(rowId(trip), socket);
    return { item };
  }
}
