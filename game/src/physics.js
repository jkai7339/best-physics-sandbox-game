// Tumbleworks — verlet physics engine.
// A small, purpose-built engine: particles with verlet integration, distance
// constraints (rods, links, springs, ropes), circle/segment collision and
// breakable joints. No external library; everything here is original code.

// ---- tiny deterministic RNG (so staged scenes play the same every time) ----
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const GRAVITY = 1500; // px / s^2, tuned so a 1280x800 yard feels weighty
export const WORLD_W = 1280;
export const WORLD_H = 800;

let nextParticleId = 1;
let nextLinkId = 1;
let nextBodyId = 1;

export function makeParticle(x, y, radius, invMass) {
  return {
    id: nextParticleId++,
    x, y, ox: x, oy: y,
    r: radius,
    invMass: invMass === undefined ? 1 : invMass,
    fric: 0.97,         // ground friction per step (balls override to roll)
    structural: false, // plank ends / crate corners: grip terrain when slow
    fixed: false,
    motor: 0,          // -1 / 0 / +1: powered wheel drive direction
    spin: 0,           // visual spin angle for wheels
    spinVel: 0,
    contact: false,    // set during collision when touching something solid
    ground: false,     // touching terrain this step
    dead: false,
  };
}

export function makeLink(a, b, kind, opts) {
  const o = opts || {};
  const dx = b.x - a.x, dy = b.y - a.y;
  const rest = o.rest !== undefined ? o.rest : Math.hypot(dx, dy);
  return {
    id: nextLinkId++,
    a, b,
    rest,
    kind: kind || 'link',   // 'rod' (stiff), 'link' (plank/beam), 'spring', 'rope'
    stiff: o.stiff !== undefined ? o.stiff : (kind === 'rod' ? 1 : 1),
    breakAt: o.breakAt !== undefined ? o.breakAt : 0, // strain above this snaps it (0 = never)
    springK: o.springK !== undefined ? o.springK : 0.12,
    strain: 0,             // updated every step for stress colouring + sound
    dead: false,
    color: o.color || null,
    width: o.width || 0,
  };
}

// A body is a logical group of particles + links, for rendering and deletion.
export function makeBody(kind, particles, links, extra) {
  const body = {
    id: nextBodyId++,
    kind, // 'plank' | 'block' | 'ball' | 'wheel' | 'motor' | 'rope' | 'spring' | 'pin'
    particles,
    links,
    dead: false,
    ...(extra || {}),
  };
  return body;
}

// Segment/segment intersection: where the movement segment (ax,ay)-(bx,by)
// crosses the terrain segment (cx,cy)-(dx,dy), or null when they do not.
export function segmentHit(ax, ay, bx, by, cx, cy, dx, dy) {
  const rX = bx - ax, rY = by - ay;
  const sX = dx - cx, sY = dy - cy;
  const denom = rX * sY - rY * sX;
  if (Math.abs(denom) < 1e-9) return null;
  const t = ((cx - ax) * sY - (cy - ay) * sX) / denom;
  const u = ((cx - ax) * rY - (cy - ay) * rX) / denom;
  if (t < 0 || t > 1 || u < 0 || u > 1) return null;
  return { t, u, x: ax + t * rX, y: ay + t * rY };
}

export class World {
  constructor() {
    this.particles = [];
    this.links = [];
    this.bodies = [];
    this.terrain = [];   // {x1,y1,x2,y2} solid segments
    this.zones = [];     // {x,y,w,h,label,kind} goal / hazard areas
    this.anchors = [];   // visual fixed-pin markers {x,y}
    this.events = [];    // impact / snap events this step, for sound + particles
    this.time = 0;
    this.iterations = 14; // relaxation passes: enough to keep a truss rigid
    this.pass = 0;        // current relaxation pass (events fire on pass 0 only)
    this.rng = mulberry32(20261129);
  }

  clear() {
    this.particles.length = 0;
    this.links.length = 0;
    this.bodies.length = 0;
    this.terrain.length = 0;
    this.zones.length = 0;
    this.anchors.length = 0;
    this.events.length = 0;
    this.time = 0;
  }

