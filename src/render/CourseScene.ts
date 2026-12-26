import Phaser from 'phaser';
import { GENERATED_ID, TEST_COURSES } from '../content/courses';
import { GEN } from '../content/gen';
import { generateCourse, type GenResult } from '../gen/validate';
import { botBrain, watchBotConfig, type BotMove } from '../gen/bot';
import { Rng } from '../sim/rng';
import { SeedViewer } from '../ui/seedViewer';
import { BENCH_ID, benchChoices, benchCourse } from '../content/courses/testBench';
import { parseCourse, type Course } from '../sim/course';
import { STEP_HEIGHT, type Tuning } from '../content/tuning';
import { DT, groundAt, type ShotCommand } from '../sim/ball';
import { canShoot, canUseAbility, createPlay, debugWin, settleFood, drainLog, equipGear, isBoss, previewShot, takeShot, tick, type PlayState, type TickInput, type Preview, debugBossHealth } from '../sim/play';
import { RANKS, TRAITS } from '../content/enemyMods';
import { ELEMENT_IDS } from '../content/objects';
import { courseModBanner } from './courseModView';
import { ABILITIES, ABILITY_IDS } from '../content/abilities';
import { SPIN_LEVELS, chargeMeter, dragShot, spinValue } from '../input/aim';
import { GEAR, GEAR_LIST } from '../content/gear';
import { UPGRADE_LIST } from '../content/run';
import { placeGear } from '../gen/placeGear';
import { upcomingJobs, addUpgrade, debugSetCountdown, enemyModifiersFor, finishCourse, genOptionsFor, loadoutOf, bossHealthFor } from '../sim/run';
import { arenaData } from '../content/arenas';
import { activeRun, newRunSeed, persist, session, startRun, type RunCourse } from './runSession';
import { jobKey, madeCourse, prefetch, want, type Made } from './genQueue';
import { getPanel, getTuning, preloadAssets } from './shared';
import { project } from './iso';
import { pixelCamera } from './config';
import { goRun } from './nav';
import practiceGreen from '../content/courses/practice-green.json';
import { Hud } from './course/Hud';
import { BossHud } from './course/BossHud';
import { DebugOverlay, DEBUG_MODES, type DebugMode } from './course/DebugOverlay';
import { WorldView } from './course/WorldView';
import { EventFx } from './course/EventFx';
import { practiceLoadout, gen, testCourseMod, testRegionOpts, settings, seedFrom, newSeed } from './course/courseSetup';
import { OVERLAY_DEPTH, GUIDE, GUIDE_AIR, GOOD, BAD, GUIDE_WARN, DEBUG_ZONE } from './course/palette';

/** The ?run= address starts a run only once, not on every restart. */
let runStartedFromUrl = false;
/** Keyboard aiming (owner, 2026-11-14: every mechanic works from the keyboard alone). Degrees per second. */
const AIM_TURN = 90;
const AIM_TURN_FINE = 20;
/** Planned power change per second while Up or Down is held. */
const PLAN_RATE = 0.6;
/** The test bench: what stands at the centre, and the ability to start with. Kept across restarts. */
const bench = { object: 'snoozegrub', ability: '', rank: '', trait: '', element: '' };
let benchShown = false;
let viewer: SeedViewer | null = null;
/** How fast the bot replays (B key), as a multiple of real time. */
const WATCH_SPEED = 2;
/** The bot's next shot is drawn this long before it is taken, in ms. */
const WATCH_PREVIEW = 700;

/**
 * The two-phase shot (owner, 2026-11-14):
 * - plan:   waiting; press the left button to start pulling.
 * - pull:   pulling back like a slingshot sets the direction and a planned power; the guide previews it.
 * - set:    plan locked; hold the left button to charge.
 * - charge: the meter sweeps up, down, up, down; release to shoot. If it runs out, the ball launches at low power.
 * - flight: the ball is moving.
 * Quick-shot mode (P, testing only) fires straight from the pull.
 */
type Phase = 'plan' | 'pull' | 'set' | 'charge' | 'flight';

export interface CourseSceneData {
  courseIndex?: number;
  debug?: DebugMode;
  /** Keep this seed (restart). Otherwise the address's ?seed= or a new random one. */
  seed?: string;
  /** Generated course: the difficulty budget. */
  budget?: number;
  /** Generated course: replay the bot's game instead of playing (B key). */
  watch?: boolean;
  /** Milestone 6: play the run's current course node. */
  run?: boolean;
  /** Milestone 8b: the town's practice green (nothing counts). */
  practice?: boolean;
}

/**
 * Draws a course from its data file and plays it (Milestones 2 and 3). All
 * rules and ball movement come from src/sim/play.ts and src/sim/ball.ts; this
 * scene only reads the simulation's state and draws it.
 *
 * The scene itself chooses and makes the course, steps the simulation and
 * reports the result to the run. The rest is in its helpers in
 * src/render/course/, one per job. A helper reaches the others through the scene.
 */
export class CourseScene extends Phaser.Scene {
  course: Course | null = null;
  courseIndex = 0;
  keys!: Record<'up' | 'down' | 'left' | 'right' | 'w' | 'a' | 's' | 'd' | 'i' | 'j' | 'k' | 'l' | 'shift', Phaser.Input.Keyboard.Key>;
  phase: Phase = 'plan';
  play!: PlayState;
  seed = '';
  private accumulator = 0;
  private boostQueued = false;
  private abilityQueued = false;
  chargeStart = 0;
  private dragFrom = { x: 0, y: 0 };
  aim = 0;
  power = 0;
  /** Power chosen while planning. A preview only: the meter alone sets the real power. */
  planPower = 0;
  private guide!: Phaser.GameObjects.Graphics;
  /** Bot replay (B key): its shots still to take, and when the next one fires. */
  private watching = false;
  private botMoves: readonly BotMove[] = [];
  private botNext = 0;
  private botAt = 0;
  /** Thumbnail mode for the contact sheet (?thumb=1): no HUD, whole course in view. */
  private thumb = false;
  /** Milestone 6: playing the run's current course node. */
  runMode = false;
  /** The course result has been given to the run (only once). */
  private runReported = false;
  /** Milestone 8b (sheet section 2.3): the practice green. Nothing counts; Esc or sinking the ball goes back to town. */
  practiceMode = false;
  private brain: ReturnType<typeof botBrain> | null = null;
  private botThinkAt = 0;

