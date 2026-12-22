import { useRef, useState } from 'react';
import { GUIDE_CONTENT_MAX, guideWriteSchema, type GuideWrite, type TripGuide } from '@trek/shared';
import { BookOpen, FileUp, Link2, MapPin, Images } from 'lucide-react';
import { useTranslation } from '../../i18n';
import { INPUT, TEXTAREA, LABEL } from '../shared/dialogParts';
import { DialogSection } from '../shared/DialogShell';
import { FIELD_CLS, FIELD_AREA_CLS, FORM_LABEL_CLS, FormSheetSection } from '../../mobile/screens/trip/sheets/PlSheetChrome';
import { GuideFrame } from './GuideFrame';
import { GuideContent } from './GuideContent';
import { GuidePlacesField } from './GuidePlacesField';
import { guideError, type GuideActions } from './useGuides';
import { GuidePhotosField } from './GuidePhotosField';
import { useGuideDraftPhotos } from './useGuideDraftPhotos';
import type { GuideImportDraft } from './guideImportDraft';

function initialForm(guide: TripGuide | null, places: number[]): GuideWrite {
  return { title: guide?.title ?? '', source_url: guide?.source_url ?? '',
    content: guide?.content ?? '', place_ids: guide?.place_ids ?? places, photo_ids: guide?.photos.map(photo => photo.id) ?? [] };
}

export function GuideEditor({ guides, guide, mobile = false, initialPlaces = [], initialDraft, close }: {
  guides: GuideActions; guide: TripGuide | null; mobile?: boolean; initialPlaces?: number[]; initialDraft?: GuideImportDraft; close: () => void;
}) {
  const { t } = useTranslation();
  const [form, setForm] = useState(() => initialDraft?.form ?? initialForm(guide, initialPlaces));
  const [preview, setPreview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const photos = useGuideDraftPhotos(form, setForm, setError, t('guides.photosInvalid'), initialDraft?.files);
  const input = mobile ? FIELD_CLS : INPUT;
  const label = mobile ? FORM_LABEL_CLS : LABEL;
  const save = async () => {
    if (busy) return;
    const checked = guideWriteSchema.safeParse(form);
    if (!checked.success) { setError(checked.error.issues.map(issue => issue.message).join('; ')); return; }
    setBusy(true); setError('');
    try {
      if (photos.files.length) await guides.saveMedia(guide?.id ?? null, checked.data, photos.files);
      else await guides.save(guide?.id ?? null, checked.data);
      close();
    }
    catch (error) { setError(guideError(error)); } finally { setBusy(false); }
  };
  const importFile = async (file?: File) => {
    if (!file) return;
    if (!/\.(md|markdown|txt)$/i.test(file.name) || file.size > GUIDE_CONTENT_MAX) { setError(t('guides.importError')); return; }
    setBusy(true); setError('');
    try {
      const content = await file.text();
      if (content.length > GUIDE_CONTENT_MAX) throw new Error(t('guides.importError'));
      setForm(value => ({ ...value, content,
        title: value.title || file.name.replace(/\.[^.]+$/, '').slice(0, 200) }));
    } catch (error) { setError(guideError(error)); } finally { setBusy(false); }
  };
  const section = (title: string, icon: typeof BookOpen, children: React.ReactNode) => mobile
    ? <FormSheetSection title={title}>{children}</FormSheetSection>
    : <DialogSection icon={icon} label={title} className="rounded-[16px] bg-surface-secondary p-4">{children}</DialogSection>;
  return <GuideFrame mobile={mobile} title={t(guide ? 'guides.edit' : 'guides.add')} close={close} save={() => { void save(); }} busy={busy} disabled={!form.title.trim()} state={form}
    titleInput={{ value: form.title, onChange: title => { if (!busy) setForm({ ...form, title }); }, label: t('guides.title'), placeholder: t('guides.title'), required: true, maxLength: 200, autoFocus: true, readOnly: busy }}>
    <div className="space-y-4">
      {error && <p role="alert" className="text-danger">{error}</p>}
      {!!initialDraft?.skippedImages && <p role="status" className={mobile ? 'text-m-muted' : 'text-content-muted'}>
        {t('guides.importSkipped', { count: initialDraft.skippedImages })}</p>}
      {mobile && section(t('guides.title'), BookOpen, <label className={label}>{t('guides.title')}
        <input className={input} aria-label={t('guides.title')} value={form.title} required maxLength={200} autoFocus disabled={busy}
          onChange={event => setForm({ ...form, title: event.target.value })} /></label>)}
      {section(t('guides.source'), Link2, <label className="block">
        <input className={input} aria-label={t('guides.source')} type="url" value={form.source_url} placeholder="https://" maxLength={4000} disabled={busy}
          onChange={event => setForm({ ...form, source_url: event.target.value })} /></label>)}
      {section(t('guides.photos'), Images, <GuidePhotosField guide={guide} form={form} change={setForm}
        drafts={photos.urls} add={photos.add} mobile={mobile} busy={busy} />)}
      {section(t('guides.content'), BookOpen, <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className={mobile ? 'inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-m-rowbr bg-m-sheetop px-3 text-control font-medium text-m-ink' : 'inline-flex min-h-9 items-center gap-1.5 rounded-[10px] bg-surface-input px-3 text-body font-semibold text-content shadow-sm ring-1 ring-edge-faint hover:bg-surface-hover'} disabled={busy} onClick={() => fileRef.current?.click()}><FileUp size={15} />{t('guides.import')}</button>
          <button type="button" className={mobile ? 'min-h-11 rounded-xl border border-m-rowbr bg-m-sheetop px-3 text-control font-medium text-m-ink' : 'min-h-9 rounded-[10px] bg-surface-input px-3 text-body font-semibold text-content shadow-sm ring-1 ring-edge-faint hover:bg-surface-hover'} aria-pressed={preview} disabled={busy} onClick={() => setPreview(value => !value)}>{t(preview ? 'guides.write' : 'guides.preview')}</button>
          <input ref={fileRef} aria-label={t('guides.import')} type="file" accept=".md,.markdown,.txt" hidden
            onChange={event => { void importFile(event.target.files?.[0]); event.target.value = ''; }} />
        </div>
        {preview ? <GuideContent content={form.content} />
          : <textarea aria-label={t('guides.content')} className={`${mobile ? FIELD_AREA_CLS : TEXTAREA} font-mono`} rows={12}
            placeholder={t('guides.contentHint')} maxLength={GUIDE_CONTENT_MAX} value={form.content} disabled={busy}
            onChange={event => setForm({ ...form, content: event.target.value })} />}
      </div>)}
      {section(t('guides.places'), MapPin, <GuidePlacesField targets={guides.targets} placeIds={form.place_ids}
        onChange={place_ids => setForm({ ...form, place_ids })} mobile={mobile} busy={busy} />)}
    </div>
  </GuideFrame>;
}
