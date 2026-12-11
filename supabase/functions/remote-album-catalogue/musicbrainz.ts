const CACHE_LIMIT = 96;
const CACHE_TTL_MS = 10 * 60_000;
const MAX_PENDING_READS = 12;
const SLOT_WAIT_BUDGET_MS = 3_600;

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
    while (true) {
      const wait = await claimSlot();
      if (wait === 0) break;
      // Stagger contenders so retries for different URLs don't wake in lockstep.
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
      throw new MusicBrainzError(503, 3);
    }
    if (!response.ok) {
      await response.body?.cancel();
      const retryable = [429, 500, 502, 503, 504].includes(response.status);
      const retryAfter = retryable ? retryAfterSeconds(response.headers.get("Retry-After")) : 0;
      if (response.status === 429 || response.status === 503) await claimSlot(retryAfter);
      throw new MusicBrainzError(response.status, retryAfter);
    }
    const value = await response.json().catch(() => { throw new MusicBrainzError(503, 3); });
    cache.set(path, { value, expiresAt: now() + CACHE_TTL_MS });
    if (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value!);
    return value;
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
