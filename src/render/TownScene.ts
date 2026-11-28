import Phaser from 'phaser';
import { GEAR, GEAR_CATEGORIES, GEAR_LIST, RARITY_INFO, type GearCategory } from '../content/gear';
import { RUN, UPGRADE_LIST, UPGRADES } from '../content/run';
import {
  addPocket,
  gearFull,
  settleGrab,
  waitingGrab,
  addUpgrade,
  burrowSwap,
  upcomingJobs,
  buy,
  buyPermanentInTown,
  cannotBuy,
  debugAddStars,
  debugSetCountdown,
  leaveCache,
  leaveShop,
  priceOf,
  reroll,
  rerollPrice,
  runStats,
  setGear,
  takeFromCache,
  type Offer,
  type RunState,
  type ShopKind,
} from '../sim/run';
import { VIEW_HEIGHT, VIEW_WIDTH, pixelCamera } from './config';
import { pixelText } from './pixelText';
import { gearBoxes } from './shared';
import type { Pocket } from '../sim/pockets';
import { persist, session, storeBurrow } from './runSession';
import { prefetch } from './genQueue';
import { drawRows, progressRows } from './progressMenu';
import { ACORNS, FOOD, FOODS } from '../content/consumables';
import { BagMenu, foodDesc, lastsText } from './bagMenu';
import { getPanel, preloadAssets, shared } from './shared';
import { goRun, walking } from './nav';

const UI_TEXT = 0xf0f0f0;
const UI_DIM = 0xa0a8c0;
const UI_BG = 0x101020;
const CARD_BG = 0x1c1c34;
const GOOD = 0x80f080;
const BAD = 0xff8080;
const STAR = 0xf8d030;
const SELECT = 0xf8d030;
/** Text colour by rarity, matching the icon borders in the placeholder art. */
const RARITY_COLOR: Record<string, number> = {
  common: 0xb0b0c0,
  uncommon: 0x58d058,
  rare: 0x6898f8,
  doubleRare: 0xb878f8,
  specialRare: 0xf8a040,
  legendary: 0xf8e040,
};

type Mode = 'town' | 'shop' | 'burrow' | 'perm' | 'cache';
// Round 2a (owner, 2026-11-21): two shops, food and gear.
const SPOTS = [
  { id: 'food', label: 'FOOD', x: 56 },
  { id: 'gear', label: 'GEAR', x: 146 },
  { id: 'burrow', label: 'BURROW', x: 236 },
  { id: 'continue', label: 'CONTINUE', x: 326 },
] as const;

/** Split text into lines of at most `n` characters, at spaces. */
function wrap(text: string, n: number): string[] {
  const out: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    if (line && line.length + 1 + word.length > n) {
      out.push(line);
      line = word;
    } else line = line ? `${line} ${word}` : word;
  }
  if (line) out.push(line);
  return out;
}

/**
 * The town (owner, 2026-11-15): a shop node is a little town with the shop and
 * the player's Burrow. Walk between them with the arrow keys; enter either as
 * often as you like; the signpost carries on with the journey. Also shows the
 * cache (a free pick of one of three).
 */
export class TownScene extends Phaser.Scene {
  private mode: Mode = 'town';
  private sel = 0;
  private message = '';
  private messageColor = UI_TEXT;
  private confirm: { lines: string[]; yes: () => void; no?: () => void; choices?: string[]; pick?: number; onPick?: (i: number) => void } | null = null;
  /** Which shop is open in 'shop' mode. */
  private which: ShopKind = 'gear';
  private bag!: BagMenu;
  /** Milestone 8b: the door walked into (a flat screen over a room picture); null for the old town street. */
  private entry: 'food' | 'gear' | 'burrow' | 'cache' | null = null;

  constructor() {
    super('town');
  }

  init(data: { mode?: 'food' | 'gear' | 'burrow' | 'cache' } = {}): void {
    this.entry = data.mode ?? null;
  }

  preload(): void {
    preloadAssets(this);
  }

