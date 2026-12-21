import type { ReactNode } from 'react';
import { fs } from './DialogShell';
import { Tooltip } from './Tooltip';

/** The native expense row, shared by records linked from shopping details. */
export function LinkedRecordRow({ name, detail, icon, color, amount, children, mobile = false, whiteButtons = false, onEdit, editLabel, disabled = false }: {
  name: string; detail?: string; icon: ReactNode; color?: string; amount?: ReactNode; children?: ReactNode;
  mobile?: boolean; whiteButtons?: boolean; onEdit?: () => void; editLabel?: string; disabled?: boolean;
}) {
  const content = <>
    <span className={color ? undefined : mobile ? 'bg-m-ic text-m-faint' : 'bg-surface-secondary text-content-muted'}
      style={{ width: mobile ? 30 : 26, height: mobile ? 30 : 26, borderRadius: mobile ? 9 : 7, display: 'grid', placeItems: 'center',
        ...(color ? { background: `${color}22`, color } : {}), flexShrink: 0 }}>{icon}</span>
    <div className="min-w-0 flex-1">
      <div dir="auto" className={mobile ? 'truncate text-[0.8125rem] font-semibold text-m-ink' : 'truncate text-content'}
        style={mobile ? undefined : { ...fs(14, 'body'), fontWeight: 600 }}>{name}</div>
      {detail && <div className={mobile ? 'truncate font-geist text-[0.65625rem] text-m-faint' : 'text-content-faint'}
        style={mobile ? undefined : fs(12, 'body')}>{detail}</div>}
    </div>
    {amount !== undefined && <span className={mobile ? 'flex-none font-geist text-[0.8125rem] font-semibold tabular-nums text-m-ink' : 'text-content'}
      style={mobile ? undefined : { ...fs(14, 'body'), fontWeight: 700, flexShrink: 0 }}>{amount}</span>}
  </>;
  return mobile ? <div className="flex items-center gap-1 rounded-[13px] border border-m-rowbr bg-m-ic py-[5px] ps-[10px] pe-1">
    <MobileRecordContent onEdit={onEdit} editLabel={editLabel} disabled={disabled}>{content}</MobileRecordContent>
    {children}
  </div> : <div className={whiteButtons ? 'bg-surface-card border border-edge-faint' : 'bg-surface-secondary border border-edge'}
    style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px', borderRadius: 10 }}>
    {content}{children}
  </div>;
}

/** A draft association has no editor action until its dialog is saved. */
function MobileRecordContent({ onEdit, editLabel, disabled, children }: {
  onEdit?: () => void; editLabel?: string; disabled: boolean; children: ReactNode;
}) {
  const className = 'flex min-w-0 flex-1 items-center gap-[10px] py-[3px] text-start';
  return onEdit ? <button type="button" disabled={disabled} onClick={onEdit} aria-label={editLabel} className={className}>{children}</button>
    : <div className={className}>{children}</div>;
}

/** Keeps linked activity and expense actions on the same native button styles. */
export function LinkedRecordAction({ label, icon, onClick, mobile = false, whiteButtons = false, customTooltips = false, danger = false, disabled = false }: {
  label: string; icon: ReactNode; onClick: () => void; mobile?: boolean; whiteButtons?: boolean;
  customTooltips?: boolean; danger?: boolean; disabled?: boolean;
}) {
  const className = mobile
    ? `flex h-8 w-8 flex-none items-center justify-center rounded-full text-m-faint active:bg-m-ic${danger ? ' active:text-[color:var(--m-st-danger)]' : ''}`
    : whiteButtons
      ? `border border-transparent bg-surface-card text-content-muted shadow-sm ring-1 ring-edge-faint transition-colors ${danger ? 'hover:bg-danger-soft hover:text-danger' : 'hover:bg-surface-hover hover:text-content'}`
      : `text-content-muted border border-edge bg-surface-card transition-colors ${danger ? 'hover:bg-danger-soft hover:text-danger' : 'hover:bg-surface-tertiary hover:text-content'}`;
  const button = <button type="button" disabled={disabled} onClick={onClick} title={customTooltips ? undefined : label} aria-label={label}
    className={className} style={mobile ? undefined : { display: 'inline-flex', padding: 7, borderRadius: 8, cursor: 'pointer' }}>{icon}</button>;
  return customTooltips ? <Tooltip label={label}>{button}</Tooltip> : button;
}
