import { useEffect, useState } from 'react';
import type { ShoppingPhoto as Photo } from '@trek/shared';
import { readPrivateTripPhoto } from '../../repo/privateTripPhotoRepo';
import { useAuthStore } from '../../store/authStore';
import { useShoppingText } from './useShopping';
import PhotoLightbox from '../Journey/PhotoLightbox';

/** Fetch through the native API client so Capacitor's server and bearer auth apply. */
export function ShoppingPhoto({ tripId, itemId, photo, name }: { tripId: number; itemId: number; photo: Photo; name: string }) {
  const userId = useAuthStore(s => s.user?.id);
  const key = `${userId}:${tripId}:${itemId}:${photo.id}`;
  const [image, setImage] = useState<{ key: string; url?: string; failed?: boolean }>();
  const url = image?.key === key ? image.url : undefined;
  const [open, setOpen] = useState(false);
  const { text } = useShoppingText();
  useEffect(() => {
    const controller = new AbortController();
    let objectUrl: string | undefined;
    void readPrivateTripPhoto(tripId, 'shopping', itemId, photo.id, controller.signal)
      .then(blob => {
        if (controller.signal.aborted) return;
        objectUrl = URL.createObjectURL(blob);
        setImage({ key, url: objectUrl });
      }).catch(() => { if (!controller.signal.aborted) setImage({ key, failed: true }); });
    return () => { controller.abort(); if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [tripId, itemId, photo.id, key]);
  return url ? <>
    <button type="button" onClick={() => setOpen(true)} aria-label={text('viewPhotos', { name })}>
      <img src={url} alt={name} className="h-20 w-20 rounded-xl object-cover" />
    </button>
    {open && <PhotoLightbox photos={[{ id: photo.id, src: url, caption: name }]} label={text('viewPhotos', { name })} onClose={() => setOpen(false)} />}
  </> : image?.key === key && image.failed ? <span className="text-caption text-danger">{text('photoRead')}</span> : null;
}