  // The helpers (src/render/course/). They live as long as this scene does and are reused for every course.
  readonly hud = new Hud(this);
  readonly bossHud = new BossHud(this);
  readonly debug = new DebugOverlay(this);
  readonly world = new WorldView(this);
  readonly eventFx = new EventFx(this);

  constructor() {
    super('course');
  }

  init(data: CourseSceneData): void {
    const params = new URLSearchParams(window.location.search);
    // ?course=<id>, or #<id> (used where the address cannot carry a query, such as the shared test build).
    const wanted = params.get('course') ?? window.location.hash.slice(1);
    const fromUrl = TEST_COURSES.findIndex((c) => c.id === wanted);
    this.courseIndex = data.courseIndex ?? (fromUrl >= 0 ? fromUrl : 0);
    this.seed = data.seed ?? params.get('seed')?.toUpperCase() ?? newSeed();
    if (gen.budget === null) gen.budget = Number(params.get('budget')) || GEN.defaultBudget;
    if (data.budget !== undefined) gen.budget = data.budget;
    gen.budget = Phaser.Math.Clamp(Math.round(gen.budget), GEN.minBudget, GEN.maxBudget);
    this.watching = data.watch === true;
    this.runMode = data.run === true && !!session.run?.current;
    this.practiceMode = data.practice === true && !!session.run;
    if (this.practiceMode) this.courseIndex = 0;
    this.thumb = params.get('thumb') === '1';
    // ?bench=<object id> opens the test bench with that thing at its centre (for example ?course=test-bench&bench=rail).
    if (!benchShown && params.get('bench') !== null) bench.object = params.get('bench')!;
    // ?ability=<id> starts the test bench holding that ability (round 2b testing aid).
    if (!benchShown && params.get('ability')) bench.ability = params.get('ability')!;
    // Milestone 8: &rank=1|2, &trait=<id>, &element=fire|ice|shock for the enemy on the bench.
    if (!benchShown) for (const k of ['rank', 'trait', 'element'] as const) if (params.get(k) !== null) bench[k] = params.get(k)!;
    const urlDebug = params.get('debug');
    this.debug.mode = data.debug ?? (DEBUG_MODES.includes(urlDebug as DebugMode) ? (urlDebug as DebugMode) : urlDebug === '1' ? 'coords' : 'off');
  }

  preload(): void {
    preloadAssets(this);
  }