  create(): void {
    // Option B: a screen-sized canvas, the art scaled by a whole number (config.ts).
    pixelCamera(this.cameras.main);
    preloadAssets(this);
    const run = session.run;
    if (!run || (run.status !== 'shop' && run.status !== 'cache')) {
      this.scene.start('map');
      return;
    }
    // Milestone 8b: walking is the default; the old street is only for the U panel's map-screen switch.
    if (!this.entry && walking()) {
      goRun(this);
      return;
    }
    this.mode = run.status === 'cache' ? 'cache' : 'town';
    if (this.entry === 'food' || this.entry === 'gear') {
      this.mode = 'shop';
      this.which = this.entry;
    } else if (this.entry === 'burrow') this.mode = 'burrow';
    this.sel = 0;
    this.confirm = null;
    this.message = '';
    this.bag = new BagMenu(this, () => this.redraw(run));
    this.setupKeys(run);
    this.setRunPanel(run);
    getPanel().setProgress(null);
    this.redraw(run);
  }

  // -------------------------------------------------------------------------

  private say(text: string, color = UI_TEXT): void {
    this.message = text;
    this.messageColor = color;
  }

  private redraw(run: RunState): void {
    // Owner, 2026-11-15/17: the town is the save point. Every change here is saved at once.
    persist();
    // Owner, 2026-11-18: make the courses after this town in the background (again if the gear changed).
    prefetch(upcomingJobs(run));
    this.tweens.killAll();
    this.children.removeAll(true);
    if (this.mode === 'town') this.drawTown(run);
    else if (this.mode === 'shop') this.drawShop(run);
    else if (this.mode === 'burrow') this.drawBurrow(run);
    else if (this.mode === 'perm') this.drawPerm(run);
    else this.drawCache(run);
    this.drawTopBar(run);
    if (this.message) {
      const t = pixelText(this, shared.manifest, 0, 0, this.message, { color: this.messageColor, background: UI_BG });
      t.setPosition(Math.round((VIEW_WIDTH - t.width) / 2), VIEW_HEIGHT - 26).setDepth(50);
    }
    if (this.confirm) this.drawConfirm(this.confirm.choices ? [...this.confirm.lines, ...this.confirm.choices.map((c, i) => `${i === this.confirm!.pick ? '> ' : '  '}${c}`), '', 'LEFT/RIGHT: CHOOSE   ENTER: OK   ESC: CANCEL'] : this.confirm.lines);
    this.bag?.draw(run);
  }

  private text(x: number, y: number, s: string, color = UI_TEXT): Phaser.GameObjects.Container {
    return pixelText(this, shared.manifest, x, y, s, { color });
  }

  private help(lines: string[]): void {
    lines.forEach((l, i) => this.text(3, VIEW_HEIGHT - 7 * (lines.length - i) - 1, l, UI_DIM));
  }

  /** Health, stars, gear and the countdown along the top. */
  private drawTopBar(run: RunState): void {
    this.add.rectangle(0, 0, VIEW_WIDTH, 15, UI_BG, 0.9).setOrigin(0, 0).setDepth(40);
    const stats = runStats(run);
    const title = this.mode === 'cache' ? 'CACHE' : this.mode === 'shop' ? (this.which === 'food' ? 'TOWN: FOOD SHOP' : 'TOWN: GEAR SHOP') : this.mode === 'burrow' || this.mode === 'perm' ? 'TOWN: YOUR BURROW' : 'TOWN';
    this.text(3, 2, title, GOOD).setDepth(41);
    this.text(3, 8, `HP ${run.health}/${stats.get('maxHealth')}`, run.health <= 2 ? BAD : UI_TEXT).setDepth(41);
    this.text(46, 8, `STARS ${run.wallet}`, STAR).setDepth(41);
    this.text(100, 8, run.countdown > 0 ? `BOSS IN ${run.countdown}` : 'BOSS NEXT', 0xff8080).setDepth(41);
    this.text(150, 8, `BAG ${run.bag.length}/${FOOD.bagSlots} (B)`, STAR).setDepth(41);
    // Round 3: a box per pocket; second pockets only once unlocked.
    const boxes = gearBoxes(run.gear, run.gear2, run.pockets);
    let x = VIEW_WIDTH - boxes.length * 14 - 2;
    for (const id of boxes) {
      if (id) this.add.image(x, 1, GEAR.get(id)!.icon, 0).setOrigin(0, 0).setDepth(41);
      else this.add.rectangle(x + 1, 2, 10, 10, 0, 0).setOrigin(0, 0).setStrokeStyle(1, 0x404058).setDepth(41);
      x += 14;
    }
  }

  // -------------------------------------------------------------------------
  // The town street, drawn in the game's pixel style.

