(function initialiseBOMFeatures() {
  "use strict";

  const names = Object.freeze({
    "christmas-top-100": "Christmas Top 100",
    "christmas-number-one": "Christmas Number 1",
    "james-bond-special": "James Bond Special"
  });
  const labels = Object.freeze({ hidden: "Hidden", admin_preview: "Admin Preview", live: "Live", archived: "Archived" });
  let states = {};
  let competitionPhase = "";
  let loaded = false;

  function state(key) {
    return Object.hasOwn(names, key) && Object.hasOwn(labels, states[key]) ? states[key] : "hidden";
  }

  function replace(nextStates, nextCompetitionPhase = "", available = true) {
    states = nextStates || {};
    competitionPhase = nextCompetitionPhase;
    loaded = available;
  }

  function memberMode(key, now = new Date()) {
    const current = state(key);
    if (current === "archived") return current;
    if (current !== "live") return "hidden";
    if (key === "christmas-top-100" && window.BOM_CHRISTMAS_FEATURE?.isEligible(now) !== true) return "hidden";
    return current;
  }

  function renderAdmin(root, actions) {
    if (!root) return;
    if (!root.firstElementChild) {
      root.innerHTML = Object.entries(names).map(([key, name]) => `<div class="bom-feature-setting" data-feature-setting="${key}">
        <label for="bom-feature-${key}">${name}</label>
        <select id="bom-feature-${key}" data-feature-state>${Object.entries(labels).map(([value, label]) => `<option value="${value}">${label}</option>`).join("")}</select>
        ${key === "christmas-number-one" ? "" : '<button type="button" data-feature-preview hidden>Open preview</button>'}
        <p class="small" data-feature-status role="status"></p>
      </div>`).join("");
      for (const row of root.children) {
        const key = row.dataset.featureSetting;
        const select = row.querySelector("select");
        const status = row.querySelector("[data-feature-status]");
        select.addEventListener("change", async () => {
          select.disabled = true;
          status.textContent = "Saving…";
          try {
            const saved = await actions.save(key, select.value);
            status.textContent = `Saved as ${labels[saved]}.`;
          } catch (error) {
            status.textContent = error.message || "The setting could not be saved.";
          } finally {
            select.value = state(key);
            select.disabled = !loaded;
          }
        });
        row.querySelector("[data-feature-preview]")?.addEventListener("click", async () => {
          try { await actions.preview(key); }
          catch (error) { status.textContent = error.message || "The preview could not be opened."; }
        });
      }
    }
    for (const row of root.children) {
      const key = row.dataset.featureSetting;
      const select = row.querySelector("select");
      const status = row.querySelector("[data-feature-status]");
      if (status.textContent !== "Saving…") {
        select.value = state(key);
        select.disabled = !loaded;
      }
      const preview = row.querySelector("[data-feature-preview]");
      if (preview) preview.hidden = !loaded || state(key) !== "admin_preview";
    }
  }

  window.BOMFeatures = Object.freeze({ state, replace, memberMode, competitionPhase: () => competitionPhase, renderAdmin });
})();
