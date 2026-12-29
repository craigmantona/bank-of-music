import { createClient } from "npm:@supabase/supabase-js@2";
import { getAdminKey, requireAuthenticatedUser } from "../_shared/authorization.ts";
import { createMusicBrainzReader, MusicBrainzError } from "./musicbrainz.ts";
import { catalogueFetch, musicBrainzIdentity } from "../_shared/catalogue-worker.ts";
import {
  normaliseCatalogueText,
  releaseGroupArtworkUrl,
  resolveRequestedAlbum,
  validateTrackOccurrences
} from "../_shared/admin-catalogue.ts";
import {
  runDurationBackfillBatch,
  storedMusicBrainzReleaseId
} from "../_shared/musicbrainz-duration-backfill.ts";

const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
const serviceKey = getAdminKey();
const musicBrainzUserAgent = musicBrainzIdentity(Deno.env.get("MUSICBRAINZ_CONTACT_EMAIL"));
const service = createClient(supabaseUrl, serviceKey, {
  global: { fetch: catalogueFetch },
  auth: { persistSession: false, autoRefreshToken: false }
});

function corsHeaders(request: Request) {
  const origin = request.headers.get("origin") || "";
  const allowed = origin === "https://thebankofmusic.com" ||
    origin === "https://bank-of-music.pages.dev" ||
    /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
  return {
    ...(allowed ? { "Access-Control-Allow-Origin": origin } : {}),
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Access-Control-Expose-Headers": "Retry-After",
    "Content-Type": "application/json",
    "Vary": "Origin"
  };
}

function json(request: Request, body: Record<string, unknown>, status = 200, extraHeaders: Record<string, string> = {}) {
  return Response.json(body, { status, headers: { ...corsHeaders(request), ...extraHeaders } });
}

function uuid(value: unknown) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
    .test(String(value || ""));
}

function catalogueFailureReason(error: any) {
  const code = String(error?.code || "");
  const message = String(error?.message || error || "").toLowerCase();
  if (code === "23505" && message.includes("track occurrences")) {
    return { reason: "invalid_track_occurrence_list", retryable: false };
  }
  if (code === "22023") {
    return { reason: "invalid_track_occurrence_list", retryable: false };
  }
  if (code === "23505") {
    return { reason: "catalogue_identity_conflict", retryable: true };
  }
  if (message.includes("musicbrainz") || message.includes("coordination failed")) {
    return { reason: "musicbrainz_temporarily_unavailable", retryable: true };
  }
  return { reason: "catalogue_creation_failed", retryable: true };
}

const musicBrainzGet = createMusicBrainzReader({
  async claimSlot(retryAfter) {
    const { data, error } = await service.rpc("claim_member_musicbrainz_slot", {
      p_retry_after_seconds: retryAfter ?? null
    });
    if (error || typeof data !== "number") throw new MusicBrainzError(503, 3);
    return data;
  },
  fetch: catalogueFetch,
  userAgent: musicBrainzUserAgent
});

function deferred(request: Request, status: string, reason: string, retryAfter: number, httpStatus = 503) {
  return json(request, { ok: false, status, reason, retry_after_seconds: retryAfter },
    httpStatus, { "Retry-After": String(retryAfter) });
}

const searchLimits = { release: 60, artist: 15, recording: 25 } as const;

function nextAlbumSearchOffset(page: any, offset: number) {
  const returned = Array.isArray(page?.releases) ? page.releases.length : 0;
  const next = offset + returned;
  return returned && Number.isSafeInteger(next) && next < Number(page.count) ? next : null;
}

