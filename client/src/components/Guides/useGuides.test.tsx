import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { http, HttpResponse } from 'msw';
import type { GuidesState } from '@trek/shared';
import { act, renderHook, waitFor } from '../../../tests/helpers/render';
import { server } from '../../../tests/helpers/msw/server';
import { buildTrip, buildUser } from '../../../tests/helpers/factories';
import { resetAllStores } from '../../../tests/helpers/store';
import { useAuthStore } from '../../store/authStore';
import { useTripStore } from '../../store/tripStore';
import { offlineDb, reopenForUser } from '../../db/offlineDb';
import { useGuides } from './useGuides';

const { listeners } = vi.hoisted(() => ({ listeners: new Set<(event: Record<string, unknown>) => void>() }));
vi.mock('../../api/websocket', async importOriginal => ({
  ...await importOriginal<typeof import('../../api/websocket')>(),
  addListener: (listener: (event: Record<string, unknown>) => void) => listeners.add(listener),
  removeListener: (listener: (event: Record<string, unknown>) => void) => listeners.delete(listener),
}));
let tripId = 9500;
let data: GuidesState;
const deferred = () => {
  let resolve!: () => void;
  const promise = new Promise<void>(done => { resolve = done; });
  return { promise, resolve };
};
beforeEach(() => {
  resetAllStores(); tripId++;
  useAuthStore.setState({ user: buildUser({ id: 1, role: 'admin' }) });
  useTripStore.setState({ trip: buildTrip({ id: tripId }) });
  data = { guides: [{ id: 1, trip_id: tripId, title: 'Before', content: '# Tea', source_url: '', photos: [], cover_photo_id: null, place_ids: [5], created_at: '', updated_at: '' }], targets: [{ place_id: 5, name: 'Temple' }] };
});
afterEach(() => { listeners.clear(); vi.restoreAllMocks(); });
describe('Guide synchronization and account isolation', () => {
  it('coalesces mounted surfaces and rereads after a realtime event during an old read', async () => {
    const release = deferred(); let reads = 0;
    server.use(http.get(`/api/trips/${tripId}/guides`, async () => {
      const snapshot = structuredClone(data);
      if (++reads === 1) await release.promise;
      return HttpResponse.json(snapshot);
    }));
    const first = renderHook(() => useGuides(tripId));
    const second = renderHook(() => useGuides(tripId));
    try {
      await waitFor(() => expect(reads).toBe(1));
      data.guides[0].title = 'Remote change';
      act(() => listeners.forEach(listener => listener({ type: 'guides:changed', tripId })));
      release.resolve();
      await waitFor(() => expect(first.result.current.guides[0]?.title).toBe('Remote change'));
      expect(second.result.current.guides[0].title).toBe('Remote change'); expect(reads).toBe(2);
    } finally { release.resolve(); }
  });
  it('a local write wins over the snapshot captured before it', async () => {
    const release = deferred(); let reads = 0;
    server.use(
      http.get(`/api/trips/${tripId}/guides`, async () => {
        const snapshot = structuredClone(data); if (++reads === 1) await release.promise;
        return HttpResponse.json(snapshot);
      }),
      http.put(`/api/trips/${tripId}/guides/1`, async ({ request }) => {
        Object.assign(data.guides[0], await request.json()); return HttpResponse.json({ guide: data.guides[0] });
      }),
    );
    const { result } = renderHook(() => useGuides(tripId));
    try {
      await waitFor(() => expect(reads).toBe(1));
      let write!: Promise<unknown>;
      act(() => { write = result.current.save(1, { title: 'Local change' }); });
      await waitFor(() => expect(data.guides[0].title).toBe('Local change'));
      await act(async () => { release.resolve(); await write; });
      expect(result.current.guides[0]).toMatchObject({ title: 'Local change', content: '# Tea', place_ids: [5] });
    } finally { release.resolve(); }
  });
  it('cache failure does not turn a successful server write into a failure', async () => {
    vi.spyOn(offlineDb.guidesStates, 'put').mockRejectedValue(new Error('Quota exceeded'));
    server.use(http.get(`/api/trips/${tripId}/guides`, () => HttpResponse.json(data)),
      http.put(`/api/trips/${tripId}/guides/1`, () => { data.guides[0].title = 'Saved'; return HttpResponse.json({ guide: data.guides[0] }); }));
    const { result } = renderHook(() => useGuides(tripId));
    await waitFor(() => expect(result.current.guides).toHaveLength(1));
    await act(async () => { await result.current.save(1, { title: 'Saved' }); });
    expect(result.current.error).toBeUndefined(); expect(result.current.guides[0].title).toBe('Saved');
  });
  it('an old account response never writes into the new account cache', async () => {
    const release = deferred(); let reads = 0;
    server.use(http.get(`/api/trips/${tripId}/guides`, async () => {
      if (++reads > 1) return HttpResponse.json({ error: 'No access' }, { status: 404 });
      const snapshot = structuredClone(data); await release.promise;
      return HttpResponse.json(snapshot);
    }));
    await reopenForUser(1);
    const { result } = renderHook(() => useGuides(tripId));
    try {
      await waitFor(() => expect(reads).toBe(1));
      act(() => { useAuthStore.setState({ user: buildUser({ id: 2, role: 'admin' }) }); });
      await reopenForUser(2);
      release.resolve();
      await waitFor(() => expect(result.current.loading).toBe(false));
      expect(await offlineDb.guidesStates.get(tripId)).toBeUndefined();
      expect(result.current.guides).toEqual([]);
    } finally { release.resolve(); await reopenForUser(1); }
  });
});
