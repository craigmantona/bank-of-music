const CACHE_LIMIT = 96;
const CACHE_TTL_MS = 10 * 60_000;
const MAX_PENDING_READS = 12;
const SLOT_WAIT_BUDGET_MS = 3_600;
const RETRYABLE_STATUSES = [429, 500, 502, 503, 504];

function readKind(path: string) {
  const resource = path.split(/[/?]/, 3)[1];
  if (resource === "release") return path.startsWith("/release/") && !path.startsWith("/release/?")
    ? "exact_release" : path.startsWith("/release?release-group=") ? "release_group_editions" : "album_search";
  if (resource === "release-group") return "release_group";
  if (resource === "artist") return "artist_search";
  return "track_search";
}

export class MusicBrainzError extends Error {
  readonly status: number;
  readonly retryAfter: number;

  constructor(status: number, retryAfter = 0) {
    super(`MusicBrainz ${status}`);
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

function retryAfterSeconds(value: string | null) {
  if (!value) return 3;
  const seconds = /^\d+$/.test(value) ? Number(value) : (Date.parse(value) - Date.now()) / 1000;
  return Number.isFinite(seconds) ? Math.max(1, Math.min(86400, Math.ceil(seconds))) : 3;
}

export function createMusicBrainzReader({
  claimSlot, fetch, userAgent,
  now = Date.now, sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))
}: {
  claimSlot: (retryAfter?: number) => Promise<number>;
  fetch: typeof globalThis.fetch;
  userAgent: string;
  now?: () => number;
  sleep?: (ms: number) => Promise<unknown>;
}) {
  const cache = new Map<string, { expiresAt: number; value: any }>();
  const pending = new Map<string, Promise<any>>();

  async function request(path: string) {
    const deadline = now() + SLOT_WAIT_BUDGET_MS;
    for (let attempt = 0; ; attempt += 1) {
      while (true) {
        const wait = await claimSlot();
        if (wait === 0) break;
        // Stagger contenders without creating future reservations.
        const delay = wait + 20 + Math.floor(Math.random() * 40);
        if (now() + delay > deadline) throw new MusicBrainzError(503, Math.max(1, Math.ceil(wait / 1000)));
        await sleep(delay);
      }

      let response: Response;
      try {
        response = await fetch(`https://musicbrainz.org/ws/2${path}`, {
          headers: { Accept: "application/json", "User-Agent": userAgent }
        });
      } catch {
        console.warn("MusicBrainz transport failure", readKind(path));
        throw new MusicBrainzError(503, 3);
      }
      if (response.ok) {
        const value = await response.json().catch(() => {
          console.warn("MusicBrainz invalid response", readKind(path));
          throw new MusicBrainzError(503, 3);
        });
        cache.set(path, { value, expiresAt: now() + CACHE_TTL_MS });
        if (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value!);
        return value;
      }

      await response.body?.cancel();
      const retryable = RETRYABLE_STATUSES.includes(response.status);
      const retryHeader = response.headers.get("Retry-After");
      const retryAfter = retryable ? retryAfterSeconds(retryHeader) : 0;
      console.warn("MusicBrainz HTTP response", readKind(path), response.status, retryAfter);
      if (response.status === 429 || response.status === 503) await claimSlot(retryAfter);
      const delay = retryAfter * 1000 + 60;
      // Recover one short provider response at the failed step. Keep the lease,
      // cached reads and original slot-wait budget, and respect long backoffs.
      if (!retryable || !retryHeader || attempt > 0 || now() + delay > deadline) {
        throw new MusicBrainzError(response.status, retryAfter);
      }
      await sleep(delay);
    }
  }

  return async function musicBrainzGet(path: string) {
    const cached = cache.get(path);
    if (cached && cached.expiresAt > now()) return cached.value;
    cache.delete(path);
    const existing = pending.get(path);
    if (existing) return existing;
    if (pending.size >= MAX_PENDING_READS) throw new MusicBrainzError(503, 2);
    const read = request(path);
    pending.set(path, read);
    try {
      return await read;
    } finally {
      pending.delete(path);
    }
  };
}
