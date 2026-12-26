import type Phaser from 'phaser';
import { SURFACES } from '../../content/surfaces';
import type { Course } from '../../sim/course';
import { STEP_HEIGHT } from '../../content/tuning';
import { groundAt } from '../../sim/ball';
import { OBJECTS } from '../../content/objects';
import { shared } from '../shared';
import { pickTile, project } from '../iso';
import { pixelText } from '../pixelText';
import { VIEW_HEIGHT, VIEW_WIDTH } from '../config';
import type { CourseScene } from '../CourseScene';
import { HUD_DEPTH, OVERLAY_DEPTH, UI_TEXT, UI_BG, GRID_LINE, GOOD, DEBUG_OUTER, DEBUG_INNER, DEBUG_PATH, DEBUG_ZONE } from './palette';
import { gen } from './courseSetup';

/** Debug overlay modes, cycled with the G key. */
export const DEBUG_MODES = ['off', 'coords', 'heights', 'surfaces', 'areas'] as const;
export type DebugMode = (typeof DEBUG_MODES)[number];

/**
 * The debug overlay (G key): tile coordinates, heights, surfaces or generated
 * areas, the tile under the mouse, and the radii and paths of moving things.
 */
export class DebugOverlay {
  private readonly scene: CourseScene;
  mode: DebugMode = 'off';
  private overlay: Phaser.GameObjects.GameObject[] = [];
  private hoverPanel: Phaser.GameObjects.Container | null = null;
  private hoverKey = '';
  private moving!: Phaser.GameObjects.Graphics;

  constructor(scene: CourseScene) {
    this.scene = scene;
  }

  create(): void {
    this.moving = this.scene.add.graphics().setDepth(OVERLAY_DEPTH - 2);
  }

  /** Debug overlay parts that move: radii, paths, Snatchwing grab zones. Redrawn every frame while debug is on. */
  drawMoving(): void {
    const g = this.moving;
    g.clear();
    if (this.mode === 'off' || !this.scene.course) return;
    const ring = (x: number, y: number, r: number, color: number, dashed: boolean) => {
      const h = (groundAt(this.scene.course!, x, y)?.h ?? 0) / STEP_HEIGHT;
      g.lineStyle(1, color, 0.9);
      const n = 48;
      for (let i = 0; i < n; i++) {
        if (dashed && i % 2) continue;
        const a0 = (i / n) * Math.PI * 2;
        const a1 = ((i + 1) / n) * Math.PI * 2;
        const p = project(x + Math.cos(a0) * r, y + Math.sin(a0) * r, h);
        const q = project(x + Math.cos(a1) * r, y + Math.sin(a1) * r, h);
        g.lineBetween(p.x, p.y, q.x, q.y);
      }
    };
    const path = (pts: readonly { x: number; y: number }[]) => {
      g.lineStyle(1, DEBUG_PATH, 0.8);
      const sp = pts.map((q) => project(q.x, q.y, (groundAt(this.scene.course!, q.x, q.y)?.h ?? 0) / STEP_HEIGHT));
      for (let i = 1; i < sp.length; i++) g.lineBetween(sp[i - 1]!.x, sp[i - 1]!.y, sp[i]!.x, sp[i]!.y);
    };
    for (const e of this.scene.play.enemies) {
      if (e.defeated) continue;
      const outer = e.stats.get('outerRadius');
      const inner = e.stats.get('innerRadius');
      if (outer > 0) ring(e.x, e.y, outer, DEBUG_OUTER, false);
      if (inner > 0) ring(e.x, e.y, inner, DEBUG_INNER, true);
      if (e.path) path(e.path.pts);
      if (e.lobTarget) ring(e.lobTarget.x, e.lobTarget.y, 0.75, DEBUG_INNER, false);
    }
    for (const m of this.scene.play.movers) if (m.path) path(m.path.pts);
    for (const c of this.scene.play.snatchers) {
      if (c.path) path(c.path.pts);
      const h = (groundAt(this.scene.course, c.x, c.y)?.h ?? 0) / STEP_HEIGHT;
      const top = c.def.grabHeight / STEP_HEIGHT;
      g.lineStyle(1, DEBUG_ZONE, 0.9);
      const corners = [
        [c.x - c.def.half, c.y - c.def.half],
        [c.x + c.def.half, c.y - c.def.half],
        [c.x + c.def.half, c.y + c.def.half],
        [c.x - c.def.half, c.y + c.def.half],
      ] as const;
      for (const lvl of [h, h + top]) {
        for (let i = 0; i < 4; i++) {
          const p = project(corners[i]![0], corners[i]![1], lvl);
          const q = project(corners[(i + 1) % 4]![0], corners[(i + 1) % 4]![1], lvl);
          g.lineBetween(p.x, p.y, q.x, q.y);
        }
      }
    }
  }

  cycle(): void {
    this.mode = DEBUG_MODES[(DEBUG_MODES.indexOf(this.mode) + 1) % DEBUG_MODES.length]!;
    this.draw();
  }

