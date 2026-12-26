/**
 * Course rules: the public face of this folder. Code outside src/sim/play/
 * imports from here (or through src/sim/play.ts), never from the files inside.
 */
export {
  type StatusState,
  type PathRun,
  type EnemyState,
  type CoilLine,
  type CoilState,
  type BlastState,
  type PickupState,
  type GearItemState,
  type BlockerState,
  type MoverState,
  type SwitchState,
  type DrawbridgeState,
  type BreakableState,
  type CloudState,
  type FlagState,
  type SeedState,
  type SteerState,
  type TornadoState,
  type PlayEvent,
  type RollEffect,
  type PlayStatus,
  type Phase,
  type PlayState,
  type PlayOptions,
  type Loadout,
  type TickInput,
  pathAt,
  type RailPiece,
  railTileSet,
  hasBoss,
  floatOf,
  ballNow,
  inWater,
  isImmune,
  shellIsOpen,
  isBoss,
  drainLog,
} from './state.ts';
export { gearFx, gearFxItems, equipGear, shieldsLeft, wheelFor, decideFood, settleFood } from './gear.ts';
export { applyEnemyStatus, applyBallStatus } from './statuses.ts';
export { hitDamage } from './combat.ts';
export { rollSpeedFor, lobSpeedFor } from './enemies.ts';
export { debugBossHealth, bossPhaseIndex } from './bosses/index.ts';
export {
  type CoilRect,
  coilRect,
  coilRectOf,
  coilEdgeLength,
  coilCorners,
  coilEdgePoint,
  coilEdgeCoord,
  coilSegmentLength,
  coilSegmentAt,
  coilSegmentStart,
  coilSoft,
  coilNextTurn,
  inLegRing,
} from './bosses/coil.ts';
export { canUseAbility, useAbility } from './abilities.ts';
export { canShoot, takeShot, type Preview, previewShot } from './turns.ts';
export { createPlay, debugWin, courseModModifiers, tick, stepPlay, runShot, clonePlay, wait } from './tick.ts';
