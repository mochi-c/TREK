import { useEffect, useRef, useState } from 'react';
import { GUIDE_PHOTO_BYTES_MAX, GUIDE_PHOTOS_MAX, type GuideWrite } from '@trek/shared';
import type { GuideDraftFile } from './guideImportDraft';

export function useGuideDraftPhotos(form: GuideWrite, setForm: React.Dispatch<React.SetStateAction<GuideWrite>>, fail: (error: string) => void, error: string, initialFiles?: GuideDraftFile[]) {
  const [drafts, setDrafts] = useState<Record<string, { file: File; url: string }>>({});
  const urls = useRef(new Set<string>());
  useEffect(() => {
    let active = true;
    const ownedUrls = urls.current;
    if (initialFiles?.length) {
      const initial = Object.fromEntries(initialFiles.map(({ id, file }) => {
        const url = URL.createObjectURL(file);
        ownedUrls.add(url);
        return [id, { file, url }];
      }));
      queueMicrotask(() => { if (active) setDrafts(initial); });
    }
    return () => { active = false; for (const url of ownedUrls) URL.revokeObjectURL(url); ownedUrls.clear(); };
  }, [initialFiles]);
  const add = (files: File[]) => {
    if (!files.length) return;
    if ((form.photo_ids ?? []).length + files.length > GUIDE_PHOTOS_MAX
      || files.some(file => !['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || !file.size || file.size > GUIDE_PHOTO_BYTES_MAX)) {
      fail(error); return;
    }
    const next = files.map(file => {
      const id = crypto.randomUUID(), url = URL.createObjectURL(file);
      urls.current.add(url);
      return { id, file, url };
    });
    setDrafts(value => ({ ...value, ...Object.fromEntries(next.map(({ id, ...draft }) => [id, draft])) }));
    setForm(value => ({ ...value, photo_ids: [...(value.photo_ids ?? []), ...next.map(photo => photo.id)] }));
    fail('');
  };
  return { add,
    files: (form.photo_ids ?? []).filter(id => drafts[id]).map(id => ({ id, file: drafts[id].file })),
    urls: Object.fromEntries(Object.entries(drafts).map(([id, draft]) => [id, draft.url])) };
}
