import type { TripGuide } from '@trek/shared';
import { useTranslation } from '../../i18n';
import { GuideContent } from './GuideContent';
import { GuideGallery } from './GuideGallery';
import { GuidePlacesField } from './GuidePlacesField';
import type { GuideActions } from './useGuides';

/** The same note is read from the waterfall and from a linked place. */
export function GuideReaderBody({ guide, guides, mobile, onLink, onOpen, busy = false }: {
  guide: TripGuide; guides: GuideActions; mobile: boolean; busy?: boolean;
  onLink?: (ids: number[]) => Promise<boolean>; onOpen: (id: number) => void;
}) {
  const { t } = useTranslation();
  return <div className="min-w-0 space-y-5">
    <GuideGallery guide={guide} />
    <section aria-label={t('guides.content')} className="min-w-0">
      {guide.content
      ? <GuideContent content={guide.content} />
      : <p className={mobile ? 'text-body text-m-muted' : 'text-body text-content-muted'}>{t('guides.noContent')}</p>}
    </section>
    {(guide.place_ids.length > 0 || onLink) && <section aria-label={t('guides.places')}
      className={`space-y-2 border-t pt-4 ${mobile ? 'border-m-rowbr' : 'border-edge-faint'}`}>
      <h3 className={`text-caption font-medium ${mobile ? 'text-m-muted' : 'text-content-muted'}`}>{t('guides.places')}</h3>
      <GuidePlacesField targets={guides.targets} placeIds={guide.place_ids}
        mobile={mobile} busy={busy} onChange={onLink} onOpen={onOpen} />
    </section>}
  </div>;
}
