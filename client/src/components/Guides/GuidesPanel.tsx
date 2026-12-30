import { useEffect, useEffectEvent, useState } from 'react';
import type { TripGuide } from '@trek/shared';
import { useTranslation } from '../../i18n';
import { TRIP_TAB_CONTENT } from '../shared/TripTabChrome';
import { GuideEditor } from './GuideEditor';
import { GuideDetail } from './GuideDetail';
import { GuideCard } from './GuideCard';
import { GuideEmptyState, GuidePanelHeader } from './GuidePanelChrome';
import { guideError, useGuides } from './useGuides';
import { GuideImport } from './GuideImport';
import type { GuideImportDraft } from './guideImportDraft';

export default function GuidesPanel({ tripId, mobile = false, addSignal = 0, importSignal = 0, inlineAdd = true }: { tripId: number; mobile?: boolean; addSignal?: number; importSignal?: number; inlineAdd?: boolean }) {
  const { t } = useTranslation();
  const guides = useGuides(tripId);
  const [query, setQuery] = useState('');
  const [editor, setEditor] = useState<TripGuide | null | undefined>();
  const [importing, setImporting] = useState(false);
  const [draft, setDraft] = useState<GuideImportDraft>();
  const [detailId, setDetailId] = useState<number>();
  const detail = guides.guides.find(guide => guide.id === detailId);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const openFromHeader = useEffectEvent(() => { if (guides.canEdit) setEditor(null); });
  useEffect(() => {
    let active = true;
    if (addSignal > 0) queueMicrotask(() => { if (active) openFromHeader(); });
    return () => { active = false; };
  }, [addSignal]);
  const importFromHeader = useEffectEvent(() => { if (guides.canEdit) setImporting(true); });
  useEffect(() => {
    let active = true;
    if (importSignal > 0) queueMicrotask(() => { if (active) importFromHeader(); });
    return () => { active = false; };
  }, [importSignal]);
  const needle = query.trim().toLocaleLowerCase();
  const placeNames = new Map(guides.targets.map(place => [place.place_id, place.name]));
  const visible = guides.guides.filter(guide => [guide.title, guide.source_url, guide.content,
    ...guide.place_ids.map(id => placeNames.get(id) ?? '')].join(' ').toLocaleLowerCase().includes(needle));
  const run = async (operation: () => Promise<unknown>) => {
    if (busy) return false;
    setBusy(true); setError('');
    try { await operation(); return true; } catch (error) { setError(guideError(error)); return false; } finally { setBusy(false); }
  };
  const remove = (guide: TripGuide) => {
    if (window.confirm(t('guides.confirmDelete', { name: guide.title }))) void run(() => guides.remove(guide.id))
      .then(done => { if (done) setDetailId(current => current === guide.id ? undefined : current); });
  };
  const muted = mobile ? 'text-m-muted' : 'text-content-muted';
  const cards = visible.map(guide => <GuideCard key={guide.id} guide={guide} mobile={mobile}
    read={() => { setDetailId(guide.id); setError(''); }} />);
  return <div className={mobile ? 'text-m-ink' : 'flex h-full w-full flex-col font-[family-name:var(--font-system)] text-content'}>
    <GuidePanelHeader mobile={mobile} canEdit={guides.canEdit} count={guides.guides.length} add={() => { setDraft(undefined); setEditor(null); }}
      importGuide={() => setImporting(true)} query={query} onQuery={setQuery} inlineAdd={inlineAdd} />
    <div className={mobile ? 'mt-3' : TRIP_TAB_CONTENT}>
    {(error || guides.error) && <p role="alert" className="text-danger">{error || guides.error}</p>}
    {guides.loading && !guides.guides.length && <p role="status" className={`text-body ${muted}`}>{t('common.loading')}</p>}
    {!guides.loading && !visible.length && <GuideEmptyState mobile={mobile} searching={!!needle} />}
    <div className={mobile ? 'columns-2 gap-3' : 'columns-2 gap-3.5 xl:columns-3 2xl:columns-4'}>{cards}</div>
    </div>
    {importing && <GuideImport guides={guides} mobile={mobile} close={() => setImporting(false)}
      done={draft => { setDraft(draft); setImporting(false); setEditor(null); }} />}
    {editor !== undefined && <GuideEditor key={editor?.id ?? 'new'} guide={editor} guides={guides} mobile={mobile}
      initialDraft={draft} close={() => { setDraft(undefined); setEditor(undefined); }} />}
    {detail && editor === undefined && <GuideDetail guide={detail} guides={guides} mobile={mobile} close={() => setDetailId(undefined)}
      edit={() => setEditor(detail)} remove={() => remove(detail)} run={run} error={error} busy={busy} />}
  </div>;
}
