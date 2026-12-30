import type {
  ShoppingExpenseWrite,
  ShoppingItem,
  ShoppingItemPatch,
  ShoppingItemWrite,
  ShoppingList,
  ShoppingListWrite,
} from '@trek/shared';
import { offlineDb } from '../db/offlineDb';
import { generateUUID, nextTempId } from '../sync/mutationQueue';
import type { BudgetItem } from '../types';
import { blobBytes } from '../utils/blobBytes';
import { cachedCustom, isEffectivelyOffline, readCustom, writeCustom } from './customTripRepo';

const path = (tripId: number) => `/trips/${tripId}/shopping`;
async function itemAt(tripId: number, id: number) {
  const state = (await cachedCustom(tripId)).shopping;
  const aliases = (await offlineDb.shoppingStates.get(tripId))?.aliases;
  const real = aliases?.[id] ?? id;
  const item = state.items.find((i) => i.id === real);
  if (!item) throw new Error('Shopping item is not available on this device');
  return { state, item };
}

export const shoppingRepo = {
  read: (tripId: number) => readCustom(tripId, 'shopping'),
  async saveList(tripId: number, id: number | null, data: ShoppingListWrite): Promise<ShoppingList> {
    const local = {
      ...data,
      id: id ?? nextTempId(),
      trip_id: tripId,
      currency: (await offlineDb.trips.get(tripId))?.currency || 'EUR',
    };
    const result = await writeCustom(
      tripId,
      id === null ? `${path(tripId)}/lists` : `${path(tripId)}/lists/{list}`,
      id === null ? 'POST' : 'PUT',
      data,
      { custom: { kind: 'list', id: local.id, patch: local }, customIds: id === null ? {} : { list: id } }
    );
    return (result as { list?: ShoppingList } | undefined)?.list ?? local;
  },
  async saveItem(
    tripId: number,
    listId: number,
    id: number | null,
    data: ShoppingItemWrite | ShoppingItemPatch
  ): Promise<ShoppingItem> {
    const before =
      id === null
        ? undefined
        : (
            await itemAt(tripId, id).catch((err) => {
              if (isEffectivelyOffline()) throw err;
              return { item: undefined };
            })
          ).item;
    const local: ShoppingItem = {
      name: '',
      category: 'other',
      description: '',
      quantity: 1,
      expected_price: null,
      purchased: false,
      photos: [],
      budget_item_id: null,
      associations: [],
      buyer_ids: [],
      ...before,
      ...data,
      id: before?.id ?? id ?? nextTempId(),
      list_id: before?.list_id ?? listId,
    };
    const result = await writeCustom(
      tripId,
      id === null ? `${path(tripId)}/lists/{list}/items` : `${path(tripId)}/items/{item}`,
      id === null ? 'POST' : 'PUT',
      data,
      {
        custom: { kind: 'item', id: local.id, patch: id === null ? local : data },
        customIds: id === null ? { list: listId } : { item: local.id },
      }
    );
    return (result as { item?: ShoppingItem } | undefined)?.item ?? local;
  },
  removeList: (tripId: number, id: number) =>
    writeCustom(tripId, `${path(tripId)}/lists/{list}`, 'DELETE', undefined, {
      custom: { kind: 'list', id, remove: true },
      customIds: { list: id },
    }),
  removeItem: (tripId: number, id: number) =>
    writeCustom(tripId, `${path(tripId)}/items/{item}`, 'DELETE', undefined, {
      custom: { kind: 'item', id, remove: true },
      customIds: { item: id },
    }),
  async linkExpense(tripId: number, id: number, budget_item_id: number | null) {
    const { item } = await itemAt(tripId, id);
    const patch = { budget_item_id };
    const result = await writeCustom(tripId, `${path(tripId)}/items/{item}/expense`, 'PUT', patch, {
      custom: { kind: 'item', id: item.id, patch },
      customIds: { item: item.id },
    });
    return (result as { item?: ShoppingItem } | undefined)?.item ?? { ...item, ...patch };
  },
  async createExpense(tripId: number, id: number, data: ShoppingExpenseWrite): Promise<{ budget_item_id: number }> {
    const { item } = await itemAt(tripId, id);
    if (!item.purchased || item.budget_item_id)
      throw new Error('Purchase the item and unlink any existing expense first');
    const expenseId = nextTempId();
    const currency = (await offlineDb.trips.get(tripId))?.currency || 'EUR';
    const people = new Map(
      (await offlineDb.tripMembers.where('tripId').equals(tripId).toArray()).map((m) => [m.id, m.username])
    );
    const budget = {
      id: expenseId,
      trip_id: tripId,
      category: data.category ?? 'shopping',
      name: data.name,
      total_price: data.total_price,
      currency,
      expense_date: data.expense_date,
      sort_order: Number.MAX_SAFE_INTEGER,
      persons: null,
      receipts: [],
      note: data.note,
      ticket_json: data.ticket_json,
      payers: data.payers.map((p) => ({ ...p, budget_item_id: expenseId, username: people.get(p.user_id) ?? '' })),
      members: (data.members ?? data.member_ids.map((user_id) => ({ user_id, amount: null }))).map((m) => ({
        ...m,
        budget_item_id: expenseId,
        paid: 0,
        username: people.get(m.user_id) ?? '',
      })),
    } as BudgetItem;
    const result = await writeCustom(tripId, `${path(tripId)}/items/{item}/expense`, 'POST', data, {
      custom: { kind: 'item', id: item.id, patch: { budget_item_id: expenseId }, expenseId, budget },
      customIds: { item: item.id },
    });
    if (result) return result as { budget_item_id: number };
    return { budget_item_id: expenseId };
  },
  async reopen(tripId: number, id: number, deleteExpense: boolean) {
    const { item, state } = await itemAt(tripId, id);
    if (deleteExpense && item.budget_item_id) {
      const expense = await offlineDb.budgetItems.get(item.budget_item_id);
      if (
        state.items.filter((i) => i.budget_item_id === item.budget_item_id).length > 1 ||
        !expense ||
        expense.place_id ||
        expense.reservation_id
      ) {
        throw new Error('Keep this shared expense and edit it in Costs');
      }
    }
    const result = await writeCustom(
      tripId,
      `${path(tripId)}/items/{item}/reopen`,
      'POST',
      { delete_expense: deleteExpense },
      {
        custom: {
          kind: 'item',
          id: item.id,
          patch: { purchased: false, budget_item_id: null },
          ...(deleteExpense && item.budget_item_id ? { budgetDeleteId: item.budget_item_id } : {}),
        },
        customIds: { item: item.id },
      }
    );
    if (result && deleteExpense && item.budget_item_id) await offlineDb.budgetItems.delete(item.budget_item_id);
    return result ?? { item: { ...item, purchased: false, budget_item_id: null } };
  },
  async uploadPhoto(tripId: number, id: number, file: File) {
    const { item } = await itemAt(tripId, id);
    if (
      !file.size ||
      file.size > 10 * 1024 * 1024 ||
      !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) ||
      item.photos.length >= 10
    )
      throw new Error('Choose a JPEG, PNG or WebP image of at most 10 MiB (10 photos maximum)');
    const photo = { id: generateUUID(), mime: file.type };
    const result = await writeCustom(tripId, `${path(tripId)}/items/{item}/photos`, 'POST', undefined, {
      custom: { kind: 'item', id: item.id, addPhoto: photo },
      customIds: { item: item.id },
      attachments: [
        { field: 'file', name: file.name, data: await blobBytes(file), mime: file.type, photoId: photo.id },
      ],
    });
    return (result as { item?: ShoppingItem } | undefined)?.item ?? { ...item, photos: [...item.photos, photo] };
  },
  async removePhoto(tripId: number, id: number, photoId: string) {
    const { item } = await itemAt(tripId, id);
    const result = await writeCustom(
      tripId,
      `${path(tripId)}/items/{item}/photos/${encodeURIComponent(photoId)}`,
      'DELETE',
      undefined,
      { custom: { kind: 'item', id: item.id, removePhoto: photoId }, customIds: { item: item.id } }
    );
    return (
      (result as { item?: ShoppingItem } | undefined)?.item ?? {
        ...item,
        photos: item.photos.filter((p) => p.id !== photoId),
      }
    );
  },
};