  create(): void {
    // Option B: a screen-sized canvas, the art scaled by a whole number (config.ts).
    pixelCamera(this.cameras.main);
    this.world.reset();
    // A restart during the opening zoom must not leave input switched off.
    this.input.enabled = true;
    if (this.input.keyboard) this.input.keyboard.enabled = true;
    if (this.runMode) this.seed = session.run!.current!.courseSeed;
    // ?run=<seed> (or #run, #run=<seed> where the address cannot carry a query) starts a run (Milestone 6), once.
    const hash = window.location.hash.slice(1);
    const runParam = new URLSearchParams(window.location.search).get('run') ?? (hash === 'run' || hash.startsWith('run=') ? hash.slice(4) : null);
    if (runParam !== null && !runStartedFromUrl) {
      runStartedFromUrl = true;
      startRun(runParam.toUpperCase() || newRunSeed());
      this.scene.start('map');
      return;
    }
    const file = TEST_COURSES[this.courseIndex]!;
    let data: unknown = file.data;
    const arena = this.runMode ? session.run!.current!.arena : null;
    if (arena) {
      // Milestone 7: a boss fight is in a hand-built arena, not generated.
      data = arenaData(arena, session.run!.current!.boss ?? 'stagwarden');
    } else if (this.runMode) {
      // Made in the background already? Then no loading screen at all.
      const ahead = this.runCourse() ? null : madeCourse(this.runKey());
      if (ahead) this.storeRunCourse(ahead);
      const ready = this.runCourse();
      if (!ready) {
        this.course = null;
        this.setupKeys();
        this.hud.showLoading();
        this.requestRunGen();
        return;
      }
      data = ready.raw;
    } else if (this.practiceMode) data = practiceGreen;
    else if (file.id === BENCH_ID) data = benchCourse(bench.object, bench);
    else if (file.id === GENERATED_ID) {
      const ready = this.cachedGen();
      if (!ready) {
        // Not made yet: show the loading screen and make it in the background, then start again.
        this.course = null;
        this.setupKeys();
        this.hud.showLoading();
        this.requestGen();
        return;
      }
      data = ready.result.raw;
    }
    const parsed = parseCourse(data);
    this.setupKeys();
    if (!parsed.ok) {
      this.course = null;
      this.hud.showErrors(file.id, parsed.errors);
      return;
    }
    const course = parsed.course;
    this.course = course;

    this.world.createGround(course);

    const panel = getPanel();
    panel.setLightTheme(this.world.theme);
    // Round 2b: picking a theme in the U panel shows this course again in it.
    panel.onTheme = () => (this.runMode ? this.scene.restart({ run: true }) : this.practiceMode ? this.scene.restart({ practice: true }) : this.restartCourse());

    const run = this.runMode ? session.run : null;
    const urlMod = testCourseMod();
    this.play = createPlay(course, getTuning(), {
      seed: this.runMode ? run!.current!.courseSeed : this.seed,
      // Round 3: the run's character (or, on the practice green, the one chosen in the Burrow).
      ...(run ? { character: run.character } : this.practiceMode ? { character: session.run?.character ?? session.profile.character } : {}),
      ...(run ? { loadout: loadoutOf(run), enemyModifiers: enemyModifiersFor(run), bossHealth: bossHealthFor(run) } : this.practiceMode ? { loadout: practiceLoadout() } : urlMod ? { loadout: { courseMod: urlMod } } : {}),
    });
    this.runReported = false;
    this.setRunPanel();
    // Owner, 2026-11-19: a boss fight opens with the boss's introduction card.
    // Milestone 8b: unless it was just shown at the boss gate.
    if (run && arena && run.current?.boss && !session.skipBossIntro) this.bossHud.showIntro(run.current.boss, run.region);
    session.skipBossIntro = false;
    // Owner, 2026-11-18: while this course is played, make the next ones in the background.
    if (run && run.status === 'course') prefetch(upcomingJobs(run));
    if (file.id === BENCH_ID && bench.ability) this.play.ability = bench.ability;
    // The first visit to the bench opens the panel, so the choices are easy to find.
    if (file.id === BENCH_ID && !benchShown) {
      benchShown = true;
      panel.toggle(true);
    }
    panel.setBench({
      choices: benchChoices(),
      abilities: [{ id: '', label: '(none)' }, ...ABILITY_IDS.map((id) => ({ id, label: ABILITIES.get(id)!.name }))],
      current: bench,
      ranks: [{ id: '', label: 'Standard' }, ...RANKS.map((r) => ({ id: String(r.rank), label: r.name }))],
      traits: [{ id: '', label: '(no trait)' }, ...[...TRAITS.values()].map((t) => ({ id: t.id, label: t.name }))],
      elements: [{ id: '', label: '(no element)' }, ...ELEMENT_IDS.map((el) => ({ id: el, label: el }))],
      onLoad: (object, ability, extras) => {
        bench.object = object;
        bench.ability = ability;
        Object.assign(bench, extras);
        this.switchCourse(TEST_COURSES.findIndex((c) => c.id === BENCH_ID));
      },
    });
    this.phase = 'plan';
    // Each course starts with no spin or curve (owner, 2026-11-15).
    settings.top = 0;
    settings.side = 0;
    // Phaser reuses this scene object (and its helpers) for every course, and the old course's drawings are
    // destroyed with it. Found 2026-11-24: some were kept, so from the second course on the warning marks (spike
    // lines, the centipede's circle, soldier and puff rings, the slam ring) were drawn on destroyed objects and
    // never showed. So each helper forgets its drawings here.
    this.hud.reset();
    this.bossHud.reset();
    this.eventFx.reset();
    // Round 2b: a course modifier is announced as the course opens.
    if (this.play.courseMod) this.hud.queueMessage(courseModBanner(this.play.courseMod), 0xf8a040, 4000);
    this.world.createStandingSprites();
    this.createGuide();
    this.debug.create();
    this.world.createObjects(course);
    this.accumulator = 0;
    this.clearQueuedKeys();
    this.hud.createMeter();
    this.world.drawBall(this.play.ball);
    this.setupPlayKeys();
    this.setupShotInput();

    // Camera: start on the ball, keep the course in view.
    this.world.setCameraBounds(course);
    this.cameras.main.setRoundPixels(true);
    // The bounds are kept for applyCamera's own clamp; Phaser's clamp assumes a camera scaled from its middle.
    this.cameras.main.useBounds = false;
    this.world.centreOnBall();

    this.hud.draw(file.id, course);
    this.hud.drawShotHud();
    this.debug.draw();

    if (file.id === GENERATED_ID) {
      this.updateViewer();
      this.startReplay(gen.last!.result.bot?.moves ?? null);
    } else this.watching = false;
    if (this.thumb) this.world.thumbView(course);
    else this.world.startIntro();
    // Owner, 2026-11-29: the light is ready on the very first frame (the opening zoom), not from the next update.
    this.world.drawLights();
  }

  private createGuide(): void {
    this.guide = this.add.graphics().setDepth(OVERLAY_DEPTH - 1);
  }

  /** Forget a boost or ability key pressed but not yet used. */
  private clearQueuedKeys(): void {
    this.boostQueued = false;
    this.abilityQueued = false;
  }

  /**
   * The bot plays (owner, 2026-11-21): while it is on (Y, or the U panel), the
   * course check's bot takes every shot of the real game from where it is,
   * so you can watch it. It thinks for a moment first (the game pauses while
   * it tries shots in its head), and answers the food card by stashing.
   */
  private botTurn(): void {
    const on = getPanel().botPlays;
    if (!on || !this.play || this.watching || this.play.status !== 'playing') {
      this.brain = null;
      this.botThinkAt = 0;
      return;
    }
    if (!canShoot(this.play) || this.phase === 'flight' || this.hud.foodCard) return;
    if (!this.brain) this.brain = botBrain(this.course!, getTuning(), watchBotConfig());
    // Show "thinking" for a moment (and let that frame draw) before the pause while it tries shots.
    if (!this.botThinkAt) {
      this.botThinkAt = this.time.now + 600;
      this.hud.showMessage('BOT THINKING...', 0x80c8ff);
      return;
    }
    if (this.time.now < this.botThinkAt) return;
    this.botThinkAt = 0;
    const pick = this.brain.choose(this.play);
    if (!pick.chosen) {
      getPanel().setBotPlays(false);
      this.hud.showMessage(`BOT STOPPED: ${pick.reason.toUpperCase()}`, BAD);
      return;
    }
    this.fire(pick.chosen.cmd);
  }

