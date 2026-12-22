import { useEffect, useRef, useState } from 'react';
import { guideImportRequestSchema } from '@trek/shared';
import { useTranslation } from '../../i18n';
import { TEXTAREA } from '../shared/dialogParts';
import { FIELD_AREA_CLS } from '../../mobile/screens/trip/sheets/PlSheetChrome';
import { GuideFrame } from './GuideFrame';
import { guideError, type GuideActions } from './useGuides';
import { makeGuideImportDraft, type GuideImportDraft } from './guideImportDraft';

export function GuideImport({ guides, mobile, close, done }: {
  guides: GuideActions; mobile: boolean; close: () => void; done: (draft: GuideImportDraft) => void;
}) {
  const { t } = useTranslation();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const extract = async () => {
    if (busy || !guideImportRequestSchema.safeParse({ text }).success) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true); setError('');
    try {
      const result = await guides.importNote(text, controller.signal);
      if (!controller.signal.aborted) done(makeGuideImportDraft(result));
    } catch (error) { if (!controller.signal.aborted) setError(guideError(error)); }
    finally { if (!controller.signal.aborted) setBusy(false); }
  };
  return <GuideFrame mobile={mobile} title={t('guides.importTitle')} close={close} save={() => { void extract(); }}
    submitLabel={t('guides.extract')} busy={busy} disabled={!text.trim()} state={text}>
    <div className="space-y-4">
      <p className={`text-body ${mobile ? 'text-m-muted' : 'text-content-muted'}`}>{t('guides.importHint')}</p>
      <textarea aria-label={t('guides.shareText')} className={mobile ? FIELD_AREA_CLS : TEXTAREA} rows={6}
        autoFocus maxLength={16000} value={text} disabled={busy} placeholder={t('guides.sharePlaceholder')}
        onChange={event => setText(event.target.value)} />
      {busy && <p role="status" className={mobile ? 'text-m-muted' : 'text-content-muted'}>{t('guides.extracting')}</p>}
      {error && <p role="alert" className="text-danger">{error}</p>}
    </div>
  </GuideFrame>;
}
