import type { ShoppingItem, ShoppingList, TripGuide } from '@trek/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import apiClient from '../../../src/api/client';
import { customTripApi } from '../../../src/api/customTrip';
import { cachedCustom, remapCustomReferences } from '../../../src/db/customTripCache';
import { clearTripData, enforceBlobBudget, offlineDb, reopenForUser } from '../../../src/db/offlineDb';
import { budgetRepo } from '../../../src/repo/budgetRepo';
import { guidesRepo } from '../../../src/repo/guidesRepo';
import { readPrivateTripPhoto } from '../../../src/repo/privateTripPhotoRepo';
import { shoppingRepo } from '../../../src/repo/shoppingRepo';
import { setAuthed, setSessionAccount } from '../../../src/sync/authGate';
import { cacheCustomTrip } from '../../../src/sync/customTripPrefetch';
import { mutationQueue } from '../../../src/sync/mutationQueue';
import { _resetNetworkMode, setForcedOffline } from '../../../src/sync/networkMode';

const tripId = 42;
const photoA = '11111111-1111-4111-8111-111111111111';
const photoB = '22222222-2222-4222-8222-222222222222';
const photoC = '33333333-3333-4333-8333-333333333333';
const itemBody = {
  name: 'Milk',
  category: 'supermarket' as const,
  description: 'Keep cold',
  quantity: 2,
  expected_price: 5.5,
  purchased: false,
  associations: [],
  buyer_ids: [1],
};
let list: ShoppingList;
let item: ShoppingItem;
let guide: TripGuide;
beforeEach(async () => {
  vi.restoreAllMocks();
  _resetNetworkMode();
  mutationQueue._resetFlushing();
  setAuthed(true);
  setSessionAccount(1);
  await reopenForUser(1);
  await Promise.all([
    offlineDb.shoppingStates.clear(),
    offlineDb.guidesStates.clear(),
    offlineDb.mutationQueue.clear(),
    offlineDb.blobCache.clear(),
    offlineDb.budgetItems.clear(),
  ]);
  list = { id: 1, trip_id: tripId, name: 'Groceries', description: '', currency: 'SGD' };
  item = { ...itemBody, id: 10, list_id: 1, photos: [], budget_item_id: null };
  guide = {
    id: 20,
    trip_id: tripId,
    title: 'Temple',
    content: '# Plan',
    source_url: '',
    place_ids: [5],
    photos: [],
    cover_photo_id: null,
    created_at: '',
    updated_at: '',
  };
  await offlineDb.trips.put({ id: tripId, title: 'Holiday', currency: 'SGD' } as never);
  await offlineDb.shoppingStates.put({ tripId, state: { lists: [list], items: [item], targets: [], buyers: [] } });
  await offlineDb.guidesStates.put({ tripId, state: { guides: [guide], targets: [] } });
  setForcedOffline(true);
});
afterEach(() => {
  setForcedOffline(false);
  setAuthed(false);
  vi.restoreAllMocks();
});

