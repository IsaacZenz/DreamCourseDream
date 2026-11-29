/**
 * Option B (owner, 2026-11-28): keep 1-pixel box outlines on the art's pixel grid.
 *
 * Phaser centres a rectangle's outline on its edge, so a 1-pixel outline
 * covers half a pixel on each side. On a 384 x 216 canvas that still lands on
 * one whole pixel, but on a screen-sized canvas (the art scaled by a whole
 * number) it straddles two art pixels, half an art pixel off the grid. Here a
 * rectangle with an odd outline width draws its outline half a pixel inside
 * its edge instead, so it covers exactly one art pixel, as before.
 *
 * Imported once, for its effect, by game.ts.
 */
import Phaser from 'phaser';

interface StrokedRect {
  isStroked: boolean;
  isRounded?: boolean;
  lineWidth: number;
  pathData: number[];
}

const proto = Phaser.GameObjects.Rectangle.prototype as unknown as {
  updateData: (this: StrokedRect) => unknown;
  setStrokeStyle: (this: StrokedRect & { updateData: () => unknown }, ...args: unknown[]) => unknown;
};

const updateData = proto.updateData;
proto.updateData = function (this: StrokedRect) {
  const out = updateData.call(this);
  if (this.isStroked && !this.isRounded && this.lineWidth % 2 === 1 && this.pathData.length) {
    const xs = this.pathData.filter((_, i) => i % 2 === 0);
    const ys = this.pathData.filter((_, i) => i % 2 === 1);
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    this.pathData = this.pathData.map((v, i) => (i % 2 === 0 ? (v === x0 ? v + 0.5 : v === x1 ? v - 0.5 : v) : v === y0 ? v + 0.5 : v === y1 ? v - 0.5 : v));
  }
  return out;
};

const setStrokeStyle = proto.setStrokeStyle;
proto.setStrokeStyle = function (this: StrokedRect & { updateData: () => unknown }, ...args: unknown[]) {
  const out = setStrokeStyle.apply(this, args);
  this.updateData();
  return out;
};
