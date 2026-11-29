/**
 * Round 9L step B4: the colour grade's maths, kept free of Phaser so tests can
 * run it in Node (finish.ts applies it).
 */
import type { GradeB } from '../../content/atmosphere';

/** Luminance weights for saturation (the usual Rec. 601 ones). */
const LUMA = [0.299, 0.587, 0.114] as const;

/**
 * The grade as a 4 x 5 colour matrix (Phaser's layout: each row is r, g, b, a
 * weights then an offset in 0..255): saturation, then contrast round middle
 * grey, then gain per channel, then lift added.
 */
export function gradeMatrix(g: Pick<GradeB, 'saturation' | 'contrast' | 'gain' | 'lift'>): number[] {
  const m: number[] = [];
  for (let i = 0; i < 3; i++) {
    const row = [0, 1, 2].map((j) => ((1 - g.saturation) * LUMA[j]! + (i === j ? g.saturation : 0)) * g.contrast * g.gain[i]!);
    const offset = ((0.5 - 0.5 * g.contrast) * g.gain[i]! + g.lift[i]!) * 255;
    m.push(...row, 0, offset);
  }
  // Alpha: always solid (the blur run before the grade leaves pixels see-through).
  m.push(0, 0, 0, 0, 255);
  return m;
}
