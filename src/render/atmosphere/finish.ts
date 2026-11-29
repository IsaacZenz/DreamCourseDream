/**
 * Round 9L step B4 (option B): the camera's finish over the whole picture except
 * the HUD: colour grade, vignette and (to try) tilt-shift. Display only.
 *
 * How: Phaser draws each camera's picture and can run "filters" over it. The
 * game picture is the main camera; a second camera, added here, draws only the
 * HUD on top, so the grade, vignette and blur never touch the HUD's text and
 * boxes. Just before each frame is drawn, every object is told which camera
 * draws it (HUD or game), so things added later are sorted too.
 */
import Phaser from 'phaser';
import type { GradeB } from '../../content/atmosphere';
import { gradeMatrix } from './grade';
import { RENDER_SCALE } from '../config';

export class CameraFinish {
  private readonly scene: Phaser.Scene;
  private readonly hudCam: Phaser.Cameras.Scene2D.Camera;
  private readonly grade: Phaser.Filters.ColorMatrix;
  private readonly vignette: Phaser.Filters.Vignette;
  private readonly tilt: Phaser.Filters.Bokeh;
  private readonly isHud: (o: Phaser.GameObjects.GameObject) => boolean;
  private readonly onPreRender = () => this.sortCameras();

  constructor(scene: Phaser.Scene, isHud: (o: Phaser.GameObjects.GameObject) => boolean) {
    this.scene = scene;
    this.isHud = isHud;
    const main = scene.cameras.main;
    this.hudCam = scene.cameras.add(0, 0, main.width, main.height, false, 'hud');
    this.hudCam.setOrigin(0, 0).setZoom(RENDER_SCALE);
    // In this order: the blur first (Phaser's blur leaves every pixel see-through, so the grade
    // after it makes them solid again), then the grade, then the vignette. The blur grows with the
    // distance from the middle row only (no sideways blur), gently, so the middle of the screen
    // stays sharp and the top and bottom soften (sheet: top 20%, bottom 10%). No "contrast" or
    // "amount": Phaser's bokeh would square the colours and boost bright ones; this is a plain blur.
    this.tilt = main.filters.external.addTiltShift(0.22, 0, 0, 0, 1, 1);
    this.tilt.setActive(false);
    this.grade = main.filters.external.addColorMatrix();
    this.vignette = main.filters.external.addVignette(0.5, 0.5, 0.75, 0);
    scene.events.on(Phaser.Scenes.Events.PRE_RENDER, this.onPreRender);
    scene.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.destroy());
  }

  destroy(): void {
    this.scene.events.off(Phaser.Scenes.Events.PRE_RENDER, this.onPreRender);
  }

  /** This frame's finish; null switches it off (the picture as drawn). */
  update(g: GradeB | null, tiltShift: boolean): void {
    const main = this.scene.cameras.main;
    // The HUD camera follows the screen's size (the window can be resized).
    if (this.hudCam.width !== main.width || this.hudCam.height !== main.height) this.hudCam.setSize(main.width, main.height);
    if (this.hudCam.zoom !== RENDER_SCALE) this.hudCam.setZoom(RENDER_SCALE);
    this.grade.setActive(!!g);
    this.vignette.setActive(!!g && g.vignette > 0);
    if (g) {
      this.grade.colorMatrix.set(gradeMatrix(g));
      this.vignette.strength = g.vignette;
    }
    this.tilt.setActive(!!g && tiltShift);
  }

  /** Each object is drawn by one camera: the HUD by the HUD camera, the rest by the game camera. */
  private sortCameras(): void {
    const main = this.scene.cameras.main;
    for (const o of this.scene.children.list) {
      (o as unknown as { cameraFilter: number }).cameraFilter = this.isHud(o) ? main.id : this.hudCam.id;
    }
  }
}
