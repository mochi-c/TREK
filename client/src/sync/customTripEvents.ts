import { addListener, removeListener } from '../api/websocket';

const subscribers = new Set<(tripId: number) => void>();

export function notifyCustomTrip(tripId: number): void {
  for (const listener of subscribers) listener(tripId);
}

export function subscribeCustomTrip(tripId: number, events: Set<string>, refresh: () => void): () => void {
  const remote = (event: Record<string, unknown>) => {
    if (Number(event.tripId) === tripId && events.has(String(event.type))) refresh();
  };
  const local = (id: number) => {
    if (id === tripId) refresh();
  };
  subscribers.add(local);
  addListener(remote);
  return () => {
    subscribers.delete(local);
    removeListener(remote);
  };
}
