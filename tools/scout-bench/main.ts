/**
 * Ember Scout bench page: draws the bench (bench.ts) on a canvas at an integer
 * scale with nearest-neighbour sampling. All game sprites are looked up by id
 * in the asset manifest; the scout strips come from the art delivery and its
 * animations.json.
 */
import manifestJson from '../../assets/manifest.json';
import sheetJson from '../../art/source/ember-scout-v1/animations.json';
import { buildDrawList, courseBounds, project } from '../../src/render/iso.ts';
import { groundAt } from '../../src/sim/ball.ts';
import { STEP_HEIGHT, STEPS_PER_SECOND } from '../../src/content/tuning.ts';
import { ScoutBench, sheetFromDelivery, type DeliverySheet } from './bench.ts';


interface SpriteEntry {
  file: string;
  frameWidth: number;
  frameHeight: number;
  frames: string[];
  anchor: [number, number];
}
const SPRITES = (manifestJson as unknown as { sprites: Record<string, SpriteEntry> }).sprites;
const DELIVERY = sheetJson as unknown as DeliverySheet;
const SHEET = sheetFromDelivery(DELIVERY);
/** One ground contact point for every scout state: the feet line of the 22 x 22 canvas, centred. */
const SCOUT_ANCHOR: [number, number] = [11, 18];

