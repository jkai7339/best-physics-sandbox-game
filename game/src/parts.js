// Tumbleworks — buildable parts.
// Each factory drops a body into the world and returns it. Parts are priced
// in "pieces" against the challenge budget; heavy parts cost more because
// they carry more weight in the simulation.

// The toolbar's tools, in display order. `cost` is pieces per placement
// (a rope charges per segment, a plank per beam).
export const TOOLS = [
  { id: 'plank',  name: 'Plank',    cost: 1, key: '1', hint: 'Drag to lay a wooden beam' },
  { id: 'block',  name: 'Crate',    cost: 1, key: '2', hint: 'Click to drop a wooden crate' },
  { id: 'ball',   name: 'Ball',     cost: 1, key: '3', hint: 'Click to drop a bouncy ball' },
  { id: 'heavy',  name: 'Wrecking Ball', cost: 2, key: '4', hint: 'Click to drop a heavy steel ball' },
  { id: 'wheel',  name: 'Wheel',    cost: 1, key: '5', hint: 'Click to place a free-spinning wheel' },
  { id: 'motor',  name: 'Motor Wheel', cost: 2, key: '6', hint: 'Click to place a powered wheel (drives right)' },
  { id: 'rope',   name: 'Rope',     cost: 1, key: '7', hint: 'Drag between two points to hang a rope' },
  { id: 'spring', name: 'Spring',   cost: 1, key: '8', hint: 'Drag between two points to add a spring' },
  { id: 'anchor', name: 'Anchor',   cost: 0, key: '9', hint: 'Click a part to pin it, or empty sky to plant a pin' },
  { id: 'move',   name: 'Move',     cost: 0, key: '0', hint: 'Drag a built part to reposition it' },
  { id: 'eraser', name: 'Eraser',   cost: 0, key: 'X', hint: 'Click a part to remove it' },
];

export const TOOL_MAP = Object.fromEntries(TOOLS.map((t) => [t.id, t]));

import { makeBody, makeLink, makeParticle } from './physics.js';

// A small helper: snap a point to a nearby particle so beams and ropes join
// up with parts that are already there.
export function snapTarget(world, x, y, maxDist) {
  return world.nearestParticle(x, y, maxDist === undefined ? 30 : maxDist);
}

function endParticle(world, x, y, snap) {
  if (snap) return snap;
  const p = makeParticle(x, y, 4, 1);
  world.addParticle(p);
  return p;
}

// A plank: two end particles joined by a stiff, breakable link. Long beams
// snap under load, which is the whole point of the game.
export function buildPlank(world, x1, y1, x2, y2) {
  const len = Math.hypot(x2 - x1, y2 - y1);
  if (len < 18) return null;
  const a = endParticle(world, x1, y1, snapTarget(world, x1, y1));
  const b = endParticle(world, x2, y2, snapTarget(world, x2, y2));
  if (a === b) return null;
  a.structural = true;
  b.structural = true;
  const link = makeLink(a, b, 'link', {
    stiff: 1,
    breakAt: len > 170 ? 0.055 : 0.085, // long beams are weaker, as they should be
    width: 14,
  });
  world.addLink(link);
  const body = makeBody('plank', [a, b], [link], { length: len });
  world.addBody(body);
  return body;
}

// A crate: four corner particles, edge rods and two diagonals, so it holds
// its square shape until it is really smashed.
export function buildBlock(world, cx, cy, size) {
  const s = (size || 46) / 2;
  const corners = [
    makeParticle(cx - s, cy - s, 3, 1),
    makeParticle(cx + s, cy - s, 3, 1),
    makeParticle(cx + s, cy + s, 3, 1),
    makeParticle(cx - s, cy + s, 3, 1),
  ];
  for (const p of corners) { p.structural = true; world.addParticle(p); }
  const links = [];
  const pairs = [[0, 1], [1, 2], [2, 3], [3, 0], [0, 2], [1, 3]];
  for (const [i, j] of pairs) {
    const l = makeLink(corners[i], corners[j], 'rod', { stiff: 1, breakAt: 0.10 });
    world.addLink(l);
    links.push(l);
  }
  const body = makeBody('block', corners, links, { size: size || 46, cx, cy });
  world.addBody(body);
  return body;
}

// A ball: one particle with a radius. Heavy balls are denser (low invMass).
export function buildBall(world, x, y, radius, heavy) {
  const p = makeParticle(x, y, radius, heavy ? 0.22 : 1);
  p.fric = 0.999; // balls roll: almost no ground friction
  world.addParticle(p);
  const body = makeBody(heavy ? 'heavy' : 'ball', [p], [], { radius });
  world.addBody(body);
  return body;
}

// A wheel: a rolling particle. A motor wheel drives itself to the right.
export function buildWheel(world, x, y, motor) {
  const p = makeParticle(x, y, 22, motor ? 0.6 : 1);
  p.fric = 0.999;
  p.motor = motor ? 1 : 0;
  world.addParticle(p);
  const body = makeBody(motor ? 'motor' : 'wheel', [p], [], { radius: 22 });
  world.addBody(body);
  return body;
}

// A rope: a chain of small particles with soft links, sagging under gravity.
// Endpoints snap to nearby parts so ropes can hang a wrecking ball from a crane.
export function buildRope(world, x1, y1, x2, y2) {
  const len = Math.hypot(x2 - x1, y2 - y1);
  if (len < 24) return null;
  const step = 22;
  const count = Math.max(2, Math.round(len / step));
  const start = snapTarget(world, x1, y1) || endParticle(world, x1, y1, null);
  const end = snapTarget(world, x2, y2) || endParticle(world, x2, y2, null);
  const points = [start];
  for (let i = 1; i < count; i++) {
    const t = i / count;
    const p = makeParticle(x1 + (x2 - x1) * t, y1 + (y2 - y1) * t, 3, 0.7);
    world.addParticle(p);
    points.push(p);
  }
  points.push(end);
  const links = [];
  for (let i = 0; i < points.length - 1; i++) {
    const l = makeLink(points[i], points[i + 1], 'rope', { stiff: 0.95, breakAt: 0.16 });
    world.addLink(l);
    links.push(l);
  }
  const body = makeBody('rope', points, links, {});
  world.addBody(body);
  return body;
}

// A spring: one soft link between two points. It snaps to nearby parts, so
// it can tie a wheel to a chassis or a ball to a plank.
export function buildSpring(world, x1, y1, x2, y2) {
  const len = Math.hypot(x2 - x1, y2 - y1);
  if (len < 20) return null;
  const a = endParticle(world, x1, y1, snapTarget(world, x1, y1));
  const b = endParticle(world, x2, y2, snapTarget(world, x2, y2));
  if (a === b) return null;
  const link = makeLink(a, b, 'spring', { rest: len * 0.85, springK: 0.16 });
  world.addLink(link);
  const body = makeBody('spring', [a, b], [link], { length: len });
  world.addBody(body);
  return body;
}

// An anchor pin: a fixed particle in the sky (or a pinned existing part) that
// ropes and beams can hang from.
export function buildPin(world, x, y) {
  const p = makeParticle(x, y, 5, 0);
  p.fixed = true;
  world.addParticle(p);
  world.anchors.push({ x, y });
  const body = makeBody('pin', [p], [], {});
  world.addBody(body);
  return body;
}

// Pin the nearest free particle within reach, turning it into a fixed joint.
export function pinNearest(world, x, y) {
  const p = world.nearestParticle(x, y, 44);
  if (!p) return null;
  p.fixed = true;
  world.anchors.push({ x: p.x, y: p.y });
  return p;
}
