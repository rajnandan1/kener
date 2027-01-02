import { browser } from "$app/environment";
import { resolve } from "$app/paths";
import clientResolver from "$lib/client/resolver.js";
import { OwnValue } from "$lib/clientTools";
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
const inFlightBatches = new Set<Promise<void>>();

/** In-memory cache: survives across component mounts, cleared on page refresh */
const cache = new Map<string, MonitorBarResponse>();

const makeBatchKey = (days: number, endOfDayTodayAtTz: number, timezone: string): string =>
  `${days}:${endOfDayTodayAtTz}:${timezone}`;
const makeCacheKey = (tag: string, batchKey: string): string => `${tag}:${batchKey}`;

/** The server rejects requests with more than this many tags */
const MAX_TAGS_PER_REQUEST = 100;

const flushChunk = async (
  batch: BatchState,
  key: string,
  tags: string[],
  days: number,
  endOfDayTodayAtTz: number,
  timezone: string,
): Promise<void> => {
  try {
    const query = `?tags=${encodeURIComponent(tags.join(","))}&endOfDayTodayAtTz=${endOfDayTodayAtTz}&days=${days}&timezone=${encodeURIComponent(timezone)}`;
    const response = await fetch(clientResolver(resolve, "/dashboard-apis/monitor-bars") + query);

    if (!response.ok) {
      throw new Error("Failed to fetch monitor bars");
    }

    const payload = (await response.json()) as MonitorBarsResponse;

    for (const tag of tags) {
      const waiters = batch.waitersByTag.get(tag) || [];
      const item = OwnValue(payload.data, tag);
      if (item) {
        cache.set(makeCacheKey(tag, key), item);
        waiters.forEach((w) => w.resolve(item));
      } else {
        const missingError = new Error(`Monitor data not found for tag: ${tag}`);
        waiters.forEach((w) => w.reject(missingError));
      }
    }
  } catch (err) {
    for (const tag of tags) {
      const waiters = batch.waitersByTag.get(tag) || [];
      waiters.forEach((w) => w.reject(err));
    }
  }
};

const flushBatch = async (key: string, days: number, endOfDayTodayAtTz: number, timezone: string): Promise<void> => {
  const batch = pendingBatches.get(key);
  if (!batch) return;

  pendingBatches.delete(key);
  const tags = Array.from(batch.tags);

  const chunks: string[][] = [];
  for (let i = 0; i < tags.length; i += MAX_TAGS_PER_REQUEST) {
    chunks.push(tags.slice(i, i + MAX_TAGS_PER_REQUEST));
  }

  await Promise.all(chunks.map((chunk) => flushChunk(batch, key, chunk, days, endOfDayTodayAtTz, timezone)));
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
          const flush = flushBatch(key, days, endOfDayTodayAtTz, timezone);
          inFlightBatches.add(flush);
          void flush.finally(() => inFlightBatches.delete(flush));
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

/** Resolves once no monitor-bar request is queued or in flight */
export const waitForMonitorBars = async (): Promise<void> => {
  while (pendingBatches.size || inFlightBatches.size) {
    // queued batches flush on a 0 ms timer, then join inFlightBatches
    await (inFlightBatches.size
      ? Promise.allSettled([...inFlightBatches])
      : new Promise((resolveWait) => setTimeout(resolveWait, 0)));
  }
};
