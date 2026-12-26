import { botBrain, watchBotConfig, type BotMove } from '../../gen/bot';
import { canShoot, previewShot, type Preview } from '../../sim/play';
import { getPanel, getTuning } from '../shared';
import type { CourseScene } from '../CourseScene';
import { BAD } from './palette';

/** How fast the bot replays (B key), as a multiple of real time. */
const WATCH_SPEED = 2;
/** The bot's next shot is drawn this long before it is taken, in ms. */
const WATCH_PREVIEW = 700;

/**
 * Plays the course instead of the player, in two ways:
 * - a recorded game (B key): each shot on exactly the clock step it was first
 *   taken on. The game is a plain list of clock steps and shots, the same shape
 *   as a golden tape's `moves` (src/sim/tape.ts), so `start` can take a tape's
 *   moves too, once something loads a tape's course.
 * - the bot thinking live (Y key): it picks each shot from where the game is.
 */
export class ReplayDriver {
  private readonly scene: CourseScene;
  /** Bot replay (B key): its shots still to take, and when the next one fires. */
  watching = false;
  private moves: readonly BotMove[] = [];
  private next = 0;
  private showUntil = 0;
  private brain: ReturnType<typeof botBrain> | null = null;
  private thinkUntil = 0;

  constructor(scene: CourseScene) {
    this.scene = scene;
  }

  /**
   * The bot plays (owner, 2026-11-21): while it is on (Y, or the U panel), the
   * course check's bot takes every shot of the real game from where it is,
   * so you can watch it. It thinks for a moment first (the game pauses while
   * it tries shots in its head), and answers the food card by stashing.
   */
  botTurn(): void {
    const on = getPanel().botPlays;
    if (!on || !this.scene.play || this.watching || this.scene.play.status !== 'playing') {
      this.brain = null;
      this.thinkUntil = 0;
      return;
    }
    if (!canShoot(this.scene.play) || this.scene.shot.phase === 'flight' || this.scene.hud.foodCard) return;
    if (!this.brain) this.brain = botBrain(this.scene.course!, getTuning(), watchBotConfig());
    // Show "thinking" for a moment (and let that frame draw) before the pause while it tries shots.
    if (!this.thinkUntil) {
      this.thinkUntil = this.scene.time.now + 600;
      this.scene.hud.showMessage('BOT THINKING...', 0x80c8ff);
      return;
    }
    if (this.scene.time.now < this.thinkUntil) return;
    this.thinkUntil = 0;
    const pick = this.brain.choose(this.scene.play);
    if (!pick.chosen) {
      getPanel().setBotPlays(false);
      this.scene.hud.showMessage(`BOT STOPPED: ${pick.reason.toUpperCase()}`, BAD);
      return;
    }
    this.scene.shot.fire(pick.chosen.cmd);
  }

  /** How many times real speed the world runs at. */
  get speed(): number {
    return this.watching ? WATCH_SPEED : 1;
  }

  /**
   * Before each step: take the replay's next shot on exactly the clock step it
   * was taken on. True while the world must wait, showing the shot first.
   */
  holds(): boolean {
    const move = this.watching && canShoot(this.scene.play) ? this.moves[this.next] : undefined;
    if (!move) return false;
    if (move.clock !== this.scene.play.clock) {
      this.watching = false;
      this.scene.hud.showMessage('BOT REPLAY OUT OF STEP', BAD);
      return false;
    }
    // Show the shot it chose first; the world waits meanwhile, so the replay stays in step.
    if (!this.showUntil) this.showUntil = this.scene.time.now + WATCH_PREVIEW / WATCH_SPEED;
    if (this.scene.time.now < this.showUntil) return true;
    this.showUntil = 0;
    this.next++;
    this.scene.shot.fire(move.cmd);
    return false;
  }

  /** The aim guide for the shot about to be replayed (null: none is waiting). */
  preview(): Preview | null {
    const next = this.showUntil ? this.moves[this.next] : undefined;
    return next ? previewShot(this.scene.play, next.cmd) : null;
  }

  /** Start the recorded game, if one was asked for (`watching`). Null: this course has none. */
  start(moves: readonly BotMove[] | null): void {
    this.moves = this.watching && moves ? moves : [];
    this.next = 0;
    this.showUntil = 0;
    if (this.watching) this.scene.hud.showMessage(moves ? 'WATCHING THE BOT' : 'NO BOT GAME TO WATCH', 0x80c8ff);
    if (!moves) this.watching = false;
  }
}
