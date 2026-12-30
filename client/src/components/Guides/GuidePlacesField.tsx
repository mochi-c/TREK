import { ArrowUpRight, Link2Off, MapPin } from 'lucide-react';
import type { GuidesState } from '@trek/shared';
import { useTranslation } from '../../i18n';
import { LinkedRecordAction, LinkedRecordRow } from '../shared/LinkedRecordRow';
import { LinkedRecordPicker } from '../shared/LinkedRecordPicker';

/** Draft and saved associations use the same rows and the shopping picker. */
export function GuidePlacesField({ targets, placeIds, onChange, onOpen, mobile, busy = false }: {
  targets: GuidesState['targets']; placeIds: number[]; onChange?: (ids: number[]) => void | Promise<boolean>;
  onOpen?: (id: number) => void; mobile: boolean; busy?: boolean;
}) {
  const { t } = useTranslation();
  return <div className="space-y-2">
    {placeIds.map(id => {
      const target = targets.find(place => place.place_id === id);
      return target && <LinkedRecordRow key={id} name={target.name} icon={<MapPin size={14} />} mobile={mobile} whiteButtons
        onEdit={onOpen ? () => onOpen(id) : undefined} editLabel={`${t('guides.openPlace')} ${target.name}`} disabled={busy}>
        {onOpen && !mobile && <LinkedRecordAction label={`${t('guides.openPlace')} ${target.name}`} icon={<ArrowUpRight size={14} />}
          mobile={mobile} whiteButtons customTooltips={!mobile} disabled={busy} onClick={() => onOpen(id)} />}
        {onChange && <LinkedRecordAction label={`${t('guides.unlink')} ${target.name}`} icon={<Link2Off size={14} />}
          mobile={mobile} whiteButtons customTooltips={!mobile} disabled={busy}
          onClick={() => { void onChange(placeIds.filter(place => place !== id)); }} />}
      </LinkedRecordRow>;
    })}
    {onChange && <LinkedRecordPicker mobile={mobile} disabled={busy} label={t('guides.linkPlace')}
      searchLabel={t('common.search')} searchPlaceholder={t('common.search')} emptyLabel={t('guides.noPlaceResults')}
      options={targets.filter(target => !placeIds.includes(target.place_id)).map(target => ({
        value: target.place_id, label: target.name, icon: <MapPin size={13} />,
      }))}
      onChange={value => onChange([...placeIds, Number(value)])} />}
    {!targets.length && <p className={mobile ? 'text-caption text-m-muted' : 'text-caption text-content-muted'}>{t('guides.noPlaces')}</p>}
  </div>;
}
