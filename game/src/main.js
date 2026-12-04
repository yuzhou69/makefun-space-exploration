// main.js — Starward Cartographer: game state, input, rules and rendering.
// The canvas draws the star map; the DOM (hud.js) draws the numbers. Fixed-step
// simulation (1/60 s) so a live game and a ?shot= scene step through identical code.

import { createGalaxy, nearestPlanet, distanceTo, GALAXY_SEED } from './world.js';
import {
  createShip, resetShip, applyThrust, stepShip, shipSpeed,
  autopilotThrust, hoverPoint, SHIP_RADIUS,
} from './ship.js';
import { createSound } from './audio.js';
import { createHud } from './hud.js';
import { setScreen, stageShot, SCREEN_TITLE, SCREEN_PLAY, SCREEN_PAUSED, SCREEN_WON, SCREEN_LOST } from './scenes.js';

const VIEW_W = 1280;
const VIEW_H = 720;
const STEP = 1 / 60;
const SCAN_SECONDS = 3;
const SCAN_RANGE = 210; // ship-to-surface distance that allows a scan
const MINE_RANGE = 190;
const DOCK_RANGE = 230;
const FUEL_BURN_PER_SECOND = 2.2;
const MINE_FUEL_COST = 4;
const REFUEL_MINERAL_COST = 12;
const ASTEROID_DAMAGE = 6;
const GRAZE_DAMAGE = 8;
const STRANDED_SECONDS = 15;

const canvas = document.getElementById('game-canvas');
const ctx = canvas.getContext('2d');
const hud = createHud();
const sound = createSound();

function freshState(galaxy) {
  return {
    mode: SCREEN_TITLE,
    time: 0,
    galaxy,
    ship: createShip(galaxy.station.x, galaxy.station.y + galaxy.station.radius + 60),
    fuel: 100,
    hull: 100,
    minerals: 0,
    score: 0,
    scan: null,
    scanPingAt: 0,
    mineCooldown: 0,
    navTarget: null,
    selected: null,
    particles: [],
    invulnerable: 0,
    strandedCountdown: STRANDED_SECONDS,
    failReason: '',
    camera: { x: galaxy.station.x, y: galaxy.station.y },
    frozenTime: 0,
    shotMode: false,
    minedPlanets: new Set(),
  };
}

const game = {
  state: freshState(createGalaxy(GALAXY_SEED)),
  hud,
  sound,
};

window.__game = game;

/* ---------------- state transitions ---------------- */

game.resetToTitle = function resetToTitle() {
  const galaxy = createGalaxy(GALAXY_SEED);
  game.state = freshState(galaxy);
  hud.clearLog();
  hud.hideBanner();
  hud.hidePlanet();
  hud.setAction('none');
  hud.update(game.state);
  setScreen(SCREEN_TITLE);
};

game.beginPlay = function beginPlay() {
  const galaxy = createGalaxy(GALAXY_SEED);
  game.state = freshState(galaxy);
  game.state.mode = SCREEN_PLAY;
  hud.clearLog();
  hud.hideBanner();
  hud.hidePlanet();
  hud.addLog(game.state, 'Mission start — SS Meridian launched from Meridian Station.');
  hud.addLog(game.state, 'Objective: survey all 7 worlds, then return home.');
  hud.setAction('none');
  hud.update(game.state);
  setScreen(SCREEN_PLAY);
  sound.unlock();
};

game.completeMission = function completeMission() {
  const state = game.state;
  if (state.mode !== SCREEN_PLAY) return;
  const timeBonus = Math.max(0, 900 - Math.floor(state.time));
  state.score += state.minerals * 2 + timeBonus;
  state.mode = SCREEN_WON;
  document.getElementById('win-survey').textContent = `${state.galaxy.planets.filter((p) => p.surveyed).length} / ${state.galaxy.planets.length} worlds`;
  document.getElementById('win-minerals').textContent = `${state.minerals}`;
  document.getElementById('win-time').textContent = hudClock(state.time);
  document.getElementById('win-bonus').textContent = `+${timeBonus}`;
  document.getElementById('win-score').textContent = `${state.score}`;
  hud.addLog(state, `Mission complete — chart of Aurelia Reach delivered. Score ${state.score}.`);
  hud.update(state);
  setScreen(SCREEN_WON);
  sound.fanfare();
};

game.failMission = function failMission(reason) {
  const state = game.state;
  if (state.mode !== SCREEN_PLAY) return;
  state.mode = SCREEN_LOST;
  state.failReason = reason;
  document.getElementById('lose-reason').textContent = reason;
  document.getElementById('lose-survey').textContent = `${state.galaxy.planets.filter((p) => p.surveyed).length} / ${state.galaxy.planets.length} worlds surveyed`;
  document.getElementById('lose-minerals').textContent = `${state.minerals} minerals banked`;
  hud.addLog(state, `Mission failed — ${reason}`);
  hud.update(state);
  setScreen(SCREEN_LOST);
  sound.fail();
};

/** Freeze the clock for a screenshot scene: the frame stops changing. */
game.freezeClock = function freezeClock() {
  game.state.frozenTime = game.state.time;
  game.state.shotMode = true;
};

