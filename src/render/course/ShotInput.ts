import Phaser from 'phaser';
import { STEP_HEIGHT, type Tuning } from '../../content/tuning';
import { groundAt, type ShotCommand } from '../../sim/ball';
import { canShoot, canUseAbility, previewShot, takeShot, type TickInput, type Preview } from '../../sim/play';
import { SPIN_LEVELS, chargeMeter, dragShot, spinValue } from '../../input/aim';
import { getTuning } from '../shared';
import { project } from '../iso';
import type { CourseScene } from '../CourseScene';
import { OVERLAY_DEPTH, GUIDE, GUIDE_AIR, BAD, GUIDE_WARN, DEBUG_ZONE } from './palette';
import { settings } from './courseSetup';

/** Keyboard aiming (owner, 2026-11-14: every mechanic works from the keyboard alone). Degrees per second. */
const AIM_TURN = 90;
const AIM_TURN_FINE = 20;
/** Planned power change per second while Up or Down is held. */
const PLAN_RATE = 0.6;

/**
 * The two-phase shot (owner, 2026-11-14):
 * - plan:   waiting; press the left button to start pulling.
 * - pull:   pulling back like a slingshot sets the direction and a planned power; the guide previews it.
 * - set:    plan locked; hold the left button to charge.
 * - charge: the meter sweeps up, down, up, down; release to shoot. If it runs out, the ball launches at low power.
 * - flight: the ball is moving.
 * Quick-shot mode (P, testing only) fires straight from the pull.
 */
type Phase = 'plan' | 'pull' | 'set' | 'charge' | 'flight';

/**
 * The player's shot: the keys and mouse that plan, charge and take it, the
 * steering keys in flight, and the aim guide. `fire` is the one way a shot
 * reaches the simulation, for the player and for `ReplayDriver` alike.
 */
export class ShotInput {
  private readonly scene: CourseScene;
  phase: Phase = 'plan';
  private boostQueued = false;
  private abilityQueued = false;
  chargeStart = 0;
  private dragFrom = { x: 0, y: 0 };
  aim = 0;
  power = 0;
  /** Power chosen while planning. A preview only: the meter alone sets the real power. */
  planPower = 0;
  private guide!: Phaser.GameObjects.Graphics;

  constructor(scene: CourseScene) {
    this.scene = scene;
  }

  create(): void {
    this.guide = this.scene.add.graphics().setDepth(OVERLAY_DEPTH - 1);
  }

  /** Forget a boost or ability key pressed but not yet used. */
  clearQueuedKeys(): void {
    this.boostQueued = false;
    this.abilityQueued = false;
  }

