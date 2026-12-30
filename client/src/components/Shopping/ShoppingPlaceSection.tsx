import { useState } from 'react';
import { Check, Link2Off, Pencil, ShoppingBag, Trash2 } from 'lucide-react';
import type { ShoppingAssociation, ShoppingItem } from '@trek/shared';
import { useTripStore } from '../../store/tripStore';
import { DialogSection } from '../shared/DialogShell';
import { AddRowButton, CardHead, PANEL } from '../shared/dialogParts';
import { AddFieldButton, FormSheetSection } from '../../mobile/screens/trip/sheets/PlSheetChrome';
import { useShopping, useShoppingText } from './useShopping';
import { ShoppingItemEditor, ShoppingListEditor } from './ShoppingEditor';
import { ShoppingLinkPicker } from './ShoppingLinkPicker';
import { shoppingCategoryMeta } from './shoppingAppearance';
import { ShoppingRecordActions, shoppingRecordAction } from './ShoppingRecordActions';
import { shoppingBuyerNames } from './ShoppingBuyers';
import { ShoppingPurchaseFlow } from './ShoppingPurchaseFlow';
import { ShoppingItemRow } from './ShoppingItemRow';

export function ShoppingSummary({ tripId, placeId, mobile = false, className = '' }: {
  tripId: number; placeId: number; mobile?: boolean; className?: string;
}) {
  const shopping = useShopping(tripId);
  const { text } = useShoppingText();
  const items = shopping.items.filter(i => !i.purchased && i.associations.some(l => l.place_id === placeId));
  if (!shopping.enabled || !items.length) return null;
  return <div className={`mt-1 flex min-w-0 items-start gap-1.5 ${className} ${mobile ? 'text-caption text-m-muted' : 'text-caption text-content-muted'}`}>
    <ShoppingBag size={13} className="mt-0.5 shrink-0" />
    <span className="min-w-0 [overflow-wrap:anywhere]">{items.map(i => {
      const names = shoppingBuyerNames(i, shopping.buyers, id => text('buyerUnknown', { id }));
      return `${i.name} × ${i.quantity}${names.length ? ` (${names.join(' · ')})` : ''}`;
    }).join(' · ')}</span>
  </div>;
}

