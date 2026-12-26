/**
 * Course rules: what a course in play is made of. Every type in this folder,
 * the paths things walk, and small read-only questions about the state (where
 * is the ball, is this enemy hidden). It imports nothing else from this folder,
 * so every other file can use it.
 */
import type { CharacterDef } from '../../content/characters.ts';
import type { TraitId } from '../../content/enemyMods.ts';
import type { GearCategory, GearSlots } from '../../content/gear.ts';
import type { CourseMod } from '../../content/modifiers.ts';
import {
  type BlockerDef,
  type BreakableDef,
  type DrawbridgeDef,
  type Element,
  type EnemyDef,
  type FlagDef,
  type MoverDef,
  OBJECTS,
  type ObjectShape,
  type PickupDef,
  type Side,
  type SnatcherDef,
  type SwitchDef,
} from '../../content/objects.ts';
import { BOSS_TIER } from '../../content/rules.ts';
import { type Direction, DIRECTION_VECTORS, SURFACES } from '../../content/surfaces.ts';
import { STEPS_PER_SECOND, type Tuning } from '../../content/tuning.ts';
import { type BallState, groundAt, type ShotState, type ShotWorld, surfaceOf } from '../ball.ts';
import { type Course, type CourseObject, type GridPoint, railTileList, railTiles } from '../course.ts';
import type { Rng, Seed } from '../rng.ts';
import type { Modifier, StatSheet } from '../stats.ts';

export const steps = (seconds: number) => Math.round(seconds * STEPS_PER_SECOND);

// ---------------------------------------------------------------------------
// State

export interface StatusState {
  readonly id: string;
  turnsLeft: number;
}

/** A route walked there and back (patrollers, sliding blocks, drifting Snatchwings). */
export interface PathRun {
  /** Points in grid coordinates (tile centres). */
  readonly pts: readonly { x: number; y: number }[];
  readonly total: number;
}

export interface EnemyState {
  readonly uid: string;
  readonly def: EnemyDef;
  readonly place: CourseObject;
  x: number;
  y: number;
  z: number;
  /** Unit vector of the way it faces, on the grid. */
  fx: number;
  fy: number;
  readonly stats: StatSheet;
  health: number;
  defeated: boolean;
  /** Acts on enemy turns from now on. */
  activated: boolean;
  statuses: StatusState[];
  /** World clock step of the last hit that counted, for the hit cooldown. */
  lastHitClock: number;
  /** Ball motion in which its shield was used. */
  shieldMotion: number;
  /** Shot in which its pass-by trigger fired (once per shot). */
  passByShot: number;
  insideInner: boolean;
  /** Rolling (Lunger, Mole): its own physics while it moves. */
  body: ShotState | null;
  bodySpiked: boolean;
  bodyGrabbed: string[];
  /** Patroller route and how far along it (there and back) it has gone. */
  path: PathRun | null;
  pathDist: number;
  vx: number;
  vy: number;
  /** Spitter: where its next seed will land. */
  lobTarget: { x: number; y: number } | null;
  /** Mole: underground under its hill. */
  burrowed: boolean;
  /** Mole: clock step at which it pops out (it was set off and is rumbling), or null. */
  popAt: number | null;
  /** Clock step it last launched, for the Mole's grace time. */
  launchedAt: number;
  surfacedShot: number;
  /** The tile it was last on, so a flag is lowered only when it enters that tile. */
  tileKey: string;
  /** Milestone 7: summoned by a boss (leaves no flag pole; vanishes when the boss is defeated). */
  minion: boolean;
  /** Boss: the ring its next slam lands on, or null. */
  slamMark: { x: number; y: number; r: number } | null;
  /** Boss: its phase (0 = the first), from its health. */
  phase: number;
  /** Boss: hits counted in shot number `hitShot` (bosses take a limited number per shot). */
  hitShot: number;
  hitsInShot: number;
  /** Milestone 8: this enemy's element and what it is weak to and resists (its entry, plus its element's rules). */
  element: Element | null;
  weakTo: Element[];
  resists: Element[];
  weakSpots: Side[];
  guardedSides: Side[];
  shield: boolean;
  /** Milestone 8: rank (0 standard, 1 Veteran, 2 Elite), traits and carried gear, from its course entry. */
  readonly rank: number;
  readonly traits: readonly TraitId[];
  gear: string | null;
  /** Yellow stars it is worth when defeated. */
  readonly stars: number;
  /** Swift: patrol speed multiplier. */
  readonly speedMul: number;
  /** Hurt by a blast (shown with a scorch mark). */
  scorched: boolean;
  /** Milestone 8 bosses: actions taken (for turn-about attacks). */
  bossTurns: number;
  /** Gloamhorn: the way it will charge (shown as an arrow), and when (a clock step) for a same-turn charge. */
  windup: { dx: number; dy: number } | null;
  chargeAt: number | null;
  /** Gloamhorn: its shell is open during the player's shot with this number (or earlier). */
  shellOpenShot: number;
  /** The Brood Queen: where her next acid globs land, and her next soldier ring. */
  globMarks: { x: number; y: number }[];
  ringMark: { x: number; y: number; r: number } | null;
  /** Round 4: the centipede's body round the arena edge, or null for every other enemy. */
  coil: CoilState | null;
}

