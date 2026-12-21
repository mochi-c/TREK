import type { ReactNode } from 'react';
import { MapPin, Receipt } from 'lucide-react';
import { useTripStore } from '../../store/tripStore';
import { formatMoney } from '../../utils/formatters';
import type { ShoppingItem } from '@trek/shared';
import type { ShoppingActions } from './useShopping';
import { useShoppingText } from './useShopping';
import { ShoppingBuyerNames } from './ShoppingBuyers';
import { ShoppingPhoto } from './ShoppingPhoto';
import { itemTargets } from './shoppingModel';
import { shoppingCategoryMeta } from './shoppingAppearance';
import '../shared/checklistChrome.css';

/** Shared list/place row. Body opens details; independent trailing buttons own edits. */
export function ShoppingItemRow({ item, shopping, tripId, mobile, amount, actions, divider = false, selected = false, onSelect, listName }: {
  item: ShoppingItem; shopping: ShoppingActions; tripId: number; mobile: boolean; amount: string;
  actions: ReactNode; divider?: boolean; selected?: boolean; onSelect?: () => void; listName?: string;
}) {
  const { t, text, locale } = useShoppingText();
  const expense = useTripStore(s => s.budgetItems.find(b => b.id === item.budget_item_id));
  const currency = useTripStore(s => s.trip?.currency || 'EUR');
  const meta = shoppingCategoryMeta(item.category);
  return <div data-shopping-item-id={item.id} className={`${divider ? 'checklist-row--divider' : ''} ${item.purchased ? 'checklist-row--done' : ''}`}>
    <div className={`checklist-row ${onSelect ? 'checklist-row--interactive' : ''} ${selected ? 'checklist-row--selected' : ''}`}>
      <div className="min-w-0 flex-1" role={onSelect ? 'button' : undefined} data-no-press
        tabIndex={onSelect ? 0 : undefined} aria-label={onSelect ? `${text('itemName')}: ${item.name}` : undefined}
        onClick={onSelect} onKeyDown={onSelect ? e => {
          if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onSelect(); }
        } : undefined}>
        <div className="checklist-row-title">{listName ? `${item.name} × ${item.quantity}` : <>{item.name} <span className={mobile ? 'text-caption text-m-faint' : 'text-caption text-content-faint'}>× {item.quantity}</span></>}</div>
        {item.description && <p className="checklist-row-note line-clamp-2">{item.description}</p>}
        <div className="checklist-row-facts">
          <span className="checklist-badge"><span className="size-1.5 shrink-0 rounded-full" style={{ background: meta.color }} />{listName ? `${listName} · ${t(`shopping.cat.${item.category}`)}` : t(`shopping.cat.${item.category}`)}</span>
          <span className="checklist-badge tabular-nums">{amount}</span>
          {expense && <span className="checklist-badge"><Receipt size={10} />{expense.name} · {formatMoney(expense.total_price, expense.currency || currency, locale)}</span>}
          {itemTargets(item, shopping.targets).map(target => <span className="checklist-badge" key={target.place_id}><MapPin size={10} />{target.name}</span>)}
        </div>
        <div className="mt-1"><ShoppingBuyerNames item={item} buyers={shopping.buyers} mobile={mobile} /></div>
      </div>
      {actions}
    </div>
    {item.photos?.length > 0 && <div className="flex flex-wrap gap-2 px-3 pb-3">{item.photos.map(photo =>
      <ShoppingPhoto key={photo.id} tripId={tripId} itemId={item.id} photo={photo} name={item.name} />)}</div>}
  </div>;
}
