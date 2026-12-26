import Phaser from 'phaser';
import { STEP_HEIGHT } from '../../content/tuning';
import { DT, groundAt, type ShotEvent } from '../../sim/ball';
import { type PlayEvent, coilSegmentLength, coilSegmentStart, coilRectOf, type CoilLine } from '../../sim/play';
import { DIR_ANIMS, ENEMY_ANIMS } from '../../content/enemyAnims';
import { biterOf, EnemyAnimator, screenFacing } from '../enemyAnim';
import { OBJECTS } from '../../content/objects';
import { ABILITIES } from '../../content/abilities';
import { GEAR } from '../../content/gear';
import { ACORNS, FOODS } from '../../content/consumables';
import { shared } from '../shared';
import { project } from '../iso';
import { frameIndex } from '../manifest';
import { pixelText } from '../pixelText';
import { VIEW_WIDTH } from '../config';
import type { CourseScene } from '../CourseScene';
import { HUD_DEPTH, OVERLAY_DEPTH, UI_TEXT, UI_DIM, UI_BG, STAR_FILL, GOOD, WHEEL_FILLED, WHEEL_EMPTY, PUFF_RING, FUSE_RING, BAD, GUIDE_WARN } from './palette';

/** Owner, 2026-11-26: how long the character stays curled up after a hit that does not move it, in ms. */
const CURL_MS = 600;

/**
 * Turns what the simulation reports (its events) into messages, one-off
 * effects, camera shakes and the start of enemy animations. The simulation has
 * already decided everything by then; nothing here changes the game.
 */
export class EventFx {
  private readonly scene: CourseScene;
  private spikeMarksShown = 0;
  // Success wheels (owner, 2026-11-17): the simulation has already decided; this only shows the spin.
  private wheels: { c: Phaser.GameObjects.Container; hand: Phaser.GameObjects.Graphics; from: number; to: number; start: number; done: boolean; success: boolean; label: Phaser.GameObjects.Container }[] = [];

  constructor(scene: CourseScene) {
    this.scene = scene;
  }

  reset(): void {
    this.spikeMarksShown = 0;
  }

  /** A minion vanishing when its boss falls. */
  private puff(uid: string): void {
    const e = this.scene.play.enemies.find((x) => x.uid === uid);
    if (e) this.scene.world.puffAt(e.x, e.y, e.z);
  }

  /** A splash where something entered or skipped off water. */
  private splash(x: number, y: number): void {
    const g = groundAt(this.scene.course!, x, y);
    const p = project(x, y, (g?.h ?? 0) / STEP_HEIGHT);
    const img = this.scene.world.makeSprite('splash', '0').setPosition(p.x, p.y).setDepth(this.scene.world.standingDepth(x, y) + 0.3);
    const entry = shared.manifest.sprites['splash']!;
    for (let f = 1; f < 4; f++) this.scene.time.delayedCall(f * 90, () => img.setFrame(frameIndex(entry, String(f))));
    this.scene.time.delayedCall(360, () => img.destroy());
  }

  /** Round 4: a spike flying along its line. */
  private flySpike(line: CoilLine): void {
    const c = this.scene.play.course;
    const z = (x: number, y: number) => (groundAt(c, Math.min(c.width - 0.01, Math.max(0.01, x)), Math.min(c.height - 0.01, Math.max(0.01, y)))?.h ?? 0) / STEP_HEIGHT;
    const a = project(line.x0, line.y0, z(line.x0, line.y0));
    const b = project(line.x1, line.y1, z(line.x1, line.y1));
    const img = this.scene.world.makeSprite('centipede-quill');
    img.setPosition(a.x, a.y - 8).setRotation(Math.atan2(b.y - a.y, b.x - a.x)).setDepth(OVERLAY_DEPTH - 25);
    this.scene.tweens.add({ targets: img, x: b.x, y: b.y - 8, duration: 380, onComplete: () => img.destroy() });
  }

