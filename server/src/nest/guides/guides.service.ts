import { InjectRepository } from '@mikro-orm/nestjs';
import { HttpException, Injectable } from '@nestjs/common';
import { GUIDE_PHOTOS_MAX, guideWriteSchema, guidePatchSchema, guidePhotosSchema, type GuidePhoto, type GuidePatch, type GuidesState, type TripGuide } from '@trek/shared';
import { Readable } from 'node:stream';
import { z } from 'zod';
import { TripGuides } from '../../db/entities/TripGuides.entity';
import type { TripGuidesRepository } from '../../db/repositories/TripGuides.repository';
import { UnitOfWork } from '../database/unit-of-work';
import { RealtimeService } from '../realtime/realtime.service';
import { TripAccessService } from '../trip-membership/trip-access.service';
import { StorageService } from '../storage/storage.service';
import { StorageReclaimRegistryService } from '../storage/storage-reclaim-registry.service';
import type { ServedCategory } from '../storage/storage.types';
import { guideBad, guidePhotoKey, uploadedGuidePhoto } from './guide-media';

const missing = () => new HttpException({ error: 'Guide not found' }, 404);
@Injectable()
export class GuidesService {
  constructor(@InjectRepository(TripGuides) private readonly repo: TripGuidesRepository,
    private readonly uow: UnitOfWork, private readonly realtime: RealtimeService,
    private readonly trips: TripAccessService, private readonly storage: StorageService,
    private readonly references: StorageReclaimRegistryService) {}
  onApplicationBootstrap() {
    const namedKeys = async (category: ServedCategory) => category === 'files'
      ? new Set((await this.repo.allPhotos()).flatMap(row => guidePhotosSchema.parse(JSON.parse(row.photos))
        .map(photo => guidePhotoKey(row.trip_id, photo.id).toLowerCase()))) : new Set<string>();
    this.references.register({
      id: 'guides', claims: [{ category: 'files', prefix: '' }], namedKeys,
      namedKeysByCategory: async categories => new Map(await Promise.all(categories.map(async c => [c, await namedKeys(c)] as const))),
      referenced: async (category, keys) => {
        const named = await namedKeys(category);
        return new Set(keys.filter(key => named.has(key.toLowerCase())));
      },
    });
  }
  verifyTripAccess(tripId: number, userId: number) { return this.trips.findAccessible(tripId, userId); }
  broadcast(tripId: number, socket?: string) { this.realtime.broadcast(String(tripId), 'guides:changed', {}, socket); }
  async state(tripId: number): Promise<GuidesState> {
    return this.uow.transactional(async () => {
      const rows = await this.repo.list(tripId);
      const links = await this.repo.links(tripId);
      return {
        guides: rows.map(row => {
          const photos = guidePhotosSchema.parse(JSON.parse(row.photos));
          return { ...row, photos, cover_photo_id: photos[0]?.id ?? null,
            place_ids: links.filter(link => link.guide_id === row.id).map(link => link.place_id) };
        }),
        targets: (await this.repo.places(tripId)).map(place => ({ place_id: place.id, name: place.name })),
      };
    });
  }
  async get(tripId: number, id: number): Promise<TripGuide> {
    const state = await this.state(tripId);
    const guide = state.guides.find(guide => guide.id === id);
    if (!guide) throw missing();
    return guide;
  }
  async save(tripId: number, id: number | null, patch: GuidePatch, uploaded: GuidePhoto[] = []): Promise<TripGuide> {
    const result = await this.uow.transactional(async () => {
      const previous = id === null ? undefined : await this.repo.one(tripId, id);
      if (id !== null && !previous) throw missing();
      const result = guideWriteSchema.safeParse({
        title: patch.title ?? previous?.title,
        source_url: patch.source_url ?? previous?.source_url ?? '',
        content: patch.content ?? previous?.content ?? '',
        place_ids: patch.place_ids ?? [],
        photo_ids: patch.photo_ids,
      });
      if (!result.success) throw new HttpException({ error: result.error.issues.map(issue => issue.message).join('; ') }, 400);
      const { place_ids, photo_ids, ...data } = result.data;
      const oldPhotos = guidePhotosSchema.parse(JSON.parse(previous?.photos ?? '[]'));
      const available = [...oldPhotos, ...uploaded];
      const ids = photo_ids ?? oldPhotos.map(photo => photo.id);
      const photos = ids.map(id => {
        const photo = available.find(photo => photo.id === id);
        if (!photo) throw guideBad('Photos must belong to this guide');
        return photo;
      });
      const cover = photos[0]?.id ?? null;
      if (photos.length > GUIDE_PHOTOS_MAX) throw guideBad('A guide may have up to 20 images');
      const media = { photos: JSON.stringify(photos), cover_photo_id: cover };
      const placeIds = [...new Set(place_ids)];
      if (patch.place_ids !== undefined || id === null) {
        const allowed = new Set((await this.repo.places(tripId)).map(place => place.id));
        if (placeIds.some(place => !allowed.has(place))) throw new HttpException({ error: 'Linked places must belong to this trip' }, 400);
      }
      const now = new Date().toISOString();
      const guideId = id ?? await this.repo.insertGuide({ trip_id: tripId, ...data, ...media, created_at: now, updated_at: now });
      if (id !== null) await this.repo.update(tripId, id, { ...data, ...media, updated_at: now });
      if (patch.place_ids !== undefined || id === null) await this.repo.replaceLinks(guideId, placeIds);
      return { guide: await this.get(tripId, guideId), removed: oldPhotos.filter(photo => !ids.includes(photo.id)) };
    });
    // A storage outage must not turn a committed edit into a reported failure.
    // Unreferenced objects are also reclaimed through the registered source.
    await Promise.allSettled(result.removed.map(photo => this.storage.delete('files', guidePhotoKey(tripId, photo.id))));
    return result.guide;
  }
  async saveMedia(tripId: number, id: number | null, data: string, files: Express.Multer.File[]) {
    let input: unknown;
    try { input = JSON.parse(data); } catch { throw guideBad('Invalid guide data'); }
    const parsed = (id === null ? guideWriteSchema : guidePatchSchema).safeParse(input);
    if (!parsed.success) throw guideBad(parsed.error.issues.map(issue => issue.message).join('; '));
    if (id !== null) await this.get(tripId, id);
    const patch: GuidePatch = parsed.data;
    const draftIds = files.map(file => file.originalname);
    if (draftIds.some(id => !z.uuid().safeParse(id).success) || new Set(draftIds).size !== files.length
      || files.some(file => !patch.photo_ids?.includes(file.originalname))) throw guideBad('Invalid photo references');
    const previous = id === null ? [] : (await this.get(tripId, id)).photos ?? [];
    if (draftIds.some(id => previous.some(photo => photo.id === id))) throw guideBad('An existing photo cannot be replaced');
    const photos = files.map(uploadedGuidePhoto);
    const replacements = new Map(draftIds.map((draft, i) => [draft, photos[i].id]));
    patch.photo_ids = patch.photo_ids?.map(id => replacements.get(id) ?? id);
    // Stage bytes before opening the database transaction; failed saves remove them.
    try {
      const staged = await Promise.allSettled(photos.map((photo, i) => this.storage.put('files', guidePhotoKey(tripId, photo.id),
        Readable.from([files[i].buffer]), { contentType: photo.mime })));
      const failed = staged.find(result => result.status === 'rejected');
      if (failed?.status === 'rejected') throw failed.reason;
      return await this.save(tripId, id, patch, photos);
    } catch (error) {
      await Promise.allSettled(photos.map(photo => this.storage.delete('files', guidePhotoKey(tripId, photo.id))));
      throw error;
    }
  }
  async photo(tripId: number, id: number, photoId: string) {
    const photo = (await this.get(tripId, id)).photos?.find(photo => photo.id === photoId);
    if (!photo) throw missing();
    return { key: guidePhotoKey(tripId, photo.id), mime: photo.mime };
  }
  async remove(tripId: number, id: number) {
    const photos = await this.uow.transactional(async () => {
      const guide = await this.get(tripId, id);
      await this.repo.remove(tripId, id);
      return guide.photos ?? [];
    });
    await Promise.allSettled(photos.map(photo => this.storage.delete('files', guidePhotoKey(tripId, photo.id))));
  }
}