async function readMemberMetadata(request: Request, body: Record<string, unknown>) {
  if (body.action === "search_metadata" || body.action === "search_album_page") {
    const query = typeof body.query === "string" ? body.query.trim() : "";
    if (!query || query.length > 200) return json(request, { ok: false, error: "Enter a search of up to 200 characters." }, 400);

    if (body.action === "search_album_page") {
      const offset = body.offset;
      if (typeof offset !== "number" || !Number.isSafeInteger(offset) || offset < 0) {
        return json(request, { ok: false, error: "A valid album page offset is required." }, 400);
      }
      const paging = offset ? `&offset=${offset}` : "";
      const results = await musicBrainzGet(`/release/?query=${encodeURIComponent(query)}&fmt=json&limit=${searchLimits.release}${paging}`);
      return json(request, { ok: true, results, next_album_offset: nextAlbumSearchOffset(results, offset) });
    }

    const kinds = body.albums_only ? ["release"] as const : ["release", "artist", "recording"] as const;
    const read = (kind: typeof kinds[number]) =>
      musicBrainzGet(`/${kind}/?query=${encodeURIComponent(query)}&fmt=json&limit=${body.albums_only ? 5 : searchLimits[kind]}`);
    // Give albums the first provider slot, including a short recovery, before
    // optional artist and track results compete for the same capacity.
    const reads = await Promise.allSettled([read("release")]);
    reads.push(...await Promise.allSettled(kinds.slice(1).map(read)));
    const results: Record<string, unknown> = {};
    const unavailable: string[] = [];
    let retryAfter = 0;
    reads.forEach((read, index) => {
      if (read.status === "fulfilled") results[kinds[index]] = read.value;
      else {
        unavailable.push(kinds[index]);
        retryAfter = Math.max(retryAfter, read.reason instanceof MusicBrainzError ? read.reason.retryAfter : 3);
      }
    });
    if (unavailable.length === kinds.length) {
      return deferred(request, "temporarily_busy", "musicbrainz_temporarily_unavailable", retryAfter || 3);
    }
    return json(request, { ok: true, results, unavailable, retry_after_seconds: retryAfter,
      next_album_offset: body.albums_only ? null : nextAlbumSearchOffset(results.release, 0) });
  }

  const id = String(body.id || "").trim().toLowerCase();
  if (!uuid(id)) return json(request, { ok: false, error: "A valid MusicBrainz identity is required." }, 400);
  const path = body.action === "release_metadata"
    ? `/release/${id}?inc=recordings+artist-credits+release-groups&fmt=json`
    : `/release-group/${id}?inc=releases&fmt=json`;
  return json(request, { ok: true, metadata: await musicBrainzGet(path) });
}

async function artworkAvailable(url: string) {
  try {
    const response = await catalogueFetch(url, { method: "HEAD" });
    await response.body?.cancel();
    return response.ok;
  } catch {
    return false;
  }
}

const FOREGROUND_ARTWORK_BUDGET_MS = 800;
declare const EdgeRuntime: { waitUntil(task: Promise<unknown>): void } | undefined;

async function artworkWithinImportBudget(lookup: Promise<boolean>) {
  if (typeof EdgeRuntime === "undefined" || typeof EdgeRuntime.waitUntil !== "function") return await lookup;

  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      lookup,
      new Promise<undefined>(resolve => {
        timer = setTimeout(resolve, FOREGROUND_ARTWORK_BUDGET_MS);
      })
    ]);
  } finally {
    clearTimeout(timer);
  }
}

async function fillDeferredArtwork(lookup: Promise<boolean>, albumId: number, releaseId: string, groupId: string, coverUrl: string) {
  try {
    if (!await lookup) return;
    // Only fill the missing cover on the exact row this request created.
    const { error } = await service.from("albums").update({ cover_art_url: coverUrl })
      .eq("id", albumId).eq("musicbrainz_release_id", releaseId).eq("musicbrainz_release_group_id", groupId)
      .eq("is_deleted", false).is("cover_art_url", null).is("custom_cover", null);
    if (error) console.warn("Deferred album artwork update failed");
  } catch {
    console.warn("Deferred album artwork update failed");
  }
}

async function isReleaseGroupExcluded(releaseGroupId: string) {
  if (!uuid(releaseGroupId)) return false;
  const { data, error } = await service.from("catalogue_release_group_exclusions")
    .select("musicbrainz_release_group_id")
    .eq("musicbrainz_release_group_id", releaseGroupId)
    .maybeSingle();
  if (error) throw new Error("Catalogue exclusion lookup failed");
  return Boolean(data);
}

