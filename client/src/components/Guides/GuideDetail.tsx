import type { TripGuide } from '@trek/shared';
import { useNavigate } from 'react-router';
import { GuideFrame } from './GuideFrame';
import type { GuideActions } from './useGuides';
import { GuideReaderBody } from './GuideReaderBody';

export function GuideDetail({ guide, guides, mobile, close, edit, remove, run, error, busy }: {
  guide: TripGuide; guides: GuideActions; mobile: boolean; close: () => void; edit: () => void; remove: () => void;
  run: (operation: () => Promise<unknown>) => Promise<boolean>; error: string; busy: boolean;
}) {
  const navigate = useNavigate();
  return <GuideFrame mobile={mobile} title={guide.title} close={close} busy={busy} reading={guide}
    edit={guides.canEdit ? edit : undefined} remove={guides.canEdit ? remove : undefined}>
    <div className="space-y-4">
      {error && <p role="alert" className="text-danger">{error}</p>}
      <GuideReaderBody guide={guide} guides={guides} mobile={mobile} busy={busy}
        onLink={guides.canEdit ? ids => run(() => guides.link(guide.id, ids)) : undefined}
        onOpen={id => { close(); void navigate(`/trips/${guide.trip_id}?tab=plan&place=${id}`); }} />
    </div>
  </GuideFrame>;
}
