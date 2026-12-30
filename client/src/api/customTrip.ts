import type { QueuedMutation } from '../db/offlineDb';
import apiClient from './client';

/** Rebuild multipart requests from durable bytes on every attempt. */
export function customRequestBody(m: Pick<QueuedMutation, 'body' | 'attachments' | 'custom'>): unknown {
  if (!m.attachments) return m.body;
  const form = new FormData();
  if (m.custom?.kind === 'guide') form.append('data', JSON.stringify(m.body));
  for (const file of m.attachments) form.append(file.field, new Blob([file.data], { type: file.mime }), file.name);
  return form;
}

export const customTripApi = {
  async read<T>(tripId: number, domain: 'shopping' | 'guides'): Promise<T> {
    return (await apiClient.get<T>(`/trips/${tripId}/${domain}`)).data;
  },
  async write(m: QueuedMutation): Promise<unknown> {
    return (
      await apiClient.request({
        method: m.method,
        url: m.url,
        data: customRequestBody(m),
        headers: { 'X-Idempotency-Key': m.id, ...(m.attachments ? { 'Content-Type': 'multipart/form-data' } : {}) },
        timeout: m.attachments ? 60_000 : undefined,
      })
    ).data;
  },
  async photo(path: string, signal?: AbortSignal): Promise<Blob> {
    return (await apiClient.get<Blob>(path, { responseType: 'blob', signal })).data;
  },
  async importGuide(tripId: number, text: string, signal?: AbortSignal): Promise<unknown> {
    return (await apiClient.post(`/trips/${tripId}/guides/import`, { text }, { signal, timeout: 60_000 })).data;
  },
};
