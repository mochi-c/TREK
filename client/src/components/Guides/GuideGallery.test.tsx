import { expect, it, vi } from 'vitest';
import { fireEvent } from '@testing-library/react';
import type { TripGuide } from '@trek/shared';
import { render, screen } from '../../../tests/helpers/render';
import { GuideGallery } from './GuideGallery';

const { viewPhoto } = vi.hoisted(() => ({ viewPhoto: vi.fn() }));
vi.mock('./GuidePhotoImage', () => ({
  GuidePhotoImage: ({ alt }: { alt: string }) => <button onClick={viewPhoto}>{alt}</button>,
}));

const guide: TripGuide = {
    id: 1, trip_id: 1, title: 'Photos', source_url: '', content: '', place_ids: [], cover_photo_id: null,
    created_at: '', updated_at: '', photos: [
      { id: 'landscape', mime: 'image/jpeg', width: 1200, height: 800 },
      { id: 'portrait', mime: 'image/jpeg', width: 800, height: 1200 },
      { id: 'square', mime: 'image/jpeg', width: 1000, height: 1000 },
    ],
};

it('advances repeated clicks before scroll events arrive and keeps a mixed-photo frame still', () => {
  render(<GuideGallery guide={guide} />);
  const gallery = screen.getByLabelText('Content images');
  const strip = gallery.firstElementChild as HTMLDivElement;
  Object.defineProperty(strip, 'clientWidth', { value: 300 });
  strip.scrollTo = vi.fn(options => { strip.scrollLeft = (options as ScrollToOptions).left ?? 0; });
  const frame = gallery.getAttribute('style');
  const next = screen.getByRole('button', { name: 'Next image' });
  const previous = screen.getByRole('button', { name: 'Previous image' });
  expect(previous).toBeDisabled();
  fireEvent.click(next);
  expect(screen.getByText('2/3')).toBeInTheDocument();
  fireEvent.click(next);
  expect(screen.getByText('3/3')).toBeInTheDocument();
  expect(strip.scrollLeft).toBe(624);
  expect(next).toBeDisabled();
  fireEvent.click(next);
  expect(screen.getByText('3/3')).toBeInTheDocument();
  fireEvent.click(previous);
  fireEvent.click(previous);
  expect(screen.getByText('1/3')).toBeInTheDocument();
  expect(strip.scrollLeft).toBe(0);
  expect(gallery).toHaveAttribute('style', frame);
  fireEvent.click(screen.getByRole('button', { name: 'Image 3' }));
  fireEvent.click(previous);
  expect(screen.getByRole('button', { name: 'Image 2' })).toHaveAttribute('aria-pressed', 'true');
  expect(gallery).toHaveAttribute('style', frame);
});

it('keeps the requested photo during animation and lets a touch gesture take over', () => {
  render(<GuideGallery guide={guide} />);
  const strip = screen.getByLabelText('Content images').firstElementChild as HTMLDivElement;
  Object.defineProperty(strip, 'clientWidth', { value: 300 });
  strip.scrollTo = vi.fn();
  const next = screen.getByRole('button', { name: 'Next image' });
  const previous = screen.getByRole('button', { name: 'Previous image' });
  fireEvent.click(next);
  fireEvent.click(next);
  expect(screen.getByText('3/3')).toBeInTheDocument();
  fireEvent.click(previous);
  expect(screen.getByText('2/3')).toBeInTheDocument();
  strip.scrollLeft = 100;
  fireEvent.scroll(strip);
  expect(screen.getByText('2/3')).toBeInTheDocument();
  strip.scrollLeft = 312;
  fireEvent.scroll(strip);
  fireEvent.click(next);
  expect(screen.getByText('3/3')).toBeInTheDocument();
  fireEvent.pointerDown(strip);
  strip.scrollLeft = 0;
  fireEvent.scroll(strip);
  expect(screen.getByText('1/3')).toBeInTheDocument();
  expect(previous).toBeDisabled();
});

