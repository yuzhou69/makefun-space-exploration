// hud.js — the DOM heads-up display: resource bars, the discovery log, the objective
// line, the context action button and the big discovery banner. The canvas draws the
// star map; the HUD is DOM so its numbers stay crisp in screenshots.

export function createHud() {
  const el = (id) => document.getElementById(id);
  const hud = {
    fuelBar: el('fuel-bar'),
    fuelText: el('fuel-text'),
    hullBar: el('hull-bar'),
    hullText: el('hull-text'),
    mineralsText: el('minerals-text'),
    surveyText: el('survey-text'),
    clockText: el('clock-text'),
    scoreText: el('score-text'),
    logList: el('log-list'),
    logCount: el('log-count'),
    actionButton: el('action-button'),
    actionHint: el('action-hint'),
    banner: el('banner'),
    bannerTitle: el('banner-title'),
    bannerSub: el('banner-sub'),
    objective: el('objective'),
    planetCard: el('planet-card'),
    planetName: el('planet-name'),
    planetKind: el('planet-kind'),
    planetBlurb: el('planet-blurb'),
    planetStatus: el('planet-status'),
    toast: el('toast'),
    entries: 0,
  };

  let bannerTimer = 0;

  function setBar(bar, value) {
    const pct = Math.max(0, Math.min(100, value));
    bar.style.width = `${pct}%`;
    bar.classList.toggle('low', pct < 25);
    bar.classList.toggle('critical', pct < 12);
  }

  function formatClock(seconds) {
    const total = Math.max(0, Math.floor(seconds));
    const m = String(Math.floor(total / 60)).padStart(2, '0');
    const s = String(total % 60).padStart(2, '0');
    return `${m}:${s}`;
  }

  return {
    /** Refresh every number and bar from the game state. Call once per frame. */
    update(state) {
      setBar(hud.fuelBar, state.fuel);
      hud.fuelText.textContent = `${Math.ceil(state.fuel)}`;
      setBar(hud.hullBar, state.hull);
      hud.hullText.textContent = `${Math.ceil(state.hull)}`;
      hud.mineralsText.textContent = `${state.minerals}`;
      const surveyed = state.galaxy.planets.filter((p) => p.surveyed).length;
      hud.surveyText.textContent = `${surveyed} / ${state.galaxy.planets.length}`;
      hud.clockText.textContent = formatClock(state.time);
      hud.scoreText.textContent = `${state.score}`;
      const allSurveyed = surveyed === state.galaxy.planets.length;
      hud.objective.textContent = allSurveyed
        ? 'All worlds surveyed — return to Meridian Station to complete the mission.'
        : `Survey all ${state.galaxy.planets.length} worlds, then return to Meridian Station.`;
      hud.objective.classList.toggle('done', allSurveyed);
    },

    /** Clear the log (a fresh mission starts with an empty log). */
    clearLog() {
      hud.logList.innerHTML = '';
      hud.entries = 0;
      hud.logCount.textContent = '0';
    },

    /** Append one timestamped line to the discovery log. */
    addLog(state, text) {
      const item = document.createElement('div');
      item.className = 'log-entry';
      const stamp = document.createElement('span');
      stamp.className = 'log-time';
      stamp.textContent = formatClock(state.time);
      const body = document.createElement('span');
      body.className = 'log-text';
      body.textContent = text;
      item.appendChild(stamp);
      item.appendChild(body);
      hud.logList.prepend(item);
      hud.entries += 1;
      hud.logCount.textContent = `${hud.entries}`;
      while (hud.logList.children.length > 40) {
        hud.logList.removeChild(hud.logList.lastChild);
      }
    },

    /** The big centre banner: a discovery, a warning, a milestone. */
    showBanner(title, sub, holdMs) {
      hud.bannerTitle.textContent = title;
      hud.bannerSub.textContent = sub || '';
      hud.banner.classList.add('show');
      window.clearTimeout(bannerTimer);
      bannerTimer = window.setTimeout(() => {
        hud.banner.classList.remove('show');
      }, holdMs || 2600);
    },

    hideBanner() {
      hud.banner.classList.remove('show');
      window.clearTimeout(bannerTimer);
    },

    /** A small toast line at the bottom of the screen. */
    showToast(text, holdMs) {
      hud.toast.textContent = text;
      hud.toast.classList.add('show');
      window.clearTimeout(hud.toast._timer);
      hud.toast._timer = window.setTimeout(() => {
        hud.toast.classList.remove('show');
      }, holdMs || 2200);
    },

    /**
     * The context action button: what the ship can do right now (SCAN / MINE /
     * REFUEL), or a hint when nothing is in range. Returns the action id.
     */
    setAction(action) {
      const labels = {
        scan: ['◉ SCAN  [E]', 'Scan this world'],
        mining: ['⛏ MINE  [Space]', 'Extract minerals — costs fuel'],
        refuel: ['⛽ REFUEL  [F]', 'Refuel at the station — 12 minerals'],
        none: ['— NO ACTION —', 'Fly to a world or the station'],
      };
      const [label, hint] = labels[action] || labels.none;
      hud.actionButton.textContent = label;
      hud.actionHint.textContent = hint;
      hud.actionButton.disabled = action === 'none';
      hud.actionButton.dataset.action = action;
      return action;
    },

    /** The selected world's info card (bottom-left), or hide it. */
    showPlanet(planet) {
      if (!planet) {
        hud.planetCard.classList.add('hidden');
        return;
      }
      hud.planetName.textContent = planet.name;
      hud.planetKind.textContent = planet.kind;
      hud.planetBlurb.textContent = planet.blurb;
      hud.planetStatus.textContent = planet.surveyed ? '✓ SURVEYED' : '○ UNSURVEYED';
      hud.planetStatus.classList.toggle('surveyed', planet.surveyed);
      hud.planetCard.classList.remove('hidden');
    },

    hidePlanet() {
      hud.planetCard.classList.add('hidden');
    },
  };
}