  addParticle(p) { this.particles.push(p); return p; }
  addLink(l) { this.links.push(l); return l; }
  addBody(b) { this.bodies.push(b); return b; }

  addTerrain(x1, y1, x2, y2) {
    const seg = { x1, y1, x2, y2 };
    this.terrain.push(seg);
    return seg;
  }

  addZone(x, y, w, h, label, kind) {
    const z = { x, y, w, h, label: label || '', kind: kind || 'goal' };
    this.zones.push(z);
    return z;
  }

  nearestParticle(x, y, maxDist) {
    let best = null, bestD = maxDist === undefined ? Infinity : maxDist;
    for (const p of this.particles) {
      if (p.dead) continue;
      // Fixed particles are included on purpose: beams and ropes snap onto
      // anchor pins, which is how cranes and seesaws are built.
      const d = Math.hypot(p.x - x, p.y - y);
      if (d < bestD) { bestD = d; best = p; }
    }
    return best;
  }

  // Remove a body and every particle/link that belongs only to it.
  removeBody(body) {
    body.dead = true;
    for (const l of body.links) l.dead = true;
    for (const p of body.particles) {
      // A particle shared with another live body stays alive.
      let shared = false;
      for (const other of this.bodies) {
        if (other === body || other.dead) continue;
        if (other.particles.includes(p)) { shared = true; break; }
      }
      if (!shared) p.dead = true;
    }
    this.particles = this.particles.filter((p) => !p.dead);
    this.links = this.links.filter((l) => !l.dead);
    this.bodies = this.bodies.filter((b) => !b.dead);
  }

  step(dt) {
    this.time += dt;
    this.events.length = 0;
    const g = GRAVITY * dt * dt;
    // ---- verlet integration ----
    for (const p of this.particles) {
      if (p.fixed) { p.ox = p.x; p.oy = p.y; continue; }
      let vx = (p.x - p.ox) * 0.998;
      let vy = (p.y - p.oy) * 0.998;
      // Terminal velocity: cap one step's travel so fast bodies cannot jump
      // clean through a thin terrain segment between two steps.
      const stepLen = Math.hypot(vx, vy);
      if (stepLen > 16) {
        vx = (vx / stepLen) * 16;
        vy = (vy / stepLen) * 16;
      }
      p.ox = p.x; p.oy = p.y;
      p.x += vx;
      p.y += vy + g;
      p.contact = false;
      p.ground = false;
    }
    // ---- powered wheels: push along the ground when in contact ----
    for (const p of this.particles) {
      if (p.motor !== 0 && !p.fixed) {
        // drive is applied after collisions below, via a pending flag
        p.wantDrive = p.motor;
      }
    }
    // ---- swept terrain: a fast small particle can jump clean over a thin
    // segment's collision band in one step, so test the path it travelled
    // this step against every terrain segment and stop it at the surface.
    this.sweptTerrain();
    // ---- constraint relaxation ----
    for (let i = 0; i < this.iterations; i++) {
      this.pass = i;
      this.solveLinks();
      this.collideParticles();
      this.collideTerrain();
      this.collideLinks();
    }
    this.pass = 0;
    // ---- ground friction, once per step (never once per iteration) ----
    for (const p of this.particles) {
      if (p.ground && !p.fixed) {
        const vx = p.x - p.ox;
        if (p.structural && Math.abs(vx) < 0.6) {
          // Static grip: a braced beam end or a crate corner that is barely
          // moving stays put, so a bridge does not creep off its cliff edge
          // under load. Balls and wheels never grip, so they keep rolling.
          p.ox = p.x;
        } else {
          p.ox = p.x - vx * p.fric;
        }
      }
    }
    // ---- motors: shove the wheel along the surface it touches ----
    for (const p of this.particles) {
      if (p.wantDrive && p.contact) {
        const dir = p.wantDrive;
        // Estimate the surface tangent from the velocity direction is unreliable;
        // drive horizontally with a downward bias so cars climb gentle slopes.
        p.x += dir * 2.6;
        p.y += 0.35;
        p.spinVel = dir * 0.35;
      }
      p.wantDrive = 0;
    }
    for (const p of this.particles) {
      if (p.motor !== 0) p.spin += p.spinVel || 0;
      p.spinVel *= 0.9;
    }
    // ---- break over-strained links ----
    for (const l of this.links) {
      if (l.dead || l.breakAt <= 0) continue;
      if (l.strain > l.breakAt) {
        l.dead = true;
        this.events.push({ type: 'snap', x: (l.a.x + l.b.x) / 2, y: (l.a.y + l.b.y) / 2, power: l.strain });
      }
    }
    this.links = this.links.filter((l) => !l.dead);
    // Drop stray particles that fell out of the world.
    for (const p of this.particles) {
      if (p.y > WORLD_H + 400 || p.x < -400 || p.x > WORLD_W + 400) p.dead = true;
    }
    if (this.particles.some((p) => p.dead)) {
      this.particles = this.particles.filter((p) => !p.dead);
      for (const b of this.bodies) b.particles = b.particles.filter((p) => !p.dead);
    }
  }

