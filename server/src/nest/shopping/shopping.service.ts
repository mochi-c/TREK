import { InjectRepository } from '@mikro-orm/nestjs';
import { HttpException, Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import {
  shoppingAssociationSchema, shoppingPhotoSchema,
  type ShoppingItem, type ShoppingItemPatch, type ShoppingItemWrite, type ShoppingListWrite,
  type ShoppingPhoto, type ShoppingTarget, type ShoppingExpenseWrite,
} from '@trek/shared';
import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import { z } from 'zod';
import { ShoppingLists } from '../../db/entities/ShoppingLists.entity';
import type { ShoppingListsRepository } from '../../db/repositories/ShoppingLists.repository';
import { UnitOfWork } from '../database/unit-of-work';
import { RealtimeService } from '../realtime/realtime.service';
import { StorageService } from '../storage/storage.service';
import { StorageReclaimRegistryService } from '../storage/storage-reclaim-registry.service';
import type { ServedCategory } from '../storage/storage.types';
import { TripAccessService } from '../trip-membership/trip-access.service';
import { BudgetService } from '../budget/budget.service';
import { PermissionsService } from '../permissions/permissions.service';
import { AddonsService } from '../addons/addons.service';
import { requireTripWrite, type TripWriter } from '../common/trip-writer';
import { ADDON_IDS } from '../../addons';

const missing = () => new HttpException({ error: 'Shopping record not found' }, 404);
const bad = (error: string) => new HttpException({ error }, 400);
const photoKey = (photo: ShoppingPhoto) => `shopping-${photo.id}`;
const photoArray = z.array(shoppingPhotoSchema);
const linkArray = z.array(shoppingAssociationSchema);
const buyerArray = z.array(z.number().int().positive()).min(1);
export function shoppingCurrencyDigits(currency: string) {
  try { return new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits; }
  catch { throw bad('Invalid currency'); }
}
export function shoppingPriceMinor(price: number | null, currency: string) {
  if (price === null) return null;
  const scaled = price * 10 ** shoppingCurrencyDigits(currency);
  const rounded = Math.round(scaled);
  if (!Number.isSafeInteger(rounded) || Math.abs(scaled - rounded) > 0.000001) {
    throw bad(`Price has too many decimal places for ${currency}`);
  }
  return rounded;
}

@Injectable()
export class ShoppingService implements OnApplicationBootstrap {
  constructor(
    @InjectRepository(ShoppingLists) private readonly repo: ShoppingListsRepository,
    private readonly uow: UnitOfWork,
    private readonly trips: TripAccessService,
    private readonly storage: StorageService,
    private readonly realtime: RealtimeService,
    private readonly references: StorageReclaimRegistryService,
    private readonly budget: BudgetService,
    private readonly permissions: PermissionsService,
    private readonly addons: AddonsService,
  ) {}

  onApplicationBootstrap() {
    const namedKeys = async (category: ServedCategory) => {
      if (category !== 'files') return new Set<string>();
      const rows = await this.repo.allPhotos();
      return new Set(rows.flatMap(row => photoArray.parse(JSON.parse(row.photos)).map(photoKey)));
    };
    this.references.register({
      id: 'shopping',
      claims: [{ category: 'files', prefix: '' }],
      namedKeys,
      namedKeysByCategory: async categories => new Map(await Promise.all(categories.map(async c => [c, await namedKeys(c)] as const))),
      referenced: async (category, keys) => {
        const named = await namedKeys(category);
        return new Set(keys.filter(key => named.has(key)));
      },
    });
  }

  verifyTripAccess(tripId: number, userId: number) { return this.trips.findAccessible(tripId, userId); }
  broadcast(tripId: number, socketId?: string) {
    this.realtime.broadcast(String(tripId), 'shopping:changed', {}, socketId);
  }
  async targets(tripId: number): Promise<ShoppingTarget[]> {
    return (await this.repo.places(tripId)).map(place => ({ place_id: place.id, name: place.name }));
  }
  private item(row: Awaited<ReturnType<ShoppingListsRepository['itemInTrip']>>): ShoppingItem {
    if (!row) throw missing();
    return {
      id: row.id, list_id: row.list_id, name: row.name, category: row.category as ShoppingItem['category'], description: row.description,
      budget_item_id: row.budget_item_id ?? null,
      quantity: row.quantity, purchased: !!row.purchased,
      expected_price: row.expected_price_minor === null ? null : Number(row.expected_price_minor) / 10 ** shoppingCurrencyDigits(row.currency),
      photos: photoArray.parse(JSON.parse(row.photos)),
      associations: linkArray.parse(JSON.parse(row.associations)),
      buyer_ids: buyerArray.parse(JSON.parse(row.buyer_ids)),
    };
  }
  /** Internal currency records the price scale; users only choose the trip currency. */
  private async syncTripCurrency(tripId: number) {
    const currency = await this.repo.tripCurrency(tripId);
    const scale = 10 ** shoppingCurrencyDigits(currency);
    const lists = (await this.repo.lists(tripId)).filter(list => list.currency !== currency);
    if (lists.length) {
      const rows = await this.repo.items(tripId);
      for (const list of lists) {
        const previousScale = 10 ** shoppingCurrencyDigits(list.currency);
        for (const row of rows.filter(item => item.list_id === list.id && item.expected_price_minor !== null)) {
          await this.repo.updateItem(row.id, {
            expected_price_minor: Math.round(Number(row.expected_price_minor) / previousScale * scale),
          });
        }
        await this.repo.updateList(tripId, list.id, { currency });
      }
    }
    return currency;
  }
  async state(tripId: number) {
    return this.uow.transactional(async () => {
      await this.syncTripCurrency(tripId);
      const [lists, rows, targets] = await Promise.all([this.repo.lists(tripId), this.repo.items(tripId), this.targets(tripId)]);
      const items = rows.map(row => this.item(row));
      const buyers = await this.repo.buyers(tripId, items.flatMap(item => item.buyer_ids));
      // Place links survive schedule changes; only deleted places lose their link.
      const placeIds = new Set(targets.map(target => target.place_id));
      for (const item of items) {
        const current = [...new Set(item.associations.map(link => link.place_id))]
          .filter(id => placeIds.has(id)).map(place_id => ({ place_id }));
        if (JSON.stringify(current) !== JSON.stringify(item.associations)) {
          item.associations = current;
          await this.repo.updateItem(item.id, { associations: JSON.stringify(current) });
        }
      }
      return { lists, items, targets, buyers };
    });
  }
  async saveList(tripId: number, id: number | null, data: ShoppingListWrite) {
    return this.uow.transactional(async () => {
      const currency = await this.syncTripCurrency(tripId);
      const row = { name: data.name, description: data.description, currency };
      if (id !== null) {
        const old = await this.repo.listInTrip(tripId, id);
        if (!old) throw missing();
        await this.repo.updateList(tripId, id, row);
      } else {
        if ((await this.repo.lists(tripId)).length >= 50) throw bad('A trip can have at most 50 shopping lists');
        id = await this.repo.insertList({ trip_id: tripId, ...row });
      }
      return (await this.repo.listInTrip(tripId, id))!;
    });
  }
  async saveItem(tripId: number, listId: number, id: number | null, patch: ShoppingItemPatch | ShoppingItemWrite) {
    return this.uow.transactional(async () => {
      await this.syncTripCurrency(tripId);
      const list = await this.repo.listInTrip(tripId, listId);
      if (!list) throw missing();
      const oldRow = id === null ? undefined : await this.repo.itemInTrip(tripId, id);
      if (id !== null && (!oldRow || oldRow.list_id !== listId)) throw missing();
      const old = oldRow ? this.item(oldRow) : undefined;
      const data: ShoppingItemWrite = {
        name: '', category: 'other', description: '', quantity: 1, expected_price: null, purchased: false, associations: [], buyer_ids: [],
        ...old, ...patch,
      };
      if (!data.name) throw bad('Item name is required');
      const roster = await this.repo.buyers(tripId);
      const currentIds = new Set(roster.map(buyer => buyer.id));
      const buyerIds = [...new Set(data.buyer_ids)];
      if (!buyerIds.length) throw bad('Select at least one buyer from this trip');
      for (const buyerId of buyerIds) {
        if (!currentIds.has(buyerId) && !old?.buyer_ids.includes(buyerId)) {
          throw bad('Buyer does not belong to this trip');
        }
      }
      const targets = await this.targets(tripId);
      const links = new Map<number, ShoppingItemWrite['associations'][number]>();
      for (const link of data.associations) {
        // An existing stale reference can be removed by editing; a new unknown one is rejected.
        const target = targets.find(t => t.place_id === link.place_id);
        if (!target) {
          if (old?.associations.some(t => t.place_id === link.place_id)) continue;
          throw bad('Association does not belong to this trip');
        }
        links.set(target.place_id, { place_id: target.place_id });
      }
      const row = {
        name: data.name, category: data.category, description: data.description, quantity: data.quantity,
        expected_price_minor: shoppingPriceMinor(data.expected_price, list.currency),
        purchased: data.purchased ? 1 : 0, associations: JSON.stringify([...links.values()]),
        buyer_ids: JSON.stringify(buyerIds),
      };
      if (id === null) {
        if ((await this.repo.items(tripId)).filter(i => i.list_id === listId).length >= 300) throw bad('A list can have at most 300 items');
        id = await this.repo.insertItem({ list_id: listId, ...row });
      } else {
        await this.repo.updateItem(id, row);
      }
      return this.item(await this.repo.itemInTrip(tripId, id));
    });
  }
  async patchItem(tripId: number, id: number, patch: ShoppingItemPatch) {
    const row = await this.repo.itemInTrip(tripId, id);
    if (!row) throw missing();
    return this.saveItem(tripId, row.list_id, id, patch);
  }
  private async budgetGate(tripId: number, writer: TripWriter) {
    if (!(await this.addons.isEnabledForTrip(tripId, ADDON_IDS.BUDGET))) throw bad('Costs addon is disabled');
    await requireTripWrite({ access: this.trips, permissions: this.permissions }, 'budget_edit', tripId, writer);
  }
  async createExpense(tripId: number, id: number, data: ShoppingExpenseWrite, writer: TripWriter) {
    await this.budgetGate(tripId, writer);
    const currency = await this.repo.tripCurrency(tripId);
    const expense = { category: data.category ?? 'shopping', name: data.name, total_price: data.total_price, currency,
      expense_date: data.expense_date, member_ids: [...new Set(data.member_ids)], payers: data.payers,
      members: data.members, note: data.note, ticket_json: data.ticket_json, receipt_file_ids: data.receipt_file_ids };
    shoppingPriceMinor(data.total_price, currency);
    // Fetch FX before the SQLite write lock; expense + links commit together.
    await this.budget.freezeForeignRate(tripId, expense);
    const item = await this.uow.transactional(async () => {
      await this.syncTripCurrency(tripId);
      const row = await this.repo.itemInTrip(tripId, id);
      if (!row) throw missing();
      if (row.budget_item_id) throw bad('This item is already linked to an expense');
      const item = await this.budget.createBudgetItem(tripId, expense);
      await this.repo.updateItem(id, { budget_item_id: item.id });
      return item;
    });
    writer.events.emit('budget:created', { item });
    this.broadcast(tripId);
    return { budget_item_id: item.id };
  }
  async linkExpense(tripId: number, id: number, expenseId: number | null, writer: TripWriter) {
    await this.budgetGate(tripId, writer);
    await this.uow.transactional(async () => {
      const row = await this.repo.itemInTrip(tripId, id);
      if (!row) throw missing();
      if (expenseId !== null) {
        if (row.budget_item_id && row.budget_item_id !== expenseId) throw bad('Unlink the current expense first');
        const expense = await this.budget.getBudgetItem(expenseId, tripId);
        if (!expense) throw missing();
        if (expense.place_id || expense.reservation_id || (await this.repo.linkedItems(expenseId)).some(item => item.id !== id)) {
          throw bad('This expense is already linked to another record');
        }
      }
      await this.repo.updateItem(id, { budget_item_id: expenseId });
    });
    this.broadcast(tripId);
    return this.item(await this.repo.itemInTrip(tripId, id));
  }
  async reopen(tripId: number, id: number, deleteExpense: boolean, writer: TripWriter) {
    if (deleteExpense) await this.budgetGate(tripId, writer);
    const deleted = await this.uow.transactional(async () => {
      const row = await this.repo.itemInTrip(tripId, id);
      if (!row) throw missing();
      let deleted: number | null = null;
      if (deleteExpense && row.budget_item_id) {
        if ((await this.repo.linkedItems(row.budget_item_id)).length > 1) throw bad('This expense also includes other shopping items. Keep it and edit it in Costs.');
        const expense = await this.budget.getBudgetItem(row.budget_item_id, tripId);
        if (!expense || expense.place_id || expense.reservation_id) throw bad('Edit this expense in Costs');
        if (await this.budget.remove(row.budget_item_id, String(tripId))) deleted = row.budget_item_id;
      }
      await this.repo.updateItem(id, { purchased: 0 });
      return deleted;
    });
    if (deleted) writer.events.emit('budget:deleted', { itemId: deleted });
    this.broadcast(tripId);
    return this.item(await this.repo.itemInTrip(tripId, id));
  }
  async removeItem(tripId: number, id: number) {
    const photos = await this.uow.transactional(async () => {
      const row = await this.repo.itemInTrip(tripId, id);
      if (!row) throw missing();
      const photos = this.item(row).photos;
      await this.repo.deleteItem(id);
      return photos;
    });
    await Promise.all(photos.map(p => this.storage.delete('files', photoKey(p))));
  }
  async removeList(tripId: number, id: number) {
    const photos = await this.uow.transactional(async () => {
      if (!(await this.repo.listInTrip(tripId, id))) throw missing();
      const photos = (await this.repo.items(tripId)).filter(i => i.list_id === id).flatMap(i => this.item(i).photos);
      await this.repo.deleteList(tripId, id);
      return photos;
    });
    await Promise.all(photos.map(p => this.storage.delete('files', photoKey(p))));
  }
  async addPhoto(tripId: number, id: number, file: Express.Multer.File) {
    if (!file || file.size > 10 * 1024 * 1024) throw bad('Choose an image of at most 10 MiB');
    const b = file.buffer;
    const mime = b.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10])) ? 'image/png'
      : b[0] === 255 && b[1] === 216 && b[2] === 255 ? 'image/jpeg'
      : b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP' ? 'image/webp' : null;
    if (!mime) throw bad('Choose a JPEG, PNG or WebP image');
    if (!(await this.repo.itemInTrip(tripId, id))) throw missing();
    const photo = { id: randomUUID(), mime };
    await this.storage.put('files', photoKey(photo), Readable.from([b]), { contentType: mime });
    try {
      return await this.uow.transactional(async () => {
        const item = this.item(await this.repo.itemInTrip(tripId, id));
        if (item.photos.length >= 10) throw bad('An item can have at most 10 photos');
        await this.repo.updateItem(id, { photos: JSON.stringify([...item.photos, photo]) });
        return this.item(await this.repo.itemInTrip(tripId, id));
      });
    } catch (error) {
      await this.storage.delete('files', photoKey(photo));
      throw error;
    }
  }
  async removePhoto(tripId: number, id: number, photoId: string) {
    const result = await this.uow.transactional(async () => {
      const item = this.item(await this.repo.itemInTrip(tripId, id));
      const photo = item.photos.find(p => p.id === photoId);
      if (!photo) throw missing();
      await this.repo.updateItem(id, { photos: JSON.stringify(item.photos.filter(p => p.id !== photoId)) });
      return { photo, item: this.item(await this.repo.itemInTrip(tripId, id)) };
    });
    await this.storage.delete('files', photoKey(result.photo));
    return result.item;
  }
  async photo(tripId: number, id: number, photoId: string) {
    const photo = this.item(await this.repo.itemInTrip(tripId, id)).photos.find(p => p.id === photoId);
    if (!photo) throw missing();
    return { key: photoKey(photo), mime: photo.mime };
  }
}
