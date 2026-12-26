import type Phaser from 'phaser';
import { GENERATED_ID, TEST_COURSES } from '../../content/courses';
import type { Course } from '../../sim/course';
import { decideFood, drainLog, shieldsLeft } from '../../sim/play';
import { STATUSES } from '../../content/statuses';
import type { Direction } from '../../content/surfaces';
import { courseModShort } from '../courseModView';
import { RULES } from '../../content/rules';
import { ABILITIES, ABILITY_IDS } from '../../content/abilities';
import { GEAR, GEAR_CATEGORIES } from '../../content/gear';
import { bossBlueStars, rewardFor } from '../../sim/run';
import { ARENAS } from '../../content/arenas';
import { session } from '../runSession';
import { FOOD, FOODS } from '../../content/consumables';
import { foodDesc } from '../bagMenu';
import { BOSSES } from '../../content/bosses';
import { BLUE_STARS } from '../../content/progress';
import { LAST_REGION } from '../../content/run';
import { gearBoxes, getPanel, getTuning, shared } from '../shared';
import { frameIndex } from '../manifest';
import { pixelText } from '../pixelText';
import { VIEW_HEIGHT, VIEW_WIDTH } from '../config';
import { walking } from '../nav';
import type { CourseScene } from '../CourseScene';
import { HUD_DEPTH, UI_TEXT, UI_DIM, UI_BG, METER_BG, METER_FILL, METER_FULL, METER_PLAN, STAR_FILL, HEALTH_LOST, GOOD, BAD } from './palette';
import { gen, settings } from './courseSetup';

/**
 * The HUD on a course: the status bars, the shot settings, the power meter,
 * messages, and the cards and screens that cover the course (food, course
 * complete, loading, course errors). It only reads the simulation; the food
 * card also passes on the player's answer.
 */
export class Hud {
  private readonly scene: CourseScene;
  /** Wild pickup: the HUD ability slot flicks through the icons until this time. */
  wildUntil = 0;
  private message: Phaser.GameObjects.Container | null = null;
  private messageUntil = 0;
  /** Messages wait their turn so several things in one shot can all be read. */
  messageQueue: { text: string; color: number; ms?: number }[] = [];
  private meter!: Phaser.GameObjects.Graphics;
  private shotHud: Phaser.GameObjects.Container | null = null;
  private helpHud: Phaser.GameObjects.Container[] = [];
  statusHud: Phaser.GameObjects.Container | null = null;
  statusKey = '';
  endScreen: Phaser.GameObjects.Container | null = null;
  foodCard: Phaser.GameObjects.Container | null = null;

  constructor(scene: CourseScene) {
    this.scene = scene;
  }

  reset(): void {
    this.messageQueue = [];
    this.message = null;
    this.endScreen = null;
    this.statusKey = '';
    this.wildUntil = 0;
    // Left set, a card open during a restart stopped every later food card, and the world waited for ever (found 2026-12-26).
    this.foodCard = null;
  }

  createMeter(): void {
    this.meter = this.scene.add.graphics().setScrollFactor(0).setDepth(HUD_DEPTH);
  }

  /**
   * The wind vane (owner, 2026-11-21): an arrow pointing the way the wind
   * blows on screen, and a gauge of 1 to 3 bars for its strength.
   */
  private windVane(dir: Direction, strength: number, x: number, y: number): Phaser.GameObjects.Container {
    const c = this.scene.add.container(x, y);
    const g = this.scene.add.graphics();
    c.add(g);
    g.fillStyle(UI_BG, 0.85).fillRect(0, 0, 34, 16);
    g.lineStyle(1, 0x5a6080, 1).strokeRect(0.5, 0.5, 33, 15);
    // Grid directions on screen: x runs down-right, y down-left (iso.ts).
    const [gx, gy] = { ne: [0, -1], se: [1, 0], sw: [0, 1], nw: [-1, 0] }[dir] as [number, number];
    const sx = gx - gy;
    const sy = (gx + gy) / 2;
    const len = Math.hypot(sx, sy);
    const ux = sx / len;
    const uy = sy / len;
    const cx = 9;
    const cy = 8;
    g.lineStyle(1, 0xf8a040, 1).lineBetween(cx - ux * 6, cy - uy * 6, cx + ux * 6, cy + uy * 6);
    // Arrow head.
    const hx = cx + ux * 6;
    const hy = cy + uy * 6;
    g.fillStyle(0xf8a040, 1).fillTriangle(hx, hy, hx - ux * 4 - uy * 3, hy - uy * 4 + ux * 3, hx - ux * 4 + uy * 3, hy - uy * 4 - ux * 3);
    // Strength gauge: 1 to 3 bars, rising.
    for (let k = 0; k < 3; k++) {
      const on = k < strength;
      g.fillStyle(on ? 0xf8a040 : 0x303448, 1).fillRect(20 + k * 4, 12 - (k + 1) * 3, 3, (k + 1) * 3);
    }
    return c;
  }

