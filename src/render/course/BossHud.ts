import type Phaser from 'phaser';
import { STEP_HEIGHT } from '../../content/tuning';
import { groundAt } from '../../sim/ball';
import { isBoss, coilNextTurn } from '../../sim/play';
import { OBJECTS } from '../../content/objects';
import { BOSSES } from '../../content/bosses';
import { LAST_REGION } from '../../content/run';
import { shared } from '../shared';
import { project } from '../iso';
import { pixelText } from '../pixelText';
import { VIEW_HEIGHT, VIEW_WIDTH } from '../config';
import type { CourseScene } from '../CourseScene';
import { HUD_DEPTH, OVERLAY_DEPTH, UI_TEXT, UI_DIM, UI_BG, METER_BG, GOOD, BOSS_BAR, SLAM_RING, BAD, GUIDE_WARN } from './palette';

/** Boss fights (Milestone 7): the health bar, the slam ring on the ground, and the introduction card. */
export class BossHud {
  private readonly scene: CourseScene;
  private bar: Phaser.GameObjects.Container | null = null;
  private key = '';
  private slamGfx: Phaser.GameObjects.Graphics | null = null;

  constructor(scene: CourseScene) {
    this.scene = scene;
  }

  reset(): void {
    this.slamGfx = null;
    this.bar = null;
    this.key = '';
  }

  draw(): void {
    const boss = this.scene.play.enemies.find((e) => isBoss(e));
    if (!boss) return;
    const full = boss.stats.get('health');
    const next = boss.coil && !boss.defeated ? coilNextTurn(boss) : null;
    const key = `${boss.health},${boss.defeated},${boss.phase},${next}`;
    if (key !== this.key) {
      this.key = key;
      this.bar?.destroy();
      const w = 160;
      const x = Math.round((VIEW_WIDTH - w) / 2);
      const c = this.scene.add.container(x, 32).setScrollFactor(0).setDepth(HUD_DEPTH);
      c.add(this.scene.add.rectangle(0, 0, w, 15, UI_BG, 0.9).setOrigin(0, 0));
      c.add(pixelText(this.scene, shared.manifest, 3, 2, `${boss.def.name.toUpperCase()}  ${boss.defeated ? 'BEATEN!' : `PHASE ${boss.phase + 1}`}`, { color: boss.defeated ? GOOD : BAD }));
      const g = this.scene.add.graphics();
      g.fillStyle(METER_BG, 1).fillRect(3, 10, w - 6, 3);
      g.fillStyle(BOSS_BAR, 1).fillRect(3, 10, Math.round(((w - 6) * boss.health) / full), 3);
      // Phase marks at 2/3 and 1/3.
      g.fillStyle(0xf8f8f8, 1);
      for (const f of [2 / 3, 1 / 3]) g.fillRect(3 + Math.round((w - 6) * f), 9, 1, 5);
      c.add(g);
      c.add(pixelText(this.scene, shared.manifest, w - 30, 2, `${boss.health}/${full}`, { color: UI_TEXT }));
      // Round 4: what the centipede does on its next turn, so the player can plan where to stop.
      if (next) {
        // Below the line where messages pop up (y 46), so the two never cover each other.
        c.add(this.scene.add.rectangle(0, 25, w, 9, UI_BG, 0.9).setOrigin(0, 0));
        c.add(pixelText(this.scene, shared.manifest, 3, 26, next === 'sweep' ? 'NEXT: SWEEP (KEEP OUT OF THE RED RING)' : 'NEXT: SPIKES (KEEP OFF THE RED LINES)', { color: GUIDE_WARN }));
      }
      this.bar = c;
    }
    // The slam ring on the ground: an ellipse in screen space round the marked spot.
    if (!this.slamGfx) this.slamGfx = this.scene.add.graphics();
    const g = this.slamGfx;
    g.clear();
    const m = boss.slamMark;
    if (!m || boss.defeated) return;
    const z = groundAt(this.scene.play.course, m.x, m.y)?.h ?? 0;
    const p = project(m.x, m.y, z / STEP_HEIGHT);
    const pulse = 0.55 + 0.45 * Math.abs(Math.sin(this.scene.time.now / 180));
    // One tile is 32 pixels wide and 16 high on screen; the ring's radius is in tiles along each grid axis.
    const rx = m.r * 16 * Math.SQRT2;
    const ry = m.r * 8 * Math.SQRT2;
    // Above every floor tile it spans (a ring covers several tiles), below the Snatchwings and the HUD.
    g.setDepth(OVERLAY_DEPTH - 30);
    g.lineStyle(2, SLAM_RING, pulse).strokeEllipse(Math.round(p.x), Math.round(p.y), rx * 2, ry * 2);
    g.fillStyle(SLAM_RING, 0.12 * pulse).fillEllipse(Math.round(p.x), Math.round(p.y), rx * 2, ry * 2);
  }

  /**
   * The boss's introduction (owner, 2026-11-19; Milestone 8 sheet section
   * 10c): a pop-up card with the boss, its name, its title and the region,
   * for about 3 seconds; any key skips it (and does nothing else). A
   * placeholder for the Milestone 9 cutscene.
   */
  showIntro(bossId: string, region: number): void {
    const def = BOSSES.get(bossId);
    const enemy = OBJECTS.get(bossId);
    if (!def || enemy?.kind !== 'enemy') return;
    const w = 220;
    const h = 120;
    const c = this.scene.add.container(Math.round((VIEW_WIDTH - w) / 2), Math.round((VIEW_HEIGHT - h) / 2)).setScrollFactor(0).setDepth(HUD_DEPTH + 100);
    c.add(this.scene.add.rectangle(0, 0, w, h, UI_BG, 0.96).setOrigin(0, 0).setStrokeStyle(2, BOSS_BAR));
    const endless = region > LAST_REGION;
    const head = endless ? `ENDLESS MODE - REGION ${region}` : region === LAST_REGION ? `REGION ${region} - THE FINAL BOSS` : `REGION ${region} BOSS`;
    const top = pixelText(this.scene, shared.manifest, 0, 8, head, { color: UI_DIM });
    top.setX(Math.round((w - top.width) / 2));
    c.add(top);
    const img = this.scene.world.makeSprite(enemy.sprite, shared.manifest.sprites[enemy.sprite]!.frames[0]!).setPosition(w / 2, 72).setScale(1.5);
    c.add(img);
    const name = pixelText(this.scene, shared.manifest, 0, 84, def.name.toUpperCase(), { color: BOSS_BAR });
    name.setX(Math.round((w - name.width) / 2));
    c.add(name);
    const title = pixelText(this.scene, shared.manifest, 0, 94, def.title.toUpperCase(), { color: UI_TEXT });
    title.setX(Math.round((w - title.width) / 2));
    c.add(title);
    const hint = pixelText(this.scene, shared.manifest, 0, 108, 'ANY KEY', { color: UI_DIM });
    hint.setX(Math.round((w - hint.width) / 2));
    c.add(hint);
    this.scene.tweens.add({ targets: img, y: 68, duration: 500, yoyo: true, repeat: -1 });
    let closed = false;
    const close = () => {
      if (closed) return;
      closed = true;
      window.removeEventListener('keydown', onKey, true);
      c.destroy();
    };
    // Caught before the game sees it, so the key that closes the card does nothing else.
    const onKey = (ev: KeyboardEvent) => {
      ev.stopImmediatePropagation();
      close();
    };
    window.addEventListener('keydown', onKey, true);
    this.scene.time.delayedCall(3000, close);
    this.scene.events.once('shutdown', close);
  }
}