/* ---------------- actions: scan, mine, refuel ---------------- */

game.startScan = function startScan(planet) {
  const state = game.state;
  if (state.mode !== SCREEN_PLAY || !planet || planet.surveyed || state.scan) return false;
  const d = distanceTo(state.ship.x, state.ship.y, planet.x, planet.y) - planet.radius;
  if (d > SCAN_RANGE) return false;
  state.scan = { planet, progress: 0 };
  hud.addLog(state, `Scanning ${planet.name}…`);
  hud.showToast(`Scanning ${planet.name} — hold position`, 3200);
  return true;
};

function completeScan(state, planet) {
  planet.surveyed = true;
  state.scan = null;
  state.score += 100;
  hud.addLog(state, `Survey complete: ${planet.name} — ${planet.blurb}.`);
  hud.showBanner(`DISCOVERED: ${planet.name.toUpperCase()}`, planet.blurb, 3400);
  burstParticles(state, planet.x, planet.y, planet.radius, '#ffd23e', 26);
  sound.scanDone();
  sound.discovery();
  const surveyed = state.galaxy.planets.filter((p) => p.surveyed).length;
  if (surveyed === state.galaxy.planets.length) {
    hud.addLog(state, 'All 7 worlds surveyed — return to Meridian Station to finish.');
    hud.showToast('All worlds surveyed — return to Meridian Station!', 5000);
  }
}

game.mineOnce = function mineOnce(planet) {
  const state = game.state;
  if (state.mode !== SCREEN_PLAY || !planet || !planet.surveyed) return false;
  if (state.mineCooldown > 0 || state.fuel < MINE_FUEL_COST) return false;
  const d = distanceTo(state.ship.x, state.ship.y, planet.x, planet.y) - planet.radius;
  if (d > MINE_RANGE) return false;
  state.mineCooldown = 0.9;
  state.minerals += planet.yield;
  state.fuel -= MINE_FUEL_COST;
  burstParticles(state, state.ship.x, state.ship.y, 20, planet.accent, 10);
  sound.mine();
  if (!state.minedPlanets.has(planet.id)) {
    state.minedPlanets.add(planet.id);
    hud.addLog(state, `Mining ${planet.name} — +${planet.yield} minerals.`);
  }
  return true;
};

game.refuel = function refuel() {
  const state = game.state;
  if (state.mode !== SCREEN_PLAY) return false;
  const d = distanceTo(state.ship.x, state.ship.y, state.galaxy.station.x, state.galaxy.station.y);
  if (d > DOCK_RANGE) return false;
  if (state.fuel >= 100) {
    hud.showToast('Tanks already full', 1800);
    return false;
  }
  if (state.minerals <= 0) {
    hud.showToast('No minerals to trade — mine a surveyed world first', 2600);
    return false;
  }
  const spend = Math.min(REFUEL_MINERAL_COST, state.minerals);
  state.minerals -= spend;
  state.fuel = Math.min(100, state.fuel + spend * 6);
  hud.addLog(state, `Refuelled at Meridian Station — ${spend} minerals for fuel.`);
  hud.showToast(`Refuelled — fuel ${Math.ceil(state.fuel)}%`, 2200);
  sound.refuel();
  return true;
};

/* ---------------- fixed-step simulation ---------------- */

