import { browser } from "$app/environment";
import { resolve } from "$app/paths";
import clientResolver from "$lib/client/resolver.js";
import type { MonitorBarResponse } from "$lib/server/api-server/monitor-bar/get";

interface MonitorBarsResponse {
  data: Record<string, MonitorBarResponse>;
  missingTags: string[];
}

interface Waiter {
  resolve: (value: MonitorBarResponse) => void;
  reject: (reason?: unknown) => void;
}

interface BatchState {
  tags: Set<string>;
  waitersByTag: Map<string, Waiter[]>;
  timer: ReturnType<typeof setTimeout>;
}

const pendingBatches = new Map<string, BatchState>();

/** In-memory cache: survives across component mounts, cleared on page refresh */
const cache = new Map<string, MonitorBarResponse>();

const makeBatchKey = (days: number, endOfDayTodayAtTz: number, timezone: string): string =>
  `${days}:${endOfDayTodayAtTz}:${timezone}`;
const makeCacheKey = (tag: string, batchKey: string): string => `${tag}:${batchKey}`;

const flushBatch = async (key: string, days: number, endOfDayTodayAtTz: number, timezone: string): Promise<void> => {
  const batch = pendingBatches.get(key);
  if (!batch) return;

  pendingBatches.delete(key);
  const tags = Array.from(batch.tags);

  try {
    const query = `?tags=${encodeURIComponent(tags.join(","))}&endOfDayTodayAtTz=${endOfDayTodayAtTz}&days=${days}&timezone=${encodeURIComponent(timezone)}`;
    const response = await fetch(clientResolver(resolve, "/dashboard-apis/monitor-bars") + query);

    if (!response.ok) {
      throw new Error("Failed to fetch monitor bars");
    }

    const payload = (await response.json()) as MonitorBarsResponse;

    for (const tag of tags) {
      const waiters = batch.waitersByTag.get(tag) || [];
      const item = payload.data[tag];
      if (item) {
        cache.set(makeCacheKey(tag, key), item);
        waiters.forEach((w) => w.resolve(item));
      } else {
        const missingError = new Error(`Monitor data not found for tag: ${tag}`);
        waiters.forEach((w) => w.reject(missingError));
      }
    }
  } catch (err) {
    for (const waiters of batch.waitersByTag.values()) {
      waiters.forEach((w) => w.reject(err));
    }
  }
};

export const requestMonitorBar = (
  tag: string,
  days: number,
  endOfDayTodayAtTz: number,
  timezone: string,
): Promise<MonitorBarResponse> => {
  if (!browser) {
    return Promise.reject(new Error("requestMonitorBar can only be called in the browser"));
  }

  const key = makeBatchKey(days, endOfDayTodayAtTz, timezone);

  // Return cached data immediately if available
  const cached = cache.get(makeCacheKey(tag, key));
  if (cached) {
    return Promise.resolve(cached);
  }

  return new Promise<MonitorBarResponse>((resolvePromise, rejectPromise) => {
    let batch = pendingBatches.get(key);
    if (!batch) {
      batch = {
        tags: new Set<string>(),
        waitersByTag: new Map<string, Waiter[]>(),
        timer: setTimeout(() => {
          void flushBatch(key, days, endOfDayTodayAtTz, timezone);
        }, 0),
      };
      pendingBatches.set(key, batch);
    }

    batch.tags.add(tag);
    const waiters = batch.waitersByTag.get(tag) || [];
    waiters.push({ resolve: resolvePromise, reject: rejectPromise });
    batch.waitersByTag.set(tag, waiters);
  });
};

/** Evict all cached entries (useful if caller needs a forced refresh) */
export const clearMonitorBarCache = (): void => {
  cache.clear();
};

/** Evict cached entries for one monitor, keeping every other monitor's bars */
export const clearMonitorBarCacheForTag = (tag: string): void => {
  const prefix = `${tag}:`;
  for (const key of cache.keys()) {
    if (key.startsWith(prefix)) cache.delete(key);
  }
};
