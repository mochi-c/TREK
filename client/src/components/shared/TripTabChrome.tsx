import type { ReactNode } from 'react';

/** Page chrome shared by Files, Transports, Bookings, Lists and Guides. */
export const TRIP_TAB_HEADER = 'flex-none px-7 pt-6 max-md:px-4 max-md:pt-4';
export const TRIP_TAB_CONTENT = 'min-h-0 flex-1 overflow-y-auto px-7 pb-20 pt-6 max-md:px-4';
export const TRIP_TAB_TITLE = 'm-0 shrink-0 text-subtitle font-semibold tracking-[-0.01em] text-content';
export const TRIP_TAB_PRIMARY = 'inline-flex h-9 flex-none items-center gap-1.5 rounded-[10px] bg-accent px-3.5 font-medium text-accent-text hover:opacity-90';
export const TRIP_TAB_SEARCH = 'flex h-9 w-[200px] items-center gap-2 rounded-[10px] bg-surface-card px-3 text-content-faint focus-within:ring-2 focus-within:ring-accent';
export const TRIP_TAB_CARD_GRID = 'grid gap-3.5 [grid-template-columns:repeat(auto-fill,minmax(max(300px,calc((100%_-_42px)/4)),1fr))]';
export const TRIP_TAB_CARD = 'group flex cursor-pointer flex-col overflow-hidden rounded-2xl border bg-surface-secondary transition-shadow hover:shadow-md';
export const TRIP_TAB_CARD_HEAD = 'flex items-center gap-2 border-b border-edge-faint px-3 py-2.5';
export const TRIP_TAB_CARD_BODY = 'flex flex-1 flex-col gap-2 px-3 pb-3 pt-2.5';

export function TripTabToolbar({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap items-center gap-2.5 rounded-[18px] bg-surface-tertiary py-3 ps-[22px] pe-3">{children}</div>;
}