describe('custom offline writes and replay', () => {
  it('persists create-list → create-item → edit → purchase across reopening and remaps dependent URLs', async () => {
    const created = await shoppingRepo.saveList(tripId, null, { name: 'New', description: '' });
    const added = await shoppingRepo.saveItem(tripId, created.id, null, itemBody);
    await shoppingRepo.saveItem(tripId, created.id, added.id, { name: 'Oat milk' });
    await shoppingRepo.saveItem(tripId, created.id, added.id, { purchased: true });
    offlineDb.close();
    await offlineDb.open();
    expect((await shoppingRepo.read(tripId)).items.find((i) => i.id === added.id)).toMatchObject({
      name: 'Oat milk',
      quantity: 2,
      purchased: true,
    });
    const requests: string[] = [];
    vi.spyOn(apiClient, 'request').mockImplementation(async (config) => {
      expect(config.url).toBeTypeOf('string');
      requests.push(config.url ?? '');
      if (config.url?.endsWith('/lists')) return { data: { list: { ...created, id: 2 } } } as never;
      if (config.method === 'POST') return { data: { item: { ...added, id: 11, list_id: 2 } } } as never;
      Object.assign(added, config.data);
      return { data: { item: { ...added, id: 11, list_id: 2 } } } as never;
    });
    setForcedOffline(false);
    await mutationQueue.flush();
    expect(requests).toEqual([
      '/trips/42/shopping/lists',
      '/trips/42/shopping/lists/2/items',
      '/trips/42/shopping/items/11',
      '/trips/42/shopping/items/11',
    ]);
    expect(await offlineDb.mutationQueue.count()).toBe(0);
    expect((await cachedCustom(tripId)).shopping.items.find((i) => i.id === 11)).toMatchObject({
      name: 'Oat milk',
      purchased: true,
    });
    // A modal that still holds the temporary ID can keep editing after reconnect.
    setForcedOffline(true);
    await shoppingRepo.saveItem(tripId, created.id, added.id, { quantity: 3 });
    expect((await cachedCustom(tripId)).shopping.items.find((i) => i.id === 11)?.quantity).toBe(3);
  });
  it('lays pending edits over an older server snapshot, leaving collaborator changes visible', async () => {
    await shoppingRepo.saveItem(tripId, 1, 10, { purchased: true });
    setForcedOffline(false);
    vi.spyOn(customTripApi, 'read').mockResolvedValue({
      lists: [list],
      items: [{ ...item, description: 'Collaborator' }],
      targets: [],
      buyers: [],
    });
    expect((await shoppingRepo.read(tripId)).items[0]).toMatchObject({
      purchased: true,
      description: 'Collaborator',
      quantity: 2,
    });
  });
  it('deletes items and whole lists offline without resurrection on reload', async () => {
    await shoppingRepo.removeItem(tripId, 10);
    expect((await shoppingRepo.read(tripId)).items).toEqual([]);
    await shoppingRepo.removeList(tripId, 1);
    offlineDb.close();
    await offlineDb.open();
    expect((await shoppingRepo.read(tripId)).lists).toEqual([]);
  });
  it('creates an expense and can reopen/delete it offline before the entire chain syncs', async () => {
    await shoppingRepo.saveItem(tripId, 1, 10, { purchased: true });
    const expense = await shoppingRepo.createExpense(tripId, 10, {
      name: 'Milk',
      total_price: 11,
      expense_date: null,
      member_ids: [1],
      payers: [],
    });
    expect((await budgetRepo.list(tripId)).items[0]).toMatchObject({
      id: expense.budget_item_id,
      currency: 'SGD',
      total_price: 11,
    });
    await shoppingRepo.reopen(tripId, 10, true);
    expect((await budgetRepo.list(tripId)).items).toEqual([]);
    expect((await shoppingRepo.read(tripId)).items[0]).toMatchObject({ purchased: false, budget_item_id: null });
    vi.spyOn(apiClient, 'request').mockImplementation(async (config) => {
      if (config.url?.endsWith('/expense')) return { data: { budget_item_id: 99 } } as never;
      if (config.url?.endsWith('/reopen'))
        return { data: { item: { ...item, purchased: false, budget_item_id: null } } } as never;
      return { data: { item: { ...item, purchased: true } } } as never;
    });
    setForcedOffline(false);
    await mutationQueue.flush();
    expect(await offlineDb.budgetItems.count()).toBe(0);
    expect(await offlineDb.mutationQueue.count()).toBe(0);
  });
  it('remaps negative expense and place references in queued links and cached associations', async () => {
    await shoppingRepo.linkExpense(tripId, 10, -100);
    await guidesRepo.link(tripId, 20, [-101]);
    await remapCustomReferences(
      tripId,
      new Map([
        [-100, 100],
        [-101, 101],
      ])
    );
    const queue = await offlineDb.mutationQueue.toArray();
    expect(queue.find((m) => m.custom?.kind === 'item')?.body).toEqual({ budget_item_id: 100 });
    expect(queue.find((m) => m.custom?.kind === 'guide')?.body).toEqual({ place_ids: [101] });
  });
  it('keeps shared-expense deletion safeguards offline', async () => {
    await offlineDb.shoppingStates.put({
      tripId,
      state: {
        lists: [list],
        items: [
          { ...item, purchased: true, budget_item_id: 99 },
          { ...item, id: 11, budget_item_id: 99 },
        ],
        targets: [],
        buyers: [],
      },
    });
    await expect(shoppingRepo.reopen(tripId, 10, true)).rejects.toThrow('shared expense');
    expect(await offlineDb.mutationQueue.count()).toBe(0);
  });
  it('preserves guide text, ordering and subsequent edits when photos receive server UUIDs', async () => {
    const file = new File(['image'], 'photo.png', { type: 'image/png' });
    const added = await guidesRepo.save(
      tripId,
      null,
      { title: 'Tea', source_url: '', content: '# Tea', place_ids: [5], photo_ids: [photoB, photoA] },
      [
        { id: photoA, file },
        { id: photoB, file },
      ]
    );
    await guidesRepo.save(tripId, added.id, { content: '# New tea', photo_ids: [photoA, photoB] });
    const requests: unknown[] = [];
    vi.spyOn(apiClient, 'request').mockImplementation(async (config) => {
      if (config.data instanceof FormData) {
        requests.push(JSON.parse(String(config.data.get('data'))));
        expect(config.data.getAll('photos')).toHaveLength(2);
        return {
          data: {
            guide: {
              ...added,
              id: 21,
              photos: [
                { id: photoC, mime: 'image/png', width: 10, height: 10 },
                { id: photoB, mime: 'image/png', width: 20, height: 20 },
              ],
              cover_photo_id: photoC,
            },
          },
        } as never;
      }
      requests.push(config.data);
      return {
        data: {
          guide: {
            ...added,
            ...(config.data as Partial<TripGuide>),
            id: 21,
            photos: [
              { id: photoB, mime: 'image/png', width: 20, height: 20 },
              { id: photoC, mime: 'image/png', width: 10, height: 10 },
            ],
            cover_photo_id: photoB,
          },
        },
      } as never;
    });
    setForcedOffline(false);
    await mutationQueue.flush();
    expect(requests[1]).toMatchObject({ content: '# New tea', photo_ids: [photoB, photoC] });
    expect((await cachedCustom(tripId)).guides.guides.find((g) => g.id === 21)).toMatchObject({
      content: '# New tea',
      cover_photo_id: photoB,
    });
    expect(await offlineDb.mutationQueue.count()).toBe(0);
    setForcedOffline(true);
    expect((await readPrivateTripPhoto(tripId, 'guides', 21, photoB)).size).toBeGreaterThan(0);
  });
  it('persists upload bytes outside blob eviction and trip opt-out', async () => {
    await shoppingRepo.uploadPhoto(tripId, 10, new File(['image'], 'milk.png', { type: 'image/png' }));
    const [m] = await offlineDb.mutationQueue.toArray();
    await enforceBlobBudget(0, 0);
    await clearTripData(tripId);
    expect(await offlineDb.shoppingStates.get(tripId)).toBeUndefined();
    expect(await offlineDb.guidesStates.get(tripId)).toBeUndefined();
    expect((await offlineDb.mutationQueue.get(m.id))?.attachments).toHaveLength(1);
    await expect(shoppingRepo.read(tripId)).rejects.toThrow('not been downloaded');
  });
  it('retries a multipart upload with the same idempotency key and retained bytes', async () => {
    await shoppingRepo.uploadPhoto(tripId, 10, new File(['image'], 'milk.png', { type: 'image/png' }));
    const request = vi
      .spyOn(apiClient, 'request')
      .mockRejectedValueOnce({ isAxiosError: true })
      .mockResolvedValue({ data: { item: { ...item, photos: [{ id: photoA, mime: 'image/png' }] } } } as never);
    setForcedOffline(false);
    await mutationQueue.flush();
    expect(await offlineDb.mutationQueue.count()).toBe(1);
    await mutationQueue.flush();
    expect(request.mock.calls[0][0].headers?.['X-Idempotency-Key']).toBe(
      request.mock.calls[1][0].headers?.['X-Idempotency-Key']
    );
    expect(request.mock.calls[1][0].data).toBeInstanceOf(FormData);
    expect(await offlineDb.mutationQueue.count()).toBe(0);
  });
  it('does not fabricate a partial item after its base snapshot has been evicted', async () => {
    await shoppingRepo.saveItem(tripId, 1, 10, { name: 'Still waiting' });
    const created = await shoppingRepo.saveList(tripId, null, { name: 'New local list', description: '' });
    await clearTripData(tripId);
    const state = await shoppingRepo.read(tripId);
    expect(state.items).toEqual([]);
    expect(state.lists).toMatchObject([{ id: created.id, name: 'New local list' }]);
    expect(await offlineDb.mutationQueue.count()).toBe(2);
  });
  it('parks a server refusal and does not overwrite it with a later edit', async () => {
    await shoppingRepo.saveItem(tripId, 1, 10, { name: 'Rejected' });
    await shoppingRepo.saveItem(tripId, 1, 10, { name: 'Later' });
    const request = vi.spyOn(apiClient, 'request').mockRejectedValue({ response: { status: 403 } });
    setForcedOffline(false);
    await mutationQueue.flush();
    expect(request).toHaveBeenCalledTimes(1);
    expect((await cachedCustom(tripId)).shopping.items[0].name).toBe('Milk');
    expect(await mutationQueue.failedCount()).toBe(1);
  });
  it('reports missing offline trip data and keeps external URL imports explicitly online', async () => {
    await expect(guidesRepo.read(999)).rejects.toThrow('not been downloaded');
    await expect(guidesRepo.importNote(tripId, 'https://example.com')).rejects.toThrow('internet connection');
  });
  it('queues an interrupted online write and reuses its original idempotency key', async () => {
    const request = vi.spyOn(apiClient, 'request').mockRejectedValueOnce({ isAxiosError: true });
    setForcedOffline(false);
    const created = await shoppingRepo.saveList(tripId, null, { name: 'Interrupted', description: '' });
    setForcedOffline(true);
    const [queued] = await offlineDb.mutationQueue.toArray();
    expect(queued.id).toBe(request.mock.calls[0][0].headers?.['X-Idempotency-Key']);
    expect((await shoppingRepo.read(tripId)).lists.find((row) => row.id === created.id)?.name).toBe('Interrupted');
    request.mockResolvedValue({ data: { list: { ...created, id: 99 } } } as never);
    setForcedOffline(false);
    await mutationQueue.flush();
    expect(request.mock.calls[1][0].headers?.['X-Idempotency-Key']).toBe(queued.id);
    expect(await offlineDb.mutationQueue.count()).toBe(0);
  });
  it('surfaces an online permission refusal without queuing or displaying the refused write', async () => {
    const refusal = { isAxiosError: true, response: { status: 403 } };
    vi.spyOn(apiClient, 'request').mockRejectedValue(refusal);
    setForcedOffline(false);
    await expect(shoppingRepo.saveItem(tripId, 1, 10, { name: 'Denied' })).rejects.toBe(refusal);
    expect(await offlineDb.mutationQueue.count()).toBe(0);
    expect((await cachedCustom(tripId)).shopping.items[0].name).toBe('Milk');
  });
  it('never caches an old account response into a different account', async () => {
    setForcedOffline(false);
    let release!: (v: unknown) => void;
    vi.spyOn(customTripApi, 'read').mockImplementation(
      () =>
        new Promise((resolve) => {
          release = resolve;
        })
    );
    const read = guidesRepo.read(tripId);
    await vi.waitFor(() => expect(release).toBeTypeOf('function'));
    setSessionAccount(2);
    await reopenForUser(2);
    release({ guides: [guide], targets: [] });
    await expect(read).rejects.toThrow('Account changed');
    expect(await offlineDb.guidesStates.get(tripId)).toBeUndefined();
  });
  it('predownloads unopened custom tabs and their private photos', async () => {
    setForcedOffline(false);
    vi.spyOn(customTripApi, 'read').mockImplementation(async (_id, domain) =>
      domain === 'shopping'
        ? ({
            lists: [list],
            items: [{ ...item, photos: [{ id: photoA, mime: 'image/png' }] }],
            targets: [],
            buyers: [],
          } as never)
        : ({
            guides: [{ ...guide, photos: [{ id: photoB, mime: 'image/png', width: 1, height: 1 }] }],
            targets: [],
          } as never)
    );
    const photo = vi.spyOn(customTripApi, 'photo').mockResolvedValue(new Blob(['photo'], { type: 'image/png' }));
    expect(await cacheCustomTrip(tripId, true, () => true)).toBe(true);
    expect(photo).toHaveBeenCalledTimes(2);
    setForcedOffline(true);
    expect((await readPrivateTripPhoto(tripId, 'shopping', 10, photoA)).size).toBe(5);
  });
  it('does not call a trip prepared when a required photo download fails', async () => {
    setForcedOffline(false);
    vi.spyOn(customTripApi, 'read').mockResolvedValue({
      guides: [{ ...guide, photos: [{ id: photoB, mime: 'image/png', width: 1, height: 1 }] }],
      targets: [],
    } as never);
    vi.spyOn(customTripApi, 'photo').mockRejectedValue({ isAxiosError: true });
    await expect(cacheCustomTrip(tripId, false, () => true)).rejects.toThrow('not been downloaded');
  });
});
