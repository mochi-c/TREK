import { customTripApi } from '../api/customTrip';
import { currentOfflineDb, enforceBlobBudget, offlineDb } from '../db/offlineDb';
import { trackAccountRequest } from '../sync/authGate';
import { isEffectivelyOffline } from '../sync/networkMode';
import { blobBytes } from '../utils/blobBytes';
import { customAliases } from './customTripRepo';
import { isNetworkError } from './withOfflineFallback';

function cachedPhoto(cached: import('../db/offlineDb').BlobCacheEntry | undefined): Blob | undefined {
  if (!cached) return undefined;
  if (cached.data) return new Blob([cached.data], { type: cached.mime });
  return cached.blob.type ? cached.blob : new Blob([cached.blob], { type: cached.mime });
}

function assertCurrentAccount(dbName: string, isCurrent: () => boolean, signal?: AbortSignal): void {
  if (!isCurrent() || offlineDb.name !== dbName || signal?.aborted) throw new Error('Photo request cancelled');
}

export async function readPrivateTripPhoto(
  tripId: number,
  domain: 'shopping' | 'guides',
  entityId: number,
  photoId: string,
  signal?: AbortSignal
): Promise<Blob> {
  const db = currentOfflineDb();
  const isCurrent = trackAccountRequest();
  const aliases = await customAliases(tripId, domain);
  const id = aliases.ids.get(entityId) ?? entityId;
  const photo = aliases.photos.get(photoId) ?? photoId;
  const path =
    domain === 'guides'
      ? `/trips/${tripId}/guides/${id}/photos/${photo}`
      : `/trips/${tripId}/shopping/items/${id}/photos/${photo}`;
  const writes = await db.mutationQueue.where('tripId').equals(tripId).toArray();
  const upload = writes.find((m) => m.custom?.id === id && m.attachments?.some((f) => f.photoId === photo));
  const local = upload?.attachments?.find((f) => f.photoId === photo);
  const cached = await db.blobCache.get(path);
  assertCurrentAccount(db.name, isCurrent, signal);
  if (local) return new Blob([local.data], { type: local.mime });
  const remembered = cachedPhoto(cached);
  if (remembered) return remembered;
  if (isEffectivelyOffline()) throw new Error('This photo has not been downloaded for offline use');
  try {
    const blob = await customTripApi.photo(path, signal);
    assertCurrentAccount(db.name, isCurrent, signal);
    const data = await blobBytes(blob);
    assertCurrentAccount(db.name, isCurrent, signal);
    await db.blobCache.put({ url: path, tripId, blob, data, bytes: blob.size, mime: blob.type, cachedAt: Date.now() });
    await enforceBlobBudget();
    return blob;
  } catch (err) {
    if (isNetworkError(err)) {
      throw Object.assign(new Error('This photo has not been downloaded for offline use'), { cause: err });
    }
    throw err;
  }
}
