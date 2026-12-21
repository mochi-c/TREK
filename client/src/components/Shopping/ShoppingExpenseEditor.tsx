import { useState } from 'react';
import type { CostCategory, ShoppingItem, ShoppingList } from '@trek/shared';
import { ExpenseModal } from '../Budget/CostsPanel';
import type { ExpenseCreator } from '../Budget/useExpenseForm';
import MCostSheet from '../../mobile/screens/trip/sheets/MCostSheet';
import { useAuthStore } from '../../store/authStore';
import { useTripStore } from '../../store/tripStore';
import { useShoppingExpensePermission, useShoppingText, type ShoppingActions } from './useShopping';

/** The actual activity expense editor, with a single shopping-to-expense write. */
export function ShoppingExpenseEditor({ tripId, shopping, item, list, mobile, close }: {
  tripId: number; shopping: ShoppingActions; item: ShoppingItem; list: ShoppingList; mobile: boolean; close: () => void;
}) {
  const { text } = useShoppingText();
  const me = useAuthStore(s => s.user?.id ?? -1);
  const permitted = useShoppingExpensePermission(tripId);
  const [prefill] = useState(() => {
    const digits = new Intl.NumberFormat('en', { style: 'currency', currency: list.currency }).resolvedOptions().maximumFractionDigits;
    const scale = 10 ** digits;
    return { name: item.name, category: 'shopping', currency: list.currency,
      amount: item.expected_price === null ? undefined : Math.round(item.expected_price * scale) * item.quantity / scale };
  });
  const createExpense: ExpenseCreator = async data => {
    if (!permitted || !shopping.canEdit) throw new Error(text('forbidden'));
    // No planner links or currency override: only this item owns the expense.
    return shopping.createExpense(item.id, {
      name: data.name, total_price: data.total_price ?? 0,
      expense_date: data.expense_date || null, member_ids: data.member_ids ?? [],
      payers: data.payers ?? [], members: data.members, category: data.category as CostCategory,
      note: data.note, ticket_json: data.ticket_json, receipt_file_ids: data.receipt_file_ids,
    });
  };
  const props = {
    tripId, base: list.currency, me, editing: null, prefill, fixedCurrency: true, createExpense,
    people: shopping.buyers.filter(buyer => buyer.current).map(buyer => ({ id: buyer.id, username: buyer.name, is_guest: buyer.is_guest })),
    onClose: close, onSaved: () => {
      close();
      void useTripStore.getState().loadBudgetItems(tripId);
    },
  };
  return mobile ? <MCostSheet {...props} /> : <ExpenseModal {...props} front />;
}
