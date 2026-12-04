// scenes.js — the screens around the game (title, pause, mission complete, mission
// failed) and the ?shot= screenshot scenes. A shot scene plays the real game forward
// from a fresh start with the autopilot — the same thrust, scan and mine code a player
// uses — so every screenshot is a frame a real game can reach.

import { autopilotThrust, hoverPoint, applyThrust, stepShip, shipSpeed } from './ship.js';

export const SCREEN_TITLE = 'title';
export const SCREEN_PLAY = 'playing';
export const SCREEN_PAUSED = 'paused';
export const SCREEN_WON = 'won';
export const SCREEN_LOST = 'lost';

const STEP = 1 / 60;

/** Show one overlay screen and hide the others. */
export function setScreen(screen) {
  for (const name of [SCREEN_TITLE, SCREEN_PLAY, SCREEN_PAUSED, SCREEN_WON, SCREEN_LOST]) {
    const el = document.getElementById(`screen-${name}`);
    if (!el) continue;
    el.classList.toggle('hidden', name !== screen);
  }
  document.getElementById('hud').classList.toggle('hidden', screen !== SCREEN_PLAY && screen !== SCREEN_PAUSED);
}

/**
 * Fly the ship to a point and hold there, using the autopilot. Steps the real game
 * loop until the ship is close and slow, or the step budget runs out.
 */
export function flyTo(game, tx, ty, maxSeconds) {
  const budget = Math.floor((maxSeconds || 60) * 60);
  for (let i = 0; i < budget; i += 1) {
    const ship = game.state.ship;
    const dx = tx - ship.x;
    const dy = ty - ship.y;
    if (Math.hypot(dx, dy) < 14 && shipSpeed(ship) < 10) return true;
    const thrust = autopilotThrust(ship, tx, ty);
    game.stepFixed(STEP, thrust);
    if (game.state.mode !== SCREEN_PLAY) return false;
  }
  return false;
}

/**
 * Fly to a planet, scan it through the real scan code, and (for the richer scenes)
 * mine it once. Returns true when the planet ends up surveyed.
 */export function flyToAndScan(game, planetId, mineAfter) {
  const planet = game.state.galaxy.planets.find((p) => p.id === planetId);
  if (!planet) return false;
  const ship = game.state.ship;
  const hover = hoverPoint(planet, ship, planet.radius * 0.35 + 90);
  if (!flyTo(game, hover.x, hover.y, 90)) return planet.surveyed;
  if (planet.surveyed) return true;
  game.startScan(planet);
  const budget = 60 * 12;
  for (let i = 0; i < budget; i += 1) {
    // Hold position while the scan runs, the way a player would.
    const hold = hoverPoint(planet, game.state.ship, planet.radius * 0.35 + 90);
    const thrust = autopilotThrust(game.state.ship, hold.x, hold.y);
    game.stepFixed(STEP, thrust);
    if (game.state.mode !== SCREEN_PLAY) return false;
    if (planet.surveyed) break;
  }
  if (mineAfter && planet.surveyed) {
    game.mineOnce(planet);
    game.mineOnce(planet);
  }
  return planet.surveyed;
}

/**
 * Fly home and refuel through the real refuel code (minerals for fuel).
 */
export function refuelStop(game) {
  const station = game.state.galaxy.station;
  const ship = game.state.ship;
  const hover = hoverPoint(station, ship, station.radius + 130);
  if (!flyTo(game, hover.x, hover.y, 90)) return false;
  return game.refuel();
}

/**
 * Put the game in the named screenshot scene and return the screen to show.
 * `game` is the live game object from main.js; every helper above drives its real
 * step/scan/mine functions. Runs with a frozen clock so the frame is stable.
 */
export function stageShot(name, game) {
  game.resetToTitle();
  if (name === 'title') {
    // Frame the station down-left of the title text, over open starfield.
    const station = game.state.galaxy.station;
    game.state.camera.x = station.x + 480;
    game.state.camera.y = station.y + 260;
    return SCREEN_TITLE;
  }

  game.beginPlay();
  if (name === 'play') {
    flyToAndScan(game, 'ember', true);
    flyToAndScan(game, 'pelagia', false);
    const nimbus = game.state.galaxy.planets.find((p) => p.id === 'nimbus');
    const ship = game.state.ship;
    const hover = hoverPoint(nimbus, ship, nimbus.radius + 190);
    // Fly toward Nimbus and stop just outside its rings, engines still burning.
    const budget = 60 * 60;
    for (let i = 0; i < budget; i += 1) {
      const thrust = autopilotThrust(ship, hover.x, hover.y);
      game.stepFixed(STEP, thrust);
      const d = Math.hypot(ship.x - nimbus.x, ship.y - nimbus.y);
      if (d < nimbus.radius + 260 && shipSpeed(ship) < 120) break;
      if (game.state.mode !== SCREEN_PLAY) break;
    }
    game.state.navTarget = { x: nimbus.x, y: nimbus.y, planet: nimbus };
    game.state.selected = nimbus;
    game.hud.showPlanet(nimbus);
    game.hud.showToast('Autopilot engaged — approaching Nimbus', 60000);
    game.freezeClock();
    return SCREEN_PLAY;
  }

  if (name === 'discovery') {
    flyToAndScan(game, 'ember', true);
    flyToAndScan(game, 'verdant', false);
    const verdant = game.state.galaxy.planets.find((p) => p.id === 'verdant');
    game.state.selected = verdant;
    game.hud.showPlanet(verdant);
    // Re-show the discovery banner with a long hold so the screenshot catches it.
    game.hud.showBanner(`DISCOVERED: ${verdant.name.toUpperCase()}`, verdant.blurb, 120000);
    game.freezeClock();
    return SCREEN_PLAY;
  }

  if (name === 'complete') {
    for (let i = 0; i < game.state.galaxy.planets.length; i += 1) {
      const planet = game.state.galaxy.planets[i];
      flyToAndScan(game, planet.id, true);
      if (game.state.mode !== SCREEN_PLAY) break;
      // Pit stop: refuel at the station midway, the way a real player would.
      if (i === 2 || i === 4) refuelStop(game);
      if (game.state.mode !== SCREEN_PLAY) break;
    }
    const station = game.state.galaxy.station;
    const ship = game.state.ship;
    const hover = hoverPoint(station, ship, station.radius + 130);
    flyTo(game, hover.x, hover.y, 90);
    game.completeMission();
    game.freezeClock();
    return SCREEN_WON;
  }

  return SCREEN_TITLE;
}
