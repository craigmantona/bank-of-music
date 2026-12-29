import { isOriginalPeriod, musicBrainzDateRange, selectCanonicalEdition } from "./catalogue-selection.ts";

export const ADMIN_CATALOGUE_MAX_ALBUMS = 10;

export function normaliseCatalogueText(value: unknown) {
  return String(value ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

export function normaliseDateForDatabase(value: unknown) {
  const date = String(value || "").trim();
  if (/^\d{4}$/.test(date)) return `${date}-01-01`;
  if (/^\d{4}-(0[1-9]|1[0-2])$/.test(date)) return `${date}-01`;
  if (/^\d{4}-(0[1-9]|1[0-2])-([0-2]\d|3[01])$/.test(date) && musicBrainzDateRange(date)) return date;
  return null;
}

export function requestedDateMatches(candidate: unknown, requested: unknown) {
  const wanted = String(requested || "").trim();
  if (!wanted) return true;
  const actual = String(candidate || "").trim();
  if (/^\d{4}$/.test(wanted)) return actual.startsWith(wanted);
  if (/^\d{4}-\d{2}$/.test(wanted)) return actual.startsWith(wanted);
  return actual === wanted;
}

function artistCreditIds(value: any) {
  return new Set((value?.["artist-credit"] || [])
    .map((credit: any) => String(credit?.artist?.id || "").toLowerCase())
    .filter(Boolean));
}

function artistName(value: any) {
  return String((value?.["artist-credit"] || [])
    .map((credit: any) => credit?.name || credit?.artist?.name || "")
    .join("") || "").trim();
}

function candidateSummary(group: any) {
  return {
    release_group_id: group.id,
    title: group.title || "",
    first_release_date: group["first-release-date"] || "",
    primary_type: group["primary-type"] || "",
    secondary_types: group["secondary-types"] || []
  };
}

function releaseSummary(release: any) {
  const releaseGroup = release?.["release-group"] || {};
  const formats = [...new Set((release?.media || [])
    .map((medium: any) => String(medium?.format || "").trim())
    .filter(Boolean))];
  return {
    release_id: release.id,
    title: release.title || "",
    artist: artistName(release),
    date: release.date || "",
    country: release.country || "",
    status: release.status || "",
    format: formats.join(" + "),
    release_group_id: releaseGroup.id || "",
    primary_type: releaseGroup["primary-type"] || "",
    secondary_types: releaseGroup["secondary-types"] || []
  };
}

export async function searchReleaseCandidates(
  artistQuery: string,
  titleQuery: string,
  musicBrainzGet: (path: string) => Promise<any>
) {
  const artist = String(artistQuery || "").trim();
  const title = String(titleQuery || "").trim();
  if (!artist || !title) return [];
  const cleanArtist = artist.replaceAll('"', "");
  const cleanTitle = title.replaceAll('"', "");
  const query = `artist:"${cleanArtist}" AND release:"${cleanTitle}"`;
  const data = await musicBrainzGet(
    `/release/?query=${encodeURIComponent(query)}&fmt=json&limit=20`
  );
  return (data.releases || [])
    .filter((release: any) => release?.id && release?.["release-group"]?.id)
    .slice(0, 20)
    .map((release: any) => ({
      ...releaseSummary(release),
      score: Number(release.score || 0),
      importable: release.status === "Official"
    }));
}

export async function searchArtistCandidates(
  name: string,
  musicBrainzGet: (path: string) => Promise<any>
) {
  const clean = String(name || "").trim();
  if (!clean) return [];
  const query = `artist:"${clean.replaceAll('"', "")}"`;
  const data = await musicBrainzGet(`/artist/?query=${encodeURIComponent(query)}&fmt=json&limit=10`);
  return (data.artists || []).map((artist: any) => ({
    id: artist.id,
    name: artist.name || "",
    sort_name: artist["sort-name"] || "",
    disambiguation: artist.disambiguation || "",
    country: artist.country || "",
    type: artist.type || "",
    score: Number(artist.score || 0),
    exact_name: normaliseCatalogueText(artist.name) === normaliseCatalogueText(clean)
  }));
}

async function releaseGroupById(
  id: string,
  musicBrainzGet: (path: string) => Promise<any>
) {
  return musicBrainzGet(`/release-group/${encodeURIComponent(id)}?inc=artist-credits&fmt=json`);
}

async function releasesForGroup(
  id: string,
  musicBrainzGet: (path: string) => Promise<any>
) {
  const data = await musicBrainzGet(
    `/release?release-group=${encodeURIComponent(id)}&status=official&type=album&limit=100&inc=artist-credits&fmt=json`
  );
  return (data.releases || []).filter((release: any) => release?.id);
}

async function completeRelease(
  id: string,
  musicBrainzGet: (path: string) => Promise<any>
) {
  return musicBrainzGet(
    `/release/${encodeURIComponent(id)}?inc=recordings+artist-credits+release-groups&fmt=json`
  );
}

export function flattenTracks(release: any, fallbackArtist: string) {
  const tracks: any[] = [];
  for (const medium of release?.media || []) {
    if (!Array.isArray(medium?.tracks) || !medium.tracks.length) return [];
    if (medium["track-count"] != null && Number(medium["track-count"]) !== medium.tracks.length) return [];
    for (const track of medium.tracks) {
      const title = String(track?.title || track?.recording?.title || "").trim();
      const recordingId = String(track?.recording?.id || "").trim().toLowerCase();
      const trackArtist = artistName(track) || fallbackArtist;
      const releaseTrackLength = Number(track?.length);
      const recordingLength = Number(track?.recording?.length);
      const durationMs = Number.isFinite(releaseTrackLength) && releaseTrackLength > 0
        ? Math.trunc(releaseTrackLength)
        : Number.isFinite(recordingLength) && recordingLength > 0
          ? Math.trunc(recordingLength)
          : null;
      if (!title || !recordingId || !trackArtist) return [];
      tracks.push({
        position: tracks.length + 1,
        medium_position: Number(medium.position || 1),
        medium_track_position: Number(track.position || tracks.length + 1),
        title,
        artist: trackArtist,
        musicbrainz_track_id: String(track?.id || "").trim().toLowerCase() || null,
        musicbrainz_recording_id: recordingId,
        duration_ms: durationMs
      });
    }
  }
  return tracks;
}

export function validateTrackOccurrences(
  tracks: any[],
  { requireTrackIds = false }: { requireTrackIds?: boolean } = {}
) {
  if (!Array.isArray(tracks) || !tracks.length || tracks.length > 500) {
    return { valid: false, reason: "complete_track_listing_unavailable" };
  }
  const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const positions = new Set<number>();
  const trackIds = new Set<string>();
  for (const [index, track] of tracks.entries()) {
    const position = Number(track?.position);
    const recordingId = String(track?.musicbrainz_recording_id || "").trim().toLowerCase();
    const trackId = String(track?.musicbrainz_track_id || "").trim().toLowerCase();
    if (position !== index + 1 || positions.has(position) ||
        !String(track?.title || "").trim() || !String(track?.artist || "").trim() ||
        !uuidPattern.test(recordingId)) {
      return { valid: false, reason: "invalid_track_occurrence_list" };
    }
    if ((requireTrackIds || trackId) && !uuidPattern.test(trackId)) {
      return { valid: false, reason: "musicbrainz_track_identity_required" };
    }
    if (trackId && trackIds.has(trackId)) {
      return { valid: false, reason: "duplicate_musicbrainz_track_identity" };
    }
    positions.add(position);
    if (trackId) trackIds.add(trackId);
  }
  // Titles and recording IDs intentionally are not unique keys. A release can
  // contain reprises, extracts, or the same recording more than once. Each
  // MusicBrainz track ID and album-wide position remains a separate occurrence.
  return { valid: true, reason: null };
}

export async function resolveSelectedRelease({
  releaseId,
  musicBrainzGet,
  findExisting,
  artworkAvailable = async () => true
}: {
  releaseId: string;
  musicBrainzGet: (path: string) => Promise<any>;
  findExisting: (identity: any) => Promise<any | null>;
  artworkAvailable?: (url: string) => Promise<boolean>;
}) {
  const selectedId = String(releaseId || "").trim().toLowerCase();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(selectedId)) {
    return { status: "failed", reason: "valid_release_identity_required" };
  }

  const detail = await completeRelease(selectedId, musicBrainzGet);
  const releaseGroup = detail?.["release-group"] || {};
  const groupId = String(releaseGroup.id || "").trim().toLowerCase();
  const title = String(detail?.title || "").trim();
  const artist = artistName(detail);
  if (detail?.id !== selectedId ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(groupId) ||
      !title || !artist) {
    return { status: "failed", reason: "release_identity_validation_failed" };
  }
  if (detail.status !== "Official") {
    return {
      status: "failed",
      reason: "official_release_required",
      selected_release: releaseSummary(detail)
    };
  }

  const tracks = flattenTracks(detail, artist);
  const trackValidation = validateTrackOccurrences(tracks);
  if (!trackValidation.valid) {
    return {
      status: "failed",
      reason: trackValidation.reason,
      selected_release: releaseSummary(detail)
    };
  }

  const coverUrl = `https://coverartarchive.org/release-group/${encodeURIComponent(groupId)}/front-250`;
  const hasArtwork = await artworkAvailable(coverUrl);
  const identity = {
    title,
    artist,
    musicbrainz_release_id: selectedId,
    musicbrainz_release_group_id: groupId
  };
  const existing = await findExisting(identity);
  return {
    status: existing?.is_deleted ? "needs_correction" : existing ? "already_exists" : "ready",
    reason: existing?.is_deleted ? "matching_album_is_deleted" : undefined,
    existing_album_id: existing?.id || null,
    warnings: [
      ...(String(detail.country || "").toUpperCase() !== "GB" ? ["selected_release_is_not_uk"] : []),
      ...(!hasArtwork ? ["artwork_unavailable"] : [])
    ],
    release_group: candidateSummary(releaseGroup),
    selected_release: releaseSummary(detail),
    album: {
      ...identity,
      cover_art_url: hasArtwork ? coverUrl : "",
      uk_release_date: String(detail.country || "").toUpperCase() === "GB"
        ? normaliseDateForDatabase(detail.date)
        : null,
      original_release_date: normaliseDateForDatabase(releaseGroup["first-release-date"] || detail.date),
      canonical_release_date: normaliseDateForDatabase(detail.date),
      canonical_release_country: String(detail.country || "").toUpperCase()
    },
    tracks
  };
}

export type RequestedAlbum = {
  client_id?: string;
  title?: string;
  uk_release_date?: string;
  release_group_id?: string;
  release_id?: string;
};

export async function resolveExistingAlbumRelease({
  album,
  musicBrainzGet
}: {
  album: any;
  musicBrainzGet: (path: string) => Promise<any>;
}) {
  const releaseId = String(album?.musicbrainz_release_id ||
    (album?.external_source === "musicbrainz" ? album?.external_id : "") || "").trim().toLowerCase();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(releaseId)) {
    return { status: "needs_correction", reason: "stored_release_identity_required" };
  }

  const detail = await completeRelease(releaseId, musicBrainzGet);
  const groupId = String(detail?.["release-group"]?.id || "").trim().toLowerCase();
  const resolvedTitle = String(detail?.title || "").trim();
  const resolvedArtist = artistName(detail);
  if (detail?.id !== releaseId ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(groupId) ||
      !resolvedTitle || !resolvedArtist ||
      normaliseCatalogueText(resolvedTitle) !== normaliseCatalogueText(album?.title) ||
      normaliseCatalogueText(resolvedArtist) !== normaliseCatalogueText(album?.artist) ||
      (album?.musicbrainz_release_group_id &&
        String(album.musicbrainz_release_group_id).toLowerCase() !== groupId)) {
    return { status: "needs_correction", reason: "stored_release_identity_mismatch" };
  }

  const tracks = flattenTracks(detail, resolvedArtist);
  const trackValidation = validateTrackOccurrences(tracks);
  if (!trackValidation.valid) return { status: "failed", reason: trackValidation.reason };
  return {
    status: "ready",
    album: {
      id: Number(album.id),
      title: resolvedTitle,
      artist: resolvedArtist,
      musicbrainz_release_id: releaseId,
      musicbrainz_release_group_id: groupId
    },
    tracks
  };
}