game.stepFixed = function stepFixed(dt, thrust) {
  const state = game.state;
  if (state.mode !== SCREEN_PLAY) return;
  state.time += dt;
  state.mineCooldown = Math.max(0, state.mineCooldown - dt);
  state.invulnerable = Math.max(0, state.invulnerable - dt);

  const ship = state.ship;
  let fuelSpent = 0;
  if (thrust && (thrust.x !== 0 || thrust.y !== 0) && state.fuel > 0) {
    fuelSpent = applyThrust(ship, thrust.x, thrust.y, dt, FUEL_BURN_PER_SECOND);
    spawnExhaust(state);
  }
  state.fuel = Math.max(0, state.fuel - fuelSpent);
  sound.setThrust(ship.thrusting ? ship.flame : 0);
  stepShip(ship, dt, state.galaxy.width, state.galaxy.height);

  // Asteroids drift and spin; a hit costs hull and knocks the ship away.
  for (const rock of state.galaxy.asteroids) {
    rock.rotation += rock.spin * dt;
    if (state.invulnerable <= 0) {
      const d = distanceTo(ship.x, ship.y, rock.x, rock.y);
      if (d < rock.radius + SHIP_RADIUS) {
        damageHull(state, ASTEROID_DAMAGE, 'Asteroid impact');
        const nx = (ship.x - rock.x) / (d || 1);
        const ny = (ship.y - rock.y) / (d || 1);
        ship.vx = nx * 180;
        ship.vy = ny * 180;
      }
    }
  }

  // Planets: a fast graze costs hull; a slow touch just pushes the ship out.
  for (const planet of state.galaxy.planets) {
    const d = distanceTo(ship.x, ship.y, planet.x, planet.y);
    if (d < planet.radius + SHIP_RADIUS) {
      const nx = (ship.x - planet.x) / (d || 1);
      const ny = (ship.y - planet.y) / (d || 1);
      ship.x = planet.x + nx * (planet.radius + SHIP_RADIUS + 1);
      ship.y = planet.y + ny * (planet.radius + SHIP_RADIUS + 1);
      const speed = shipSpeed(ship);
      if (speed > 150 && state.invulnerable <= 0) {
        damageHull(state, GRAZE_DAMAGE, 'Grazed a planet at speed');
        ship.vx = nx * 120;
        ship.vy = ny * 120;
      } else {
        ship.vx *= 0.4;
        ship.vy *= 0.4;
      }
    }
  }

  // The active scan advances only while the ship holds range.
  if (state.scan) {
    const planet = state.scan.planet;
    const d = distanceTo(ship.x, ship.y, planet.x, planet.y) - planet.radius;
    if (d > SCAN_RANGE + 60) {
      hud.addLog(state, `Scan of ${planet.name} interrupted — out of range.`);
      hud.showToast(`Scan interrupted — stay near ${planet.name}`, 2400);
      state.scan = null;
    } else {
      state.scan.progress += dt / SCAN_SECONDS;
      if (state.time >= state.scanPingAt) {
        state.scanPingAt = state.time + 0.5;
        sound.scanTick(state.scan.progress);
      }
      if (state.scan.progress >= 1) completeScan(state, planet);
    }
  }

  // Hold Space to keep mining a surveyed world.
  if (keys.has('Space')) {
    const planet = nearestPlanet(state.galaxy.planets, ship.x, ship.y, MINE_RANGE);
    if (planet && planet.surveyed) game.mineOnce(planet);
  }

  // Fuel: empty tanks start the stranded countdown.
  if (state.fuel <= 0) {
    state.strandedCountdown -= dt;
    if (state.strandedCountdown <= 0) {
      game.failMission('Fuel depleted — SS Meridian drifted, stranded in the dark.');
      return;
    }
  } else {
    state.strandedCountdown = STRANDED_SECONDS;
  }

  // All surveyed and home: the mission is complete.
  const surveyed = state.galaxy.planets.filter((p) => p.surveyed).length;
  if (surveyed === state.galaxy.planets.length) {
    const d = distanceTo(ship.x, ship.y, state.galaxy.station.x, state.galaxy.station.y);
    if (d < DOCK_RANGE) game.completeMission();
  }

  updateParticles(state, dt);
  updateCamera(state);
};

function damageHull(state, amount, what) {
  state.hull = Math.max(0, state.hull - amount);
  state.invulnerable = 2.0;
  burstParticles(state, state.ship.x, state.ship.y, 24, '#ff5a3c', 14);
  hud.addLog(state, `${what} — hull −${amount}%.`);
  hud.showToast(`${what} — hull ${Math.ceil(state.hull)}%`, 2000);
  sound.thud();
  if (state.hull <= 0) {
    game.failMission('Hull destroyed — SS Meridian broke apart.');
  }
}

/* ---------------- particles ---------------- */

function spawnExhaust(state) {
  const ship = state.ship;
  const backX = ship.x - Math.cos(ship.angle) * 16;
  const backY = ship.y - Math.sin(ship.angle) * 16;
  state.particles.push({
    x: backX, y: backY,
    vx: -Math.cos(ship.angle) * 90 + (Math.random() - 0.5) * 30,
    vy: -Math.sin(ship.angle) * 90 + (Math.random() - 0.5) * 30,
    life: 0.45, maxLife: 0.45, size: 3.5,
    color: Math.random() < 0.5 ? '#ffb347' : '#ff7a2a',
  });
  if (state.particles.length > 320) state.particles.splice(0, state.particles.length - 320);
}

function burstParticles(state, x, y, radius, color, count) {
  for (let i = 0; i < count; i += 1) {
    const angle = Math.random() * Math.PI * 2;
    const speed = 40 + Math.random() * 140;
    state.particles.push({
      x: x + Math.cos(angle) * radius * 0.6,
      y: y + Math.sin(angle) * radius * 0.6,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      life: 0.7 + Math.random() * 0.5, maxLife: 1.1, size: 2 + Math.random() * 3,
      color,
    });
  }
}

function updateParticles(state, dt) {
  for (let i = state.particles.length - 1; i >= 0; i -= 1) {
    const p = state.particles[i];
    p.life -= dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vx *= 0.98;
    p.vy *= 0.98;
    if (p.life <= 0) state.particles.splice(i, 1);
  }
}

function updateCamera(state) {
  const targetX = Math.max(VIEW_W / 2, Math.min(state.galaxy.width - VIEW_W / 2, state.ship.x));
  const targetY = Math.max(VIEW_H / 2, Math.min(state.galaxy.height - VIEW_H / 2, state.ship.y));
  state.camera.x += (targetX - state.camera.x) * 0.12;
  state.camera.y += (targetY - state.camera.y) * 0.12;
}

/* ---------------- input ---------------- */

const keys = new Set();
const KEY_THRUST = {
  KeyW: [0, -1], ArrowUp: [0, -1],
  KeyS: [0, 1], ArrowDown: [0, 1],
  KeyA: [-1, 0], ArrowLeft: [-1, 0],
  KeyD: [1, 0], ArrowRight: [1, 0],
};

