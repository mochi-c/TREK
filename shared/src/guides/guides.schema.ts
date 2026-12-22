import { z } from 'zod';
import { idSchema } from '../common/primitives.schema';

export const GUIDE_CONTENT_MAX = 500_000;
export const GUIDE_PHOTOS_MAX = 20;
export const GUIDE_MEDIA_MAX = GUIDE_PHOTOS_MAX;
export const GUIDE_PHOTO_BYTES_MAX = 10 * 1024 * 1024;
export const guidePhotoSchema = z.strictObject({
  id: z.uuid(), mime: z.enum(['image/jpeg', 'image/png', 'image/webp']),
  width: z.number().int().positive(), height: z.number().int().positive(),
});
export const guidePhotosSchema = z.array(guidePhotoSchema).max(GUIDE_MEDIA_MAX);
const photoIdsSchema = z.array(z.uuid()).max(GUIDE_MEDIA_MAX)
  .refine(ids => new Set(ids).size === ids.length, 'Photo IDs must be unique');
export const guideMediaSchema = z.strictObject({ data: z.string().max(GUIDE_CONTENT_MAX + 20000) });
export const guideSourceSchema = z.string().trim().max(4000).refine(value => {
  if (!value) return true;
  try { return ['http:', 'https:'].includes(new URL(value).protocol); } catch { return false; }
}, 'Source link must be an HTTP or HTTPS URL');
export const guideWriteSchema = z.strictObject({
  title: z.string().trim().min(1).max(200),
  source_url: guideSourceSchema.default(''),
  content: z.string().max(GUIDE_CONTENT_MAX).default(''),
  place_ids: z.array(idSchema).default([]),
  photo_ids: photoIdsSchema.optional(),
});
export const guidePatchSchema = z.strictObject({
  title: guideWriteSchema.shape.title,
  source_url: guideSourceSchema,
  content: z.string().max(GUIDE_CONTENT_MAX),
  place_ids: z.array(idSchema),
  photo_ids: photoIdsSchema,
}).partial();
export const guideLinksSchema = z.strictObject({ place_ids: z.array(idSchema) });
export const guideSchema = z.strictObject({
  id: idSchema, trip_id: idSchema,
  title: z.string(), source_url: z.string(), content: z.string(),
  place_ids: z.array(idSchema), created_at: z.string(), updated_at: z.string(),
  photos: guidePhotosSchema, cover_photo_id: z.uuid().nullable(),
});
export const guidesStateSchema = z.strictObject({
  guides: z.array(guideSchema),
  targets: z.array(z.strictObject({ place_id: idSchema, name: z.string() })),
});
export const guideResponseSchema = z.strictObject({ guide: guideSchema });
export const guideImportRequestSchema = z.strictObject({ text: z.string().trim().min(1).max(16_000) });
export const guideImportResponseSchema = z.strictObject({
  title: z.string().min(1).max(200), source_url: guideSourceSchema, content: z.string().max(GUIDE_CONTENT_MAX),
  images: z.array(z.strictObject({
    mime: guidePhotoSchema.shape.mime, data: z.string().max(Math.ceil(GUIDE_PHOTO_BYTES_MAX / 3) * 4),
  })).max(GUIDE_PHOTOS_MAX),
  skipped_images: z.number().int().nonnegative(),
});
export type GuideImportResult = z.infer<typeof guideImportResponseSchema>;
export type TripGuide = z.infer<typeof guideSchema>;
export type GuideWrite = z.infer<typeof guideWriteSchema>;
export type GuidePatch = z.infer<typeof guidePatchSchema>;
export type GuidesState = z.infer<typeof guidesStateSchema>;
export type GuidePhoto = z.infer<typeof guidePhotoSchema>;