export function releaseGroupArtworkUrl(groupId: string) {
  return `https://coverartarchive.org/release-group/${encodeURIComponent(groupId)}/front-250`;
}

export async function resolveRequestedAlbum({
  artist,
  request,
  exactRelease,
  musicBrainzGet,
  findExisting,
  artworkAvailable = async () => true,
  verifyArtwork = true
}: {
  artist: { id: string; name: string; country?: string };
  request: RequestedAlbum;
  exactRelease?: any;
  musicBrainzGet: (path: string) => Promise<any>;
  findExisting: (identity: any) => Promise<any | null>;
  artworkAvailable?: (url: string) => Promise<boolean>;
  verifyArtwork?: boolean;
}) {
  const base = {
    client_id: request.client_id || "",
    requested_title: String(request.title || "").trim(),
    requested_uk_release_date: String(request.uk_release_date || "").trim()
  };
  if (!artist?.id || !artist?.name || !base.requested_title) {
    return { ...base, status: "needs_correction", reason: "artist_and_album_title_required" };
  }

  let groups: any[] = [];
  if (request.release_group_id) {
    try {
      groups = [await releaseGroupById(request.release_group_id, musicBrainzGet)];
    } catch {
      return { ...base, status: "needs_correction", reason: "release_group_not_found" };
    }
  } else {
    const query = `arid:${artist.id} AND releasegroup:"${base.requested_title.replaceAll('"', "")}"`;
    const data = await musicBrainzGet(
      `/release-group/?query=${encodeURIComponent(query)}&type=album&fmt=json&limit=20`
    );
    groups = data["release-groups"] || [];
  }

  const exactGroups = groups.filter((group: any) =>
    group?.id && group["primary-type"] === "Album" &&
    artistCreditIds(group).has(artist.id.toLowerCase()) &&
    normaliseCatalogueText(group.title) === normaliseCatalogueText(base.requested_title) &&
    requestedDateMatches(group["first-release-date"], base.requested_uk_release_date)
  );

  if (!exactGroups.length) {
    const plausible = groups.filter((group: any) => group?.id &&
      artistCreditIds(group).has(artist.id.toLowerCase())).slice(0, 8);
    return {
      ...base,
      status: "needs_correction",
      reason: "no_exact_release_group_match",
      release_group_candidates: plausible.map(candidateSummary)
    };
  }
  if (exactGroups.length > 1 && !request.release_group_id) {
    return {
      ...base,
      status: "needs_correction",
      reason: "ambiguous_release_group",
      release_group_candidates: exactGroups.map(candidateSummary)
    };
  }

  const group = exactGroups[0];
  // The exact lookup already identifies a release approved by MusicBrainz.
  // Keep group, artist and track validation below and browse legacy responses
  // that do not explicitly establish an official edition.
  const verifiedExact = request.release_id && exactRelease?.id === request.release_id &&
    exactRelease["release-group"]?.id === group.id && exactRelease.status === "Official" &&
    artistCreditIds(exactRelease).has(artist.id.toLowerCase()) ? exactRelease : null;
  const releases = verifiedExact ? [verifiedExact] : await releasesForGroup(group.id, musicBrainzGet);
  const official = releases.filter((release: any) =>
    (!release.status || release.status === "Official") &&
    artistCreditIds(release).has(artist.id.toLowerCase())
  );
  const ukReleases = official.filter((release: any) =>
    String(release.country || "").toUpperCase() === "GB" &&
    isOriginalPeriod(release.date, group["first-release-date"] || "") &&
    requestedDateMatches(release.date, base.requested_uk_release_date)
  );

  let selected: any = null;
  let selectionStrategy = "";
  if (request.release_id) {
    selected = official.find((release: any) => release.id === request.release_id) || null;
    selectionStrategy = "administrator_selected";
    if (!selected) {
      return {
        ...base,
        status: "needs_correction",
        reason: "selected_release_is_not_an_official_artist_release",
        release_group: candidateSummary(group),
        release_candidates: official.slice(0, 20).map(releaseSummary)
      };
    }
  } else {
    const canonical = selectCanonicalEdition(
      official,
      artist.country || "",
      group["first-release-date"] || ""
    );
    selected = canonical.release;
    selectionStrategy = canonical.strategy || "";
    if (!selected || ukReleases.length !== 1 || selected.id !== ukReleases[0].id) {
      return {
        ...base,
        status: "needs_correction",
        reason: ukReleases.length > 1 ? "ambiguous_uk_release" :
          ukReleases.length === 0 ? "uk_release_not_established" : "canonical_release_requires_confirmation",
        release_group: candidateSummary(group),
        release_candidates: official.slice(0, 20).map(releaseSummary),
        uk_release_candidates: ukReleases.map(releaseSummary)
      };
    }
  }

  const detail = verifiedExact || await completeRelease(selected.id, musicBrainzGet);
  if (detail?.id !== selected.id || detail?.["release-group"]?.id !== group.id ||
      !artistCreditIds(detail).has(artist.id.toLowerCase())) {
    return { ...base, status: "failed", reason: "release_identity_validation_failed" };
  }
  const tracks = flattenTracks(detail, artist.name);
  const trackValidation = validateTrackOccurrences(tracks);
  if (!trackValidation.valid) {
    return { ...base, status: "failed", reason: trackValidation.reason };
  }

  const resolvedTitle = String(detail.title || group.title || "").trim();
  const resolvedArtist = artistName(detail) || artist.name;
  const ukReleaseDate = String(base.requested_uk_release_date ||
    (String(selected.country || "").toUpperCase() === "GB" ? selected.date : "")).trim();
  const coverUrl = releaseGroupArtworkUrl(group.id);
  const hasArtwork = verifyArtwork && await artworkAvailable(coverUrl);
  const identity = {
    title: resolvedTitle,
    artist: resolvedArtist,
    musicbrainz_release_id: selected.id,
    musicbrainz_release_group_id: group.id
  };
  const existing = await findExisting(identity);

  return {
    ...base,
    status: existing?.is_deleted ? "needs_correction" : existing ? "already_exists" : "ready",
    reason: existing?.is_deleted ? "matching_album_is_deleted" : undefined,
    existing_album_id: existing?.id || null,
    warnings: [
      ...(String(selected.country || "").toUpperCase() !== "GB" ? ["selected_release_is_not_uk"] : []),
      ...(!ukReleaseDate ? ["uk_release_date_unavailable"] : []),
      ...(!hasArtwork ? ["artwork_unavailable"] : [])
    ],
    release_group: candidateSummary(group),
    selected_release: releaseSummary(selected),
    selection_strategy: selectionStrategy,
    album: {
      ...identity,
      musicbrainz_artist_id: artist.id,
      cover_art_url: hasArtwork ? coverUrl : "",
      uk_release_date: normaliseDateForDatabase(ukReleaseDate),
      original_release_date: normaliseDateForDatabase(group["first-release-date"]),
      canonical_release_date: normaliseDateForDatabase(selected.date),
      canonical_release_country: String(selected.country || "").toUpperCase()
    },
    tracks
  };
}
