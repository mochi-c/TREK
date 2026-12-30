import type { ShoppingAssociation, ShoppingItem, ShoppingList, ShoppingTarget } from '@trek/shared';

export const associationKey = (link: ShoppingAssociation) => String(link.place_id);
/** Validate the entered decimal without silently converting an invalid pasted value. */
export function shoppingInputMinor(raw: string, scale: number) {
  const trimmed = raw.trim();
  if (trimmed === '') return null;
  if (!/^(?:\d+(?:[.,]\d*)?|[.,]\d+)$/.test(trimmed)) return NaN;
  const value = Number(trimmed.replace(',', '.'));
  const minor = Math.round(value * scale);
  return Number.isFinite(value) && value >= 0 && Number.isSafeInteger(minor) &&
    Math.abs(value * scale - minor) <= 0.000001 ? minor : NaN;
}
export function itemTargets(item: ShoppingItem, targets: ShoppingTarget[]) {
  return item.associations.flatMap(link => {
    const target = targets.find(t => t.place_id === link.place_id);
    return target ? [target] : [];
  });
}
export function shoppingTotals(items: ShoppingItem[], list: ShoppingList) {
  const digits = new Intl.NumberFormat('en', { style: 'currency', currency: list.currency }).resolvedOptions().maximumFractionDigits;
  const scale = 10 ** digits;
  const total = items.reduce((sum, i) => sum + (i.expected_price === null ? 0 : Math.round(i.expected_price * scale) * i.quantity), 0);
  const remaining = items.filter(i => !i.purchased).reduce((sum, i) => sum + (i.expected_price === null ? 0 : Math.round(i.expected_price * scale) * i.quantity), 0);
  return { total: total / scale, remaining: remaining / scale, done: items.filter(i => i.purchased).length, unpriced: items.filter(i => i.expected_price === null).length };
}
