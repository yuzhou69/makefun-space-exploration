// ship.js — the survey ship SS Meridian: thrust physics with inertial drift, and the
// autopilot that steers toward a navigation target (used by mouse clicks and by the
// screenshot scenes, so both fly the ship through the same code).

export const SHIP_THRUST = 300; // px per second squared
export const SHIP_MAX_SPEED = 330; // px per second
export const SHIP_DRAG = 0.22; // velocity kept per second while coasting
export const SHIP_RADIUS = 14;

export function createShip(x, y) {
  return {
    x, y,
    vx: 0, vy: 0,
    angle: -Math.PI / 2, // nose up
    thrusting: false,
    thrustX: 0, thrustY: 0,
    flame: 0, // 0..1, how hard the engine is burning this frame
  };
}

/** Reset the ship to the station's launch bay, at rest. */
export function resetShip(ship, station) {
  ship.x = station.x;
  ship.y = station.y + station.radius + 60;
  ship.vx = 0;
  ship.vy = 0;
  ship.angle = -Math.PI / 2;
  ship.thrusting = false;
  ship.flame = 0;
}

/**
 * Apply one thrust step: accelerate along (tx, ty), a unit vector, and burn fuel.
 * Returns the fuel spent this step.
 */
export function applyThrust(ship, tx, ty, dt, fuelPerSecond) {
  const len = Math.hypot(tx, ty);
  if (len < 0.01) return 0;
  const nx = tx / len;
  const ny = ty / len;
  ship.vx += nx * SHIP_THRUST * dt;
  ship.vy += ny * SHIP_THRUST * dt;
  ship.thrustX = nx;
  ship.thrustY = ny;
  ship.thrusting = true;
  ship.flame = Math.min(1, ship.flame + dt * 6);
  ship.angle = Math.atan2(ny, nx);
  return fuelPerSecond * dt;
}

/** Advance the ship one fixed step: drag, speed cap, integrate, world bounds. */
export function stepShip(ship, dt, worldWidth, worldHeight) {
  const drag = Math.exp(-SHIP_DRAG * dt);
  ship.vx *= drag;
  ship.vy *= drag;
  const speed = Math.hypot(ship.vx, ship.vy);
  if (speed > SHIP_MAX_SPEED) {
    ship.vx = (ship.vx / speed) * SHIP_MAX_SPEED;
    ship.vy = (ship.vy / speed) * SHIP_MAX_SPEED;
  }
  ship.x += ship.vx * dt;
  ship.y += ship.vy * dt;
  // Soft world edge: bounce back in, gently.
  const margin = 60;
  if (ship.x < margin) { ship.x = margin; ship.vx = Math.abs(ship.vx) * 0.5; }
  if (ship.x > worldWidth - margin) { ship.x = worldWidth - margin; ship.vx = -Math.abs(ship.vx) * 0.5; }
  if (ship.y < margin) { ship.y = margin; ship.vy = Math.abs(ship.vy) * 0.5; }
  if (ship.y > worldHeight - margin) { ship.y = worldHeight - margin; ship.vy = -Math.abs(ship.vy) * 0.5; }
  if (!ship.thrusting) ship.flame = Math.max(0, ship.flame - dt * 4);
  ship.thrusting = false;
}

/** Current speed in px/s. */
export function shipSpeed(ship) {
  return Math.hypot(ship.vx, ship.vy);
}

/**
 * Autopilot steering: the thrust direction that flies the ship toward (tx, ty) and
 * arrives slow. Returns {x, y} unit thrust, or {x:0, y:0} when already there.
 * It aims at a braking point ahead of the target so the ship does not overshoot.
 */
export function autopilotThrust(ship, tx, ty) {
  const dx = tx - ship.x;
  const dy = ty - ship.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 12) {
    // Hold still: cancel drift.
    const speed = shipSpeed(ship);
    if (speed < 8) return { x: 0, y: 0 };
    return { x: -ship.vx / speed, y: -ship.vy / speed };
  }
  // Desired speed grows with distance, capped; brake as we close in.
  const desired = Math.min(SHIP_MAX_SPEED * 0.9, 40 + dist * 0.55);
  const wantVx = (dx / dist) * desired;
  const wantVy = (dy / dist) * desired;
  const ax = wantVx - ship.vx;
  const ay = wantVy - ship.vy;
  const aLen = Math.hypot(ax, ay);
  if (aLen < 6) return { x: 0, y: 0 };
  return { x: ax / aLen, y: ay / aLen };
}

/** A hover point just outside a body's edge, on the side facing the ship. */
export function hoverPoint(body, ship, clearance) {
  const dx = ship.x - body.x;
  const dy = ship.y - body.y;
  const d = Math.hypot(dx, dy) || 1;
  const r = body.radius + clearance;
  return { x: body.x + (dx / d) * r, y: body.y + (dy / d) * r };
}
