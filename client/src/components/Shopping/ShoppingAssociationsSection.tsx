import { useState } from 'react';
import { Link2Off, MapPin, Pencil } from 'lucide-react';
import type { ShoppingItem } from '@trek/shared';
import { CardHead } from '../shared/dialogParts';
import { fs } from '../shared/DialogShell';
import { LinkedRecordAction, LinkedRecordRow } from '../shared/LinkedRecordRow';
import { useToast } from '../shared/Toast';
import { AddFieldButton, FormSheetSection } from '../../mobile/screens/trip/sheets/PlSheetChrome';
import { ShoppingLinkPicker } from './ShoppingLinkPicker';
import { itemTargets } from './shoppingModel';
import { useShoppingText, type ShoppingActions } from './useShopping';

/** Activity links use the same record rows and actions as linked expenses. */
export function ShoppingAssociationsSection({ item, shopping, mobile, busy, edit }: {
  item: ShoppingItem; shopping: ShoppingActions; mobile: boolean; busy: boolean; edit: () => void;
}) {
  const { text, t } = useShoppingText();
  const toast = useToast();
  const [working, setWorking] = useState(false);
  const current = shopping.items.find(record => record.id === item.id) ?? item;
  const linked = itemTargets(current, shopping.targets);
  const unlinked = shopping.targets.filter(target => !current.associations.some(link => link.place_id === target.place_id));
  const disabled = !shopping.canEdit || busy || working;
  const save = async (placeId: number, add: boolean) => {
    if (disabled) return false;
    setWorking(true);
    try {
      const associations = current.associations.filter(link => link.place_id !== placeId);
      if (add) associations.push({ place_id: placeId });
      await shopping.saveItem(current.list_id, current.id, { associations });
      return true;
    } catch {
      toast.error(t('common.unknownError'));
      return false;
    } finally { setWorking(false); }
  };
  const body = <>
    {linked.length > 0 && <div className="mb-2 flex flex-col gap-[6px]">
      {linked.map(target => <LinkedRecordRow key={target.place_id} name={target.name} icon={<MapPin size={mobile ? 15 : 14} />}
        mobile={mobile} whiteButtons onEdit={edit} editLabel={text('editNamed', { name: target.name })} disabled={disabled}>
        {!mobile && <LinkedRecordAction label={text('editNamed', { name: target.name })} icon={<Pencil size={13} />}
          onClick={edit} disabled={disabled} whiteButtons customTooltips />}
        <LinkedRecordAction label={`${text('removeAssociation')} ${target.name}`} icon={<Link2Off size={mobile ? 14 : 13} />}
          onClick={() => { void save(target.place_id, false); }} mobile={mobile} disabled={disabled} whiteButtons customTooltips={!mobile} />
      </LinkedRecordRow>)}
    </div>}
    <div className="grid grid-cols-2 gap-2">
      {mobile ? <AddFieldButton icon={MapPin} label={t('common.edit')} ariaLabel={text('associations')} onClick={edit} disabled={disabled} />
        : <button type="button" onClick={edit} disabled={disabled} aria-label={text('associations')}
          className="border border-transparent bg-surface-card text-content shadow-sm ring-1 ring-edge-faint transition-colors hover:bg-surface-hover"
          style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, padding: '8px 13px', borderRadius: 10,
            ...fs(13, 'body'), fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}><Pencil size={14} />{t('common.edit')}</button>}
      <ShoppingLinkPicker mobile={mobile} disabled={disabled} options={unlinked.map(target => ({
        value: target.place_id, label: target.name, icon: <MapPin size={13} />,
      }))} onChange={value => save(Number(value), true)} />
    </div>
    {!linked.length && <p className={mobile ? 'mt-2 text-caption leading-snug text-m-muted' : 'text-content-faint'}
      style={mobile ? undefined : { ...fs(11), marginTop: 6 }}>{text(shopping.targets.length ? 'addAssociation' : 'noPlaces')}</p>}
  </>;
  return <section aria-label={text('associations')}>
    {mobile ? <FormSheetSection title={text('associations')} className="mt-4">{body}</FormSheetSection>
      : <div className="space-y-3"><CardHead icon={<MapPin size={16} strokeWidth={2} />} title={text('associations')} />{body}</div>}
  </section>;
}
