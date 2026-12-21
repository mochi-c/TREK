import { Check, Users } from 'lucide-react';
import type { ShoppingBuyer, ShoppingItem } from '@trek/shared';
import GuestBadge from '../shared/GuestBadge';
import { fs } from '../shared/DialogShell';
import { SPLIT_COLORS } from '../Budget/BudgetPanel.constants';
import { useShoppingText } from './useShopping';

export function shoppingBuyerNames(item: ShoppingItem, buyers: ShoppingBuyer[], unnamed: (id: number) => string) {
  return item.buyer_ids.map(id => buyers.find(buyer => buyer.id === id)?.name ?? unnamed(id));
}

export function ShoppingBuyerNames({ item, buyers, mobile }: {
  item: ShoppingItem; buyers: ShoppingBuyer[]; mobile: boolean;
}) {
  const { text } = useShoppingText();
  const names = shoppingBuyerNames(item, buyers, id => text('buyerUnknown', { id }));
  return <span className={`inline-flex max-w-full items-start gap-1 text-caption ${mobile ? 'text-m-muted' : 'text-content-muted'}`}>
    <Users size={12} className="mt-0.5 shrink-0" />
    <span className="[overflow-wrap:anywhere]">{text('buyers')}: {names.join(' · ')}</span>
  </span>;
}

/** Same checkbox, member colours and guest badge as native expense participants. */
export function ShoppingBuyerPicker({ buyers, selected, onChange, mobile, busy }: {
  buyers: ShoppingBuyer[]; selected: number[]; onChange: (ids: number[]) => void; mobile: boolean; busy: boolean;
}) {
  const { text } = useShoppingText();
  return <div role="group" aria-label={text('buyers')}>
    <div className={`divide-y overflow-hidden border ${mobile ? 'divide-m-rowbr rounded-[13px] border-m-rowbr bg-m-ic' : 'divide-edge-faint rounded-[12px] border-edge-faint bg-surface-card'}`}>
      {buyers.map((buyer, index) => {
        const on = selected.includes(buyer.id);
        const color = SPLIT_COLORS[index % SPLIT_COLORS.length];
        return <button key={buyer.id} type="button" role="checkbox" aria-checked={on} aria-label={buyer.name}
          disabled={busy} onClick={() => onChange(on ? selected.filter(id => id !== buyer.id) : [...selected, buyer.id])}
          className={`flex min-h-[48px] w-full items-center gap-2.5 px-3 py-1.5 text-start disabled:opacity-50 ${mobile ? 'text-m-ink' : 'text-content'}`}>
          <span className={`inline-flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-[5px] border ${on ? (mobile ? 'border-m-act bg-m-act text-m-actfg' : 'border-accent bg-accent text-accent-text') : (mobile ? 'border-m-rowbr' : 'border-edge')}`}>
            {on && <Check size={12} strokeWidth={3} />}
          </span>
          <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full font-semibold text-white"
            style={{ ...fs(11.5), background: color.gradient, opacity: on ? 1 : 0.45 }}>{buyer.name.slice(0, 2).toUpperCase()}</span>
          <span className="min-w-0 flex-1 [overflow-wrap:anywhere]" style={fs(13, 'body')}>{buyer.name}</span>
          {buyer.is_guest && <GuestBadge size="xs" />}
          {!buyer.current && <span className="text-caption">{text('buyerFormer')}</span>}
        </button>;
      })}
    </div>
    <p className={`mt-2 text-caption ${mobile ? 'text-m-muted' : 'text-content-faint'}`}>{text(selected.length ? 'buyersHint' : 'buyersRequired')}</p>
  </div>;
}