  private drawTown(run: RunState): void {
    const g = this.add.graphics();
    // Sky and far hills.
    g.fillStyle(0x78b8e8, 1).fillRect(0, 0, VIEW_WIDTH, 120);
    g.fillStyle(0xa8d8f8, 1).fillRect(0, 70, VIEW_WIDTH, 50);
    g.fillStyle(0x4a8a48, 1);
    for (let x = -20; x < VIEW_WIDTH + 40; x += 70) g.fillEllipse(x, 122, 110, 50);
    // Checkered grass, like the courses (owner, 2026-11-15), and a dirt path.
    for (let y = 120; y < VIEW_HEIGHT; y += 8) for (let x = 0; x < VIEW_WIDTH; x += 8) g.fillStyle(((x + y) / 8) % 2 ? 0x58a848 : 0x4c9840, 1).fillRect(x, y, 8, 8);
    g.fillStyle(0xb08850, 1).fillRect(0, 156, VIEW_WIDTH, 14);
    g.fillStyle(0x987040, 1).fillRect(0, 168, VIEW_WIDTH, 2);
    // Both shops use the shop building for now (Milestone 9 gives each its own look).
    this.add.image(SPOTS[0].x, 152, 'town-shop', 0).setOrigin(0.5, 1);
    this.add.image(SPOTS[1].x, 152, 'town-shop', 0).setOrigin(0.5, 1).setTint(0xb8c8f0);
    this.add.image(SPOTS[2].x, 154, 'town-burrow', 0).setOrigin(0.5, 1);
    this.add.image(SPOTS[3].x, 158, 'town-sign', 0).setOrigin(0.5, 1);
    SPOTS.forEach((s, i) => {
      const t = pixelText(this, shared.manifest, 0, 0, s.label, { color: i === this.sel ? SELECT : UI_TEXT, background: UI_BG });
      t.setPosition(Math.round(s.x - t.width / 2), 174);
      const hit = this.add.rectangle(s.x, 120, 60, 110, 0, 0).setInteractive({ useHandCursor: true });
      hit.on('pointerdown', () => {
        this.sel = i;
        this.enterSpot(run);
      });
    });
    // The hero stands on the path in front of the chosen place, with a pointer above it.
    const s = SPOTS[this.sel]!;
    this.add.image(s.x, 165, 'ball-shadow', 0).setOrigin(0.5, 0.5);
    this.add.image(s.x, 163, 'ball', 0).setOrigin(0.5, 1);
    const cur = this.add.image(s.x, 104 - (s.id === 'continue' ? -14 : s.id === 'burrow' ? -12 : 0), 'cursor', 0);
    this.tweens.add({ targets: cur, y: cur.y - 3, duration: 300, yoyo: true, repeat: -1 });
    const hint = s.id === 'food' ? 'BUY FOOD FOR YOUR BAG. EAT IT BEFORE A COURSE' : s.id === 'gear' ? 'BUY GEAR' : s.id === 'burrow' ? 'STORE GEAR SAFELY. IT SURVIVES IF YOU DIE' : 'LEAVE TOWN AND GO ON WITH THE JOURNEY';
    this.text(3, 186, hint, UI_TEXT);
    this.help(['LEFT/RIGHT: WALK   ENTER: GO IN   B: BAG (EAT FOOD)   U: TEST PANEL']);
  }

  private enterSpot(run: RunState): void {
    const s = SPOTS[this.sel]!;
    this.message = '';
    if (s.id === 'continue') {
      leaveShop(run);
      goRun(this);
      return;
    }
    if (s.id === 'food' || s.id === 'gear') {
      this.which = s.id;
      this.mode = 'shop';
    } else this.mode = s.id;
    this.sel = 0;
    this.redraw(run);
  }

  /** After the cache's pick: back to the clearing (walking), or the map. */
  private leaveCacheScreen(): void {
    if (this.entry === 'cache') this.scene.start('place', { kind: 'cache', back: 'chest' });
    else goRun(this);
  }

  private shopNow(run: RunState) {
    return (this.which === 'food' ? run.foodShop : run.shop)!;
  }

  // -------------------------------------------------------------------------
  // Cards (shop and cache)