  /** The generated course for this seed and budget, if it has been made (kept for restarts). */
  private cachedGen(): { result: GenResult; ms: number } | null {
    return gen.last && gen.last.result.seed === this.seed && gen.last.result.budget === gen.budget ? gen.last : null;
  }

  /** The run's current course: seed, budget and the bot's loadout. A different key means it must be made again. */
  private runKey(): string {
    const run = session.run!;
    const cur = run.current!;
    return jobKey(cur.courseSeed, cur.budget, genOptionsFor(run));
  }

  private runCourse(): RunCourse | null {
    return session.course && session.course.key === this.runKey() ? session.course : null;
  }

  /**
   * Make the run's current course in a background worker, with the bot playing
   * the player's upgrades, gear and ability (sheet section 4.3), place its gear
   * item if it has one, then start again.
   */
  private requestRunGen(): void {
    const run = session.run!;
    const cur = run.current!;
    const key = this.runKey();
    if (session.pending === key) return;
    session.pending = key;
    const opts = genOptionsFor(run);
    const done = (m: Made) => {
      if (session.pending !== key) return;
      session.pending = null;
      this.storeRunCourse(m);
      if (this.scene.isActive()) this.scene.restart({ run: true, debug: this.debug.mode });
    };
    // Owner, 2026-11-18: often it was made in the background already (genQueue.ts).
    want(cur.courseSeed, cur.budget, opts, done);
  }

  /** A made course becomes the run's current course: its gear item (if any) is placed on it. */
  private storeRunCourse({ result, ms }: Made): void {
    const cur = session.run!.current!;
    let raw = result.raw;
    let course = result.course;
    if (cur.gear) ({ raw, course } = placeGear(raw, course, cur.gear, cur.courseSeed));
    session.course = { key: this.runKey(), raw, course, result, ms };
  }

  /** The course result goes back to the run, once. */
  reportRun(): void {
    const run = session.run;
    if (!this.runMode || this.runReported || !run || run.status !== 'course') return;
    this.runReported = true;
    const p = this.play;
    // Owner, 2026-11-26: only coming from a won course does the hero pop up through the crossroads hatch.
    session.arriveByHatch = p.status === 'won';
    settleFood(p);
    finishCourse(run, { won: p.status === 'won', lostBy: p.lostBy, health: p.health, wallet: p.wallet, ability: p.ability, gear: p.gear, gear2: p.gear2, blueStars: p.blueStars, foods: p.foods });
    session.course = null;
    // A boss win deposits its blue stars at once (owner, 2026-11-17): save them now.
    persist();
  }

  /** Milestone 8b: leave the practice green, standing next to it. */
  private backToTown(): void {
    this.scene.start('place', { kind: 'town', back: 'tee' });
  }

  /** Key 7: start a run, or go back to the one in progress. */
  private openRun(): void {
    const run = activeRun();
    if (!run) {
      // Milestone 7: runs start from the Burrow.
      this.scene.start('burrow');
    } else if (run.status === 'course') {
      if (!this.runMode) this.scene.restart({ run: true, debug: this.debug.mode });
    } else goRun(this);
  }

  /** The run section of the U panel (testing aids). */
  private setRunPanel(): void {
    const run = activeRun();
    const p = getPanel();
    if (!run) {
      p.setRun(null);
      return;
    }
    p.setRun({
      gear: GEAR_LIST.map((g) => ({ id: g.id, label: `${g.name} (${g.rarity})` })),
      upgrades: UPGRADE_LIST.map((u) => ({ id: u.id, label: u.name })),
      countdown: run.countdown,
      canWin: this.runMode,
      onStars: () => {
        if (this.runMode) this.play.wallet += 20;
        else run.wallet += 20;
        this.hud.statusKey = '';
      },
      onGear: (id) => {
        if (this.runMode) equipGear(this.play, id);
        this.hud.statusKey = '';
        this.hud.showMessage(`GOT ${GEAR.get(id)!.name.toUpperCase()}`, GOOD);
      },
      onUpgrade: (id) => {
        addUpgrade(run, id);
        this.hud.showMessage(this.runMode ? 'UPGRADE ADDED: IT APPLIES FROM THE NEXT COURSE' : 'UPGRADE ADDED', GOOD);
      },
      onCountdown: (n) => debugSetCountdown(run, n),
      onWin: () => {
        if (!this.runMode || this.play.status !== 'playing') return;
        debugWin(this.play);
        this.endShot();
      },
    });
    // Milestone 7: in a boss fight, jump the boss to a phase (sheet section 8.2).
    const boss = this.runMode ? this.play.enemies.find((e) => isBoss(e)) : undefined;
    const setHealth = (n: number) => () => {
      if (!boss || boss.defeated) return;
      debugBossHealth(this.play, boss, n);
      this.eventFx.show(drainLog(this.play));
    };
    p.setProgress(
      boss
        ? {
            title: 'Boss testing aids',
            buttons: [
              { label: 'Boss to phase 2', onClick: setHealth(Math.floor((boss.stats.get('health') * 2) / 3)) },
              { label: 'Boss to phase 3', onClick: setHealth(Math.floor(boss.stats.get('health') / 3)) },
              { label: 'Boss to 1 health', onClick: setHealth(1) },
            ],
          }
        : null,
    );
  }

