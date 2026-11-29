// Tumbleworks — game state, UI and the main loop.
// Wires the physics world, the part factories, the renderer and the input
// together, and runs the challenge flow (build -> run -> result).

import { CHALLENGES, SETUPS, scoreResult } from './challenges.js';
import { TOOL_MAP, TOOLS, buildBall, buildBlock, buildPin, buildPlank, buildRope, buildSpring, buildWheel, pinNearest } from './parts.js';
import { World, makeLink } from './physics.js';
import { Renderer } from './render.js';
import { Input } from './input.js';
import { SoundBank } from './audio.js';

const DT = 1 / 60;
const BUDGET = { bridge: 24, tower: 24, delivery: 24, free: 60 };

export class Game {
  constructor(canvas) {
    this.canvas = canvas;
    this.world = new World();
    this.renderer = new Renderer(canvas);
    this.sounds = new SoundBank();
    this.input = new Input(canvas, this);
    this.mode = 'build';
    this.tool = 'plank';
    this.snap = false;
    this.ghost = null;
    this.challenge = CHALLENGES[0];
    this.state = null;
    this.snapshot = null;
    this.partsUsed = 0;
    this.runTime = 0;
    this.result = null;
    this.fellTimer = 0;
    this.lastThud = 0;
    this.best = this.loadBest();
    this.buildUI();
    this.switchChallenge('bridge');
    this.loop = this.loop.bind(this);
    requestAnimationFrame(this.loop);
    // Staged scenes for screenshots: ?shot=toolbar|bridge|collapse|result
    const params = new URLSearchParams(location.search);
    const shot = params.get('shot');
    if (shot) this.applyShot(shot);
  }

  // ---- persistence ----
  loadBest() {
    try {
      return JSON.parse(localStorage.getItem('tumbleworks-best') || '{}');
    } catch {
      return {};
    }
  }

  saveBest() {
    try {
      localStorage.setItem('tumbleworks-best', JSON.stringify(this.best));
    } catch {
      // Storage may be unavailable; best scores are a nicety, not a need.
    }
  }

  // ---- UI construction ----
  buildUI() {
    const bar = document.getElementById('challenge-tabs');
    for (const c of CHALLENGES) {
      const b = document.createElement('button');
      b.textContent = c.name;
      b.dataset.challenge = c.id;
      b.addEventListener('click', () => this.switchChallenge(c.id));
      bar.appendChild(b);
    }
    const tools = document.getElementById('toolbar');
    for (const t of TOOLS) {
      const b = document.createElement('button');
      b.className = 'tool';
      b.dataset.tool = t.id;
      b.innerHTML = `<span class="tool-name">${t.name}</span><span class="tool-key">${t.key}</span>`;
      b.title = t.hint;
      b.addEventListener('click', () => this.setTool(t.id));
      tools.appendChild(b);
    }
    document.getElementById('run-btn').addEventListener('click', () => this.toggleRun());
    document.getElementById('reset-btn').addEventListener('click', () => this.resetChallenge());
    document.getElementById('sound-btn').addEventListener('click', () => this.toggleMute());
    document.getElementById('snap-btn').addEventListener('click', () => this.toggleSnap());
    document.getElementById('banner-again').addEventListener('click', () => {
      this.hideBanner();
      this.toBuild();
    });
    document.getElementById('banner-next').addEventListener('click', () => {
      this.hideBanner();
      const idx = CHALLENGES.findIndex((c) => c.id === this.challenge.id);
      this.switchChallenge(CHALLENGES[(idx + 1) % CHALLENGES.length].id);
    });
    this.updateToolbar();
  }

  updateToolbar() {
    for (const b of document.querySelectorAll('#toolbar .tool')) {
      b.classList.toggle('active', b.dataset.tool === this.tool);
    }
    for (const b of document.querySelectorAll('#challenge-tabs button')) {
      b.classList.toggle('active', b.dataset.challenge === this.challenge.id);
    }
    const hint = TOOL_MAP[this.tool].hint;
    document.getElementById('hint').textContent =
      this.mode === 'run' ? 'Running — Space to pause, Esc to edit.' : hint;
    document.getElementById('objective').textContent =
      `${this.challenge.name}: ${this.challenge.tagline}`;
    document.getElementById('parts').textContent =
      `Pieces ${this.partsUsed}/${this.challenge.budget}`;
    document.getElementById('run-btn').textContent = this.mode === 'run' ? '⏸ Pause' : '▶ Run';
    document.getElementById('run-btn').classList.toggle('running', this.mode === 'run');
    const best = this.best[this.challenge.id];
    document.getElementById('best').textContent = best
      ? `Best ${best.score} pts · ${'★'.repeat(best.stars)}`
      : 'No result yet';
  }

