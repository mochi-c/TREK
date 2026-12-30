import type { GuidesState, ShoppingState } from '@trek/shared';
import { customTripApi } from '../api/customTrip';
import {
  cachedCustom,
  type CustomChange,
  EMPTY_GUIDES,
  EMPTY_SHOPPING,
  overlayGuides,
  overlayShopping,
  remapCustomValue,
} from '../db/customTripCache';
import { currentOfflineDb, offlineDb, type QueuedMutation } from '../db/offlineDb';
import { reconcileCustomWrite } from '../db/reconcileCustomWrite';
import { trackAccountRequest } from '../sync/authGate';
import { generateUUID, mutationQueue } from '../sync/mutationQueue';
import { isEffectivelyOffline } from '../sync/networkMode';
import { isNetworkError, onlineThenCache } from './withOfflineFallback';

export async function readCustom(tripId: number, domain: 'shopping'): Promise<import('@trek/shared').ShoppingState>;
export async function readCustom(tripId: number, domain: 'guides'): Promise<import('@trek/shared').GuidesState>;
export async function readCustom(tripId: number, domain: 'shopping' | 'guides') {
  const db = currentOfflineDb();
  const table = domain === 'shopping' ? db.shoppingStates : db.guidesStates;
  const isCurrent = trackAccountRequest();
  const data = await onlineThenCache(
    async () => {
      const state = await customTripApi.read<ShoppingState | GuidesState>(tripId, domain);
      if (!isCurrent() || offlineDb.name !== db.name) throw new Error('Account changed');
      const previous = await table.get(tripId);
      // A successful online read remains usable if optional device caching is unavailable.
      const remember =
        domain === 'shopping'
          ? db.shoppingStates.put({ ...previous, tripId, state: state as ShoppingState })
          : db.guidesStates.put({ ...previous, tripId, state: state as GuidesState });
      await remember.catch(() => {
        /* Online reads remain available even when optional device caching fails. */
        return false;
      });
      return state;
    },
    async () => {
      const row = await table.get(tripId);
      if (
        !row &&
        !(await db.mutationQueue
          .where('tripId')
          .equals(tripId)
          .filter((m) => m.resource === domain && (m.custom?.id ?? 0) < 0 && !!m.custom?.patch)
          .first())
      ) {
        throw new Error('This trip has not been downloaded for offline use');
      }
      return row?.state;
    }
  );
  if (!isCurrent() || offlineDb.name !== db.name) throw new Error('Account changed');
  const queue = await db.mutationQueue.where('tripId').equals(tripId).sortBy('createdAt');
  return domain === 'shopping'
    ? overlayShopping((data ?? EMPTY_SHOPPING) as import('@trek/shared').ShoppingState, queue)
    : overlayGuides((data ?? EMPTY_GUIDES) as import('@trek/shared').GuidesState, queue);
}

export async function customAliases(tripId: number, domain: 'shopping' | 'guides') {
  const table = domain === 'shopping' ? offlineDb.shoppingStates : offlineDb.guidesStates;
  const row = await table.get(tripId);
  return {
    ids: new Map(Object.entries(row?.aliases ?? {}).map(([id, real]) => [Number(id), real])),
    photos: new Map(Object.entries(row?.photoAliases ?? {})),
  };
}

/** An online request and its offline fallback share one idempotency key. */
function hasUnresolvedReferences(body: unknown, ids: Record<string, number>): boolean {
  if (Object.values(ids).some((id) => id < 0)) return true;
  if ((JSON.stringify(body) ?? '').match(/"(?:place_id|budget_item_id)"\s*:\s*-/)) return true;
  return !!(
    body &&
    typeof body === 'object' &&
    'place_ids' in body &&
    (body as { place_ids: number[] }).place_ids.some((id) => id < 0)
  );
}

export async function writeCustom(
  tripId: number,
  url: string,
  method: QueuedMutation['method'],
  body: unknown,
  options: { custom: CustomChange; customIds?: Record<string, number>; attachments?: QueuedMutation['attachments'] }
): Promise<unknown> {
  let { custom } = options;
  const { customIds = {}, attachments } = options;
  const db = currentOfflineDb();
  const isCurrent = trackAccountRequest();
  const domain = custom.kind === 'guide' ? 'guides' : 'shopping';
  const aliases = await customAliases(tripId, domain);
  custom = remapCustomValue(custom, aliases.ids, aliases.photos) as CustomChange;
  body = remapCustomValue(body, aliases.ids, aliases.photos);
  for (const [key, id] of Object.entries(customIds)) {
    customIds[key] = aliases.ids.get(id) ?? id;
    if (customIds[key] > 0) url = url.replace(`{${key}}`, String(customIds[key]));
  }
  for (const [temp, real] of aliases.photos) url = url.replace(encodeURIComponent(temp), encodeURIComponent(real));
  const mutation: QueuedMutation = {
    id: generateUUID(),
    tripId,
    method,
    url,
    body,
    custom,
    customIds,
    attachments,
    resource: domain,
    entityId: tripId,
    status: 'pending',
    attempts: 0,
    createdAt: Date.now(),
    lastError: null,
  };
  if (!isCurrent() || offlineDb.name !== db.name) throw new Error('Account changed');
  if (!hasUnresolvedReferences(body, customIds) && !(await mutationQueue.mustQueue(domain, tripId))) {
    try {
      const result = await customTripApi.write(mutation);
      if (!isCurrent() || offlineDb.name !== db.name) throw new Error('Account changed');
      // Canonical reads can recover an online cache failure; queued bytes cannot.
      await reconcileCustomWrite(mutation, result).catch(() => {
        /* A canonical online read can recover optional caching. */
        return false;
      });
      return result;
    } catch (err) {
      if (!isNetworkError(err)) throw err;
    }
  }
  if (!isCurrent() || offlineDb.name !== db.name) throw new Error('Account changed');
  await db.transaction('rw', db.mutationQueue, db.budgetItems, async () => {
    if (!isCurrent() || offlineDb.name !== db.name) throw new Error('Account changed');
    await mutationQueue.enqueue(mutation);
    if (custom.kind === 'item' && custom.budget) await db.budgetItems.put(custom.budget);
  });
  mutationQueue.sendSoon();
  return undefined;
}

export { cachedCustom, isEffectivelyOffline };
