import type { GuidesState, ShoppingItem, ShoppingList, ShoppingState, TripGuide } from '@trek/shared';
import type { Table } from 'dexie';
import { offlineDb, type QueuedMutation } from './offlineDb';
import { waitingOf } from './waitingWrites';

export type CustomChange =
  | { kind: 'list'; id: number; patch?: Partial<ShoppingList>; remove?: boolean }
  | {
      kind: 'item';
      id: number;
      patch?: Partial<ShoppingItem>;
      remove?: boolean;
      addPhoto?: ShoppingItem['photos'][number];
      removePhoto?: string;
      expenseId?: number;
      budget?: import('../types').BudgetItem;
      budgetDeleteId?: number;
    }
  | { kind: 'guide'; id: number; patch?: Partial<TripGuide>; remove?: boolean };

export const EMPTY_SHOPPING: ShoppingState = { lists: [], items: [], targets: [], buyers: [] };
export const EMPTY_GUIDES: GuidesState = { guides: [], targets: [] };
export interface CustomSnapshot<T> {
  tripId: number;
  state: T;
  aliases?: Record<string, number>;
  photoAliases?: Record<string, string>;
}

function update<T extends { id: number }>(
  rows: T[],
  change: { id: number; patch?: Partial<T>; remove?: boolean },
  requiredField: keyof T
): T[] {
  if (change.remove) return rows.filter((row) => row.id !== change.id);
  if (!change.patch) return rows;
  if (!rows.some((row) => row.id === change.id)) {
    // An update cannot recreate an evicted entity from a partial patch.
    if (!(requiredField in change.patch)) return rows;
    return [...rows, { ...change.patch, id: change.id } as T];
  }
  return rows.map((row) => (row.id === change.id ? { ...row, ...change.patch } : row));
}

export function overlayShopping(state: ShoppingState, mutations: QueuedMutation[]): ShoppingState {
  return waitingOf(mutations).reduce((current, m) => {
    const c = m.custom;
    if (c?.kind === 'list')
      return {
        ...current,
        lists: update(current.lists, c, 'currency'),
        items: c.remove ? current.items.filter((item) => item.list_id !== c.id) : current.items,
      };
    if (c?.kind !== 'item') return current;
    const items = update(current.items, c, 'photos').map((item) => {
      if (item.id !== c.id) return item;
      const photos = c.addPhoto ? [...item.photos.filter((p) => p.id !== c.addPhoto?.id), c.addPhoto] : item.photos;
      return { ...item, photos: c.removePhoto ? photos.filter((p) => p.id !== c.removePhoto) : photos };
    });
    return { ...current, items };
  }, state);
}

export function overlayGuides(state: GuidesState, mutations: QueuedMutation[]): GuidesState {
  return waitingOf(mutations).reduce(
    (current, m) =>
      m.custom?.kind === 'guide' ? { ...current, guides: update(current.guides, m.custom, 'photos') } : current,
    state
  );
}

/** Only named reference fields are rewritten; prices, quantities and text stay intact. */
export function remapCustomValue<T>(value: T, ids: Map<number, number>, photos?: Map<string, string>): T;
export function remapCustomValue(
  value: unknown,
  ids: Map<number, number>,
  photos = new Map<string, string>()
): unknown {
  if (Array.isArray(value)) return value.map((v) => remapCustomValue(v, ids, photos));
  if (!value || typeof value !== 'object' || value instanceof Blob) return value;
  const result: Record<string, unknown> = {};
  const scalarIds = new Set([
    'id',
    'list_id',
    'place_id',
    'reservation_id',
    'accommodation_id',
    'budget_item_id',
    'expenseId',
    'budgetDeleteId',
  ]);
  for (const [key, v] of Object.entries(value)) {
    if (scalarIds.has(key) && typeof v === 'number') result[key] = ids.get(v) ?? v;
    else if (['place_ids', 'orderedIds'].includes(key) && Array.isArray(v))
      result[key] = v.map((id) => ids.get(id) ?? id);
    else if (['photo_ids'].includes(key) && Array.isArray(v)) result[key] = v.map((id) => photos.get(id) ?? id);
    else if (['id', 'cover_photo_id', 'removePhoto'].includes(key) && typeof v === 'string')
      result[key] = photos.get(v) ?? v;
    else result[key] = remapCustomValue(v, ids, photos);
  }
  return result;
}

async function remapSnapshot<T>(
  table: Table<CustomSnapshot<T>, number>,
  tripId: number,
  ids: Map<number, number>,
  photos: Map<string, string>
): Promise<void> {
  const row = await table.get(tripId);
  if (!row) return;
  await table.put({
    ...row,
    state: remapCustomValue(row.state, ids, photos),
    aliases: { ...row.aliases, ...Object.fromEntries(ids) },
    photoAliases: { ...row.photoAliases, ...Object.fromEntries(photos) },
  });
}

/** Also used when core places or expenses acquire their real IDs. */
export async function remapCustomReferences(
  tripId: number,
  ids: Map<number, number>,
  photos = new Map<string, string>()
): Promise<void> {
  const db = offlineDb;
  await db.transaction('rw', db.shoppingStates, db.guidesStates, db.mutationQueue, async () => {
    await remapSnapshot(db.shoppingStates, tripId, ids, photos);
    await remapSnapshot(db.guidesStates, tripId, ids, photos);
    await db.mutationQueue
      .where('tripId')
      .equals(tripId)
      .modify((m) => {
        if (!m.custom) return;
        m.body = remapCustomValue(m.body, ids, photos);
        m.custom = remapCustomValue(m.custom, ids, photos) as CustomChange;
        if (m.customIds) {
          for (const [key, id] of Object.entries(m.customIds)) {
            const real = ids.get(id);
            if (real !== undefined) {
              m.customIds[key] = real;
              m.url = m.url.replace(`{${key}}`, String(real));
            }
          }
        }
        for (const [temp, real] of photos) m.url = m.url.replace(encodeURIComponent(temp), encodeURIComponent(real));
        m.attachments = m.attachments?.map((file) => ({ ...file, name: photos.get(file.name) ?? file.name }));
      });
  });
}

export async function cachedCustom(tripId: number): Promise<{ shopping: ShoppingState; guides: GuidesState }> {
  const db = offlineDb;
  const [shopping, guides, queue] = await Promise.all([
    db.shoppingStates.get(tripId),
    db.guidesStates.get(tripId),
    db.mutationQueue.where('tripId').equals(tripId).sortBy('createdAt'),
  ]);
  return {
    shopping: overlayShopping(shopping?.state ?? EMPTY_SHOPPING, queue),
    guides: overlayGuides(guides?.state ?? EMPTY_GUIDES, queue),
  };
}
