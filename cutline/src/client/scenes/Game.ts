import * as Phaser from 'phaser';
import type { InitResponse, LeaderRow, RunRequest, RunResponse } from '../../shared/api';
import {
  BIN,
  BIN_COLS,
  BIN_COUNT,
  BIN_ROWS,
  COLS,
  EMPTY,
  LAND,
  LIVES,
  RANKED_ATTEMPTS,
  ROWS,
  TRAIL,
  WIN_PCT,
  binOf,
  dayKey,
  dayNumber,
  dayParams,
  rng,
  score,
  uniformWeights,
  type DayParams,
} from '../../shared/game';
import { Grid } from '../../shared/grid';

type Dir = { dc: number; dr: number };
type Mover = { x: number; y: number; vx: number; vy: number; adaptive: boolean; tx: number; ty: number; retarget: number; tail: Array<{ x: number; y: number }> };
type Phase = 'loading' | 'intro' | 'playing' | 'over';

const STEP_SECONDS = 1 / 15;
const HUD_TOP = 64;
const HUD_BOTTOM = 28;
const SENSE_RADIUS = 9;

const C = {
  ink: 0x070a17,
  inkSoft: 0x10152b,
  trail: 0x5ef2ff,
  player: 0xffffff,
  hunter: 0xff3d8b,
  spark: 0xffd25e,
  danger: 0xff2f5a,
  text: '#eef1ff',
  muted: '#8a93b8',
};

const hsl = (h: number, s: number, l: number) => Phaser.Display.Color.HSLToColor(h / 360, s, l).color;

export class Game extends Phaser.Scene {
  private grid = new Grid();
  private params: DayParams = dayParams(dayKey(Date.now()));
  private init_: InitResponse | null = null;
  private weights: number[] = uniformWeights();
  private phase: Phase = 'loading';

  private player = { c: 0, r: 0 };
  private dir: Dir | null = null;
  private queued: Dir | null = null;
  private trailStart = { c: 0, r: 0 };
  private stepAcc = 0;
  private lives = LIVES;
  private invuln = 0;
  private elapsed = 0;
  private started = false;
  private movers: Mover[] = [];
  private flashes: Array<{ idx: number; t: number }> = [];
  private cutBins = new Array<number>(BIN_COUNT).fill(0);
  private deathBins = new Array<number>(BIN_COUNT).fill(0);

  private cell = 10;
  private ox = 0;
  private oy = 0;

  private gBack!: Phaser.GameObjects.Graphics;
  private gMemory!: Phaser.GameObjects.Graphics;
  private gLand!: Phaser.GameObjects.Graphics;
  private gFx!: Phaser.GameObjects.Graphics;
  private gActors!: Phaser.GameObjects.Graphics;
  private gHud!: Phaser.GameObjects.Graphics;
  private titleText!: Phaser.GameObjects.Text;
  private pctText!: Phaser.GameObjects.Text;
  private hintText!: Phaser.GameObjects.Text;
  private overlay: Phaser.GameObjects.Container | null = null;

  private pointerAnchor: { x: number; y: number; t: number; moved: boolean } | null = null;

  constructor() {
    super('Game');
  }

  create() {
    this.gBack = this.add.graphics();
    this.gMemory = this.add.graphics();
    this.gLand = this.add.graphics();
    this.gFx = this.add.graphics().setBlendMode(Phaser.BlendModes.ADD);
    this.gActors = this.add.graphics().setBlendMode(Phaser.BlendModes.ADD);
    this.gHud = this.add.graphics();
    const font = 'ui-rounded, "SF Pro Rounded", system-ui, sans-serif';
    this.titleText = this.add.text(0, 0, 'CUTLINE', { fontFamily: font, fontSize: '18px', fontStyle: '800', color: C.text });
    this.pctText = this.add.text(0, 0, '0%', { fontFamily: font, fontSize: '18px', fontStyle: '800', color: C.text }).setOrigin(1, 0);
    this.hintText = this.add
      .text(0, 0, '', { fontFamily: font, fontSize: '12px', color: C.muted, align: 'center' })
      .setOrigin(0.5, 0);

    this.layout();
    this.scale.on('resize', () => {
      this.layout();
      this.redrawAll();
      if (this.overlay && this.phase === 'intro') this.showIntro();
    });

    this.bindInput();
    this.resetRun();
    this.redrawAll();
    void this.load_();
  }