  /** Loading screen while a course is made (owner, 2026-11-15): a ball bouncing along a strip of checkered ground. */
  showLoading(): void {
    const cx = VIEW_WIDTH / 2;
    const cy = VIEW_HEIGHT / 2;
    this.scene.cameras.main.setScroll(0, 0);
    const cur = this.scene.runMode ? session.run?.current : null;
    const what = cur ? `MAKING THE NEXT COURSE  ${cur.type === 'hard' ? 'HARD COURSE' : 'COURSE'}  BUDGET ${cur.budget}` : `GENERATING THE JOURNEY  #${this.scene.seed}  BUDGET ${gen.budget}`;
    const title = pixelText(this.scene, shared.manifest, 0, 0, what, { color: UI_TEXT, background: UI_BG }).setScrollFactor(0);
    title.setPosition(Math.round(cx - title.width / 2), cy - 40);
    const hint = pixelText(this.scene, shared.manifest, 0, 0, 'BIG COURSES TAKE A FEW SECONDS: THE BOT IS CHECKING IT CAN BE BEATEN', { color: UI_DIM, background: UI_BG }).setScrollFactor(0);
    hint.setPosition(Math.round(cx - hint.width / 2), cy + 34);
    // A strip of checkered tiles, drawn from the real tile sprites.
    const tileEntry = shared.manifest.sprites['tile-grass']!;
    for (let i = -4; i <= 4; i++) {
      const p = { x: cx + i * 16, y: cy + 12 + (i % 2 === 0 ? 0 : 0) };
      this.scene.add
        .image(p.x, p.y + Math.abs(i) * 0, 'tile-grass', frameIndex(tileEntry, i % 2 === 0 ? '0000' : '0000b'))
        .setOrigin(tileEntry.anchor[0] / tileEntry.frameWidth, tileEntry.anchor[1] / tileEntry.frameHeight)
        .setScrollFactor(0);
    }
    const ball = this.scene.world.makeSprite(this.scene.world.courseBall()).setScrollFactor(0).setPosition(cx - 64, cy + 8).setDepth(10);
    const shadow = this.scene.world.makeSprite('ball-shadow').setScrollFactor(0).setPosition(cx - 64, cy + 12).setDepth(9);
    this.scene.tweens.add({ targets: [ball, shadow], x: cx + 64, duration: 1400, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
    this.scene.tweens.add({ targets: ball, y: cy - 6, duration: 230, yoyo: true, repeat: -1, ease: 'Quad.easeOut' });
  }

  /** Take down the message whose time is up, then show the next one waiting. */
  updateMessages(): void {
    if (this.message && this.scene.time.now > this.messageUntil) {
      this.message.destroy();
      this.message = null;
    }
    if (!this.message && this.messageQueue.length) {
      const m = this.messageQueue.shift()!;
      this.showMessage(m.text, m.color, m.ms);
    }
  }

  toggleHelp(): void {
    settings.help = !settings.help;
    for (const h of this.helpHud) h.setVisible(settings.help);
  }

  /**
   * Food picked up on the course (round 2a; owner, 2026-11-21): eat it now (it
   * works for the rest of this course, which counts as its first) or stash it
   * in the bag. A full bag never asks: the food is eaten at once.
   */
  showFoodPrompt(): void {
    if (this.foodCard) return;
    // While the bot plays, it stashes what it finds (or eats it when the bag is full).
    if (getPanel().botPlays) {
      decideFood(this.scene.play, false);
      this.scene.eventFx.show(drainLog(this.scene.play));
      return;
    }
    const id = this.scene.play.foodPending[0];
    const f = id ? FOODS.get(id) : undefined;
    if (!id || !f) return;
    const w = 220;
    const h = 92;
    const c = this.scene.add.container(Math.round((VIEW_WIDTH - w) / 2), Math.round((VIEW_HEIGHT - h) / 2)).setScrollFactor(0).setDepth(HUD_DEPTH + 100);
    this.foodCard = c;
    c.add(this.scene.add.rectangle(0, 0, w, h, UI_BG, 0.96).setOrigin(0, 0).setStrokeStyle(2, 0xf8d030));
    const line = (y: number, t: string, color: number) => {
      const txt = pixelText(this.scene, shared.manifest, 0, y, t, { color });
      txt.setX(Math.round((w - txt.width) / 2));
      c.add(txt);
    };
    line(7, `YOU FOUND ${f.name.toUpperCase()}!`, 0xf8d030);
    c.add(this.scene.world.makeSprite(f.icon).setPosition(w / 2, 34).setScale(2));
    line(44, foodDesc(id), UI_TEXT);
    line(54, 'EATEN NOW, IT WORKS FROM NOW ON. LASTS 1 TO 3 COURSES', UI_DIM);
    line(68, 'E: EAT IT NOW', GOOD);
    line(78, `S OR ENTER: STASH IT (BAG ${FOOD.bagSlots - this.scene.play.bagRoom}/${FOOD.bagSlots})`, UI_TEXT);
    const close = (eatIt: boolean) => {
      window.removeEventListener('keydown', onKey, true);
      c.destroy();
      this.foodCard = null;
      decideFood(this.scene.play, eatIt);
      this.scene.eventFx.show(drainLog(this.scene.play));
    };
    // Caught before the game sees it, so the key does nothing else.
    const onKey = (ev: KeyboardEvent) => {
      const k = ev.key.toLowerCase();
      if (k !== 'e' && k !== 's' && k !== 'enter') return;
      ev.stopImmediatePropagation();
      ev.preventDefault();
      close(k === 'e');
    };
    window.addEventListener('keydown', onKey, true);
    this.scene.events.once('shutdown', () => window.removeEventListener('keydown', onKey, true));
  }

  queueMessage(text: string, color: number, ms?: number): void {
    if (this.messageQueue.some((m) => m.text === text)) return;
    this.messageQueue.push({ text, color, ...(ms !== undefined && { ms }) });
  }

  drawMeter(): void {
    const m = this.meter;
    m.clear();
    const x = VIEW_WIDTH - 12;
    const y = 30;
    const h = 60;
    m.fillStyle(METER_BG, 0.9);
    m.fillRect(x - 1, y - 1, 8, h + 2);
    const shot = this.scene.play.shot;
    const showing = this.scene.shot.phase === 'charge' ? this.scene.shot.power : shot ? shot.cmd.power : settings.quickShot && this.scene.shot.phase === 'pull' ? this.scene.shot.planPower : 0;
    const fill = Math.round(showing * h);
    m.fillStyle(this.scene.shot.isPerfect(showing) ? METER_FULL : METER_FILL, 1);
    m.fillRect(x, y + h - fill, 6, fill);
    // The perfect zone at the top.
    m.fillStyle(METER_FULL, 0.5);
    m.fillRect(x, y, 6, Math.max(1, Math.round(h * getTuning().perfectWindow)));
    // Quarter marks.
    m.fillStyle(UI_DIM, 1);
    for (let q = 1; q < 4; q++) m.fillRect(x - 2, y + Math.round((h * q) / 4), 2, 1);
    // The planned power, as a hint for where to release.
    if (!settings.quickShot && (this.scene.shot.phase === 'pull' || this.scene.shot.phase === 'set' || this.scene.shot.phase === 'charge') && this.scene.shot.planPower > 0) {
      m.fillStyle(METER_PLAN, 1);
      m.fillRect(x - 3, y + h - Math.round(this.scene.shot.planPower * h), 10, 1);
    }
    // Sweeps left before the meter runs out.
    if (this.scene.shot.phase === 'charge') {
      const left = Math.max(0, getTuning().meterCycles - Math.floor((this.scene.time.now - this.scene.shot.chargeStart) / 1000 / getTuning().meterPeriod));
      m.fillStyle(METER_FILL, 1);
      for (let i = 0; i < left; i++) m.fillRect(x + 1 + i * 3, y + h + 3, 2, 2);
    }
  }

  drawShotHud(): void {
    this.shotHud?.destroy();
    const sign = (n: number) => (n > 0 ? `+${n}` : String(n));
    const text = [
      `SHOT: ${settings.type === 'ground' ? 'GROUND' : 'LOFTED'}`,
      `SPIN: ${settings.top === 0 ? 'NONE' : settings.top > 0 ? 'TOP' : 'BACK'} ${sign(settings.top)}`,
      `CURVE: ${settings.side === 0 ? 'NONE' : settings.side > 0 ? 'RIGHT' : 'LEFT'} ${sign(settings.side)}`,
      `STEP: ${this.stepLabel()}`,
      // Owner, 2026-11-15: two naps per course; running out a third time ends it.
      `NAPS LEFT: ${this.scene.play ? Math.max(0, this.scene.play.stats.get('naps') - this.scene.play.napsUsed) : RULES.naps}${this.scene.play && this.scene.play.napsUsed >= this.scene.play.stats.get('naps') ? ' (LAST SHOTS!)' : ''}`,
    ].join('\n');
    this.shotHud = pixelText(this.scene, shared.manifest, 2, 30, text, { color: UI_DIM, background: UI_BG }).setScrollFactor(0).setDepth(HUD_DEPTH);
  }

  /**
   * The status HUD: health, shots, the star meter, yellow stars held and the
   * seed. Redrawn only when something in it changes.
   */
  drawStatusHud(): void {
    const p = this.scene.play;
    const maxHealth = p.stats.get('maxHealth');
    const maxShots = p.stats.get('maxShots');
    const wild = this.scene.time.now < this.wildUntil ? Math.floor(this.scene.time.now / 90) % ABILITY_IDS.length : -1;
    const usedUp = p.abilityUsed && !!p.shot;
    const shields = shieldsLeft(p);
    const key = [p.health, maxHealth, p.shots, maxShots, p.meter, p.quota, p.wallet, p.exitOpen, p.ability, usedUp, wild, p.ballStatuses.length, p.gear.weapon, p.gear.armour, p.gear.bauble, p.gear2.weapon, p.gear2.armour, p.gear2.bauble, shields, p.blueStars, p.acornSlices, p.courseMod?.id ?? ''].join(',');
    if (key === this.statusKey) return;
    this.statusKey = key;
    this.statusHud?.destroy();
    const c = this.scene.add.container(2, 10).setScrollFactor(0).setDepth(HUD_DEPTH);
    // Wide enough for every heart and shot orb (permanent upgrades can add several), then the HP text.
    const iconsW = 2 + maxHealth * 9 + 6 + maxShots * 9;
    const bgW = Math.max(150, iconsW + 46);
    c.add(this.scene.add.rectangle(0, 0, bgW, 19, UI_BG, 0.85).setOrigin(0, 0));
    const icon = (id: string, x: number, y: number, dim = false) => {
      const entry = shared.manifest.sprites[id]!;
      const img = this.scene.add.image(x, y, id, 0).setOrigin(0, 0);
      if (dim) img.setTint(HEALTH_LOST).setAlpha(0.8);
      c.add(img);
      return entry.frameWidth;
    };
    // Row 1: health hearts, then shot orbs.
    let x = 2;
    for (let i = 0; i < maxHealth; i++) x += icon('heart', x, 1, i >= p.health) + 1;
    x += 6;
    for (let i = 0; i < maxShots; i++) x += icon('shot-orb', x, 1, i >= p.shots) + 1;
    // Row 2: the star meter, the stars held and the seed.
    const barX = 2;
    const barY = 12;
    const barW = 48;
    const g = this.scene.add.graphics();
    g.fillStyle(METER_BG, 1).fillRect(barX, barY, barW, 5);
    const fill = p.bossExit ? (p.exitOpen ? 1 : 0) : p.quota > 0 ? Math.min(1, p.meter / p.quota) : 1;
    g.fillStyle(p.exitOpen ? GOOD : STAR_FILL, 1).fillRect(barX, barY, Math.round(barW * fill), 5);
    c.add(g);
    // Milestone 7: in a boss arena the exit opens when the boss falls, not from stars.
    const meterText = p.bossExit ? (p.exitOpen ? 'OPEN' : 'BEAT BOSS') : p.quota > 0 ? `${Math.min(p.meter, p.quota)}/${p.quota}${p.exitOpen ? ' OPEN' : ''}` : 'OPEN';
    c.add(pixelText(this.scene, shared.manifest, barX + barW + 3, barY, meterText, { color: p.exitOpen ? GOOD : UI_TEXT }));
    c.add(pixelText(this.scene, shared.manifest, Math.max(104, x + 3), 2, `HP ${p.health}/${maxHealth}`, { color: UI_TEXT }));
    const starX = 94;
    icon('star-yellow', starX - 2, 9);
    c.add(pixelText(this.scene, shared.manifest, starX + 10, barY, this.scene.runMode ? `${p.wallet}` : `${p.wallet}  #${this.scene.seed}${this.scene.isGenerated ? ` B${gen.budget}` : ''}`, { color: UI_TEXT }));
    // Milestone 7: blue stars carried (not yet deposited), and an acorn's extra slices this course.
    if (this.scene.runMode && session.run) {
      icon('star-blue', starX + 22, 9);
      c.add(pixelText(this.scene, shared.manifest, starX + 34, barY, `${session.run.blueStars + p.blueStars}`, { color: 0x80c8ff }));
    }
    if (p.acornSlices > 0) c.add(pixelText(this.scene, shared.manifest, 270, 20, `ACORN +${p.acornSlices} SLICES`, { color: STAR_FILL, background: UI_BG }));
    if (p.courseMod) c.add(pixelText(this.scene, shared.manifest, 270, 28, courseModShort(p.courseMod), { color: 0xf8a040, background: UI_BG }));
    if (p.courseMod?.id === 'wind' && p.courseMod.dir) c.add(this.windVane(p.courseMod.dir, p.courseMod.strength ?? 2, 270, 36));
    // Ability slot: the icon and name of the held ability (greyed once used this shot). A Wild flicks through them first.
    const slotX = bgW + 4;
    c.add(this.scene.add.rectangle(slotX, 0, 62, 19, UI_BG, 0.85).setOrigin(0, 0));
    const shown = wild >= 0 ? ABILITY_IDS[wild]! : p.ability;
    if (shown) {
      const def = ABILITIES.get(shown)!;
      const img = this.scene.add.image(slotX + 2, 1, def.icon, 0).setOrigin(0, 0);
      if (usedUp) img.setAlpha(0.35);
      c.add(img);
      c.add(pixelText(this.scene, shared.manifest, slotX + 14, 3, wild >= 0 ? '?' : def.name.toUpperCase(), { color: usedUp ? UI_DIM : UI_TEXT }));
      c.add(pixelText(this.scene, shared.manifest, slotX + 14, 11, usedUp ? 'USED' : 'F: USE', { color: UI_DIM }));
    } else c.add(pixelText(this.scene, shared.manifest, slotX + 3, 7, 'NO ABILITY', { color: UI_DIM }));
    // The ball's statuses (Milestone 8): each icon with the shots it has left.
    p.ballStatuses.forEach((st, k) => {
      const icon = STATUSES.get(st.id)?.icon;
      if (!icon || !shared.manifest.sprites[icon]) return;
      c.add(this.scene.add.image(x + 2 + k * 16, 0, icon, 0).setOrigin(0, 0));
      c.add(pixelText(this.scene, shared.manifest, x + 12 + k * 16, 5, `${st.turnsLeft}`, { color: UI_TEXT }));
    });
    // Gear slots (Milestone 6): weapon, armour, bauble; then the armour's ignored damages left this course.
    const gearX = slotX + 66;
    // Round 3: second pockets add a box each, after the first three (labelled with the same letter).
    const extra = GEAR_CATEGORIES.filter((cat) => p.pockets.includes(cat));
    const boxes = gearBoxes(p.gear, p.gear2, p.pockets);
    const gearW = boxes.length * 14 + 2;
    c.add(this.scene.add.rectangle(gearX, 0, gearW + (shields > 0 ? 14 : 0), 19, UI_BG, 0.85).setOrigin(0, 0));
    boxes.forEach((id, i) => {
      const gx = gearX + 2 + i * 14;
      if (id) c.add(this.scene.add.image(gx, 1, GEAR.get(id)!.icon, 0).setOrigin(0, 0));
      else c.add(this.scene.add.rectangle(gx + 1, 2, 10, 10, 0x000000, 0).setOrigin(0, 0).setStrokeStyle(1, 0x404058));
    });
    c.add(pixelText(this.scene, shared.manifest, gearX + 3, 13, ['W', 'A', 'B', ...extra.map((cat) => cat[0]!.toUpperCase())].join('  '), { color: UI_DIM }));
    if (shields > 0) {
      c.add(this.scene.add.image(gearX + gearW, 1, 'icon-shield', 0).setOrigin(0, 0));
      c.add(pixelText(this.scene, shared.manifest, gearX + gearW + 3, 12, String(shields), { color: UI_TEXT }));
    }
    this.statusHud = c;
  }

  /** Course complete or run over. */
  showEndScreen(): void {
    this.endScreen?.destroy();
    const p = this.scene.play;
    const won = p.status === 'won';
    const cur = this.scene.runMode ? session.run?.current : null;
    const lines = cur
      ? won
        ? cur.type === 'boss'
          ? [
              'THE WARDEN IS BEATEN!',
              '',
              `BLUE STARS: +${bossBlueStars(session.run!.region)}${cur.early ? ` +${session.run!.countdown} EARLY` : ''}, ALL DEPOSITED`,
              'HEALED TO FULL',
              `SHOTS TAKEN: ${p.shotNumber}`,
              '',
              session.run!.region === LAST_REGION ? 'THE RUN IS COMPLETE. ENTER: RUN SUMMARY' : 'ENTER: PICK A REWARD, THEN REGION ' + (session.run!.region + 1),
            ]
          : [
              'COURSE COMPLETE!',
              '',
              `SHOTS TAKEN: ${p.shotNumber}`,
              `STARS: ${p.meter} (QUOTA ${p.quota})`,
              `FINISH REWARD: +${rewardFor(cur.type)} STARS, +${cur.type === 'hard' ? BLUE_STARS.hard : BLUE_STARS.course} BLUE (CARRIED)`,
              `HEALTH LEFT: ${p.health}`,
              '',
              walking() ? 'ENTER: ON TO THE CROSSROADS' : 'ENTER: BACK TO THE MAP',
            ]
        : ['RUN OVER', '', p.lostBy === 'shots' ? 'OUT OF SHOTS, WITH NO NAPS LEFT.' : 'YOUR HEALTH RAN OUT.', 'CARRIED BLUE STARS ARE LOST.', 'GEAR IN YOUR BURROW IS SAFE.', '', 'ENTER: RUN SUMMARY']
      : won
      ? ['COURSE COMPLETE!', '', `SHOTS TAKEN: ${p.shotNumber}`, `STARS: ${p.meter} (QUOTA ${p.quota})`, `HEALTH LEFT: ${p.health}`, '', 'ENTER: NEXT COURSE   R: PLAY AGAIN']
      : ['RUN OVER', '', p.lostBy === 'shots' ? 'OUT OF SHOTS, WITH NO NAPS LEFT.' : 'YOUR HEALTH RAN OUT.', `STARS: ${p.meter} OF ${p.quota}`, `SHOTS TAKEN: ${p.shotNumber}`, '', 'ENTER OR R: RESTART'];
    if (this.scene.practiceMode) lines.splice(0, lines.length, ...(won ? ['IN THE HOLE! NICE PRACTICE.', '', 'NOTHING COUNTS HERE: NO STARS, NO DAMAGE KEPT.', '', 'ENTER OR ESC: BACK TO TOWN   R: PLAY AGAIN'] : ['OUT OF SHOTS. IN PRACTICE THAT IS FINE.', '', 'ENTER OR ESC: BACK TO TOWN   R: PLAY AGAIN']));
    const text = pixelText(this.scene, shared.manifest, 0, 0, lines.join('\n'), { color: won ? GOOD : BAD });
    const w = text.width + 16;
    const h = text.height + 14;
    const c = this.scene.add.container(Math.round((VIEW_WIDTH - w) / 2), Math.round((VIEW_HEIGHT - h) / 2)).setScrollFactor(0).setDepth(HUD_DEPTH + 10);
    c.add(this.scene.add.rectangle(0, 0, w, h, UI_BG, 0.94).setOrigin(0, 0).setStrokeStyle(1, won ? GOOD : BAD));
    text.setPosition(8, 7);
    c.add(text);
    this.endScreen = c;
    // The run learns the result straight away, so leaving with another key cannot lose it.
    this.scene.reportRun();
    this.messageQueue = [];
    this.message?.destroy();
    this.message = null;
  }

  private stepLabel(): string {
    if (settings.quickShot) return 'QUICK SHOT (TEST)';
    return { plan: '1 PULL OR AIM KEYS', pull: '1 PULL TO PLAN', set: '2 HOLD TO CHARGE', charge: '2 RELEASE!', flight: '-' }[this.scene.shot.phase];
  }

  showMessage(text: string, color: number, ms = 1400): void {
    this.message?.destroy();
    this.message = pixelText(this.scene, shared.manifest, 0, 46, text, { color, background: UI_BG }).setScrollFactor(0).setDepth(HUD_DEPTH);
    this.message.x = Math.round((VIEW_WIDTH - this.message.width) / 2);
    this.messageUntil = this.scene.time.now + ms;
  }

  draw(id: string, course: Course): void {
    const n = `${this.scene.courseIndex + 1}/${TEST_COURSES.length}`;
    this.drawStatusHud();
    const cur = this.scene.runMode ? session.run?.current : null;
    const label = cur
      ? cur.arena
        ? `RUN #${session.run!.seed}  REGION ${session.run!.region}  ${BOSSES.get(cur.boss ?? '')?.name.toUpperCase() ?? 'BOSS'}  ARENA: ${ARENAS.get(cur.arena)!.name.toUpperCase()} (${ARENAS.get(cur.arena)!.gimmick.toUpperCase()})`
        : `RUN #${session.run!.seed}  REGION ${session.run!.region}  ${cur.type === 'hard' ? 'HARD COURSE' : 'COURSE'}  ROW ${cur.row}  BUDGET ${cur.budget}`
      : this.scene.practiceMode
        ? 'PRACTICE GREEN: NOTHING COUNTS. YOUR GEAR WORKS. ESC: BACK TO TOWN'
        : `${n} ${course.name}`;
    pixelText(this.scene, shared.manifest, 2, 2, label, { color: UI_TEXT, background: UI_BG })
      .setScrollFactor(0)
      .setDepth(HUD_DEPTH)
      .setName(`hud-${id}`);
    const lines = [
      'MOUSE: PULL BACK TO PLAN, HOLD TO CHARGE  KEYS: ARROWS/WASD AIM+POWER, HOLD SPACE TO CHARGE',
      'T: GROUND/LOFT  Z/X: SPIN  Q/E: CURVE  SPACE IN FLIGHT: BOOST  F: ABILITY  ESC: RE-PLAN',
      this.scene.runMode
        ? 'IJKL: PAN  C: CENTRE  O: OVERVIEW  G: DEBUG  U: TEST PANEL  Y: BOT PLAYS  H: HELP'
        : 'IJKL: PAN  C: CENTRE  O: OVERVIEW  N: COURSE  7: RUN  R: RESTART  G: DEBUG  U: PANEL  Y: BOT',
      ...(!this.scene.runMode && TEST_COURSES[this.scene.courseIndex]?.id === GENERATED_ID ? ['GENERATED: BRACKET KEYS: BUDGET -/+2  V: SEED VIEWER  B: WATCH THE BOT  ENTER AFTER A WIN: NEXT'] : []),
    ];
    this.helpHud = lines.map((l, i) =>
      pixelText(this.scene, shared.manifest, 2, VIEW_HEIGHT - 7 * (lines.length - i) - 1, l, { color: UI_DIM, background: UI_BG })
        .setScrollFactor(0)
        .setDepth(HUD_DEPTH)
        .setVisible(settings.help),
    );
  }

  showErrors(id: string, errors: string[]): void {
    const lines = [`COURSE "${id}" HAS ERRORS:`, ...errors.slice(0, 20).map((e) => `- ${e}`)];
    // Wrap long lines to fit the screen (4 px per character).
    const max = Math.floor((VIEW_WIDTH - 6) / 4);
    const wrapped = lines.flatMap((l) => l.match(new RegExp(`.{1,${max}}`, 'gu')) ?? ['']);
    pixelText(this.scene, shared.manifest, 2, 2, wrapped.join('\n'), { color: 0xff8080, background: UI_BG }).setScrollFactor(0);
    console.error(`Course ${id} failed its schema check:\n${errors.join('\n')}`);
  }
}