async function findExisting(identity: any) {
  const select = "id,title,artist,is_deleted,external_source,external_id,musicbrainz_release_id,musicbrainz_release_group_id";
  for (const [exact, query] of [
    [true, () => service.from("albums").select(select)
      .eq("musicbrainz_release_group_id", identity.musicbrainz_release_group_id).limit(10)],
    [true, () => service.from("albums").select(select)
      .eq("musicbrainz_release_id", identity.musicbrainz_release_id).limit(10)],
    [false, () => service.from("albums").select(select).ilike("artist", identity.artist).limit(100)]
  ] as const) {
    const { data, error } = await query();
    if (error) throw new Error("Duplicate lookup failed");
    if (Array.isArray(data) && data.length) {
      const matches = exact ? data : data.filter(album =>
        normaliseCatalogueText(album.title) === normaliseCatalogueText(identity.title) &&
        normaliseCatalogueText(album.artist) === normaliseCatalogueText(identity.artist)
      );
      const match = matches.find(album => !album.is_deleted) || matches[0];
      if (match) return match;
    }
  }
  return null;
}

async function findExistingByRequestedIdentity(releaseId: string, releaseGroupId: string) {
  const select = "id,title,artist,is_deleted";
  const lookups = [
    service.from("albums").select(select).eq("musicbrainz_release_id", releaseId).limit(1).maybeSingle(),
    service.from("albums").select(select).eq("external_source", "musicbrainz").eq("external_id", releaseId).limit(1).maybeSingle(),
    ...(releaseGroupId
      ? [service.from("albums").select(select).eq("musicbrainz_release_group_id", releaseGroupId).limit(1).maybeSingle()]
      : [])
  ];
  for (const lookup of lookups) {
    const { data, error } = await lookup;
    if (error) throw new Error("Duplicate lookup failed");
    if (data) return data;
  }
  return null;
}

type ImportSlot = {
  allowed: boolean;
  lease_token?: string;
  reason?: string;
  retry_after_seconds?: number;
  coalesced?: boolean;
};

async function reserveUserImportSlot(userId: string, releaseId: string, releaseGroupId: string) {
  const { data, error } = await service.rpc("reserve_remote_album_import_slot", {
    p_user_id: userId,
    p_release_id: releaseId,
    p_release_group_id: releaseGroupId || null
  });
  if (error || !data || typeof data.allowed !== "boolean") {
    throw new Error("Album import rate limit unavailable");
  }
  return data as ImportSlot;
}

async function completeUserImportSlot(userId: string, slot: ImportSlot, outcome: string) {
  if (!slot.lease_token) return;
  const { error } = await service.rpc("complete_remote_album_import_slot", {
    p_user_id: userId,
    p_lease_token: slot.lease_token,
    p_outcome: outcome
  });
  if (error) console.warn("Remote album import accounting completion failed");
}

function artistFromRelease(detail: any) {
  const credits = Array.isArray(detail?.["artist-credit"]) ? detail["artist-credit"] : [];
  const ids = [...new Set(credits.map((credit: any) => String(credit?.artist?.id || "").toLowerCase()).filter(Boolean))];
  const name = credits.map((credit: any) => credit?.name || credit?.artist?.name || "").join("").trim();
  if (ids.length !== 1 || !uuid(ids[0]) || !name) return null;
  return { id: ids[0], name, country: "" };
}

