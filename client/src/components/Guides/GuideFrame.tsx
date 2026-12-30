import { useId, type ReactNode } from 'react';
import type { TripGuide } from '@trek/shared';
import { BookOpen, ExternalLink, Pencil, Trash2 } from 'lucide-react';
import { useTranslation } from '../../i18n';
import { DialogShell, DialogHeader, DialogFooter, DialogButton, DialogTile, FooterSpacer, NEUTRAL_TINT, type HeaderTitleInput } from '../shared/DialogShell';
import MSheet from '../../mobile/components/MSheet';
import { FormSheetBody, FormSheetFooter, FormSheetHeader } from '../../mobile/screens/trip/sheets/PlSheetChrome';
import { Tooltip } from '../shared/Tooltip';

function frameAppearance(guide?: TripGuide) {
  if (!guide) return { width: 'editor' as const, panelStyle: undefined, tint: NEUTRAL_TINT, icon: BookOpen,
    tile: <DialogTile><BookOpen size={20} /></DialogTile> };
  const first = guide.photos[0];
  return { width: 'detail' as const, tint: 'transparent', icon: undefined, tile: null,
    panelStyle: { width: first ? `min(100%, 560px, calc(${55 * first.width / first.height}vh + 48px))` : 'min(100%, 560px)' } };
}

export function GuideFrame({ mobile, title, close, save, edit, remove, titleInput, pills, submitLabel, busy = false, disabled = false, state, reading, children }: {
  mobile: boolean; title: string; close: () => void; save?: () => void; edit?: () => void; remove?: () => void;
  titleInput?: HeaderTitleInput; pills?: ReactNode; submitLabel?: string; busy?: boolean; disabled?: boolean; state?: unknown; reading?: TripGuide; children: ReactNode;
}) {
  const id = useId();
  const { t } = useTranslation();
  const appearance = frameAppearance(reading);
  const sourceLink = reading?.source_url && <Tooltip label={`${t('guides.openSource')} · ${reading.source_url}`} placement="top">
    <a href={reading.source_url} target="_blank" rel="noopener noreferrer" aria-label={t('guides.openSource')}
      data-dialog-action={mobile ? undefined : 'secondary'}
      className={`flex min-w-0 items-center gap-1.5 rounded-full px-3 text-control font-medium ${mobile
        ? 'min-h-11 w-full border border-m-rowbr bg-m-ic text-m-muted'
        : 'min-h-10 flex-1 bg-surface-secondary text-content-muted hover:bg-surface-tertiary'}`}>
      <ExternalLink size={15} className="shrink-0" aria-hidden />
      <span className="min-w-0 truncate">{reading.source_url.replace(/^https?:\/\//, '')}</span>
    </a>
  </Tooltip>;
  if (mobile) return <MSheet open onClose={close} variant="bottom" form ariaLabel={title} discardGuard={state}>
    <FormSheetHeader icon={appearance.icon} title={title} onClose={close} closeLabel={t('common.close')} closeDisabled={busy} />
    <FormSheetBody>{children}</FormSheetBody>
    <FormSheetFooter onDelete={busy ? undefined : remove} deleteLabel={t('common.delete')}
      onCancel={close} cancelLabel={t(save ? 'common.cancel' : 'common.close')} onSubmit={save ?? edit}
      submitLabel={submitLabel ?? t(save ? 'common.save' : 'common.edit')} submitDisabled={busy || disabled} cancelDisabled={busy} beforeCancel={sourceLink} />
  </MSheet>;
  return <DialogShell labelledBy={id} onClose={close} width={appearance.width} panelStyle={appearance.panelStyle} front discardGuard={state}
    header={<DialogHeader labelId={id} tint={appearance.tint} eyebrow={titleInput ? title : undefined}
      title={titleInput ? undefined : title} titleInput={titleInput} pills={pills}
      tile={appearance.tile} onClose={close} />}
    footer={<DialogFooter>{remove && <DialogButton variant="danger" onClick={remove} disabled={busy}><Trash2 size={15} />{t('common.delete')}</DialogButton>}
      {sourceLink || <FooterSpacer />}<DialogButton onClick={close} disabled={busy}>{t(save ? 'common.cancel' : 'common.close')}</DialogButton>
      {save && <DialogButton variant="primary" onClick={save} disabled={busy || disabled}>{submitLabel ?? t('common.save')}</DialogButton>}
      {edit && <DialogButton variant="primary" onClick={edit} disabled={busy}><Pencil size={15} />{t('common.edit')}</DialogButton>}</DialogFooter>}
    onSubmit={event => { event.preventDefault(); save?.(); }}>{children}</DialogShell>;
}
