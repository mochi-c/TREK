import { BookOpen, Download, Plus, Search, X } from 'lucide-react';
import { useTranslation } from '../../i18n';
import EmptyState from '../shared/EmptyState';
import { TripTabToolbar, TRIP_TAB_HEADER, TRIP_TAB_PRIMARY, TRIP_TAB_SEARCH, TRIP_TAB_TITLE } from '../shared/TripTabChrome';
import { fs } from '../shared/DialogShell';
import { guideButton } from './guideAppearance';

export function GuidePanelHeader({ mobile, canEdit, count, add, importGuide, query, onQuery, inlineAdd }: {
  mobile: boolean; canEdit: boolean; count: number; add: () => void; importGuide: () => void; query: string; onQuery: (query: string) => void; inlineAdd: boolean;
}) {
  const { t } = useTranslation();
  const input = <input type="search" value={query} onChange={event => onQuery(event.target.value)}
    onKeyDown={event => { if (event.key === 'Escape') { onQuery(''); event.currentTarget.blur(); } }}
    placeholder={t('guides.search')} aria-label={t('guides.search')} enterKeyHint="search"
    className={`min-w-0 flex-1 border-0 bg-transparent outline-none ${mobile ? 'text-body text-m-ink placeholder:text-m-faint' : 'text-content placeholder:text-content-faint'}`}
    style={mobile ? undefined : fs(13, 'body')} />;
  if (mobile) return <div className="flex items-center gap-2 wide:max-w-[428px]">
    <div role="search" className="trek-field-focus flex h-11 min-w-0 flex-1 items-center gap-2 rounded-full border border-m-rowbr bg-m-sheetop px-3">
      <Search size={16} className="flex-none text-m-muted" aria-hidden />{input}
    </div>
    {inlineAdd && canEdit && <>
      <button type="button" className={guideButton(true)} aria-label={t('guides.importLink')} onClick={importGuide}><Download size={14} /></button>
      <button type="button" className={`${guideButton(true)} whitespace-nowrap`} onClick={add}><Plus size={14} />{t('guides.add')}</button>
    </>}
  </div>;
  return <div className={TRIP_TAB_HEADER}><TripTabToolbar>
    <h2 className={TRIP_TAB_TITLE}>{t('trip.tabs.guides')}</h2>
    <span className="flex-1" />
    {count > 0 && <label className={TRIP_TAB_SEARCH}>
      <Search size={14} strokeWidth={2} className="flex-none" aria-hidden />{input}
      {query && <button type="button" aria-label={t('common.clear')} title={t('common.clear')} onClick={() => onQuery('')} className="flex-none text-content-faint hover:text-content"><X size={13} /></button>}
    </label>}
    {canEdit && <><span className="mx-0.5 h-[22px] w-px flex-none bg-edge-faint" />
      <button type="button" onClick={importGuide} className="inline-flex h-9 flex-none items-center gap-1.5 rounded-[10px] bg-surface-card px-3.5 font-medium text-content hover:bg-surface-hover"
        style={fs(13, 'body')}><Download size={14} />{t('guides.importLink')}</button>
      <button type="button" onClick={add} className={TRIP_TAB_PRIMARY} style={fs(13, 'body')}><Plus size={14} strokeWidth={2.5} />{t('guides.add')}</button></>}
  </TripTabToolbar></div>;
}

export function GuideEmptyState({ mobile, searching }: { mobile: boolean; searching: boolean }) {
  const { t } = useTranslation();
  const title = t(searching ? 'guides.noResults' : 'guides.empty');
  return mobile ? <div className="flex min-h-full flex-col items-center justify-center px-8 py-10 text-center text-m-muted"><BookOpen size={30} className="mb-2" />
    <p className="text-caption">{title}</p></div> : <EmptyState title={title} />;
}
