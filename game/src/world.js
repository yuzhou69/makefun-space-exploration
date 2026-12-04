// world.js — the Aurelia Reach star system: planets, station, asteroids, stars and
// nebulae. Everything here is deterministic: one fixed seed builds the same galaxy on
// every load, so a screenshot scene and a live game always share the same map.

export const WORLD_WIDTH = 4200;
export const WORLD_HEIGHT = 2800;
export const GALAXY_SEED = 20261204;

/** mulberry32: a small seeded PRNG, so the galaxy is identical on every load. */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function nextRandom() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * One surveyable world. `feature` picks how the planet is painted; `yield` is the
 * minerals one mining pulse takes from it; `blurb` is the line the discovery log shows.
 */
export function makePlanet(def) {
  return {
    id: def.id,
    name: def.name,
    kind: def.kind,
    x: def.x,
    y: def.y,
    radius: def.radius,
    base: def.base,
    light: def.light,
    dark: def.dark,
    accent: def.accent,
    feature: def.feature,
    ring: def.ring === true,
    yield: def.yield,
    blurb: def.blurb,
    surveyed: false,
    // Surface marks, placed once from the seeded random so they never move.
    marks: [],
    clouds: [],
  };
}

const PLANET_DEFS = [
  {
    id: 'ember', name: 'Ember', kind: 'Lava world', x: 650, y: 480, radius: 64,
    base: '#8a2a12', light: '#ff7a2a', dark: '#3d0f02', accent: '#ffd23e',
    feature: 'lava', yield: 14,
    blurb: 'a lava world — rivers of molten rock, rich in heavy metals',
  },
  {
    id: 'pelagia', name: 'Pelagia', kind: 'Ocean world', x: 2050, y: 380, radius: 78,
    base: '#0d4d8f', light: '#3fa9f5', dark: '#062a52', accent: '#bfe9ff',
    feature: 'ocean', yield: 9,
    blurb: 'an ocean world — endless blue seas under drifting white cloud',
  },
  {
    id: 'verdant', name: 'Verdant', kind: 'Jungle world', x: 3450, y: 520, radius: 72,
    base: '#1d6b2e', light: '#5ecb6a', dark: '#0b3a16', accent: '#d8f7a0',
    feature: 'jungle', yield: 11,
    blurb: 'a jungle world — one unbroken green canopy, teeming with life',
  },
  {
    id: 'nimbus', name: 'Nimbus', kind: 'Ringed gas giant', x: 3550, y: 1450, radius: 120,
    base: '#b98a4e', light: '#f2d49b', dark: '#6e4a22', accent: '#ffe9b8',
    feature: 'gas', ring: true, yield: 8,
    blurb: 'a ringed gas giant — banded storms wider than whole continents',
  },
  {
    id: 'ferrum', name: 'Ferrum', kind: 'Metallic world', x: 1150, y: 1450, radius: 56,
    base: '#5d6b7a', light: '#aebfce', dark: '#2b333d', accent: '#ffd23e',
    feature: 'metal', yield: 16,
    blurb: 'a metallic world — exposed ore veins glitter across grey plains',
  },
  {
    id: 'glaciem', name: 'Glaciem', kind: 'Ice world', x: 750, y: 2250, radius: 68,
    base: '#a8c8e0', light: '#eef7ff', dark: '#5d84a8', accent: '#ffffff',
    feature: 'ice', yield: 10,
    blurb: 'an ice world — frozen seas under a pale, silent sky',
  },
  {
    id: 'dune', name: 'Dune', kind: 'Desert world', x: 3150, y: 2200, radius: 76,
    base: '#c98f3d', light: '#f2c879', dark: '#7a4d16', accent: '#ffe9b8',
    feature: 'desert', yield: 12,
    blurb: 'a desert world — dune seas hiding ancient riverbeds',
  },
];

/** Meridian Station, the home base: refuel here, and return here to finish. */
export function makeStation() {
  return {
    id: 'station', name: 'Meridian Station', kind: 'Home station',
    x: 2100, y: 1400, radius: 46,
    base: '#7d8aa0', light: '#dfe8f5', dark: '#39445a', accent: '#59e3ff',
  };
}

/**
 * Build the whole galaxy from the fixed seed: planets with their surface marks, the
 * station, three parallax star layers, six nebula clouds and the asteroid belt.
 */
