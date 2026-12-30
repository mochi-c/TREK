import type { TripGuide } from '@trek/shared';
import { useTranslation } from '../../i18n';
import { TRIP_TAB_CARD } from '../shared/TripTabChrome';
import { RESERVATION_CARD_SURFACE } from '../../mobile/screens/trip/tabs/MReservationCardParts';
import { GuidePhotoImage } from './GuidePhotoImage';

export function GuideCard({ guide, mobile, read }: {
  guide: TripGuide; mobile: boolean; read: () => void;
}) {
  const { t } = useTranslation();
  const cover = guide.photos[0];
  return <article aria-label={guide.title} className={`mb-3 inline-block w-full min-w-0 break-inside-avoid overflow-hidden ${mobile ? RESERVATION_CARD_SURFACE : `${TRIP_TAB_CARD} border-edge-faint`}`}>
    <button type="button" aria-label={`${t('guides.read')} ${guide.title}`} onClick={read} className="block w-full text-start">
      {cover && <div>
        <GuidePhotoImage tripId={guide.trip_id} guideId={guide.id} photo={cover} alt={guide.title} className="h-auto w-full object-cover" />
      </div>}
      <div className="p-3">
        <h3 dir="auto" className={`break-words text-body font-bold ${mobile ? 'text-m-ink' : 'text-content'}`}>{guide.title}</h3>
      </div>
    </button>
  </article>;
}
