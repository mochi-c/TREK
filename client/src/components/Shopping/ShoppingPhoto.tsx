import { useEffect, useState } from 'react';
import type { ShoppingPhoto as Photo } from '@trek/shared';
import apiClient from '../../api/client';
import { useShoppingText } from './useShopping';
import PhotoLightbox from '../Journey/PhotoLightbox';

/** Fetch through the native API client so Capacitor's server and bearer auth apply. */
export function ShoppingPhoto({ tripId, itemId, photo, name }: { tripId: number; itemId: number; photo: Photo; name: string }) {
  const key = `${tripId}:${itemId}:${photo.id}`;
  const [image, setImage] = useState<{ key: string; url?: string; failed?: boolean }>();
  const url = image?.key === key ? image.url : undefined;
  const [open, setOpen] = useState(false);
  const { text } = useShoppingText();
  useEffect(() => {
    const controller = new AbortController();
    let objectUrl: string | undefined;
    void apiClient.get(`/trips/${tripId}/shopping/items/${itemId}/photos/${photo.id}`, { responseType: 'blob', signal: controller.signal })
      .then(response => {
        if (controller.signal.aborted) return;
        objectUrl = URL.createObjectURL(response.data);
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