/** The inspector and full place editor preselect the same place. */
export function ShoppingPlaceSection({ tripId, placeId, mobile = false, hideWhenEmpty = false }: {
  tripId: number; placeId: number; mobile?: boolean; hideWhenEmpty?: boolean;
}) {
  const shopping = useShopping(tripId);
  const { text, t, locale } = useShoppingText();
  const [listId, setListId] = useState<number>();
  const [editor, setEditor] = useState<ShoppingItem | null | undefined>();
  const [purchaseItem, setPurchaseItem] = useState<ShoppingItem>();
  const [newList, setNewList] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const list = shopping.lists.find(l => l.id === listId) ?? shopping.lists[0];
  const links: ShoppingAssociation[] = shopping.targets.filter(t => t.place_id === placeId).map(t => ({ place_id: t.place_id }));
  const matches = (i: ShoppingItem) => i.associations.some(l => l.place_id === placeId);
  const items = shopping.items.filter(i => !i.purchased && matches(i));
  const unlinked = shopping.items.filter(i => !i.purchased && !matches(i));
  if (!shopping.enabled) return null;
  // Keep an open editor mounted until its save/upload finishes, even when
  // marking the last item purchased makes the preview empty.
  if (hideWhenEmpty && !items.length && editor === undefined && !newList && !purchaseItem) return null;
  const run = async (operation: () => Promise<unknown>) => {
    if (busy) return false;
    setBusy(true);
    setError('');
    try { await operation(); return true; }
    catch (e) { setError(e instanceof Error ? e.message : text('error')); return false; } finally { setBusy(false); }
  };
  const linkItem = (item: ShoppingItem) => run(() => shopping.saveItem(item.list_id, item.id, {
    associations: [...new Map([...item.associations, ...links].map(link => [link.place_id, link])).values()],
  }));
  const money = (item: ShoppingItem) => {
    const currency = shopping.lists.find(list => list.id === item.list_id)?.currency;
    return item.expected_price === null ? text('noPrice')
      : new Intl.NumberFormat(locale, { style: 'currency', currency }).format(item.expected_price * item.quantity);
  };
  const create = () => list ? setEditor(null) : setNewList(true);
  const iconButton = shoppingRecordAction(mobile);
  const body = <div className="space-y-3">
    {error && <p role="alert" className="text-danger">{error}</p>}
    {items.length > 0 && <div className={`mb-2 ${mobile ? 'shopping-mobile' : ''}`}>
      {items.map((item, index) => {
        const edit = () => { setListId(item.list_id); setEditor(item); };
        return <ShoppingItemRow key={item.id} item={item} tripId={tripId} shopping={shopping} mobile={mobile}
          amount={money(item)} listName={shopping.lists.find(list => list.id === item.list_id)?.name} divider={index > 0}
          actions={shopping.canEdit && <ShoppingRecordActions mobile={mobile} label={`${text('itemName')}: ${item.name}`}>
          <button type="button" className={iconButton} disabled={busy} aria-label={text('purchasedItem', { name: item.name })}
            aria-pressed={false} title={text('purchased')} onClick={() => setPurchaseItem(item)}><Check size={14} /></button>
          <button type="button" className={iconButton} disabled={busy} aria-label={`${text('editNamed', { name: item.name })} × ${item.quantity}`}
            title={t('common.edit')} onClick={edit}><Pencil size={mobile ? 12 : 13} strokeWidth={2} /></button>
          <button type="button" className={iconButton} disabled={busy} aria-label={`${text('removeAssociation')} ${item.name}`}
            title={text('removeAssociation')} onClick={() => { void run(() => shopping.saveItem(item.list_id, item.id, {
              associations: item.associations.filter(link => link.place_id !== placeId),
            })); }}><Link2Off size={mobile ? 14 : 13} strokeWidth={2} /></button>
          <button type="button" className={`${iconButton} ${mobile ? 'active:text-[color:var(--m-st-danger)]' : 'hover:bg-danger-soft hover:text-danger'}`} disabled={busy} aria-label={`${text('delete')} ${item.name}`}
            title={text('delete')} onClick={() => {
              if (window.confirm(text('confirmItem', { name: item.name }))) void run(() => shopping.removeItem(item.id));
            }}><Trash2 size={mobile ? 14 : 13} strokeWidth={2} /></button>
        </ShoppingRecordActions>} />; })}
    </div>}
    {shopping.canEdit && !shopping.loading && <div className={`grid gap-2 ${links.length ? 'grid-cols-2' : 'grid-cols-1'}`}>
      {mobile ? <AddFieldButton icon={ShoppingBag} label={t('common.create')} ariaLabel={text('addShopping')} onClick={create} disabled={busy} />
        : <AddRowButton raised onClick={create} disabled={busy}>{text('addShopping')}</AddRowButton>}
      {links.length > 0 && <ShoppingLinkPicker mobile={mobile} disabled={busy}
        options={unlinked.map(item => ({
          value: item.id, label: item.name,
          searchLabel: shopping.lists.find(list => list.id === item.list_id)?.name,
          badge: `${shopping.lists.find(list => list.id === item.list_id)?.name ?? ''} · × ${item.quantity} · ${money(item)}`,
          detail: `${shopping.lists.find(list => list.id === item.list_id)?.name ?? ''} · × ${item.quantity}`,
          amount: money(item),
          icon: (() => { const meta = shoppingCategoryMeta(item.category); return <meta.Icon size={13} style={{ color: meta.color }} />; })(),
        }))}
        onChange={value => {
          const item = unlinked.find(item => item.id === Number(value));
          return item ? linkItem(item) : false;
        }} />}
    </div>}
    {!items.length && <p className={mobile ? 'text-caption text-m-muted' : 'text-caption text-content-muted'}>{text('emptyItems')}</p>}
    {list && editor !== undefined && <ShoppingItemEditor key={editor?.id ?? 'new'} tripId={tripId} shopping={shopping} list={list} item={editor} initialLinks={links} mobile={mobile} close={() => setEditor(undefined)} />}
    {newList && <ShoppingListEditor shopping={shopping} list={null} mobile={mobile} close={() => setNewList(false)}
      onSaved={list => { setListId(list.id); setEditor(null); }} />}
    {purchaseItem && <ShoppingPurchaseFlow key={purchaseItem.id} tripId={tripId} shopping={shopping} item={purchaseItem}
      list={shopping.lists.find(list => list.id === purchaseItem.list_id)!} mobile={mobile} close={() => setPurchaseItem(undefined)} />}
  </div>;
  return mobile ? <FormSheetSection title={t('todo.subtab.shopping')} className="mt-4">{body}</FormSheetSection>
    : hideWhenEmpty ? <DialogSection icon={ShoppingBag} label={t('todo.subtab.shopping')} className="flex-none">{body}</DialogSection>
      : <div className={PANEL}><CardHead icon={<ShoppingBag size={16} />} title={t('todo.subtab.shopping')} />{body}</div>;
}

/** Wrapper for a row that already has trip state, without widening all planner props. */
export function ShoppingPlaceSummary({ placeId, mobile = false }: { placeId: number; mobile?: boolean }) {
  const tripId = useTripStore(s => s.trip?.id);
  return tripId ? <ShoppingSummary tripId={tripId} placeId={placeId} mobile={mobile} /> : null;
}
