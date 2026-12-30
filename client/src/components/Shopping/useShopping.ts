import { useCallback, useEffect } from 'react';
import { create } from 'zustand';
import type { ShoppingItem, ShoppingItemPatch, ShoppingItemWrite, ShoppingListWrite, ShoppingState, ShoppingExpenseWrite } from '@trek/shared';
import { shoppingRepo } from '../../repo/shoppingRepo';
import { subscribeCustomTrip } from '../../sync/customTripEvents';
import { onNetworkModeChange } from '../../sync/networkMode';
import { useAuthStore } from '../../store/authStore';
import { useTripStore } from '../../store/tripStore';
import { useCanDo } from '../../store/permissionsStore';
import { useTripAddonEnabled } from '../../store/tripAddonsStore';
import { useTranslation } from '../../i18n';
import { shoppingTranslations } from './shoppingTranslations';

const EMPTY: ShoppingState = { lists: [], items: [], targets: [], buyers: [] };
const useShoppingStore = create<{
  states: Record<string, ShoppingState>;
  errors: Record<string, string | undefined>;
  loading: Record<string, boolean>;
}>(() => ({ states: {}, errors: {}, loading: {} }));
const inflight = new Map<string, Promise<void>>();
const invalidated = new Set<string>();
const TARGET_EVENTS = new Set([
  'shopping:changed', 'day:created', 'day:updated', 'day:deleted', 'day:reordered',
  'place:created', 'place:updated', 'place:deleted',
  'assignment:created', 'assignment:updated', 'assignment:deleted', 'assignment:moved',
  'member:added', 'member:removed', 'member:updated', 'trip:updated',
  'budget:created', 'budget:updated', 'budget:deleted',
]);
const pathFor = (tripId: number) => `/trips/${tripId}/shopping`;
export const shoppingPhotoUrl = (tripId: number, itemId: number, photoId: string) =>
  `/api${pathFor(tripId)}/items/${itemId}/photos/${encodeURIComponent(photoId)}`;

export function useShoppingText() {
  const { language, locale: formatLocale, t } = useTranslation();
  const locale = language === 'zh-CN' ? 'zh' : language === 'zh-Hant' ? 'zh-TW' : language;
  const text = useCallback((key: string, params: Record<string, string | number> = {}) => {
    const value = shoppingTranslations[locale]?.[key] ?? shoppingTranslations.en[key] ?? key;
    return value.replace(/\{(\w+)\}/g, (_, name: string) => String(params[name] ?? `{${name}}`));
  }, [locale]);
  return { text, t, language, locale: formatLocale };
}

export function useShoppingExpensePermission(tripId: number) {
  const trip = useTripStore(s => s.trip);
  const can = useCanDo();
  const enabled = useTripAddonEnabled(tripId, 'budget');
  return enabled && trip?.id === tripId && can('budget_edit', trip) && can('packing_edit', trip);
}

