import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { http, HttpResponse } from 'msw';
import type { ShoppingState } from '@trek/shared';
import { act, renderHook, waitFor } from '../../../tests/helpers/render';
import { server } from '../../../tests/helpers/msw/server';
import { buildTrip, buildUser } from '../../../tests/helpers/factories';
import { resetAllStores, seedInstanceAddons } from '../../../tests/helpers/store';
import { useAuthStore } from '../../store/authStore';
import { useTripStore } from '../../store/tripStore';
import { useTripAddonsStore } from '../../store/tripAddonsStore';
import { offlineDb, reopenForUser } from '../../db/offlineDb';
import { useShopping } from './useShopping';

const { listeners } = vi.hoisted(() => ({
  listeners: new Set<(event: Record<string, unknown>) => void>(),
}));
vi.mock('../../api/websocket', async importOriginal => ({
  ...await importOriginal<typeof import('../../api/websocket')>(),
  addListener: (listener: (event: Record<string, unknown>) => void) => listeners.add(listener),
  removeListener: (listener: (event: Record<string, unknown>) => void) => listeners.delete(listener),
}));

let tripId = 7100;
let data: ShoppingState;
function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>(done => { resolve = done; });
  return { promise, resolve };
}
beforeEach(() => {
  resetAllStores();
  tripId++;
  useAuthStore.setState({ user: buildUser({ id: 1, role: 'admin' }) });
  useTripStore.setState({ trip: buildTrip({ id: tripId, currency: 'SGD' }) });
  seedInstanceAddons(['packing']);
  useTripAddonsStore.getState().publish(tripId, []);
  data = {
    lists: [{ id: 1, trip_id: tripId, name: 'List', description: '', currency: 'SGD' }],
    items: [{ id: 10, list_id: 1, name: 'Before', category: 'other', description: '', quantity: 2,
      expected_price: 12.35, purchased: false, photos: [], budget_item_id: null, associations: [], buyer_ids: [1] }],
    targets: [], buyers: [{ id: 1, name: 'Owner', is_guest: false, current: true }],
  };
});
afterEach(() => {
  listeners.clear();
  vi.restoreAllMocks();
});

