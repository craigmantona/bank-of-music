(function initialiseBOMAlbumPresentation() {
  "use strict";

  const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;"
  })[character]);

  function artwork(model) {
    if (!model.artworkUrl) {
      return '<div class="bom-v1-album-artwork bom-v1-album-artwork-missing" role="img" aria-label="Artwork unavailable"><span>bom</span><small>Artwork unavailable</small></div>';
    }
    return `<img class="bom-v1-album-artwork" src="${escapeHtml(model.artworkUrl)}" alt="${escapeHtml(model.title)} cover" decoding="async" fetchpriority="high">`;
  }

  function renderLoading(model) {
    const title = escapeHtml(model.title || "Album");
    const cover = model.artworkUrl
      ? `<img class="bom-vinyl-cover-image" src="${escapeHtml(model.artworkUrl)}" alt="${title} cover" decoding="async" fetchpriority="high">`
      : "";
    return `<article class="bom-v1-album bom-vinyl-reveal">
      <div class="bom-v1-album-back">${model.backControlHtml || ""}</div>
      <section class="bom-v1-album-hero bom-vinyl-hero">
        <div class="bom-vinyl-stage">
          <div class="bom-vinyl-record" aria-hidden="true"><div class="bom-vinyl-disc"></div></div>
          <div class="bom-vinyl-sleeve">
            <div class="bom-vinyl-placeholder" aria-hidden="true"><span>bom</span></div>
            ${cover}
          </div>
        </div>
        <div class="bom-v1-album-identity">
          <h1 tabindex="-1">${title}</h1>
          <div class="bom-v1-album-artist">${escapeHtml(model.artist || "")}</div>
          <p class="bom-vinyl-status" role="status">Getting your album ready…</p>
          <div class="bom-vinyl-messages" aria-hidden="true">
            <span>Dropping the needle…</span>
            <span>Getting the tracks lined up…</span>
            <span>Digging through the record collection…</span>
          </div>
        </div>
      </section>
    </article>`;
  }

  // A missing provider cover must leave the sleeve intact, not a broken image.
  document.addEventListener("error", (event) => {
    if (event.target?.classList?.contains("bom-vinyl-cover-image")) event.target.hidden = true;
  }, true);

  function duration(value) {
    if (!Number.isFinite(value) || value <= 0) return "";
    const seconds = Math.round(value / 1000);
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  }

  function formatReleaseDate(value, precision = "external") {
    const clean = String(value || "").trim();
    if (!clean) return "";
    const match = clean.match(/^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/);
    if (!match) return clean;
    const [, year, month, day] = match;
    const normalizedPrecision = String(precision || "").toLowerCase();
    if (normalizedPrecision === "year" || !month || (normalizedPrecision === "stored" && month === "01" && day === "01")) return year;
    const monthDate = new Date(Date.UTC(Number(year), Number(month) - 1, 1));
    const monthYear = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(monthDate);
    if (normalizedPrecision === "month" || !day) return monthYear;
    return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(Number(year), Number(month) - 1, Number(day))));
  }

  function communityRating(rating, { eligible = true } = {}) {
    if (!rating || !Number.isFinite(rating.average)) return `<span class="bom-v1-rating-empty">${eligible ? "Awaiting more community ratings" : "Community rating unavailable"}</span>`;
    return `<strong>${rating.average.toFixed(1)}</strong><span>/ 10</span>${rating.countBand ? `<small>${escapeHtml(rating.countBand)} community ratings</small>` : ""}`;
  }

  function trackRow(track) {
    const topClass = track.isTopTrack ? " bom-v1-top-track" : "";
    return `<div id="bomTrack-${escapeHtml(track.songId || track.index)}" class="track-row-table bom-v1-track-row${topClass}" data-track-index="${track.index}" data-track-position="${escapeHtml(track.number)}" data-disc-number="${escapeHtml(track.mediumPosition || 1)}" data-disc-track-number="${escapeHtml(track.mediumTrackPosition || track.number)}" data-track-title="${escapeHtml(track.title)}" data-track-artist="${escapeHtml(track.artist)}" data-track-duration-ms="${escapeHtml(track.durationMs || "")}" data-spotify-track-id="${escapeHtml(track.spotifyTrackId || "")}" data-song-id="${escapeHtml(track.songId || "")}">
      <div class="track-col-number">${escapeHtml(track.number)}</div>
      <div class="track-col-title"><button type="button" class="bom-v1-track-open" data-library-type="song" data-song-id="${escapeHtml(track.songId || "")}" aria-label="Open ${escapeHtml(track.title)}"><strong>${escapeHtml(track.title)}</strong>${track.isManual ? '<small>Manual track</small>' : ""}</button><span class="spotify-now-playing-status" data-spotify-now-playing-status role="status" aria-live="polite" aria-atomic="true" aria-hidden="true"><span class="spotify-now-playing-equaliser" aria-hidden="true"><span></span><span></span><span></span></span><span data-spotify-playback-label>Now Playing</span></span>${track.artistControlHtml ? `<small class="bom-v1-track-artists">${track.artistControlHtml}</small>` : ""}</div>
      <div class="bom-v1-track-time" data-label="Time">${duration(track.durationMs)}</div>
      <div class="track-col-average" data-label="Community" ${track.community ? `title="${escapeHtml(track.community.countBand)} community ratings" aria-label="${track.community.average.toFixed(1)} out of 10 from ${escapeHtml(track.community.countBand)} community ratings"` : track.songId ? 'title="More ratings are needed for a community score" aria-label="Awaiting more community ratings"' : 'aria-label="Community rating unavailable"'}>${track.community ? `<strong>${track.community.average.toFixed(1)}</strong><span> / 10</span>` : track.songId ? "Awaiting more ratings" : "Unavailable"}</div>
      <div class="track-col-your-rating${track.personal !== null ? " has-rating" : ""}" data-label="You"><span class="bom-v1-track-rating-slot">${track.ratingControlHtml || `<span class="bom-v1-track-personal-value">${track.personal !== null ? `<strong>${track.personal}</strong><span> / 10</span>` : "—"}</span>`}</span></div>
      <div class="track-col-actions">
        ${track.spotifyControlHtml || '<span class="track-spotify-link is-unavailable" aria-disabled="true">Spotify link unavailable</span>'}
        ${track.saveControlHtml || ""}
      </div>
    </div>`;
  }

  function tracks(model) {
    if (!model.tracks.length) return `<section class="bom-v1-album-section"><h2>Tracks</h2>${window.BOMUI.SectionState({ title: "Track list unavailable", message: "No track information is available for this release." })}</section>`;
    return `<section class="bom-v1-album-section bom-v1-tracks-section">
      <header class="bom-v1-album-section-header"><h2>Tracks</h2><span>${model.trackCount} track${model.trackCount === 1 ? "" : "s"}</span></header>
      <div class="bom-v1-track-table">
        <div class="bom-v1-track-header" aria-hidden="true"><span>#</span><span>Track</span><span>Time</span><span>Community</span><span>You</span><span>Spotify</span></div>
        ${model.tracks.map(trackRow).join("")}
      </div>
    </section>`;
  }

  function recommendationsPlaceholder(model) {
    if (!model.albumId) return "";
    return `<section class="bom-v1-album-section bom-v1-album-recommendations" id="bomV1AlbumRecommendations" data-bom-recommendations-album-id="${escapeHtml(model.albumId)}" aria-live="polite">
      <header class="bom-v1-album-section-header"><h2>${model.personal >= 7 ? "Because you liked this album" : "Discover something similar"}</h2></header>
      ${window.BOMUI.Skeleton({ label: "Loading similar albums", lines: 2 })}
    </section>`;
  }

  function render(model) {
    const meta = [
      model.releaseDate ? `<span>${escapeHtml(formatReleaseDate(model.releaseDate, model.releaseDatePrecision))}</span>` : "",
      `<span>${model.trackCount} track${model.trackCount === 1 ? "" : "s"}</span>`,
      model.durationMs ? `<span>${duration(model.durationMs)}</span>` : ""
    ].filter(Boolean).join("");

    return `<article class="bom-v1-album" data-bom-album-id="${escapeHtml(model.albumId || "")}">
      <div class="bom-v1-album-back">${model.backControlHtml || ""}</div>
      <section class="bom-v1-album-hero">
        <div class="bom-v1-album-artwork-wrap">${artwork(model)}</div>
        <div class="bom-v1-album-identity">
          <div class="bom-v1-album-kind">Album</div>
          <h1>${escapeHtml(model.title)}</h1>
          <div class="bom-v1-album-artist">${model.artistControlHtml || escapeHtml(model.artist)}</div>
          <div class="bom-v1-album-meta">${meta}</div>
          <div class="bom-v1-album-ratings">
            <div><span>Community</span><div class="bom-v1-album-community">${communityRating(model.community, { eligible: Boolean(model.albumId) })}</div></div>
            <div><span>Your album rating</span><div class="bom-v1-album-personal">${model.albumRatingControlHtml || "Not rated"}</div></div>
          </div>
          <div class="bom-v1-album-actions">${model.providerControlHtml || ""}${model.shareControlHtml || ""}</div>
          ${model.adminControlHtml || ""}
        </div>
      </section>
      ${tracks(model)}
      <section class="bom-v1-album-section bom-v1-reviews-wrap" id="bomV1AlbumReviews" aria-live="polite">
        <header class="bom-v1-album-section-header"><h2>Reviews</h2></header>
        ${window.BOMUI.Skeleton({ label: "Loading reviews", lines: 3 })}
      </section>
      ${recommendationsPlaceholder(model)}
    </article>`;
  }

  function renderReviews(html) {
    const target = document.getElementById("bomV1AlbumReviews");
    if (target) target.innerHTML = html;
  }

  function renderRecommendations(model) {
    const target = document.getElementById("bomV1AlbumRecommendations");
    if (!target) return;
    if (!model?.authenticated) {
      target.innerHTML = `<header class="bom-v1-album-section-header"><h2>Discover something similar</h2></header>${window.BOMUI.SectionState({ title: "Sign in for personal recommendations", message: "Rated albums are excluded from your suggestions." })}`;
      return;
    }
    const albums = model.albums || [];
    target.innerHTML = `<header class="bom-v1-album-section-header"><div><h2>${model.heading}</h2><span>${albums.length ? "Based on artist, genre and release era" : ""}</span></div><span>${albums.length ? `${albums.length} albums` : ""}</span></header>
      ${albums.length ? `<div class="bom-v1-recommendation-carousel" role="list" aria-label="${escapeHtml(model.heading)}">${albums.map((album) => `<button type="button" class="bom-v1-recommendation-card" role="listitem" data-library-type="album" data-album-id="${escapeHtml(album.id)}" aria-label="Open ${escapeHtml(album.title)} by ${escapeHtml(album.artist)}">${album.artworkUrl ? `<img src="${escapeHtml(album.artworkUrl)}" alt="" loading="lazy" decoding="async">` : '<span class="bom-v1-recommendation-art-missing" aria-hidden="true">bom</span>'}<span><strong>${escapeHtml(album.title)}</strong><small>${escapeHtml(album.artist)}</small>${album.year ? `<em>${escapeHtml(album.year)}</em>` : ""}</span></button>`).join("")}</div>` : window.BOMUI.SectionState({ title: "No unrated matches yet", message: "Rate more albums to refine your recommendations." })}`;
  }

  document.addEventListener("click", (event) => {
    const trigger = event.target.closest(".bom-v1-track-rating-trigger");
    if (!trigger) return;
    document.querySelectorAll(".bom-v1-track-rating-control[open]").forEach((control) => {
      if (control !== trigger.parentElement) control.removeAttribute("open");
    });
  });

  window.BOMAlbumUI = Object.freeze({ render, renderLoading, renderReviews, renderRecommendations, formatReleaseDate, formatDuration: duration });
})();