const gameUrls = import.meta.glob('../../assets/sprites/{tile-grass,face-earth-left,face-earth-right,exit,ball,ball-shadow,armadillo,armadillo-left,grave-round,rank-veteran}.png', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
const scoutUrls = import.meta.glob('../../art/source/ember-scout-v1/sprites/*.png', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
const NEEDED = ['tile-grass', 'face-earth-left', 'face-earth-right', 'exit', 'ball', 'ball-shadow', 'armadillo', 'armadillo-left', 'grave-round', 'rank-veteran'];

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((ok, fail) => {
    const img = new Image();
    img.onload = () => ok(img);
    img.onerror = () => fail(new Error(`could not load ${url}`));
    img.src = url;
  });
}

async function main(): Promise<void> {
  const images = new Map<string, HTMLImageElement>();
  await Promise.all([
    ...NEEDED.map(async (id) => {
      const file = SPRITES[id]!.file.split('/').pop()!;
      const url = gameUrls[`../../assets/sprites/${file}`];
      if (!url) throw new Error(`missing sprite ${id}`);
      images.set(id, await loadImage(url));
    }),
    ...Object.values(SHEET.animations).flatMap((a) =>
      Object.values(a.art).map(async (f) => {
        images.set(f, await loadImage(scoutUrls[`../../art/source/ember-scout-v1/${f}`]!));
      }),
    ),
  ]);

  const bench = new ScoutBench(SHEET, 1);
  const course = bench.play.course;
  const bounds = courseBounds(course);
  const pad = 10;
  const ox = -bounds.left + pad;
  const oy = -bounds.top + pad + 14;
  const low = document.createElement('canvas');
  low.width = Math.ceil(bounds.right - bounds.left + pad * 2);
  low.height = Math.ceil(bounds.bottom - bounds.top + pad * 2 + 14);
  const g = low.getContext('2d')!;
  const view = document.getElementById('view') as HTMLCanvasElement;
  const vg = view.getContext('2d')!;

  let scale = 3;
  function fit(): void {
    const avail = (view.parentElement?.clientWidth ?? 600) - 16;
    scale = Math.max(1, Math.min(4, Math.floor(avail / low.width)));
    view.width = low.width * scale;
    view.height = low.height * scale;
  }
  fit();
  addEventListener('resize', fit);

  function draw(id: string, frame: string | number, x: number, y: number): void {
    const s = SPRITES[id]!;
    const i = typeof frame === 'number' ? frame : Math.max(0, s.frames.indexOf(frame));
    g.drawImage(images.get(id)!, i * s.frameWidth, 0, s.frameWidth, s.frameHeight, Math.round(x + ox - s.anchor[0]), Math.round(y + oy - s.anchor[1]), s.frameWidth, s.frameHeight);
  }

  const footprint = document.getElementById('footprint') as HTMLInputElement;
  function ring(x: number, y: number, z: number, r: number, colour: string): void {
    g.strokeStyle = colour;
    g.beginPath();
    for (let k = 0; k <= 32; k++) {
      const a = (k / 32) * Math.PI * 2;
      const p = project(x + Math.cos(a) * r, y + Math.sin(a) * r, z / STEP_HEIGHT);
      if (k === 0) g.moveTo(p.x + ox, p.y + oy);
      else g.lineTo(p.x + ox, p.y + oy);
    }
    g.stroke();
  }

  function render(): void {
    const play = bench.play;
    g.clearRect(0, 0, low.width, low.height);
    const list = buildDrawList(course, { exitOpen: play.exitOpen }).sort((a, b) => a.depth - b.depth);
    for (const p of list) draw(p.sprite, p.frame, p.x, p.y);

    // Things standing on the field, back to front.
    const things: { key: number; paint: () => void }[] = [];
    const s = bench.scout;
    const f = bench.anim.frame(bench.now);
    if (f) {
      things.push({
        key: s.x + s.y,
        paint: () => {
          const p = project(s.x, s.y, s.z / STEP_HEIGHT);
          const w = DELIVERY.frameWidth;
          g.drawImage(images.get(f.art)!, f.frame * w, 0, w, DELIVERY.frameHeight, Math.round(p.x + ox - SCOUT_ANCHOR[0]), Math.round(p.y + oy - SCOUT_ANCHOR[1]), w, DELIVERY.frameHeight);
          // The game's rank badge over a Veteran.
          if (bench.rank === 1 && f.anim !== 'defeat') draw('rank-veteran', 0, p.x, p.y - SCOUT_ANCHOR[1] - 2);
        },
      });
    } else {
      // Removed: the marker the game leaves behind (a gravestone since 2026-11-29) shows from now on.
      for (const fl of play.flags) {
        things.push({ key: fl.x + fl.y, paint: () => { const p = project(fl.x, fl.y, fl.z / STEP_HEIGHT); draw(fl.def.sprite, fl.raised ? 'raised' : 'lowered', p.x, p.y); } });
      }
    }
    const b = play.shot?.ball ?? play.ball;
    things.push({
      key: b.x + b.y,
      paint: () => {
        const ground = project(b.x, b.y, (groundAt(course, b.x, b.y)?.h ?? b.z) / STEP_HEIGHT);
        draw('ball-shadow', 'idle', ground.x, ground.y);
        const p = project(b.x, b.y, b.z / STEP_HEIGHT);
        if (play.shot) draw('ball', 'idle', p.x, p.y);
        else {
          // Standing armadillo, turned towards the scout.
          const sp = project(s.x, s.y, 0);
          const right = sp.x >= p.x;
          const up = sp.y < p.y;
          draw(right ? 'armadillo' : 'armadillo-left', `${up ? 'u' : 'd'}${right ? 'r' : 'l'}-stand`, p.x, p.y);
        }
      },
    });
    things.sort((a, c) => a.key - c.key).forEach((t) => t.paint());

    if (footprint.checked) {
      g.lineWidth = 1;
      if (!s.defeated && s.def.shape.kind === 'round') ring(s.x, s.y, s.z, s.def.shape.r, '#ffe14d');
      ring(b.x, b.y, b.z, play.tuning.ballRadius, '#7fd4ff');
    }

    vg.imageSmoothingEnabled = false;
    vg.clearRect(0, 0, view.width, view.height);
    vg.drawImage(low, 0, 0, view.width, view.height);
  }

  // Controls.
  let speed = 1;
  const $ = (id: string) => document.getElementById(id) as HTMLButtonElement;
  $('bite').onclick = () => bench.armadilloAhead();
  $('hit').onclick = () => {
    bench.armadilloBeside();
    bench.shootAtScout();
  };
  $('stun').onclick = () => bench.stunScout();
  $('reset').onclick = () => bench.reset();
  const rankButtons = [...document.querySelectorAll<HTMLButtonElement>('#ranks [data-rank]')];
  for (const btn of rankButtons) {
    btn.onclick = () => {
      const r = Number(btn.dataset.rank) === 1 ? 1 : 0;
      bench.reset(r);
      for (const o of rankButtons) o.setAttribute('aria-pressed', String(o === btn));
    };
  }
  $('step').onclick = () => {
    setSpeed(0);
    bench.step();
  };
  const speedButtons = [...document.querySelectorAll<HTMLButtonElement>('#speeds [data-speed]')];
  function setSpeed(v: number): void {
    speed = v;
    for (const btn of speedButtons) btn.setAttribute('aria-pressed', String(Number(btn.dataset.speed) === v));
  }
  for (const btn of speedButtons) btn.onclick = () => setSpeed(Number(btn.dataset.speed));

  const stateBox = document.getElementById('state')!;
  const notesBox = document.getElementById('notes')!;
  let shownNotes = '';
  function panel(): void {
    const play = bench.play;
    const s = bench.scout;
    const f = bench.anim.frame(bench.now);
    const rows: [string, string][] = [
      ['Time', `${(bench.now / 1000).toFixed(3)} s (step ${bench.steps})`],
      ['Scout', f ? `${f.anim} · frame ${f.frame} · facing ${f.facing}` : 'removed'],
      ['Scout health', s.defeated ? '0 (defeated)' : String(s.health)],
      ['Armadillo', `${play.health} health · ${play.shots} shots`],
      ['Game', play.status === 'playing' ? (play.shot ? 'ball moving' : play.phase) : play.status],
    ];
    stateBox.innerHTML = rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('');
    $('bite').disabled = !!play.shot || s.defeated || play.status !== 'playing';
    $('hit').disabled = !bench.canShoot();
    $('stun').disabled = s.defeated || play.status !== 'playing';
    const key = bench.notes.map((n) => n.ms + n.text).join('|');
    if (key !== shownNotes) {
      shownNotes = key;
      notesBox.innerHTML = bench.notes
        .slice()
        .reverse()
        .map((n) => `<li><span class="t">${(n.ms / 1000).toFixed(3)}</span> ${n.ok === true ? '<span class="ok">✓</span> ' : n.ok === false ? '<span class="bad">✗</span> ' : ''}${n.text}</li>`)
        .join('');
    }
  }

  const stepMs = 1000 / STEPS_PER_SECOND;
  let acc = 0;
  let last = performance.now();
  function frame(t: number): void {
    acc += Math.min(100, t - last) * speed;
    last = t;
    while (acc >= stepMs) {
      bench.step();
      acc -= stepMs;
    }
    render();
    panel();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  // Exposed for automated checks.
  (window as unknown as { bench: ScoutBench }).bench = bench;
}

main().catch((e: unknown) => {
  document.body.insertAdjacentHTML('beforeend', `<p class="bad">${String(e)}</p>`);
});
