import { Check, Link2, Pencil, Undo2, X, ShoppingBag } from 'lucide-react';
import type { ShoppingItem, ShoppingList } from '@trek/shared';
import MSheet from '../../mobile/components/MSheet';
import { FormSheetBody, FormSheetHeader } from '../../mobile/screens/trip/sheets/PlSheetChrome';
import { ShoppingBuyerNames } from './ShoppingBuyers';
import { ShoppingPhoto } from './ShoppingPhoto';
import type { ShoppingActions } from './useShopping';
import { useShoppingText } from './useShopping';
import { ShoppingCostsSection } from './ShoppingCostsSection';
import { ShoppingAssociationsSection } from './ShoppingAssociationsSection';

export function ShoppingItemDetail({ item, list, shopping, tripId, mobile, busy, close, edit, link, toggle, createExpense }: {
  item: ShoppingItem; list: ShoppingList; shopping: ShoppingActions; tripId: number; mobile: boolean; busy: boolean;
  close: () => void; edit: () => void; link: () => void; toggle: () => void;
  createExpense?: () => void;
}) {
  const { text, t, locale } = useShoppingText();
  const muted = mobile ? 'text-m-muted' : 'text-content-muted';
  const money = (n: number) => new Intl.NumberFormat(locale, { style: 'currency', currency: list.currency }).format(n);
  const body = <div className="space-y-4 p-4">
    <div className={`text-body font-semibold [overflow-wrap:anywhere] ${item.purchased ? `line-through ${muted}` : ''}`}>{item.name}</div>
    <div className="flex flex-wrap gap-2"><span className="checklist-badge">{list.name}</span><span className="checklist-badge">{t(`shopping.cat.${item.category}`)}</span><span className="checklist-badge">{text(item.purchased ? 'purchased' : 'remaining')}</span></div>
    {item.description && <p className={`whitespace-pre-wrap text-body ${muted}`}>{item.description}</p>}
    <ShoppingBuyerNames item={item} buyers={shopping.buyers} mobile={mobile} />
    <dl className={`grid grid-cols-2 gap-3 text-caption ${muted}`}>
      <dt>{text('quantity')}</dt><dd className="text-end tabular-nums">{item.quantity}</dd>
      <dt>{text('unitPrice')}</dt><dd className="text-end tabular-nums">{item.expected_price === null ? text('noPrice') : money(item.expected_price)}</dd>
      <dt>{text('total')}</dt><dd className="text-end font-semibold tabular-nums">{item.expected_price === null ? text('noPrice') : money(item.expected_price * item.quantity)}</dd>
    </dl>
    <ShoppingAssociationsSection item={item} shopping={shopping} mobile={mobile} busy={busy} edit={link} />
    <ShoppingCostsSection tripId={tripId} shopping={shopping} item={item} list={list} mobile={mobile} busy={busy} onCreate={createExpense} />
    {item.photos.length > 0 && <div className="flex flex-wrap gap-2">{item.photos.map(photo =>
      <ShoppingPhoto key={photo.id} tripId={tripId} itemId={item.id} photo={photo} name={item.name} />)}</div>}
  </div>;
  const actions = shopping.canEdit && <div className={`mt-auto flex flex-wrap items-center gap-2 border-t p-3 ${mobile ? 'border-m-rowbr' : 'border-edge-faint'}`}>
    <button type="button" disabled={busy} onClick={toggle} className="checklist-nav !w-auto"><span>{item.purchased ? <Undo2 size={14} /> : <Check size={14} />}</span>{text(item.purchased ? 'cancelPurchase' : 'purchased')}</button>
    <button type="button" disabled={busy} onClick={link} className="checklist-nav !w-auto"><Link2 size={14} />{text('addAssociation')}</button>
    <button type="button" disabled={busy} onClick={edit} className="checklist-nav !w-auto"><Pencil size={14} />{t('common.edit')}</button>
  </div>;
  return mobile ? <MSheet open onClose={close} ariaLabel={item.name} className="shopping-mobile">
    <FormSheetHeader icon={ShoppingBag} title={item.name} onClose={close} closeLabel={t('common.close')} />
    <FormSheetBody>{body}{actions}</FormSheetBody>
  </MSheet> : <section className="checklist-card checklist-detail" aria-label={item.name}>
    <div className="checklist-head"><h2 className="checklist-heading flex-1">{item.name}</h2><button type="button" className="shopping-record-action" aria-label={t('common.close')} onClick={close}><X size={16} /></button></div>
    <div className="checklist-scroll">{body}</div>{actions}
  </section>;
}