  /** Round 4: shell plates fall off these segments. */
  private dropPlates(uid: string, segments: readonly number[]): void {
    const e = this.scene.play.enemies.find((x) => x.uid === uid);
    if (!e?.coil) return;
    const c = this.scene.play.course;
    const len = coilSegmentLength(c, e.coil);
    for (const k of segments) {
      const ctr = this.scene.world.coilCentre(coilRectOf(c, e.coil), coilSegmentStart(c, e.coil, k) + len / 2, 1);
      const p = project(ctr.x, ctr.y, 0);
      const img = this.scene.world.makeSprite('centipede-plate');
      img.setPosition(p.x, p.y - 18).setDepth(OVERLAY_DEPTH - 26);
      this.scene.tweens.add({ targets: img, y: p.y + 6, alpha: 0, angle: 90, duration: 900, onComplete: () => img.destroy() });
    }
  }

  private enemyAnimByUid(uid: string): EnemyAnimator | undefined {
    const e = this.scene.play.enemies.find((x) => x.uid === uid);
    return e ? this.scene.world.enemyAnimFor(e) : undefined;
  }

  /**
   * The ball was knocked while resting. If an animated enemy touching it was not
   * already biting (a slow frame skipped the moment to start), bite now, on the
   * contact frame.
   */
  private lateBite(): void {
    const b = this.scene.play.shot?.ball ?? this.scene.play.ball;
    for (const e of this.scene.play.enemies) {
      if (e.defeated || e.def.shape.kind !== 'round') continue;
      const a = this.scene.world.enemyAnimFor(e);
      // A launch attack (the Pouncehopper) follows its launch, never a bite.
      if (!a || !a.attacks || a.anim === 'attack' || a.spec('attack').launch || a.spec('attack').releaseFrameIndex !== undefined) continue;
      if (Math.hypot(b.x - e.x, b.y - e.y) < this.scene.play.tuning.ballRadius + e.def.shape.r + 0.05) a.bite(this.scene.world.simMs());
    }
  }

  /** A damaged enemy that survived plays its hurt strip (the red recoil). */
  private hurtAnim(uid: string): void {
    const e = this.scene.play.enemies.find((x) => x.uid === uid);
    if (e && !e.defeated) (this.scene.world.enemyAnimFor(e) ?? this.scene.world.burrowAnimFor(e) ?? this.scene.world.dirAnimFor(e))?.hurt(this.scene.world.simMs());
  }

  /** A game event that may be a bite by an eight-direction enemy: its jaws snap on this step. */
  private biteAnim(ev: PlayEvent): void {
    const uid = biterOf(this.scene.play, ev);
    if (!uid) return;
    const e = this.scene.play.enemies.find((x) => x.uid === uid);
    if (!e || !DIR_ANIMS.has(e.def.id)) return;
    this.scene.world.bites.forget(uid);
    this.scene.world.dirAnimFor(e)?.bitten(this.scene.world.simMs());
  }

  /** The game's `surface` event: note the takeoff spot (one step back along its flight) and the facing. */
  private surfaceAnim(uid: string): void {
    const e = this.scene.play.enemies.find((x) => x.uid === uid);
    const b = e?.body?.ball;
    if (!e || !b) return;
    const x = b.x - b.vx * DT;
    const y = b.y - b.vy * DT;
    this.scene.world.burrowAnimFor(e)?.surface(x, y, groundAt(this.scene.play.course, x, y)?.h ?? e.z, b.vx, b.vy, b.vz);
  }

  /** Owner, 2026-12-02: an enemy spat (its `lob` event): an animated spitter is on its release frame. */
  private spitAnim(uid: string): void {
    this.scene.world.launches.forget(uid);
    const e = this.scene.play.enemies.find((x) => x.uid === uid);
    if (!e || e.defeated) return;
    this.scene.world.enemyAnimFor(e)?.spat(this.scene.world.simMs(), screenFacing(e.fx - e.fy) ?? undefined);
  }