  draw(): void {
    for (const o of this.overlay) o.destroy();
    this.overlay = [];
    this.hoverKey = '';
    this.hoverPanel?.destroy();
    this.hoverPanel = null;
    const course = this.scene.course;
    if (!course || this.mode === 'off') return;

    const g = this.scene.add.graphics().setDepth(OVERLAY_DEPTH);
    g.lineStyle(1, GRID_LINE, 0.35);
    this.overlay.push(g);

    for (const t of course.tiles) {
      if (!t) continue;
      const [nw, ne, se, sw] = t.corners;
      const pts = [project(t.x, t.y, nw), project(t.x + 1, t.y, ne), project(t.x + 1, t.y + 1, se), project(t.x, t.y + 1, sw)];
      g.beginPath();
      g.moveTo(pts[0]!.x, pts[0]!.y);
      for (const p of pts.slice(1)) g.lineTo(p.x, p.y);
      g.closePath();
      g.strokePath();
      const c = project(t.x + 0.5, t.y + 0.5, (nw + ne + se + sw) / 4);

      if (this.mode === 'coords') {
        this.label(`${t.x},${t.y}`, c.x, c.y);
      } else if (this.mode === 'heights') {
        // Flat tiles show one height; sloped tiles show their four corners (nw ne se sw).
        this.label(t.shape === '0000' ? String(t.base) : t.corners.join(''), c.x, c.y);
      } else if (this.mode === 'surfaces') {
        this.label((SURFACES.get(t.surface)?.name ?? t.surface).slice(0, 3), c.x, c.y);
      }
    }
    if (this.mode === 'areas') this.drawAreas(course);
    const mode = pixelText(this.scene, shared.manifest, VIEW_WIDTH - 2, 2, `DEBUG: ${this.mode}`, { color: 0xf8e048, background: UI_BG })
      .setScrollFactor(0)
      .setDepth(HUD_DEPTH);
    mode.x -= mode.width;
    this.overlay.push(mode);
  }

  /**
   * Debug mode "areas" (generated courses, Milestone 5b): the outline and name of
   * every area, passage and pocket along the journey, and how the budget was spent.
   */
  private drawAreas(course: Course): void {
    const meta = this.scene.isGenerated ? gen.last?.result.meta : null;
    if (!meta) {
      const t = pixelText(this.scene, shared.manifest, 2, 22, 'AREAS: ONLY FOR GENERATED COURSES (KEY 6)', { color: 0xf8e048, background: UI_BG }).setScrollFactor(0).setDepth(HUD_DEPTH);
      this.overlay.push(t);
      return;
    }
    const g = this.scene.add.graphics().setDepth(OVERLAY_DEPTH + 1);
    this.overlay.push(g);
    meta.terrain.regions.forEach((r, i) => {
      const { x, y, w, h } = r.rect;
      const mid = course.tiles[Math.floor(y + h / 2) * course.width + Math.floor(x + w / 2)];
      const z = mid ? Math.min(...mid.corners) : 0;
      g.lineStyle(1, r.kind === 'area' ? DEBUG_OUTER : r.kind === 'passage' ? DEBUG_PATH : GOOD, 0.9);
      const pts = [project(x, y, z), project(x + w, y, z), project(x + w, y + h, z), project(x, y + h, z)];
      g.beginPath();
      g.moveTo(pts[0]!.x, pts[0]!.y);
      for (const p of pts.slice(1)) g.lineTo(p.x, p.y);
      g.closePath();
      g.strokePath();
      const c = project(x + w / 2, y + h / 2, z);
      const name = `${r.kind === 'area' ? `${r.order + 1} ` : ''}${r.name}${r.steep ? ' STEEP' : ''}`.toUpperCase();
      const t = pixelText(this.scene, shared.manifest, 0, 0, name, { color: r.kind === 'area' ? DEBUG_OUTER : DEBUG_PATH, background: UI_BG, padding: 0 }).setDepth(OVERLAY_DEPTH + 2);
      t.setPosition(Math.round(c.x - t.width / 2), Math.round(c.y - 4));
      this.overlay.push(t);
      void i;
    });
    const s = meta.spend;
    const info = pixelText(this.scene, shared.manifest, 2, 22, `BUDGET ${meta.budget}: TERRAIN ${s.terrain}  ENEMIES ${s.enemies}  OBSTACLES ${s.obstacles}  HAZARDS ${s.hazards}`, {
      color: 0xf8e048,
      background: UI_BG,
    })
      .setScrollFactor(0)
      .setDepth(HUD_DEPTH);
    this.overlay.push(info);
  }

  private label(text: string, cx: number, cy: number): void {
    const t = pixelText(this.scene, shared.manifest, 0, 0, text, { color: UI_TEXT, background: UI_BG, padding: 0 }).setDepth(OVERLAY_DEPTH + 1);
    t.setPosition(Math.round(cx - t.width / 2), Math.round(cy - t.height / 2));
    this.overlay.push(t);
  }

  /** In debug mode, show details of the tile under the mouse. */
  updateHover(): void {
    if (!this.scene.course || this.mode === 'off') return;
    const p = this.scene.input.activePointer;
    const world = this.scene.cameras.main.getWorldPoint(p.x, p.y);
    const t = pickTile(this.scene.course, world.x, world.y);
    const key = t ? `${t.x},${t.y}` : 'none';
    if (key === this.hoverKey) return;
    this.hoverKey = key;
    this.hoverPanel?.destroy();
    if (!t) {
      this.hoverPanel = null;
      return;
    }
    const surface = SURFACES.get(t.surface)?.name ?? t.surface;
    const extra = [t.dir ? `DIR ${t.dir}` : '', t.link ? `LINK ${t.link}` : ''].filter(Boolean).join(' ');
    const obj = this.scene.course.objects.find((o) => o.x === t.x && o.y === t.y);
    const objText = obj ? `  OBJ ${OBJECTS.get(obj.id)?.name ?? obj.id}` : '';
    const text = `TILE ${t.x},${t.y}  ${surface}  CORNERS ${t.corners.join(' ')}  SHAPE ${t.shape}${extra ? '  ' + extra : ''}${objText}`;
    this.hoverPanel = pixelText(this.scene, shared.manifest, 2, VIEW_HEIGHT - 30, text, { color: 0xf8e048, background: UI_BG })
      .setScrollFactor(0)
      .setDepth(HUD_DEPTH);
  }
}
