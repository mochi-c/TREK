import type { GuideImportResult, GuideWrite } from '@trek/shared';

export type GuideDraftFile = { id: string; file: File };
export type GuideImportDraft = { form: GuideWrite; files: GuideDraftFile[]; skippedImages: number };
export function makeGuideImportDraft(result: GuideImportResult): GuideImportDraft {
  const images = result.images.map((image, index) => {
    const bytes = Uint8Array.from(atob(image.data), char => char.charCodeAt(0));
    return { id: crypto.randomUUID(), file: new File([bytes], `xiaohongshu-${index + 1}.${image.mime.split('/')[1]}`, { type: image.mime }) };
  });
  const files = images;
  return { form: { title: result.title, source_url: result.source_url, content: result.content, place_ids: [],
    photo_ids: files.map(photo => photo.id) }, files, skippedImages: result.skipped_images };
}
