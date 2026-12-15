(function initialiseTrophyRoom() {
  "use strict";

  const room = document.getElementById("bomTrophyRoom");
  const teaser = document.getElementById("bomTrophyTeaser");
  const admin = document.getElementById("bomTrophyAdmin");
  if (!room || !teaser || !admin) return;

  const escape = value => String(value ?? "").replace(/[&<>"']/g, char =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
  const number = value => new Intl.NumberFormat("en-GB").format(value || 0);
  const date = value => value ? new Intl.DateTimeFormat("en-GB", {
    day: "numeric", month: "short", year: "numeric", timeZone: "Europe/London"
  }).format(new Date(value)) : "";
  const dateTime = value => new Date(value).toISOString().slice(0,16);
  const visibility = { hidden: "Hidden", admin_preview: "Admin Preview", live: "Live", archived: "Archived" };
  const units = { ratings: "ratings", reviews: "reviews", tracks: "tracks", albums: "albums", decades: "decades",
    artists: "artists", games: "games", imports: "albums", active_days: "days", active_months: "months",
    member_years: "years", number_ones: "singles", christmas_tracks: "tracks", bond_tracks: "tracks" };
  const initialFilters = { collection: "all", state: "all", sort: "collection" };
  const realtimeEnabled = window.BOM_ACHIEVEMENT_REALTIME === true;
  const visibilityPollMs = 25000;
  const visibilityTimeoutMs = 5000;
  let options;
  let session = "";
  let generation = 0;
  let timer;
  let roomUpdate = 0;
  let latestRefresh = 0;
  let pendingSummary;
  let available = false;
  let contentGeneration = 0;
  let visibilityRevision = -1;
  let visibilityChannel;
  let visibilityRequest;
  let visibilityTimer;
  let visibilityExpiresAt = 0;
  let showcase;
  let suspendedRoom = false;
  let showNotices = false;
  let pendingNotices = [];
  let roomData;
  let adminData;
  let filters = { ...initialFilters };

  const detail = document.createElement("dialog");
  detail.className = "bom-trophy-dialog";
  detail.setAttribute("aria-labelledby", "bomTrophyDetailTitle");
  const celebration = document.createElement("dialog");
  celebration.className = "bom-trophy-dialog bom-trophy-celebration";
  celebration.setAttribute("aria-labelledby", "bomTrophyCelebrationTitle");
  document.body.append(detail, celebration);

  function safeArt(value) {
    return /^data:image\/(?:svg\+xml|png|webp);base64,[A-Za-z0-9+/=]+$/.test(value || "") ? value : "";
  }

  function artwork(item, large = false) {
    const src = safeArt(item.art);
    if (src) return `<div class="bom-trophy-art"><img src="${src}" alt="" ${large ? "" : 'loading="lazy"'} decoding="async"></div>`;
    return '<div class="bom-trophy-art bom-trophy-locked" aria-hidden="true"><svg viewBox="0 0 96 96"><circle cx="48" cy="48" r="38"/><circle cx="48" cy="48" r="29"/><circle cx="48" cy="48" r="23"/><rect x="36" y="45" width="24" height="18" rx="3"/><path d="M41 45v-5a7 7 0 0 1 14 0v5m-7 7v4"/></svg></div>';
  }

  function configure(settings) {
    options = settings;
  }

  function reset(next = "") {
    generation += 1;
    session = next;
    stopVisibilityWatch();
    visibilityRevision = -1;
    clearShowcase();
    clearMemberContent();
    adminData = null;
    latestRefresh = 0;
    if (detail.open) detail.close();
    detail.replaceChildren();
    delete detail.dataset.key;
    delete detail.dataset.preview;
    admin.open = false;
    admin.querySelector("[data-trophy-admin-body]").replaceChildren();
  }

  async function rpc(name, action, data = {}) {
    const snapshot = generation;
    const result = await options.client.rpc(name, { p_action: action, p_data: data });
    if (snapshot !== generation) throw new DOMException("Account changed", "AbortError");
    if (result.error) throw new Error(result.error.message || "Trophy Room is unavailable.");
    return result.data;
  }

  async function member(action, data) {
    const snapshot = contentGeneration;
    const result = await rpc("bom_achievement_member", action, data);
    if (snapshot !== contentGeneration) throw new DOMException("Trophy Room availability changed", "AbortError");
    if (result?.available === false) clearMemberContent();
    return result;
  }
  const manage = (action,data) => rpc("bom_achievement_admin",action,data);
  const aborted = error => error?.name === "AbortError";

  function refreshEntryPoints() {
    for (const entry of document.querySelectorAll("[data-bom-trophy-entry]")) entry.hidden = !available;
  }

  function clearMemberContent({ keepRoom = false } = {}) {
    const wasAvailable = available;
    available = false;
    contentGeneration += 1;
    roomUpdate += 1;
    pendingSummary = null;
    roomData = null;
    pendingNotices = [];
    showNotices = false;
    filters = { ...initialFilters };
    clearTimeout(timer);
    teaser.hidden = true;
    teaser.replaceChildren();
    room.replaceChildren();
    if (detail.dataset.preview !== "true") {
      if (detail.open) detail.close();
      detail.replaceChildren();
      delete detail.dataset.key;
    }
    if (celebration.open) celebration.close();
    celebration.replaceChildren();
    clearShowcaseMarkup();
    if (wasAvailable) window.dispatchEvent(new Event("bom:trophy-availability"));
    refreshEntryPoints();
    if (!keepRoom) {
      suspendedRoom = false;
      options?.closeRoom?.();
    }
  }

  function validVisibility(row) {
    return typeof row?.available === "boolean" && Number.isSafeInteger(row.revision) && row.revision >= 0;
  }

  function applyVisibility(row) {
    const changed = row.revision !== visibilityRevision;
    visibilityRevision = row.revision;
    if (!row.available) {
      if (available || suspendedRoom) clearMemberContent();
      return;
    }
    if (document.hidden || navigator.onLine === false) return;
    if (available && changed) clearMemberContent();
    if (available) return;
    available = true;
    window.dispatchEvent(new Event("bom:trophy-availability"));
    refreshEntryPoints();
    if (suspendedRoom && options.isRoomOpen?.()) void loadRoom();
    suspendedRoom = false;
    if (session) void refreshSummary();
    if (showcase) void renderShowcase(showcase);
  }

  function cancelVisibilityRequest() {
    visibilityRequest?.abort();
    visibilityRequest = null;
  }

  function stopVisibilityCheck() {
    clearInterval(visibilityTimer);
    visibilityTimer = null;
    cancelVisibilityRequest();
    visibilityExpiresAt = 0;
  }

  async function stopVisibilityChannel() {
    if (!visibilityChannel) return;
    const channel = visibilityChannel;
    visibilityChannel = null;
    try {
      await options.client.removeChannel(channel);
    } catch {}
  }

  function stopVisibilityWatch() {
    stopVisibilityCheck();
    void stopVisibilityChannel();
  }

  async function checkVisibility() {
    if (!options || (!session && !showcase) || document.hidden || navigator.onLine === false || visibilityRequest) return;
    if (available && Date.now() >= visibilityExpiresAt) {
      suspendedRoom = options.isRoomOpen?.() === true;
      clearMemberContent({ keepRoom: suspendedRoom });
    }
    const controller = new AbortController();
    const snapshot = contentGeneration;
    visibilityRequest = controller;
    const deadline = window.setTimeout(() => {
      if (visibilityRequest !== controller) return;
      controller.abort();
      visibilityRequest = null;
      if (available || suspendedRoom) clearMemberContent();
    }, visibilityTimeoutMs);
    try {
      const { data, error } = await options.client.from("bom_achievement_visibility")
        .select("available,revision").abortSignal(controller.signal).maybeSingle();
      if (controller.signal.aborted || visibilityRequest !== controller || snapshot !== contentGeneration) return;
      if (error || !validVisibility(data) || data.revision < visibilityRevision) {
        if (available || suspendedRoom) clearMemberContent();
      } else {
        visibilityExpiresAt = Date.now() + visibilityPollMs + visibilityTimeoutMs;
        applyVisibility(data);
      }
    } catch {
      if (visibilityRequest === controller && (available || suspendedRoom)) clearMemberContent();
    } finally {
      clearTimeout(deadline);
      if (visibilityRequest === controller) visibilityRequest = null;
    }
  }

  function watchVisibility() {
    if (!options || (!session && !showcase) || document.hidden || navigator.onLine === false) return;
    if (!visibilityTimer) visibilityTimer = window.setInterval(checkVisibility, visibilityPollMs);
    void checkVisibility();

    if (!realtimeEnabled || visibilityChannel || typeof options.client.channel !== "function") return;
    try {
      const channel = options.client.channel(`bom-achievement-visibility-${generation}`);
      visibilityChannel = channel;
      channel.on("postgres_changes", { event: "UPDATE", schema: "public", table: "bom_achievement_visibility" }, ({ new: row }) => {
        if (visibilityChannel !== channel || !validVisibility(row) || row.revision < visibilityRevision) return;
        // Hide on the committed push, then revalidate before permitting access again.
        if (row?.available === false) applyVisibility(row);
        cancelVisibilityRequest();
        void checkVisibility();
      }).subscribe(status => {
        if (status === "SUBSCRIBED" && visibilityChannel === channel) void checkVisibility();
      });
    } catch {
      // HTTP continues even if the optional channel fails during setup.
      void stopVisibilityChannel();
    }
  }

  function suspendVisibility() {
    stopVisibilityCheck();
    if (available) {
      suspendedRoom = options.isRoomOpen?.() === true;
      clearMemberContent({ keepRoom: suspendedRoom });
    }
  }

  function setTeaser(next) {
    teaser.hidden = !available;
    teaser.innerHTML = !available ? "" : `<div><strong>My Trophy Room</strong>${next
      ? `<span>${number(next.remaining)} more ${next.remaining === 1 ? "rating" : "ratings"} to unlock ${escape(next.name)}.</span>`
      : "<span>Explore your music achievements.</span>"}</div><button type="button" data-trophy-open>View collection</button>`;
  }

  async function refreshSummary() {
    if (!session || !available || pendingSummary) return pendingSummary;
    const snapshot = contentGeneration;
    latestRefresh = Date.now();
    pendingSummary = member("summary").then(summary => {
      if (!summary.available) return;
      setTeaser(summary.next);
      showNotices = available;
      showWhenIdle();
    }).catch(() => {}).finally(() => {
      if (snapshot === contentGeneration) pendingSummary = null;
    });
    return pendingSummary;
  }

  function sync(userId) {
    if (userId !== session) reset(userId);
    watchVisibility();
  }

  function activity() {
    if (!available) return;
    clearTimeout(timer);
    // Repeated rating taps share one delayed check and the server also caps refreshes.
    timer = window.setTimeout(() => void refreshSummary(), Math.max(2200, latestRefresh + 92000 - Date.now()));
  }

  function showWhenIdle() {
    if (!available || document.hidden || document.querySelector('dialog[open], .profile-modal[aria-hidden="false"]')) return;
    if (pendingNotices.length) {
      const notices = pendingNotices;
      pendingNotices = [];
      renderCelebration(notices);
      return;
    }
    if (!showNotices) return;
    showNotices = false;
    void member("notices").then(items => {
      if (available && Array.isArray(items) && items.length) {
        pendingNotices.push(...items);
        showWhenIdle();
      }
    }).catch(() => {});
  }

  const ratio = item => Math.min(1, item.progress / item.threshold);
  const meter = (item,label) => `<progress max="${Number(item.threshold)}" value="${Number(item.progress)}" aria-label="${escape(label)}"></progress>`;
  const progressText = item => `${number(item.progress)} / ${number(item.threshold)}${units[item.criterion] ? ` ${units[item.criterion]}` : ""}`;

  function exhibit(item) {
    const earned = Boolean(item.unlockedAt);
    return `<button type="button" class="bom-trophy-exhibit ${earned ? "is-earned" : ""}" data-trophy-detail="${escape(item.key)}">
      ${artwork(item)}
      <span class="bom-trophy-exhibit-copy"><span class="bom-trophy-exhibit-name">${escape(item.name)}</span>
      <span class="bom-trophy-exhibit-status">${earned ? `Unlocked ${date(item.unlockedAt)}`
        : progressText(item)}</span>
      ${!earned && item.threshold > 1 ? meter(item, item.name) : ""}
      ${item.favourite ? '<span class="bom-trophy-favourite">Favourite</span>' : ""}</span>
    </button>`;
  }

  function renderRoom({ focus = "" } = {}) {
    const { items, collections, ratings, reviews } = roomData;
    const earned = items.filter(item => item.unlockedAt).sort((a,b) => b.unlockedAt.localeCompare(a.unlockedAt));
    const active = items.filter(item => item.inTotal);
    const activeEarned = active.filter(item => item.unlockedAt).length;
    const percentage = active.length ? Math.round(100 * activeEarned / active.length) : 0;
    const closest = active.filter(item => !item.unlockedAt && item.threshold > 1)
      .sort((a,b) => ratio(b) - ratio(a) || a.threshold - a.progress - (b.threshold - b.progress));
    const next = active.filter(item => item.criterion === "ratings" && !item.unlockedAt)
      .sort((a,b) => a.threshold - b.threshold)[0];
    const visible = items.filter(item => (filters.collection === "all" || filters.collection === item.collection) && (
      filters.state === "all" || filters.state === "earned" && item.unlockedAt ||
      filters.state === "locked" && !item.unlockedAt || filters.state === "favourites" && item.favourite));
    const sort = { collection: (a,b) => a.position - b.position, name: (a,b) => a.name.localeCompare(b.name),
      progress: (a,b) => Number(Boolean(b.unlockedAt)) - Number(Boolean(a.unlockedAt)) || ratio(b) - ratio(a),
      recent: (a,b) => (b.unlockedAt || "").localeCompare(a.unlockedAt || "") }[filters.sort];
    visible.sort(sort);
    const displayedCollections = filters.sort === "collection" ? (collections || []) : [{ key: "all", name: "Achievements" }];
    const choices = (mapped, selected) => mapped.map(([value,label]) =>
      `<option value="${escape(value)}" ${value === selected ? "selected" : ""}>${escape(label)}</option>`).join("");
    room.innerHTML = `
      <header class="bom-trophy-hero">
        <div><p class="bom-trophy-kicker">Bank of Music</p><h1 tabindex="-1">My Trophy Room</h1>
        <p>Records of a life in music. Every rating, review and discovery leaves its mark.</p></div>
        <div class="bom-trophy-hero-disc" aria-hidden="true"><i></i></div>
      </header>
      <dl class="bom-trophy-stats">
        <div><dt>Unlocked</dt><dd>${number(earned.length)}</dd></div>
        <div><dt>Available</dt><dd>${number(active.length)}</dd></div>
        <div><dt>Collection complete</dt><dd>${percentage}%</dd></div>
        <div><dt>Ratings</dt><dd>${number(ratings)}</dd></div>
        <div><dt>Reviews</dt><dd>${number(reviews)}</dd></div>
      </dl>
      <div class="bom-trophy-highlights">
        ${next ? `<section aria-labelledby="bomNextTrophy"><p class="bom-trophy-kicker">Next rating milestone</p>
          <h2 id="bomNextTrophy">${escape(next.name)}</h2><p>${progressText(next)}</p>${meter(next,next.name)}
          <p class="bom-trophy-muted">${number(Math.max(0,next.threshold-next.progress))} more to unlock</p></section>` : ""}
        ${earned.length ? `<section aria-labelledby="bomRecentTrophy"><h2 id="bomRecentTrophy">Recently unlocked</h2>
          <div class="bom-trophy-recent">${earned.slice(0,3).map(item => `<button type="button" data-trophy-detail="${escape(item.key)}">${artwork(item)}<span>${escape(item.name)}</span></button>`).join("")}</div></section>` : ""}
        ${closest.some(item => item.key !== next?.key) ? `<section aria-labelledby="bomClosestTrophy"><h2 id="bomClosestTrophy">Within reach</h2>
          <ul class="bom-trophy-closest">${closest.filter(item => item.key !== next?.key).slice(0,3).map(item =>
            `<li><button type="button" data-trophy-detail="${escape(item.key)}"><strong>${escape(item.name)}</strong><span>${progressText(item)}</span></button></li>`).join("")}</ul></section>` : ""}
      </div>
      <div class="bom-trophy-browse"><h2>Browse the collection</h2><div class="bom-trophy-filters">
        <label>Collection<select data-trophy-filter="collection">${choices([["all","All collections"], ...(collections || []).map(c => [c.key,c.name])],filters.collection)}</select></label>
        <label>Status<select data-trophy-filter="state">${choices([["all","All"],["earned","Unlocked"],["locked","Locked"],["favourites","Favourites"]],filters.state)}</select></label>
        <label>Sort by<select data-trophy-filter="sort">${choices([["collection","Collection order"],["recent","Recently unlocked"],["name","Name"],["progress","Progress"]],filters.sort)}</select></label>
      </div></div>
      ${displayedCollections.map(collection => {
        const group = visible.filter(item => collection.key === "all" || item.collection === collection.key);
        if (!group.length) return "";
        return `<section class="bom-trophy-collection" aria-labelledby="bomTrophy-${escape(collection.key)}"><h2 id="bomTrophy-${escape(collection.key)}">${escape(collection.name)}</h2>
          <div class="bom-trophy-grid">${group.map(exhibit).join("")}</div></section>`;
      }).join("")}
      ${visible.length ? "" : '<p class="bom-trophy-empty">There are no achievements in this view.</p>'}
      <p class="bom-trophy-footnote">Your progress stays private. Only achievements you select can appear on your public profile.</p>
      ${items.some(item => item.showcased) ? '<button type="button" data-trophy-withdraw>Clear public showcase</button><p data-trophy-withdraw-status role="status"></p>' : ""}`;
    if (focus) room.querySelector(focus)?.focus({ preventScroll: focus !== "h1" });
  }

  async function loadRoom() {
    const draw = ++roomUpdate;
    if (!roomData) room.innerHTML = '<h1>My Trophy Room</h1><p role="status">Opening your collection…</p>';
    try {
      const response = await member("room");
      if (draw !== roomUpdate) return;
      if (!available || !response.available) return;
      roomData = response;
      renderRoom({ focus: "h1" });
      showNotices = true;
      showWhenIdle();
    } catch (error) {
      if (aborted(error) || draw !== roomUpdate) return;
      room.innerHTML = '<h1>My Trophy Room</h1><p role="status">Your collection could not be loaded.</p><button type="button" data-trophy-open>Try again</button>';
    }
  }

  function openRoom() {
    if (!session || !available) return;
    if (detail.open) detail.close();
    if (celebration.open) celebration.close();
    options.openRoom();
    void loadRoom();
  }

  function openDetail(item, preview = false, focus = "") {
    const collection = (preview ? adminData : roomData).collections.find(c => c.key === item.collection);
    const earned = Boolean(item.unlockedAt);
    detail.innerHTML = `<button type="button" class="bom-trophy-close" data-trophy-dismiss aria-label="Close achievement">×</button>
      ${artwork(item,true)}
      <p class="bom-trophy-kicker">${escape(collection?.name || "Achievement")}${item.year ? ` · ${item.year}` : ""}</p>
      <h2 id="bomTrophyDetailTitle">${escape(item.name)}</h2><p>${escape(item.description)}</p>
      <div class="bom-trophy-detail-progress"><strong>Requirement</strong><p>${escape(item.requirement)}</p>
      ${earned ? `<p>Unlocked ${date(item.unlockedAt)}${item.retrospective ? " · Retrospective award" : ""}</p>`
      : preview ? `<p>${escape(visibility[item.state])}</p>`
      : `<p>${progressText(item)}</p>${meter(item,item.name)}${item.endsAt ? `<p>Closes ${date(item.endsAt)}</p>` : ""}`}</div>
      ${!preview && earned ? `<div class="bom-trophy-detail-actions">
        <button type="button" aria-pressed="${Boolean(item.favourite)}" data-trophy-preference="favourite">${item.favourite ? "Remove from favourites" : "Add to favourites"}</button>
        <button type="button" aria-pressed="${Boolean(item.showcased)}" data-trophy-preference="showcase">${item.showcased ? "Remove from public profile" : "Show on public profile"}</button>
      </div><p class="bom-trophy-muted">Only the achievement name and artwork appear on your public profile.</p>` : ""}
      <p data-trophy-message role="status"></p>`;
    detail.dataset.key = item.key;
    detail.dataset.preview = String(preview);
    if (!detail.open) detail.showModal();
    detail.querySelector(focus || "[data-trophy-dismiss]")?.focus();
  }

  function renderCelebration(items) {
    const retrospective = items.every(item => item.retrospective);
    const single = items.length === 1 && !retrospective;
    celebration.innerHTML = `<button type="button" class="bom-trophy-close" data-trophy-dismiss aria-label="Dismiss celebration">×</button>
      <div class="bom-trophy-confetti" aria-hidden="true">${Array.from({length: 16}, (_,i) => `<i style="--i:${i}"></i>`).join("")}</div>
      <p class="bom-trophy-kicker">${retrospective ? "From the archives" : "Achievement unlocked"}</p>
      ${single ? artwork(items[0],true) : `<div class="bom-trophy-celebration-art">${items.slice(0,4).map(item => artwork(item,true)).join("")}</div>`}
      <h2 id="bomTrophyCelebrationTitle">${single ? escape(items[0].name) : retrospective ? "Welcome to your Trophy Room" : "New in your collection"}</h2>
      <p>${single ? escape(items[0].description) : retrospective
        ? `Your past contributions earned ${number(items.length)} ${items.length === 1 ? "achievement" : "achievements"}. They’re waiting in your collection.`
        : `You’ve unlocked ${number(items.length)} achievements. Explore them in your Trophy Room.`}</p>
      <div class="bom-trophy-detail-actions"><button type="button" data-trophy-open>View Trophy Room</button>
      ${single ? `<button type="button" data-trophy-celebration-share="${escape(items[0].key)}">Show on my profile</button>` : ""}
      <button type="button" data-trophy-dismiss>Dismiss</button></div>
      ${single ? '<p data-trophy-share-status role="status"></p>' : ""}`;
    if (!celebration.open) celebration.showModal();
    celebration.querySelector("[data-trophy-open]")?.focus();
  }

  function clearShowcaseMarkup() {
    if (!showcase) return;
    showcase.destination.replaceChildren();
    showcase.destination.hidden = true;
  }

  function clearShowcase() {
    clearShowcaseMarkup();
    showcase = null;
    if (!session) stopVisibilityWatch();
  }

  function addShowcase(profileId, destination) {
    if (!destination) return;
    clearShowcaseMarkup();
    showcase = { profileId, destination };
    if (available) void renderShowcase(showcase);
    watchVisibility();
  }

  async function renderShowcase(target) {
    const { profileId, destination } = target;
    const snapshot = contentGeneration;
    const result = await Promise.resolve(options.client.rpc("get_bom_achievement_showcase", { p_profile_id: profileId })).catch(() => null);
    if (snapshot !== contentGeneration || !available || target !== showcase || !destination.isConnected ||
        result?.error || !result?.data?.length) return;
    destination.innerHTML = '<h3>Achievement showcase</h3><div class="bom-trophy-showcase-items">' + result.data.map(item =>
      `<div>${artwork(item)}<strong>${escape(item.name)}</strong></div>`).join("") + "</div>";
    destination.hidden = false;
  }

  async function withdrawShowcase(button) {
    button.disabled = true;
    try {
      await member("withdraw_showcase");
      for (const item of roomData.items) item.showcased = false;
      renderRoom({ focus: '[data-trophy-filter="collection"]' });
    } catch (error) {
      const status = room.querySelector("[data-trophy-withdraw-status]");
      if (status && !aborted(error)) status.textContent = error.message;
      button.disabled = false;
    }
  }

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) suspendVisibility();
    else watchVisibility();
  });
  window.addEventListener("pagehide", suspendVisibility);
  window.addEventListener("pageshow", watchVisibility);
  window.addEventListener("focus", watchVisibility);
  window.addEventListener("offline", suspendVisibility);
  window.addEventListener("online", watchVisibility);
  document.addEventListener("click", event => {
    if (event.target.closest("[data-trophy-open]")) {
      event.preventDefault();
      openRoom();
      return;
    }
    if (event.target.closest("[data-trophy-dismiss]")) event.target.closest("dialog")?.close();
    if (event.target.closest("[data-profile-close]")) window.setTimeout(showWhenIdle,0);
    if (event.target.closest("[data-trophy-withdraw]")) {
      void withdrawShowcase(event.target.closest("[data-trophy-withdraw]"));
      return;
    }
    const button = event.target.closest("[data-trophy-detail]");
    const item = button && roomData?.items.find(item => item.key === button.dataset.trophyDetail);
    if (item) openDetail(item);
  });
  room.addEventListener("change", event => {
    const key = event.target.dataset.trophyFilter;
    if (!roomData || !Object.hasOwn(filters,key)) return;
    filters[key] = event.target.value;
    renderRoom({ focus: `[data-trophy-filter="${key}"]` });
  });
  detail.addEventListener("click", async event => {
    const toggle = event.target.closest("[data-trophy-preference]");
    if (!toggle) return;
    const action = toggle.dataset.trophyPreference;
    const item = roomData?.items.find(item => item.key === detail.dataset.key);
    if (!item?.unlockedAt) return;
    const property = action === "showcase" ? "showcased" : "favourite";
    const enabled = !item[property];
    toggle.disabled = true;
    try {
      const response = await member(action,{ key: item.key, enabled });
      if (!response.saved) throw new Error("That achievement is unavailable.");
      item[property] = enabled;
      if (detail.open && detail.dataset.key === item.key) openDetail(item,false,`[data-trophy-preference="${action}"]`);
      if (!room.hidden) renderRoom();
    } catch (error) {
      if (!aborted(error) && detail.dataset.key === item.key) {
        const status = detail.querySelector("[data-trophy-message]");
        if (status) status.textContent = error.message;
        toggle.disabled = false;
      }
    }
  });
  celebration.addEventListener("click", async event => {
    const button = event.target.closest("[data-trophy-celebration-share]");
    if (!button) return;
    const key = button.dataset.trophyCelebrationShare;
    const status = celebration.querySelector("[data-trophy-share-status]");
    button.disabled = true;
    try {
      const result = await member("showcase",{ key, enabled: true });
      if (!result.saved) throw new Error("That achievement is unavailable.");
      const item = roomData?.items.find(item => item.key === key);
      if (item) item.showcased = true;
      status.textContent = "Shown on your public profile. You can remove it in My Trophy Room.";
    } catch (error) {
      if (!aborted(error)) {
        status.textContent = error.message;
        button.disabled = false;
      }
    }
  });
  for (const dialog of [detail, celebration]) dialog.addEventListener("close", () => {
    if (!dialog.open) dialog.replaceChildren();
    showWhenIdle();
  });

  const adminBody = admin.querySelector("[data-trophy-admin-body]");
  const optionsMarkup = (values, selected) => values.map(([value,label]) =>
    `<option value="${escape(value)}"${value === selected ? " selected" : ""}>${escape(label)}</option>`).join("");

  function renderAdmin() {
    adminBody.innerHTML = `<div class="bom-trophy-admin-bar">
      <div><strong>Trophy Room</strong><p>${escape(visibility[adminData.state])}${adminData.backfillPending ? " · Recalculation queued" : ""}</p></div>
      <button type="button" data-trophy-admin-new>New achievement</button></div>
      <div class="bom-trophy-admin-tools">
        <button type="button" data-trophy-admin-report>Preview retrospective eligibility</button>
        <button type="button" data-trophy-admin-operation="rollout">Room visibility</button>
        <button type="button" data-trophy-admin-operation="recalculate">Queue recalculation</button>
        <button type="button" data-trophy-admin-operation="revoke">Correct an award</button>
      </div>
      <div data-trophy-admin-operation-form></div><div data-trophy-admin-editor></div>
      <p data-trophy-admin-status role="status"></p><div data-trophy-admin-results></div>
      <div class="bom-trophy-admin-table">
        <table><caption class="visually-hidden">Achievement definitions</caption>
        <thead><tr><th scope="col">Achievement</th><th scope="col">Visibility</th><th scope="col">Unlocked</th><th scope="col">Actions</th></tr></thead>
        <tbody>${adminData.items.map(item => `<tr>
          <th scope="row">${escape(item.name)}<small>${escape(adminData.collections.find(c => c.key === item.collection)?.name)}${item.secret ? " · Secret" : ""}</small></th>
          <td>${escape(visibility[item.state])}</td><td>${number(item.unlocked)}</td><td>
          <button type="button" data-trophy-admin-edit="${escape(item.key)}" aria-label="Edit ${escape(item.name)}">Edit</button>
          <button type="button" data-trophy-admin-preview="${escape(item.key)}" aria-label="Preview ${escape(item.name)}">Preview</button>
          </td></tr>`).join("")}</tbody></table>
      </div>`;
  }

  async function loadAdmin() {
    try {
      adminData = await manage("list");
      if (admin.open) renderAdmin();
    } catch (error) {
      if (!aborted(error)) adminBody.innerHTML = '<p role="status">Achievement Management could not be loaded. Reopen this panel to try again.</p>';
    }
  }

  function editor(item) {
    const root = adminBody.querySelector("[data-trophy-admin-editor]");
    const dateField = value => value ? dateTime(value) : "";
    const published = Boolean(item?.publishedAt);
    const locked = published ? " disabled" : "";
    root.innerHTML = `<form class="bom-trophy-admin-form" data-trophy-admin-save>
      <h4>${item ? `Edit ${escape(item.name)}` : "New achievement"}</h4>
      ${published ? "<p>The published requirement is fixed. Create a new achievement to change it.</p>" : ""}
      <div class="bom-trophy-admin-fields">
        <label>Name<input name="name" required maxlength="80" value="${escape(item?.name)}"></label>
        <label>Identifier<input name="key" required pattern="[a-z0-9][a-z0-9\\-]{1,60}" value="${escape(item?.key)}" ${item ? "readonly" : ""}></label>
        <label>Collection<select name="collection">${optionsMarkup(adminData.collections.map(c => [c.key,c.name]),item?.collection)}</select></label>
        <label>Criterion<select name="criterion"${locked}>${optionsMarkup(adminData.criteria.map(c =>
          [c.key,c.label + (c.supported ? "" : " (Admin Preview only)")]),item?.criterion)}</select></label>
        <label>Threshold<input type="number" name="threshold" min="1" max="1000000" required value="${item?.threshold || 1}"${locked}></label>
        <label>Collection order<input type="number" name="position" min="0" max="10000" required value="${item?.position ?? 100}"></label>
        <label>Visibility<select name="state">${optionsMarkup(Object.entries(visibility),item?.state || "admin_preview")}</select></label>
        <label>Edition<select name="edition"${locked}>${optionsMarkup([["permanent","Permanent"],["seasonal","Seasonal"],["limited","Limited edition"]],item?.edition)}</select></label>
        <label>Edition year<input type="number" name="year" min="1900" max="2100" value="${item?.year ?? ""}"${locked}></label>
        <label>Starts (UTC)<input name="startsAt" type="datetime-local" value="${dateField(item?.startsAt)}"${locked}></label>
        <label>Ends (UTC, exclusive)<input name="endsAt" type="datetime-local" value="${dateField(item?.endsAt)}"${locked}></label>
        <label>Artwork (PNG or WebP, up to 64 KiB)<input name="artwork" type="file" accept="image/png,image/webp" ${item ? "" : "required"}></label>
      </div>
      <label>What the achievement recognises<textarea required maxlength="500" name="description">${escape(item?.description)}</textarea></label>
      <label>Requirement<textarea required maxlength="260" name="requirement"${locked}>${escape(item?.requirement)}</textarea></label>
      <label class="bom-trophy-checkbox"><input type="checkbox" name="secret"${item?.secret ? " checked" : ""}${locked}> Reveal only after it is earned</label>
      <label class="bom-trophy-checkbox"><input type="checkbox" name="evidenceApproved"> I approve the evidence and incentives for this criterion</label>
      <label>Reason for publishing, hiding or archiving<input name="reason" maxlength="500"></label>
      <div class="bom-trophy-admin-tools"><button type="submit">Save achievement</button><button type="button" data-trophy-admin-cancel>Cancel</button></div>
      <p data-trophy-form-status role="status"></p></form>`;
    root.querySelector("form").dataset.version = item?.version || "";
    root.querySelector("input")?.focus();
    root.scrollIntoView({ block: "nearest" });
  }

  function operation(action) {
    const root = adminBody.querySelector("[data-trophy-admin-operation-form]");
    const title = { rollout: "Room visibility", recalculate: "Queue eligibility recalculation", revoke: "Correct an award" }[action];
    root.innerHTML = `<form class="bom-trophy-admin-form" data-trophy-operation="${action}"><h4>${title}</h4>
      ${action === "rollout" ? `<label>Room visibility<select name="state">${optionsMarkup(Object.entries(visibility),adminData.state)}</select></label>
        <label class="bom-trophy-checkbox"><input type="checkbox" name="reportReviewed"> I reviewed the aggregate eligibility report and approved this backfill</label>` : ""}
      ${action === "revoke" ? `<label>Member account ID<input name="member" required placeholder="Member UUID"></label>
        <label>Achievement<select name="key">${optionsMarkup(adminData.items.map(item => [item.key,item.name]))}</select></label>` : ""}
      <label>Audit reason<input name="reason" required minlength="8" maxlength="500"></label>
      <label class="bom-trophy-checkbox"><input type="checkbox" required> Confirm this administrative action</label>
      <button type="submit">Confirm</button><p data-trophy-form-status role="status"></p></form>`;
    root.querySelector("select,input")?.focus();
  }

  async function readEligibility(button) {
    const snapshot = generation;
    const status = adminBody.querySelector("[data-trophy-admin-status]");
    const result = adminBody.querySelector("[data-trophy-admin-results]");
    const totals = {};
    let cursor = null;
    let scanned = 0;
    button.disabled = true;
    result.replaceChildren();
    try {
      while (true) {
        status.textContent = `Checking eligibility · ${number(scanned)} members reviewed`;
        const page = await manage("report", { cursor, limit: 8 });
        if (!admin.open || !status.isConnected) return;
        for (const [key, counts] of Object.entries(page.criteria)) {
          const total = totals[key] ||= { eligible: 0, pending: 0 };
          total.eligible += counts.eligible;
          total.pending += counts.pending;
        }
        scanned += page.scanned;
        if (page.scanned < page.batchSize || !page.cursor) break;
        cursor = page.cursor;
      }
      status.textContent = `Read-only report complete · ${number(scanned)} members reviewed`;
      result.innerHTML = `<table><caption>Retrospective eligibility</caption><thead><tr><th scope="col">Achievement</th>
        <th scope="col">Eligible</th><th scope="col">Ready to award</th></tr></thead><tbody>${
          adminData.items.map(item => `<tr><th scope="row">${escape(item.name)}</th><td>${number(totals[item.key]?.eligible)}</td>
            <td>${number(totals[item.key]?.pending)}</td></tr>`).join("")}</tbody></table>`;
    } catch (error) {
      if (!aborted(error)) status.textContent = error.message;
    } finally {
      if (snapshot === generation) button.disabled = false;
    }
  }

  admin.addEventListener("toggle", () => {
    if (admin.open && session) void loadAdmin();
  });
  adminBody.addEventListener("click", async event => {
    const button = event.target.closest("button");
    if (!button || !adminData) return;
    if ("trophyAdminNew" in button.dataset) editor(null);
    if ("trophyAdminCancel" in button.dataset) adminBody.querySelector("[data-trophy-admin-editor]").replaceChildren();
    if (button.dataset.trophyAdminEdit) editor(adminData.items.find(item => item.key === button.dataset.trophyAdminEdit));
    if (button.dataset.trophyAdminOperation) operation(button.dataset.trophyAdminOperation);
    if ("trophyAdminReport" in button.dataset) void readEligibility(button);
    if (button.dataset.trophyAdminPreview) {
      try {
        const preview = await manage("preview",{ key: button.dataset.trophyAdminPreview });
        if (admin.open && preview) openDetail(preview,true);
      } catch (error) {
        if (!aborted(error)) adminBody.querySelector("[data-trophy-admin-status]").textContent = error.message;
      }
    }
  });
  adminBody.addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.target;
    const status = form.querySelector("[data-trophy-form-status]");
    const submit = form.querySelector("[type=submit]");
    if (!status || !submit) return;
    submit.disabled = true;
    const operationName = form.dataset.trophyOperation;
    const payload = Object.fromEntries(new FormData(form));
    try {
      if (operationName) {
        payload.confirm = operationName;
        payload.reportReviewed = Boolean(payload.reportReviewed);
        await manage(operationName,payload);
        if (operationName === "rollout") {
          if (payload.state === "hidden" || payload.state === "admin_preview") clearMemberContent();
          cancelVisibilityRequest();
          void checkVisibility();
        }
      } else {
        const existing = adminData.items.find(item => item.key === payload.key);
        const get = key => payload[key] ?? existing?.[key];
        const asUtc = value => value && !value.endsWith("Z") && value.length === 16 ? value + ":00Z" : value || null;
        const file = payload.artwork;
        delete payload.artwork;
        Object.assign(payload, {
          criterion: get("criterion"), threshold: get("threshold"), edition: get("edition"),
          year: get("year"), startsAt: asUtc(get("startsAt")), endsAt: asUtc(get("endsAt")),
          secret: existing?.publishedAt ? existing.secret : Boolean(payload.secret), requirement: get("requirement"),
          version: Number(form.dataset.version) || null, evidenceApproved: Boolean(payload.evidenceApproved)
        });
        if (payload.state !== existing?.state && payload.state !== "admin_preview") {
          if (!window.confirm(`Set ${payload.name} to ${visibility[payload.state]}?`)) return;
          payload.confirm = payload.state;
        }
        if (file?.size) {
          if (!["image/png","image/webp"].includes(file.type) || file.size > 65536) {
            throw new Error("Choose PNG or WebP artwork up to 64 KiB.");
          }
          payload.artworkMime = file.type;
          payload.artwork = btoa(String.fromCharCode(...new Uint8Array(await file.arrayBuffer())));
          if (!form.isConnected) return;
        }
        await manage("save",payload);
      }
      await loadAdmin();
      const notice = adminBody.querySelector("[data-trophy-admin-status]");
      if (notice) notice.textContent = operationName === "recalculate" ? "Recalculation queued." : "Saved.";
    } catch (error) {
      if (!aborted(error)) status.textContent = error.message;
    } finally {
      submit.disabled = false;
    }
  });

  window.BOMAchievements = Object.freeze({
    configure, reset, sync, activity, openRoom, addShowcase, clearShowcase, showWhenIdle,
    isAvailable: () => available
  });
})();