  /**
   * Owner, 2026-12-10 (Stinkpuff v1 art): the game's `puff` event (never the
   * ring telegraph before it). The attack is on its burst frame now, and the
   * poison wisps start from this step. The game's poison rules are untouched.
   */
  private puffAnim(uid: string): void {
    this.scene.world.launches.forget(uid);
    const e = this.scene.play.enemies.find((x) => x.uid === uid);
    const attack = e && ENEMY_ANIMS.get(e.def.id)?.animations.attack;
    if (!e || !attack) return;
    const now = this.scene.world.simMs();
    // A lethal side hit puffs on the same step it is defeated: the puff is real, so its wisps still show.
    if (!e.defeated) this.scene.world.enemyAnimFor(e)?.spat(now);
    this.scene.world.fxFor(uid).play('attack', attack, now, attack.releaseFrameIndex ?? 0);
  }

  /** The game launched an enemy (its `launch` event): an animated launcher kicks off. */
  private launchAnim(uid: string): void {
    this.scene.world.launches.forget(uid);
    const e = this.scene.play.enemies.find((x) => x.uid === uid);
    if (!e || e.defeated) return;
    this.scene.world.enemyAnimFor(e)?.launched(this.scene.world.simMs(), screenFacing(e.fx - e.fy) ?? undefined);
  }

  /** What happened to the ball during a step of its shot: boosts and splashes. */
  showShotEvents(events: readonly ShotEvent[]): void {
    for (const e of events) {
      if ((e.kind === 'bounce' && e.boosted) || e.kind === 'railBoost' || (e.kind === 'splash' && e.boosted)) this.scene.hud.showMessage('BOOST!', 0xf8e048);
      if (e.kind === 'splash') {
        this.splash(e.x, e.y);
        if (e.skip && !e.boosted) this.scene.hud.showMessage('SKIP!', 0x80c8ff);
      }
    }
  }

