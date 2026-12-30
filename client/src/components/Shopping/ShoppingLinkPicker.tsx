import { LinkedRecordPicker, type LinkedRecordOption } from '../shared/LinkedRecordPicker';
import { useShoppingText } from './useShopping';

/** The expense dropdown on desktop and its native inline picker on phone. */
export function ShoppingLinkPicker({ options, onChange, mobile = false, disabled = false }: {
  options: LinkedRecordOption[];
  onChange: (value: string | number) => void | boolean | Promise<boolean>;
  mobile?: boolean;
  disabled?: boolean;
}) {
  const { text, t } = useShoppingText();
  return <LinkedRecordPicker options={options} onChange={onChange} mobile={mobile} disabled={disabled}
    label={text('addAssociation')} mobileLabel={t('files.link')} searchLabel={text('search')}
    searchPlaceholder={t('common.search')} emptyLabel={text('emptyFiltered')} />;
}