  solveLinks() {
    for (const l of this.links) {
      if (l.dead) continue;
      const a = l.a, b = l.b;
      let dx = b.x - a.x, dy = b.y - a.y;
      let dist = Math.hypot(dx, dy);
      if (dist < 0.0001) continue;
      const strain = Math.abs(dist - l.rest) / l.rest;
      l.strain = Math.max(l.strain * 0.9, strain);
      if (l.kind === 'spring') {
        // Hooke-ish pull toward the rest length, soft.
        const diff = (dist - l.rest) / dist;
        const k = l.springK;
        const w = a.invMass + b.invMass;
        if (w === 0) continue;
        const f = diff * k;
        const ax = dx * f * (a.invMass / w), ay = dy * f * (a.invMass / w);
        const bx = dx * f * (b.invMass / w), by = dy * f * (b.invMass / w);
        if (!a.fixed) { a.x += ax; a.y += ay; }
        if (!b.fixed) { b.x -= bx; b.y -= by; }
        continue;
      }
      const diff = (dist - l.rest) / dist;
      const w = a.invMass + b.invMass;
      if (w === 0) continue;
      const s = l.stiff;
      const offX = dx * diff * s, offY = dy * diff * s;
      if (!a.fixed) { a.x += offX * (a.invMass / w); a.y += offY * (a.invMass / w); }
      if (!b.fixed) { b.x -= offX * (b.invMass / w); b.y -= offY * (b.invMass / w); }
    }
  }

  collideParticles() {
    const ps = this.particles;
    for (let i = 0; i < ps.length; i++) {
      const a = ps[i];
      if (a.r <= 0) continue;
      for (let j = i + 1; j < ps.length; j++) {
        const b = ps[j];
        if (b.r <= 0) continue;
        // Same-body neighbours (a plank's two ends, a box's corners) must not
        // push each other apart: their links already hold the shape.
        if (this.shareBody(a, b)) continue;
        const dx = b.x - a.x, dy = b.y - a.y;
        const min = a.r + b.r;
        const d2 = dx * dx + dy * dy;
        if (d2 >= min * min || d2 < 0.0001) continue;
        const d = Math.sqrt(d2);
        const push = (min - d) / d;
        const w = a.invMass + b.invMass;
        if (w === 0) continue;
        const px = dx * push, py = dy * push;
        if (!a.fixed) { a.x -= px * (a.invMass / w); a.y -= py * (a.invMass / w); }
        if (!b.fixed) { b.x += px * (b.invMass / w); b.y += py * (b.invMass / w); }
        a.contact = true; b.contact = true;
        const impact = Math.abs((a.x - a.ox) - (b.x - b.ox)) + Math.abs((a.y - a.oy) - (b.y - b.oy));
        if (this.pass === 0 && impact > 3.5) {
          this.events.push({ type: 'hit', x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, power: Math.min(1, impact / 14) });
        }
      }
    }
  }

