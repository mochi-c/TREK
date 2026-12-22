import { useState } from 'react';
import { BookOpen, Link2Off } from 'lucide-react';
import type { TripGuide } from '@trek/shared';
import { useTranslation } from '../../i18n';
import { DialogSection } from '../shared/DialogShell';
import { LinkedRecordAction, LinkedRecordRow } from '../shared/LinkedRecordRow';
import { LinkedRecordPicker } from '../shared/LinkedRecordPicker';
import { AddRowButton, CardHead, PANEL } from '../shared/dialogParts';
import { AddFieldButton, FormSheetSection } from '../../mobile/screens/trip/sheets/PlSheetChrome';
import { GuideEditor } from './GuideEditor';
import { GuideDetail } from './GuideDetail';
import { guideError, useGuides } from './useGuides';

export function GuidePlaceSection({ tripId, placeId, mobile = false, hideWhenEmpty = false }: {
  tripId: number; placeId: number; mobile?: boolean; hideWhenEmpty?: boolean;
}) {
  const { t } = useTranslation();
  const guides = useGuides(tripId);
  const [editor, setEditor] = useState<TripGuide | null | undefined>();
  const [detailId, setDetailId] = useState<number>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const linked = guides.guides.filter(guide => guide.place_ids.includes(placeId));
  const unlinked = guides.guides.filter(guide => !guide.place_ids.includes(placeId));
  const detail = guides.guides.find(guide => guide.id === detailId);
  if (hideWhenEmpty && !linked.length && editor === undefined && !detail) return null;
  const run = async (operation: () => Promise<unknown>) => {
    if (busy) return false;
    setBusy(true); setError('');
    try { await operation(); return true; } catch (error) { setError(guideError(error)); return false; } finally { setBusy(false); }
  };
  const body = <div className="space-y-3">
    {(error || guides.error) && <p role="alert" className="text-danger">{error || guides.error}</p>}
    {linked.map(guide => <LinkedRecordRow key={guide.id} name={guide.title} mobile={mobile} icon={<BookOpen size={14} />} whiteButtons
      onEdit={() => setDetailId(guide.id)} editLabel={`${t('guides.read')} ${guide.title}`}>
      {!mobile && <LinkedRecordAction label={`${t('guides.read')} ${guide.title}`} icon={<BookOpen size={14} />} whiteButtons customTooltips onClick={() => setDetailId(guide.id)} />}
      {guides.canEdit && <LinkedRecordAction label={`${t('guides.unlink')} ${guide.title}`} icon={<Link2Off size={14} />} mobile={mobile} disabled={busy}
        whiteButtons customTooltips={!mobile}
        onClick={() => { void run(() => guides.link(guide.id, guide.place_ids.filter(id => id !== placeId))); }} />}
    </LinkedRecordRow>)}
    {guides.canEdit && <div className="grid grid-cols-2 gap-2">
      {mobile ? <AddFieldButton icon={BookOpen} label={t('common.create')} ariaLabel={t('guides.add')} disabled={busy} onClick={() => setEditor(null)} />
        : <AddRowButton raised disabled={busy} onClick={() => setEditor(null)}>{t('guides.add')}</AddRowButton>}
      <LinkedRecordPicker label={t('guides.linkExisting')} mobileLabel={t('files.link')} mobile={mobile} disabled={busy}
        searchLabel={t('guides.search')} searchPlaceholder={t('common.search')} emptyLabel={t('guides.noResults')}
        options={unlinked.map(guide => ({ value: guide.id, label: guide.title, icon: <BookOpen size={13} /> }))}
        onChange={value => {
          const guide = unlinked.find(guide => guide.id === Number(value));
          return guide ? run(() => guides.link(guide.id, [...guide.place_ids, placeId])) : false;
        }} />
    </div>}
    {!linked.length && <p className={mobile ? 'text-caption text-m-muted' : 'text-caption text-content-muted'}>{t('guides.noLinked')}</p>}
    {detail && editor === undefined && <GuideDetail guide={detail} guides={guides} mobile={mobile} close={() => setDetailId(undefined)} edit={() => setEditor(detail)}
      remove={() => { if (window.confirm(t('guides.confirmDelete', { name: detail.title }))) void run(() => guides.remove(detail.id)).then(done => { if (done) setDetailId(undefined); }); }}
      run={run} error={error} busy={busy} />}
    {editor !== undefined && <GuideEditor guide={editor} guides={guides} mobile={mobile} initialPlaces={[placeId]} close={() => setEditor(undefined)} />}
  </div>;
  return mobile ? <FormSheetSection title={t('trip.tabs.guides')} className="mt-4">{body}</FormSheetSection>
    : hideWhenEmpty ? <DialogSection icon={BookOpen} label={t('trip.tabs.guides')} className="flex-none">{body}</DialogSection>
      : <div className={PANEL}><CardHead icon={<BookOpen size={16} />} title={t('trip.tabs.guides')} />{body}</div>;
}
