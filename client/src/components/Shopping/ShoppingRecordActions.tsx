import type { ReactNode } from 'react';
import '../shared/checklistChrome.css';

/** The independent right-hand action rail used by the native expense ledger. */
export function ShoppingRecordActions({ mobile, label, children }: {
  mobile: boolean; label: string; children: ReactNode;
}) {
  return <div role="group" aria-label={label} className={`shopping-record-actions ${mobile ? 'shopping-mobile' : ''}`}>{children}</div>;
}

export const shoppingRecordAction = (mobile: boolean) => `shopping-record-action ${mobile ? 'm-round-control' : ''}`;
