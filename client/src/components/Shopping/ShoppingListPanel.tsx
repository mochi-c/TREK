import { useEffect, useEffectEvent, useState } from 'react';
import { Check, ChevronDown, ChevronRight, CheckCheck, Inbox, Link2, Pencil, Plus, Search, ShoppingBag, Undo2, User } from 'lucide-react';
import type { ShoppingItem, ShoppingList } from '@trek/shared';
import { INPUT } from '../shared/dialogParts';
import { FIELD_CLS } from '../../mobile/screens/trip/sheets/PlSheetChrome';
import MChipStrip from '../../mobile/components/MChipStrip';
import MSwipeRow from '../../mobile/components/MSwipeRow';
import { MChecklistProgress } from '../../mobile/screens/trip/tabs/MChecklistCheck';
import { TabPanes } from '../../mobile/screens/trip/tabs/tabChrome';
import { ChecklistProgress, ChecklistSidebarCaption, ChecklistSidebarItem } from '../shared/ChecklistChrome';
import { useAuthStore } from '../../store/authStore';
import { shoppingTotals } from './shoppingModel';
import { useShopping, useShoppingText } from './useShopping';
import { ShoppingItemEditor, ShoppingItemLinksEditor, ShoppingListEditor, shoppingButton, mobileShoppingButton, shoppingCategories } from './ShoppingEditor';
import { ShoppingRecordActions, shoppingRecordAction } from './ShoppingRecordActions';
import { ShoppingReopenEditor } from './ShoppingReopenEditor';
import { ShoppingPurchaseFlow } from './ShoppingPurchaseFlow';
import { ShoppingExpenseEditor } from './ShoppingExpenseEditor';
import { ShoppingItemRow } from './ShoppingItemRow';
import { ShoppingItemDetail } from './ShoppingItemDetail';
import { shoppingCategoryMeta } from './shoppingAppearance';

