import type { ShoppingItem, ShoppingList, TripGuide } from '@trek/shared';
import { EMPTY_GUIDES, EMPTY_SHOPPING, overlayGuides, overlayShopping, remapCustomReferences } from './customTripCache';
import { offlineDb, type QueuedMutation } from './offlineDb';

type CustomAnswer = { item?: ShoppingItem; list?: ShoppingList; guide?: TripGuide; budget_item_id?: number };

async function learnedReferences(m: QueuedMutation, answer: CustomAnswer) {
  const c = m.custom;
  const ids = new Map<number, number>();
  const photos = new Map<string, string>();
  if (!c) return { ids, photos };
  const entity = c.kind === 'guide' ? answer.guide : c.kind === 'list' ? answer.list : answer.item;
  if (entity && c.id < 0 && c.id !== entity.id) ids.set(c.id, entity.id);
  if (c.kind === 'item' && c.expenseId && answer.budget_item_id) ids.set(c.expenseId, answer.budget_item_id);
  if (c.kind === 'guide' && answer.guide) {
    const requested = (m.body as { photo_ids?: string[] } | undefined)?.photo_ids;
    requested?.forEach((id, index) => {
      const saved = answer.guide?.photos[index];
      if (saved && id !== saved.id) photos.set(id, saved.id);
    });
  }
  if (c.kind === 'item' && c.addPhoto && answer.item) {
    const before = await offlineDb.shoppingStates.get(m.tripId);
    const known = new Set(before?.state.items.find((i) => i.id === c.id)?.photos.map((p) => p.id));
    const saved = answer.item.photos.find((p) => !known.has(p.id));
    if (saved) photos.set(c.addPhoto.id, saved.id);
  }
  return { ids, photos };
}

async function commitSnapshot(m: QueuedMutation, answer: CustomAnswer) {
  const c = m.custom;
  if (!c) return;
  const current = (await offlineDb.mutationQueue.get(m.id)) ?? m;
  const change = current.custom ?? c;
  if (change.kind === 'guide') {
    const row = (await offlineDb.guidesStates.get(m.tripId)) ?? { tripId: m.tripId, state: EMPTY_GUIDES };
    const canonical = answer.guide ? { ...change, patch: answer.guide } : change;
    await offlineDb.guidesStates.put({
      ...row,
      state: overlayGuides(row.state, [{ ...current, status: 'pending', custom: canonical }]),
    });
  } else {
    const row = (await offlineDb.shoppingStates.get(m.tripId)) ?? { tripId: m.tripId, state: EMPTY_SHOPPING };
    const patch =
      answer.list ?? answer.item ?? (answer.budget_item_id ? { budget_item_id: answer.budget_item_id } : change.patch);
    const canonical = { ...change, patch, addPhoto: undefined, removePhoto: undefined } as typeof change;
    await offlineDb.shoppingStates.put({
      ...row,
      state: overlayShopping(row.state, [{ ...current, status: 'pending', custom: canonical }]),
    });
  }
}

async function commitExpense(m: QueuedMutation, answer: CustomAnswer) {
  const c = m.custom;
  if (c?.kind !== 'item') return;
  const realExpenseId = answer.budget_item_id;
  if (c.expenseId && realExpenseId) {
    const local = (await offlineDb.budgetItems.get(c.expenseId)) ?? c.budget;
    await offlineDb.budgetItems.delete(c.expenseId);
    if (local)
      await offlineDb.budgetItems.put({
        ...local,
        id: realExpenseId,
        members: local.members?.map((member) => ({ ...member, budget_item_id: realExpenseId })),
        payers: local.payers?.map((payer) => ({ ...payer, budget_item_id: realExpenseId })),
      });
  }
  if (c.budgetDeleteId) await offlineDb.budgetItems.delete(c.budgetDeleteId);
}

/** Commit just this accepted delta; later waiting deltas are applied at read time. */
export async function reconcileCustomWrite(m: QueuedMutation, data: unknown): Promise<void> {
  const c = m.custom;
  if (!c) return;
  const answer = (data ?? {}) as CustomAnswer;
  const { ids, photos } = await learnedReferences(m, answer);
  if (ids.size || photos.size) await remapCustomReferences(m.tripId, ids, photos);
  await commitSnapshot(m, answer);
  await commitExpense(m, answer);
  // Keep uploaded bytes available under their canonical URL after dropping the queue row.
  for (const file of m.attachments ?? []) {
    const id = ids.get(c.id) ?? c.id;
    const photo = photos.get(file.photoId) ?? file.photoId;
    const path =
      c.kind === 'guide'
        ? `/trips/${m.tripId}/guides/${id}/photos/${photo}`
        : `/trips/${m.tripId}/shopping/items/${id}/photos/${photo}`;
    await offlineDb.blobCache.put({
      url: path,
      tripId: m.tripId,
      blob: new Blob([file.data], { type: file.mime }),
      data: file.data,
      bytes: file.data.byteLength,
      mime: file.mime,
      cachedAt: Date.now(),
    });
  }
}
