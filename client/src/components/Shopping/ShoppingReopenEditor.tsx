import { useState } from 'react';
import type { ShoppingItem } from '@trek/shared';
import { ShoppingEditorFrame } from './ShoppingEditor';
import { useShoppingText, type ShoppingActions } from './useShopping';

export function ShoppingReopenEditor({ shopping, item, mobile, close }: { shopping: ShoppingActions; item: ShoppingItem; mobile: boolean; close: () => void }) {
  const { t, text } = useShoppingText();
  const [deleting, setDeleting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const shared = shopping.items.filter(i => i.budget_item_id === item.budget_item_id).length > 1;
  return <ShoppingEditorFrame mobile={mobile} title={t('shopping.uncheckLinkedTitle')} close={close} busy={busy} state={deleting} save={() => {
    setBusy(true);
    void shopping.reopen(item.id, deleting).then(close).catch((e: unknown) => setError(e instanceof Error ? e.message : text('error'))).finally(() => setBusy(false));
  }}>
    {error && <p role="alert" className="text-danger">{error}</p>}
    <p>{t('shopping.uncheckLinkedDesc', { name: item.name })}</p>
    <label className="flex min-h-11 items-center gap-2"><input type="radio" name="expense" checked={!deleting} onChange={() => setDeleting(false)} />{t('shopping.uncheckKeepExpense')}</label>
    <label className="flex min-h-11 items-center gap-2"><input type="radio" name="expense" checked={deleting} disabled={shared} onChange={() => setDeleting(true)} />{t('shopping.uncheckDeleteExpense')}</label>
    {shared && <p>{t('shopping.uncheckLinkedMultipleDesc', { name: item.name, count: shopping.items.filter(i => i.budget_item_id === item.budget_item_id).length - 1 })}</p>}
  </ShoppingEditorFrame>;
}