  /** Make the course in a background worker (or right here if workers are not available), then start again. */
  private requestGen(): void {
    const seed = this.seed;
    const budget = gen.budget!;
    const done = (result: GenResult, ms: number) => {
      gen.last = { result, ms };
      (result.fallback ? console.warn : console.info)(`${result.summary}, ${Math.round(ms)} ms`);
      // Only if the player has not moved on to something else meanwhile.
      if (this.seed === seed && gen.budget === budget && this.scene.isActive()) this.scene.restart({ courseIndex: this.courseIndex, debug: this.debug.mode, seed, budget, watch: this.watching });
    };
    try {
      const worker = new Worker(new URL('./genWorker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = (e: MessageEvent<{ result: GenResult; ms: number }>) => {
        worker.terminate();
        done(e.data.result, e.data.ms);
      };
      worker.postMessage({ seed, budget, tuning: getTuning(), opts: testRegionOpts() });
    } catch {
      this.time.delayedCall(50, () => {
        const t0 = performance.now();
        const result = generateCourse(seed, budget, getTuning(), testRegionOpts());
        done(result, performance.now() - t0);
      });
    }
  }

  private updateViewer(): void {
    if (!viewer || !gen.last) return;
    const { result: r, ms } = gen.last;
    const lines: string[] = [];
    lines.push(r.fallback ? 'Every attempt failed: this is the fallback course.' : `Accepted on attempt ${r.attempts}.`);
    const rej = Object.entries(r.rejections);
    lines.push(rej.length ? `Rejected: ${rej.map(([k, n]) => `${k} x${n}`).join(', ')}` : 'No rejections.');
    lines.push(`Generated in ${Math.round(ms)} ms.`);
    if (r.bot) lines.push(`Bot: won in ${r.bot.shots} shots with ${r.bot.health} health (${r.bot.simulated} shots tried).`);
    if (r.meta) {
      const s = r.meta.spend;
      lines.push(`Budget ${r.budget}: terrain ${s.terrain}, enemies ${s.enemies}, obstacles ${s.obstacles}, hazards ${s.hazards}.`);
      lines.push(`${r.meta.enemies} enemies, ${r.meta.stars} stars on offer, quota ${r.course.quota}.`);
      const areas = r.meta.terrain.regions.filter((g) => g.kind !== 'pocket').map((g) => `${g.name}${g.steep ? ' (steep)' : ''}`);
      lines.push(`${r.course.width} x ${r.course.height} tiles. Journey: ${areas.join(' > ')}`);
      if (r.meta.terrain.setPieces.length) lines.push(`Set pieces: ${r.meta.terrain.setPieces.join(', ')}`);
    }
    viewer.show({ seed: r.seed, budget: r.budget, passed: !r.fallback, lines, json: JSON.stringify(r.raw, null, 2) });
  }

  /** Load a generated course (key 6, the seed viewer, [ and ], Enter after a win). */
  private loadGenerated(seed: string, budget: number, watch = false): void {
    this.scene.restart({ courseIndex: TEST_COURSES.findIndex((c) => c.id === GENERATED_ID), debug: this.debug.mode, seed, budget, watch });
  }

  get isGenerated(): boolean {
    return TEST_COURSES[this.courseIndex]?.id === GENERATED_ID;
  }

  override update(_time: number, deltaMs: number): void {
    this.world.update();
    // Owner, 2026-11-23: the round waits for the opening zoom.
    if (this.world.intro) {
      this.world.updateIntro();
      return;
    }
    this.botTurn();
    this.world.panWithKeys(deltaMs);
    this.debug.updateHover();
    if (!this.course) return;
    this.updateShot(deltaMs / 1000);
    this.world.animateTiles();
    this.world.syncObjects();
    this.hud.drawStatusHud();
    this.bossHud.draw();
    this.eventFx.animateWheels();
    this.hud.updateMessages();
  }

  private setupKeys(): void {
    const kb = this.input.keyboard!;
    const K = Phaser.Input.Keyboard.KeyCodes;
    this.keys = {
      up: kb.addKey(K.UP),
      down: kb.addKey(K.DOWN),
      left: kb.addKey(K.LEFT),
      right: kb.addKey(K.RIGHT),
      w: kb.addKey(K.W),
      a: kb.addKey(K.A),
      s: kb.addKey(K.S),
      d: kb.addKey(K.D),
      i: kb.addKey(K.I),
      j: kb.addKey(K.J),
      k: kb.addKey(K.K),
      l: kb.addKey(K.L),
      shift: kb.addKey(K.SHIFT),
    };
    kb.on('keydown-G', () => this.debug.cycle());
    kb.on('keydown-C', () => this.world.centreOnBall());
    kb.on('keydown-O', () => this.world.toggleOverview());
    kb.on('keydown-ONE', () => this.switchCourse(0));
    kb.on('keydown-TWO', () => this.switchCourse(1));
    kb.on('keydown-THREE', () => this.switchCourse(2));
    kb.on('keydown-FOUR', () => this.switchCourse(3));
    kb.on('keydown-FIVE', () => this.switchCourse(4));
    kb.on('keydown-SIX', () => this.loadGenerated(this.isGenerated ? this.seed : newSeed(), gen.budget!));
    // Generated course: [ and ] lower or raise the budget by 2 and make a new course.
    kb.on('keydown-OPEN_BRACKET', () => this.isGenerated && this.loadGenerated(newSeed(), Math.max(GEN.minBudget, gen.budget! - 2)));
    kb.on('keydown-CLOSED_BRACKET', () => this.isGenerated && this.loadGenerated(newSeed(), Math.min(GEN.maxBudget, gen.budget! + 2)));
    kb.on('keydown-V', () => {
      if (!viewer) viewer = new SeedViewer({ generate: (seed, budget) => this.loadGenerated(seed, budget), watchBot: () => this.loadGenerated(this.seed, gen.budget!, true) });
      viewer.toggle();
      if (viewer.visible && !this.isGenerated) this.loadGenerated(newSeed(), gen.budget!);
      else this.updateViewer();
    });
    kb.on('keydown-B', () => this.isGenerated && this.loadGenerated(this.seed, gen.budget!, !this.watching));
    kb.on('keydown-N', () => this.switchCourse((this.courseIndex + 1) % TEST_COURSES.length));
    // Owner, 2026-11-21: Y lets the bot play this game (and the next ones) until Y again.
    kb.on('keydown-Y', () => {
      const p = getPanel();
      p.setBotPlays(!p.botPlays);
      this.hud.showMessage(p.botPlays ? 'THE BOT PLAYS. Y: TAKE OVER' : 'YOU PLAY AGAIN', 0x80c8ff);
    });
    kb.on('keydown-SEVEN', () => this.openRun());

    // Drag with the right or middle mouse button to pan. The left button is for shots.
    this.input.mouse?.disableContextMenu();
    this.input.on('pointermove', (p: Phaser.Input.Pointer) => {
      if ((p.rightButtonDown() || p.middleButtonDown()) && this.phase !== 'charge' && this.phase !== 'pull') {
        const zoom = this.cameras.main.zoom;
        this.world.panBy(-(p.x - p.prevPosition.x) / zoom, -(p.y - p.prevPosition.y) / zoom);
      }
    });
  }

  private switchCourse(index: number): void {
    if (index >= TEST_COURSES.length) return;
    this.scene.restart({ courseIndex: index, debug: this.debug.mode });
  }

  /** Start this course again from the beginning, with the same seed. */
  private restartCourse(): void {
    this.scene.restart({ courseIndex: this.courseIndex, debug: this.debug.mode, seed: this.seed, ...(this.isGenerated && { budget: gen.budget! }) });
  }

  /** Restart, continue, the testing panel and the help lines. */
  private setupPlayKeys(): void {
    const kb = this.input.keyboard!;
    const onKey = (key: string, fn: () => void) => kb.on(`keydown-${key}`, fn);
    onKey('R', () => {
      if (this.practiceMode) this.scene.restart({ practice: true });
      else if (this.runMode) this.hud.showMessage('NO RESTARTS IN A RUN', BAD);
      else this.restartCourse();
    });
    onKey('ENTER', () => {
      if (this.runMode) {
        if (this.play.status === 'playing') return;
        this.reportRun();
        this.scene.start('map');
        return;
      }
      if (this.practiceMode) {
        if (this.play.status !== 'playing') this.backToTown();
        return;
      }
      if (this.play.status === 'won' && this.isGenerated) {
        // Owner, 2026-11-15: the next generated course's budget rises by a random 0 to 4, from the seed.
        const rng = Rng.fromSeed(`next/${this.seed}/${gen.budget}`);
        const budget = Math.min(GEN.maxBudget, gen.budget! + rng.int(GEN.climbMin, GEN.climbMax));
        this.loadGenerated(seedFrom(rng), budget);
      } else if (this.play.status === 'won') this.switchCourse((this.courseIndex + 1) % TEST_COURSES.length);
      else if (this.play.status === 'lost') this.restartCourse();
    });
    onKey('U', () => getPanel().toggle());
    onKey('H', () => this.hud.toggleHelp());
  }

  /** The keys and mouse buttons that plan and take a shot. */
  private setupShotInput(): void {
    const kb = this.input.keyboard!;
    const onKey = (key: string, fn: () => void) => kb.on(`keydown-${key}`, fn);
    onKey('T', () => {
      settings.type = settings.type === 'ground' ? 'lofted' : 'ground';
      this.hud.drawShotHud();
    });
    const spin = (which: 'top' | 'side', d: number) => () => {
      settings[which] = Phaser.Math.Clamp(settings[which] + d, -SPIN_LEVELS, SPIN_LEVELS);
      this.hud.drawShotHud();
    };
    onKey('X', spin('top', 1));
    onKey('Z', spin('top', -1));
    onKey('E', spin('side', 1));
    onKey('Q', spin('side', -1));
    onKey('P', () => {
      settings.quickShot = !settings.quickShot;
      this.cancelCharge();
      this.hud.drawShotHud();
    });
    // Space: bounce boost in flight; while aiming, hold to charge and release to shoot (keyboard play).
    onKey('SPACE', () => {
      if (this.phase === 'flight') {
        this.boostQueued = true;
        return;
      }
      if (!this.course || !canShoot(this.play) || this.phase === 'charge' || this.phase === 'pull' || settings.quickShot) return;
      if (this.planPower <= 0) this.planPower = 0.5;
      this.phase = 'charge';
      this.chargeStart = this.time.now;
      this.power = 0;
      this.hud.drawShotHud();
    });
    kb.on('keyup-SPACE', () => {
      if (this.phase === 'charge' && canShoot(this.play) && !this.input.activePointer.leftButtonDown()) this.shoot(this.power);
    });
    onKey('F', () => {
      if (canUseAbility(this.play)) this.abilityQueued = true;
    });
    onKey('ESC', () => {
      // On the practice green, Esc while planning goes back to town (sheet section 2.3).
      if (this.practiceMode && (this.phase === 'plan' || this.play.status !== 'playing')) this.backToTown();
      else this.cancelCharge();
    });

    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      if (!this.course || !canShoot(this.play)) return;
      if (p.rightButtonDown() && this.phase !== 'plan' && this.phase !== 'flight') {
        this.cancelCharge();
        return;
      }
      if (!p.leftButtonDown()) return;
      if (this.phase === 'plan') {
        this.phase = 'pull';
        this.dragFrom = { x: p.x, y: p.y };
        this.planPower = 0;
      } else if (this.phase === 'set') {
        this.phase = 'charge';
        this.chargeStart = this.time.now;
        this.power = 0;
      }
      this.hud.drawShotHud();
    });
    this.input.on('pointerup', (p: Phaser.Input.Pointer) => {
      if (!p.leftButtonReleased() || !canShoot(this.play)) return;
      if (this.phase === 'charge') this.shoot(this.power);
      else if (this.phase === 'pull') {
        if (this.planPower < 0.02) this.cancelCharge(); // a click, not a pull
        else if (settings.quickShot) this.shoot(this.planPower);
        else this.phase = 'set';
      }
      if (this.phase !== 'flight') this.hud.drawShotHud();
    });
  }

  /** Right-click or Esc: drop the plan and start again. */
  private cancelCharge(): void {
    if (this.phase !== 'flight') this.phase = 'plan';
    this.power = 0;
    this.planPower = 0;
    this.hud.drawShotHud();
  }

  /**
   * A release in the top `perfectWindow` of the bar. Quick-shot mode (testing
   * only) uses the same rule on the pull.
   */
  isPerfect(power: number): boolean {
    return power >= 1 - getTuning().perfectWindow;
  }

  private command(power: number) {
    return {
      angle: this.aim,
      power,
      type: settings.type,
      topSpin: spinValue(settings.top),
      sideSpin: spinValue(settings.side),
      perfect: this.isPerfect(power),
    };
  }

  private shoot(power: number): void {
    if (!canShoot(this.play) || this.watching) return;
    this.power = power;
    this.fire(this.command(power));
  }

  private fire(cmd: ShotCommand): void {
    this.power = cmd.power;
    const shot = takeShot(this.play, cmd);
    this.world.prevBall = { ...shot.ball };
    this.clearQueuedKeys();
    this.phase = 'flight';
    this.hud.messageQueue = [];
    if (shot.cmd.perfect) this.hud.showMessage('PERFECT!', 0xf8e048);
    this.guide.clear();
    this.hud.drawShotHud();
  }

  /** One frame of the plan: the meter, the pull, or the aiming keys. */
  private updateAim(t: Tuning, dt: number): void {
    const pointer = this.input.activePointer;
    const ballH = this.play.ball.z / STEP_HEIGHT;
    const k = this.keys;

    if (this.phase === 'charge') {
      const m = chargeMeter((this.time.now - this.chargeStart) / 1000, t.meterPeriod, t.meterCycles);
      if (m.expired) {
        // Held too long: the meter ran out, so the ball goes anyway, weakly.
        this.shoot(t.autoLaunchPower);
        this.hud.showMessage('TOO SLOW!', 0xa0a8c0);
      } else this.power = m.power;
    } else if (this.phase === 'pull') {
      const zoom = this.cameras.main.zoom;
      const d = dragShot(
        { x: this.dragFrom.x / zoom, y: this.dragFrom.y / zoom },
        { x: pointer.x / zoom, y: pointer.y / zoom },
        ballH,
        t.dragFullPx,
      );
      if (d.power > 0) this.aim = d.angle;
      this.planPower = d.power;
    } else if ((this.phase === 'plan' || this.phase === 'set') && canShoot(this.play) && !this.watching) {
      // Keyboard aiming: Left/Right (A/D) turn the aim, Up/Down (W/S) set the planned power.
      const turn = (k.right.isDown || k.d.isDown ? 1 : 0) - (k.left.isDown || k.a.isDown ? 1 : 0);
      const pw = (k.up.isDown || k.w.isDown ? 1 : 0) - (k.down.isDown || k.s.isDown ? 1 : 0);
      if (turn || pw) {
        if (this.planPower <= 0) this.planPower = 0.5;
        this.phase = 'set';
        this.aim += (turn * (k.shift.isDown ? AIM_TURN_FINE : AIM_TURN) * Math.PI * dt) / 180;
        this.planPower = Phaser.Math.Clamp(this.planPower + pw * PLAN_RATE * dt, t.minPower, 1);
        this.hud.drawShotHud();
      }
    }

  }

  /** One frame of play: read the aim, run the simulation, then draw where things are now. */
  private updateShot(dt: number): void {
    this.updateAim(getTuning(), dt);
    this.runSteps(dt);

    // Knocked while aiming (a Trundler, a Lunger, a Snatchwing): drop the plan and watch.
    if (this.phase !== 'flight' && !canShoot(this.play)) this.knockedWhileAiming();
    if (this.phase === 'flight' && canShoot(this.play)) {
      this.endShot();
    } else if (this.play.status !== 'playing' && !this.hud.endScreen && !this.world.hatchDrop) {
      this.endShot();
    }

    this.world.drawBetweenSteps(this.accumulator / DT);
    if (this.phase === 'flight') {
      if (this.play.shot) this.world.followBall(dt);
    } else this.drawGuide(this.watching ? this.replayPreview() : this.planPreview());
    this.hud.drawMeter();
  }

  /** The world runs all the time in fixed steps of 1/120 s: things move while you aim. */
  private runSteps(dt: number): void {
    const speed = this.replaySpeed;
    this.accumulator = Math.min(this.accumulator + dt * speed, 0.25 * speed);
    while (this.accumulator >= DT && this.play.status === 'playing') {
      // Round 2a (owner, 2026-11-21): picked-up food asks "eat now or stash it?" and the world waits.
      if (this.play.foodPending.length) {
        this.accumulator = 0;
        this.hud.showFoodPrompt();
        break;
      }
      // Bot replay (B key): the world waits while the next shot is shown.
      if (this.replayHolds()) {
        this.accumulator = 0;
        break;
      }
      this.world.rememberStep();
      const input = this.takeInput();
      const shot = this.play.shot;
      const evBefore = shot?.events.length ?? 0;
      tick(this.play, input);
      if (shot) this.eventFx.showShotEvents(shot.events.slice(evBefore));
      this.eventFx.show(drainLog(this.play));
      this.accumulator -= DT;
    }
  }

  /** How many times real speed the world runs at. */
  private get replaySpeed(): number {
    return this.watching ? WATCH_SPEED : 1;
  }

  /**
   * Before each step: take the replay's next shot on exactly the clock step it
   * was taken on. True while the world must wait, showing the shot first.
   */
  private replayHolds(): boolean {
    const move = this.watching && canShoot(this.play) ? this.botMoves[this.botNext] : undefined;
    if (!move) return false;
    if (move.clock !== this.play.clock) {
      this.watching = false;
      this.hud.showMessage('BOT REPLAY OUT OF STEP', BAD);
      return false;
    }
    // Show the shot it chose first; the world waits meanwhile, so the replay stays in step.
    if (!this.botAt) this.botAt = this.time.now + WATCH_PREVIEW / WATCH_SPEED;
    if (this.time.now < this.botAt) return true;
    this.botAt = 0;
    this.botNext++;
    this.fire(move.cmd);
    return false;
  }

  /** The aim guide for the shot about to be replayed (null: none is waiting). */
  private replayPreview(): Preview | null {
    const next = this.botAt ? this.botMoves[this.botNext] : undefined;
    return next ? previewShot(this.play, next.cmd) : null;
  }

  /** Start the recorded game, if one was asked for (`watching`). Null: this course has none. */
  private startReplay(moves: readonly BotMove[] | null): void {
    this.botMoves = this.watching && moves ? moves : [];
    this.botNext = 0;
    this.botAt = 0;
    if (this.watching) this.hud.showMessage(moves ? 'WATCHING THE BOT' : 'NO BOT GAME TO WATCH', 0x80c8ff);
    if (!moves) this.watching = false;
  }

  /** What the player asks of the next step: boost, ability and steering. */
  private takeInput(): TickInput {
    const k = this.keys;
    // Tornado and Gyre steer with Left/Right; Drift moves in screen directions with the arrows or W A S D (round 2b).
    const lr = (k.right.isDown || k.d.isDown ? 1 : 0) - (k.left.isDown || k.a.isDown ? 1 : 0);
    const ud = (k.down.isDown || k.s.isDown ? 1 : 0) - (k.up.isDown || k.w.isDown ? 1 : 0);
    const steer = this.play.tornado || this.play.steering?.kind === 'gyre' ? lr : 0;
    const drift = this.play.steering?.kind === 'drift' && (lr || ud) ? { x: lr, y: ud } : undefined;
    const input = { ...(this.boostQueued && { boost: true }), ...(this.abilityQueued && { ability: true }), ...(steer && { steer }), ...(drift && { move: drift }) };
    this.clearQueuedKeys();
    return input;
  }

  private knockedWhileAiming(): void {
    this.phase = 'flight';
    this.power = 0;
    this.planPower = 0;
    this.guide.clear();
    this.hud.drawShotHud();
  }

  /** The aim guide for the player's plan (null: nothing planned yet). */
  private planPreview(): Preview | null {
    if (this.phase === 'plan' || this.planPower <= 0) return null;
    return previewShot(this.play, this.command(Math.max(getTuning().minPower, this.planPower)));
  }

  /** The simulation finished the shot (and any turns after it). Show the result. */
  private endShot(): void {
    // Owner, 2026-11-15: spin and curve go back to none at the start of each turn.
    settings.top = 0;
    settings.side = 0;
    this.eventFx.show(drainLog(this.play));
    this.world.prevBall = null;
    this.newPlan();
    this.world.drawBall(this.play.ball);
    if (this.play.status === 'playing') this.world.centreOnBall();
    this.hud.drawShotHud();
    if (this.play.status !== 'playing') {
      if (this.world.startHatchDrop()) return;
      this.hud.showEndScreen();
    }
  }

  /** Back to the start of the shot: no plan, no guide. */
  private newPlan(): void {
    this.phase = 'plan';
    this.power = 0;
    this.planPower = 0;
    this.guide.clear();
  }

  /**
   * The aim guide: dots every few steps; yellow in the air, white on the
   * ground, orange where it passes through a sentinel's inner radius. It stops
   * at a stationary Snatchwing (marked with an X); drifting Snatchwings show their lane.
   */
  private drawGuide(preview: Preview | null): void {
    const g = this.guide;
    g.clear();
    if (!preview) return;
    const points = preview.points;
    const zones = this.play.enemies
      .filter((e) => !e.defeated && !e.body && e.def.triggers.passBy !== 'none' && e.stats.get('innerRadius') > 0)
      .map((e) => ({ x: e.x, y: e.y, r: e.stats.get('innerRadius'), ground: e.def.passByGroundOnly }));
    for (let i = 4; i < points.length; i += 4) {
      const p = points[i]!;
      const ground = groundAt(this.course!, p.x, p.y);
      const air = !ground || p.z > ground.h + 0.02;
      const warn = zones.some((z) => Math.hypot(p.x - z.x, p.y - z.y) < z.r && (!z.ground || !air));
      const s = project(p.x, p.y, p.z / STEP_HEIGHT);
      const fade = 1 - (i / points.length) * 0.6;
      g.fillStyle(warn ? GUIDE_WARN : air ? GUIDE_AIR : GUIDE, fade);
      g.fillRect(Math.round(s.x) - 1, Math.round(s.y) - 2, 2, 2);
    }
    if (preview.snatcher && points.length) {
      const p = points[points.length - 1]!;
      const s = project(p.x, p.y, p.z / STEP_HEIGHT);
      g.lineStyle(1, BAD, 1);
      g.lineBetween(s.x - 3, s.y - 5, s.x + 3, s.y + 1);
      g.lineBetween(s.x + 3, s.y - 5, s.x - 3, s.y + 1);
    }
    for (const c of this.play.snatchers) {
      if (!c.path) continue;
      g.lineStyle(1, DEBUG_ZONE, 0.35);
      const pts = c.path.pts.map((q) => project(q.x, q.y, (groundAt(this.course!, q.x, q.y)?.h ?? 0) / STEP_HEIGHT));
      for (let i = 1; i < pts.length; i++) g.lineBetween(pts[i - 1]!.x, pts[i - 1]!.y, pts[i]!.x, pts[i]!.y);
    }
  }
}
