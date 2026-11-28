import Phaser from 'phaser';
import { CourseScene } from './CourseScene';
import { MapScene } from './MapScene';
import { TownScene } from './TownScene';
import { BurrowScene } from './BurrowScene';
import { PlaceScene } from './PlaceScene';
import { LIGHT_B, RENDER_SCALE, VIEW_HEIGHT, VIEW_WIDTH, integerScale } from './config';

export function startGame(parent: HTMLElement): Phaser.Game {
  const game = new Phaser.Game({
    type: Phaser.AUTO,
    parent,
    // Option B prototype: the canvas is the screen's size; the camera scales the art by RENDER_SCALE.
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

  if (!LIGHT_B) {
    window.addEventListener('resize', () => {
      game.scale.setZoom(integerScale(window.innerWidth, window.innerHeight));
    });
  }

  return game;
}