  toast(msg) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
  }

  showBanner(title, lines, stars) {
    const banner = document.getElementById('banner');
    document.getElementById('banner-title').textContent = title;
    document.getElementById('banner-stars').textContent = '★'.repeat(stars) + '☆'.repeat(3 - stars);
    document.getElementById('banner-lines').innerHTML = lines.map((l) => `<div>${l}</div>`).join('');
    banner.classList.remove('hidden');
  }

  hideBanner() {
    document.getElementById('banner').classList.add('hidden');
  }

  // ---- challenges ----
  switchChallenge(id) {
    this.challenge = CHALLENGES.find((c) => c.id === id) || CHALLENGES[0];
    this.state = SETUPS[this.challenge.id](this.world);
    this.mode = 'build';
    this.snapshot = null;
    this.partsUsed = 0;
    this.runTime = 0;
    this.result = null;
    this.fellTimer = 0;
    this.hideBanner();
    this.updateToolbar();
  }

  resetChallenge() {
    this.switchChallenge(this.challenge.id);
    this.toast('Challenge reset.');
  }

  toggleRun() {
    if (this.mode === 'build') this.toRun();
    else this.toBuild();
  }

  toRun() {
    this.snapshot = this.world.snapshot();
    this.mode = 'run';
    this.runTime = 0;
    this.result = null;
    this.fellTimer = 0;
    this.hideBanner();
    this.updateToolbar();
  }

  toBuild() {
    if (this.snapshot) this.world.restore(this.snapshot);
    this.mode = 'build';
    this.result = null;
    this.fellTimer = 0;
    this.hideBanner();
    this.updateToolbar();
  }

  // ---- tools ----
  setTool(id) {
    if (!TOOL_MAP[id]) return;
    this.tool = id;
    this.ghost = null;
    this.sounds.ensure();
    this.updateToolbar();
  }

  toggleSnap() {
    this.snap = !this.snap;
    document.getElementById('snap-btn').classList.toggle('active', this.snap);
    this.toast(this.snap ? 'Grid snap on (20 px).' : 'Grid snap off.');
  }

  toggleMute() {
    const muted = this.sounds.toggleMute();
    document.getElementById('sound-btn').textContent = muted ? '🔇 Sound' : '🔊 Sound';
  }

  onGesture() {
    this.sounds.ensure();
  }

  snapTarget(x, y) {
    if (this.mode !== 'build') return null;
    return this.world.nearestParticle(x, y, 30);
  }

  canAfford(cost) {
    if (this.partsUsed + cost > this.challenge.budget) {
      this.toast(`Not enough pieces — ${this.challenge.budget - this.partsUsed} left.`);
      return false;
    }
    return true;
  }

  markPlayer(body, cost) {
    if (!body) return null;
    body.player = true;
    body.cost = cost;
    this.partsUsed += cost;
    return body;
  }

  placeClick(tool, x, y) {
    if (this.mode !== 'build') return;
    let body = null;
    let cost = TOOL_MAP[tool].cost;
    if (tool === 'anchor') {
      const pinned = pinNearest(this.world, x, y);
      if (!pinned) body = this.markPlayer(buildPin(this.world, x, y), 0);
      else this.toast('Pinned in place.');
      this.sounds.click();
      this.updateToolbar();
      return;
    }
    if (!this.canAfford(cost)) return;
    if (tool === 'block') body = buildBlock(this.world, x, y, 46);
    else if (tool === 'ball') body = buildBall(this.world, x, y, 18, false);
    else if (tool === 'heavy') body = buildBall(this.world, x, y, 26, true);
    else if (tool === 'wheel') body = buildWheel(this.world, x, y, false);
    else if (tool === 'motor') body = buildWheel(this.world, x, y, true);
    if (body) {
      this.markPlayer(body, cost);
      this.sounds.click();
      this.updateToolbar();
    }
  }

  placeDrag(tool, x1, y1, x2, y2) {
    if (this.mode !== 'build') return;
    if (tool === 'plank') {
      if (!this.canAfford(1)) return;
      const body = buildPlank(this.world, x1, y1, x2, y2);
      if (body) { this.markPlayer(body, 1); this.sounds.click(); }
    } else if (tool === 'rope') {
      const est = Math.max(1, Math.ceil(Math.hypot(x2 - x1, y2 - y1) / 22));
      if (!this.canAfford(est)) return;
      const body = buildRope(this.world, x1, y1, x2, y2);
      if (body) { this.markPlayer(body, body.links.length); this.sounds.click(); }
    } else if (tool === 'spring') {
      if (!this.canAfford(1)) return;
      const body = buildSpring(this.world, x1, y1, x2, y2);
      if (body) { this.markPlayer(body, 1); this.sounds.click(); }
    }
    this.updateToolbar();
  }

  eraseAt(x, y) {
    if (this.mode !== 'build') return;
    let best = null, bestD = 34;
    for (const body of this.world.bodies) {
      if (!body.player || body.dead) continue;
      for (const p of body.particles) {
        const d = Math.hypot(p.x - x, p.y - y);
        if (d < bestD) { bestD = d; best = body; }
      }
    }
    if (!best) return;
    this.partsUsed = Math.max(0, this.partsUsed - (best.cost || 0));
    this.world.removeBody(best);
    this.sounds.click();
    this.updateToolbar();
  }

  grabBody(x, y) {
    let best = null, bestD = 46;
    for (const body of this.world.bodies) {
      if (!body.player || body.dead) continue;
      for (const p of body.particles) {
        const d = Math.hypot(p.x - x, p.y - y);
        if (d < bestD) { bestD = d; best = body; }
      }
    }
    if (!best) return null;
    return {
      body: best,
      lastX: x, lastY: y,
      offsets: best.particles.map((p) => ({ p, dx: p.x - x, dy: p.y - y })),
    };
  }

  dragBody(handle, x, y) {
    const dx = x - handle.lastX, dy = y - handle.lastY;
    handle.lastX = x; handle.lastY = y;
    for (const o of handle.offsets) {
      if (o.p.fixed) continue;
      o.p.x += dx; o.p.y += dy;
      o.p.ox = o.p.x; o.p.oy = o.p.y;
    }
  }

  releaseBody() { /* nothing to clean up */ }

  // ---- staged scenes for screenshots ----
  // A Warren truss: three deck spans with triangular bracing above them.
  // Triangles cannot fold at the joints the way a flat chain of beams can,
  // so the bridge holds its shape while the ball rolls across. Both ends
  // are anchored to the cliffs, as a player would with the anchor tool:
  // a beam end that only rests on an edge creeps off it under load. The
  // top chord is load-bearing, not decoration: seven joints need eleven
  // links to be rigid (2n-3), and without it the truss folds like a ruler.
  // The bracing hangs BELOW the deck (an under-slung truss): a diagonal
  // rising from a deck joint would stand in the ball's path like a gate,
  // so every brace drops down into the pit instead and the deck stays a
  // clear, flat rolling surface at cliff level.
  buildFullBridge() {
    const beams = [
      // Deck — the rolling surface, level with the cliffs.
      [490, 618, 590, 617],
      [590, 617, 690, 617],
      [690, 617, 790, 618],
      // Under-slung bracing: three bottom joints, two bottom-chord spans
      // and six diagonals tying them to the deck joints.
      [490, 618, 540, 688],
      [540, 688, 590, 617],
      [590, 617, 640, 688],
      [640, 688, 690, 617],
      [690, 617, 740, 688],
      [740, 688, 790, 618],
      [540, 688, 640, 688],
      [640, 688, 740, 688],
    ];
    for (const [x1, y1, x2, y2] of beams) {
      const b = buildPlank(this.world, x1, y1, x2, y2);
      if (b) this.markPlayer(b, 1);
    }
    for (const [ax, ay] of [[490, 618], [790, 618]]) {
      const end = this.world.nearestParticle(ax, ay, 12);
      if (end) {
        end.fixed = true;
        this.world.anchors.push({ x: end.x, y: end.y });
      }
    }
  }

  applyShot(shot) {
    if (shot === 'toolbar') {
      // A half-built truss: one deck span and its first triangle, with the
      // ghost preview showing the next beam going up.
      const a = buildPlank(this.world, 490, 618, 590, 617);
      if (a) this.markPlayer(a, 1);
      const b = buildPlank(this.world, 490, 618, 540, 556);
      if (b) this.markPlayer(b, 1);
      const c = buildBlock(this.world, 350, 595, 46);
      if (c) this.markPlayer(c, 1);
      this.setTool('plank');
      this.ghost = { kind: 'plank', x1: 540, y1: 556, x2: 590, y2: 617 };
    } else if (shot === 'bridge') {
      this.buildFullBridge();
      this.toRun();
    } else if (shot === 'collapse') {
      this.switchChallenge('tower');
      // Stage a player-built wrecker: a rope from the gantry pin, pulled
      // back to the left, with a heavy ball on its end.
      const rope = buildRope(this.world, 970, 170, 700, 300);
      const wrecker = buildBall(this.world, 700, 300, 26, true);
      const ropeEnd = rope.particles[rope.particles.length - 1];
      const ballP = wrecker.particles[0];
      if (ropeEnd !== ballP) {
        this.world.addLink(makeLink(ropeEnd, ballP, 'rope', { stiff: 0.98 }));
        rope.particles.push(ballP);
      }
      this.markPlayer(rope, rope.links.length);
      this.markPlayer(wrecker, 2);
      this.toRun();
    } else if (shot === 'result') {
      this.buildFullBridge();
      const ball = this.state.ball;
      const p = ball.particles[0];
      p.x = 1100; p.y = 580; p.ox = 1100; p.oy = 580;
      this.toRun();
    }
    this.updateToolbar();
  }

  // ---- win / lose handling ----
  handleResult(status, dt) {
    if (status === 'win') {
      const { score, stars } = scoreResult(this.challenge, this.partsUsed, this.runTime);
      this.result = { status: 'win', score, stars };
      const prev = this.best[this.challenge.id];
      if (!prev || score > prev.score) {
        this.best[this.challenge.id] = { score, stars };
        this.saveBest();
      }
      this.sounds.fanfare();
      this.renderer.addConfetti(640, 260);
      this.showBanner(
        `${this.challenge.name} — Complete!`,
        [`Score ${score} points with ${this.partsUsed} pieces in ${this.runTime.toFixed(1)}s.`,
         `Best: ${this.best[this.challenge.id].score} points.`],
        stars,
      );
      this.updateToolbar();
      return;
    }
    if (status === 'fell') {
      // The runner ball dropped into the pit: respawn it on the ramp.
      this.fellTimer += dt;
      if (this.fellTimer > 1.0) {
        const ball = this.state.ball;
        let p = ball.particles[0];
        if (!p) {
          // The ball fell clean out of the world and was culled: rebuild it.
          const rebuilt = buildBall(this.world, this.state.ballStart.x, this.state.ballStart.y, 18, false);
          this.state.ball = rebuilt;
          p = rebuilt.particles[0];
        } else {
          p.x = this.state.ballStart.x; p.y = this.state.ballStart.y;
          p.ox = p.x; p.oy = p.y;
        }
        this.fellTimer = 0;
        this.toast('The ball fell in the pit — try a stronger bridge!');
      }
    }
  }

  // ---- main loop ----
  loop(now) {
    requestAnimationFrame(this.loop);
    const dt = DT;
    if (this.mode === 'run') {
      this.runTime += dt;
      this.world.step(dt);
      // Sounds + dust from this step's events.
      for (const ev of this.world.events) {
        if (ev.type === 'hit') {
          this.renderer.addDust(ev.x, ev.y, Math.round(2 + ev.power * 6), '#c9b18a');
          if (now - this.lastThud > 70) {
            this.sounds.thud(ev.power);
            this.lastThud = now;
          }
        } else if (ev.type === 'snap') {
          this.renderer.addDust(ev.x, ev.y, 10, '#a87c3f');
          this.sounds.snap();
          this.renderer.shake = Math.max(this.renderer.shake, 5);
        }
      }
      if (!this.result && this.state && this.state.check) {
        const status = this.state.check(this.world, dt);
        if (status) this.handleResult(status, dt);
      } else if (this.result && this.result.status === 'win') {
        // Keep the world settling behind the banner.
      } else if (this.state && this.state.id === 'bridge' && this.state.check) {
        const status = this.state.check(this.world, dt);
        if (status === 'fell') this.handleResult('fell', dt);
      }
    }
    this.renderer.update(dt);
    this.renderer.draw(this.world, this);
    const timer = document.getElementById('timer');
    if (timer) timer.textContent = this.mode === 'run' ? `${this.runTime.toFixed(1)}s` : '—';
  }
}

// Boot.
const canvas = document.getElementById('game');
window.tumbleworks = new Game(canvas);