  /** The keys and mouse buttons that plan and take a shot. */
  setup(): void {
    const kb = this.scene.input.keyboard!;
    const onKey = (key: string, fn: () => void) => kb.on(`keydown-${key}`, fn);
    onKey('T', () => {
      settings.type = settings.type === 'ground' ? 'lofted' : 'ground';
      this.scene.hud.drawShotHud();
    });
    const spin = (which: 'top' | 'side', d: number) => () => {
      settings[which] = Phaser.Math.Clamp(settings[which] + d, -SPIN_LEVELS, SPIN_LEVELS);
      this.scene.hud.drawShotHud();
    };
    onKey('X', spin('top', 1));
    onKey('Z', spin('top', -1));
    onKey('E', spin('side', 1));
    onKey('Q', spin('side', -1));
    onKey('P', () => {
      settings.quickShot = !settings.quickShot;
      this.cancelCharge();
      this.scene.hud.drawShotHud();
    });
    // Space: bounce boost in flight; while aiming, hold to charge and release to shoot (keyboard play).
    onKey('SPACE', () => {
      if (this.phase === 'flight') {
        this.boostQueued = true;
        return;
      }
      if (!this.scene.course || !canShoot(this.scene.play) || this.phase === 'charge' || this.phase === 'pull' || settings.quickShot) return;
      if (this.planPower <= 0) this.planPower = 0.5;
      this.phase = 'charge';
      this.chargeStart = this.scene.time.now;
      this.power = 0;
      this.scene.hud.drawShotHud();
    });
    kb.on('keyup-SPACE', () => {
      if (this.phase === 'charge' && canShoot(this.scene.play) && !this.scene.input.activePointer.leftButtonDown()) this.shoot(this.power);
    });
    onKey('F', () => {
      if (canUseAbility(this.scene.play)) this.abilityQueued = true;
    });
    onKey('ESC', () => {
      // On the practice green, Esc while planning goes back to town (sheet section 2.3).
      if (this.scene.practiceMode && (this.phase === 'plan' || this.scene.play.status !== 'playing')) this.scene.backToTown();
      else this.cancelCharge();
    });

    this.scene.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      if (!this.scene.course || !canShoot(this.scene.play)) return;
      if (p.rightButtonDown() && this.phase !== 'plan' && this.phase !== 'flight') {
        this.cancelCharge();
        return;
      }
      if (!p.leftButtonDown()) return;
      if (this.phase === 'plan') {
        this.phase = 'pull';
        this.dragFrom = { x: p.x, y: p.y };
        this.planPower = 0;
      } else if (this.phase === 'set') {
        this.phase = 'charge';
        this.chargeStart = this.scene.time.now;
        this.power = 0;
      }
      this.scene.hud.drawShotHud();
    });
    this.scene.input.on('pointerup', (p: Phaser.Input.Pointer) => {
      if (!p.leftButtonReleased() || !canShoot(this.scene.play)) return;
      if (this.phase === 'charge') this.shoot(this.power);
      else if (this.phase === 'pull') {
        if (this.planPower < 0.02) this.cancelCharge(); // a click, not a pull
        else if (settings.quickShot) this.shoot(this.planPower);
        else this.phase = 'set';
      }
      if (this.phase !== 'flight') this.scene.hud.drawShotHud();
    });
  }

  /** Right-click or Esc: drop the plan and start again. */
  private cancelCharge(): void {
    if (this.phase !== 'flight') this.phase = 'plan';
    this.power = 0;
    this.planPower = 0;
    this.scene.hud.drawShotHud();
  }

  /**
   * A release in the top `perfectWindow` of the bar. Quick-shot mode (testing
   * only) uses the same rule on the pull.
   */
  isPerfect(power: number): boolean {
    return power >= 1 - getTuning().perfectWindow;
  }

  private command(power: number) {
    return {
      angle: this.aim,
      power,
      type: settings.type,
      topSpin: spinValue(settings.top),
      sideSpin: spinValue(settings.side),
      perfect: this.isPerfect(power),
    };
  }

  private shoot(power: number): void {
    if (!canShoot(this.scene.play) || this.scene.replay.watching) return;
    this.power = power;
    this.fire(this.command(power));
  }

  fire(cmd: ShotCommand): void {
    this.power = cmd.power;
    const shot = takeShot(this.scene.play, cmd);
    this.scene.world.prevBall = { ...shot.ball };
    this.clearQueuedKeys();
    this.phase = 'flight';
    this.scene.hud.messageQueue = [];
    if (shot.cmd.perfect) this.scene.hud.showMessage('PERFECT!', 0xf8e048);
    this.guide.clear();
    this.scene.hud.drawShotHud();
  }

  /** One frame of the plan: the meter, the pull, or the aiming keys. */
  updateAim(t: Tuning, dt: number): void {
    const pointer = this.scene.input.activePointer;
    const ballH = this.scene.play.ball.z / STEP_HEIGHT;
    const k = this.scene.keys;

    if (this.phase === 'charge') {
      const m = chargeMeter((this.scene.time.now - this.chargeStart) / 1000, t.meterPeriod, t.meterCycles);
      if (m.expired) {
        // Held too long: the meter ran out, so the ball goes anyway, weakly.
        this.shoot(t.autoLaunchPower);
        this.scene.hud.showMessage('TOO SLOW!', 0xa0a8c0);
      } else this.power = m.power;
    } else if (this.phase === 'pull') {
      const zoom = this.scene.cameras.main.zoom;
      const d = dragShot(
        { x: this.dragFrom.x / zoom, y: this.dragFrom.y / zoom },
        { x: pointer.x / zoom, y: pointer.y / zoom },
        ballH,
        t.dragFullPx,
      );
      if (d.power > 0) this.aim = d.angle;
      this.planPower = d.power;
    } else if ((this.phase === 'plan' || this.phase === 'set') && canShoot(this.scene.play) && !this.scene.replay.watching) {
      // Keyboard aiming: Left/Right (A/D) turn the aim, Up/Down (W/S) set the planned power.
      const turn = (k.right.isDown || k.d.isDown ? 1 : 0) - (k.left.isDown || k.a.isDown ? 1 : 0);
      const pw = (k.up.isDown || k.w.isDown ? 1 : 0) - (k.down.isDown || k.s.isDown ? 1 : 0);
      if (turn || pw) {
        if (this.planPower <= 0) this.planPower = 0.5;
        this.phase = 'set';
        this.aim += (turn * (k.shift.isDown ? AIM_TURN_FINE : AIM_TURN) * Math.PI * dt) / 180;
        this.planPower = Phaser.Math.Clamp(this.planPower + pw * PLAN_RATE * dt, t.minPower, 1);
        this.scene.hud.drawShotHud();
      }
    }

  }

  /** What the player asks of the next step: boost, ability and steering. */
  takeInput(): TickInput {
    const k = this.scene.keys;
    // Tornado and Gyre steer with Left/Right; Drift moves in screen directions with the arrows or W A S D (round 2b).
    const lr = (k.right.isDown || k.d.isDown ? 1 : 0) - (k.left.isDown || k.a.isDown ? 1 : 0);
    const ud = (k.down.isDown || k.s.isDown ? 1 : 0) - (k.up.isDown || k.w.isDown ? 1 : 0);
    const steer = this.scene.play.tornado || this.scene.play.steering?.kind === 'gyre' ? lr : 0;
    const drift = this.scene.play.steering?.kind === 'drift' && (lr || ud) ? { x: lr, y: ud } : undefined;
    const input = { ...(this.boostQueued && { boost: true }), ...(this.abilityQueued && { ability: true }), ...(steer && { steer }), ...(drift && { move: drift }) };
    this.clearQueuedKeys();
    return input;
  }

  knockedWhileAiming(): void {
    this.phase = 'flight';
    this.power = 0;
    this.planPower = 0;
    this.guide.clear();
    this.scene.hud.drawShotHud();
  }

  /** The aim guide for the player's plan (null: nothing planned yet). */
  planPreview(): Preview | null {
    if (this.phase === 'plan' || this.planPower <= 0) return null;
    return previewShot(this.scene.play, this.command(Math.max(getTuning().minPower, this.planPower)));
  }

  /** Back to the start of the shot: no plan, no guide. */
  newPlan(): void {
    this.phase = 'plan';
    this.power = 0;
    this.planPower = 0;
    this.guide.clear();
  }

  /**
   * The aim guide: dots every few steps; yellow in the air, white on the
   * ground, orange where it passes through a sentinel's inner radius. It stops
   * at a stationary Snatchwing (marked with an X); drifting Snatchwings show their lane.
   */
  drawGuide(preview: Preview | null): void {
    const g = this.guide;
    g.clear();
    if (!preview) return;
    const points = preview.points;
    const zones = this.scene.play.enemies
      .filter((e) => !e.defeated && !e.body && e.def.triggers.passBy !== 'none' && e.stats.get('innerRadius') > 0)
      .map((e) => ({ x: e.x, y: e.y, r: e.stats.get('innerRadius'), ground: e.def.passByGroundOnly }));
    for (let i = 4; i < points.length; i += 4) {
      const p = points[i]!;
      const ground = groundAt(this.scene.course!, p.x, p.y);
      const air = !ground || p.z > ground.h + 0.02;
      const warn = zones.some((z) => Math.hypot(p.x - z.x, p.y - z.y) < z.r && (!z.ground || !air));
      const s = project(p.x, p.y, p.z / STEP_HEIGHT);
      const fade = 1 - (i / points.length) * 0.6;
      g.fillStyle(warn ? GUIDE_WARN : air ? GUIDE_AIR : GUIDE, fade);
      g.fillRect(Math.round(s.x) - 1, Math.round(s.y) - 2, 2, 2);
    }
    if (preview.snatcher && points.length) {
      const p = points[points.length - 1]!;
      const s = project(p.x, p.y, p.z / STEP_HEIGHT);
      g.lineStyle(1, BAD, 1);
      g.lineBetween(s.x - 3, s.y - 5, s.x + 3, s.y + 1);
      g.lineBetween(s.x + 3, s.y - 5, s.x - 3, s.y + 1);
    }
    for (const c of this.scene.play.snatchers) {
      if (!c.path) continue;
      g.lineStyle(1, DEBUG_ZONE, 0.35);
      const pts = c.path.pts.map((q) => project(q.x, q.y, (groundAt(this.scene.course!, q.x, q.y)?.h ?? 0) / STEP_HEIGHT));
      for (let i = 1; i < pts.length; i++) g.lineBetween(pts[i - 1]!.x, pts[i - 1]!.y, pts[i]!.x, pts[i]!.y);
    }
  }
}
