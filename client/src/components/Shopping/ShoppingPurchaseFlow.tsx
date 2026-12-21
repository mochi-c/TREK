import { useRef, useState } from 'react';
import type { ShoppingItem, ShoppingList } from '@trek/shared';
import ConfirmDialog from '../shared/ConfirmDialog';
import { ShoppingPurchaseEditor } from './ShoppingPurchaseEditor';
import { ShoppingExpenseEditor } from './ShoppingExpenseEditor';
import { useShoppingExpensePermission, useShoppingText, type ShoppingActions } from './useShopping';

/** Purchasing commits first; declining or cancelling the expense keeps it bought. */
export function ShoppingPurchaseFlow({ tripId, shopping, item, list, mobile, close }: {
  tripId: number; shopping: ShoppingActions; item: ShoppingItem; list: ShoppingList; mobile: boolean; close: () => void;
}) {
  const { text, t } = useShoppingText();
  const permitted = useShoppingExpensePermission(tripId);
  const [saved, setSaved] = useState<ShoppingItem>();
  const [creating, setCreating] = useState(false);
  const accepted = useRef(false);
  if (saved && creating) return <ShoppingExpenseEditor tripId={tripId} shopping={shopping} item={saved} list={list} mobile={mobile} close={close} />;
  if (saved) return <ConfirmDialog isOpen danger={false} title={text('createPurchaseExpense')}
    message={text('createPurchaseExpenseHint', { name: saved.name })} confirmLabel={t('common.create')} cancelLabel={text('skipPurchaseExpense')}
    onConfirm={() => { accepted.current = true; setCreating(true); }}
    onClose={() => { if (!accepted.current) close(); }} />;
  return <ShoppingPurchaseEditor shopping={shopping} item={item} list={list} mobile={mobile} close={close}
    onPurchased={result => {
      if (!permitted || result.budget_item_id) close();
      else setSaved(result);
    }} />;
}
