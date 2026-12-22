import { useEffect, useState } from 'react';
import type { GuidePhoto } from '@trek/shared';
import apiClient from '../../api/client';
import { useAuthStore } from '../../store/authStore';
import { useTranslation } from '../../i18n';
import PhotoLightbox from '../Journey/PhotoLightbox';

export function GuidePhotoImage({ tripId, guideId, photo, alt, className, zoom = false }: {
  tripId: number; guideId: number; photo: GuidePhoto; alt: string; className?: string; zoom?: boolean;
}) {
  const userId = useAuthStore(s => s.user?.id);
  const key = `${userId}:${tripId}:${guideId}:${photo.id}`;
  const [image, setImage] = useState<{ key: string; url?: string; failed?: boolean }>();
  const [open, setOpen] = useState(false);
  const { t } = useTranslation();
  const url = image?.key === key ? image.url : undefined;
  useEffect(() => {
    const controller = new AbortController();
    let objectUrl: string | undefined;
    void apiClient.get(`/trips/${tripId}/guides/${guideId}/photos/${photo.id}`, { responseType: 'blob', signal: controller.signal })
      .then(response => {
        if (controller.signal.aborted) return;
        objectUrl = URL.createObjectURL(response.data);
        setImage({ key, url: objectUrl });
      }).catch(() => { if (!controller.signal.aborted) setImage({ key, failed: true }); });
    return () => { controller.abort(); if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [tripId, guideId, photo.id, key]);
  const style = { aspectRatio: `${photo.width} / ${photo.height}` };
  if (!url) return <span style={style} className={`grid w-full place-items-center bg-surface-secondary ${className ?? ''}`}>
    {image?.key === key && image.failed && <span role="status" className="text-caption text-content-muted">{t('guides.photoError')}</span>}
  </span>;
  const img = <img src={url} alt={alt} width={photo.width} height={photo.height} className={className} />;
  return zoom ? <><button type="button" data-no-press className="block h-full w-full" onClick={() => setOpen(true)} aria-label={t('guides.viewPhoto', { name: alt })}>{img}</button>
    {open && <PhotoLightbox zIndex="var(--z-toast)" label={t('guides.viewPhoto', { name: alt })} photos={[{ id: photo.id, src: url, caption: alt }]} onClose={() => setOpen(false)} />}</> : img;
}