  shareBody(a, b) {
    for (const body of this.bodies) {
      if (body.dead) continue;
      if (body.particles.includes(a) && body.particles.includes(b)) return true;
    }
    return false;
  }

  collideTerrain() {
    for (const p of this.particles) {
      if (p.fixed) continue;
      const r = p.r > 0 ? p.r : 2;
      // World walls: keep everything inside the yard.
      if (p.x < r) { p.x = r; p.contact = true; }
      if (p.x > WORLD_W - r) { p.x = WORLD_W - r; p.contact = true; }
      if (p.y > WORLD_H - r) { p.y = WORLD_H - r; p.contact = true; p.ground = true; }
      for (const s of this.terrain) {
        this.collideSegment(p, s, r);
      }
    }
  }

  collideSegment(p, s, r) {
    const dx = s.x2 - s.x1, dy = s.y2 - s.y1;
    const len2 = dx * dx + dy * dy;
    let t = len2 === 0 ? 0 : ((p.x - s.x1) * dx + (p.y - s.y1) * dy) / len2;
    t = Math.max(0, Math.min(1, t));
    const cx = s.x1 + dx * t, cy = s.y1 + dy * t;
    const ox0 = p.x - cx, oy0 = p.y - cy;
    const d = Math.hypot(ox0, oy0);
    if (d >= r) return;
    let nx, ny;
    if (t > 0 && t < 1) {
      // Interior hit: the push direction comes from which side of the line
      // the particle came from — its PREVIOUS position, never its current
      // one, which is already on the wrong side after sinking a hair below
      // the surface. A particle spawned exactly on the line takes the
      // upper side. Without this, a body resting on a surface gets pushed
      // through it and falls out of the world.
      nx = dy; ny = -dx;
      const nl = Math.hypot(nx, ny) || 1;
      nx /= nl; ny /= nl;
      let side = dx * (p.oy - s.y1) - dy * (p.ox - s.x1);
      if (side === 0) side = dx * (p.y - s.y1) - dy * (p.x - s.x1);
      if (side > 0) { nx = -nx; ny = -ny; }
    } else {
      // Endpoint hit: push radially away from the endpoint.
      if (d < 0.001) {
        nx = dy; ny = -dx;
        const nl = Math.hypot(nx, ny) || 1;
        nx /= nl; ny /= nl;
      } else {
        nx = ox0 / d; ny = oy0 / d;
      }
    }
    const push = r - d;
    p.x += nx * push;
    p.y += ny * push;
    p.contact = true;
    // A mostly-upward normal means standing on terrain: mark it and record
    // the impact once (first relaxation pass only, not every iteration).
    if (ny < -0.5) {
      p.ground = true;
      const impact = Math.abs(p.y - p.oy);
      if (this.pass === 0 && impact > 4) {
        this.events.push({ type: 'hit', x: p.x, y: p.y + r * 0.6, power: Math.min(1, impact / 16) });
      }
    }
  }

  // Plank and crate edges are solid surfaces, not just their end particles:
  // a ball must be able to roll along a beam instead of snagging on its
  // joints. Each link is a capsule of its drawn half-width; a particle
  // that is not the link's own endpoint is pushed out of it, to the side
  // it came from (its previous position, as with terrain).
  collideLinks() {
    for (const p of this.particles) {
      if (p.fixed) continue;
      for (const l of this.links) {
        if (l.dead) continue;
        if (l.kind !== 'link' && l.kind !== 'rod') continue;
        if (l.a === p || l.b === p) continue;
        const linkR = (l.width || 6) / 2;
        const r = (p.r > 0 ? p.r : 2) + linkR;
        const ax = l.a.x, ay = l.a.y;
        const dx = l.b.x - ax, dy = l.b.y - ay;
        const len2 = dx * dx + dy * dy;
        let t = len2 === 0 ? 0 : ((p.x - ax) * dx + (p.y - ay) * dy) / len2;
        t = Math.max(0, Math.min(1, t));
        const cx = ax + dx * t, cy = ay + dy * t;
        const ox = p.x - cx, oy = p.y - cy;
        const d = Math.hypot(ox, oy);
        if (d >= r || d < 0.0001) continue;
        let nx = dy, ny = -dx;
        const nl = Math.hypot(nx, ny) || 1;
        nx /= nl; ny /= nl;
        let side = dx * (p.oy - ay) - dy * (p.ox - ax);
        if (side === 0) side = dx * (p.y - ay) - dy * (p.x - ax);
        if (side > 0) { nx = -nx; ny = -ny; }
        const push = r - d;
        p.x += nx * push;
        p.y += ny * push;
        p.contact = true;
        if (ny < -0.5) p.ground = true;
      }
    }
  }

