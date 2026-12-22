import type { TripGuide } from '@trek/shared';
import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useTranslation } from '../../i18n';
import { GuidePhotoImage } from './GuidePhotoImage';

const arrow = 'absolute top-1/2 z-10 grid size-8 -translate-y-1/2 place-items-center rounded-full bg-black/40 text-white shadow-sm backdrop-blur-sm opacity-0 transition-opacity duration-150 group-hover/gallery:opacity-100 group-focus-within/gallery:opacity-100 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white disabled:cursor-default disabled:!opacity-0 motion-reduce:transition-none [@media(hover:none)]:hidden';

export function GuideGallery({ guide }: { guide: TripGuide }) {
  const { t } = useTranslation();
  const strip = useRef<HTMLDivElement>(null);
  const requested = useRef<number | null>(null);
  const drag = useRef<{ pointerId: number; x: number; left: number; moved: boolean } | null>(null);
  const suppressClick = useRef(false);
  const [index, setIndex] = useState(0);
  const photos = guide.photos;
  useEffect(() => {
    const element = strip.current;
    if (!element) return;
    let width = element.getBoundingClientRect().width;
    const observer = new ResizeObserver(([entry]) => {
      const nextWidth = entry.contentRect.width;
      if (Math.abs(nextWidth - width) < 0.5) return;
      const target = Math.max(0, Math.min(photos.length - 1,
        requested.current ?? Math.round(element.scrollLeft / (width + 12))));
      width = nextWidth;
      requested.current = null;
      element.style.scrollSnapType = '';
      element.scrollTo({ left: target * (width + 12), behavior: 'instant' });
      setIndex(target);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [photos.length]);
  if (!photos.length) return null;
  const active = Math.min(index, photos.length - 1);
  // Keep the frame and controls still when landscape and portrait photos alternate.
  const frame = photos[0];
  const step = (element: HTMLDivElement) => (element.getBoundingClientRect().width || element.clientWidth) + 12;
  const position = (element: HTMLDivElement) => Math.max(0, Math.min(photos.length - 1,
    Math.round(element.scrollLeft / step(element))));
  const go = (next: number) => {
    const element = strip.current;
    if (!element) return;
    const target = Math.max(0, Math.min(next, photos.length - 1));
    // Repeated clicks advance the requested photo, even while the previous animation is running.
    requested.current = target;
    setIndex(target);
    const left = target * step(element);
    element.scrollTo({ left, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
    if (Math.abs(element.scrollLeft - left) < 1) {
      requested.current = null;
      element.style.scrollSnapType = '';
    }
  };
  const move = (delta: number) => { if (strip.current) go((requested.current ?? position(strip.current)) + delta); };
  const finishDrag = (event: PointerEvent<HTMLDivElement>) => {
    const gesture = drag.current;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    const element = event.currentTarget;
    const target = position(element);
    drag.current = null;
    element.style.cursor = '';
    if (element.hasPointerCapture(event.pointerId)) element.releasePointerCapture(event.pointerId);
    // Keep snapping disabled until smooth scrolling arrives; restoring it here
    // would let the browser snap instantly before the animation starts.
    if (gesture.moved) go(target);
    else element.style.scrollSnapType = '';
  };
  return <div aria-label={t('guides.photos')} style={{ aspectRatio: `${frame.width} / ${frame.height}`, maxWidth: `${55 * frame.width / frame.height}vh` }}
    className="group/gallery relative isolate mx-auto w-full min-w-0 overflow-hidden rounded-2xl bg-surface-secondary">
    <div ref={strip} className={`flex h-full select-none snap-x snap-mandatory gap-3 overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${photos.length > 1 ? 'cursor-grab' : ''}`}
      onPointerDown={event => {
        requested.current = null;
        suppressClick.current = false;
        if (event.pointerType !== 'mouse' || event.button !== 0 || photos.length < 2) {
          event.currentTarget.style.scrollSnapType = '';
          return;
        }
        drag.current = { pointerId: event.pointerId, x: event.clientX, left: event.currentTarget.scrollLeft, moved: false };
      }}
      onPointerMove={event => {
        const gesture = drag.current;
        if (!gesture || gesture.pointerId !== event.pointerId) return;
        const distance = event.clientX - gesture.x;
        if (!gesture.moved && Math.abs(distance) < 6) return;
        const element = event.currentTarget;
        if (!gesture.moved) {
          gesture.moved = true;
          suppressClick.current = true;
          element.style.scrollSnapType = 'none';
          element.style.cursor = 'grabbing';
          element.setPointerCapture(event.pointerId);
        }
        event.preventDefault();
        element.scrollTo({ left: gesture.left - distance, behavior: 'instant' });
      }}
      onPointerUp={finishDrag}
      onPointerCancel={finishDrag}
      onLostPointerCapture={finishDrag}
      onClickCapture={event => {
        if (suppressClick.current && event.detail !== 0) {
          event.preventDefault();
          event.stopPropagation();
        }
      }}
      onDragStart={event => event.preventDefault()}
      onWheel={event => {
        requested.current = null;
        event.currentTarget.style.scrollSnapType = '';
      }}
      onScroll={event => {
        const element = event.currentTarget;
        if (requested.current !== null) {
          if (Math.abs(element.scrollLeft - requested.current * step(element)) >= 1) return;
          requested.current = null;
          element.style.scrollSnapType = '';
        }
        setIndex(position(element));
      }}>
      {photos.map((photo, i) => <div key={photo.id} className="h-full w-full shrink-0 snap-center">
        <GuidePhotoImage tripId={guide.trip_id} guideId={guide.id} photo={photo} alt={`${guide.title} · ${i + 1}`}
          zoom className="h-full w-full rounded-2xl object-contain" />
      </div>)}
    </div>
    {photos.length > 1 && <>
      <span aria-live="polite" aria-atomic="true" className="pointer-events-none absolute end-3 top-3 z-10 rounded-full bg-black/45 px-2.5 py-1 text-caption font-medium tabular-nums text-white backdrop-blur-sm">
        {active + 1}/{photos.length}
      </span>
      <button type="button" data-no-press className={`${arrow} left-3`} disabled={active === 0} aria-label={t('guides.previousPhoto')} onClick={() => move(-1)}><ChevronLeft size={18} /></button>
      <button type="button" data-no-press className={`${arrow} right-3`} disabled={active === photos.length - 1} aria-label={t('guides.nextPhoto')} onClick={() => move(1)}><ChevronRight size={18} /></button>
      <div className="absolute bottom-3 left-1/2 z-10 flex -translate-x-1/2 items-center rounded-full bg-black/20 px-1.5 backdrop-blur-sm">
        {photos.map((photo, i) => <button key={photo.id} type="button" data-no-press aria-label={t('guides.photoNumber', { number: i + 1 })}
          aria-pressed={active === i} onClick={() => go(i)} className="grid h-6 w-3 place-items-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-white">
          <span className={`size-1.5 rounded-full bg-[#fff] shadow-sm transition-opacity motion-reduce:transition-none ${active === i ? 'opacity-100' : 'opacity-40'}`} />
        </button>)}
      </div>
    </>}
  </div>;
}
