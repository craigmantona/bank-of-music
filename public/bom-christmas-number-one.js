(function initialiseChristmasNumberOne() {
  "use strict";

  const esc = value => String(value ?? "").replace(/[&<>"']/g, character => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" })[character]);
  const spotifyLink = candidate => /^[A-Za-z0-9]{22}$/.test(String(candidate?.spotifyId || ""))
    ? `<a class="bom-cno-listen" href="https://open.spotify.com/track/${candidate.spotifyId}" target="_blank" rel="noopener noreferrer">Listen on Spotify<span class="sr-only"> to ${esc(candidate.title)} by ${esc(candidate.artist)}</span></a>` : "";
  const number = value => new Intl.NumberFormat("en-GB").format(Number(value) || 0);
  const londonDate = value => new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false
  }).format(new Date(value));

  // Static editorial discovery order, reviewed 19 November 2026. It is based on
  // established UK Christmas listening/chart popularity, never BOM vote totals.
  // Keep the recognised favourites here; every other eligible song follows A–Z.
  // Evidence: officialcharts.com/chart-news/official-most-streamed-christmas-songs/
  // and officialcharts.com/chart-news/mariah-carey-s-all-i-want-for-christmas-is-you-tops-1-million-sales-__3637/
  const POPULAR_FIRST_ORDER = Object.freeze([
    ["Last Christmas", "Wham!"],
    ["All I Want for Christmas Is You", "Mariah Carey"],
    ["Fairytale of New York", "The Pogues feat. Kirsty MacColl"],
    ["Merry Xmas Everybody", "Slade"],
    ["I Wish It Could Be Christmas Everyday", "Wizzard"],
    ["Driving Home for Christmas", "Chris Rea"],
    ["Merry Christmas Everyone", "Shakin' Stevens"],
    ["Rockin' Around the Christmas Tree", "Brenda Lee"],
    ["Do They Know It's Christmas?", "Band Aid"],
    ["Step Into Christmas", "Elton John"],
    ["Santa Tell Me", "Ariana Grande"],
    ["Underneath the Tree", "Kelly Clarkson"],
    ["Happy Xmas (War Is Over)", "John Lennon & Yoko Ono"],
    ["Wonderful Christmastime", "Paul McCartney"],
    ["Jingle Bell Rock", "Bobby Helms"],
    ["One More Sleep", "Leona Lewis"],
    ["White Christmas", "Bing Crosby"],
    ["Stop the Cavalry", "Jona Lewie"],
    ["Stay Another Day", "East 17"],
    ["Christmas Wrapping", "The Waitresses"],
    ["Feliz Navidad", "José Feliciano"],
    ["Merry Christmas", "Ed Sheeran & Elton John"],
    ["Christmas (Baby Please Come Home)", "Darlene Love"],
    ["Let It Snow! Let It Snow! Let It Snow!", "Dean Martin"],
    ["Sleigh Ride", "The Ronettes"],
    ["The Christmas Song (Merry Christmas to You)", "Nat King Cole"],
    ["2000 Miles", "The Pretenders"],
    ["Mistletoe", "Justin Bieber"],
    ["Snowman", "Sia"],
    ["Christmas Lights", "Coldplay"],
    ["Santa Claus Is Comin' to Town", "The Jackson 5"],
    ["Lonely This Christmas", "Mud"],
    ["Blue Christmas", "Elvis Presley"],
    ["It's Beginning to Look a Lot Like Christmas", "Perry Como"],
    ["The Power of Love", "Frankie Goes to Hollywood"],
    ["Thank God It's Christmas", "Queen"],
    ["Mistletoe and Wine", "Cliff Richard"],
    ["A Spaceman Came Travelling", "Chris de Burgh"],
    ["Saviour's Day", "Cliff Richard"],
    ["Peace on Earth / Little Drummer Boy", "Bing Crosby & David Bowie"]
  ]);
  const candidateKey = candidate => `${candidate?.title || ""}\u0000${candidate?.artist || ""}`;
  const popularRank = new Map(POPULAR_FIRST_ORDER.map((candidate, index) => [candidateKey({ title: candidate[0], artist: candidate[1] }), index]));
  const alphabeticalCandidateOrder = (a, b) => String(a?.title || "").localeCompare(String(b?.title || ""), "en-GB", { sensitivity: "base" })
    || String(a?.artist || "").localeCompare(String(b?.artist || ""), "en-GB", { sensitivity: "base" })
    || String(a?.id || "").localeCompare(String(b?.id || ""), "en-GB");

  function sortCandidates(candidates, mode = "popular") {
    return [...(candidates || [])].sort((a, b) => {
      if (mode === "az") return alphabeticalCandidateOrder(a, b);
      const aRank = popularRank.get(candidateKey(a)) ?? Number.MAX_SAFE_INTEGER;
      const bRank = popularRank.get(candidateKey(b)) ?? Number.MAX_SAFE_INTEGER;
      return aRank - bRank || alphabeticalCandidateOrder(a, b);
    });
  }

  const sortControl = (mode, dataAttribute) => `<div class="bom-cno-sort" role="group" aria-label="Sort Christmas songs">
    <span>Sort</span><button type="button" ${dataAttribute}="popular" aria-pressed="${mode === "popular"}">Popular first</button><button type="button" ${dataAttribute}="az" aria-pressed="${mode === "az"}">A–Z</button>
  </div>`;

  function countdownParts(target, now = new Date()) {
    const remaining = Math.max(0, new Date(target).getTime() - new Date(now).getTime());
    return {
      complete: remaining === 0,
      days: Math.floor(remaining / 86400000),
      hours: Math.floor(remaining / 3600000) % 24,
      minutes: Math.floor(remaining / 60000) % 60,
      seconds: Math.floor(remaining / 1000) % 60
    };
  }

  function countdownLabel(schedule, now = new Date()) {
    const current = new Date(now), opens = new Date(schedule.opensAt), closes = new Date(schedule.closesAt), reveals = new Date(schedule.revealsAt);
    let target = reveals, prefix = "Reveal in";
    if (current < opens) { target = opens; prefix = "Voting opens in"; }
    else if (current < closes) { target = closes; prefix = "Voting closes in"; }
    else if (current >= reveals) return "Christmas Eve reveal time reached";
    const parts = countdownParts(target, current);
    return `${prefix} ${parts.days}d ${parts.hours}h ${parts.minutes}m ${parts.seconds}s`;
  }

  function rankingRows(results) {
    return (results?.ranking || []).slice(0, 10).map(row => `<li class="bom-cno-rank${row.isTied ? " is-tied" : ""}">
      <span>${row.position}</span><div><strong>${esc(row.title)}</strong><small>${esc(row.artist)}${row.isTied ? " · tied on votes" : ""}</small></div><b>${number(row.votes)}</b>
    </li>`).join("");
  }

  function renderContributionRule(rule) {
    if (rule !== "announced" && rule !== "enabled") return "";
    const notice = rule === "announced" ? "<strong>Proposed tie-break for this year, pending approval.</strong> " : "";
    return `<p class="bom-cno-contribution-rule">${notice}Each member has one vote. The song with the most votes wins. If songs tie for first, we add up the song and album ratings their voters have saved across BOM when voting closes. Every rating counts once, whatever its score. If the totals are still tied, Admin records the final decision.</p>`;
  }

  function renderAdminContribution(results, closed) {
    const status = results.contributionSnapshotStatus;
    if (status === "pending" || status === "invalid") {
      const message = status === "invalid" ? "The cutoff snapshot is invalid. Reveal approval is blocked."
        : closed ? "The cutoff snapshot is pending. Reveal approval is blocked."
        : "Contribution totals will be captured at the voting cutoff.";
      return `<p class="bom-cno-tie-alert">${message}</p>`;
    }
    const calculation = results.contributionCalculation;
    if (!calculation) return "";
    const rows = calculation.leaders.map(row => `<tr><th scope="row">${esc(row.title)} · ${esc(row.artist)}</th><td>${number(row.votes)}</td><td>${number(row.songRatings)}</td><td>${number(row.albumRatings)}</td><td>${number(row.total)}</td></tr>`).join("");
    const caption = `Contribution totals at the voting cutoff on ${esc(londonDate(calculation.cutoff))} UK time`;
    return rows
      ? `<div class="bom-cno-contribution-table" tabindex="0" role="region" aria-label="First-place contribution calculation"><table><caption>${caption}</caption><thead><tr><th scope="col">Song</th><th scope="col">Votes</th><th scope="col">Song ratings</th><th scope="col">Album ratings</th><th scope="col">Total</th></tr></thead><tbody>${rows}</tbody></table></div>`
      : `<p>${caption}. The contribution tie-break was unnecessary.</p>`;
  }

  function publicVoteLabel(row) {
    const votes = row?.votes;
    return Number.isInteger(votes) && votes >= 5 ? `${number(votes)} votes` : "";
  }

  function renderReveal(results, { preview = false } = {}) {
    if (results?.publicationBlocked) {
      if (["pending", "invalid"].includes(results.contributionSnapshotStatus)) {
        return '<section class="bom-cno-reveal is-blocked"><h3>Awaiting a valid voting-cutoff snapshot</h3><p>Reveal approval is blocked.</p></section>';
      }
      const leaders = (results.leaderTie || []).map(candidate => `<li><strong>${esc(candidate.title)}</strong><span>${esc(candidate.artist)}${publicVoteLabel(candidate) ? ` · ${publicVoteLabel(candidate)}` : ""}</span></li>`).join("");
      return `<section class="bom-cno-reveal is-blocked" aria-labelledby="bomCnoRevealTitle">
        <p>WINNER ANNOUNCEMENT ${preview ? "PREVIEW" : ""}</p><h3 id="bomCnoRevealTitle" tabindex="-1">First place is tied</h3>
        <p>No single Christmas Number 1 can be published until an administrator records a documented tie resolution.</p><ul>${leaders}</ul>
        <span class="bom-cno-safety">Publication blocked server-side</span>
      </section>`;
    }
    if (!results?.winner) return `<section class="bom-cno-reveal"><p>WINNER ANNOUNCEMENT ${preview ? "PREVIEW" : ""}</p><h3>Awaiting votes</h3><p>The Christmas Number 1 feature will appear here after the approved Christmas Eve reveal.</p></section>`;
    const winnerDetail = [publicVoteLabel(results.winner), results.winner.tieResolved ? "selected after a documented first-place tie resolution" : results.winner.contributionTieBreak ? "won the member-contribution tie-break" : ""].filter(Boolean).join(" · ");
    return `<section class="bom-cno-reveal" aria-labelledby="bomCnoRevealTitle">
      <p>THE BANK OF MUSIC · CHRISTMAS NUMBER 1 ${esc(results.year)}</p>
      <div class="bom-cno-winner-mark" aria-hidden="true">1</div><h3 id="bomCnoRevealTitle" tabindex="-1">${esc(results.winner.title)}</h3><h4>${esc(results.winner.artist)}</h4>
      ${winnerDetail ? `<p>${winnerDetail}</p>` : ""}
      ${spotifyLink(results.winner)}
      <div class="bom-cno-countdown-list"><h4>The festive top 10</h4><ol reversed start="10">${[...(results.ranking || []).slice(0, 10)].reverse().map(row => `<li><span>${esc(row.title)}</span><small>${esc(row.artist)}${publicVoteLabel(row) ? ` · ${publicVoteLabel(row)}` : ""}${row.isTied ? row.voteRank === 1 ? " · tied on votes" : " · tied; ordered title A–Z" : ""}</small></li>`).join("")}</ol><p>Vote counts are shown only for songs receiving at least five votes.</p></div>
    </section>`;
  }

  function renderArchive(items = [], canOpenResult = false) {
    return `<section class="bom-cno-archive"><header><p>PERMANENT RECORD</p><h3>Annual winners archive</h3></header>${items.length
      ? `<div>${items.map(item => `<article><span>${esc(item.year)}</span><div><strong>${esc(item.title)}</strong><small>${esc(item.artist)}</small></div>${canOpenResult ? `<button type="button" data-cno-public-year="${esc(item.year)}">View ${esc(item.year)} results</button>` : spotifyLink(item)}</article>`).join("")}</div>`
      : `<p class="bom-cno-empty">No annual winner has been published yet. Unapproved years never appear here.</p>`}</section>`;
  }

  function candidateCards(candidates, savedId, pendingId, query, showAll, sortMode = "popular") {
    const normalized = query.trim().toLocaleLowerCase("en-GB");
    const matches = sortCandidates(candidates, sortMode).filter(candidate => !normalized || `${candidate.title} ${candidate.artist}`.toLocaleLowerCase("en-GB").includes(normalized));
    const visible = normalized || showAll ? matches : matches.slice(0, 12);
    return {
      total: matches.length,
      html: visible.map(candidate => `<article class="bom-cno-choice${candidate.id === savedId ? " is-saved" : ""}${candidate.id === pendingId ? " is-pending" : ""}" data-candidate-id="${esc(candidate.id)}">
        <button type="button" data-cno-select="${esc(candidate.id)}" aria-pressed="${candidate.id === pendingId}" aria-label="Choose ${esc(candidate.title)} by ${esc(candidate.artist)}">
          <span class="bom-cno-choice-check" aria-hidden="true">${candidate.id === savedId ? "✓" : candidate.id === pendingId ? "●" : "○"}</span>
          <span><strong>${esc(candidate.title)}</strong><small>${esc(candidate.artist)}</small></span>
        </button>${spotifyLink(candidate)}
      </article>`).join("")
    };
  }

  function shell() {
    return `<section class="bom-cno-admin" data-cno-root aria-labelledby="bomCnoAdminTitle">
      <header class="bom-cno-hero"><img src="assets/bom-header-logo.png" alt="Bank of Music"><div><p>COMPETITION TOOLS</p><h2 id="bomCnoAdminTitle">BOM Christmas Number 1</h2><span>Preview voting and manage official annual results.</span></div></header>
      <div class="bom-cno-preview-warning"><strong>Isolated preview</strong><span>Preview selections and tie decisions stay in the preview. Official approvals are available in the official results view.</span></div>
      <div class="bom-cno-body" data-cno-body><p class="bom-cno-loading">Preparing the private preview…</p></div>
    </section>`;
  }

  function publicPanel(state, view) {
    const schedule = state.schedule, saved = (state.candidates || []).find(candidate => candidate.id === state.selectedCandidateId);
    if (state.phase === "disabled") return '<section class="bom-cno-public-wait"><h2>Christmas Number 1 is unavailable</h2></section>';
    if (state.phase === "archived" || state.phase === "revealed") {
      return `${state.results ? renderReveal(state.results) : ""}${renderArchive(view.archive, true)}`;
    }
    if (["closed", "awaiting_reveal_approval", "reveal"].includes(state.phase)) return `<section class="bom-cno-public-wait"><div class="bom-cno-winner-mark" aria-hidden="true">✦</div><p>VOTING IS CLOSED</p><h2>${state.phase === "awaiting_reveal_approval" ? "The results are awaiting approval" : "The Christmas Eve reveal is on its way"}</h2><span>Voting closed on 20 December at 23:59 UK time. Standings remain secret until the approved 24 December reveal.</span>${saved ? `<aside><small>Your final choice</small><strong>${esc(saved.title)}</strong><span>${esc(saved.artist)}</span></aside>` : ""}</section>`;
    const cards = candidateCards(state.candidates || [], state.selectedCandidateId, view.pendingId, view.query, view.showAll, view.sortMode);
    const pending = (state.candidates || []).find(candidate => candidate.id === view.pendingId);
    const open = state.phase === "open";
    return `<section class="bom-cno-public-vote">
      <header><p>${open ? "VOTING IS OPEN" : "VOTING OPENS 1 DECEMBER"}</p><h2>Choose the song that should be Christmas Number 1</h2><span>One choice per BOM member. Change it any time until 20 December at 23:59 UK time; only your latest selection counts.</span></header>
      ${renderContributionRule(state.contributionRule)}
      <div class="bom-cno-countdown" role="timer" data-cno-public-countdown>${esc(countdownLabel(schedule))}<small>Christmas Eve reveal · 24 December</small></div>
      ${saved ? `<aside class="bom-cno-public-saved"><small>Your saved choice</small><strong>${esc(saved.title)}</strong><span>${esc(saved.artist)}</span></aside>` : ""}
      <div class="bom-cno-catalogue-tools"><label class="bom-cno-search"><span>Search the curated 100</span><input type="search" data-cno-public-search value="${esc(view.query)}" placeholder="Song or artist" autocomplete="off"></label>${sortControl(view.sortMode, "data-cno-public-sort")}</div>
      <div class="bom-cno-choices${open ? "" : " is-locked"}">${cards.html}</div>
      ${!view.query && cards.total > 12 && !view.showAll ? `<button class="bom-cno-show-all" type="button" data-cno-public-show-all>Show all ${cards.total} songs</button>` : ""}
      ${open && pending ? `<div class="bom-cno-confirm"><div><small>${pending.id === state.selectedCandidateId ? "CURRENT SELECTION" : "CONFIRM YOUR VOTE"}</small><strong>${esc(pending.title)}</strong><span>${esc(pending.artist)}</span></div><button type="button" data-cno-public-confirm${view.busy || pending.id === state.selectedCandidateId ? " disabled" : ""}>${view.busy ? "Saving…" : pending.id === state.selectedCandidateId ? "Vote saved" : "Confirm vote"}</button></div>` : ""}
      <p class="bom-cno-message" role="status" aria-live="polite">${esc(view.message)}</p>
    </section>`;
  }

  async function openPublic(mode) {
    if (document.getElementById("bomChristmasNumberOne")) return false;
    const bridge = window.BOMPresentationBridge;
    const dialog = document.createElement("dialog");
    dialog.id = "bomChristmasNumberOne";
    dialog.className = "bom-cno-dialog";
    dialog.dataset.bomFeatureMode = mode;
    dialog.setAttribute("aria-labelledby", "bomCnoPublicTitle");
    const view = { state: null, archive: [], pendingId: "", query: "", sortMode: "popular", showAll: false, busy: false, message: "" };
    const draw = (body) => {
      if (!dialog.isConnected) return;
      dialog.innerHTML = `<header class="bom-cno-public-hero"><button type="button" data-cno-public-close aria-label="Close Christmas Number 1">EXIT</button><img src="assets/bom-header-logo.png" alt=""><div><p>THE BANK OF MUSIC PRESENTS</p><h1 id="bomCnoPublicTitle">CHRISTMAS NUMBER 1</h1><span>One member. One vote. One winner.</span></div></header><main>${body ?? publicPanel(view.state, view)}</main>`;
    };

    async function load(year) {
      const state = await bridge.loadChristmasNumberOnePublicState(year);
      view.state = state;
      view.pendingId = state.selectedCandidateId || "";
      if (state.phase === "archived" || state.phase === "revealed") view.archive = await bridge.loadChristmasNumberOneArchive();
    }

    async function refresh(year) {
      try {
        await load(year);
        draw();
      } catch (error) {
        view.state = null;
        draw(`<div class="bom-cno-error"><h2>Christmas Number 1 is unavailable</h2><p>${esc(error.message)}</p></div>`);
      }
    }

    dialog.onclick = async event => {
      if (event.target.closest("[data-cno-public-close]")) { dialog.close(); return; }
      if (view.busy || !view.state) return;
      const archive = event.target.closest("[data-cno-public-year]");
      if (archive) {
        await refresh(Number(archive.dataset.cnoPublicYear));
        dialog.querySelector("#bomCnoRevealTitle")?.focus();
        return;
      }
      const sort = event.target.closest("[data-cno-public-sort]");
      if (sort) { view.sortMode = sort.dataset.cnoPublicSort === "az" ? "az" : "popular"; draw(); return; }
      const choice = event.target.closest("[data-cno-select]");
      if (choice && view.state.phase === "open") { view.pendingId = choice.dataset.cnoSelect; view.message = "Review and confirm your choice below."; draw(); return; }
      if (event.target.closest("[data-cno-public-show-all]")) { view.showAll = true; draw(); return; }
      if (event.target.closest("[data-cno-public-confirm]") && view.pendingId !== view.state.selectedCandidateId) {
        view.busy = true;
        draw();
        try {
          await bridge.saveChristmasNumberOneVote(view.state.year, view.pendingId);
          view.message = "Your Christmas Number 1 vote is saved.";
        } catch (error) {
          view.message = error.message || "Your vote could not be saved.";
        }
        view.busy = false;
        await refresh(view.state.year);
      }
    };
    dialog.oninput = event => {
      if (view.state && event.target.matches("[data-cno-public-search]")) {
        view.query = event.target.value;
        draw();
        dialog.querySelector("[data-cno-public-search]")?.focus();
      }
    };
    let timer;
    dialog.addEventListener("close", () => { window.clearInterval(timer); dialog.remove(); }, { once: true });
    document.body.append(dialog);
    draw('<p role="status">Loading the competition…</p>');
    dialog.showModal();
    dialog.querySelector("[data-cno-public-close]")?.focus({ preventScroll: true });
    await refresh();
    if (!dialog.open) return false;
    dialog.querySelector("[data-cno-public-close]")?.focus({ preventScroll: true });

    const boundaries = { scheduled: "opensAt", open: "closesAt", closed: "revealsAt" };
    let lastRefreshAt = 0;
    timer = window.setInterval(() => {
      const current = view.state;
      const countdown = dialog.querySelector("[data-cno-public-countdown]");
      if (countdown && current?.schedule) countdown.firstChild.textContent = countdownLabel(current.schedule);
      const boundary = current?.schedule?.[boundaries[current.phase]];
      const now = Date.now();
      if (!view.busy && boundary && now >= Date.parse(boundary) && now - lastRefreshAt >= 30000) {
        lastRefreshAt = now;
        view.busy = true;
        void refresh(current.year).finally(() => { view.busy = false; });
      }
    }, 1000);
    return true;
  }

  const adminTimers = new WeakMap();

  function unmountAdmin(container) {
    window.clearInterval?.(adminTimers.get(container));
    adminTimers.delete(container);
  }

  function mountAdmin(container, options = {}) {
    if (!container || container.dataset.cnoMounted === "true") return false;
    const bridge = options.bridge || window.BOMPresentationBridge;
    const now = options.now || (() => new Date());
    const state = { year: Number(options.year) || Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", year: "numeric" }).format(now())), scenario: "leader", tab: "vote", query: "", sortMode: "popular", pendingId: "", tieWinnerId: "", tieNote: "", showAll: false, payload: null, busy: false, message: "" };
    container.dataset.cnoMounted = "true";
    container.innerHTML = shell();
    const body = container.querySelector("[data-cno-body]");

    const currentCandidate = id => state.payload?.state?.candidates?.find(candidate => candidate.id === id);

    function render() {
      if (!state.payload) return;
      const preview = state.payload.state, results = state.payload.results, schedule = preview.schedule;
      const cards = candidateCards(preview.candidates || [], preview.selectedCandidateId, state.pendingId, state.query, state.showAll, state.sortMode);
      const pending = currentCandidate(state.pendingId), saved = currentCandidate(preview.selectedCandidateId);
      const tieLeaders = results.leaderTie || [];
      const release = state.payload.release;
      const closed = now().getTime() >= Date.parse(schedule.closesAt);
      const revealed = release?.revealApproved && now().getTime() >= Date.parse(schedule.revealsAt);
      const rule = results.contributionRule;
      const ruleAction = rule === "off" ? ["announce_contribution_rule", "Show proposed tie-break to members"]
        : rule === "announced" ? ["enable_contribution_rule", "Enable member-contribution tie-break"] : null;
      const canSetRule = state.year >= 2026 && !closed && !release?.revealApproved && ruleAction;
      const contributionBlocked = ["pending", "invalid"].includes(results.contributionSnapshotStatus);
      const officialControls = state.scenario === "official" && release ? `<section class="bom-cno-official-controls" aria-label="Official annual approvals">
        <p>Public RPC grants ${release.released ? "active" : "awaiting release approval"}. Voting approval ${release.votingApproved ? "recorded" : "pending"}. Reveal approval ${release.revealApproved ? "recorded" : "pending"}.</p>
        <div><button type="button" data-cno-year-action="${release.votingApproved ? "revoke_voting" : "approve_voting"}"${state.busy || (release.votingApproved && results.turnout > 0) ? " disabled" : ""}>${release.votingApproved ? "Revoke voting approval" : "Approve annual voting"}</button>
        <button type="button" data-cno-year-action="${release.revealApproved ? "revoke_reveal" : "approve_reveal"}"${state.busy || !closed || revealed || (!release.revealApproved && (!results.turnout || results.publicationBlocked)) ? " disabled" : ""}>${release.revealApproved ? "Revoke reveal approval" : "Approve Christmas Eve reveal"}</button></div>
        ${canSetRule ? `<button type="button" data-cno-year-action="${ruleAction[0]}"${state.busy ? " disabled" : ""}>${ruleAction[1]}</button>` : ""}
        ${rule === "enabled" ? "<p>Member-contribution tie-break enabled for this year.</p>" : ""}
        <p role="status">${esc(state.message)}</p>
      </section>` : "";
      const canResolve = state.scenario === "tie" || (state.scenario === "official" && closed && !revealed && tieLeaders.length > 1);
      body.innerHTML = `<div class="bom-cno-toolbar">
        <label>Preview year<input data-cno-year type="number" min="2025" max="2100" value="${state.year}"></label>
        <label>Result view<select data-cno-scenario><option value="leader"${state.scenario === "leader" ? " selected" : ""}>Simulated clear winner</option><option value="tie"${state.scenario === "tie" ? " selected" : ""}>Simulated first-place tie</option><option value="official"${state.scenario === "official" ? " selected" : ""}>Official results and approvals</option></select></label>
        <button type="button" data-cno-refresh>Refresh preview</button>
      </div>
      <section class="bom-cno-status-grid">
        <article><span>Public launch</span><strong>${release?.released ? "Grants active" : "Grants pending"}</strong><small>Feature state is managed above</small></article>
        <article><span>Voting window</span><strong>1–20 Dec</strong><small>Closes 20 Dec at 23:59 UK</small></article>
        <article><span>Christmas Eve</span><strong>24 Dec</strong><small>Reveal still requires admin approval</small></article>
        <article><span>${results.preview === false ? "Official turnout" : "Preview turnout"}</span><strong>${number(results.turnout)}</strong><small>${results.preview === false ? "Live official votes · admin only" : "Simulated members · no official votes"}</small></article>
      </section>
      <div class="bom-cno-countdown" role="timer" data-cno-countdown>${esc(countdownLabel(schedule, now()))}<small>Server window: ${esc(londonDate(schedule.opensAt))} – 20 Dec, 23:59 UK · Reveal ${esc(londonDate(schedule.revealsAt))}</small></div>
      <nav class="bom-cno-tabs" aria-label="Christmas Number 1 preview views">
        ${[["vote", "Voting experience"], ["results", "Admin results"], ["reveal", "Reveal & archive"]].map(([id, label]) => `<button type="button" data-cno-tab="${id}" aria-current="${state.tab === id ? "page" : "false"}">${label}</button>`).join("")}
      </nav>
      ${officialControls}
      <div data-cno-panel>${state.tab === "vote" ? `<section class="bom-cno-vote-panel">
        <header><div><p>YOUR ${state.year} PREVIEW VOTE</p><h3>Choose the song that should be Christmas Number 1</h3><span>You may change your choice until 20 December at 23:59 UK time. Only the latest selection counts.</span></div>${saved ? `<aside><small>Saved preview selection</small><strong>${esc(saved.title)}</strong><span>${esc(saved.artist)}</span></aside>` : ""}</header>
        ${renderContributionRule(rule)}
        <div class="bom-cno-catalogue-tools"><label class="bom-cno-search"><span>Search the curated 100</span><input type="search" data-cno-search value="${esc(state.query)}" placeholder="Song or artist" autocomplete="off"></label>${sortControl(state.sortMode, "data-cno-sort")}</div>
        <div class="bom-cno-choices">${cards.html || `<p class="bom-cno-empty">No festive songs match that search.</p>`}</div>
        ${!state.query && cards.total > 12 && !state.showAll ? `<button class="bom-cno-show-all" type="button" data-cno-show-all>Show all ${cards.total} songs</button>` : ""}
        ${pending ? `<div class="bom-cno-confirm"><div><small>${pending.id === preview.selectedCandidateId ? "CURRENT SELECTION" : "CONFIRM YOUR CHOICE"}</small><strong>${esc(pending.title)}</strong><span>${esc(pending.artist)}</span></div><button type="button" data-cno-confirm${state.busy ? " disabled" : ""}>${state.busy ? "Saving…" : pending.id === preview.selectedCandidateId ? "Selection saved" : "Confirm preview vote"}</button></div>` : ""}
        <p class="bom-cno-message" role="status" aria-live="polite">${esc(state.message)}</p>
      </section>` : state.tab === "results" ? `<section class="bom-cno-results"><header><div><p>ADMIN ONLY · HIDDEN FROM MEMBERS</p><h3>${state.year} ${results.preview === false ? "official" : "preview"} standings</h3><span>${results.preview === false ? "Read-only official vote counts." : "Simulated results for safe private testing."} Lower-rank vote ties use title A–Z ordering and are labelled transparently.</span></div><strong>${number(results.turnout)}<small>turnout</small></strong></header><ol>${rankingRows(results)}</ol>${renderAdminContribution(results, closed)}${results.publicationBlocked && !contributionBlocked ? `<div class="bom-cno-tie-alert"><b>First-place tie detected</b><span>A documented resolution is required before a single Number 1 can be approved.</span></div>` : state.scenario === "tie" ? `<div class="bom-cno-tie-alert is-resolved"><b>Preview tie resolved</b><span>The winner announcement preview is now available. Official votes and approvals remain untouched.</span></div>` : ""}${canResolve ? `<div class="bom-cno-tie-resolution"><header><p>${state.scenario === "tie" ? "PREVIEW-ONLY DECISION" : "OFFICIAL TIE RESOLUTION"}</p><h4>Document the tied winner</h4><span>Choose one of the songs still tied for first and record the reason.</span></header><div class="bom-cno-tie-options">${tieLeaders.map(candidate => `<button type="button" data-cno-tie-winner="${esc(candidate.id)}" aria-pressed="${state.tieWinnerId === candidate.id}"><strong>${esc(candidate.title)}</strong><span>${esc(candidate.artist)} · ${number(candidate.votes)} votes</span></button>`).join("")}</div><label><span>Resolution note · at least 20 characters</span><textarea data-cno-tie-note rows="3" placeholder="Document how the tied winner was selected">${esc(state.tieNote)}</textarea></label><button class="bom-cno-resolve-tie" type="button" data-cno-resolve-tie${state.busy || !state.tieWinnerId || state.tieNote.trim().length < 20 ? " disabled" : ""}>${state.busy ? "Recording…" : state.scenario === "official" ? "Record official resolution" : results.publicationBlocked ? "Record preview resolution" : "Update preview resolution"}</button><p class="bom-cno-message" role="status" aria-live="polite">${esc(state.message)}</p>${state.scenario === "tie" ? "<small>Preview data only · no official vote, annual approval, result snapshot or audit record is changed.</small>" : "<small>Reveal approval is a separate step.</small>"}</div>` : ""}</section>` : `${renderReveal(results, { preview: true })}${renderArchive(results.archive || [])}`}</div>`;
    }

    async function refresh() {
      state.busy = true;
      try {
        state.payload = await bridge.loadChristmasNumberOneAdminPreview(state.year, state.scenario);
        state.pendingId = state.payload.state.selectedCandidateId || "";
        if (state.scenario === "tie" && state.payload.results.tieResolution) {
          state.tieWinnerId = state.payload.results.tieResolution.winnerCandidateId || "";
          state.tieNote = state.payload.results.tieResolution.note || "";
        }
        state.message = "";
        state.busy = false;
        render();
      } catch (error) {
        body.innerHTML = `<div class="bom-cno-error"><strong>Preview unavailable</strong><p>${esc(error.message || "The preview could not be loaded.")}</p><small>No production setting or vote was changed.</small></div>`;
      } finally { state.busy = false; }
    }

    container.addEventListener("click", async event => {
      if (state.busy) return;
      const officialAction = event.target.closest("[data-cno-year-action]");
      if (officialAction) {
        const action = officialAction.dataset.cnoYearAction;
        const approvalNote = action === "enable_contribution_rule"
          ? "I confirm release approval and that existing voters have been notified." : "";
        const prompt = `${officialAction.textContent.trim()} for ${state.year}?`;
        if (!window.confirm(approvalNote ? `${prompt} ${approvalNote}` : prompt)) return;
        state.busy = true;
        render();
        try {
          await bridge.manageChristmasNumberOneYear(state.year, action, null, approvalNote);
          await refresh();
          state.message = action === "announce_contribution_rule" ? "The proposed rule is visible in voting."
            : action === "enable_contribution_rule" ? "The contribution tie-break is enabled." : "Annual approval updated.";
        } catch (error) {
          state.message = error.message || "The approval could not be changed.";
        }
        state.busy = false;
        render();
        return;
      }
      const tab = event.target.closest("[data-cno-tab]");
      if (tab) { state.tab = tab.dataset.cnoTab; render(); return; }
      const sort = event.target.closest("[data-cno-sort]");
      if (sort) { state.sortMode = sort.dataset.cnoSort === "az" ? "az" : "popular"; render(); return; }
      const choice = event.target.closest("[data-cno-select]");
      if (choice) { state.pendingId = choice.dataset.cnoSelect; state.message = "Review and confirm this preview selection below."; render(); return; }
      const tieWinner = event.target.closest("[data-cno-tie-winner]");
      if (tieWinner) { state.tieWinnerId = tieWinner.dataset.cnoTieWinner; state.message = "Add a documented reason, then record the resolution."; render(); return; }
      if (event.target.closest("[data-cno-show-all]")) { state.showAll = true; render(); return; }
      if (event.target.closest("[data-cno-refresh]")) { await refresh(); return; }
      if (event.target.closest("[data-cno-resolve-tie]") && state.tieWinnerId && state.tieNote.trim().length >= 20) {
        state.busy = true; render();
        try {
          const preview = state.scenario === "tie";
          if (preview) await bridge.resolveChristmasNumberOneAdminPreviewTie(state.year, state.tieWinnerId, state.tieNote);
          else await bridge.manageChristmasNumberOneYear(state.year, "resolve_tie", state.tieWinnerId, state.tieNote);
          const message = preview ? "Preview tie resolution recorded." : "Official tie resolution recorded. Review and approve the reveal separately.";
          await refresh(); state.message = message; render();
        } catch (error) { state.message = error.message || "The preview tie resolution could not be saved."; state.busy = false; render(); }
        return;
      }
      if (event.target.closest("[data-cno-confirm]") && state.pendingId && state.pendingId !== state.payload.state.selectedCandidateId) {
        state.busy = true; render();
        try {
          await bridge.saveChristmasNumberOneAdminPreviewVote(state.year, state.pendingId);
          state.message = "Preview selection saved. Official annual votes were not affected.";
          const message = state.message;
          await refresh(); state.message = message; render();
        } catch (error) { state.message = error.message || "The preview selection could not be saved."; state.busy = false; render(); }
      }
    });
    container.addEventListener("input", event => {
      if (event.target.matches("[data-cno-search]")) { state.query = event.target.value; render(); container.querySelector("[data-cno-search]")?.focus(); }
      if (event.target.matches("[data-cno-tie-note]")) { state.tieNote = event.target.value; render(); const note = container.querySelector("[data-cno-tie-note]"); note?.focus(); note?.setSelectionRange(state.tieNote.length, state.tieNote.length); }
    });
    container.addEventListener("change", async event => {
      if (state.busy || !event.target.matches("[data-cno-scenario], [data-cno-year]")) return;
      state.tieWinnerId = "";
      state.tieNote = "";
      if (event.target.matches("[data-cno-scenario]")) {
        state.scenario = event.target.value;
        if (state.scenario === "official") state.tab = "results";
      } else state.year = Number(event.target.value);
      await refresh();
    });
    const timer = window.setInterval?.(() => {
      const countdown = container.querySelector("[data-cno-countdown]");
      if (countdown && state.payload) countdown.firstChild.textContent = countdownLabel(state.payload.state.schedule, now());
    }, 1000);
    adminTimers.set(container, timer);
    void refresh();
    return true;
  }

  window.BOMChristmasNumberOneUI = Object.freeze({ countdownParts, countdownLabel, renderReveal, renderArchive, candidateCards, sortCandidates, popularFirstOrder: POPULAR_FIRST_ORDER, openPublic, mountAdmin, unmountAdmin });
})();
