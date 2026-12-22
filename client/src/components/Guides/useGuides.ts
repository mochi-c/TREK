import { useCallback, useEffect } from 'react';
import { create } from 'zustand';
import { guideImportResponseSchema, type GuidePatch, type GuidesState, type GuideWrite, type TripGuide } from '@trek/shared';
import apiClient, { postMultipart } from '../../api/client';
import { addListener, removeListener } from '../../api/websocket';
import { offlineDb } from '../../db/offlineDb';
import { onlineThenCache } from '../../repo/withOfflineFallback';
import { useAuthStore } from '../../store/authStore';
import { useTripStore } from '../../store/tripStore';
import { useCanDo } from '../../store/permissionsStore';

const EMPTY: GuidesState = { guides: [], targets: [] };
const useGuidesStore = create<{
  states: Record<string, GuidesState>; errors: Record<string, string | undefined>; loading: Record<string, boolean>;
}>(() => ({ states: {}, errors: {}, loading: {} }));
const inflight = new Map<string, Promise<void>>();
const invalidated = new Set<string>();
const EVENTS = new Set(['guides:changed', 'place:created', 'place:updated', 'place:deleted', 'trip:updated', 'member:removed', 'member:updated']);
const pathFor = (tripId: number) => `/trips/${tripId}/guides`;
export function guideError(error: unknown) {
  const e = error as { response?: { data?: { error?: string } }; message?: string };
  return e?.response?.data?.error ?? e?.message ?? 'Unable to save guide';
}

/** Every guide surface shares one account/trip snapshot and the same refresh queue. */
export function useGuides(tripId: number) {
  const userId = useAuthStore(s => s.user?.id);
  const key = `${userId ?? 0}:${tripId}`;
  const state = useGuidesStore(s => s.states[key] ?? EMPTY);
  const loading = useGuidesStore(s => s.loading[key] ?? false);
  const error = useGuidesStore(s => s.errors[key]);
  const trip = useTripStore(s => s.trip);
  const can = useCanDo();
  const canEdit = trip?.id === tripId && can('guide_edit', trip);
  const refresh = useCallback((invalidate = false) => {
    if (!userId || !tripId) return Promise.resolve();
    const pending = inflight.get(key);
    if (pending !== undefined) { if (invalidate) invalidated.add(key); return pending; }
    const cache = offlineDb.guidesStates;
    useGuidesStore.setState(s => ({ loading: { ...s.loading, [key]: true } }));
    const read = (async () => {
      do {
        invalidated.delete(key);
        const data = await onlineThenCache(async () => {
          const data = (await apiClient.get<GuidesState>(pathFor(tripId))).data;
          if (useAuthStore.getState().user?.id === userId) void cache.put({ tripId, state: data }).catch(() => {
            // Optional offline caching must not fail an otherwise successful server read.
            return undefined;
          });
          return data;
        }, async () => (await cache.get(tripId))?.state ?? EMPTY);
        useGuidesStore.setState(s => ({ states: { ...s.states, [key]: data }, errors: { ...s.errors, [key]: undefined } }));
      } while (invalidated.has(key) && useAuthStore.getState().user?.id === userId);
    })().catch((e: unknown) => {
      useGuidesStore.setState(s => ({ states: { ...s.states, [key]: EMPTY }, errors: { ...s.errors, [key]: guideError(e) } }));
    }).finally(() => {
      inflight.delete(key); invalidated.delete(key);
      useGuidesStore.setState(s => ({ loading: { ...s.loading, [key]: false } }));
    });
    inflight.set(key, read);
    return read;
  }, [key, userId, tripId]);
  useEffect(() => {
    void refresh();
    const listener = (event: Record<string, unknown>) => {
      if (Number(event.tripId) === tripId && EVENTS.has(String(event.type))) void refresh(true);
    };
    const resume = () => { if (document.visibilityState === 'visible') void refresh(true); };
    addListener(listener); window.addEventListener('online', resume); document.addEventListener('visibilitychange', resume);
    return () => { removeListener(listener); window.removeEventListener('online', resume); document.removeEventListener('visibilitychange', resume); };
  }, [refresh, tripId]);
  const mutate = async <T,>(operation: () => Promise<T>) => {
    if (useAuthStore.getState().user?.id !== userId) throw new Error('Account changed; reopen this guide');
    const result = await operation();
    await inflight.get(key); await refresh();
    return result;
  };
  return {
    ...state, loading, error, canEdit, refresh,
    importNote: async (text: string, signal?: AbortSignal) => {
      if (useAuthStore.getState().user?.id !== userId) throw new Error('Account changed; reopen this guide');
      const response = await apiClient.post(`${pathFor(tripId)}/import`, { text }, { signal, timeout: 60_000 });
      if (useAuthStore.getState().user?.id !== userId) throw new Error('Account changed; reopen this guide');
      return guideImportResponseSchema.parse(response.data);
    },
    save: (id: number | null, data: GuideWrite | GuidePatch) => mutate(async () =>
      (id === null ? await apiClient.post<{ guide: TripGuide }>(pathFor(tripId), data)
        : await apiClient.put<{ guide: TripGuide }>(`${pathFor(tripId)}/${id}`, data)).data.guide),
    saveMedia: (id: number | null, data: GuideWrite, photos: { id: string; file: File }[]) => mutate(async () => {
      const body = new FormData();
      body.append('data', JSON.stringify(data));
      for (const photo of photos) body.append('photos', photo.file, photo.id);
      return id === null ? (await postMultipart<{ guide: TripGuide }>(`${pathFor(tripId)}/media`, body)).guide
        : (await apiClient.put<{ guide: TripGuide }>(`${pathFor(tripId)}/${id}/media`, body,
          { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 0 })).data.guide;
    }),
    link: (id: number, place_ids: number[]) => mutate(async () =>
      (await apiClient.put<{ guide: TripGuide }>(`${pathFor(tripId)}/${id}/places`, { place_ids })).data.guide),
    remove: (id: number) => mutate(() => apiClient.delete(`${pathFor(tripId)}/${id}`)),
  };
}
export type GuideActions = ReturnType<typeof useGuides>;