  private offerLines(run: RunState, o: Offer): { kind: string; name: string; rarity: string; rarityColor: number; desc: string; icon: string } {
    if (o.kind === 'food') {
      const f = FOODS.get(o.id)!;
      const item = { id: o.id, courses: o.courses ?? 0 };
      return { kind: 'FOOD', name: f.name, rarity: lastsText(item), rarityColor: STAR, desc: foodDesc(o.id).toLowerCase(), icon: f.icon };
    }
    if (o.kind === 'gear') {
      const g = GEAR.get(o.id)!;
      return { kind: g.category.toUpperCase(), name: g.name, rarity: RARITY_INFO[g.rarity].name, rarityColor: RARITY_COLOR[g.rarity]!, desc: g.desc, icon: g.icon };
    }
    if (o.kind === 'upgrade') {
      const u = UPGRADES.get(o.id)!;
      const n = run.upgrades[o.id] ?? 0;
      return { kind: 'UPGRADE', name: u.name, rarity: n ? `YOU HAVE ${n}` : 'FOR THIS RUN', rarityColor: UI_DIM, desc: u.desc, icon: u.icon };
    }
    if (o.kind === 'heal') {
      const amount = run.status === 'cache' ? RUN.cache.heal : RUN.shop.heal.amount;
      return { kind: 'SERVICE', name: 'Patch Up', rarity: 'SERVICE', rarityColor: UI_DIM, desc: `Heal ${amount} health`, icon: 'heart' };
    }
    if (o.kind === 'acorn') {
      const a = ACORNS.get(o.id)!;
      return { kind: 'CONSUMABLE', name: a.name, rarity: RARITY_INFO[a.rarity].name, rarityColor: RARITY_COLOR[a.rarity]!, desc: `+${a.slices} wheel slices next course`, icon: a.sprite };
    }
    if (o.kind === 'grab') {
      // Round 3: the Grab Bag shows what it was once bought.
      const g = o.got ? GEAR.get(o.got) : undefined;
      if (g) return { kind: 'GRAB BAG', name: g.name, rarity: RARITY_INFO[g.rarity].name, rarityColor: RARITY_COLOR[g.rarity]!, desc: g.desc, icon: g.icon };
      return { kind: 'GRAB BAG', name: 'Grab Bag', rarity: 'MYSTERY GEAR', rarityColor: STAR, desc: 'A random gear item, better odds. Once per visit', icon: 'grab-bag' };
    }
    return { kind: 'SERVICE', name: 'Delay the Boss', rarity: 'ONCE PER SHOP', rarityColor: UI_DIM, desc: 'Boss countdown +1', icon: 'node-boss' };
  }

  private drawCard(run: RunState, o: Offer, x: number, y: number, w: number, h: number, selected: boolean, free: boolean, onClick: () => void): void {
    const L = this.offerLines(run, o);
    const why = cannotBuy(run, o, free);
    const dim = !!why;
    this.add.rectangle(x, y, w, h, CARD_BG, 1).setOrigin(0, 0).setStrokeStyle(selected ? 2 : 1, selected ? SELECT : 0x404060);
    const hit = this.add.rectangle(x, y, w, h, 0, 0).setOrigin(0, 0).setInteractive({ useHandCursor: true });
    hit.on('pointerdown', onClick);
    const chars = Math.floor((w - 6) / 4);
    let ty = y + 4;
    this.text(x + 4, ty, L.kind, UI_DIM);
    // Round 3: Sale and Chef's Special tags.
    const tag = o.sale ? 'SALE' : o.special ? 'SPECIAL' : '';
    if (tag && !o.sold) this.text(x + w - 4 - tag.length * 4, ty, tag, BAD);
    ty += 8;
    this.add.image(x + w / 2, ty + 12, L.icon, 0).setScale(2).setAlpha(o.sold ? 0.3 : 1);
    ty += 28;
    for (const l of wrap(L.name, chars)) {
      this.text(x + 4, ty, l, o.sold ? UI_DIM : UI_TEXT);
      ty += 7;
    }
    this.text(x + 4, ty, L.rarity, L.rarityColor);
    ty += 9;
    for (const l of wrap(L.desc, chars)) {
      this.text(x + 4, ty, l, UI_DIM);
      ty += 7;
    }
    const price = o.sold ? 'SOLD' : free ? 'FREE' : `${priceOf(run, o)}`;
    const py = y + h - 12;
    if (!o.sold && !free) this.add.image(x + 3, py - 3, 'star-yellow', 0).setOrigin(0, 0);
    this.text(x + (o.sold || free ? 4 : 16), py, price, o.sold ? UI_DIM : dim ? BAD : STAR);
  }