/** Native task-list chrome; shopping-specific writes stay in the existing editors. */
export default function ShoppingListPanel({ tripId, mobile = false, addItemSignal = 0, inlineAdd = true }: {
  tripId: number; mobile?: boolean; addItemSignal?: number; inlineAdd?: boolean;
}) {
  const shopping = useShopping(tripId);
  const { text, t, language, locale } = useShoppingText();
  const userId = useAuthStore(s => s.user?.id);
  const [selected, setSelected] = useState<number>();
  const [detailId, setDetailId] = useState<number>();
  const [listEditor, setListEditor] = useState<ShoppingList | null | undefined>();
  const [itemEditor, setItemEditor] = useState<ShoppingItem | null | undefined>();
  const [initialItemName, setInitialItemName] = useState('');
  const [linkedItem, setLinkedItem] = useState<ShoppingItem>();
  const [reopenItem, setReopenItem] = useState<ShoppingItem>();
  const [purchaseItem, setPurchaseItem] = useState<ShoppingItem>();
  const [expenseItem, setExpenseItem] = useState<ShoppingItem>();
  const [filter, setFilter] = useState<'all' | 'open' | 'done' | 'my'>('all');
  const [category, setCategory] = useState<ShoppingItem['category']>();
  const [purchasedExpanded, setPurchasedExpanded] = useState<Record<number, boolean>>({});
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<'category' | 'name'>('category');
  const [quickName, setQuickName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const list = shopping.lists.find(l => l.id === selected) ?? shopping.lists[0];
  const openFromHeader = useEffectEvent(() => {
    if (shopping.canEdit) {
      if (list) setItemEditor(null);
      else setListEditor(null);
    }
  });
  useEffect(() => { if (addItemSignal > 0) openFromHeader(); }, [addItemSignal]);
  const items = shopping.items.filter(i => i.list_id === list?.id);
  const detail = items.find(i => i.id === detailId);
  const visible = items.filter(i => (filter === 'all' || (filter === 'my' ? i.buyer_ids.includes(userId ?? 0) : i.purchased === (filter === 'done'))) &&
    (!category || i.category === category) &&
    `${i.name} ${i.description}`.toLocaleLowerCase().includes(search.toLocaleLowerCase()))
    .sort((a, b) => (sort === 'category' ? shoppingCategories.indexOf(a.category) - shoppingCategories.indexOf(b.category) : 0) || a.name.localeCompare(b.name, language));
  const totals = list ? shoppingTotals(items, list) : null;
  const pending = visible.filter(i => !i.purchased);
  const purchased = visible.filter(i => i.purchased);
  const expanded = list ? purchasedExpanded[list.id] ?? false : false;
  const setExpanded = (value: boolean) => {
    if (list) setPurchasedExpanded(previous => ({ ...previous, [list.id]: value }));
  };
  const pickList = (id: number) => { setSelected(id); setDetailId(undefined); setQuickName(''); setCategory(undefined); };
  const pickFilter = (id: string) => {
    setFilter(id as typeof filter); setCategory(undefined);
    if (id === 'done') setExpanded(true);
  };
  const money = (value: number) => new Intl.NumberFormat(locale, { style: 'currency', currency: list?.currency ?? 'SGD' }).format(value);
  const button = mobile ? mobileShoppingButton : shoppingButton;
  const muted = mobile ? 'text-m-muted' : 'text-content-muted';
  const run = async (fn: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true); setError('');
    try { await fn(); } catch (e) { setError(e instanceof Error ? e.message : text('error')); } finally { setBusy(false); }
  };
  const toggle = (item: ShoppingItem) => {
    if (!item.purchased) setPurchaseItem(item);
    else if (item.budget_item_id) setReopenItem(item);
    else void run(() => shopping.toggle(item));
  };
  const filters = [
    { id: 'all', label: t('shopping.filter.all'), icon: Inbox, count: items.length },
    { id: 'open', label: t('shopping.filter.open'), icon: ShoppingBag, count: items.filter(i => !i.purchased).length },
    { id: 'my', label: t('todo.filter.my'), icon: User, count: items.filter(i => i.buyer_ids.includes(userId ?? 0)).length },
    { id: 'done', label: t('shopping.filter.done'), icon: CheckCheck, count: items.filter(i => i.purchased).length },
  ];
  const categories = shoppingCategories.filter(cat => items.some(i => i.category === cat));
  const progressLabel = `${text('purchased')} ${totals?.done ?? 0}/${items.length}`;
  const stats = totals && <div className={`mt-3 space-y-1 text-caption ${muted}`}>
    <div className="flex justify-between gap-2"><span>{text('total')}</span><span className="tabular-nums">{money(totals.total)}</span></div>
    <div className="flex justify-between gap-2"><span>{text('remaining')}</span><span className="tabular-nums">{money(totals.remaining)}</span></div>
    {totals.unpriced > 0 && <p>{text('unpriced', { count: totals.unpriced })}</p>}
  </div>;
  const sidebar = <>
    {list && totals && (mobile ? <div className="shopping-mobile rounded-2xl border border-m-rowbr bg-m-sheetop px-[14px] py-3">
      <div className="flex items-center gap-2"><MChecklistProgress label={progressLabel} done={totals.done} total={Math.max(items.length, 1)} />
        {shopping.canEdit && <button type="button" className="grid size-9 flex-none place-items-center rounded-full bg-m-act text-m-actfg" aria-label={text('addShopping')} onClick={() => setItemEditor(null)}><Plus size={18} /></button>}
      </div>{stats}
    </div> : <ChecklistProgress done={totals.done} total={items.length} label={progressLabel}>{stats}</ChecklistProgress>)}
    {mobile ? <div className="my-3 flex items-center gap-2">
      {list && <select className={`${FIELD_CLS} min-w-0 flex-1`} aria-label={text('lists')} value={list.id} onChange={e => pickList(Number(e.target.value))}>
        {shopping.lists.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}
      </select>}
      {shopping.canEdit && <button type="button" className="grid size-11 flex-none place-items-center rounded-full bg-m-ic text-m-ink" aria-label={text('newList')} title={text('newList')} onClick={() => setListEditor(null)}><Plus size={17} /></button>}
    </div> : <>
      <ChecklistSidebarCaption>{text('lists')}</ChecklistSidebarCaption>
      {shopping.lists.map(l => <ChecklistSidebarItem key={l.id} id={String(l.id)} icon={ShoppingBag} label={l.name}
        count={shopping.items.filter(i => i.list_id === l.id && !i.purchased).length} active={list?.id === l.id} onSelect={id => pickList(Number(id))} />)}
      {shopping.canEdit && <button type="button" className="checklist-nav" onClick={() => setListEditor(null)}><Plus size={15} />{text('newList')}</button>}
      {list && <><ChecklistSidebarCaption>{text('status')}</ChecklistSidebarCaption>
        {filters.map(f => <ChecklistSidebarItem key={f.id} {...f} active={!category && filter === f.id} onSelect={pickFilter} />)}
        <ChecklistSidebarCaption>{t('shopping.category')}</ChecklistSidebarCaption>
        {categories.map(cat => <ChecklistSidebarItem key={cat} id={cat} icon={null} color={shoppingCategoryMeta(cat).color}
          label={t(`shopping.cat.${cat}`)} count={items.filter(i => i.category === cat).length} active={category === cat}
          onSelect={() => { setCategory(cat === category ? undefined : cat); }} />)}
      </>}
    </>}
  </>;
  const recordActions = (item: ShoppingItem) => shopping.canEdit && <ShoppingRecordActions mobile={mobile} label={`${text('itemName')}: ${item.name}`}>
    <button type="button" className={shoppingRecordAction(mobile)} disabled={busy}
      aria-label={`${text('addAssociation')} ${item.name}`} title={text('addAssociation')} onClick={() => setLinkedItem(item)}><Link2 size={14} /></button>
    <button type="button" className={shoppingRecordAction(mobile)}
      aria-label={text(item.purchased ? 'cancelPurchaseItem' : 'purchasedItem', { name: item.name })} aria-pressed={item.purchased}
      title={text(item.purchased ? 'cancelPurchase' : 'purchased')} disabled={busy} onClick={() => toggle(item)}>
      {item.purchased ? <Undo2 size={14} /> : <Check size={14} />}
    </button>
    <button type="button" className={shoppingRecordAction(mobile)} disabled={busy} aria-label={text('editNamed', { name: item.name })}
      title={t('common.edit')} onClick={() => setItemEditor(item)}><Pencil size={14} /></button>
  </ShoppingRecordActions>;
  const body = <div className={mobile ? 'shopping-mobile' : 'checklist-card flex-1'}>
    {(shopping.error || error) && <p role="alert" className="p-3 text-danger">{error || shopping.error}</p>}
    {!list && !shopping.loading && <div className={`py-12 text-center ${muted}`}><ShoppingBag size={28} className="mx-auto mb-3" /><p>{text('emptyLists')}</p></div>}
    {shopping.loading && !list && <p aria-live="polite" className={`p-3 ${muted}`}>{text('connecting')}</p>}
    {list && <>
      {mobile && <MChipStrip label={text('status')} className="mb-3 gap-0.5 rounded-full bg-m-ic p-[3px]">
        {filters.map(f => <button type="button" key={f.id} aria-label={f.label} aria-pressed={filter === f.id} onClick={() => pickFilter(f.id)}
          className={`flex min-h-9 min-w-max flex-1 items-center justify-center gap-1 whitespace-nowrap rounded-full px-2 py-1 text-caption font-semibold ${filter === f.id ? 'bg-m-act text-m-actfg' : 'text-m-ink'}`}>
          {f.label}<span className="rounded-full bg-m-sheetop px-1 text-caption tabular-nums text-m-ink">{f.count}</span>
        </button>)}
      </MChipStrip>}
      <div className={mobile ? 'checklist-card' : 'contents'}>
        <div className="checklist-head">
          <h2 className="checklist-heading flex-1">{category ? t(`shopping.cat.${category}`) : list.name}</h2>
          <span className="checklist-count">{visible.length}</span>
          {shopping.canEdit && <button type="button" className={shoppingRecordAction(mobile)} aria-label={text('editList')} title={text('editList')} onClick={() => setListEditor(list)}><Pencil size={15} /></button>}
          {!mobile && inlineAdd && shopping.canEdit && <button type="button" className={button} onClick={() => setItemEditor(null)} aria-label={text('addShopping')}><Plus size={14} />{t('common.create')}</button>}
        </div>
        {list.description && <p className={`px-3 pt-3 text-caption ${muted}`}>{list.description}</p>}
        <div className="checklist-toolbar">
          <label className="checklist-search min-w-[100px] flex-1"><Search size={15} className="shrink-0" />
            <input aria-label={text('search')} placeholder={text('search')} value={search} onChange={e => { setSearch(e.target.value); if (e.target.value.trim()) setExpanded(true); }} />
          </label>
          <div role="group" aria-label={t('todo.sidebar.sortBy')} className="checklist-sort">
            {(['category', 'name'] as const).map(value => <button type="button" key={value} aria-pressed={sort === value} onClick={() => setSort(value)}>{value === 'category' ? t('shopping.category') : text('itemName')}</button>)}
          </div>
        </div>
        {mobile && categories.length > 1 && <MChipStrip label={t('shopping.category')} className="gap-1 px-3 py-2">
          {categories.map(cat => <button type="button" key={cat} aria-pressed={category === cat} onClick={() => setCategory(category === cat ? undefined : cat)}
            className={`min-h-9 flex-none rounded-full px-3 text-caption font-semibold ${category === cat ? 'bg-m-act text-m-actfg' : 'bg-m-ic text-m-ink'}`}>{t(`shopping.cat.${cat}`)}</button>)}
        </MChipStrip>}
        {shopping.canEdit && <form className="checklist-composer" onSubmit={e => {
          e.preventDefault(); if (!quickName.trim()) return;
          if (!shopping.defaultBuyerIds.length) { setInitialItemName(quickName.trim()); setItemEditor(null); return; }
          void run(async () => { await shopping.saveItem(list.id, null, { name: quickName.trim(), buyer_ids: shopping.defaultBuyerIds, ...(category ? { category } : {}) }); setQuickName(''); });
        }}>
          <input className={mobile ? FIELD_CLS : INPUT} aria-label={text('itemName')} placeholder={t('shopping.inputPlaceholder')} value={quickName} maxLength={200} onChange={e => setQuickName(e.target.value)} />
          <button type="submit" className={mobile ? 'grid size-11 shrink-0 place-items-center rounded-full bg-m-ic text-m-ink disabled:opacity-40' : 'shopping-record-action'} disabled={busy || !quickName.trim()} aria-label={text('addItem')}><Plus size={18} /></button>
        </form>}
        <div className={`checklist-scroll ${mobile ? 'px-[13px]' : ''}`}>
          {[{ done: false, rows: pending }, { done: true, rows: purchased }].map(({ done, rows }) => rows.length > 0 && <div key={String(done)}>
            {done && <button type="button" className="checklist-collapse" aria-label={`${text('purchased')} ${rows.length}`} aria-expanded={expanded}
              aria-controls={`purchased-items-${tripId}-${list.id}`} onClick={() => setExpanded(!expanded)}>
              {expanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}<Check size={14} /><span>{text('purchased')}</span><span className="checklist-count">{rows.length}</span>
            </button>}
            {(!done || expanded) && <div id={done ? `purchased-items-${tripId}-${list.id}` : undefined}>
              {rows.map((item, index) => {
                const row = <ShoppingItemRow item={item} shopping={shopping} tripId={tripId} mobile={mobile}
                  amount={item.expected_price === null ? text('noPrice') : money(item.expected_price * item.quantity)}
                  actions={recordActions(item)} divider={index > 0} selected={detailId === item.id}
                  onSelect={() => setDetailId(detailId === item.id ? undefined : item.id)} />;
                return mobile ? <MSwipeRow key={item.id} disabled={!shopping.canEdit || busy} inset={5} surface="bg-m-sheetop"
                  leading={{ label: text(item.purchased ? 'cancelPurchase' : 'purchased'), icon: item.purchased ? Undo2 : Check, tone: 'accent', onAction: () => toggle(item) }}
                  trailing={[{ label: t('common.edit'), icon: Pencil, tone: 'neutral', onAction: () => setItemEditor(item) },
                    { label: text('addAssociation'), icon: Link2, tone: 'neutral', onAction: () => setLinkedItem(item) }]}>{row}</MSwipeRow> : <div key={item.id}>{row}</div>;
              })}
            </div>}
          </div>)}
          {!visible.length && <p className={`p-8 text-center text-caption ${muted}`}>{text(items.length ? 'emptyFiltered' : 'emptyItems')}</p>}
        </div>
      </div>
    </>}
  </div>;
  if (!shopping.enabled) return null;
  return <>
    {mobile ? <TabPanes asideLabel={text('lists')} aside={sidebar}>{body}</TabPanes> : <div className="checklist-layout"><aside className="checklist-aside" aria-label={text('lists')}>{sidebar}</aside>{body}
      {detail && list && <ShoppingItemDetail item={detail} list={list} shopping={shopping} tripId={tripId} mobile={false} busy={busy}
        close={() => setDetailId(undefined)} edit={() => setItemEditor(detail)} link={() => setLinkedItem(detail)} toggle={() => toggle(detail)} createExpense={() => setExpenseItem(detail)} />}
    </div>}
    {mobile && detail && list && <ShoppingItemDetail item={detail} list={list} shopping={shopping} tripId={tripId} mobile busy={busy}
      close={() => setDetailId(undefined)} edit={() => setItemEditor(detail)} link={() => setLinkedItem(detail)} toggle={() => toggle(detail)} createExpense={() => setExpenseItem(detail)} />}
    {listEditor !== undefined && <ShoppingListEditor shopping={shopping} list={listEditor} mobile={mobile} close={() => setListEditor(undefined)} onSaved={l => pickList(l.id)} />}
    {list && itemEditor !== undefined && <ShoppingItemEditor key={itemEditor?.id ?? 'new'} shopping={shopping} tripId={tripId} list={list} item={itemEditor} mobile={mobile}
      initialName={initialItemName} close={() => { setItemEditor(undefined); setInitialItemName(''); }} />}
    {linkedItem && <ShoppingItemLinksEditor key={linkedItem.id} shopping={shopping} item={linkedItem} mobile={mobile} close={() => setLinkedItem(undefined)} />}
    {reopenItem && <ShoppingReopenEditor shopping={shopping} item={reopenItem} mobile={mobile} close={() => setReopenItem(undefined)} />}
    {purchaseItem && <ShoppingPurchaseFlow key={purchaseItem.id} tripId={tripId} shopping={shopping} item={purchaseItem}
      list={shopping.lists.find(l => l.id === purchaseItem.list_id)!} mobile={mobile} close={() => setPurchaseItem(undefined)} />}
    {expenseItem && <ShoppingExpenseEditor key={expenseItem.id} tripId={tripId} shopping={shopping} item={expenseItem}
      list={shopping.lists.find(l => l.id === expenseItem.list_id)!} mobile={mobile} close={() => setExpenseItem(undefined)} />}
  </>;
}
