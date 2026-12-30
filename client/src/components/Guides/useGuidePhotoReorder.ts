import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';

/** Pointer capture keeps a grid drag local to this editor, including touch handles. */
export function useGuidePhotoReorder(ids: string[], change: (ids: string[]) => void, busy: boolean) {
  const drag = useRef<{ id: string; pointer: number; x: number; y: number; active: boolean } | null>(null);
  const [moving, setMoving] = useState<{ id: string; over: string | null } | null>(null);
  const reset = () => { drag.current = null; setMoving(null); };
  const move = (id: string, target: string) => {
    const from = ids.indexOf(id), to = target === 'end' ? ids.length - 1 : ids.indexOf(target);
    if (busy || from < 0 || to < 0 || from === to) return;
    const next = [...ids];
    next.splice(from, 1);
    next.splice(to, 0, id);
    change(next);
  };
  const targetAt = (event: PointerEvent<HTMLElement>) => {
    const grid = event.currentTarget.closest('[data-guide-photo-grid]');
    const hit = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('[data-guide-photo]');
    return hit && grid?.contains(hit) ? hit.dataset.guidePhoto ?? null : null;
  };
  const start = (event: PointerEvent<HTMLElement>, id: string, handle = false) => {
    if (busy || event.button !== 0 || event.isPrimary === false || (event.pointerType === 'touch' && !handle)) return;
    if (!handle && (event.target as Element).closest('button')) return;
    event.stopPropagation();
    if (handle) event.preventDefault();
    drag.current = { id, pointer: event.pointerId, x: event.clientX, y: event.clientY, active: false };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const pointerMove = (event: PointerEvent<HTMLElement>) => {
    const current = drag.current;
    if (!current || current.pointer !== event.pointerId) return;
    if (!current.active && Math.hypot(event.clientX - current.x, event.clientY - current.y) < 6) return;
    current.active = true;
    event.preventDefault();
    event.stopPropagation();
    const body = event.currentTarget.closest('.m-fs-body, form');
    if (body) {
      const rect = body.getBoundingClientRect();
      if (event.clientY < rect.top + 32) body.scrollTop -= 16;
      else if (event.clientY > rect.bottom - 32) body.scrollTop += 16;
    }
    setMoving({ id: current.id, over: targetAt(event) });
  };
  const finish = (event: PointerEvent<HTMLElement>) => {
    const current = drag.current;
    if (!current || current.pointer !== event.pointerId) return;
    const target = targetAt(event);
    reset();
    if (current.active && target) move(current.id, target);
  };
  const keyboard = (event: KeyboardEvent<HTMLElement>, id: string) => {
    if (event.target !== event.currentTarget) return;
    if (event.key === 'Escape' && drag.current) {
      event.preventDefault(); event.stopPropagation(); reset(); return;
    }
    const offsets: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -1, ArrowDown: 1 };
    const offset = offsets[event.key];
    if (busy || offset === undefined) return;
    event.preventDefault(); event.stopPropagation();
    const target = ids[ids.indexOf(id) + offset];
    if (target) move(id, target);
  };
  return { moving, start, keyboard, events: {
    onPointerMove: pointerMove, onPointerUp: finish, onPointerCancel: reset, onLostPointerCapture: reset,
  } };
}
