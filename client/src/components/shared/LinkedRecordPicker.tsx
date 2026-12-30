import { useState, type ComponentProps } from 'react';
import { ChevronRight, Link2, Search } from 'lucide-react';
import CustomSelect from './CustomSelect';
import { AddFieldButton } from '../../mobile/screens/trip/sheets/PlSheetChrome';

export type LinkedRecordOption = NonNullable<ComponentProps<typeof CustomSelect>['options']>[number] & {
  detail?: string; amount?: string;
};

/** Searchable desktop dropdown and native inline phone picker for linked records. */
export function LinkedRecordPicker({ options, onChange, mobile = false, disabled = false, label, mobileLabel = label, searchLabel, searchPlaceholder, emptyLabel }: {
  options: LinkedRecordOption[];
  onChange: (value: string | number) => void | boolean | Promise<boolean>;
  mobile?: boolean; disabled?: boolean; label: string; mobileLabel?: string;
  searchLabel: string; searchPlaceholder: string; emptyLabel: string;
}) {
  const [picking, setPicking] = useState(false);
  const [query, setQuery] = useState('');
  const unavailable = disabled || !options.length;
  if (!mobile) return <CustomSelect value="" ariaLabel={label} placeholder={label}
    searchable disabled={unavailable} options={options} onChange={value => { void onChange(value); }}
    style={{ minWidth: 0 }} />;
  const needle = query.trim().toLocaleLowerCase();
  const offered = options.filter(option => `${option.label} ${option.searchLabel ?? ''} ${option.badge ?? ''}`.toLocaleLowerCase().includes(needle));
  return <>
    <AddFieldButton icon={Link2} label={mobileLabel} ariaLabel={label} disabled={unavailable}
      pressed={picking} ariaExpanded={picking} onClick={() => setPicking(value => !value)} />
    {picking && <div className="col-span-full rounded-[13px] border border-m-rowbr bg-m-ic p-1">
      <div className="mx-1 mb-1 mt-1 flex items-center gap-2 rounded-[10px] bg-m-ic px-[10px] py-[7px] trek-field-focus">
        <Search size={13} className="flex-none text-m-faint" />
        <input aria-label={searchLabel} placeholder={searchPlaceholder} value={query} enterKeyHint="search"
          onChange={event => setQuery(event.target.value)}
          className="min-w-0 flex-1 bg-transparent text-[0.78125rem] text-m-ink outline-none placeholder:text-m-faint" />
      </div>
      <div className="flex max-h-[232px] flex-col overflow-y-auto">
        {offered.map(option => <button key={option.value} type="button" disabled={disabled}
          className="flex w-full items-center gap-[10px] rounded-[10px] px-[10px] py-2 text-start active:bg-m-ic disabled:opacity-40"
          onClick={() => { void (async () => {
            if (await onChange(option.value) !== false) { setPicking(false); setQuery(''); }
          })(); }}>
          {option.icon}
          <span className="min-w-0 flex-1">
            <span dir="auto" className="block truncate text-[0.78125rem] font-medium text-m-ink">{option.label}</span>
            {(option.detail ?? option.badge) && <span className="block truncate font-geist text-[0.65625rem] text-m-faint">{option.detail ?? option.badge}</span>}
          </span>
          {option.amount && <span className="flex-none font-geist text-[0.71875rem] tabular-nums text-m-muted">{option.amount}</span>}
          <ChevronRight size={13} className="flex-none text-m-faint" />
        </button>)}
        {!offered.length && <p className="px-[10px] py-[10px] text-center text-caption text-m-faint">{emptyLabel}</p>}
      </div>
    </div>}
  </>;
}
