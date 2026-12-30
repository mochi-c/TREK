import { useRef } from 'react';
import { GripVertical, Plus, X } from 'lucide-react';
import { GUIDE_PHOTOS_MAX, type GuideWrite, type TripGuide } from '@trek/shared';
import { useTranslation } from '../../i18n';
import { GuidePhotoImage } from './GuidePhotoImage';
import { useGuidePhotoReorder } from './useGuidePhotoReorder';

export function GuidePhotosField({ guide, form, change, drafts, add, mobile, busy }: {
  guide: TripGuide | null; form: GuideWrite; change: (form: GuideWrite) => void; drafts: Record<string, string>;
  add: (files: File[]) => void; mobile: boolean; busy: boolean;
}) {
  const { t } = useTranslation();
  const picker = useRef<HTMLInputElement>(null);
  const ids = form.photo_ids ?? [];
  const muted = mobile ? 'text-m-muted' : 'text-content-muted';
  const edge = mobile ? 'border-m-rowbr' : 'border-edge-faint';
  const control = `grid size-11 place-items-center rounded-full shadow-sm ring-1 disabled:opacity-50 ${mobile
    ? 'bg-m-sheetop text-m-ink ring-m-rowbr' : 'bg-surface-card text-content ring-edge-faint hover:bg-surface-secondary'}`;
  const reorder = useGuidePhotoReorder(ids, photo_ids => change({ ...form, photo_ids }), busy);
  return <div className="min-w-0 space-y-3 rounded-xl outline-none trek-field-focus-visible" tabIndex={0} aria-label={t('guides.photos')} onPaste={event => {
    const files = Array.from(event.clipboardData.files).filter(file => file.type.startsWith('image/'));
    if (!busy && files.length) { event.preventDefault(); add(files); }
  }}>
    <input ref={picker} aria-label={t('guides.addPhotos')} hidden type="file" multiple accept="image/jpeg,image/png,image/webp"
      onChange={event => { add(Array.from(event.target.files ?? [])); event.target.value = ''; }} />
    <div data-guide-photo-grid className="grid grid-cols-2 gap-3 sm:grid-cols-3">
      {ids.map((id, i) => {
        const photo = guide?.photos.find(photo => photo.id === id);
        return <div key={id} data-guide-photo={id} className={`relative isolate min-w-0 overflow-hidden rounded-xl border ${edge} ${mobile ? 'bg-m-sheetop' : 'bg-surface-input'} ${reorder.moving?.id === id ? 'opacity-50' : ''} ${reorder.moving?.over === id ? 'ring-2 ring-accent' : ''}`}>
          <div data-no-press role="button" tabIndex={busy ? -1 : 0} aria-disabled={busy} aria-label={t('guides.reorderPhoto', { number: i + 1 })}
            className={`aspect-[3/4] select-none overflow-hidden outline-none trek-field-focus-visible ${busy ? '' : 'cursor-grab active:cursor-grabbing'}`}
            onDragStart={event => event.preventDefault()} onPointerDown={event => reorder.start(event, id)}
            onKeyDown={event => reorder.keyboard(event, id)} {...reorder.events}>
            {drafts[id] ? <img src={drafts[id]} draggable={false} alt={t('guides.photoNumber', { number: i + 1 })} className="h-full w-full object-cover" />
              : photo && guide ? <GuidePhotoImage tripId={guide.trip_id} guideId={guide.id} photo={photo}
                alt={t('guides.photoNumber', { number: i + 1 })} className="h-full w-full object-cover" /> : null}
          </div>
          <span className={`absolute start-2 top-3 rounded-full px-2 py-1 text-caption font-semibold ${i === 0
            ? mobile ? 'bg-m-act text-m-actfg' : 'bg-accent text-accent-text'
            : mobile ? 'bg-m-sheetop text-m-ink' : 'bg-surface-card text-content'}`}>
            {i === 0 ? t('guides.cover') : i + 1}
          </span>
          <button data-no-press type="button" aria-label={t('guides.removePhoto', { number: i + 1 })} className={`absolute end-1 top-1 ${control}`} disabled={busy}
            onClick={() => change({ ...form, photo_ids: ids.filter(value => value !== id) })}><X size={16} aria-hidden /></button>
          <button data-no-press data-guide-photo-handle type="button" aria-label={t('guides.reorderPhoto', { number: i + 1 })}
            className={`absolute bottom-1 end-1 touch-none cursor-grab active:cursor-grabbing ${control}`} disabled={busy}
            onPointerDown={event => reorder.start(event, id, true)} onKeyDown={event => reorder.keyboard(event, id)}
            {...reorder.events}><GripVertical size={16} aria-hidden /></button>
        </div>;
      })}
      <button data-guide-photo="end" type="button" aria-label={t('guides.addPhotos')}
        className={`grid aspect-[3/4] w-full place-items-center rounded-xl border border-dashed outline-none trek-field-focus-visible ${edge} ${muted} ${mobile ? 'bg-m-sheetop hover:bg-m-ic' : 'bg-surface-input hover:bg-surface-hover'} ${reorder.moving?.over === 'end' ? 'ring-2 ring-accent' : ''} disabled:opacity-40`}
        disabled={busy || ids.length >= GUIDE_PHOTOS_MAX} onClick={() => picker.current?.click()}>
        <Plus size={28} strokeWidth={1.5} aria-hidden />
      </button>
    </div>
  </div>;
}