  /** Turn what the rules report into short messages. */
  show(events: readonly PlayEvent[]): void {
    for (const e of events) {
      switch (e.kind) {
        case 'star':
          this.scene.hud.queueMessage(`+1 STAR  ${this.scene.play.meter}/${this.scene.play.quota}`, STAR_FILL);
          break;
        case 'exitOpen':
          this.scene.hud.queueMessage('QUOTA MET! THE EXIT IS OPEN', GOOD);
          break;
        case 'knocked':
          this.lateBite();
          break;
        case 'launch':
          this.launchAnim(e.enemy);
          break;
        case 'lob':
          this.spitAnim(e.enemy);
          break;
        case 'defeat': {
          this.enemyAnimByUid(e.enemy)?.defeat(this.scene.world.simMs());
          // Owner, 2026-12-10: the Stinkpuff's defeat wisps (cosmetic: they never poison).
          const defeat = ENEMY_ANIMS.get(e.enemy.split('#')[0]!)?.animations.defeat;
          if (defeat?.fx) this.scene.world.fxFor(e.enemy).play('defeat', defeat, this.scene.world.simMs());
          this.scene.world.burrowAnims.get(e.enemy)?.defeat(this.scene.world.simMs());
          this.scene.world.dirAnims.get(e.enemy)?.defeat(this.scene.world.simMs());
          this.scene.hud.queueMessage(`${OBJECTS.get(e.enemy.split('#')[0]!)?.name ?? 'ENEMY'} DEFEATED!`, GOOD);
          break;
        }
        case 'heart':
          this.scene.hud.queueMessage('+1 HEALTH', GOOD);
          break;
        case 'shotOrb':
          this.scene.hud.queueMessage('+1 SHOT', GOOD);
          break;
        case 'damage': {
          if (e.cause === 'bite') this.biteAnim(e);
          // Owner, 2026-11-26: hurt while standing still, Rollo is knocked into a ball, then stands up again.
          if (!this.scene.play.shot) this.scene.world.curlUntil = this.scene.time.now + CURL_MS;
          const what = { spikes: 'SPIKES', sunk: 'SANK', out: 'OUT OF BOUNDS', enemy: 'OUCH', seed: 'HIT BY A SEED', grab: 'SNATCHED', slam: 'SLAMMED', burn: 'BURNING', blast: 'BLAST', charge: 'CHARGED', bite: 'BITTEN', ring: 'SOLDIER ANTS', quill: 'SPIKED', sweep: 'SWEPT BY THE LEGS', burst: 'THE HEAD BURST UP' }[e.cause];
          this.scene.hud.queueMessage(`${what}! -${e.amount} HEALTH`, BAD);
          break;
        }
        case 'activated':
          this.scene.hud.queueMessage(`${this.nameOf(e.enemy)} WAKES UP!`, GUIDE_WARN);
          break;
        case 'flagDown':
          this.scene.hud.queueMessage('GRAVESTONE SMASHED! -1 STAR', BAD);
          break;
        case 'flagUp':
          this.scene.hud.queueMessage('GRAVESTONE REBUILT! +1 STAR', STAR_FILL);
          break;
        case 'abilityGained':
          if (e.wild) this.scene.hud.wildUntil = this.scene.time.now + 1000;
          this.scene.hud.queueMessage(`${e.wild ? 'WILD! ' : ''}GOT ${ABILITIES.get(e.ability)?.name.toUpperCase() ?? e.ability}! F TO USE`, 0x80c8ff);
          break;
        case 'abilityUsed':
          this.scene.hud.showMessage(`${ABILITIES.get(e.ability)?.name.toUpperCase() ?? ''}!`, 0x80c8ff);
          break;
        case 'stunned':
          this.scene.hud.queueMessage(e.target === 'ball' ? 'STUNNED! -1 SHOT' : `${this.nameOf(e.target)} STUNNED`, 0xf8e048);
          break;
        case 'break':
          this.scene.hud.queueMessage(e.wild ? 'CRATE BROKEN! A WILD!' : 'CRATE BROKEN!', GOOD);
          break;
        case 'rumble':
          this.scene.hud.showMessage('THE GROUND RUMBLES...', GUIDE_WARN);
          break;
        case 'surface':
          this.surfaceAnim(e.enemy);
          this.scene.hud.queueMessage('A MOLE!', GUIDE_WARN);
          break;
        case 'grab':
          if (e.target === 'ball') this.scene.hud.showMessage('SNATCHED!', 0xf8f040);
          break;
        case 'enemyTurn':
          break;
        case 'returned':
          this.scene.hud.queueMessage('BACK TO LAST SPOT', 0x80c8ff);
          break;
        case 'abilityLost':
          this.scene.hud.queueMessage(`FELL OFF: ${(ABILITIES.get(e.ability)?.name ?? 'ABILITY').toUpperCase()} LOST`, BAD);
          this.scene.hud.drawStatusHud();
          break;
        case 'bonusShot':
          this.scene.hud.queueMessage('+1 SHOT', GOOD);
          break;
        case 'gearEquipped': {
          const name = GEAR.get(e.item)?.name.toUpperCase() ?? e.item;
          this.scene.hud.queueMessage(e.dropped ? `GOT ${name}! (${GEAR.get(e.dropped)?.name.toUpperCase()} LEFT ON THE GROUND)` : `GOT ${name}!`, GOOD);
          break;
        }
        case 'shielded':
          this.scene.hud.queueMessage(`${GEAR.get(e.item)?.name.toUpperCase() ?? 'ARMOUR'}: DAMAGE IGNORED`, 0x80c8ff);
          break;
        case 'resisted':
          if (e.cause === 'bite') this.biteAnim(e);
          this.scene.hud.queueMessage(`${GEAR.get(e.item)?.name.toUpperCase() ?? 'ARMOUR'}: NO DAMAGE`, 0x80c8ff);
          break;
        case 'thorns':
          this.scene.hud.queueMessage(`HIT BACK! ${this.nameOf(e.enemy)} TAKES ${e.damage}`, GOOD);
          break;
        case 'phoenix':
          this.scene.hud.queueMessage(`PHOENIX PLATE! BACK TO ${e.health} HEALTH. IT CRUMBLES`, 0xf8a020);
          break;
        case 'status': {
          // Milestone 8: statuses on the ball, and the new ones on enemies.
          const word = { burning: 'BURNING', poisoned: 'POISONED', chilled: 'CHILLED' }[e.status] ?? e.status.toUpperCase();
          const what = e.target === 'ball' ? `YOU ARE ${word}` : `${this.nameOf(e.target)} IS ${word}`;
          const hint = e.target === 'ball' ? { burning: ': -1 HEALTH EACH SHOT. WATER PUTS IT OUT', poisoned: ': HIT DAMAGE -1', chilled: ': YOU SLIDE AS IF ON ICE' }[e.status] ?? '' : '';
          this.scene.hud.queueMessage(`${what}${hint}`, e.target === 'ball' ? BAD : 0xf8a020);
          break;
        }
        case 'statusEnd':
          if (e.target === 'ball' && e.status === 'burning' && this.scene.play.ballStatuses.length === 0) this.scene.hud.queueMessage('THE BURN IS OUT', GOOD);
          break;
        case 'fuse':
          this.scene.hud.showMessage('IT IS GOING TO BLOW!', FUSE_RING);
          break;
        case 'blast':
          this.scene.hud.showMessage('BOOM!', FUSE_RING);
          break;
        case 'split':
          this.scene.hud.queueMessage('IT SPLIT IN TWO!', GUIDE_WARN);
          break;
        case 'regen':
          this.scene.hud.queueMessage(`${this.nameOf(e.enemy)} HEALS 1`, GUIDE_WARN);
          break;
        case 'gearDrop':
          this.scene.hud.queueMessage(`IT DROPPED ${GEAR.get(e.item)?.name.toUpperCase() ?? 'GEAR'}!`, GOOD);
          break;
        case 'freeze':
          break;
        case 'melt':
          this.scene.hud.queueMessage('THE ICE MELTS', GUIDE_WARN);
          break;
        case 'staticZap':
          break;
        case 'windup':
          this.scene.hud.queueMessage(`${this.nameOf(e.enemy)} IS GOING TO CHARGE! (ARROW)`, GUIDE_WARN);
          break;
        case 'shellOpen':
          this.scene.hud.queueMessage('ITS SHELL IS OPEN! HIT ITS BACK', GOOD);
          break;
        case 'ringMark':
          this.scene.hud.queueMessage('SOLDIER ANTS ARE COMING! (PURPLE RING)', GUIDE_WARN);
          break;
        case 'puff':
          this.puffAnim(e.enemy);
          if (e.hit) this.scene.hud.showMessage('STINK!', PUFF_RING);
          break;
        case 'statusDamage':
          if (e.damage > 0) this.hurtAnim(e.enemy);
          this.scene.hud.queueMessage(`${this.nameOf(e.enemy)} BURNS: -${e.damage}`, 0xf8a020);
          break;
        case 'chainZap':
          this.scene.hud.queueMessage(`ZAP! ${this.nameOf(e.enemy)} -1`, 0xf8f040);
          break;
        case 'burst':
          this.scene.hud.queueMessage('FIRE BURST!', 0xf8a020);
          break;
        case 'healed':
          this.scene.hud.queueMessage(`+${e.amount} HEALTH (${GEAR.get(e.item)?.name.toUpperCase() ?? 'GEAR'})`, GOOD);
          break;
        case 'echo':
          this.scene.hud.queueMessage('ECHO! THAT HIT COUNTS TWICE', 0xa080f0);
          break;
        // Milestone 7.
        case 'roll':
          this.spinWheel(e);
          break;
        case 'blueStar':
          this.scene.hud.queueMessage('+1 BLUE STAR! (CARRIED: DEPOSIT IT AT A TOWN)', 0x80c8ff);
          break;
        case 'acorn':
          this.scene.hud.queueMessage(`${(ACORNS.get(e.item)?.name ?? 'ACORN').toUpperCase()}: +${e.slices} WHEEL SLICES THIS COURSE`, 0xf8d030);
          break;
        case 'foodFound':
          // The eat-or-stash card opens from the update loop (the world waits for the answer).
          break;
        case 'foodEaten':
          this.scene.hud.queueMessage(
            e.auto ? `BAG FULL: ATE THE ${(FOODS.get(e.item)?.name ?? 'FOOD').toUpperCase()} NOW` : `ATE THE ${(FOODS.get(e.item)?.name ?? 'FOOD').toUpperCase()}`,
            0xf8d030,
          );
          break;
        case 'gateSpikes':
          this.scene.hud.queueMessage('OUCH! THE GATE IS SPIKED ON TOP', BAD);
          break;
        case 'switchOn':
          this.scene.hud.queueMessage('SWITCH ON!', GOOD);
          break;
        case 'bridgeDown':
          this.scene.world.redrawGround();
          this.scene.hud.queueMessage('THE BRIDGE COMES DOWN', GOOD);
          break;
        case 'foodStashed':
          this.scene.hud.queueMessage(`${(FOODS.get(e.item)?.name ?? 'FOOD').toUpperCase()} STASHED IN YOUR BAG`, 0xf8d030);
          break;
        case 'slamMark':
          this.scene.hud.queueMessage('THE WARDEN WINDS UP: GET OUT OF THE RING!', BAD);
          break;
        case 'slam':
          if (!e.hit) this.scene.hud.queueMessage('SLAM! MISSED YOU', GOOD);
          this.scene.cameras.main.shake(180, 0.006);
          break;
        case 'summon':
          this.scene.hud.queueMessage(`${this.nameOf(e.boss)} CALLS A ${this.nameOf(e.enemy)}!`, GUIDE_WARN);
          break;
        case 'phase':
          if (this.scene.play.enemies.find((x) => x.uid === e.enemy)?.coil) this.scene.hud.queueMessage(`PLATES FALL OFF: MORE WEAK SPOTS! PHASE ${e.phase + 1}`, 0xf8e048);
          else this.scene.hud.queueMessage(`${this.nameOf(e.enemy)} SHEDS A PLATE! PHASE ${e.phase + 1}`, 0xf8e048);
          break;
        // Round 4: the centipede.
        case 'hit': {
          this.biteAnim(e);
          if (e.damage > 0) this.hurtAnim(e.enemy);
          const boss = this.scene.play.enemies.find((x) => x.uid === e.enemy);
          if (!boss?.coil) break;
          if (e.blocked) this.scene.hud.showMessage('CLANK! ARMOUR. HIT THE PALE SEGMENTS', UI_DIM, 900);
          else if (e.damage > 0) this.scene.hud.queueMessage(`HIT! -${e.damage}`, GOOD);
          break;
        }
        case 'spikeMark':
          if (this.spikeMarksShown++ < 2) this.scene.hud.queueMessage('SPIKES NEXT TURN: GET OFF THE RED LINES!', GUIDE_WARN);
          break;
        case 'spike':
          this.flySpike(e.line);
          break;
        case 'quillHit':
          this.scene.hud.showMessage('OUCH! A STUCK SPIKE', BAD, 900);
          break;
        case 'scab':
          this.scene.hud.queueMessage('THAT SPOT SCABS OVER FOR 2 TURNS: FIND ANOTHER', GUIDE_WARN);
          break;
        case 'tighten':
          this.scene.cameras.main.shake(500, 0.01);
          this.scene.hud.queueMessage('THE COIL TIGHTENS! THE WALLS CLOSE IN', BAD, 2600);
          break;
        case 'sweep':
          this.scene.world.sweepFlashUntil = this.scene.time.now + 500;
          this.scene.cameras.main.shake(160, 0.004);
          break;
        case 'crushed':
          this.puff(e.enemy);
          this.scene.hud.queueMessage(`${this.nameOf(e.enemy)} WAS CRUSHED!`, GOOD);
          break;
        case 'headMark':
          this.scene.hud.queueMessage('THE GROUND RUMBLES: GET OUT OF THE RED RING!', BAD);
          break;
        case 'headUp':
          this.scene.cameras.main.shake(260, 0.008);
          this.scene.hud.queueMessage('THE HEAD IS UP! HIT IT FOR DOUBLE DAMAGE', GOOD);
          break;
        case 'headDown':
          this.scene.hud.queueMessage('THE HEAD SINKS BACK DOWN', UI_DIM);
          break;
        case 'plates':
          this.dropPlates(e.enemy, e.segments);
          break;
        case 'vanish':
          this.puff(e.enemy);
          break;
        case 'underwater':
          this.scene.hud.queueMessage('UNDER WATER: NEXT SHOT IS WEAKER', 0x80c8ff);
          break;
        case 'recover':
          this.scene.hud.queueMessage(this.scene.play.napsUsed >= this.scene.play.stats.get('naps') ? 'OUT OF SHOTS: NAP. SHOTS REFILLED. THAT WAS YOUR LAST NAP' : 'OUT OF SHOTS: NAP. SHOTS REFILLED', 0x80c8ff);
          break;
        default:
          break;
      }
    }
  }