async function enrichAlbumDurations(albumId: number) {
  const albumResult = await service.from("albums")
    .select("id,is_deleted,musicbrainz_release_id,external_source,external_id")
    .eq("id", albumId).eq("is_deleted", false).maybeSingle();
  if (albumResult.error) throw new Error("Album duration lookup failed");
  const album = albumResult.data;
  if (!album || !storedMusicBrainzReleaseId(album)) {
    return { status: "skipped", reason: "valid_stored_release_id_required" };
  }
  const fetchSongs = async () => {
    const result = await service.from("songs")
      .select("id,album_id,track_position,external_source,external_id,duration_ms,is_deleted")
      .eq("album_id", albumId).eq("is_deleted", false).order("id");
    if (result.error) throw new Error("Song duration lookup failed");
    return result.data || [];
  };
  const songs = await fetchSongs();
  if (songs.length && songs.every((song: any) => Number.isSafeInteger(Number(song.duration_ms)) && Number(song.duration_ms) > 0)) {
    return { status: "already_complete", songs_populated: 0, durations: songs.map((song: any) => ({ id: song.id, duration_ms: song.duration_ms })) };
  }
  const report = await runDurationBackfillBatch({
    albums: [album],
    dryRun: false,
    fetchSongs: async () => songs,
    fetchRelease: releaseId => musicBrainzGet(
      `/release/${encodeURIComponent(releaseId)}?inc=recordings&fmt=json`
    ),
    updateDuration: async update => {
      const result = await service.from("songs")
        .update({ duration_ms: update.duration_ms })
        .eq("id", update.song_id).eq("album_id", update.album_id)
        .eq("is_deleted", false).is("duration_ms", null)
        .select("id").maybeSingle();
      if (result.error) throw new Error("Song duration update failed");
      return Boolean(result.data?.id);
    }
  });
  const refreshed = await fetchSongs();
  return {
    status: report.failures.length ? "failed" : report.albums_skipped ? "skipped" : "processed",
    ...report,
    durations: refreshed.map((song: any) => ({ id: song.id, duration_ms: song.duration_ms }))
  };
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders(request) });
  if (request.method !== "POST") return json(request, { ok: false, error: "Method not allowed." }, 405);
  if (!supabaseUrl || !serviceKey) return json(request, { ok: false, error: "Catalogue service is unavailable." }, 503);

  const authorization = await requireAuthenticatedUser(request, { allowAnonymous: false });
  if (!authorization.ok) {
    const denied = authorization.response;
    return json(request, await denied.clone().json(), denied.status);
  }

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return json(request, { ok: false, error: "Valid JSON is required." }, 400);
  }

  let activeImportSlot: ImportSlot | null = null;
  let importSlotCompleted = false;
  const completeImport = async (outcome: "succeeded" | "already_exists" | "transient_failure" | "invalid_failure") => {
    if (!activeImportSlot || importSlotCompleted) return;
    importSlotCompleted = true;
    await completeUserImportSlot(authorization.userId!, activeImportSlot, outcome);
  };

  try {
    if (body?.action === "search_metadata" || body?.action === "search_album_page" || body?.action === "release_metadata" || body?.action === "release_group_metadata") {
      return await readMemberMetadata(request, body);
    }
    if (body?.action === "enrich_album_durations") {
      const albumId = Number(body.album_id);
      if (!Number.isSafeInteger(albumId) || albumId <= 0) {
        return json(request, { ok: false, error: "Choose a valid BOM album." }, 400);
      }
      return json(request, { ok: true, enrichment: await enrichAlbumDurations(albumId) });
    }
    const releaseId = String(body?.release_id || "").trim().toLowerCase();
    const expectedGroupId = String(body?.release_group_id || "").trim().toLowerCase();
    if (!uuid(releaseId) || (expectedGroupId && !uuid(expectedGroupId))) {
      return json(request, { ok: false, status: "needs_correction", reason: "exact_release_identity_required" }, 400);
    }
    if (expectedGroupId && await isReleaseGroupExcluded(expectedGroupId)) {
      return json(request, { ok: true, status: "needs_correction", reason: "release_group_excluded_by_administrator" });
    }

    const existingRequestedAlbum = await findExistingByRequestedIdentity(releaseId, expectedGroupId);
    if (existingRequestedAlbum) {
      return existingRequestedAlbum.is_deleted
        ? json(request, { ok: true, status: "needs_correction", reason: "matching_album_is_deleted", album_id: existingRequestedAlbum.id })
        : json(request, { ok: true, status: "already_exists", album_id: existingRequestedAlbum.id });
    }

    const importSlot = await reserveUserImportSlot(
      authorization.userId!, releaseId, expectedGroupId
    );
    if (!importSlot.allowed) {
      const retryAfter = Math.max(1, Math.ceil(Number(importSlot.retry_after_seconds || 5)));
      const reason = String(importSlot.reason || "import_capacity_unavailable");
      if (reason === "release_in_progress") return deferred(request, "import_in_progress", reason, retryAfter, 409);
      if (reason === "user_import_in_progress" || reason === "global_capacity") {
        return deferred(request, "temporarily_busy", reason, retryAfter);
      }
      return deferred(request, "rate_limited", reason, retryAfter, 429);
    }
    activeImportSlot = importSlot;

    const exactRelease = await musicBrainzGet(
      `/release/${encodeURIComponent(releaseId)}?inc=recordings+artist-credits+release-groups&fmt=json`
    );
    const groupId = String(exactRelease?.["release-group"]?.id || "").toLowerCase();
    const artist = artistFromRelease(exactRelease);
    const title = String(exactRelease?.title || "").trim();
    const releaseGroupTitle = String(exactRelease?.["release-group"]?.title || title).trim();
    if (exactRelease?.id !== releaseId || !uuid(groupId) || !artist || !title ||
        (expectedGroupId && expectedGroupId !== groupId)) {
      await completeImport("invalid_failure");
      return json(request, { ok: true, status: "needs_correction", reason: "release_identity_validation_failed" });
    }
    if (await isReleaseGroupExcluded(groupId)) {
      await completeImport("invalid_failure");
      return json(request, { ok: true, status: "needs_correction", reason: "release_group_excluded_by_administrator" });
    }

    // The generic resolver treats a failed group lookup as a missing group.
    // Check it here so temporary provider failures remain retryable.
    const groupPath = `/release-group/${groupId}?inc=artist-credits&fmt=json`;
    const releaseGroup = await musicBrainzGet(groupPath);
    const exactPath = `/release/${releaseId}?inc=recordings+artist-credits+release-groups&fmt=json`;
    const preview: any = await resolveRequestedAlbum({
      artist,
      // Edition qualifiers such as "(Deluxe)" belong to the release. Group
      // eligibility must compare the canonical release-group title instead.
      request: { title: releaseGroupTitle, release_group_id: groupId, release_id: releaseId },
      exactRelease,
      musicBrainzGet: path => path === groupPath ? Promise.resolve(releaseGroup) :
        path === exactPath ? Promise.resolve(exactRelease) : musicBrainzGet(path),
      findExisting,
      verifyArtwork: false
    });
    if (preview.status === "already_exists") {
      await completeImport("already_exists");
      return json(request, { ok: true, status: "already_exists", album_id: preview.existing_album_id });
    }
    if (preview.status !== "ready") {
      const reason = preview.reason || "catalogue_confirmation_required";
      const failed = preview.status === "failed";
      await completeImport("invalid_failure");
      return json(request, {
        ok: !failed,
        status: failed ? "failed" : "needs_correction",
        reason,
        retryable: reason === "complete_track_listing_unavailable"
      }, failed ? 422 : 200);
    }

    const occurrenceValidation = validateTrackOccurrences(preview.tracks, { requireTrackIds: true });
    if (!occurrenceValidation.valid) {
      await completeImport("invalid_failure");
      return json(request, {
        ok: false,
        status: "failed",
        reason: occurrenceValidation.reason,
        retryable: false
      }, 422);
    }

    const coverUrl = releaseGroupArtworkUrl(groupId);
    const artworkLookup = artworkAvailable(coverUrl);
    const hasArtwork = await artworkWithinImportBudget(artworkLookup);
    const { data, error } = await service.rpc("admin_add_catalogue_album", {
      p_album: { ...preview.album, cover_art_url: hasArtwork ? coverUrl : "" },
      p_tracks: preview.tracks
    });
    if (error) {
      const failure = catalogueFailureReason(error);
      await completeImport(failure.retryable ? "transient_failure" : "invalid_failure");
      console.warn("Remote album catalogue write rejected", String(error.code || "unknown"));
      return json(request, { ok: false, status: "failed", ...failure },
        failure.retryable ? 409 : 422);
    }
    await completeImport(data?.status === "added" ? "succeeded" : "already_exists");
    if (hasArtwork === undefined && data?.status === "added" && typeof EdgeRuntime !== "undefined") {
      const task = fillDeferredArtwork(artworkLookup, data.album_id, releaseId, groupId, coverUrl);
      try {
        EdgeRuntime.waitUntil(task);
      } catch {
        await task;
      }
    }
    return json(request, { ok: true, ...data });
  } catch (error) {
    if (error instanceof MusicBrainzError) {
      if (error.status === 404) {
        await completeImport("invalid_failure");
        return json(request, { ok: false, status: "needs_correction", reason: "musicbrainz_release_not_found" }, 404);
      }
      await completeImport("transient_failure");
      return deferred(request, "temporarily_busy", "musicbrainz_temporarily_unavailable", error.retryAfter || 3);
    }
    const failure = catalogueFailureReason(error);
    await completeImport("transient_failure");
    console.warn("Remote album catalogue request failed", failure.reason);
    return json(request, { ok: false, status: "failed", ...failure }, 503);
  }
});
