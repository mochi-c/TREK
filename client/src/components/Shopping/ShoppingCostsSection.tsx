import { useState } from 'react';
import type { ShoppingItem, ShoppingList } from '@trek/shared';
import type { BudgetItem } from '../../types';
import { useTripStore } from '../../store/tripStore';
import { useAuthStore } from '../../store/authStore';
import { useTripAddonEnabled } from '../../store/tripAddonsStore';
import { LinkedCostsSection, type ExpenseLinks } from '../Planner/BookingCostsSection';
import { MLinkedCostsView } from '../../mobile/screens/trip/sheets/MLinkedCosts';
import { ExpenseModal } from '../Budget/CostsPanel';
import MCostSheet from '../../mobile/screens/trip/sheets/MCostSheet';
import { useExpenseDeleteConfirm } from '../Budget/useExpenseDeleteConfirm';
import { useToast } from '../shared/Toast';
import { ShoppingExpenseEditor } from './ShoppingExpenseEditor';
import { SHOPPING_FORM_GROUP } from './shoppingAppearance';
import { useShoppingExpensePermission, useShoppingText, type ShoppingActions } from './useShopping';

/** Activity's native expense section and editors, with a single shopping link. */
export function ShoppingCostsSection({ tripId, shopping, item, list, mobile, busy = false, createDisabled = false, framed = false, prepareCreate, onCreate }: {
  tripId: number; shopping: ShoppingActions; item: ShoppingItem | null; list: ShoppingList; mobile: boolean;
  busy?: boolean; createDisabled?: boolean;
  /** Match the other framed sections only inside the item editor. */
  framed?: boolean;
  prepareCreate?: () => Promise<ShoppingItem | undefined>;
  onCreate?: () => void;
}) {
  const { t, text } = useShoppingText();
  const toast = useToast();
  const enabled = useTripAddonEnabled(tripId, 'budget');
  const permitted = useShoppingExpensePermission(tripId) && shopping.canEdit;
  const budgetItems = useTripStore(s => s.budgetItems);
  const me = useAuthStore(s => s.user?.id ?? -1);
  const [editing, setEditing] = useState<BudgetItem | null>(null);
  const [creating, setCreating] = useState<ShoppingItem | null>(null);
  const [working, setWorking] = useState(false);
  const current = shopping.items.find(i => i.id === item?.id) ?? item;

  const run = async (operation: () => Promise<unknown>) => {
    if (!permitted || busy || working) return;
    setWorking(true);
    try { await operation(); } catch { toast.error(t('common.unknownError')); } finally { setWorking(false); }
  };
  const links: ExpenseLinks = {
    targetId: current?.id ?? null,
    linked: budgetItems.filter(i => i.id === current?.budget_item_id),
    unlinked: budgetItems.filter(i => !i.place_id && !i.reservation_id && !shopping.items.some(s => s.budget_item_id === i.id)),
    link: expense => run(() => current ? shopping.linkExpense(current.id, expense.id) : Promise.resolve()),
    unlink: () => run(() => current ? shopping.linkExpense(current.id, null) : Promise.resolve()),
  };
  const remove = (id: number) => run(async () => {
    await useTripStore.getState().deleteBudgetItem(tripId, id);
    await shopping.refresh();
  });
  const deletion = useExpenseDeleteConfirm(links.linked, remove, true);
  const create = () => {
    if (!permitted || busy || working || createDisabled || current?.budget_item_id) return;
    if (onCreate) { onCreate(); return; }
    void run(async () => {
      const saved = prepareCreate ? await prepareCreate() : current;
      if (saved) setCreating(saved);
    });
  };
  if (!enabled) return null;
  const props = {
    links, hintKey: 'reservations.createExpenseHint',
    hintText: text('saveItemExpenseHint'),
    onCreate: create, onEdit: setEditing,
    onRemove: mobile ? (expense: BudgetItem) => remove(expense.id) : deletion.ask,
    actionsDisabled: !permitted || busy || working,
    createDisabled: createDisabled || !!current?.budget_item_id,
    linkDisabled: !!current?.budget_item_id,
  };
  const editorProps = {
    tripId, base: list.currency, me, editing,
    people: shopping.buyers.filter(b => b.current).map(b => ({ id: b.id, username: b.name, is_guest: b.is_guest })),
    onClose: () => setEditing(null),
    onSaved: () => { setEditing(null); void shopping.refresh(); },
  };
  const desktop = <LinkedCostsSection {...props} customTooltips whiteButtons />;
  return <>
    {mobile ? <MLinkedCostsView {...props} /> : framed ? <div className={`trek-dialog-section ${SHOPPING_FORM_GROUP}`}>{desktop}</div> : desktop}
    {!mobile && deletion.dialog}
    {editing && (mobile ? <MCostSheet {...editorProps} /> : <ExpenseModal {...editorProps} front />)}
    {creating && <ShoppingExpenseEditor tripId={tripId} shopping={shopping} item={creating} list={list} mobile={mobile} close={() => setCreating(null)} />}
  </>;
}
