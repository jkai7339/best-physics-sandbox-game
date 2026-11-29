// Tumbleworks — challenges and scoring.
// Three goal-driven scenes plus a free-play yard. Each challenge sets up its
// own terrain, props and win condition; the game scores the result by parts
// used and time, and awards one to three stars.

import { buildBall, buildBlock, buildPin, buildPlank } from './parts.js';

export const CHALLENGES = [
  {
    id: 'bridge',
    name: 'Bridge the Gap',
    tagline: 'Span the chasm so the runner ball can reach the flag.',
    budget: 24,
    par: 8,
  },
  {
    id: 'tower',
    name: 'Topple the Tower',
    tagline: 'Build a wrecker and knock the tower off its platform.',
    budget: 24,
    par: 6,
  },
  {
    id: 'delivery',
    name: 'Deliver the Cargo',
    tagline: 'Get the crate into the painted drop zone, any way you can.',
    budget: 24,
    par: 8,
  },
  {
    id: 'free',
    name: 'Free Play',
    tagline: 'An open yard. Build, break and rebuild whatever you like.',
    budget: 60,
    par: 0,
  },
];

// ---- shared scenery helpers ----

function groundLine(world, y) {
  world.addTerrain(-40, y, 1320, y);
}

// ---- challenge setups. Each returns a state object the game keeps. ----

export function setupBridge(world) {
  world.clear();
  // Two cliffs with a 280 px chasm between them; a deep pit below.
  world.addTerrain(-40, 620, 500, 620);
  world.addTerrain(780, 620, 1320, 620);
  // A launch ramp on the left cliff so the ball rolls toward the gap.
  world.addTerrain(60, 540, 220, 620);
  world.addTerrain(60, 540, 60, 620);
  // The pit floor, far below, catches anything that misses.
  world.addTerrain(500, 800, 780, 800);
  const goal = world.addZone(1010, 520, 180, 100, 'FLAG', 'goal');
  // The runner ball waits on the ramp.
  const ball = buildBall(world, 120, 520, 18, false);
  return {
    id: 'bridge',
    goal,
    ball,
    ballStart: { x: 120, y: 520 },
    check: (w) => {
      if (w.bodyInZone(ball, goal)) return 'win';
      const p = ball.particles[0];
      if (!p || p.y > 790) return 'fell';
      return null;
    },
  };
}

export function setupTower(world) {
  world.clear();
  groundLine(world, 700);
  // A raised platform on the right; the tower stands on it.
  world.addTerrain(820, 620, 1120, 620);
  world.addTerrain(820, 620, 820, 700);
  world.addTerrain(1120, 620, 1120, 700);
  // The tower: a 3-wide, 5-high stack of crates with a crown ball. Spacing
  // 52 leaves a hair of air between crates (46 wide, corner radius 3), so
  // the stack settles instead of exploding apart on the first step. The
  // bottom row starts half a pixel above the platform, never exactly on it.
  const towerBlocks = [];
  for (let row = 0; row < 5; row++) {
    for (let col = 0; col < 3; col++) {
      const x = 900 + col * 52;
      const y = 596.5 - row * 52;
      const b = buildBlock(world, x, y, 46);
      b.tower = true;
      b.homeX = x; b.homeY = y;
      towerBlocks.push(b);
    }
  }
  const crown = buildBall(world, 952, 348, 16, false);
  crown.tower = true;
  crown.homeX = 952; crown.homeY = 348;
  towerBlocks.push(crown);
  // A gantry straddling the tower: two posts and a crossbeam, every joint
  // pinned so the frame stands on its own. A pin on the beam marks where a
  // rope can hang — but the wrecker itself is the player's to build.
  buildPlank(world, 800, 700, 800, 170);
  buildPlank(world, 1140, 700, 1140, 170);
  buildPlank(world, 780, 170, 1160, 170);
  for (const [jx, jy] of [[800, 700], [1140, 700], [800, 170], [1140, 170]]) {
    const joint = world.nearestParticle(jx, jy, 20);
    if (joint) joint.fixed = true;
    world.anchors.push({ x: jx, y: jy });
  }
  buildPin(world, 970, 170);
  return {
    id: 'tower',
    towerBlocks,
    total: towerBlocks.length,
    check: (w) => {
      let down = 0;
      for (const b of towerBlocks) {
        const p = b.particles[0];
        if (!p) continue;
        let cx = 0, cy = 0;
        for (const q of b.particles) { cx += q.x; cy += q.y; }
        cx /= b.particles.length; cy /= b.particles.length;
        const moved = Math.hypot(cx - b.homeX, cy - b.homeY);
        if (moved > 90 || cy > 640) down++;
      }
      if (down >= Math.ceil(towerBlocks.length * 0.8)) return 'win';
      return null;
    },
  };
}

export function setupDelivery(world) {
  world.clear();
  groundLine(world, 700);
  // A high ledge on the left holds the cargo crate.
  world.addTerrain(40, 420, 320, 420);
  world.addTerrain(40, 420, 40, 700);
  world.addTerrain(320, 420, 320, 470);
  // A low wall in the middle the cargo must get over or around.
  world.addTerrain(640, 640, 700, 640);
  world.addTerrain(640, 640, 640, 700);
  world.addTerrain(700, 640, 700, 700);
  const zone = world.addZone(950, 620, 220, 80, 'DROP ZONE', 'goal');
  const crate = buildBlock(world, 180, 395, 46);
  // A ramp wedge on the right of the ledge hints at a chute build.
  buildPlank(world, 320, 470, 470, 640);
  const p1 = world.nearestParticle(320, 470, 20);
  const p2 = world.nearestParticle(470, 640, 20);
  if (p1) p1.fixed = true;
  if (p2) p2.fixed = true;
  let zoneTime = 0;
  return {
    id: 'delivery',
    zone,
    crate,
    check: (w, dt) => {
      if (w.bodyInZone(crate, zone)) {
        zoneTime += dt;
        if (zoneTime > 1.0) return 'win';
      } else {
        zoneTime = 0;
      }
      return null;
    },
  };
}

export function setupFree(world) {
  world.clear();
  groundLine(world, 700);
  // A seesaw: two half-planks sharing the fixed pivot particle, so the
  // board can genuinely tip around its centre pin.
  buildPin(world, 640, 640);
  buildPlank(world, 500, 640, 640, 640);
  buildPlank(world, 640, 640, 780, 640);
  // A few toys scattered around to knock over.
  buildBall(world, 220, 660, 20, false);
  buildBall(world, 300, 660, 16, false);
  buildBlock(world, 1000, 675, 46);
  buildBlock(world, 1054, 675, 46);
  buildBlock(world, 1027, 621, 46);
  return { id: 'free', check: () => null };
}

export const SETUPS = {
  bridge: setupBridge,
  tower: setupTower,
  delivery: setupDelivery,
  free: setupFree,
};

// ---- scoring ----

export function scoreResult(challenge, partsUsed, seconds) {
  const base = 1000;
  const partPenalty = 15 * partsUsed;
  const timeBonus = Math.max(0, Math.round(300 - seconds * 4));
  const score = Math.max(100, base - partPenalty + timeBonus);
  let stars = 1;
  if (partsUsed <= challenge.par) stars = 3;
  else if (partsUsed <= challenge.par + 6) stars = 2;
  return { score, stars };
}