describe('Shopping reads stay consistent across delayed responses', () => {
  it('a realtime change during an older read eventually displays the newer server state', async () => {
    const release = deferred();
    let reads = 0;
    server.use(http.get(`/api/trips/${tripId}/shopping`, async () => {
      const snapshot = structuredClone(data);
      if (++reads === 1) await release.promise;
      return HttpResponse.json(snapshot);
    }));
    const { result } = renderHook(() => useShopping(tripId));
    try {
      await waitFor(() => expect(reads).toBe(1));
      data.items[0].name = 'Changed in another window';
      act(() => listeners.forEach(listener => listener({ type: 'shopping:changed', tripId })));
      release.resolve();
      await waitFor(() => expect(result.current.items[0]?.name).toBe('Changed in another window'));
    } finally { release.resolve(); }
  });

  it('a successful local write is not overwritten by the snapshot of an earlier read', async () => {
    const release = deferred();
    let reads = 0;
    server.use(
      http.get(`/api/trips/${tripId}/shopping`, async () => {
        const snapshot = structuredClone(data);
        if (++reads === 1) await release.promise;
        return HttpResponse.json(snapshot);
      }),
      http.put(`/api/trips/${tripId}/shopping/items/10`, async ({ request }) => {
        data.items[0] = { ...data.items[0], ...await request.json() as object };
        return HttpResponse.json({ item: data.items[0] });
      }),
    );
    const { result } = renderHook(() => useShopping(tripId));
    try {
      await waitFor(() => expect(reads).toBe(1));
      let write: Promise<unknown>;
      act(() => { write = result.current.saveItem(1, 10, { name: 'Locally changed' }); });
      await waitFor(() => expect(data.items[0].name).toBe('Locally changed'));
      await act(async () => { release.resolve(); await write; });
      expect(result.current.items[0]).toMatchObject({ name: 'Locally changed', quantity: 2, expected_price: 12.35 });
    } finally { release.resolve(); }
  });

  it('two mounted surfaces share a read and both converge after a remote change', async () => {
    const release = deferred();
    let reads = 0;
    server.use(http.get(`/api/trips/${tripId}/shopping`, async () => {
      const snapshot = structuredClone(data);
      if (++reads === 1) await release.promise;
      return HttpResponse.json(snapshot);
    }));
    const first = renderHook(() => useShopping(tripId));
    const second = renderHook(() => useShopping(tripId));
    try {
      await waitFor(() => expect(reads).toBe(1));
      data.items[0].purchased = true;
      act(() => listeners.forEach(listener => listener({ type: 'shopping:changed', tripId })));
      release.resolve();
      await waitFor(() => expect(first.result.current.items[0]?.purchased).toBe(true));
      expect(second.result.current.items[0]?.purchased).toBe(true);
      expect(reads).toBe(2);
    } finally { release.resolve(); }
  });

  it('unrelated trips and unrelated events do not fetch shopping again', async () => {
    let reads = 0;
    server.use(http.get(`/api/trips/${tripId}/shopping`, () => { reads++; return HttpResponse.json(data); }));
    const { result } = renderHook(() => useShopping(tripId));
    await waitFor(() => expect(result.current.items).toHaveLength(1));
    act(() => {
      listeners.forEach(listener => listener({ type: 'shopping:changed', tripId: tripId + 1 }));
      listeners.forEach(listener => listener({ type: 'unrelated:event', tripId }));
    });
    expect(reads).toBe(1);
  });

  it('coalesces bursts and follows changes arriving during the follow-up read', async () => {
    const releases = [deferred(), deferred()];
    let reads = 0;
    server.use(http.get(`/api/trips/${tripId}/shopping`, async () => {
      const snapshot = structuredClone(data);
      const release = releases[reads++];
      if (release) await release.promise;
      return HttpResponse.json(snapshot);
    }));
    const { result } = renderHook(() => useShopping(tripId));
    try {
      await waitFor(() => expect(reads).toBe(1));
      data.items[0].name = 'Intermediate';
      act(() => {
        for (let i = 0; i < 10; i++) listeners.forEach(listener => listener({ type: 'shopping:changed', tripId }));
      });
      releases[0].resolve();
      await waitFor(() => expect(reads).toBe(2));
      data.items[0].name = 'Latest';
      act(() => listeners.forEach(listener => listener({ type: 'shopping:changed', tripId })));
      releases[1].resolve();
      await waitFor(() => expect(result.current.items[0]?.name).toBe('Latest'));
      expect(reads).toBe(3);
    } finally { releases.forEach(release => release.resolve()); }
  });

  it('resuming online during a pending read fetches a fresh snapshot', async () => {
    const release = deferred();
    let reads = 0;
    server.use(http.get(`/api/trips/${tripId}/shopping`, async () => {
      const snapshot = structuredClone(data);
      if (++reads === 1) await release.promise;
      return HttpResponse.json(snapshot);
    }));
    const { result } = renderHook(() => useShopping(tripId));
    try {
      await waitFor(() => expect(reads).toBe(1));
      data.items[0].name = 'Changed while offline';
      act(() => { window.dispatchEvent(new Event('online')); });
      release.resolve();
      await waitFor(() => expect(result.current.items[0]?.name).toBe('Changed while offline'));
      expect(reads).toBe(2);
    } finally { release.resolve(); }
  });

  it('an unavailable offline cache cannot turn a successful server read into an empty list', async () => {
    vi.spyOn(offlineDb.shoppingStates, 'put').mockRejectedValue(new Error('Quota exceeded'));
    server.use(http.get(`/api/trips/${tripId}/shopping`, () => HttpResponse.json(data)));
    const { result } = renderHook(() => useShopping(tripId));
    await waitFor(() => expect(result.current.items).toEqual(data.items));
    expect(result.current.error).toBeUndefined();
  });

  it('a read finishing after account switch cannot cache the previous account in the new account database', async () => {
    await reopenForUser(1);
    const release = deferred();
    let reads = 0;
    server.use(http.get(`/api/trips/${tripId}/shopping`, async () => {
      reads++;
      await release.promise;
      return HttpResponse.json(data);
    }));
    const hook = renderHook(() => useShopping(tripId));
    try {
      await waitFor(() => expect(reads).toBe(1));
      const pending = hook.result.current.refresh();
      hook.unmount();
      await reopenForUser(2);
      useAuthStore.setState({ user: buildUser({ id: 2 }) });
      const newAccountPut = vi.spyOn(offlineDb.shoppingStates, 'put');
      release.resolve();
      await pending;
      expect(newAccountPut).not.toHaveBeenCalled();
      expect(await offlineDb.shoppingStates.get(tripId)).toBeUndefined();
    } finally {
      release.resolve();
      await offlineDb.shoppingStates.delete(tripId);
      await reopenForUser(1);
      await offlineDb.shoppingStates.delete(tripId);
    }
  });
});
