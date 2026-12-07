import axios, { type AxiosAdapter, type AxiosInstance, type InternalAxiosRequestConfig } from "axios";

/**
 * Stale-while-revalidate for GET requests, so pages feel like a single page app:
 * when a page is opened again, its data is shown immediately from memory while the
 * latest data is fetched in the background. If the fresh data differs, the page is
 * told to refresh itself once ("bpp:data-updated").
 *
 * - Only the first requests right after a navigation are served from memory.
 *   Page pollers and button-triggered reloads always hit the server (live data).
 * - Any successful POST/PUT/PATCH/DELETE clears the memory cache.
 * - Memory only (never stored on disk) and keyed by the logged-in token.
 */

const MAX_STALE_MS = 10 * 60 * 1000;
const NAVIGATION_WINDOW_MS = 4000;
const EXCLUDED = [/^\/auth\//i, /\/notifications/i, /\/download/i, /\/export/i];

type Entry = { data: unknown; status: number; statusText: string; savedAt: number };

const cache = new Map<string, Entry>();
const revalidating = new Set<string>();
let navigatedAt = 0;
let remountedThisNavigation = false;
let inflight = 0;
const busyListeners = new Set<(busy: boolean) => void>();
function track<T>(work: Promise<T>): Promise<T> {
  inflight += 1;
  busyListeners.forEach((l) => l(true));
  const done = () => {
    inflight = Math.max(0, inflight - 1);
    if (inflight === 0) busyListeners.forEach((l) => l(false));
  };
  work.then(done, done);
  return work;
}
export function subscribeBusy(listener: (busy: boolean) => void) {
  busyListeners.add(listener);
  return () => { busyListeners.delete(listener); };
}

let lastUpdatedAt = Date.now();
const updatedListeners = new Set<(at: number) => void>();
export function subscribeLastUpdated(listener: (at: number) => void) {
  updatedListeners.add(listener);
  listener(lastUpdatedAt);
  return () => { updatedListeners.delete(listener); };
}
function touchUpdated() {
  lastUpdatedAt = Date.now();
  updatedListeners.forEach((l) => l(lastUpdatedAt));
}

export const DATA_UPDATED_EVENT = "bpp:data-updated";

export function markNavigation() {
  navigatedAt = Date.now();
  remountedThisNavigation = false;
}

export function clearSwrCache() {
  cache.clear();
}

const VOLATILE_KEY = /(updated|refreshed|generated|timestamp|asof|lastupdate|serverTime|now)/i;
function stable(value: unknown): string {
  return JSON.stringify(value, (key, val) => (VOLATILE_KEY.test(key) ? undefined : val));
}

function keyFor(config: InternalAxiosRequestConfig): string {
  const auth = String(config.headers?.Authorization ?? config.headers?.get?.("Authorization") ?? "");
  const params = config.params ? JSON.stringify(config.params) : "";
  return `${auth.slice(-24)}|${config.baseURL ?? ""}${config.url ?? ""}|${params}`;
}

function cacheable(config: InternalAxiosRequestConfig): boolean {
  if ((config.method ?? "get").toLowerCase() !== "get") return false;
  if (config.responseType && config.responseType !== "json") return false;
  const url = config.url ?? "";
  return !EXCLUDED.some((pattern) => pattern.test(url));
}

export function installSwrCache(api: AxiosInstance) {
  const rawNetwork: AxiosAdapter = axios.getAdapter(api.defaults.adapter);
  const network: AxiosAdapter = (config) =>
    Date.now() - navigatedAt < NAVIGATION_WINDOW_MS ? track(rawNetwork(config)) : rawNetwork(config);

  api.defaults.adapter = async (config) => {
    const method = (config.method ?? "get").toLowerCase();

    if (method !== "get") {
      const response = await network(config);
      if (response.status >= 200 && response.status < 300) cache.clear();
      return response;
    }

    if (!cacheable(config)) return network(config);

    const key = keyFor(config);
    const hit = cache.get(key);
    const justNavigated = Date.now() - navigatedAt < NAVIGATION_WINDOW_MS;

    if (hit && justNavigated && Date.now() - hit.savedAt < MAX_STALE_MS) {
      if (!revalidating.has(key)) {
        revalidating.add(key);
        network(config)
          .then((fresh) => {
            if (fresh.status < 200 || fresh.status >= 300) return;
            touchUpdated();
            const changed = stable(fresh.data) !== stable(hit.data);
            cache.set(key, { data: fresh.data, status: fresh.status, statusText: fresh.statusText, savedAt: Date.now() });
            if (changed && !remountedThisNavigation) {
              // At most one refresh per navigation (prevents refresh loops / flicker).
              // The refreshed page is served from the now-fresh cache so it never shows a loader.
              remountedThisNavigation = true;
              navigatedAt = Date.now();
              window.dispatchEvent(new Event(DATA_UPDATED_EVENT));
            }
          })
          .catch(() => undefined)
          .finally(() => revalidating.delete(key));
      }
      return { data: hit.data, status: hit.status, statusText: hit.statusText, headers: {}, config, request: {} };
    }

    const response = await network(config);
    if (response.status >= 200 && response.status < 300) {
      touchUpdated();
      cache.set(key, { data: response.data, status: response.status, statusText: response.statusText, savedAt: Date.now() });
    }
    return response;
  };
}