  private drawShop(run: RunState): void {
    const shop = this.shopNow(run);
    // Milestone 8b: a flat room picture, with the cards in front of its lower part.
    this.add.image(0, 0, this.which === 'food' ? 'room-food' : 'room-gear', 0).setOrigin(0, 0);
    this.add.rectangle(0, 46, VIEW_WIDTH, VIEW_HEIGHT - 46, UI_BG, 0.55).setOrigin(0, 0);
    const w = 86;
    const gap = 6;
    const x0 = Math.round((VIEW_WIDTH - (shop.offers.length * (w + gap) - gap)) / 2);
    shop.offers.forEach((o, i) =>
      this.drawCard(run, o, x0 + i * (w + gap), 50, w, 128, i === this.sel, false, () => {
        this.sel = i;
        this.buySelected(run);
      }),
    );
    if (this.which === 'food') this.text(6, 181, `BAG ${run.bag.length}/${FOOD.bagSlots}. FOOD GOES IN YOUR BAG. EAT IT BEFORE A COURSE (B).`, UI_DIM);
    const rp = rerollPrice(run, this.which);
    this.help([`LEFT/RIGHT: CHOOSE   ENTER: BUY   R: REROLL (${rp === 0 ? 'FREE' : `${rp} STARS`})   ESC: BACK TO TOWN`]);
  }

  /**
   * Buying gear for a filled slot asks first, showing both items (FEATURES.md
   * section 8). Round 3: with both pockets full, it asks which one to replace.
   */
  private withGearCheck(run: RunState, o: Offer, act: (pocket: Pocket) => void): void {
    if (o.kind !== 'gear') return act(1);
    const g = GEAR.get(o.id)!;
    if (!gearFull(run, g.category)) return act(1);
    this.askReplace(run, g.id, [], act, () => this.redraw(run));
  }

  /** "Replace which?" for a new item whose category is full. `head` lines come first. */
  private askReplace(run: RunState, id: string, head: string[], act: (pocket: Pocket) => void, keep: () => void): void {
    const g = GEAR.get(id)!;
    const c = g.category;
    const line = (x: string) => {
      const d = GEAR.get(x)!;
      return `${d.name.toUpperCase()} (${RARITY_INFO[d.rarity].name.toUpperCase()}): ${d.desc.toUpperCase()}`;
    };
    if (!run.pockets.includes(c)) {
      this.confirm = {
        lines: [...head, `REPLACE YOUR ${c.toUpperCase()}?`, '', `YOURS: ${line(run.gear[c]!)}`, `NEW:   ${line(id)}`, '', 'YOURS WILL BE LOST. TIP: STORE IT IN YOUR BURROW FIRST.', 'ENTER: REPLACE   ESC: KEEP MINE'],
        yes: () => act(1),
        no: keep,
      };
    } else {
      this.confirm = {
        lines: [...head, `BOTH ${c.toUpperCase()} POCKETS ARE FULL. REPLACE WHICH?`, '', `NEW: ${line(id)}`, '', 'THE ONE REPLACED WILL BE LOST. TIP: STORE IT IN YOUR BURROW FIRST.', ''],
        choices: [`REPLACE ${line(run.gear[c]!)}`, `REPLACE ${line(run.gear2[c]!)}`, 'KEEP BOTH'],
        pick: 0,
        yes: () => undefined,
        no: keep,
        onPick: (i) => (i === 2 ? keep() : act(i === 0 ? 1 : 2)),
      };
    }
    this.redraw(run);
  }

  private buySelected(run: RunState): void {
    const o = this.shopNow(run).offers[this.sel];
    if (!o) return;
    const why = cannotBuy(run, o);
    if (why) {
      this.say(why, BAD);
      this.redraw(run);
      return;
    }
    this.withGearCheck(run, o, (pocket) => {
      const err = buy(run, this.sel, this.which, pocket);
      this.say(err ?? `BOUGHT ${this.offerLines(run, o).name.toUpperCase()}`, err ? BAD : GOOD);
      // Round 3: a Grab Bag for a full category asks before replacing.
      const grab = waitingGrab(run);
      if (grab) this.askGrab(run, grab);
      this.redraw(run);
    });
  }

  private askGrab(run: RunState, o: Offer): void {
    const g = GEAR.get(o.got!)!;
    this.askReplace(
      run,
      g.id,
      [`THE GRAB BAG HELD ${g.name.toUpperCase()}!`, 'IF YOU KEEP YOURS, IT STAYS IN THE SHOP AT ITS NORMAL PRICE.', ''],
      (pocket) => {
        settleGrab(run, true, pocket);
        this.redraw(run);
      },
      () => {
        settleGrab(run, false);
        this.redraw(run);
      },
    );
  }