it('follows a mouse drag in both directions, snaps on release and suppresses the resulting image click', () => {
  render(<GuideGallery guide={guide} />);
  const strip = screen.getByLabelText('Content images').firstElementChild as HTMLDivElement;
  Object.defineProperty(strip, 'clientWidth', { value: 300 });
  strip.scrollTo = vi.fn(options => { strip.scrollLeft = (options as ScrollToOptions).left ?? 0; });
  strip.setPointerCapture = vi.fn();
  strip.hasPointerCapture = vi.fn(() => true);
  strip.releasePointerCapture = vi.fn();
  viewPhoto.mockClear();
  const photo = screen.getByRole('button', { name: 'Photos · 1' });
  const pointer = { pointerType: 'mouse', pointerId: 1, button: 0 };
  fireEvent.pointerDown(photo, { ...pointer, clientX: 250 });
  fireEvent.pointerMove(strip, { ...pointer, clientX: 40 });
  expect(strip.scrollLeft).toBe(210);
  expect(strip.style.scrollSnapType).toBe('none');
  fireEvent.pointerUp(strip, pointer);
  expect(strip.scrollLeft).toBe(312);
  expect(screen.getByText('2/3')).toBeInTheDocument();
  expect(strip.style.scrollSnapType).toBe('');
  fireEvent.click(photo, { detail: 1 });
  expect(viewPhoto).not.toHaveBeenCalled();
  fireEvent.pointerDown(strip, { ...pointer, clientX: 30 });
  fireEvent.pointerMove(strip, { ...pointer, clientX: 240 });
  fireEvent.pointerUp(strip, pointer);
  expect(strip.scrollLeft).toBe(0);
  expect(screen.getByText('1/3')).toBeInTheDocument();
  fireEvent.pointerDown(photo, { ...pointer, clientX: 100 });
  fireEvent.pointerMove(strip, { ...pointer, clientX: 103 });
  fireEvent.pointerUp(photo, pointer);
  fireEvent.click(photo, { detail: 1 });
  expect(viewPhoto).toHaveBeenCalledOnce();
});

it('keeps native touch scrolling and recovers snapping after a cancelled mouse drag', () => {
  render(<GuideGallery guide={guide} />);
  const strip = screen.getByLabelText('Content images').firstElementChild as HTMLDivElement;
  Object.defineProperty(strip, 'clientWidth', { value: 300 });
  strip.scrollTo = vi.fn(options => { strip.scrollLeft = (options as ScrollToOptions).left ?? 0; });
  strip.setPointerCapture = vi.fn();
  strip.hasPointerCapture = vi.fn(() => false);
  const touch = { pointerType: 'touch', pointerId: 2 };
  fireEvent.pointerDown(strip, { ...touch, clientX: 250 });
  fireEvent.pointerMove(strip, { ...touch, clientX: 40 });
  expect(strip.scrollTo).not.toHaveBeenCalled();
  expect(strip.setPointerCapture).not.toHaveBeenCalled();
  const mouse = { pointerType: 'mouse', pointerId: 1, button: 0 };
  fireEvent.pointerDown(strip, { ...mouse, clientX: 250 });
  fireEvent.pointerMove(strip, { ...mouse, clientX: 40 });
  fireEvent.pointerCancel(strip, mouse);
  expect(strip.style.scrollSnapType).toBe('');
  expect(screen.getByText('2/3')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Next image' }));
  expect(screen.getByText('3/3')).toBeInTheDocument();
});

it('restores native snapping only after the drag release animation reaches its target', () => {
  render(<GuideGallery guide={guide} />);
  const strip = screen.getByLabelText('Content images').firstElementChild as HTMLDivElement;
  Object.defineProperty(strip, 'clientWidth', { value: 300 });
  strip.scrollTo = vi.fn(options => {
    if ((options as ScrollToOptions).behavior === 'instant') strip.scrollLeft = (options as ScrollToOptions).left ?? 0;
  });
  strip.setPointerCapture = vi.fn();
  strip.hasPointerCapture = vi.fn(() => false);
  const pointer = { pointerType: 'mouse', pointerId: 1, button: 0 };
  fireEvent.pointerDown(strip, { ...pointer, clientX: 250 });
  fireEvent.pointerMove(strip, { ...pointer, clientX: 40 });
  fireEvent.pointerUp(strip, pointer);
  expect(strip.scrollTo).toHaveBeenLastCalledWith({ left: 312, behavior: 'smooth' });
  expect(strip.style.scrollSnapType).toBe('none');
  expect(screen.getByText('2/3')).toBeInTheDocument();
  strip.scrollLeft = 260;
  fireEvent.scroll(strip);
  expect(strip.style.scrollSnapType).toBe('none');
  strip.scrollLeft = 312;
  fireEvent.scroll(strip);
  expect(strip.style.scrollSnapType).toBe('');
});

it('keeps the cover in the gallery and sizes it from the first image', () => {
  render(<GuideGallery guide={{ ...guide, cover_photo_id: 'landscape' }} />);
  expect(screen.getByText('1/3')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Photos · 1' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Photos · 3' })).toBeInTheDocument();
  expect(screen.getByLabelText('Content images').style.aspectRatio).toBe('1200 / 800');
});

it('shows the first image for a single-photo note without navigation controls', () => {
  render(<GuideGallery guide={{ ...guide, photos: [guide.photos[0]], cover_photo_id: 'landscape' }} />);
  expect(screen.getByLabelText('Content images')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Photos · 1' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Next image' })).not.toBeInTheDocument();
});