function inputThrust(state) {
  let tx = 0;
  let ty = 0;
  for (const code of keys) {
    const dir = KEY_THRUST[code];
    if (dir) { tx += dir[0]; ty += dir[1]; }
  }
  if (tx !== 0 || ty !== 0) {
    state.navTarget = null; // manual thrust cancels the autopilot
    const len = Math.hypot(tx, ty);
    return { x: tx / len, y: ty / len };
  }
  if (state.navTarget) {
    return autopilotThrust(state.ship, state.navTarget.x, state.navTarget.y);
  }
  return { x: 0, y: 0 };
}

function nearestActionable(state) {
  const ship = state.ship;
  const unscanned = nearestPlanet(state.galaxy.planets, ship.x, ship.y, SCAN_RANGE);
  if (unscanned && !unscanned.surveyed && !state.scan) return 'scan';
  if (state.scan) return 'scan';
  const surveyed = nearestPlanet(
    state.galaxy.planets.filter((p) => p.surveyed), ship.x, ship.y, MINE_RANGE,
  );
  if (surveyed) return 'mining';
  const d = distanceTo(ship.x, ship.y, state.galaxy.station.x, state.galaxy.station.y);
  if (d < DOCK_RANGE && state.fuel < 100) return 'refuel';
  return 'none';
}

function doContextAction() {
  const state = game.state;
  const action = nearestActionable(state);
  if (action === 'scan') {
    const planet = state.scan ? state.scan.planet : nearestPlanet(state.galaxy.planets, state.ship.x, state.ship.y, SCAN_RANGE);
    if (planet) game.startScan(planet);
  } else if (action === 'mining') {
    const planet = nearestPlanet(state.galaxy.planets.filter((p) => p.surveyed), state.ship.x, state.ship.y, MINE_RANGE);
    if (planet) game.mineOnce(planet);
  } else if (action === 'refuel') {
    game.refuel();
  }
}

window.addEventListener('keydown', (event) => {
  const state = game.state;
  if (event.code === 'Space') event.preventDefault();
  if (event.repeat) return;
  keys.add(event.code);
  sound.unlock();
  if (event.code === 'KeyM') {
    const muted = sound.toggleMute();
    hud.showToast(muted ? 'Sound muted' : 'Sound on', 1200);
    return;
  }
  if (event.code === 'KeyP' && (state.mode === SCREEN_PLAY || state.mode === SCREEN_PAUSED)) {
    state.mode = state.mode === SCREEN_PLAY ? SCREEN_PAUSED : SCREEN_PLAY;
    setScreen(state.mode);
    sound.click();
    return;
  }
  if (event.code === 'KeyR' && state.mode !== SCREEN_TITLE) {
    game.beginPlay();
    return;
  }
  if (state.mode !== SCREEN_PLAY) return;
  if (event.code === 'KeyE') {
    const planet = nearestPlanet(state.galaxy.planets, state.ship.x, state.ship.y, SCAN_RANGE);
    if (planet) game.startScan(planet);
  } else if (event.code === 'KeyF') {
    game.refuel();
  }
});
window.addEventListener('keyup', (event) => keys.delete(event.code));
window.addEventListener('blur', () => keys.clear());

canvas.addEventListener('click', (event) => {
  const state = game.state;
  if (state.mode !== SCREEN_PLAY) return;
  sound.unlock();
  const rect = canvas.getBoundingClientRect();
  const sx = ((event.clientX - rect.left) / rect.width) * VIEW_W;
  const sy = ((event.clientY - rect.top) / rect.height) * VIEW_H;
  const wx = sx + state.camera.x - VIEW_W / 2;
  const wy = sy + state.camera.y - VIEW_H / 2;
  // A click on a planet selects it and flies to its orbit; anywhere else sets a nav point.
  let clicked = null;
  for (const planet of state.galaxy.planets) {
    if (distanceTo(wx, wy, planet.x, planet.y) < planet.radius + 12) { clicked = planet; break; }
  }
  if (!clicked && distanceTo(wx, wy, state.galaxy.station.x, state.galaxy.station.y) < state.galaxy.station.radius + 16) {
    state.navTarget = hoverPoint(state.galaxy.station, state.ship, state.galaxy.station.radius + 120);
    state.selected = null;
    hud.hidePlanet();
    hud.showToast('Autopilot — returning to Meridian Station', 2000);
    return;
  }
  if (clicked) {
    state.selected = clicked;
    hud.showPlanet(clicked);
    state.navTarget = hoverPoint(clicked, state.ship, clicked.radius + 110);
    hud.showToast(`Autopilot — course set for ${clicked.name}`, 2000);
  } else {
    state.selected = null;
    hud.hidePlanet();
    state.navTarget = { x: wx, y: wy, planet: null };
  }
});

document.getElementById('action-button').addEventListener('click', () => {
  sound.unlock();
  sound.click();
  doContextAction();
});
document.getElementById('start-button').addEventListener('click', () => {
  sound.click();
  game.beginPlay();
});
for (const id of ['again-button', 'retry-button']) {
  document.getElementById(id).addEventListener('click', () => {
    sound.click();
    game.beginPlay();
  });
}