  private drawCache(run: RunState): void {
    const cache = run.cache!;
    this.add.rectangle(0, 0, VIEW_WIDTH, VIEW_HEIGHT, 0x22283a, 1).setOrigin(0, 0);
    this.text(6, 19, 'A CACHE! TAKE ONE OF THESE, FREE.', GOOD);
    const w = 90;
    const x0 = Math.round((VIEW_WIDTH - (cache.offers.length * (w + 6) - 6)) / 2);
    cache.offers.forEach((o, i) =>
      this.drawCard(run, o, x0 + i * (w + 6), 30, w, 132, i === this.sel, true, () => {
        this.sel = i;
        this.takeSelected(run);
      }),
    );
    this.help(['LEFT/RIGHT: CHOOSE   ENTER: TAKE IT   ESC: LEAVE WITHOUT TAKING ANYTHING']);
  }

  private takeSelected(run: RunState): void {
    const o = run.cache!.offers[this.sel];
    if (!o) return;
    const why = cannotBuy(run, o, true);
    if (why) {
      this.say(why, BAD);
      this.redraw(run);
      return;
    }
    this.withGearCheck(run, o, (pocket) => {
      takeFromCache(run, this.sel, pocket);
      this.leaveCacheScreen();
    });
  }

  // -------------------------------------------------------------------------
  // The Burrow (owner, 2026-11-15): one stored item per category, safe from death.

  private drawBurrow(run: RunState): void {
    // Milestone 8b: the Burrow's room picture.
    this.add.image(0, 0, 'room-burrow', 0).setOrigin(0, 0);
    this.add.rectangle(0, 16, VIEW_WIDTH, 18, UI_BG, 0.7).setOrigin(0, 0);
    this.text(6, 19, 'YOUR BURROW. GEAR STORED HERE IS SAFE IF YOU DIE,', GOOD);
    this.text(6, 26, 'AND WAITS HERE FOR YOUR NEXT RUN. ONE PER KIND.', GOOD);
    this.text(66, 38, 'WEARING', UI_DIM);
    this.text(248, 38, 'STORED', UI_DIM);
    // Round 3: a row per pocket (second pockets once unlocked); smaller rows when there are more than three.
    const rows = this.burrowRows(run);
    const h = rows.length > 3 ? Math.floor(132 / rows.length) : 44;
    rows.forEach((r, i) => this.drawBurrowRow(run, r.c, r.pocket, 46 + i * h, h - 4, i === this.sel));
    this.text(6, 180, `BLUE STAR STASH: ${session.profile.stash} (YOUR BLUE STARS WERE DEPOSITED WHEN YOU ARRIVED)`, 0x80c8ff);
    this.help(['UP/DOWN: CHOOSE  ENTER: SWAP (STORE, TAKE OUT OR BOTH)  P: SPEND BLUE STARS  ESC: BACK']);
  }

  // Owner, 2026-11-17 (question I): permanent upgrades can be bought in a town's Burrow too, and work at once.

  private permRows(run: RunState) {
    return progressRows(
      session.profile,
      (id) => {
        const err = buyPermanentInTown(run, session.profile, id);
        if (!err) persist();
        return err;
      },
      false,
      // Round 3: a second pocket bought in town works at once.
      (c) => addPocket(run, c),
    );
  }

  private drawPerm(run: RunState): void {
    this.add.rectangle(0, 0, VIEW_WIDTH, VIEW_HEIGHT, 0x2a1c10, 1).setOrigin(0, 0);
    this.text(6, 19, `SPEND BLUE STARS. STASH: ${session.profile.stash}. UPGRADES WORK AT ONCE, FOR GOOD.`, 0x80c8ff);
    drawRows(this, this.permRows(run), this.sel, 6, 28, VIEW_WIDTH - 12, 11, (i) => {
      this.sel = i;
      this.permSelected(run);
    });
    this.help(['UP/DOWN: CHOOSE   ENTER: BUY   ESC: BACK TO THE BURROW']);
  }

  private permSelected(run: RunState): void {
    const r = this.permRows(run)[this.sel];
    if (!r?.act) return;
    const res = r.act();
    if (res.ok) persist();
    this.say(res.say, res.ok ? GOOD : BAD);
    this.redraw(run);
  }