/** A straight line across the arena (a spike's path), in grid coordinates. */
export interface CoilLine {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

/**
 * Round 4 (sheet docs/plans/milestone-8-round-4.md): the centipede. The body
 * is a closed ring of segments along the map edge; `offset` is how far it has
 * moved along the edge (tiles), so segment k covers the edge from
 * offset + k × length to offset + (k + 1) × length, going round the corners.
 */
export interface CoilState {
  readonly segments: number;
  offset: number;
  /** 1: the way the edge is measured (along x first), -1: the other way. */
  dir: 1 | -1;
  /** Owner, 2026-11-24: tiles in from the map edge (phase 3: the coil tightens by one). */
  inset: number;
  /** Unarmoured segment numbers (they only ever grow). */
  weak: number[];
  /** Owner, 2026-11-24: weak spots that were just hit and have scabbed over: segment -> the centipede's turns left. */
  scabs: Record<number, number>;
  /** Segments with a spine pod that mark and fire spikes. */
  shooters: number[];
  /** Spike paths marked on the last off turn, to fire on the next turn. */
  spikeMarks: CoilLine[];
  /** Owner, 2026-11-24: fired spikes stuck in the ground, and how many of the centipede's turns each has left. */
  quills: { readonly uid: string; readonly x: number; readonly y: number; turnsLeft: number }[];
  quillCount: number;
  /** Phase 3: the head. down, marked (circle shown), up (can be hit), sunk (resting a turn). */
  head: 'down' | 'marked' | 'up' | 'sunk';
  headMark: { x: number; y: number; r: number } | null;
}

/** An Explosive enemy's blast waiting for its fuse (Milestone 8 sheet section 5.1a). */
export interface BlastState {
  readonly uid: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** Clock step it goes off. */
  readonly at: number;
}

export interface PickupState {
  readonly uid: string;
  readonly def: PickupDef;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  taken: boolean;
}

/** A gear item lying on the course (Milestone 6). */
export interface GearItemState {
  readonly uid: string;
  /** Gear id in src/content/gear.ts. */
  readonly item: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  taken: boolean;
  /** A dropped item cannot be picked up again before this clock step. */
  lockUntil: number;
}

export interface BlockerState {
  readonly uid: string;
  readonly def: BlockerDef;
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface MoverState {
  readonly uid: string;
  readonly def: MoverDef;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  readonly shape: ObjectShape;
  readonly path: PathRun | null;
  pathDist: number;
  /** Gates: open now, and seconds into the current open-then-closed cycle. */
  open: boolean;
  timer: number;
  /** Round 2b: a linked gate's switch letter. */
  readonly link: string | null;
}

/** Round 2b: a switch plate. */
export interface SwitchState {
  readonly uid: string;
  readonly def: SwitchDef;
  readonly x: number;
  readonly y: number;
  readonly link: string;
  on: boolean;
}

/** Round 2b: one tile of a drawbridge, up until its switch is pressed. */
export interface DrawbridgeState {
  readonly uid: string;
  readonly def: DrawbridgeDef;
  readonly tx: number;
  readonly ty: number;
  readonly link: string;
  down: boolean;
}

export interface BreakableState {
  readonly uid: string;
  readonly def: BreakableDef;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly tx: number;
  readonly ty: number;
  health: number;
  broken: boolean;
  readonly drops: readonly string[];
  lastHitClock: number;
}

export interface SnatcherState {
  readonly uid: string;
  readonly def: SnatcherDef;
  x: number;
  y: number;
  readonly path: PathRun | null;
  pathDist: number;
}

export interface FlagState {
  readonly uid: string;
  readonly def: FlagDef;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly tx: number;
  readonly ty: number;
  /** Up with its star showing. Lowered by an enemy passing over (owner, 2026-11-14). */
  raised: boolean;
  /** The ball bounces off it only once it has moved clear of it. */
  solid: boolean;
}

export interface SeedState {
  readonly uid: string;
  readonly spitter: string;
  readonly shot: ShotState;
}

/** Round 2b: Gyre (steering) and Drift (floating) while they last, in steps. */
export interface SteerState {
  readonly kind: 'gyre' | 'drift';
  stepsLeft: number;
}

export interface TornadoState {
  stepsLeft: number;
  heading: number;
  readonly speed: number;
  wanderIn: number;
}

/** Things that happened, for the display to show. */
export type PlayEvent =
  | { kind: 'star'; x: number; y: number }
  | { kind: 'heart' }
  | { kind: 'shotOrb' }
  | { kind: 'hit'; enemy: string; damage: number; blocked: boolean }
  | { kind: 'defeat'; enemy: string; stars: number }
  | { kind: 'damage'; amount: number; cause: 'spikes' | 'sunk' | 'out' | 'enemy' | 'seed' | 'grab' | 'slam' | 'burn' | 'blast' | 'charge' | 'bite' | 'ring' | 'quill' | 'sweep' | 'burst' }
  | { kind: 'exitOpen' }
  | { kind: 'recover' }
  | { kind: 'enemyTurn' }
  | { kind: 'returned'; cause: 'sunk' | 'out' | 'stuck' }
  | { kind: 'won' }
  | { kind: 'lost' }
  | { kind: 'trigger'; enemy: string; trigger: 'hit' | 'rest' | 'passBy' }
  | { kind: 'activated'; enemy: string }
  | { kind: 'lobMark'; enemy: string; x: number; y: number }
  | { kind: 'lob'; enemy: string }
  | { kind: 'launch'; enemy: string }
  | { kind: 'surface'; enemy: string }
  | { kind: 'burrow'; enemy: string }
  | { kind: 'rumble'; enemy: string }
  | { kind: 'stunned'; target: string }
  | { kind: 'skip'; enemy: string }
  | { kind: 'flagDown'; flag: string }
  | { kind: 'flagUp'; flag: string }
  | { kind: 'abilityGained'; ability: string; wild: boolean }
  | { kind: 'abilityUsed'; ability: string }
  | { kind: 'crateHit'; uid: string }
  | { kind: 'break'; uid: string; wild: boolean }
  /** A Snatchwing grabbed the ball or a rolling enemy; `fling`: it let go and threw it. */
  | { kind: 'grab'; target: string }
  | { kind: 'fling'; target: string }
  | { kind: 'knocked' }
  /** The ball came to rest in water and stays there (owner, 2026-11-15). */
  | { kind: 'underwater' }
  /** A damaging hit on an enemy: one shot back (owner, 2026-11-15). */
  | { kind: 'bonusShot' }
  /** Fell off the edge: the held ability is lost (owner, 2026-11-15). */
  | { kind: 'abilityLost'; ability: string }
  // Milestone 6: gear.
  /** Rolled over a gear item: it is equipped, and the one it replaced (if any) is left on the ground. */
  | { kind: 'gearEquipped'; item: string; dropped: string | null }
  /** Armour ignored a damage (Lining family, Bastion Plate). */
  | { kind: 'shielded'; item: string }
  /** Armour stopped a kind of damage outright (Cork Plate, Storm Cloak). */
  | { kind: 'resisted'; item: string; cause: string }
  /** Armour hurt back an enemy that hurt the ball (Guard family, Mirror Plate). */
  | { kind: 'thorns'; enemy: string; damage: number }
  /** Phoenix Plate saved the ball and crumbled. */
  | { kind: 'phoenix'; item: string; health: number }
  /** A status other than Stunned took hold on an enemy or (target "ball") on the ball. */
  | { kind: 'status'; target: string; status: string }
  /** A status ended early (fire and ice cancelled, water put out a burn, a chilled enemy was hit). */
  | { kind: 'statusEnd'; target: string; status: string }
  /** Damage from a status at the start of an enemy turn. */
  | { kind: 'statusDamage'; enemy: string; status: string; damage: number }
  /** Thunder Knuckle zapped a second enemy; Sunfire Crown's burst. */
  | { kind: 'chainZap'; enemy: string }
  | { kind: 'burst'; enemy: string }
  /** Health healed by gear during a course (Leech Fang). */
  | { kind: 'healed'; amount: number; item: string }
  /** Echo Shell: this hit counted twice. */
  | { kind: 'echo' }
  // Milestone 7.
  /**
   * A success roll (owner, 2026-11-17): the wheel for one weapon effect. The
   * result is decided here; the display only shows the wheel spinning to it.
   * `respun`: Fortune's Mail spun a failed roll again (this is the second spin).
   */
  | { kind: 'roll'; enemy: string; effect: RollEffect; filled: number; size: number; success: boolean; respun: boolean }
  /** A blue star picked up: carried until deposited at a town or on beating a boss. */
  | { kind: 'blueStar'; x: number; y: number }
  /** An acorn eaten before the course is working: extra slices for this course. */
  | { kind: 'acorn'; item: string; slices: number }
  /** Round 2a (owner, 2026-11-21): food picked up on a course; the player chooses to eat it now or stash it (decideFood). */
  | { kind: 'foodFound'; item: string }
  /** Food eaten on the course: chosen, or at once because the bag was full (`auto`). */
  | { kind: 'foodEaten'; item: string; auto: boolean }
  /** Food put in the bag for later. */
  | { kind: 'foodStashed'; item: string }
  /** Round 2b: a switch was pressed; a drawbridge came down. */
  | { kind: 'switchOn'; link: string; x: number; y: number }
  | { kind: 'bridgeDown'; link: string }
  /** Owner, 2026-11-21: the ball touched a closed gate's spiked top in the air. */
  | { kind: 'gateSpikes' }
  /** A boss marked a ring where its next slam lands (Milestone 7). */
  | { kind: 'slamMark'; enemy: string; x: number; y: number; r: number }
  /** A boss's slam landed; `hit` if the ball was inside the ring on the ground. */
  | { kind: 'slam'; enemy: string; x: number; y: number; r: number; hit: boolean }
  /** A boss summoned a minion. */
  | { kind: 'summon'; boss: string; enemy: string; x: number; y: number }
  /** A boss entered a new phase and shed a plate. */
  | { kind: 'phase'; enemy: string; phase: number }
  /** A minion vanished in a puff (its boss was defeated). */
  | { kind: 'vanish'; enemy: string }
  // Milestone 8.
  /** An Explosive enemy was defeated: its fuse is lit; the blast will reach `r`. */
  | { kind: 'fuse'; enemy: string; x: number; y: number; r: number }
  | { kind: 'blast'; uid: string; x: number; y: number; r: number }
  /** A Splitting enemy let out a small one. */
  | { kind: 'split'; enemy: string; into: string }
  /** A Regenerating enemy healed 1. */
  | { kind: 'regen'; enemy: string }
  /** An enemy dropped the gear it carried. */
  | { kind: 'gearDrop'; enemy: string; item: string }
  /** A Trapjaw turned to face the ball. */
  | { kind: 'turn'; enemy: string }
  /** A Stinkpuff marked the ring it will puff next turn, and puffed (`hit`: the ball was in it). */
  | { kind: 'puffMark'; enemy: string; x: number; y: number; r: number }
  | { kind: 'puff'; enemy: string; x: number; y: number; r: number; hit: boolean }
  /** Frost froze a water tile; frozen water melted (the ball's turns ran out). */
  | { kind: 'freeze'; x: number; y: number }
  | { kind: 'melt'; x: number; y: number }
  /** Static: the field zapped an enemy. */
  | { kind: 'staticZap'; enemy: string }
  /** Gloamhorn: wound up (the arrow), charged, and its shell opened. */
  | { kind: 'windup'; enemy: string; dx: number; dy: number }
  | { kind: 'charge'; enemy: string }
  | { kind: 'shellOpen'; enemy: string }
  /** The Brood Queen: a soldier ring marked round the ball, and landing. */
  | { kind: 'ringMark'; enemy: string; x: number; y: number; r: number }
  | { kind: 'ring'; enemy: string; x: number; y: number; r: number; hit: boolean }
  // Round 4: the centipede.
  /** Spike paths marked for the next turn. */
  | { kind: 'spikeMark'; enemy: string; lines: CoilLine[] }
  /** A spike flew along a line (`marked` false: the head's unwarned spike); `hit` if the ball was on it. */
  | { kind: 'spike'; enemy: string; line: CoilLine; hit: boolean; marked: boolean; stuck?: { x: number; y: number } }
  /** Owner, 2026-11-24: the ball ran into a stuck spike; a weak spot scabbed over; the coil tightened. */
  | { kind: 'quillHit' }
  | { kind: 'scab'; enemy: string; segment: number }
  | { kind: 'tighten'; enemy: string; inset: number }
  /** The leg sweep round the edge; `hit` if the ball was in the leg ring. */
  | { kind: 'sweep'; enemy: string; hit: boolean }
  /** A minion killed by the centipede's own attack. */
  | { kind: 'crushed'; enemy: string; by: 'spike' | 'sweep' | 'head' }
  /** Phase 3: the circle where the head will burst up, the head bursting up, and sinking again. */
  | { kind: 'headMark'; enemy: string; x: number; y: number; r: number }
  | { kind: 'headUp'; enemy: string; x: number; y: number; r: number; hit: boolean }
  | { kind: 'headDown'; enemy: string }
  /** Shell plates fell off these segments (phase change). */
  | { kind: 'plates'; enemy: string; segments: number[] };

/** What a success roll is for: the word shown on the wheel's filled slices. */
export type RollEffect = 'burn' | 'poison' | 'stun' | 'zap' | 'heal' | 'knock' | 'echo';

export type PlayStatus = 'playing' | 'won' | 'lost';

/** aim: waiting for a shot. shot: the player's shot is under way. enemy: enemy turns are running. */
export type Phase = 'aim' | 'shot' | 'enemy';

export interface PlayState {
  /** The course as it is now. Round 2b: a drawbridge coming down swaps in a copy with those tiles changed. */
  course: Course;
  readonly tuning: Tuning;
  readonly seed: string;
  readonly character: CharacterDef;
  readonly stats: StatSheet;
  health: number;
  shots: number;
  /** Yellow stars held (the wallet; spent in shops from Milestone 6). */
  wallet: number;
  /** Stars towards this course's quota. */
  meter: number;
  readonly quota: number;
  /** Once open, the exit stays open (owner, 2026-11-14). */
  exitOpen: boolean;
  /** Milestone 7: a boss course. The exit opens only when the boss is defeated, never from stars. */
  readonly bossExit: boolean;
  /** Where the ball is when it is still. While it moves, see `shot.ball`. */
  ball: BallState;
  /** Where the ball last came to rest on ground that can hold it. */
  restSpot: BallState;
  readonly enemies: EnemyState[];
  readonly pickups: PickupState[];
  readonly blockers: BlockerState[];
  readonly movers: MoverState[];
  /** Round 2b: switches, and the drawbridge tiles waiting for theirs (sheet section 2). */
  readonly switches: SwitchState[];
  readonly drawbridges: DrawbridgeState[];
  /** Links whose switch has been pressed this course ("a" -> true). */
  readonly linksOn: Record<string, boolean>;
  readonly breakables: BreakableState[];
  readonly snatchers: SnatcherState[];
  readonly flags: FlagState[];
  seeds: SeedState[];
  /** Milestone 8: Explosive blasts waiting for their fuse. */
  blasts: BlastState[];
  status: PlayStatus;
  /** Why the course was lost: health ran out, or shots ran out with no naps left (owner, 2026-11-15). */
  lostBy: 'health' | 'shots' | null;
  /** Naps (recover turns) taken on this course (owner, 2026-11-15: two allowed). */
  napsUsed: number;
  phase: Phase;
  /** The ball's motion: the player's shot, or a knock while it was resting. */
  shot: ShotState | null;
  /** Counts every ball motion (shots and knocks), for once-per-shot rules. */
  motion: number;
  /** The ball is moving because something hit it, not because the player shot it. */
  knocked: boolean;
  /** Shots taken on this course. */
  shotNumber: number;
  /** World clock, in steps of 1/120 s. */
  clock: number;
  /** Owner, 2026-11-14: no damage to the ball until this clock step. */
  immuneUntil: number;
  /** The ability held (one slot), and whether it was used this shot. */
  ability: string | null;
  abilityUsed: boolean;
  tornado: TornadoState | null;
  /** Round 2b: Gyre or Drift while it lasts this shot. */
  steering: SteerState | null;
  /** Milestone 8: Frost or Static while it lasts this shot (steps left; Static: enemies it already zapped). */
  aura: { kind: 'frost' | 'static'; stepsLeft: number; zapped: string[] } | null;
  /** The ball's turn (shot number) each frozen tile was last frozen in: that turn does not count towards melting. */
  frozenAt: Record<string, number>;
  ballStatuses: StatusState[];
  /** Milestone 8: water tiles frozen by Frost, "x,y" -> the ball's turns left (owner, 2026-11-18: 2 turns). */
  frozen: Record<string, number>;
  /** Gear held, one per category (Milestone 6). */
  gear: { -readonly [C in GearCategory]: string | null };
  /** Round 3: the second pockets (only the unlocked categories are ever filled). */
  gear2: { -readonly [C in GearCategory]: string | null };
  /** Round 3: the categories with a second pocket unlocked. */
  readonly pockets: readonly GearCategory[];
  /** Gear lying on the course. */
  readonly gearItems: GearItemState[];
  /** Damages ignored by armour on this course (Lining family, Bastion Plate). */
  shieldsUsed: number;
  /** Shot number of the last Echo Shell hit and the last Leech Fang heal (once per shot each). */
  echoShot: number;
  leechShot: number;
  /** Owner, 2026-11-17: extra filled slices on success wheels from acorns this course. */
  acornSlices: number;
  /**
   * Round 2a (owner, 2026-11-21): food picked up on this course. `pending`
   * waits for the player's choice (eat now or stash); `foods` is what was
   * decided, for the run afterwards. `bagRoom` is how many more fit in the bag.
   */
  foodPending: string[];
  foods: { id: string; eaten: boolean }[];
  bagRoom: number;
  /** Round 2b: this course's modifier, for the display. */
  readonly courseMod: CourseMod | null;
  /** Fortune's Mail: failed rolls spun again this course. */
  respinsUsed: number;
  /** Hot Streak Charm: successful rolls in shot number `streakShot`. */
  streakShot: number;
  streak: number;
  /** Blue stars picked up on this course (carried; the run deposits them later). */
  blueStars: number;
  readonly rarityWeights: readonly number[];
  /** Milestone 7: region toughness, for enemies summoned during the course too. */
  readonly enemyModifiers: readonly Modifier[];
  /** Minions summoned so far (for their ids). */
  summoned: number;
  /** Snatchwings that already grabbed the ball in this motion. */
  grabbed: string[];
  /** Ball and rolling things touching right now, so each meeting counts once. */
  touching: string[];
  /** Enemy turns still to run, the one running, its actions left, and the wait before the next action. */
  turnQueue: ('normal' | 'recover')[];
  turn: 'normal' | 'recover' | null;
  turnActions: string[];
  actionWait: number;
  world: ShotWorld;
  /** Guard rail pieces, tile centre to tile centre (Milestone 5b). */
  readonly railPieces: readonly RailPiece[];
  readonly rng: Rng;
  log: PlayEvent[];
}

export interface PlayOptions {
  readonly seed: Seed;
  readonly character?: string;
  /** What the ball brings from the run (Milestone 6). Leave out for a fresh ball. */
  readonly loadout?: Loadout;
  /** Milestone 7 (owner, 2026-11-17): region toughness, a modifier list added to every enemy's stat sheet. */
  readonly enemyModifiers?: readonly Modifier[];
  /** Milestone 7: the boss's health in this region (bosses do not take the region's health toughness). */
  readonly bossHealth?: number;
}

/** The ball's state carried into a course from the run. */
export interface Loadout {
  /** Health at the start, before any heal at the start of the course. Full if left out. */
  readonly health?: number;
  readonly ability?: string | null;
  readonly gear?: GearSlots;
  /** Round 3: the second pockets, and which categories have one. */
  readonly gear2?: GearSlots;
  readonly pockets?: readonly GearCategory[];
  readonly wallet?: number;
  /** Run upgrades: modifiers that last the run. */
  readonly modifiers?: readonly Modifier[];
  /** Round 2a: acorns eaten and still working (ids; the same one twice counts twice). */
  readonly acorns?: readonly string[];
  /** Round 2a: free slots in the food bag. Left out: a full bag's worth. */
  readonly bagRoom?: number;
  /** Round 2b: this course's modifier (wind, low gravity, darkness), or none. The bot plays with it too. */
  readonly courseMod?: CourseMod | null;
  /** Rarity weights (in the order of RARITIES) for things dropped on this course, such as acorns. Region 1's early odds if left out. */
  readonly rarityWeights?: readonly number[];
}

/** What the player does during one step. */
export interface TickInput {
  /** Bounce boost key pressed this step. */
  readonly boost?: boolean;
  /** Ability key pressed this step. */
  readonly ability?: boolean;
  /** Tornado and Gyre steering: -1 left, 1 right, 0 none. */
  readonly steer?: number;
  /** Drift: the direction pressed, in screen terms (x right, y down), each -1, 0 or 1. */
  readonly move?: { readonly x: number; readonly y: number };
}

// ---------------------------------------------------------------------------
// Paths

export function makePath(points: readonly GridPoint[]): PathRun | null {
  if (points.length < 2) return null;
  const pts = points.map((p) => ({ x: p.x + 0.5, y: p.y + 0.5 }));
  let total = 0;
  for (let i = 1; i < pts.length; i++) total += Math.hypot(pts[i]!.x - pts[i - 1]!.x, pts[i]!.y - pts[i - 1]!.y);
  return total > 0 ? { pts, total } : null;
}

/** Where a there-and-back walk is after `dist`, and which way it is heading. */
export function pathAt(run: PathRun, dist: number): { x: number; y: number; dx: number; dy: number } {
  const cycle = run.total * 2;
  let d = ((dist % cycle) + cycle) % cycle;
  const back = d > run.total;
  if (back) d = cycle - d;
  for (let i = 1; i < run.pts.length; i++) {
    const a = run.pts[i - 1]!;
    const b = run.pts[i]!;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (d <= len || i === run.pts.length - 1) {
      const t = len > 0 ? Math.min(1, d / len) : 0;
      const dx = ((b.x - a.x) / (len || 1)) * (back ? -1 : 1);
      const dy = ((b.y - a.y) / (len || 1)) * (back ? -1 : 1);
      return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, dx, dy };
    }
    d -= len;
  }
  const last = run.pts[run.pts.length - 1]!;
  return { x: last.x, y: last.y, dx: 0, dy: 0 };
}

// ---------------------------------------------------------------------------
// Setting up

/** One piece of guard rail, from one tile centre to the next along the rail. */
export interface RailPiece {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly dx: number;
  readonly dy: number;
  /** Ground height at its lower end, and the rise to its higher end, in tiles. */
  readonly base: number;
  readonly rise: number;
}

export function railPiecesOf(course: Course): RailPiece[] {
  const out: RailPiece[] = [];
  course.rails.forEach((line, i) => {
    const tiles = railTileList(line);
    for (let k = 1; k < tiles.length; k++) {
      const a = tiles[k - 1]!;
      const b = tiles[k]!;
      const ha = heightAt(course, a.x + 0.5, a.y + 0.5);
      const hb = heightAt(course, b.x + 0.5, b.y + 0.5);
      out.push({ id: `rail:${i}:${k}`, x: a.x + 0.5, y: a.y + 0.5, dx: b.x - a.x, dy: b.y - a.y, base: Math.min(ha, hb), rise: Math.abs(ha - hb) });
    }
  });
  return out;
}

/** Tiles with a guard rail through them, cached per course. */
const railTileCache = new WeakMap<Course, Set<string>>();
export function railTileSet(course: Course): Set<string> {
  let s = railTileCache.get(course);
  if (!s) railTileCache.set(course, (s = railTiles(course.rails)));
  return s;
}

export function heightAt(course: Course, x: number, y: number): number {
  return groundAt(course, x, y)?.h ?? 0;
}

export const tileKeyOf = (x: number, y: number) => `${Math.floor(x)},${Math.floor(y)}`;

export function facingVec(d: Direction): [number, number] {
  const [x, y] = DIRECTION_VECTORS[d];
  const l = Math.hypot(x, y) || 1;
  return [x / l, y / l];
}

// ---------------------------------------------------------------------------
// Gear (Milestone 6)

/** A course with a boss on it (Milestone 7): the exit opens when the boss is defeated. */
export function hasBoss(course: Course): boolean {
  return course.objects.some((o) => {
    const d = OBJECTS.get(o.id);
    return d?.kind === 'enemy' && d.behaviour.kind === 'boss';
  });
}

/** How high a patroller floats (the Glowmoth, Milestone 8). */
export function floatOf(e: EnemyState): number {
  return e.def.behaviour.kind === 'patrol' ? (e.def.behaviour.float ?? 0) : 0;
}

export function placeOnPath(play: PlayState, e: EnemyState): void {
  if (!e.path) return;
  const p = pathAt(e.path, e.pathDist);
  e.x = p.x;
  e.y = p.y;
  e.z = heightAt(play.course, p.x, p.y) + floatOf(e);
  if (p.dx || p.dy) {
    e.fx = p.dx;
    e.fy = p.dy;
  }
}

// ---------------------------------------------------------------------------
// Looking things up

export function enemyByUid(play: PlayState, uid: string): EnemyState | undefined {
  return play.enemies.find((e) => e.uid === uid);
}

/** Where the ball is now, moving or not. */
export function ballNow(play: PlayState): BallState {
  return play.shot?.ball ?? play.ball;
}

export function hasStatus(list: readonly StatusState[], id: string): boolean {
  return list.some((s) => s.id === id);
}

/** An enemy standing still on the course (not rolling, not underground, not defeated). */
export function standing(e: EnemyState): boolean {
  return !e.defeated && !e.body && !hidden(e);
}

/** Under the ground: a Mole in its hill, or the centipede's head while it is down (round 4). */
export function hidden(e: EnemyState): boolean {
  return e.burrowed || (!!e.coil && e.coil.head !== 'up');
}

// ---------------------------------------------------------------------------
// Shots

/** The ball is still and nothing it set off is still rolling. */
export function settled(play: PlayState): boolean {
  // A defeated enemy never holds up a turn (a Mole defeated while rumbling would otherwise wait forever).
  return !play.shot && play.seeds.length === 0 && play.blasts.length === 0 && play.enemies.every((e) => e.defeated || (!e.body && e.popAt === null && e.chargeAt === null));
}

/** The resting ball is in water: its next shot is weaker (owner, 2026-11-15). */
export function inWater(play: PlayState): boolean {
  const g = groundAt(play.course, play.ball.x, play.ball.y);
  return !!g && !!SURFACES.get(surfaceOf({ frozen: play.frozen }, g.tile))?.sinks;
}

// ---------------------------------------------------------------------------
// The ball

/** The ball is in its half second of immunity. */
export function isImmune(play: PlayState): boolean {
  return play.clock < play.immuneUntil;
}

// ---------------------------------------------------------------------------
// Contact: the ball touching things

/** Gloamhorn's shell is open now, or will be for the shot being aimed (Milestone 8). */
export function shellIsOpen(play: PlayState, e: EnemyState): boolean {
  return play.shotNumber + (play.phase === 'aim' ? 1 : 0) <= e.shellOpenShot;
}

/** Bosses use the boss wheel (owner, 2026-11-17). Bosses are tier 5 (FEATURES.md section 4). */
export function isBoss(e: EnemyState): boolean {
  return e.def.tier >= BOSS_TIER;
}

// ---------------------------------------------------------------------------
// Triggers and enemy actions (DESIGN.md section 8)

export function enemyRadius(e: EnemyState): number {
  const sh = e.def.shape;
  return sh.kind === 'round' ? sh.r : sh.kind === 'box' ? Math.max(sh.hx, sh.hy) : sh.r;
}

// ---------------------------------------------------------------------------
// The aim guide

/** Take the display's messages. */
export function drainLog(play: PlayState): PlayEvent[] {
  const out = play.log;
  play.log = [];
  return out;
}
