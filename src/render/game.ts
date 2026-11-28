import Phaser from 'phaser';
import './pixelStrokes';
import { CourseScene } from './CourseScene';
import { MapScene } from './MapScene';
import { TownScene } from './TownScene';
import { BurrowScene } from './BurrowScene';
import { PlaceScene } from './PlaceScene';
import { LIGHT_B, RENDER_SCALE, VIEW_HEIGHT, VIEW_WIDTH, integerScale, setRenderScale } from './config';

export function startGame(parent: HTMLElement): Phaser.Game {
  const game = new Phaser.Game({
    type: Phaser.AUTO,
    parent,
    // Option B: the canvas is the screen's size; each camera scales the art by RENDER_SCALE (config.ts).
    width: VIEW_WIDTH * RENDER_SCALE,
    height: VIEW_HEIGHT * RENDER_SCALE,
    backgroundColor: '#1d2b53',
    pixelArt: true,
    scale: {
      mode: Phaser.Scale.NONE,
      autoCenter: Phaser.Scale.CENTER_BOTH,
      zoom: LIGHT_B ? 1 : integerScale(window.innerWidth, window.innerHeight),
    },
    // Milestone 7: the game opens on the Burrow (owner, 2026-11-17, question 9).
    scene: [BurrowScene, CourseScene, MapScene, TownScene, PlaceScene],
  });

  window.addEventListener('resize', () => {
    const scale = integerScale(window.innerWidth, window.innerHeight);
    if (!LIGHT_B) {
      game.scale.setZoom(scale);
      return;
    }
    // Option B: resize the canvas and rescale every running scene's camera by the same factor.
    if (scale === RENDER_SCALE) return;
    const factor = scale / RENDER_SCALE;
    setRenderScale(scale);
    game.scale.resize(VIEW_WIDTH * scale, VIEW_HEIGHT * scale);
    for (const scene of game.scene.getScenes(true)) {
      const cam = scene.cameras.main;
      cam.setSize(VIEW_WIDTH * scale, VIEW_HEIGHT * scale).setZoom(cam.zoom * factor);
    }
  });

  return game;
}