  /** Round 3: one row per pocket the run has. */
  private burrowRows(run: RunState): { c: GearCategory; pocket: Pocket }[] {
    return GEAR_CATEGORIES.flatMap((c) => (run.pockets.includes(c) ? [{ c, pocket: 1 as const }, { c, pocket: 2 as const }] : [{ c, pocket: 1 as const }]));
  }

  private drawBurrowRow(run: RunState, c: GearCategory, pocket: Pocket, y: number, h: number, selected: boolean): void {
    const index = this.burrowRows(run).findIndex((r) => r.c === c && r.pocket === pocket);
    this.add.rectangle(4, y, VIEW_WIDTH - 8, h, CARD_BG, 0.85).setOrigin(0, 0).setStrokeStyle(selected ? 2 : 1, selected ? SELECT : 0x5a4030);
    const hit = this.add.rectangle(4, y, VIEW_WIDTH - 8, h, 0, 0).setOrigin(0, 0).setInteractive({ useHandCursor: true });
    hit.on('pointerdown', () => {
      this.sel = index;
      this.swapSelected(run);
    });
    const mid = y + Math.floor(h / 2) - 3;
    this.text(9, mid, run.pockets.includes(c) ? `${c.toUpperCase()} ${pocket}` : c.toUpperCase(), UI_DIM);
    // The stored item shows once per category, on its first row.
    const compact = h < 40;
    const item = (id: string | null, x: number) => {
      if (!id) {
        this.text(x, mid, '(EMPTY)', UI_DIM);
        return;
      }
      const gd = GEAR.get(id)!;
      if (compact) {
        this.add.image(x + 6, mid + 3, gd.icon, 0);
        this.text(x + 15, mid - 3, gd.name, UI_TEXT);
        this.text(x + 15, mid + 4, RARITY_INFO[gd.rarity].name, RARITY_COLOR[gd.rarity]!);
        return;
      }
      this.add.image(x + 6, y + 20, gd.icon, 0).setScale(2);
      this.text(x + 18, y + 6, gd.name, UI_TEXT);
      this.text(x + 18, y + 13, RARITY_INFO[gd.rarity].name, RARITY_COLOR[gd.rarity]!);
      wrap(gd.desc, 26).forEach((l, k) => this.text(x + 18, y + 21 + k * 7, l, UI_DIM));
    };
    item((pocket === 1 ? run.gear : run.gear2)[c], 54);
    this.text(184, mid, '<>', selected ? SELECT : UI_DIM);
    item(run.burrow[c], 236);
  }

  private swapSelected(run: RunState): void {
    const row = this.burrowRows(run)[this.sel];
    if (!row) return;
    const { c, pocket } = row;
    const worn = (pocket === 1 ? run.gear : run.gear2)[c];
    const stored = run.burrow[c];
    if (!burrowSwap(run, c, pocket)) {
      this.say('NOTHING TO SWAP', BAD);
    } else {
      storeBurrow();
      const name = (id: string | null) => (id ? GEAR.get(id)!.name.toUpperCase() : '');
      this.say(worn && stored ? `SWAPPED: WEARING ${name(stored)}` : worn ? `${name(worn)} STORED SAFELY` : `NOW WEARING ${name(stored)}`, GOOD);
    }
    this.redraw(run);
  }

  // -------------------------------------------------------------------------

  private drawConfirm(lines: string[]): void {
    const t = pixelText(this, shared.manifest, 0, 0, lines.join('\n'), { color: UI_TEXT });
    const w = t.width + 16;
    const h = t.height + 14;
    const c = this.add.container(Math.round((VIEW_WIDTH - w) / 2), Math.round((VIEW_HEIGHT - h) / 2)).setDepth(100);
    c.add(this.add.rectangle(0, 0, w, h, UI_BG, 0.97).setOrigin(0, 0).setStrokeStyle(1, SELECT));
    t.setPosition(8, 7);
    c.add(t);
  }

