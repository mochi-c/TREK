import { useState } from 'react';
import { Banknote, Users } from 'lucide-react';
import type { ShoppingItem, ShoppingList } from '@trek/shared';
import { DialogSection } from '../shared/DialogShell';
import { INPUT, LABEL } from '../shared/dialogParts';
import { NumericInput } from '../shared/NumericInput';
import { FIELD_CLS, FORM_LABEL_CLS, FormSheetSection } from '../../mobile/screens/trip/sheets/PlSheetChrome';
import { ShoppingEditorFrame } from './ShoppingEditor';
import { SHOPPING_FORM_GROUP } from './shoppingAppearance';
import { ShoppingBuyerPicker } from './ShoppingBuyers';
import { useShoppingText, type ShoppingActions } from './useShopping';
import { shoppingInputMinor } from './shoppingModel';

/** Confirm buyers, quantity, price and completion in one write. */
export function ShoppingPurchaseEditor({ shopping, item, list, mobile, close, onPurchased }: {
  shopping: ShoppingActions; item: ShoppingItem; list: ShoppingList; mobile: boolean; close: () => void;
  onPurchased?: (item: ShoppingItem) => void;
}) {
  const { text, t, locale } = useShoppingText();
  const [form, setForm] = useState({
    quantity: String(item.quantity), amount: item.expected_price === null ? '' : String(item.expected_price),
    source: 'unit' as 'unit' | 'total', buyerIds: item.buyer_ids,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const digits = new Intl.NumberFormat(locale, { style: 'currency', currency: list.currency }).resolvedOptions().maximumFractionDigits;
  const scale = 10 ** digits;
  const quantity = Number(form.quantity);
  const quantityValid = /^\d+$/.test(form.quantity) && Number.isInteger(quantity) && quantity >= 1 && quantity <= 9999;
  const enteredMinor = shoppingInputMinor(form.amount, scale);
  const unitMinor = enteredMinor === null ? null
    : form.source === 'unit' ? enteredMinor : quantityValid ? Math.round(enteredMinor / quantity) : NaN;
  const totalMinor = unitMinor === null ? null : quantityValid ? unitMinor * quantity : NaN;
  const priceValid = unitMinor === null || (Number.isSafeInteger(unitMinor) && unitMinor <= 100000000 * scale &&
    Number.isSafeInteger(totalMinor));
  const valid = quantityValid && priceValid && form.buyerIds.length > 0;
  const decimal = (minor: number | null) => minor === null || !Number.isFinite(minor) ? '' : (minor / scale).toFixed(digits);
  const unitAmount = form.source === 'unit' ? form.amount : decimal(unitMinor);
  const totalAmount = form.source === 'total' ? form.amount : decimal(totalMinor);
  const rounding = form.source === 'total' && priceValid && enteredMinor !== null && totalMinor !== enteredMinor;
  const price = unitMinor === null ? null : unitMinor / scale;
  const money = (value: number) => new Intl.NumberFormat(locale, { style: 'currency', currency: list.currency }).format(value);
  const normalizeTotal = () => {
    if (form.source === 'total' && quantityValid && priceValid) {
      setForm(previous => ({ ...previous, source: 'unit', amount: decimal(unitMinor) }));
    }
  };
  const input = mobile ? FIELD_CLS : INPUT;
  const label = mobile ? FORM_LABEL_CLS : LABEL;
  const body = <>
    <p className={`mb-3 text-body font-semibold ${mobile ? 'text-m-ink' : 'text-content'}`}>{item.name}</p>
    <label className={`mb-3 block ${label}`}>{text('quantity')}
      <NumericInput className={input} sanitize={false} aria-invalid={!quantityValid} disabled={busy}
        min={1} max={9999} value={form.quantity} onValueChange={value => {
          // Changing quantity keeps the current unit price and recalculates total.
          setForm(previous => ({ ...previous, quantity: value, source: 'unit', amount: unitAmount }));
        }} />
    </label>
    <div className="grid grid-cols-2 items-end gap-3">
      <label className={label}>{text('purchaseUnitPrice')} · {list.currency}
        <NumericInput className={input} sanitize={false} aria-invalid={!priceValid} autoFocus disabled={busy}
          mode="decimal" min={0} max={100000000} step={1 / scale} value={unitAmount}
          onValueChange={amount => setForm(previous => ({ ...previous, amount, source: 'unit' }))} />
      </label>
      <label className={label}>{t('shopping.totalSpent')} · {list.currency}
        <NumericInput className={input} sanitize={false} aria-invalid={!priceValid} disabled={busy}
          mode="decimal" min={0} step={1 / scale} value={totalAmount} onBlur={normalizeTotal}
          onValueChange={amount => setForm(previous => ({ ...previous, amount, source: 'total' }))} />
      </label>
    </div>
    <p className={`mt-3 text-body font-semibold ${mobile ? 'text-m-ink' : 'text-content'}`}>
      {t('shopping.totalSpent')}: {totalMinor === null || !priceValid || !quantityValid ? text('noPrice') : money(totalMinor / scale)}
    </p>
    {rounding && <p role="status" className={`mt-2 text-caption ${mobile ? 'text-m-muted' : 'text-content-faint'}`}>
      {text('purchaseRounding', { digits, total: money(totalMinor! / scale) })}
    </p>}
    <p className={`mt-2 text-caption ${mobile ? 'text-m-muted' : 'text-content-faint'}`}>{text('purchaseHint')}</p>
  </>;
  return <ShoppingEditorFrame mobile={mobile} title={text('completePurchase')} close={() => { if (!busy) close(); }}
    busy={busy} saveDisabled={!valid || !shopping.canEdit} state={form} save={() => {
      if (busy || !valid || !shopping.canEdit) return;
      setBusy(true); setError('');
      normalizeTotal();
      void shopping.saveItem(item.list_id, item.id, {
        buyer_ids: form.buyerIds, quantity, expected_price: price, purchased: true,
      }).then(saved => { if (onPurchased) onPurchased(saved); else close(); })
        .catch((e: unknown) => {
          const failure = e as { response?: { data?: { error?: string } }; message?: string };
          setError(failure.response?.data?.error ?? failure.message ?? text('error'));
        }).finally(() => setBusy(false));
    }}>
    {(error || !valid) && <p role="alert" className="text-danger">{error ||
      (!form.buyerIds.length ? text('buyersRequired') : !quantityValid ? text('purchaseQuantityInvalid') : text('purchasePriceInvalid', { digits }))}</p>}
    {mobile ? <FormSheetSection title={text('purchaseUnitPrice')}>{body}</FormSheetSection>
      : <DialogSection icon={Banknote} label={text('purchaseUnitPrice')} className={SHOPPING_FORM_GROUP}>{body}</DialogSection>}
    {mobile ? <FormSheetSection title={`${text('buyers')} *`}>
      <ShoppingBuyerPicker buyers={shopping.buyers.filter(buyer => buyer.current || item.buyer_ids.includes(buyer.id))}
        selected={form.buyerIds} onChange={buyerIds => setForm(previous => ({ ...previous, buyerIds }))} mobile busy={busy} />
    </FormSheetSection> : <DialogSection icon={Users} label={`${text('buyers')} *`} className={SHOPPING_FORM_GROUP}>
      <ShoppingBuyerPicker buyers={shopping.buyers.filter(buyer => buyer.current || item.buyer_ids.includes(buyer.id))}
        selected={form.buyerIds} onChange={buyerIds => setForm(previous => ({ ...previous, buyerIds }))} mobile={false} busy={busy} />
    </DialogSection>}
  </ShoppingEditorFrame>;
}
