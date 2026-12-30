import {
  GUIDE_PHOTO_BYTES_MAX,
  GUIDE_PHOTOS_MAX,
  guideImportResponseSchema,
  type GuidePatch,
  type GuideWrite,
  type TripGuide,
} from '@trek/shared';
import { customTripApi } from '../api/customTrip';
import { nextTempId } from '../sync/mutationQueue';
import { blobBytes } from '../utils/blobBytes';
import { cachedCustom, customAliases, isEffectivelyOffline, readCustom, writeCustom } from './customTripRepo';

const path = (tripId: number) => `/trips/${tripId}/guides`;
async function localGuide(tripId: number, id: number | null, data: GuidePatch | GuideWrite): Promise<TripGuide> {
  const aliases = await customAliases(tripId, 'guides');
  const real = id === null ? nextTempId() : (aliases.ids.get(id) ?? id);
  const before = (await cachedCustom(tripId)).guides.guides.find((g) => g.id === real);
  if (id !== null && !before && isEffectivelyOffline()) throw new Error('Guide is not available on this device');
  const now = new Date().toISOString();
  return {
    title: '',
    content: '',
    source_url: '',
    place_ids: [],
    photos: [],
    cover_photo_id: null,
    created_at: now,
    ...before,
    ...data,
    id: real,
    trip_id: tripId,
    updated_at: now,
  };
}

export const guidesRepo = {
  read: (tripId: number) => readCustom(tripId, 'guides'),
  async save(tripId: number, id: number | null, data: GuideWrite | GuidePatch, files?: { id: string; file: File }[]) {
    const local = await localGuide(tripId, id, data);
    const aliases = await customAliases(tripId, 'guides');
    const selected = data.photo_ids?.map((p) => aliases.photos.get(p) ?? p) ?? local.photos.map((p) => p.id);
    if (
      selected.length > GUIDE_PHOTOS_MAX ||
      files?.some(
        (p) =>
          !p.file.size ||
          p.file.size > GUIDE_PHOTO_BYTES_MAX ||
          !['image/jpeg', 'image/png', 'image/webp'].includes(p.file.type)
      )
    ) {
      throw new Error('Choose at most 20 JPEG, PNG or WebP photos of at most 10 MiB each');
    }
    local.photos = selected.map(
      (photoId) =>
        local.photos.find((p) => p.id === photoId) ?? {
          id: photoId,
          mime: (files?.find((f) => f.id === photoId)?.file.type as 'image/jpeg') ?? 'image/jpeg',
          width: 1,
          height: 1,
        }
    );
    local.cover_photo_id = local.photos[0]?.id ?? null;
    const patch =
      id === null
        ? local
        : { ...data, ...(data.photo_ids ? { photos: local.photos, cover_photo_id: local.cover_photo_id } : {}) };
    const suffix = files ? '/media' : '';
    const result = await writeCustom(
      tripId,
      id === null ? `${path(tripId)}${suffix}` : `${path(tripId)}/{guide}${suffix}`,
      id === null ? 'POST' : 'PUT',
      data,
      {
        custom: { kind: 'guide', id: local.id, patch },
        customIds: id === null ? {} : { guide: local.id },
        attachments: files
          ? await Promise.all(
              files.map(async (p) => ({
                field: 'photos',
                name: p.id,
                data: await blobBytes(p.file),
                mime: p.file.type,
                photoId: p.id,
              }))
            )
          : undefined,
      }
    );
    return (result as { guide?: TripGuide } | undefined)?.guide ?? local;
  },
  link: (tripId: number, id: number, place_ids: number[]) => guidesRepo.save(tripId, id, { place_ids }),
  remove: (tripId: number, id: number) =>
    writeCustom(tripId, `${path(tripId)}/{guide}`, 'DELETE', undefined, {
      custom: { kind: 'guide', id, remove: true },
      customIds: { guide: id },
    }),
  async importNote(tripId: number, text: string, signal?: AbortSignal) {
    if (isEffectivelyOffline())
      throw new Error(
        'Importing an external note needs an internet connection. You can edit or import a local Markdown file offline.'
      );
    return guideImportResponseSchema.parse(await customTripApi.importGuide(tripId, text, signal));
  },
};