  private setupKeys(run: RunState): void {
    const kb = this.input.keyboard!;
    const move = (d: number) => () => {
      if (this.confirm) return;
      const n = this.mode === 'town' ? SPOTS.length : this.mode === 'shop' ? this.shopNow(run).offers.length : this.mode === 'cache' ? run.cache!.offers.length : this.mode === 'perm' ? this.permRows(run).length : this.burrowRows(run).length;
      this.sel = (this.sel + d + n) % n;
      this.message = '';
      this.redraw(run);
    };
    const horizontal = (d: number) => () => {
      if (this.confirm?.choices) {
        const n = this.confirm.choices.length;
        this.confirm.pick = ((this.confirm.pick ?? 0) + d + n) % n;
        this.redraw(run);
        return;
      }
      if (this.bag.key(run, d < 0 ? 'left' : 'right')) return;
      if (this.mode !== 'burrow' && this.mode !== 'perm') move(d)();
    };
    const vertical = (d: number) => () => {
      if (this.confirm?.choices) return horizontal(d)();
      if (this.mode === 'burrow' || this.mode === 'perm') move(d)();
    };
    kb.on('keydown-LEFT', horizontal(-1));
    kb.on('keydown-A', horizontal(-1));
    kb.on('keydown-RIGHT', horizontal(1));
    kb.on('keydown-D', horizontal(1));
    kb.on('keydown-UP', vertical(-1));
    kb.on('keydown-W', vertical(-1));
    kb.on('keydown-DOWN', vertical(1));
    kb.on('keydown-S', vertical(1));
    const ok = () => {
      if (this.bag.key(run, 'ok')) return;
      if (this.confirm) {
        const { yes, onPick, pick } = this.confirm;
        this.confirm = null;
        if (onPick) onPick(pick ?? 0);
        else yes();
        return;
      }
      if (this.mode === 'town') this.enterSpot(run);
      else if (this.mode === 'shop') this.buySelected(run);
      else if (this.mode === 'cache') this.takeSelected(run);
      else if (this.mode === 'perm') this.permSelected(run);
      else this.swapSelected(run);
    };
    kb.on('keydown-ENTER', ok);
    kb.on('keydown-SPACE', ok);
    kb.on('keydown-ESC', () => {
      if (this.bag.key(run, 'back')) return;
      if (this.confirm) {
        const no = this.confirm.no;
        this.confirm = null;
        no?.();
        this.redraw(run);
        return;
      }
      this.message = '';
      if (this.mode === 'perm') {
        this.mode = 'burrow';
        this.sel = 0;
        this.redraw(run);
      } else if ((this.mode === 'shop' || this.mode === 'burrow') && this.entry) {
        // Milestone 8b: back outside the door.
        this.scene.start('place', { kind: 'town', back: this.entry });
      } else if (this.mode === 'shop' || this.mode === 'burrow') {
        this.sel = this.mode === 'shop' ? (this.which === 'food' ? 0 : 1) : 2;
        this.mode = 'town';
        this.redraw(run);
      } else if (this.mode === 'cache') {
        this.confirm = {
          lines: ['LEAVE WITHOUT TAKING ANYTHING?', '', 'ENTER: LEAVE   ESC: STAY'],
          yes: () => {
            leaveCache(run);
            this.leaveCacheScreen();
          },
        };
        this.redraw(run);
      }
    });
    kb.on('keydown-B', () => {
      if (this.confirm || this.mode === 'cache') return;
      if (this.bag.open) this.bag.key(run, 'back');
      else this.bag.show(run);
    });
    kb.on('keydown-R', () => {
      if (this.mode !== 'shop' || this.confirm || this.bag.open) return;
      const err = reroll(run, this.which);
      this.say(err ?? 'NEW STOCK!', err ? BAD : GOOD);
      this.redraw(run);
    });
    kb.on('keydown-U', () => getPanel().toggle());
    kb.on('keydown-P', () => {
      if (this.mode !== 'burrow' || this.confirm) return;
      this.mode = 'perm';
      this.sel = 0;
      this.message = '';
      this.redraw(run);
    });
  }

  /** Testing aids in the U panel. */
  private setRunPanel(run: RunState): void {
    const redraw = () => this.redraw(run);
    getPanel().setRun({
      gear: GEAR_LIST.map((g) => ({ id: g.id, label: `${g.name} (${g.rarity})` })),
      upgrades: UPGRADE_LIST.map((u) => ({ id: u.id, label: u.name })),
      countdown: run.countdown,
      canWin: false,
      onStars: () => {
        debugAddStars(run, 20);
        redraw();
      },
      onGear: (id) => {
        setGear(run, id);
        redraw();
      },
      onUpgrade: (id) => {
        addUpgrade(run, id);
        redraw();
      },
      onCountdown: (n) => {
        debugSetCountdown(run, n);
        redraw();
      },
      onWin: () => undefined,
    });
  }
}
