// Tumbleworks — canvas rendering.
// Everything is drawn with plain canvas 2D: gradients and strokes stand in
// for textures, so the game needs no image assets at all.

import { WORLD_H, WORLD_W } from './physics.js';

const SKY_TOP = '#7ec8f7';
const SKY_MID = '#bfe6fb';
const SKY_BOT = '#fdf3d8';

// Fixed clouds so staged screenshots look the same every run.
const CLOUDS = [
  { x: 150, y: 90, s: 1.0 },
  { x: 480, y: 60, s: 0.7 },
  { x: 820, y: 110, s: 1.2 },
  { x: 1120, y: 70, s: 0.8 },
];

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.dust = []; // {x,y,vx,vy,life,maxLife,size,color}
    this.confetti = [];
    this.shake = 0;
  }

  addDust(x, y, n, color) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 20 + Math.random() * 90;
      this.dust.push({
        x, y,
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 30,
        life: 0.5 + Math.random() * 0.4, maxLife: 0.9,
        size: 2 + Math.random() * 3,
        color: color || '#c9b18a',
      });
    }
  }

  addConfetti(x, y) {
    const colors = ['#ff5d5d', '#ffd23f', '#4fc94f', '#4f8ef7', '#c95df7'];
    for (let i = 0; i < 90; i++) {
      const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.2;
      const sp = 180 + Math.random() * 320;
      this.confetti.push({
        x, y,
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        life: 1.6 + Math.random(), maxLife: 2.6,
        size: 4 + Math.random() * 4,
        color: colors[i % colors.length],
        rot: Math.random() * Math.PI,
        vr: (Math.random() - 0.5) * 10,
      });
    }
  }

  update(dt) {
    for (const d of this.dust) {
      d.life -= dt;
      d.x += d.vx * dt; d.y += d.vy * dt;
      d.vy += 260 * dt;
    }
    this.dust = this.dust.filter((d) => d.life > 0);
    for (const c of this.confetti) {
      c.life -= dt;
      c.x += c.vx * dt; c.y += c.vy * dt;
      c.vy += 480 * dt; c.vx *= 0.99;
      c.rot += c.vr * dt;
    }
    this.confetti = this.confetti.filter((c) => c.life > 0);
    this.shake = Math.max(0, this.shake - dt * 22);
  }

  draw(world, game) {
    const ctx = this.ctx;
    ctx.save();
    if (this.shake > 0.2) {
      ctx.translate((Math.random() - 0.5) * this.shake, (Math.random() - 0.5) * this.shake);
    }
    this.drawSky(ctx, game);
    this.drawZones(ctx, world);
    this.drawTerrain(ctx, world);
    this.drawLinks(ctx, world);
    this.drawBodies(ctx, world);
    this.drawAnchors(ctx, world);
    this.drawParticles(ctx);
    if (game.ghost) this.drawGhost(ctx, game);
    ctx.restore();
  }

  drawSky(ctx, game) {
    const g = ctx.createLinearGradient(0, 0, 0, WORLD_H);
    g.addColorStop(0, SKY_TOP);
    g.addColorStop(0.55, SKY_MID);
    g.addColorStop(1, SKY_BOT);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, WORLD_W, WORLD_H);
    // Sun.
    const sun = ctx.createRadialGradient(1140, 90, 8, 1140, 90, 90);
    sun.addColorStop(0, 'rgba(255,244,180,0.95)');
    sun.addColorStop(0.35, 'rgba(255,226,120,0.55)');
    sun.addColorStop(1, 'rgba(255,226,120,0)');
    ctx.fillStyle = sun;
    ctx.fillRect(1020, -30, 240, 240);
    ctx.fillStyle = '#ffdf6b';
    ctx.beginPath(); ctx.arc(1140, 90, 34, 0, Math.PI * 2); ctx.fill();
    // Clouds.
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    for (const c of CLOUDS) {
      ctx.beginPath();
      ctx.arc(c.x, c.y, 26 * c.s, 0, Math.PI * 2);
      ctx.arc(c.x + 28 * c.s, c.y - 8 * c.s, 20 * c.s, 0, Math.PI * 2);
      ctx.arc(c.x + 56 * c.s, c.y, 24 * c.s, 0, Math.PI * 2);
      ctx.fill();
    }
    // Distant hills.
    ctx.fillStyle = '#a8d8a0';
    ctx.beginPath();
    ctx.moveTo(0, 640);
    ctx.quadraticCurveTo(220, 520, 480, 620);
    ctx.quadraticCurveTo(760, 700, 1040, 600);
    ctx.quadraticCurveTo(1180, 560, 1280, 620);
    ctx.lineTo(1280, WORLD_H); ctx.lineTo(0, WORLD_H);
    ctx.closePath(); ctx.fill();
    // Challenge title painted faintly in the sky, so a screenshot names it.
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    ctx.font = '700 26px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('TUMBLEWORKS', 24, 44);
    ctx.font = '500 15px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(40,70,110,0.55)';
    ctx.fillText(game.challenge.name + ' — ' + game.challenge.tagline, 24, 68);
  }

  drawZones(ctx, world) {
    for (const z of world.zones) {
      const cx = z.x + z.w / 2;
      // Painted ground patch.
      ctx.fillStyle = z.kind === 'goal' ? 'rgba(76,175,80,0.28)' : 'rgba(244,67,54,0.25)';
      ctx.strokeStyle = z.kind === 'goal' ? '#2e7d32' : '#b71c1c';
      ctx.lineWidth = 3;
      ctx.setLineDash([10, 6]);
      roundRect(ctx, z.x, z.y, z.w, z.h, 10);
      ctx.fill(); ctx.stroke();
      ctx.setLineDash([]);
      // Flag pole + waving flag.
      const wave = Math.sin(world.time * 3 + cx * 0.02) * 4;
      ctx.strokeStyle = '#5d4037';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(z.x + 8, z.y + z.h);
      ctx.lineTo(z.x + 8, z.y - 34);
      ctx.stroke();
      ctx.fillStyle = z.kind === 'goal' ? '#43a047' : '#e53935';
      ctx.beginPath();
      ctx.moveTo(z.x + 8, z.y - 34);
      ctx.lineTo(z.x + 44, z.y - 26 + wave);
      ctx.lineTo(z.x + 8, z.y - 14);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#1b5e20';
      ctx.font = '700 15px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(z.label, cx, z.y + z.h - 12);
    }
  }

  drawTerrain(ctx, world) {
    for (const s of world.terrain) {
      const dx = s.x2 - s.x1, dy = s.y2 - s.y1;
      const len = Math.hypot(dx, dy);
      if (len < 1) continue;
      const nx = -dy / len, ny = dx / len;
      // Dirt body under the top edge.
      ctx.strokeStyle = '#8d6e4a';
      ctx.lineCap = 'round';
      ctx.lineWidth = 26;
      ctx.beginPath();
      ctx.moveTo(s.x1 + nx * 13, s.y1 + ny * 13);
      ctx.lineTo(s.x2 + nx * 13, s.y2 + ny * 13);
      ctx.stroke();
      // Grassy top edge.
      ctx.strokeStyle = '#5da24a';
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.moveTo(s.x1, s.y1 - 4);
      ctx.lineTo(s.x2, s.y2 - 4);
      ctx.stroke();
      ctx.strokeStyle = '#7cc35f';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(s.x1, s.y1 - 7);
      ctx.lineTo(s.x2, s.y2 - 7);
      ctx.stroke();
    }
  }

  drawLinks(ctx, world) {
    for (const l of world.links) {
      if (l.dead) continue;
      const a = l.a, b = l.b;
      if (l.kind === 'spring') {
        this.drawSpring(ctx, a, b);
      } else if (l.kind === 'rope') {
        ctx.strokeStyle = '#8a6d3b';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
      // Plank / rod links are drawn with their bodies, not here.
    }
  }

  drawSpring(ctx, a, b) {
    const dx = b.x - a.x, dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    const coils = 7;
    const nx = -dy / (len || 1), ny = dx / (len || 1);
    ctx.strokeStyle = '#607d8b';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    for (let i = 1; i < coils; i++) {
      const t = i / coils;
      const off = (i % 2 === 0 ? 1 : -1) * 9;
      ctx.lineTo(a.x + dx * t + nx * off, a.y + dy * t + ny * off);
    }
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }

  drawBodies(ctx, world) {
    for (const body of world.bodies) {
      if (body.dead) continue;
      if (body.kind === 'plank') this.drawPlank(ctx, body);
      else if (body.kind === 'block') this.drawBlock(ctx, body);
      else if (body.kind === 'ball' || body.kind === 'heavy') this.drawBall(ctx, body);
      else if (body.kind === 'wheel' || body.kind === 'motor') this.drawWheel(ctx, body);
      else if (body.kind === 'pin') this.drawPin(ctx, body);
    }
  }

  // A link's strain tints its wood from honey to warning red.
  stressColor(strain) {
    const t = Math.min(1, strain / 0.07);
    const r = Math.round(214 + (214 - 214) * t + 40 * t);
    const g = Math.round(164 - 110 * t);
    const b = Math.round(94 - 60 * t);
    return `rgb(${r},${g},${b})`;
  }

  drawPlank(ctx, body) {
    const l = body.links[0];
    if (!l) return;
    const a = l.a, b = l.b;
    const dx = b.x - a.x, dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    const ang = Math.atan2(dy, dx);
    ctx.save();
    ctx.translate(a.x, a.y);
    ctx.rotate(ang);
    const w = 14;
    const grad = ctx.createLinearGradient(0, -w / 2, 0, w / 2);
    grad.addColorStop(0, this.stressColor(l.strain));
    grad.addColorStop(0.5, '#c89a5b');
    grad.addColorStop(1, '#a87c3f');
    ctx.fillStyle = grad;
    roundRect(ctx, -2, -w / 2, len + 4, w, 5);
    ctx.fill();
    ctx.strokeStyle = '#7a5a28';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    // Wood grain.
    ctx.strokeStyle = 'rgba(122,90,40,0.5)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(4, -3); ctx.lineTo(len - 4, -3);
    ctx.moveTo(4, 3); ctx.lineTo(len - 4, 3);
    ctx.stroke();
    // Bolts at both ends.
    ctx.fillStyle = '#5d4037';
    ctx.beginPath(); ctx.arc(6, 0, 3, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(len - 6, 0, 3, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  drawBlock(ctx, body) {
    const ps = body.particles;
    if (ps.length < 4) return;
    // The worst strain of the crate's links shows as a crack tint.
    let strain = 0;
    for (const l of body.links) strain = Math.max(strain, l.strain);
    ctx.beginPath();
    ctx.moveTo(ps[0].x, ps[0].y);
    for (let i = 1; i < 4; i++) ctx.lineTo(ps[i].x, ps[i].y);
    ctx.closePath();
    const cx = (ps[0].x + ps[2].x) / 2, cy = (ps[0].y + ps[2].y) / 2;
    const g = ctx.createLinearGradient(cx - 24, cy - 24, cx + 24, cy + 24);
    const hot = Math.min(1, strain / 0.09);
    g.addColorStop(0, hot > 0.5 ? '#e8a34c' : '#d9a55f');
    g.addColorStop(1, hot > 0.5 ? '#c47b2e' : '#b98343');
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = '#7a5a28';
    ctx.lineWidth = 2;
    ctx.stroke();
    // Cross planks + nails, so it reads as a nailed crate.
    ctx.strokeStyle = 'rgba(122,90,40,0.65)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(ps[0].x, ps[0].y); ctx.lineTo(ps[2].x, ps[2].y);
    ctx.moveTo(ps[1].x, ps[1].y); ctx.lineTo(ps[3].x, ps[3].y);
    ctx.stroke();
    ctx.fillStyle = '#5d4037';
    for (const p of ps) {
      ctx.beginPath(); ctx.arc(p.x, p.y, 2.5, 0, Math.PI * 2); ctx.fill();
    }
  }

  drawBall(ctx, body) {
    const p = body.particles[0];
    if (!p) return;
    const r = body.radius || p.r;
    const heavy = body.kind === 'heavy';
    const g = ctx.createRadialGradient(p.x - r * 0.35, p.y - r * 0.4, r * 0.1, p.x, p.y, r);
    if (heavy) {
      g.addColorStop(0, '#9aa5b1');
      g.addColorStop(0.6, '#5d6d7e');
      g.addColorStop(1, '#2c3e50');
    } else {
      g.addColorStop(0, '#ff9d9d');
      g.addColorStop(0.55, '#ef5350');
      g.addColorStop(1, '#b71c1c');
    }
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = heavy ? '#1a252f' : '#7f0000';
    ctx.lineWidth = 2;
    ctx.stroke();
    // Shine + rivets on the steel ball.
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.beginPath(); ctx.arc(p.x - r * 0.35, p.y - r * 0.4, r * 0.22, 0, Math.PI * 2); ctx.fill();
    if (heavy) {
      ctx.fillStyle = '#1a252f';
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2 + 0.4;
        ctx.beginPath();
        ctx.arc(p.x + Math.cos(a) * r * 0.62, p.y + Math.sin(a) * r * 0.62, 2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  drawWheel(ctx, body) {
    const p = body.particles[0];
    if (!p) return;
    const r = body.radius || p.r;
    const motor = body.kind === 'motor';
    // Tyre.
    ctx.fillStyle = '#263238';
    ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#111';
    ctx.lineWidth = 2;
    ctx.stroke();
    // Hub + spokes, spinning with the wheel.
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(p.spin || 0);
    ctx.strokeStyle = motor ? '#ffb300' : '#b0bec5';
    ctx.lineWidth = 4;
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(a) * (r - 4), Math.sin(a) * (r - 4));
      ctx.stroke();
    }
    ctx.restore();
    ctx.fillStyle = motor ? '#ffb300' : '#eceff1';
    ctx.beginPath(); ctx.arc(p.x, p.y, 7, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#37474f';
    ctx.lineWidth = 2;
    ctx.stroke();
    if (motor) {
      // Lightning bolt badge on powered wheels.
      ctx.fillStyle = '#fff8e1';
      ctx.font = '700 13px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('⚡', p.x, p.y + 0.5);
      ctx.textBaseline = 'alphabetic';
    }
  }

  drawPin(ctx, body) {
    const p = body.particles[0];
    if (!p) return;
    ctx.fillStyle = '#37474f';
    ctx.beginPath(); ctx.arc(p.x, p.y, 7, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(p.x, p.y, 7, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.arc(p.x, p.y, 2.5, 0, Math.PI * 2); ctx.fill();
  }

  drawAnchors(ctx, world) {
    // Fixed-joint markers for pins placed by the anchor tool.
    ctx.fillStyle = 'rgba(55,71,79,0.9)';
    for (const a of world.anchors) {
      ctx.beginPath(); ctx.arc(a.x, a.y, 4, 0, Math.PI * 2); ctx.fill();
    }
  }

  drawParticles(ctx) {
    for (const d of this.dust) {
      ctx.globalAlpha = Math.max(0, d.life / d.maxLife);
      ctx.fillStyle = d.color;
      ctx.beginPath(); ctx.arc(d.x, d.y, d.size, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
    for (const c of this.confetti) {
      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.rotate(c.rot);
      ctx.globalAlpha = Math.max(0, Math.min(1, c.life));
      ctx.fillStyle = c.color;
      ctx.fillRect(-c.size / 2, -c.size / 4, c.size, c.size / 2);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }

  drawGhost(ctx, game) {
    const gh = game.ghost;
    if (!gh) return;
    ctx.save();
    ctx.globalAlpha = 0.55;
    ctx.setLineDash([6, 4]);
    if (gh.kind === 'plank' || gh.kind === 'rope' || gh.kind === 'spring') {
      ctx.strokeStyle = gh.kind === 'spring' ? '#607d8b' : '#8d6e63';
      ctx.lineWidth = gh.kind === 'plank' ? 14 : 3;
      ctx.beginPath();
      ctx.moveTo(gh.x1, gh.y1);
      ctx.lineTo(gh.x2, gh.y2);
      ctx.stroke();
    } else {
      const r = gh.r || 22;
      ctx.strokeStyle = '#5d4037';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(gh.x2, gh.y2, r, 0, Math.PI * 2); ctx.stroke();
      if (gh.kind === 'block') {
        ctx.strokeRect(gh.x2 - r, gh.y2 - r, r * 2, r * 2);
      }
    }
    ctx.restore();
    // Snap hint: a ring around the particle the drag would join to.
    if (gh.snap) {
      ctx.strokeStyle = '#2e7d32';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(gh.snap.x, gh.snap.y, 14, 0, Math.PI * 2); ctx.stroke();
    }
  }
}