/** One native state for the list and every place/day surface. Account-scoped offline cache. */
export function useShopping(tripId: number, active = true) {
  const userId = useAuthStore(s => s.user?.id);
  const key = `${userId ?? 0}:${tripId}`;
  const state = useShoppingStore(s => s.states[key] ?? EMPTY);
  const error = useShoppingStore(s => s.errors[key]);
  const loading = useShoppingStore(s => s.loading[key] ?? false);
  const trip = useTripStore(s => s.trip);
  const can = useCanDo();
  const enabled = useTripAddonEnabled(tripId, 'packing');
  const budgetEnabled = useTripAddonEnabled(tripId, 'budget');
  const canEdit = trip?.id === tripId && can('packing_edit', trip);
  useEffect(() => {
    if (active && enabled && budgetEnabled && userId) void useTripStore.getState().loadBudgetItems(tripId);
  }, [active, enabled, budgetEnabled, userId, tripId]);
  const refresh = useCallback((invalidate = false) => {
    if (!active || !enabled || !userId || !tripId) return Promise.resolve();
    const pending = inflight.get(key);
    if (pending !== undefined) {
      if (invalidate) invalidated.add(key);
      return pending;
    }
    useShoppingStore.setState(s => ({ loading: { ...s.loading, [key]: s.states[key] === undefined } }));
    const read = (async () => {
      do {
        invalidated.delete(key);
        const data = await shoppingRepo.read(tripId);
        if (useAuthStore.getState().user?.id !== userId) return;
        useShoppingStore.setState(s => ({ states: { ...s.states, [key]: data }, errors: { ...s.errors, [key]: undefined } }));
        // Coalesce notifications, but never let an older snapshot swallow a change.
      } while (invalidated.has(key) && useAuthStore.getState().user?.id === userId);
    })().catch((e: unknown) => {
      const err = e as { response?: { data?: { error?: string } }; message?: string };
      useShoppingStore.setState(s => ({ states: { ...s.states, [key]: EMPTY }, errors: { ...s.errors, [key]: err.response?.data?.error ?? err.message ?? 'Error' } }));
    }).finally(() => {
      inflight.delete(key);
      invalidated.delete(key);
      useShoppingStore.setState(s => ({ loading: { ...s.loading, [key]: false } }));
    });
    inflight.set(key, read);
    return read;
  }, [active, enabled, userId, tripId, key]);
  useEffect(() => {
    void refresh();
    const resume = () => { if (document.visibilityState === 'visible') void refresh(true); };
    const unsubscribe = subscribeCustomTrip(tripId, TARGET_EVENTS, () => { void refresh(true); });
    const unsubscribeNetwork = onNetworkModeChange(resume);
    document.addEventListener('visibilitychange', resume);
    return () => {
      unsubscribe();
      unsubscribeNetwork();
      document.removeEventListener('visibilitychange', resume);
    };
  }, [refresh, tripId]);
  const mutate = async <T,>(operation: () => Promise<T>) => {
    if (useAuthStore.getState().user?.id !== userId) throw new Error('Account changed; reopen this shopping list');
    const result = await operation();
    // A read started before the write cannot be the write's final refresh.
    await inflight.get(key);
    await refresh();
    return result;
  };
  const currency = trip?.id === tripId ? trip.currency || 'EUR' : undefined;
  return {
    ...state,
    lists: currency ? state.lists.map(list => ({ ...list, currency })) : state.lists,
    defaultBuyerIds: state.buyers.some(buyer => buyer.current && buyer.id === userId) ? [userId!] : [],
    enabled, canEdit, loading, error, refresh,
    saveList: (id: number | null, data: ShoppingListWrite) => mutate(async () =>
      shoppingRepo.saveList(tripId, id, data)),
    saveItem: (listId: number, id: number | null, data: ShoppingItemWrite | ShoppingItemPatch) => mutate(async () =>
      shoppingRepo.saveItem(tripId, listId, id, data)),
    removeItem: (id: number) => mutate(() => shoppingRepo.removeItem(tripId, id)),
    removeList: (id: number) => mutate(() => shoppingRepo.removeList(tripId, id)),
    createExpense: (id: number, data: ShoppingExpenseWrite) => mutate(async () =>
      shoppingRepo.createExpense(tripId, id, data)),
    linkExpense: (id: number, budgetItemId: number | null) => mutate(async () =>
      shoppingRepo.linkExpense(tripId, id, budgetItemId)),
    reopen: (id: number, deleteExpense: boolean) => mutate(async () =>
      shoppingRepo.reopen(tripId, id, deleteExpense)),
    uploadPhoto: (id: number, file: File) => mutate(() => shoppingRepo.uploadPhoto(tripId, id, file)),
    removePhoto: (id: number, photoId: string) => mutate(async () =>
      shoppingRepo.removePhoto(tripId, id, photoId)),
    toggle: async (item: ShoppingItem) => {
      useShoppingStore.setState(s => ({
        states: { ...s.states, [key]: { ...(s.states[key] ?? EMPTY), items: (s.states[key] ?? EMPTY).items.map(i => i.id === item.id ? { ...i, purchased: !i.purchased } : i) } },
      }));
      try { await mutate(() => shoppingRepo.saveItem(tripId, item.list_id, item.id, { purchased: !item.purchased })); }
      catch (e) { await refresh(); throw e; }
    },
  };
}
export type ShoppingActions = ReturnType<typeof useShopping>;