export function createGalaxy(seed) {
  const random = mulberry32(seed);
  const planets = PLANET_DEFS.map((def) => makePlanet(def));
  for (const planet of planets) {
    const markCount = planet.feature === 'gas' ? 0 : 9;
    for (let i = 0; i < markCount; i += 1) {
      const angle = random() * Math.PI * 2;
      const dist = random() * 0.62;
      planet.marks.push({
        dx: Math.cos(angle) * dist * planet.radius,
        dy: Math.sin(angle) * dist * planet.radius,
        r: planet.radius * (0.08 + random() * 0.16),
        shade: random(),
      });
    }
    for (let i = 0; i < 5; i += 1) {
      planet.clouds.push({
        dx: (random() - 0.5) * planet.radius * 1.4,
        dy: (random() - 0.5) * planet.radius * 1.2,
        r: planet.radius * (0.22 + random() * 0.2),
        a: 0.10 + random() * 0.14,
      });
    }
  }

  // Three parallax star layers: far (dim, slow), mid, near (bright, fast).
  const starLayers = [];
  const layerSpecs = [
    { count: 260, parallax: 0.25, sizeMin: 0.6, sizeMax: 1.4, alphaMin: 0.25, alphaMax: 0.6 },
    { count: 170, parallax: 0.55, sizeMin: 0.8, sizeMax: 1.9, alphaMin: 0.4, alphaMax: 0.85 },
    { count: 90, parallax: 1.0, sizeMin: 1.0, sizeMax: 2.4, alphaMin: 0.6, alphaMax: 1.0 },
  ];
  for (const spec of layerSpecs) {
    const stars = [];
    for (let i = 0; i < spec.count; i += 1) {
      stars.push({
        x: random() * WORLD_WIDTH,
        y: random() * WORLD_HEIGHT,
        r: spec.sizeMin + random() * (spec.sizeMax - spec.sizeMin),
        a: spec.alphaMin + random() * (spec.alphaMax - spec.alphaMin),
        twinkle: random() * Math.PI * 2,
        tint: random() < 0.18 ? '#ffd9a0' : random() < 0.36 ? '#bcd8ff' : '#ffffff',
      });
    }
    starLayers.push({ parallax: spec.parallax, stars });
  }

  const nebulae = [];
  const nebulaColors = ['#3b2d7a', '#123f6e', '#6e2a4d', '#1d5c46', '#5c3a10', '#2a3f7d'];
  for (let i = 0; i < 6; i += 1) {
    nebulae.push({
      x: 300 + random() * (WORLD_WIDTH - 600),
      y: 300 + random() * (WORLD_HEIGHT - 600),
      r: 420 + random() * 420,
      color: nebulaColors[i % nebulaColors.length],
    });
  }

  // The asteroid belt: a tilted band crossing the map, plus a cluster near Ferrum.
  const asteroids = [];
  const beltAngle = 0.42;
  const cosB = Math.cos(beltAngle);
  const sinB = Math.sin(beltAngle);
  for (let i = 0; i < 55; i += 1) {
    const along = -1500 + random() * 3000;
    const across = (random() - 0.5) * 360;
    const x = 2100 + along * cosB - across * sinB;
    const y = 1400 + along * sinB + across * cosB;
    // Keep the station's launch bay clear: no rock within 380 px of home.
    if (Math.hypot(x - 2100, y - 1400) < 380) continue;
    asteroids.push(makeAsteroid(random, x, y));
  }
  for (let i = 0; i < 14; i += 1) {
    const angle = random() * Math.PI * 2;
    const dist = 260 + random() * 220;
    asteroids.push(makeAsteroid(
      random,
      1150 + Math.cos(angle) * dist,
      1450 + Math.sin(angle) * dist,
    ));
  }

  return {
    width: WORLD_WIDTH,
    height: WORLD_HEIGHT,
    planets,
    station: makeStation(),
    starLayers,
    nebulae,
    asteroids,
  };
}

function makeAsteroid(random, x, y) {
  const points = [];
  const n = 7 + Math.floor(random() * 4);
  for (let i = 0; i < n; i += 1) {
    const angle = (i / n) * Math.PI * 2;
    points.push({ a: angle, d: 0.72 + random() * 0.5 });
  }
  return {
    x, y,
    radius: 13 + random() * 11,
    points,
    rotation: random() * Math.PI * 2,
    spin: (random() - 0.5) * 0.35,
    shade: 0.55 + random() * 0.3,
  };
}

/** How far the ship is from a body's centre, in pixels. */
export function distanceTo(ax, ay, bx, by) {
  return Math.hypot(ax - bx, ay - by);
}

/** The nearest planet within `range` of a point, or null. */
export function nearestPlanet(planets, x, y, range) {
  let best = null;
  let bestDist = Infinity;
  for (const planet of planets) {
    const d = distanceTo(x, y, planet.x, planet.y) - planet.radius;
    if (d < range && d < bestDist) {
      best = planet;
      bestDist = d;
    }
  }
  return best;
}
