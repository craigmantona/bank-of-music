(function () {
  "use strict";

  const pageSize = 200;
  const previewSize = 5;
  const detailPageSize = 20;
  const dateFormat = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: "UTC" });
  const scoreFormat = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 20 });
  const dateSources = {
    "album-release": "album release",
    "track-album-release": "dated album appearance",
    "chart-date": "chart date"
  };
  let activeView;

  function checkRequest(signal, isCurrent) {
    if (signal.aborted || !isCurrent()) throw new DOMException("Private session ended", "AbortError");
  }

  async function loadRatings(client, signal, isCurrent) {
    const rows = [];
    let afterKind = 0;
    let afterId = "0";
    while (true) {
      checkRequest(signal, isCurrent);
      const { data, error } = await client.rpc("get_my_music_dna_ratings", {
        p_after_kind: afterKind,
        p_after_id: afterId,
        p_limit: pageSize
      }).abortSignal(signal);
      checkRequest(signal, isCurrent);
      if (error || !Array.isArray(data)) throw new Error("Music DNA ratings unavailable");
      for (const row of data) {
        const kind = Number(row.kind);
        const id = String(row.rating_id);
        if (![1, 2, 3].includes(kind) || !/^[1-9]\d*$/.test(id) ||
            kind < afterKind || (kind === afterKind && BigInt(id) <= BigInt(afterId))) {
          throw new Error("Invalid Music DNA rating page");
        }
        afterKind = kind;
        afterId = id;
        rows.push(row);
      }
      if (data.length < pageSize) return normalizeRatings(rows);
    }
  }

  function normalizeRatings(rows) {
    const ratings = new Map();
    for (const row of rows) {
      const score = Number(row.score);
      if (row.score == null || row.score === "" || !Number.isFinite(score) || score < 0 || score > 10) continue;
      const kind = Number(row.kind);
      const album = kind === 1;
      const provisional = kind === 3;
      const key = kind === 2 && row.canonical_id
        ? "recording:" + row.canonical_id
        : kind + ":" + (row.item_id || "rating:" + row.rating_id);
      const artist = row.artist?.trim() || "";
      const artistKey = row.artist_id || (artist && artist.normalize("NFKC").replace(/\s+/g, " ").toLowerCase());
      const releaseYear = Number(row.release_year);
      const validYear = Number.isInteger(releaseYear) && releaseYear >= 1000 && releaseYear <= 9999;
      const timestamp = row.first_rated_at ? Date.parse(row.first_rated_at) : NaN;
      const rating = {
        key, score, album, provisional, timestamp, artist, artistKey,
        canonicalRating: row.canonical_rating === true,
        title: row.title?.trim() || (album ? "Album details unavailable" : "Track details unavailable"),
        albumIds: Array.isArray(row.album_ids) ? row.album_ids : [],
        year: validYear ? releaseYear : null,
        decade: validYear ? `${Math.floor(releaseYear / 10) * 10}s` : "Unknown",
        yearSource: dateSources[row.year_source] || ""
      };
      const saved = ratings.get(key);
      if (!saved) {
        ratings.set(key, rating);
        continue;
      }
      // SQL returns ascending rating IDs. The canonical score wins over a legacy copy.
      const winner = rating.canonicalRating && !saved.canonicalRating ? rating : saved;
      const timestamps = [saved.timestamp, rating.timestamp].filter(Number.isFinite);
      ratings.set(key, { ...winner, timestamp: timestamps.length ? Math.min(...timestamps) : NaN });
    }
    return [...ratings.values()];
  }

  function average(ratings) {
    return ratings.reduce((sum, row) => sum + row.score, 0) / ratings.length;
  }

  function groupRatings(ratings, keyFor, labelFor = keyFor) {
    const groups = new Map();
    for (const rating of ratings) {
      const key = keyFor(rating);
      if (!groups.has(key)) groups.set(key, { key, label: String(labelFor(rating)), rows: [] });
      groups.get(key).rows.push(rating);
    }
    return [...groups.values()].map((group) => ({ ...group, average: average(group.rows) }));
  }

  function rankGroups(groups, mode, minimum) {
    return groups.filter((group) => group.rows.length >= minimum).sort((a, b) => {
      const count = b.rows.length - a.rows.length;
      const score = b.average - a.average;
      return (mode === "average" ? score || count : count || score) ||
        a.label.localeCompare(b.label, "en-GB") || String(a.key).localeCompare(String(b.key), "en-GB");
    });
  }

  function summarize(ratings) {
    const decades = groupRatings(ratings, (rating) => rating.decade);
    const artists = groupRatings(ratings, (rating) => rating.artistKey, (rating) => rating.artist || "Unknown");
    const periods = groupRatings(ratings.filter((rating) => Number.isFinite(rating.timestamp)),
      (rating) => String(new Date(rating.timestamp).getUTCFullYear())).sort((a, b) => a.key - b.key);
    const albums = ratings.filter((rating) => rating.album);
    return { decades, artists, periods, albums, perfect: ratings.filter((rating) => rating.score === 10) };
  }

  function identity(ratings, { decades, artists }) {
    const knownDecades = rankGroups(decades.filter((group) => group.key !== "Unknown"), "count", 1);
    const knownArtists = rankGroups(artists.filter((group) => group.key), "count", 1);
    const topDecade = knownDecades[0];
    const topArtist = knownArtists[0];
    const total = ratings.length;
    if (total < 8) return {
      title: "Your taste is taking shape",
      detail: total
        ? `${total} ${total === 1 ? "rating" : "ratings"} in. As you rate more music, we’ll look for the artists and eras that recur.`
        : "Rate a track or album to start seeing your taste take shape.",
      evidence: ratings, evidenceTitle: "Your first ratings"
    };
    if (!topArtist && !topDecade) return {
      title: "Your taste is taking shape",
      detail: `You have ${total} ratings. When artist or release details are available, we can show what ties them together.`,
      evidence: ratings, evidenceTitle: "Your ratings"
    };
    if (topArtist && topArtist.rows.length >= total / 3 &&
        topArtist.rows.length > (knownArtists[1]?.rows.length || 0)) return {
      title: "Artist loyalist",
      detail: `${topArtist.label} is the artist you’ve rated most, with ${topArtist.rows.length} of your ${total} ratings.`,
      evidence: topArtist.rows, evidenceTitle: topArtist.label + " · Identity ratings"
    };
    if (topDecade && topDecade.rows.length >= total * 0.6) return {
      title: "Decade devotee",
      detail: `The ${topDecade.label} stand out. ${topDecade.rows.length} of your ${total} rated tracks and albums are dated to that decade.`,
      evidence: topDecade.rows, evidenceTitle: topDecade.label + " · Identity ratings"
    };
    if (knownDecades.length >= 4 && knownArtists.length >= 6) {
      const eras = knownDecades.map((group) => group.key).sort();
      return {
        title: "Cross-decade explorer",
        detail: `Your rated music stretches from the ${eras[0]} to the ${eras.at(-1)}, spanning ${knownDecades.length} decades and ${knownArtists.length} distinct artist credits.`,
        evidence: ratings.filter((rating) => rating.decade !== "Unknown"), evidenceTitle: "Ratings with known decades"
      };
    }
    const breadth = [];
    if (knownArtists.length) breadth.push(`${knownArtists.length} distinct artist ${knownArtists.length === 1 ? "credit" : "credits"}`);
    if (knownDecades.length) breadth.push(`${knownDecades.length} known ${knownDecades.length === 1 ? "decade" : "decades"}`);
    return {
      title: "Your own mix",
      detail: `Your ${total} ratings span ${breadth.join(" and ")}. There’s room for different favourites to emerge.`,
      evidence: ratings, evidenceTitle: "The ratings behind your mix"
    };
  }

  function mixtapeInsights(ratings, { decades, artists, periods }) {
    const insights = [];
    const names = new Intl.ListFormat("en-GB", { style: "long", type: "conjunction" });

    function leaders(groups) {
      const ranked = rankGroups(groups, "count", 1);
      const count = ranked[0]?.rows.length;
      return ranked.filter((group) => group.rows.length === count);
    }

    function tiedLabels(groups) {
      const firstLabels = names.format(groups.slice(0, 3).map((group) => group.label));
      return groups.length > 3 ? firstLabels + ` and ${groups.length - 3} more` : firstLabels;
    }

    const topDecades = leaders(decades.filter((group) => group.key !== "Unknown"));
    if (topDecades.length) {
      const top = topDecades[0];
      insights.push({
        theme: "decades", label: "The eras you rate", section: "Decade DNA", action: "Explore decades",
        title: topDecades.length > 1 ? `${topDecades.length} decades share the lead` : `The ${top.label} keep showing up`,
        detail: topDecades.length > 1
          ? `${tiedLabels(topDecades.slice().sort((a, b) => a.label.localeCompare(b.label, "en-GB")))} each account for ${top.rows.length} ${top.rows.length === 1 ? "rating" : "ratings"}.`
          : `${top.rows.length} of your ${ratings.length} ratings come from music dated to that decade.`
      });
    }
    const topArtists = leaders(artists.filter((group) => group.key));
    if (topArtists.length) {
      const top = topArtists[0];
      const items = top.rows.length === 1 ? "item" : "items";
      insights.push({
        theme: "artists", label: "Your most-rated artists", section: "Artist DNA", action: "Explore artists",
        title: topArtists.length > 1 ? "A shared top spot" : `${top.label} leads your artist ratings`,
        detail: topArtists.length > 1
          ? `${tiedLabels(topArtists)} each appear on ${top.rows.length} rated ${items}.`
          : `You’ve rated ${top.rows.length} ${items} credited to this artist.`
      });
    }
    const latest = periods.at(-1);
    if (latest) {
      const count = latest.rows.length;
      insights.push({
        theme: "evolution", label: "Your ratings over time", section: "Musical evolution", action: "See your evolution",
        title: `Your ${latest.label} ratings`,
        detail: `${count} of your current ratings ${count === 1 ? "was" : "were"} first saved in ${latest.label}. Open a year to explore the release decades within it.`
      });
    }
    if (ratings.length && !insights.length) {
      insights.push({
        theme: "evolution", label: "Your rating style", section: "Rating personality", action: "Explore scores",
        title: "Your scores tell the story so far",
        detail: `You’ve saved ${ratings.length} ${ratings.length === 1 ? "rating" : "ratings"}. Artist and release details will add more context as they become available.`
      });
    }
    return insights;
  }

  function ratedAlbums(albums) {
    return albums.map((album) => ({
      key: album.key, label: album.title, rows: [album], average: album.score
    }));
  }

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  function button(className, label, action) {
    const node = element("button", className, label);
    node.type = "button";
    node.addEventListener("click", action);
    return node;
  }

  function selectControl(label, options, value, onChange) {
    const field = element("label", "dna-field", label);
    const select = element("select");
    for (const [key, name] of options) {
      const option = element("option", "", name);
      option.value = key;
      select.append(option);
    }
    select.value = value;
    select.addEventListener("change", () => onChange(select.value));
    field.append(select);
    return field;
  }

  function panel(title, description) {
    const section = element("section", "dna-panel");
    const heading = element("h4", "", title);
    heading.tabIndex = -1;
    section.append(heading);
    if (description) section.append(element("p", "dna-muted", description));
    return section;
  }

  function renderOverview(dashboard, ratings, summary, pick, showCharts) {
    const profile = identity(ratings, summary);
    const hero = element("section", "dna-identity");
    const identityText = element("div", "dna-identity-text");
    identityText.append(element("p", "dna-eyebrow", "Your musical identity"),
      element("h3", "", ratings.length ? profile.title : "Your first side is unwritten"),
      element("p", "dna-identity-copy", profile.detail));
    if (ratings.length) {
      identityText.append(button("dna-primary", "View supporting ratings", (event) =>
        pick(profile.evidenceTitle, profile.evidence, event.currentTarget)));
    }
    const collage = element("div", ratings.length ? "dna-collage" : "dna-blank-record");
    collage.setAttribute("aria-hidden", "true");
    if (ratings.length) {
      for (let index = 0; index < 4; index++) collage.append(element("span", "dna-cover"));
    }
    hero.append(identityText, collage);
    dashboard.append(hero);

    const stats = element("section", "dna-stats");
    stats.setAttribute("aria-label", "Headline statistics");
    const statItems = [
      ["Rated items", String(ratings.length), ratings.length, (control) => pick("All ratings", ratings, control)],
      ["Average score", ratings.length ? average(ratings).toFixed(1) + "/10" : "—", ratings.length,
        (control) => showCharts(control, "Rating personality")],
      ["Perfect 10s", String(summary.perfect.length), summary.perfect.length,
        (control) => pick("Perfect 10 collection", summary.perfect, control)]
    ];
    for (const [label, value, count, action] of statItems) {
      const item = button("dna-stat", "", (event) => action(event.currentTarget));
      item.append(element("b", "", value), element("span", "", label));
      item.disabled = count === 0;
      stats.append(item);
    }
    dashboard.append(stats);
    if (!ratings.length) return;

    const insights = mixtapeInsights(ratings, summary);
    const mixtape = element("section", "dna-mixtape");
    const navigation = element("div", "dna-chapter-nav");
    const header = element("div", "dna-overview-heading");
    const story = element("div");
    story.setAttribute("aria-live", "polite");
    const position = element("span", "dna-chapter-position");
    let index = 0;
    function changeChapter(step) {
      index = (index + step + insights.length) % insights.length;
      const insight = insights[index];
      const card = element("article", "dna-insight");
      card.dataset.theme = insight.theme;
      card.append(element("p", "dna-eyebrow", insight.label),
        element("h4", "", insight.title), element("p", "dna-insight-copy", insight.detail),
        button("dna-insight-action", insight.action, (event) => showCharts(event.currentTarget, insight.section)));
      position.textContent = `${index + 1} / ${insights.length}`;
      story.replaceChildren(card);
    }
    header.append(element("h3", "", "Inside your mixtape"));
    if (insights.length > 1) {
      navigation.append(button("dna-control", "Previous", () => changeChapter(-1)), position,
        button("dna-control", "Next", () => changeChapter(1)));
      header.append(navigation);
    }
    changeChapter(0);
    mixtape.append(header, story);
    dashboard.append(mixtape);

    const chartsLink = element("section", "dna-chart-link");
    const intro = element("div");
    intro.append(element("h3", "", "Dig into your DNA"),
      element("p", "", "Explore the charts, rank your favourites and see the ratings behind them."));
    chartsLink.append(intro, button("dna-primary", "Open all charts", (event) => showCharts(event.currentTarget)));
    dashboard.append(chartsLink);

    const albums = rankGroups(ratedAlbums(summary.albums), "average", 1).slice(0, 4);
    if (albums.length) {
      const shelf = element("section", "dna-shelf");
      const heading = element("div", "dna-overview-heading");
      const covers = element("div", "dna-shelf-grid");
      const tracksByAlbum = groupTracksByAlbum(ratings);
      heading.append(element("h3", "", "Highest-rated albums"),
        button("dna-control", "Album DNA", (event) => showCharts(event.currentTarget, "Album DNA")));
      albums.forEach(({ rows: [album] }, index) => {
        const card = button("dna-album-card", "", (event) => pick(album.title,
          [album, ...(tracksByAlbum.get(album.albumIds[0]) || [])], event.currentTarget,
          [album.artist, album.year].filter(Boolean).join(" · ")));
        const sleeve = element("span", "dna-album-sleeve", album.title);
        sleeve.dataset.palette = String(index);
        sleeve.setAttribute("aria-hidden", "true");
        card.append(sleeve, element("strong", "", album.title),
          element("span", "dna-muted", album.artist || "Unknown artist"),
          element("b", "dna-score", scoreFormat.format(album.score) + "/10"));
        covers.append(card);
      });
      shelf.append(heading, covers);
      dashboard.append(shelf);
    }
  }

  function renderView(view, ratings) {
    const { dashboard, analytics, details, dialog } = view;
    let screen = dashboard;

    function switchTo(next, focus, top = 0) {
      checkRequest(view.controller.signal, view.isCurrent);
      screen.hidden = true;
      screen = next;
      screen.hidden = false;
      dialog.scrollTop = top;
      focus.focus({ preventScroll: true });
    }

    function pick(title, list, control, extra) {
      checkRequest(view.controller.signal, view.isCurrent);
      const previous = screen;
      const scroll = dialog.scrollTop;
      details.replaceChildren();
      const back = button("dna-control", previous === analytics ? "Back to charts" : "Back to Music DNA", () => {
        switchTo(previous, control, scroll);
        details.replaceChildren();
      });
      const heading = element("h3", "dna-detail-title", title);
      heading.tabIndex = -1;
      details.append(back, heading, element("p", "dna-muted", `${list.length} saved ${list.length === 1 ? "rating" : "ratings"}`));
      if (extra) details.append(element("p", "dna-muted", extra));
      const ordered = list.slice().sort((a, b) => b.score - a.score ||
        a.title.localeCompare(b.title, "en-GB") || a.key.localeCompare(b.key, "en-GB"));
      const results = element("ul", "dna-results");
      details.append(results);
      let cursor = 0;
      const more = button("dna-control", "Show more ratings", () => appendPage(true));

      function appendPage(moveFocus = false) {
        const fragment = document.createDocumentFragment();
        for (const rating of ordered.slice(cursor, cursor + detailPageSize)) {
          const row = element("li", "dna-result");
          const type = rating.album ? "Album" : rating.provisional ? "Provisional chart track" : "Track";
          const year = rating.year ? `${rating.year} · ${rating.yearSource}` : "Date unknown";
          const firstRated = Number.isFinite(rating.timestamp) ? "First rated " + dateFormat.format(rating.timestamp) : "";
          const info = element("div");
          info.append(element("strong", "", rating.title),
            element("span", "dna-muted", [rating.artist, type, year, firstRated].filter(Boolean).join(" · ")));
          row.append(info, element("b", "dna-score", scoreFormat.format(rating.score) + "/10"));
          fragment.append(row);
        }
        const firstNew = fragment.firstElementChild;
        results.append(fragment);
        cursor += detailPageSize;
        more.hidden = cursor >= ordered.length;
        if (moveFocus && firstNew) {
          firstNew.tabIndex = -1;
          firstNew.focus();
        }
      }

      details.append(more);
      appendPage();
      switchTo(details, heading);
    }

    let chartReturn;
    let overviewScroll;
    const chartsHeading = element("h3", "dna-detail-title", "Explore your Music DNA");
    chartsHeading.tabIndex = -1;

    function showCharts(control, sectionTitle) {
      checkRequest(view.controller.signal, view.isCurrent);
      chartReturn = control;
      overviewScroll = dialog.scrollTop;
      if (!analytics.childElementCount) {
        analytics.append(button("dna-control", "Back to Music DNA", () => switchTo(dashboard, chartReturn, overviewScroll)), chartsHeading);
        renderAnalytics(analytics, ratings, pick);
      }
      const target = sectionTitle && Array.from(analytics.querySelectorAll(".dna-panel > h4"))
        .find((heading) => heading.textContent === sectionTitle);
      switchTo(analytics, target || chartsHeading);
      if (target) target.closest(".dna-panel").scrollIntoView({ block: "start" });
    }

    renderOverview(dashboard, ratings, summarize(ratings), pick, showCharts);
  }

  function renderAnalytics(analytics, ratings, pick) {
    let type = "all";
    let mode = "count";
    let minimum = 1;
    const filter = element("div", "dna-filters");
    const charts = element("div", "dna-grid");
    const filterStatus = element("p", "dna-muted dna-filter-status");
    filterStatus.setAttribute("aria-live", "polite");
    const expandedPanels = new Set();
    filter.append(
      selectControl("Include", [["all", "Tracks & albums"], ["tracks", "Tracks"], ["albums", "Albums"]], type, (value) => {
        type = value;
        updateCharts();
      }),
      selectControl("Rank decades & artists by", [["count", "Most rated"], ["average", "Highest average"]], mode, (value) => {
        mode = value;
        updateCharts();
      }),
      selectControl("Minimum per decade & artist", [["1", "1 rating"], ["3", "3 ratings"], ["5", "5 ratings"], ["10", "10 ratings"]], "1", (value) => {
        minimum = Number(value);
        updateCharts();
      })
    );
    analytics.append(filter, filterStatus, charts);

    function renderGroups(title, description, groups, options = {}) {
      const section = panel(title, description);
      if (!groups.length) {
        section.append(element("p", "dna-empty", options.empty || "No ratings match these filters."));
        return section;
      }
      const list = element("div", "dna-bars");
      const peak = groups.reduce((result, group) => Math.max(result, group.rows.length), 1);
      function renderBar(group) {
        const control = button("dna-bar", "", () => pick(group.label, group.details || group.rows, control, group.extra));
        control.append(element("span", "dna-bar-label", group.label),
          element("span", "dna-bar-count", `${group.rows.length} rated`),
          element("b", "dna-score", group.average.toFixed(1) + "/10"));
        const meter = element("span", "dna-meter");
        meter.setAttribute("aria-hidden", "true");
        const fill = element("span");
        fill.style.inlineSize = (options.average ? 10 * group.average : 100 * group.rows.length / peak) + "%";
        meter.append(fill);
        control.append(meter);
        return control;
      }
      section.append(list);
      if (groups.length > previewSize) {
        const toggle = button("dna-control", "", () => {
          if (expandedPanels.has(title)) expandedPanels.delete(title);
          else expandedPanels.add(title);
          sync();
        });
        function sync() {
          const expanded = expandedPanels.has(title);
          const visible = expanded ? groups : groups.slice(0, previewSize);
          list.replaceChildren(...visible.map(renderBar));
          toggle.textContent = expanded ? "Show fewer" : `Show all ${groups.length}`;
          toggle.setAttribute("aria-expanded", String(expanded));
        }
        sync();
        section.append(toggle);
      } else {
        list.append(...groups.map(renderBar));
      }
      return section;
    }

    function updateCharts() {
      const filtered = ratings.filter((rating) => type === "all" || rating.album === (type === "albums"));
      const current = summarize(filtered);
      const barCaption = mode === "average" ? "Bars show average scores out of 10." : "Bars show relative rating counts.";
      filterStatus.textContent = `${filtered.length} ratings in these charts. ${barCaption}`;

      // Keep album editions distinct. Add any rated canonical track on that edition to its detail.
      const tracksByAlbum = groupTracksByAlbum(filtered);
      const topAlbums = ratedAlbums(current.albums).map((group) => {
        const album = group.rows[0];
        return { ...group, details: [album, ...(tracksByAlbum.get(album.albumIds[0]) || [])],
          extra: [album.artist, album.year].filter(Boolean).join(" · ") };
      });
      const scores = groupRatings(filtered, (rating) => rating.score,
        (rating) => scoreFormat.format(rating.score) + "/10").sort((a, b) => a.key - b.key);
      const mostFrequent = rankGroups(scores, "count", 1);
      const common = mostFrequent[0];
      const hasCommonScore = common && common.rows.length > (mostFrequent[1]?.rows.length || 0);
      const ratingPersonality = filtered.length
        ? `Your average is ${average(filtered).toFixed(1)}/10.` +
          (hasCommonScore ? ` You most often give ${common.label}.` : " See how often you give each score.")
        : "How often you give each score.";
      const evolution = current.periods.map((period) => {
        const mix = rankGroups(groupRatings(period.rows, (rating) => rating.decade), "count", 1);
        return { ...period, extra: "Release decades · " + mix.map((group) => `${group.label} (${group.rows.length})`).join(", ") };
      });
      const perfect = current.perfect;
      const perfectPanel = panel("Perfect 10 collection", perfect.length
        ? `${perfect.length} ${perfect.length === 1 ? "rating" : "ratings"} at exactly 10/10.`
        : "No perfect scores in this selection yet.");
      if (perfect.length) {
        const openCollection = button("dna-control", "Open collection", () => pick("Perfect 10 collection", perfect, openCollection));
        perfectPanel.append(openCollection);
      }
      const unplaced = filtered.filter((rating) => !Number.isFinite(rating.timestamp)).length;
      charts.replaceChildren(
        renderGroups("Decade DNA", "Based on available release or chart dates.",
          rankGroups(current.decades, mode, minimum), { average: mode === "average" }),
        renderGroups("Artist DNA", "Music grouped by credited artist.",
          rankGroups(current.artists, mode, minimum), { average: mode === "average" }),
        renderGroups("Album DNA", "Your highest-rated albums. Open an album to see its saved score and rated tracks in this selection.",
          rankGroups(topAlbums, "average", 1), { average: true, empty: "No album ratings in this selection." }),
        renderGroups("Rating personality", ratingPersonality, scores),
        perfectPanel,
        renderGroups("Musical evolution", "When your current ratings were first recorded. Open a year to see its release decades."
          + (unplaced ? ` ${unplaced} undated ${unplaced === 1 ? "rating is" : "ratings are"} outside the timeline.` : ""),
        evolution, { empty: "No first-rating dates in this selection." })
      );
    }

    updateCharts();
  }

  function groupTracksByAlbum(ratings) {
    const albums = new Map();
    for (const rating of ratings) {
      if (rating.album) continue;
      for (const albumId of rating.albumIds) {
        if (!albums.has(albumId)) albums.set(albumId, []);
        albums.get(albumId).push(rating);
      }
    }
    return albums;
  }

  function close() {
    if (!activeView) return;
    const view = activeView;
    activeView = null;
    view.controller.abort();
    view.dialog.replaceChildren();
    if (view.dialog.open) view.dialog.close();
    view.dialog.remove();
  }

  function open({ client, isCurrent }) {
    if (!isCurrent()) return;
    close();
    const controller = new AbortController();
    const dialog = element("dialog", "bom-dna");
    dialog.setAttribute("aria-labelledby", "bomDnaTitle");
    const heading = element("h2", "", "My Music DNA");
    heading.id = "bomDnaTitle";
    const header = element("header", "dna-header");
    const dashboard = element("div", "dna-dashboard");
    const analytics = element("div", "dna-analytics");
    analytics.hidden = true;
    const details = element("div", "dna-details");
    details.hidden = true;
    const refresh = button("dna-control", "Refresh", () => open({ client, isCurrent }));
    const dismiss = button("dna-control", "Close", close);
    dismiss.autofocus = true;
    const actions = element("div", "dna-actions");
    actions.append(refresh, dismiss);
    header.append(heading, actions);
    const status = element("p", "dna-loading", "Loading your saved ratings…");
    status.setAttribute("role", "status");
    dialog.append(header, status, dashboard, analytics, details);
    dialog.addEventListener("cancel", (event) => {
      event.preventDefault();
      close();
    });
    dialog.addEventListener("close", () => { if (activeView?.dialog === dialog) close(); });
    document.body.append(dialog);
    if (typeof dialog.showModal !== "function") {
      dialog.remove();
      throw new Error("Music DNA requires dialog support");
    }
    dialog.showModal();
    const view = { controller, dashboard, analytics, details, dialog, isCurrent };
    activeView = view;
    void loadRatings(client, controller.signal, isCurrent).then((ratings) => {
      checkRequest(controller.signal, isCurrent);
      status.remove();
      renderView(view, ratings);
    }).catch((error) => {
      if (error?.name === "AbortError" || controller.signal.aborted || !isCurrent()) return;
      dashboard.replaceChildren();
      analytics.replaceChildren();
      details.replaceChildren();
      status.textContent = "Your ratings couldn’t be loaded. Use Refresh to try again.";
      if (!status.isConnected) header.after(status);
    });
  }

  if (typeof module === "object" && module.exports) {
    module.exports = { normalizeRatings, summarize, identity, mixtapeInsights, rankGroups, loadRatings, open, close };
  } else {
    window.BOMMusicDna = { open, close };
  }
})();