  private nameOf(uid: string): string {
    const e = this.scene.play.enemies.find((x) => x.uid === uid);
    return (e?.def.name ?? OBJECTS.get(uid.replace(/^summon:/, '').split('#')[0]!)?.name ?? 'ENEMY').toUpperCase();
  }

  private spinWheel(e: Extract<PlayEvent, { kind: 'roll' }>): void {
    const n = e.size;
    const r = n > 10 ? 15 : 11;
    // Which slices are filled is only for the look (sheet section 4b.1), so the display may pick them at random.
    const order = Phaser.Utils.Array.Shuffle([...Array(n).keys()]);
    const filled = new Set(order.slice(0, e.filled));
    const pool = [...Array(n).keys()].filter((i) => filled.has(i) === e.success);
    const target = pool.length ? pool[Math.floor(Math.random() * pool.length)]! : 0;
    const slot = this.wheels.filter((w) => !w.done).length;
    // Left of the power meter on the right edge.
    const cx = VIEW_WIDTH - 46 - (slot % 4) * 36;
    const cy = 52 + Math.floor(slot / 4) * 40;
    const c = this.scene.add.container(cx, cy).setScrollFactor(0).setDepth(HUD_DEPTH + 5);
    const g = this.scene.add.graphics();
    const step = (Math.PI * 2) / n;
    for (let i = 0; i < n; i++) {
      g.fillStyle(filled.has(i) ? WHEEL_FILLED : WHEEL_EMPTY, 1);
      g.slice(0, 0, r, i * step - Math.PI / 2, (i + 1) * step - Math.PI / 2, false).fillPath();
    }
    g.lineStyle(1, UI_BG, 1).strokeCircle(0, 0, r);
    c.add(g);
    const hand = this.scene.add.graphics();
    c.add(hand);
    const word = ({ burn: 'BURN', poison: 'POISON', stun: 'STUN', zap: 'ZAP', heal: 'HEAL', knock: 'KNOCK', echo: 'ECHO' } as const)[e.effect];
    const label = pixelText(this.scene, shared.manifest, -r, r + 2, `${word} ${e.filled}/${n}${e.respun ? ' AGAIN' : ''}`, { color: UI_TEXT, background: UI_BG });
    c.add(label);
    // Two and a bit turns, ending in the middle of the target slice.
    const to = Math.PI * 2 * 2 + (target + 0.5) * step;
    this.wheels.push({ c, hand, from: 0, to, start: this.scene.time.now, done: false, success: e.success, label });
  }

  animateWheels(): void {
    const SPIN = 600;
    const HOLD = 700;
    for (const w of this.wheels) {
      const t = Math.min(1, (this.scene.time.now - w.start) / SPIN);
      const a = w.from + (w.to - w.from) * (1 - (1 - t) ** 3) - Math.PI / 2;
      const r = 13;
      w.hand.clear().lineStyle(2, 0xf8f8f8, 1).lineBetween(0, 0, Math.cos(a) * r, Math.sin(a) * r).fillStyle(0x202030, 1).fillCircle(0, 0, 2);
      if (t >= 1 && !w.done) {
        w.done = true;
        w.label.destroy();
        w.label = pixelText(this.scene, shared.manifest, -14, 17, w.success ? 'YES!' : 'MISS', { color: w.success ? GOOD : BAD, background: UI_BG });
        w.c.add(w.label);
      }
      if (this.scene.time.now - w.start > SPIN + HOLD) w.c.destroy();
    }
    this.wheels = this.wheels.filter((w) => this.scene.time.now - w.start <= SPIN + HOLD);
  }
}