  // ---------------------------------------------------------------- data

  private async load_() {
    try {
      const res = await fetch('/api/init');
      if (!res.ok) throw new Error(`init ${res.status}`);
      const data = (await res.json()) as InitResponse;
      this.init_ = data;
      this.weights = data.weights.length === BIN_COUNT ? data.weights : uniformWeights();
      this.params = dayParams(data.day);
    } catch (err) {
      console.warn('Playing offline: ', err);
    }
    this.resetRun();
    this.redrawAll();
    this.showIntro();
  }

  private async submit(won: boolean, pct: number) {
    const day = this.init_?.day ?? dayKey(Date.now());
    const body: RunRequest = {
      day,
      pct,
      won,
      seconds: this.elapsed,
      livesLeft: this.lives,
      cutBins: this.cutBins,
      deathBins: this.deathBins,
    };
    try {
      const res = await fetch('/api/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!res.ok) throw new Error(`run ${res.status}`);
      return (await res.json()) as RunResponse;
    } catch (err) {
      console.warn('Could not submit run', err);
      return null;
    }
  }

  // ---------------------------------------------------------------- setup

  private layout() {
    const w = this.scale.width;
    const h = this.scale.height;
    this.cameras.resize(w, h);
    const cell = Math.max(4, Math.floor(Math.min((w - 24) / COLS, (h - HUD_TOP - HUD_BOTTOM) / ROWS)));
    this.cell = cell;
    this.ox = Math.floor((w - cell * COLS) / 2);
    this.oy = Math.floor(HUD_TOP + (h - HUD_TOP - HUD_BOTTOM - cell * ROWS) / 2);
    this.titleText.setPosition(this.ox, 18);
    this.pctText.setPosition(this.ox + cell * COLS, 18);
    this.hintText.setPosition(w / 2, this.oy + cell * ROWS + 8);
  }

  private resetRun() {
    this.grid = new Grid();
    this.player = { c: Math.floor(COLS / 2), r: ROWS - 1 };
    this.trailStart = { ...this.player };
    this.dir = null;
    this.queued = null;
    this.lives = LIVES;
    this.invuln = 0;
    this.elapsed = 0;
    this.started = false;
    this.flashes = [];
    this.cutBins.fill(0);
    this.deathBins.fill(0);

    // Hunters start from the day's seed so everyone faces the same opening.
    const r = rng(this.params.seed);
    const spawn = (adaptive: boolean): Mover => {
      const a = r() * Math.PI * 2;
      const speed = adaptive ? this.params.hunterSpeed : this.params.hunterSpeed * 0.8;
      return {
        x: 6 + r() * (COLS - 12),
        y: 6 + r() * (ROWS - 18),
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        adaptive,
        tx: COLS / 2,
        ty: ROWS / 2,
        retarget: 0,
        tail: [],
      };
    };
    this.movers = [spawn(true)];
    for (let i = 0; i < this.params.sparks; i++) this.movers.push(spawn(false));
  }

  private bindInput() {
    const kb = this.input.keyboard;
    if (kb) {
      kb.on('keydown', (e: KeyboardEvent) => {
        const map: Record<string, Dir> = {
          ArrowUp: { dc: 0, dr: -1 },
          KeyW: { dc: 0, dr: -1 },
          ArrowDown: { dc: 0, dr: 1 },
          KeyS: { dc: 0, dr: 1 },
          ArrowLeft: { dc: -1, dr: 0 },
          KeyA: { dc: -1, dr: 0 },
          ArrowRight: { dc: 1, dr: 0 },
          KeyD: { dc: 1, dr: 0 },
        };
        const d = map[e.code];
        if (d) this.steer(d);
        else if (e.code === 'Space') this.tryStop();
        else if (e.code === 'Enter' && this.phase !== 'playing') this.startRun();
      });
    }
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      this.pointerAnchor = { x: p.x, y: p.y, t: this.time.now, moved: false };
    });
    this.input.on('pointermove', (p: Phaser.Input.Pointer) => {
      const a = this.pointerAnchor;
      if (!a || !p.isDown) return;
      const dx = p.x - a.x;
      const dy = p.y - a.y;
      const threshold = Math.max(12, this.cell * 1.2);
      if (Math.abs(dx) < threshold && Math.abs(dy) < threshold) return;
      this.steer(Math.abs(dx) > Math.abs(dy) ? { dc: Math.sign(dx), dr: 0 } : { dc: 0, dr: Math.sign(dy) });
      this.pointerAnchor = { x: p.x, y: p.y, t: a.t, moved: true };
    });
    this.input.on('pointerup', () => {
      const a = this.pointerAnchor;
      this.pointerAnchor = null;
      if (a && !a.moved && this.phase === 'playing') this.tryStop();
    });
  }

  private steer(d: Dir) {
    if (this.phase !== 'playing') return;
    this.started = true;
    this.queued = d;
  }

  private tryStop() {
    if (this.phase !== 'playing') return;
    if (this.grid.get(this.player.c, this.player.r) === LAND) {
      this.dir = null;
      this.queued = null;
    }
  }

  private startRun() {
    this.overlay?.destroy();
    this.overlay = null;
    this.resetRun();
    this.phase = 'playing';
    this.hintText.setText('Swipe to cut · tap to stop on land');
    this.redrawAll();
  }

  // ---------------------------------------------------------------- loop

  override update(_t: number, deltaMs: number) {
    const dt = Math.min(0.05, deltaMs / 1000);
    if (this.phase === 'playing') {
      if (this.started) this.elapsed += dt;
      this.invuln = Math.max(0, this.invuln - dt);
      this.stepAcc += dt;
      while (this.stepAcc >= STEP_SECONDS && this.phase === 'playing') {
        this.stepAcc -= STEP_SECONDS;
        this.stepPlayer();
      }
      if (this.phase === 'playing') this.moveHunters(dt);
    } else if (this.phase !== 'loading') {
      this.moveHunters(dt * 0.35);
    }
    this.flashes = this.flashes.filter((f) => (f.t -= dt) > 0);
    this.drawFx();
    this.drawActors();
  }

  private stepPlayer() {
    const onLand = this.grid.get(this.player.c, this.player.r) === LAND;
    if (this.queued) {
      const q = this.queued;
      const reversing = this.dir && q.dc === -this.dir.dc && q.dr === -this.dir.dr;
      // Turning back into your own line would cut yourself, so it is ignored off land.
      if (onLand || !reversing) this.dir = q;
      this.queued = null;
    }
    const d = this.dir;
    if (!d) return;
    const nc = this.player.c + d.dc;
    const nr = this.player.r + d.dr;
    if (!this.grid.inBounds(nc, nr)) {
      this.dir = null;
      return;
    }
    const next = this.grid.get(nc, nr);
    if (next === TRAIL) {
      this.caught(this.player.c, this.player.r);
      return;
    }
    if (onLand && next === EMPTY) this.trailStart = { ...this.player };
    this.player = { c: nc, r: nr };
    if (next === EMPTY) {
      this.grid.set(nc, nr, TRAIL);
      this.drawTrailCell(nc, nr);
    } else if (!onLand && next === LAND) {
      this.closeCut();
    }
  }

  private closeCut() {
    for (let i = 0; i < this.grid.cells.length; i++) {
      if (this.grid.cells[i] === TRAIL) {
        const c = i % COLS;
        const bin = binOf(c, (i - c) / COLS);
        this.cutBins[bin] = (this.cutBins[bin] ?? 0) + 1;
      }
    }
    const claimed = this.grid.closeTrail(this.movers.map((m) => ({ c: Math.floor(m.x), r: Math.floor(m.y) })));
    for (const idx of claimed) this.flashes.push({ idx, t: 0.45 + Math.random() * 0.25 });
    this.dir = null;
    this.redrawLand();
    const pct = this.grid.claimedPct();
    if (claimed.length > 40) this.cameras.main.shake(90, 0.004);
    if (pct >= WIN_PCT) void this.finish(true);
  }

  private caught(c: number, r: number) {
    if (this.invuln > 0) return;
    const bin = binOf(c, r);
    this.deathBins[bin] = (this.deathBins[bin] ?? 0) + 1;
    this.lives -= 1;
    this.cameras.main.shake(220, 0.012);
    this.cameras.main.flash(180, 255, 47, 90);
    this.grid.clearTrail();
    this.player = { ...this.trailStart };
    this.dir = null;
    this.queued = null;
    this.invuln = 1.2;
    this.redrawLand();
    if (this.lives <= 0) void this.finish(false);
  }

  private moveHunters(dt: number) {
    const g = this.grid;
    const blocked = (x: number, y: number) => {
      const v = g.get(Math.floor(x), Math.floor(y));
      return v === LAND;
    };
    const trailCells: Array<{ c: number; r: number }> = [];
    if (this.phase === 'playing') {
      for (let i = 0; i < g.cells.length; i++) if (g.cells[i] === TRAIL) trailCells.push({ c: i % COLS, r: Math.floor(i / COLS) });
    }

    for (const m of this.movers) {
      if (m.adaptive) this.steerHunter(m, dt, trailCells);
      const nx = m.x + m.vx * dt;
      if (blocked(nx, m.y)) m.vx = -m.vx;
      else m.x = nx;
      const ny = m.y + m.vy * dt;
      if (blocked(m.x, ny)) m.vy = -m.vy;
      else m.y = ny;

      m.tail.unshift({ x: m.x, y: m.y });
      if (m.tail.length > 14) m.tail.pop();

      if (this.phase !== 'playing') continue;
      const hc = Math.floor(m.x);
      const hr = Math.floor(m.y);
      const offLand = g.get(this.player.c, this.player.r) !== LAND;
      const near = Math.hypot(m.x - (this.player.c + 0.5), m.y - (this.player.r + 0.5)) < 0.9;
      if (g.get(hc, hr) === TRAIL || (offLand && near)) {
        this.caught(this.player.c, this.player.r);
        return;
      }
    }
  }

  /**
   * The adaptive hunter: it chases a fresh line when it can sense one, and
   * otherwise patrols the bins the community taught it to watch.
   */
  private steerHunter(m: Mover, dt: number, trail: Array<{ c: number; r: number }>) {
    let tx = m.tx;
    let ty = m.ty;
    let best = Infinity;
    for (const t of trail) {
      const d = Math.hypot(t.c + 0.5 - m.x, t.r + 0.5 - m.y);
      if (d < best && d < SENSE_RADIUS) {
        best = d;
        tx = t.c + 0.5;
        ty = t.r + 0.5;
      }
    }
    if (best === Infinity) {
      m.retarget -= dt;
      if (m.retarget <= 0) {
        this.pickPatrol(m);
        m.retarget = 1.4;
      }
      tx = m.tx;
      ty = m.ty;
    }
    const speed = Math.hypot(m.vx, m.vy);
    const cur = Math.atan2(m.vy, m.vx);
    const want = Math.atan2(ty - m.y, tx - m.x);
    let diff = want - cur;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    const turn = Math.max(-2.4 * dt, Math.min(2.4 * dt, diff));
    m.vx = Math.cos(cur + turn) * speed;
    m.vy = Math.sin(cur + turn) * speed;
  }

  private pickPatrol(m: Mover) {
    const open: number[] = [];
    const scores: number[] = [];
    let total = 0;
    for (let b = 0; b < BIN_COUNT; b++) {
      const bc = (b % BIN_COLS) * BIN;
      const br = Math.floor(b / BIN_COLS) * BIN;
      let has = false;
      for (let r = br; r < br + BIN && !has; r++) for (let c = bc; c < bc + BIN; c++) if (this.grid.get(c, r) === EMPTY) has = true;
      if (!has) continue;
      const w = this.weights[b] ?? 0.5;
      const s = w * w;
      open.push(b);
      scores.push(s);
      total += s;
    }
    if (!open.length) return;
    let pick = Math.random() * total;
    let chosen = open[0] ?? 0;
    for (let i = 0; i < open.length; i++) {
      pick -= scores[i] ?? 0;
      if (pick <= 0) {
        chosen = open[i] ?? chosen;
        break;
      }
    }
    m.tx = (chosen % BIN_COLS) * BIN + BIN / 2;
    m.ty = Math.floor(chosen / BIN_COLS) * BIN + BIN / 2;
  }

  // ---------------------------------------------------------------- end

  private async finish(won: boolean) {
    if (this.phase !== 'playing') return;
    this.phase = 'over';
    const pct = this.grid.claimedPct();
    if (won) this.cameras.main.flash(300, 255, 255, 255);
    const local = score(pct, won, this.elapsed, this.lives);
    this.showResult(won, pct, local, null);
    const res = await this.submit(won, pct);
    if (res) this.showResult(won, pct, res.score, res);
  }

  // ---------------------------------------------------------------- drawing

  private redrawAll() {
    this.drawBack();
    this.drawMemory();
    this.redrawLand();
    this.drawHud();
  }

  private drawBack() {
    const g = this.gBack;
    const w = this.scale.width;
    const h = this.scale.height;
    g.clear();
    g.fillStyle(C.ink, 1).fillRect(0, 0, w, h);
    // Soft vignette rings behind the board.
    const cx = this.ox + (this.cell * COLS) / 2;
    const cy = this.oy + (this.cell * ROWS) / 2;
    for (let i = 8; i > 0; i--) {
      g.fillStyle(hsl(this.params.hue, 0.5, 0.08 + i * 0.006), 0.18).fillCircle(cx, cy, Math.max(w, h) * (0.12 * i));
    }
    g.fillStyle(C.inkSoft, 1).fillRect(this.ox, this.oy, this.cell * COLS, this.cell * ROWS);
  }

  /** The hunter's memory: open ground glows where the community taught it to watch. */
  private drawMemory() {
    const g = this.gMemory;
    g.clear();
    const s = this.cell * BIN;
    for (let b = 0; b < BIN_COUNT; b++) {
      const w = this.weights[b] ?? 0.5;
      const a = Math.max(0, (w - 0.3) * 0.32);
      if (a <= 0.01) continue;
      const bc = b % BIN_COLS;
      const br = Math.floor(b / BIN_COLS);
      g.fillStyle(C.hunter, a).fillRect(this.ox + bc * s, this.oy + br * s, s, s);
    }
    // Faint grid so the board reads as a field to cut.
    g.lineStyle(1, 0xffffff, 0.035);
    for (let c = 0; c <= BIN_COLS; c++) g.lineBetween(this.ox + c * s, this.oy, this.ox + c * s, this.oy + ROWS * this.cell);
    for (let r = 0; r <= BIN_ROWS; r++) g.lineBetween(this.ox, this.oy + r * s, this.ox + COLS * this.cell, this.oy + r * s);
  }

  private redrawLand() {
    const g = this.gLand;
    const cs = this.cell;
    g.clear();
    const base = hsl(this.params.hue, 0.45, 0.78);
    const shade = hsl(this.params.hue, 0.4, 0.68);
    for (let r = 0; r < ROWS; r++) {
      let c = 0;
      while (c < COLS) {
        if (this.grid.get(c, r) !== LAND) {
          c++;
          continue;
        }
        const start = c;
        while (c < COLS && this.grid.get(c, r) === LAND) c++;
        g.fillStyle((r + start) % 2 === 0 ? base : shade, 1).fillRect(this.ox + start * cs, this.oy + r * cs, (c - start) * cs, cs);
      }
    }
    // Ink hatching on land: a paper-cut look.
    g.lineStyle(1, hsl(this.params.hue, 0.5, 0.55), 0.35);
    for (let r = 0; r < ROWS; r += 2) {
      for (let c = (r / 2) % 2; c < COLS; c += 2) {
        if (this.grid.get(c, r) === LAND) {
          const x = this.ox + c * cs;
          const y = this.oy + r * cs;
          g.lineBetween(x + cs * 0.2, y + cs * 0.8, x + cs * 0.8, y + cs * 0.2);
        }
      }
    }
    for (let i = 0; i < this.grid.cells.length; i++) {
      if (this.grid.cells[i] === TRAIL) this.drawTrailCell(i % COLS, Math.floor(i / COLS));
    }
    this.drawHud();
  }

  private drawTrailCell(c: number, r: number) {
    const cs = this.cell;
    this.gLand.fillStyle(C.trail, 0.22).fillRect(this.ox + c * cs - 1, this.oy + r * cs - 1, cs + 2, cs + 2);
    this.gLand.fillStyle(C.trail, 1).fillRect(this.ox + c * cs + cs * 0.3, this.oy + r * cs + cs * 0.3, cs * 0.4, cs * 0.4);
  }

  private drawFx() {
    const g = this.gFx;
    const cs = this.cell;
    g.clear();
    for (const f of this.flashes) {
      const c = f.idx % COLS;
      const r = Math.floor(f.idx / COLS);
      g.fillStyle(0xffffff, Math.min(0.85, f.t * 1.6)).fillRect(this.ox + c * cs, this.oy + r * cs, cs, cs);
    }
  }

  private drawActors() {
    const g = this.gActors;
    const cs = this.cell;
    g.clear();
    for (const m of this.movers) {
      const col = m.adaptive ? C.hunter : C.spark;
      m.tail.forEach((p, i) => {
        const a = (1 - i / m.tail.length) * 0.35;
        g.fillStyle(col, a).fillCircle(this.ox + p.x * cs, this.oy + p.y * cs, cs * (m.adaptive ? 0.7 : 0.45) * (1 - i / 20));
      });
      const x = this.ox + m.x * cs;
      const y = this.oy + m.y * cs;
      const pulse = 1 + Math.sin(this.time.now / 140) * 0.12;
      g.fillStyle(col, 0.18).fillCircle(x, y, cs * (m.adaptive ? 2.1 : 1.3) * pulse);
      g.fillStyle(col, 0.45).fillCircle(x, y, cs * (m.adaptive ? 1.1 : 0.7));
      g.fillStyle(0xffffff, 0.95).fillCircle(x, y, cs * (m.adaptive ? 0.45 : 0.3));
    }
    if (this.phase === 'playing' || this.phase === 'intro') {
      const px = this.ox + (this.player.c + 0.5) * cs;
      const py = this.oy + (this.player.r + 0.5) * cs;
      const blink = this.invuln > 0 && Math.floor(this.time.now / 90) % 2 === 0;
      if (!blink) {
        g.fillStyle(C.trail, 0.3).fillCircle(px, py, cs * 1.4);
        g.fillStyle(C.player, 1).fillTriangle(px, py - cs * 0.75, px + cs * 0.6, py, px, py + cs * 0.75);
        g.fillTriangle(px, py - cs * 0.75, px - cs * 0.6, py, px, py + cs * 0.75);
      }
    }
  }

  private drawHud() {
    if (!this.gHud) return;
    const g = this.gHud;
    g.clear();
    const pct = this.grid.claimedPct();
    const left = this.ox;
    const width = this.cell * COLS;
    const y = 46;
    g.fillStyle(0xffffff, 0.08).fillRoundedRect(left, y, width, 6, 3);
    g.fillStyle(C.trail, 1).fillRoundedRect(left, y, Math.max(6, (width * Math.min(pct, 100)) / 100), 6, 3);
    const goalX = left + (width * WIN_PCT) / 100;
    g.fillStyle(0xffffff, 0.9).fillRect(goalX - 1, y - 4, 2, 14);
    for (let i = 0; i < LIVES; i++) {
      g.fillStyle(i < this.lives ? C.hunter : 0xffffff, i < this.lives ? 1 : 0.15).fillCircle(left + width / 2 - 14 + i * 14, 28, 4.5);
    }
    const n = this.init_ ? this.init_.dayNumber : dayNumber(dayKey(Date.now()));
    this.titleText.setText(`CUTLINE #${n}`);
    this.pctText.setText(`${Math.floor(pct)}% / ${WIN_PCT}%`);
  }

  // ---------------------------------------------------------------- overlays

  private card(lines: Array<{ text: string; size: number; color?: string; weight?: string }>, button: string | null, onPress: () => void) {
    this.overlay?.destroy();
    const w = Math.min(this.scale.width - 32, 360);
    const font = 'ui-rounded, "SF Pro Rounded", system-ui, sans-serif';
    const items: Phaser.GameObjects.GameObject[] = [];
    let y = 22;
    const texts = lines.map((l) => {
      const t = this.add
        .text(0, y, l.text, {
          fontFamily: font,
          fontSize: `${l.size}px`,
          fontStyle: l.weight ?? '400',
          color: l.color ?? C.text,
          align: 'center',
          wordWrap: { width: w - 40 },
          lineSpacing: 3,
        })
        .setOrigin(0.5, 0);
      y += t.height + 10;
      return t;
    });
    let btn: Phaser.GameObjects.Container | null = null;
    if (button) {
      y += 6;
      const bg = this.add.graphics();
      bg.fillStyle(C.trail, 1).fillRoundedRect(-110, 0, 220, 46, 23);
      const label = this.add
        .text(0, 23, button, { fontFamily: font, fontSize: '17px', fontStyle: '800', color: '#05101a' })
        .setOrigin(0.5);
      btn = this.add.container(0, y, [bg, label]);
      btn.setSize(220, 46);
      btn.setInteractive(new Phaser.Geom.Rectangle(-110, 0, 220, 46), Phaser.Geom.Rectangle.Contains);
      btn.on('pointerup', onPress);
      y += 46 + 18;
    }
    const h = y;
    const panel = this.add.graphics();
    panel.fillStyle(0x000000, 0.55).fillRect(-this.scale.width, -this.scale.height, this.scale.width * 3, this.scale.height * 3);
    panel.fillStyle(0x0d1226, 0.96).fillRoundedRect(-w / 2, 0, w, h, 18);
    panel.lineStyle(1.5, C.trail, 0.5).strokeRoundedRect(-w / 2, 0, w, h, 18);
    items.push(panel, ...texts);
    if (btn) items.push(btn);
    this.overlay = this.add.container(this.scale.width / 2, Math.max(16, (this.scale.height - h) / 2), items);
    this.overlay.setDepth(10);
  }

  private showIntro() {
    this.phase = 'intro';
    const d = this.init_;
    const attempts = d?.me.attemptsToday ?? 0;
    const left = Math.max(0, RANKED_ATTEMPTS - attempts);
    const lines: Array<{ text: string; size: number; color?: string; weight?: string }> = [
      { text: `CUTLINE #${d?.dayNumber ?? dayNumber(dayKey(Date.now()))}`, size: 26, weight: '900' },
      {
        text: d?.recap
          ? `Overnight, the hunter studied you.\n${d.recap}`
          : 'The hunter has not studied this community yet. Today’s play teaches it.',
        size: 14,
        color: '#ffb3cf',
      },
      { text: `Claim ${WIN_PCT}% of the board. Swipe to cut across open ground; reach land again to claim the side the hunter is not in. If it touches your line, you lose a life.`, size: 13, color: C.muted },
      {
        text: d
          ? `${left} ranked ${left === 1 ? 'try' : 'tries'} left today · streak ${d.me.streak} · ${d.community.players} played today`
          : 'Offline practice',
        size: 12,
        color: C.muted,
      },
    ];
    this.card(lines, left > 0 || !d ? 'Start cutting' : 'Practice run', () => this.startRun());
  }

  private showResult(won: boolean, pct: number, finalScore: number, res: RunResponse | null) {
    const lines: Array<{ text: string; size: number; color?: string; weight?: string }> = [
      { text: won ? 'Board claimed' : 'Caught', size: 26, weight: '900', color: won ? '#5ef2ff' : '#ff6b92' },
      { text: `${Math.floor(pct)}% claimed · ${Math.floor(this.elapsed)}s · score ${finalScore.toLocaleString()}`, size: 15, weight: '700' },
    ];
    if (res) {
      if (res.ranked) {
        lines.push({
          text: `Rank #${res.rank ?? '?'} today · streak ${res.streak} · tries ${res.attemptsToday}/${RANKED_ATTEMPTS}`,
          size: 13,
          color: C.muted,
        });
      } else {
        lines.push({ text: 'Practice run: not ranked, and the hunter did not learn from it.', size: 13, color: C.muted });
      }
      lines.push({
        text: `Community today: ${res.community.players} players, ${Math.round(res.community.avgPct)}% claimed on average.`,
        size: 13,
        color: C.muted,
      });
      if (res.leaderboard.length) lines.push({ text: leaderboardText(res.leaderboard), size: 12, color: C.text });
      lines.push({ text: 'Your cuts and where you were caught are now part of what the hunter studies tonight.', size: 12, color: '#ffb3cf' });
    } else {
      lines.push({ text: 'Saving your run…', size: 12, color: C.muted });
    }
    this.card(lines, 'Go again', () => this.startRun());
  }
}

const leaderboardText = (rows: LeaderRow[]) =>
  rows
    .slice(0, 5)
    .map((r, i) => `${i + 1}. u/${r.user}  ${Math.round(r.score).toLocaleString()}`)
    .join('\n');