/* ---------------- rendering ---------------- */

function hudClock(seconds) {
  const total = Math.max(0, Math.floor(seconds));
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

function drawBackground(state, time) {
  const grad = ctx.createLinearGradient(0, 0, 0, VIEW_H);
  grad.addColorStop(0, '#04060f');
  grad.addColorStop(0.55, '#0a0d24');
  grad.addColorStop(1, '#050914');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);

  const cam = state.camera;
  for (const nebula of state.galaxy.nebulae) {
    const nx = nebula.x - cam.x * 0.12;
    const ny = nebula.y - cam.y * 0.12;
    const sx = ((nx % (VIEW_W + 900)) + VIEW_W + 900) % (VIEW_W + 900) - 450;
    const sy = ((ny % (VIEW_H + 900)) + VIEW_H + 900) % (VIEW_H + 900) - 450;
    const g = ctx.createRadialGradient(sx, sy, 0, sx, sy, nebula.r);
    g.addColorStop(0, `${nebula.color}55`);
    g.addColorStop(1, `${nebula.color}00`);
    ctx.fillStyle = g;
    ctx.fillRect(sx - nebula.r, sy - nebula.r, nebula.r * 2, nebula.r * 2);
  }

  for (const layer of state.galaxy.starLayers) {
    for (const star of layer.stars) {
      const spanX = VIEW_W + 40;
      const spanY = VIEW_H + 40;
      const sx = (((star.x - cam.x * layer.parallax) % spanX) + spanX) % spanX - 20;
      const sy = (((star.y - cam.y * layer.parallax) % spanY) + spanY) % spanY - 20;
      const twinkle = 0.75 + 0.25 * Math.sin(time * 1.7 + star.twinkle);
      ctx.globalAlpha = star.a * twinkle;
      ctx.fillStyle = star.tint;
      ctx.beginPath();
      ctx.arc(sx, sy, star.r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
}

function worldToScreen(state, x, y) {
  return { x: x - state.camera.x + VIEW_W / 2, y: y - state.camera.y + VIEW_H / 2 };
}

function drawPlanet(state, planet, time) {
  const pos = worldToScreen(state, planet.x, planet.y);
  const r = planet.radius;
  if (pos.x < -r * 2 || pos.x > VIEW_W + r * 2 || pos.y < -r * 2 || pos.y > VIEW_H + r * 2) return;

  // Atmosphere glow.
  const glow = ctx.createRadialGradient(pos.x, pos.y, r * 0.7, pos.x, pos.y, r * 1.45);
  glow.addColorStop(0, `${planet.accent}2e`);
  glow.addColorStop(1, `${planet.accent}00`);
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(pos.x, pos.y, r * 1.45, 0, Math.PI * 2);
  ctx.fill();

  // Rings behind the disc for the gas giant.
  if (planet.ring) drawRings(pos, r, false);

  // The disc, lit from the top-left.
  const disc = ctx.createRadialGradient(pos.x - r * 0.35, pos.y - r * 0.4, r * 0.1, pos.x, pos.y, r);
  disc.addColorStop(0, planet.light);
  disc.addColorStop(0.55, planet.base);
  disc.addColorStop(1, planet.dark);
  ctx.fillStyle = disc;
  ctx.beginPath();
  ctx.arc(pos.x, pos.y, r, 0, Math.PI * 2);
  ctx.fill();

  // Surface features, clipped to the disc.
  ctx.save();
  ctx.beginPath();
  ctx.arc(pos.x, pos.y, r, 0, Math.PI * 2);
  ctx.clip();
  drawPlanetFeatures(planet, pos, r, time);
  // Night side shading.
  const shade = ctx.createLinearGradient(pos.x - r, pos.y - r, pos.x + r, pos.y + r);
  shade.addColorStop(0, '#00000000');
  shade.addColorStop(1, '#00000055');
  ctx.fillStyle = shade;
  ctx.fillRect(pos.x - r, pos.y - r, r * 2, r * 2);
  ctx.restore();

  if (planet.ring) drawRings(pos, r, true);

  // Rim.
  ctx.strokeStyle = `${planet.accent}66`;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(pos.x, pos.y, r, 0, Math.PI * 2);
  ctx.stroke();

  drawPlanetLabel(state, planet, pos, r);
}

function drawRings(pos, r, front) {
  ctx.save();
  ctx.translate(pos.x, pos.y);
  ctx.rotate(-0.38);
  ctx.scale(1, 0.3);
  ctx.beginPath();
  if (front) ctx.arc(0, 0, r * 1.75, 0, Math.PI);
  else ctx.arc(0, 0, r * 1.75, Math.PI, Math.PI * 2);
  ctx.strokeStyle = front ? '#e8d5a8aa' : '#e8d5a866';
  ctx.lineWidth = front ? 7 : 10;
  ctx.stroke();
  ctx.beginPath();
  if (front) ctx.arc(0, 0, r * 1.45, 0, Math.PI);
  else ctx.arc(0, 0, r * 1.45, Math.PI, Math.PI * 2);
  ctx.strokeStyle = front ? '#c9a86a88' : '#c9a86a55';
  ctx.lineWidth = front ? 4 : 6;
  ctx.stroke();
  ctx.restore();
}

function drawPlanetFeatures(planet, pos, r, time) {
  const px = (m) => pos.x + m.dx;
  const py = (m) => pos.y + m.dy;
  if (planet.feature === 'lava') {
    ctx.strokeStyle = '#ff5a1e';
    ctx.lineWidth = 2;
    ctx.globalAlpha = 0.85;
    for (const m of planet.marks) {
      ctx.beginPath();
      ctx.moveTo(px(m) - m.r, py(m));
      ctx.lineTo(px(m), py(m) - m.r * 0.6);
      ctx.lineTo(px(m) + m.r, py(m) + m.r * 0.4);
      ctx.stroke();
      ctx.fillStyle = '#ffd23e';
      ctx.beginPath();
      ctx.arc(px(m), py(m), Math.max(1.5, m.r * 0.22), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  } else if (planet.feature === 'ocean') {
    for (const c of planet.clouds) {
      ctx.fillStyle = `rgba(255,255,255,${c.a})`;
      ctx.beginPath();
      ctx.ellipse(pos.x + c.dx, pos.y + c.dy, c.r, c.r * 0.42, 0.3, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#0a3d6e88';
    ctx.beginPath();
    ctx.ellipse(pos.x - r * 0.3, pos.y + r * 0.25, r * 0.5, r * 0.22, 0.4, 0, Math.PI * 2);
    ctx.fill();
  } else if (planet.feature === 'jungle') {
    for (const m of planet.marks) {
      ctx.fillStyle = m.shade < 0.5 ? '#0f4d1e' : '#7ed957';
      ctx.globalAlpha = 0.55;
      ctx.beginPath();
      ctx.ellipse(px(m), py(m), m.r, m.r * 0.7, m.shade * 2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    for (const c of planet.clouds) {
      ctx.fillStyle = `rgba(255,255,255,${c.a * 0.7})`;
      ctx.beginPath();
      ctx.ellipse(pos.x + c.dx, pos.y + c.dy, c.r, c.r * 0.4, -0.2, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (planet.feature === 'gas') {
    const bands = ['#e8c88f', '#b98a4e', '#f2d49b', '#8a5f30', '#e8c88f', '#6e4a22'];
    for (let i = 0; i < bands.length; i += 1) {
      ctx.fillStyle = bands[i];
      ctx.globalAlpha = 0.5;
      const y = pos.y - r + (i * 2 * r) / bands.length;
      ctx.fillRect(pos.x - r, y, r * 2, (2 * r) / bands.length);
    }
    ctx.globalAlpha = 0.75;
    ctx.fillStyle = '#d96a3b';
    ctx.beginPath();
    ctx.ellipse(pos.x + r * 0.25, pos.y + r * 0.3, r * 0.34, r * 0.16, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  } else if (planet.feature === 'metal') {
    for (const m of planet.marks) {
      ctx.fillStyle = '#2b333d';
      ctx.beginPath();
      ctx.arc(px(m), py(m), m.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#d7e2ee88';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(px(m), py(m), m.r, Math.PI * 0.9, Math.PI * 1.7);
      ctx.stroke();
      ctx.fillStyle = '#ffd23e';
      ctx.globalAlpha = 0.8;
      ctx.beginPath();
      ctx.arc(px(m) + m.r * 0.3, py(m) - m.r * 0.3, Math.max(1, m.r * 0.14), 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
  } else if (planet.feature === 'ice') {
    ctx.fillStyle = '#ffffff';
    ctx.globalAlpha = 0.9;
    ctx.beginPath();
    ctx.ellipse(pos.x, pos.y - r * 0.82, r * 0.55, r * 0.22, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(pos.x, pos.y + r * 0.84, r * 0.5, r * 0.2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = '#7fa8cc';
    ctx.lineWidth = 1.5;
    for (const m of planet.marks) {
      ctx.beginPath();
      ctx.moveTo(px(m) - m.r, py(m) + m.r * 0.3);
      ctx.lineTo(px(m) + m.r * 0.5, py(m) - m.r * 0.5);
      ctx.stroke();
    }
  } else if (planet.feature === 'desert') {
    for (const m of planet.marks) {
      ctx.strokeStyle = m.shade < 0.5 ? '#8a5a1e' : '#ffe9b8';
      ctx.globalAlpha = 0.6;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(px(m), py(m), m.r, 0.15 * Math.PI, 0.85 * Math.PI);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }
}

function drawPlanetLabel(state, planet, pos, r) {
  const labelY = pos.y - r - 14;
  ctx.font = '600 13px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = '#e8f0ff';
  ctx.fillText(planet.name.toUpperCase(), pos.x, labelY);
  ctx.font = '11px system-ui, sans-serif';
  ctx.fillStyle = planet.surveyed ? '#7ed957' : '#ffd23e';
  ctx.fillText(
    planet.surveyed ? '✓ SURVEYED' : '○ UNSURVEYED — press E to scan',
    pos.x,
    labelY + 15,
  );
  // Scan progress arc around the planet.
  if (state.scan && state.scan.planet === planet) {
    ctx.strokeStyle = '#59e3ff';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(pos.x, pos.y, r + 12, -Math.PI / 2, -Math.PI / 2 + state.scan.progress * Math.PI * 2);
    ctx.stroke();
    ctx.font = '700 13px system-ui, sans-serif';
    ctx.fillStyle = '#59e3ff';
    ctx.fillText(`SCANNING ${Math.floor(state.scan.progress * 100)}%`, pos.x, pos.y + r + 26);
  }
  // Selection ring.
  if (state.selected === planet) {
    ctx.strokeStyle = '#59e3ff';
    ctx.lineWidth = 2;
    ctx.setLineDash([8, 6]);
    ctx.beginPath();
    ctx.arc(pos.x, pos.y, r + 22, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }
}

function drawStation(state, station, time) {
  const pos = worldToScreen(state, station.x, station.y);
  const r = station.radius;
  if (pos.x < -r * 3 || pos.x > VIEW_W + r * 3 || pos.y < -r * 3 || pos.y > VIEW_H + r * 3) return;
  const glow = ctx.createRadialGradient(pos.x, pos.y, r * 0.5, pos.x, pos.y, r * 2.2);
  glow.addColorStop(0, '#59e3ff33');
  glow.addColorStop(1, '#59e3ff00');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(pos.x, pos.y, r * 2.2, 0, Math.PI * 2);
  ctx.fill();

  // Rotating docking ring.
  ctx.save();
  ctx.translate(pos.x, pos.y);
  ctx.rotate(time * 0.25);
  ctx.strokeStyle = '#9fb4d8';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(0, 0, r * 1.25, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#59e3ff';
  for (let i = 0; i < 4; i += 1) {
    const a = (i * Math.PI) / 2;
    ctx.beginPath();
    ctx.arc(Math.cos(a) * r * 1.25, Math.sin(a) * r * 1.25, 3.5, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // Docking arms and hub.
  ctx.strokeStyle = '#7d8aa0';
  ctx.lineWidth = 4;
  for (let i = 0; i < 4; i += 1) {
    const a = (i * Math.PI) / 2 + Math.PI / 4;
    ctx.beginPath();
    ctx.moveTo(pos.x + Math.cos(a) * r * 0.4, pos.y + Math.sin(a) * r * 0.4);
    ctx.lineTo(pos.x + Math.cos(a) * r * 1.25, pos.y + Math.sin(a) * r * 1.25);
    ctx.stroke();
  }
  const hub = ctx.createRadialGradient(pos.x - 8, pos.y - 10, 4, pos.x, pos.y, r * 0.55);
  hub.addColorStop(0, '#dfe8f5');
  hub.addColorStop(1, '#39445a');
  ctx.fillStyle = hub;
  ctx.beginPath();
  ctx.arc(pos.x, pos.y, r * 0.55, 0, Math.PI * 2);
  ctx.fill();
  // Blinking beacon.
  const blink = 0.5 + 0.5 * Math.sin(time * 3);
  ctx.fillStyle = `rgba(89,227,255,${0.4 + blink * 0.6})`;
  ctx.beginPath();
  ctx.arc(pos.x, pos.y, 5, 0, Math.PI * 2);
  ctx.fill();

  ctx.font = '600 13px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = '#e8f0ff';
  ctx.fillText('MERIDIAN STATION', pos.x, pos.y - r - 34);
  ctx.font = '11px system-ui, sans-serif';
  ctx.fillStyle = '#59e3ff';
  ctx.fillText('HOME — press F to refuel', pos.x, pos.y - r - 19);
}

function drawAsteroids(state) {
  for (const rock of state.galaxy.asteroids) {
    const pos = worldToScreen(state, rock.x, rock.y);
    const r = rock.radius;
    if (pos.x < -r * 2 || pos.x > VIEW_W + r * 2 || pos.y < -r * 2 || pos.y > VIEW_H + r * 2) continue;
    ctx.save();
    ctx.translate(pos.x, pos.y);
    ctx.rotate(rock.rotation);
    ctx.fillStyle = `rgba(${Math.floor(120 * rock.shade)},${Math.floor(110 * rock.shade)},${Math.floor(100 * rock.shade)},0.95)`;
    ctx.beginPath();
    rock.points.forEach((pt, i) => {
      const x = Math.cos(pt.a) * pt.d * r;
      const y = Math.sin(pt.a) * pt.d * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#8a7f70aa';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();
  }
}

function drawShip(state, time) {
  const ship = state.ship;
  const pos = worldToScreen(state, ship.x, ship.y);
  ctx.save();
  ctx.translate(pos.x, pos.y);
  ctx.rotate(ship.angle + Math.PI / 2);

  // Engine flame.
  if (ship.flame > 0.05) {
    const flicker = 0.8 + 0.2 * Math.sin(time * 40);
    const flameLen = (18 + ship.flame * 16) * flicker;
    const flame = ctx.createLinearGradient(0, 10, 0, 10 + flameLen);
    flame.addColorStop(0, '#ffe9b8');
    flame.addColorStop(0.5, '#ff7a2a');
    flame.addColorStop(1, '#ff7a2a00');
    ctx.fillStyle = flame;
    ctx.beginPath();
    ctx.moveTo(-6, 10);
    ctx.lineTo(0, 10 + flameLen);
    ctx.lineTo(6, 10);
    ctx.closePath();
    ctx.fill();
  }

  // Hull: sleek arrow with swept wings.
  ctx.fillStyle = '#dfe8f5';
  ctx.strokeStyle = '#5d7ea8';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(0, -18);
  ctx.lineTo(7, 8);
  ctx.lineTo(16, 14);
  ctx.lineTo(6, 10);
  ctx.lineTo(-6, 10);
  ctx.lineTo(-16, 14);
  ctx.lineTo(-7, 8);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // Cockpit.
  ctx.fillStyle = '#59e3ff';
  ctx.beginPath();
  ctx.ellipse(0, -6, 3.4, 6, 0, 0, Math.PI * 2);
  ctx.fill();
  // Hull stripe.
  ctx.fillStyle = '#ff7a2a';
  ctx.fillRect(-5, 2, 10, 2.5);
  ctx.restore();

  // Invulnerability shimmer.
  if (state.invulnerable > 0) {
    ctx.strokeStyle = `rgba(89,227,255,${0.35 + 0.3 * Math.sin(time * 12)})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(pos.x, pos.y, 26, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Nav target marker and guide line.
  if (state.navTarget) {
    const target = worldToScreen(state, state.navTarget.x, state.navTarget.y);
    ctx.strokeStyle = '#59e3ff88';
    ctx.setLineDash([4, 6]);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(pos.x, pos.y);
    ctx.lineTo(target.x, target.y);
    ctx.stroke();
    ctx.setLineDash([]);
    const pulse = 8 + 2 * Math.sin(time * 4);
    ctx.strokeStyle = '#59e3ff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(target.x, target.y - pulse - 4);
    ctx.lineTo(target.x + pulse, target.y);
    ctx.lineTo(target.x, target.y + pulse + 4);
    ctx.lineTo(target.x - pulse, target.y);
    ctx.closePath();
    ctx.stroke();
  }

  // Scan pulse ring while scanning.
  if (state.scan) {
    const planet = state.scan.planet;
    const ppos = worldToScreen(state, planet.x, planet.y);
    const pulse = ((time * 0.6) % 1) * (planet.radius + 60);
    ctx.strokeStyle = `rgba(89,227,255,${0.7 * (1 - pulse / (planet.radius + 60))})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(ppos.x, ppos.y, planet.radius + 10 + pulse, 0, Math.PI * 2);
    ctx.stroke();
  }
}

function drawParticles(state) {
  for (const p of state.particles) {
    const pos = worldToScreen(state, p.x, p.y);
    ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(pos.x, pos.y, p.size, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawStrandedWarning(state) {
  if (state.fuel > 0 || state.mode !== SCREEN_PLAY) return;
  ctx.font = '700 22px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ff5a3c';
  ctx.fillText(
    `⚠ FUEL DEPLETED — STRANDED IN ${Math.ceil(state.strandedCountdown)}s`,
    VIEW_W / 2,
    92,
  );
}

function renderFrame(state, time) {
  drawBackground(state, time);
  drawAsteroids(state);
  for (const planet of state.galaxy.planets) drawPlanet(state, planet, time);
  drawStation(state, state.galaxy.station, time);
  drawShip(state, time);
  drawParticles(state);
  drawStrandedWarning(state);
}

/* ---------------- main loop ---------------- */

let lastFrame = 0;
let accumulator = 0;

function loop(timestamp) {
  const state = game.state;
  if (state.shotMode) return; // a screenshot scene renders exactly one frozen frame
  const dtMs = Math.min(100, timestamp - (lastFrame || timestamp));
  lastFrame = timestamp;
  if (state.mode === SCREEN_PLAY) {
    accumulator += dtMs / 1000;
    let steps = 0;
    while (accumulator >= STEP && steps < 5) {
      game.stepFixed(STEP, inputThrust(state));
      accumulator -= STEP;
      steps += 1;
    }
    if (steps === 5) accumulator = 0;
    hud.update(state);
    hud.setAction(nearestActionable(state));
  } else if (state.mode === SCREEN_TITLE) {
    // Slow drift around the station behind the title screen. The drift centre
    // sits down-right of the station so the station stays out from behind the
    // centred title text.
    const t = timestamp / 1000;
    state.camera.x = state.galaxy.station.x + 480 + Math.cos(t * 0.05) * 120;
    state.camera.y = state.galaxy.station.y + 260 + Math.sin(t * 0.05) * 80;
  }
  renderFrame(state, timestamp / 1000);
  requestAnimationFrame(loop);
}

/* ---------------- boot ---------------- */

function boot() {
  const params = new URLSearchParams(window.location.search);
  const shot = params.get('shot');
  if (shot) {
    const screen = stageShot(shot, game);
    setScreen(screen);
    hud.update(game.state);
    hud.setAction(nearestActionable(game.state));
    renderFrame(game.state, game.state.frozenTime);
    return;
  }
  game.resetToTitle();
  requestAnimationFrame(loop);
}

boot();
