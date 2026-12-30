import type { ComponentType, CSSProperties, ReactNode } from 'react';
import './checklistChrome.css';

export function ChecklistSidebarItem({ id, icon: Icon, label, count, color, active, compact = false, onSelect }: {
  id: string; icon: ComponentType<{ size?: number; style?: CSSProperties }> | null; label: string;
  count: number; color?: string; active: boolean; compact?: boolean; onSelect: (id: string) => void;
}) {
  return <button type="button" className={`checklist-nav ${compact ? 'checklist-nav--compact' : ''}`}
    aria-label={label} aria-pressed={active} title={compact ? label : undefined} onClick={() => onSelect(id)}>
    {color ? <span style={{ width: compact ? 12 : 10, height: compact ? 12 : 10, borderRadius: '50%', background: color, flexShrink: 0 }} />
      : Icon && <Icon size={compact ? 18 : 15} />}
    {!compact && <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{label}</span>}
    {count > 0 && <span className={`checklist-count ${compact ? 'checklist-count--compact' : ''}`}>{count}</span>}
  </button>;
}

export function ChecklistSidebarCaption({ children }: { children: ReactNode }) {
  return <div className="checklist-caption">{children}</div>;
}

export function ChecklistProgress({ done, total, label, children }: {
  done: number; total: number; label: string; children?: ReactNode;
}) {
  const pct = total ? Math.round(done / total * 100) : 0;
  return <div className="checklist-progress">
    <div className="checklist-progress-value"><span><strong>{done}</strong><small>/{total}</small></span><span className="checklist-badge">{pct}%</span></div>
    <div className="checklist-progress-track" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={total} aria-valuenow={done}>
      <div style={{ width: `${pct}%` }} />
    </div>
    <div className="checklist-progress-label">{label}</div>
    {children}
  </div>;
}
