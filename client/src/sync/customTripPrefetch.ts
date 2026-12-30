import type { GuidesState, ShoppingState } from '@trek/shared';
import { customTripApi } from '../api/customTrip';
import { currentOfflineDb, enforceBlobBudget, offlineDb } from '../db/offlineDb';
import { readPrivateTripPhoto } from '../repo/privateTripPhotoRepo';

/** Snapshot reads and every private photo are awaited, including tabs never opened. */
export async function cacheCustomTrip(
  tripId: number,
  shoppingEnabled: boolean,
  isCurrent: () => boolean
): Promise<boolean> {
  const db = currentOfflineDb();
  const [shopping, guides] = await Promise.all([
    shoppingEnabled ? customTripApi.read<ShoppingState>(tripId, 'shopping') : Promise.resolve(undefined),
    customTripApi.read<GuidesState>(tripId, 'guides'),
  ]);
  if (!isCurrent() || offlineDb.name !== db.name) return false;
  if (shopping) {
    const previous = await db.shoppingStates.get(tripId);
    if (!isCurrent()) return false;
    await db.shoppingStates.put({ ...previous, tripId, state: shopping });
  }
  const previous = await db.guidesStates.get(tripId);
  if (!isCurrent()) return false;
  await db.guidesStates.put({ ...previous, tripId, state: guides });
  const photos = [
    ...(shopping?.items.flatMap((item) =>
      item.photos.map((photo) => ({ domain: 'shopping' as const, id: item.id, photo: photo.id }))
    ) ?? []),
    ...guides.guides.flatMap((guide) =>
      guide.photos.map((photo) => ({ domain: 'guides' as const, id: guide.id, photo: photo.id }))
    ),
  ];
  let cursor = 0;
  await Promise.all(
    Array.from({ length: Math.min(4, photos.length) }, async () => {
      while (cursor < photos.length) {
        const p = photos[cursor++];
        if (!isCurrent()) return;
        await readPrivateTripPhoto(tripId, p.domain, p.id, p.photo);
      }
    })
  );
  if (!isCurrent()) return false;
  await enforceBlobBudget();
  // Budget eviction can remove early images from a large trip; never claim them downloaded.
  const present = await Promise.all(
    photos.map((p) =>
      db.blobCache.get(
        p.domain === 'guides'
          ? `/trips/${tripId}/guides/${p.id}/photos/${p.photo}`
          : `/trips/${tripId}/shopping/items/${p.id}/photos/${p.photo}`
      )
    )
  );
  if (present.some((p) => !p))
    throw new Error('The offline photo cache is full. Reduce photos or cached trips and download again.');
  return isCurrent();
}
