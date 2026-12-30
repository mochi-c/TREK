import { useCallback, useEffect } from 'react';
import { create } from 'zustand';
import { type GuidePatch, type GuidesState, type GuideWrite } from '@trek/shared';
import { guidesRepo } from '../../repo/guidesRepo';
import { subscribeCustomTrip } from '../../sync/customTripEvents';
import { onNetworkModeChange } from '../../sync/networkMode';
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
    useGuidesStore.setState(s => ({ loading: { ...s.loading, [key]: s.states[key] === undefined } }));
    const read = (async () => {
      do {
        invalidated.delete(key);
        const data = await guidesRepo.read(tripId);
        if (useAuthStore.getState().user?.id !== userId) return;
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
    const resume = () => { if (document.visibilityState === 'visible') void refresh(true); };
    const unsubscribe = subscribeCustomTrip(tripId, EVENTS, () => { void refresh(true); });
    const unsubscribeNetwork = onNetworkModeChange(resume);
    document.addEventListener('visibilitychange', resume);
    return () => { unsubscribe(); unsubscribeNetwork(); document.removeEventListener('visibilitychange', resume); };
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
      const response = await guidesRepo.importNote(tripId, text, signal);
      if (useAuthStore.getState().user?.id !== userId) throw new Error('Account changed; reopen this guide');
      return response;
    },
    save: (id: number | null, data: GuideWrite | GuidePatch) => mutate(async () =>
      guidesRepo.save(tripId, id, data)),
    saveMedia: (id: number | null, data: GuideWrite, photos: { id: string; file: File }[]) => mutate(() => guidesRepo.save(tripId, id, data, photos)),
    link: (id: number, place_ids: number[]) => mutate(async () =>
      guidesRepo.link(tripId, id, place_ids)),
    remove: (id: number) => mutate(() => guidesRepo.remove(tripId, id)),
  };
}
export type GuideActions = ReturnType<typeof useGuides>;