  // Swept terrain collision: test the segment each particle travelled this
  // step against every terrain segment. A particle that crossed a surface
  // is put back on the side it came from, at the surface, with the velocity
  // into the surface removed. This runs once per step, before relaxation.
  sweptTerrain() {
    for (const p of this.particles) {
      if (p.fixed) continue;
      const r = p.r > 0 ? p.r : 2;
      const mx = p.x - p.ox, my = p.y - p.oy;
      if (mx === 0 && my === 0) continue;
      for (const s of this.terrain) {
        const hit = segmentHit(p.ox, p.oy, p.x, p.y, s.x1, s.y1, s.x2, s.y2);
        if (!hit) continue;
        const dx = s.x2 - s.x1, dy = s.y2 - s.y1;
        let nx = dy, ny = -dx;
        const nl = Math.hypot(nx, ny) || 1;
        nx /= nl; ny /= nl;
        // The side the particle came from is its previous position.
        const side = dx * (p.oy - s.y1) - dy * (p.ox - s.x1);
        if (side > 0) { nx = -nx; ny = -ny; }
        p.x = hit.x + nx * (r + 0.5);
        p.y = hit.y + ny * (r + 0.5);
        // Remove the velocity component into the surface.
        const vx = p.x - p.ox, vy = p.y - p.oy;
        const vn = vx * nx + vy * ny;
        if (vn < 0) {
          p.ox = p.x - (vx - nx * vn);
          p.oy = p.y - (vy - ny * vn);
        } else {
          p.ox = p.x - vx;
          p.oy = p.y - vy;
        }
        p.contact = true;
        if (ny < -0.5) p.ground = true;
      }
    }
  }

  // Snapshot / restore: lets the player flip between build and run without
  // losing the construction, and lets a challenge reset cleanly.
  snapshot() {
    return {
      particles: this.particles.map((p) => ({
        p, x: p.x, y: p.y, ox: p.ox, oy: p.oy, fixed: p.fixed,
      })),
      links: this.links.map((l) => ({ l, strain: l.strain })),
      bodies: this.bodies.map((b) => ({ b, dead: b.dead })),
    };
  }

  restore(snap) {
    // Remove anything created after the snapshot (debris, new parts).
    const snapParticles = new Set(snap.particles.map((s) => s.p));
    this.particles = this.particles.filter((p) => snapParticles.has(p));
    const snapLinks = new Set(snap.links.map((s) => s.l));
    this.links = this.links.filter((l) => snapLinks.has(l));
    const snapBodies = new Set(snap.bodies.map((s) => s.b));
    this.bodies = this.bodies.filter((b) => snapBodies.has(b));
    for (const s of snap.particles) {
      s.p.x = s.x; s.p.y = s.y; s.p.ox = s.ox; s.p.oy = s.oy; s.p.fixed = s.fixed; s.p.dead = false;
    }
    for (const s of snap.links) { s.l.dead = false; s.l.strain = s.strain; }
    for (const s of snap.bodies) s.b.dead = false;
    this.time = 0;
  }

  // Point-in-zone test for a body (uses its particles' centroid).
  bodyInZone(body, zone) {
    let sx = 0, sy = 0, n = 0;
    for (const p of body.particles) {
      if (p.dead) continue;
      sx += p.x; sy += p.y; n++;
    }
    if (n === 0) return false;
    const cx = sx / n, cy = sy / n;
    return cx >= zone.x && cx <= zone.x + zone.w && cy >= zone.y && cy <= zone.y + zone.h;
  }
}
