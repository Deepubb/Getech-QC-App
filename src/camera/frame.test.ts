import { describe, expect, it } from 'vitest';
import { defaultEdit, dragEdit, frameSize, placement, turn } from './frame';

const fill = { rotate: 0, fit: 'fill', x: 0, y: 0 } as const;

describe('landscape frame', () => {
  it('turns upright photos to landscape by default and leaves landscape ones alone', () => {
    expect(defaultEdit(3024, 4032)).toEqual({ rotate: 270, fit: 'fill', x: 0, y: 0 });
    expect(defaultEdit(4032, 3024)).toEqual(fill);
  });
  it('keeps a 12 MP photo at its own pixels, always 16:9 landscape', () => {
    expect(frameSize(4032, 3024, fill, 4096)).toEqual({ width: 4032, height: 2268 });
    expect(frameSize(3024, 4032, { ...fill, rotate: 270 }, 4096)).toEqual({ width: 4032, height: 2268 });
    // Upright and not turned: the middle band fills the landscape frame.
    expect(frameSize(3024, 4032, fill, 4096)).toEqual({ width: 3024, height: 1701 });
  });
  it('caps big photos at 4096 px and fits a whole upright photo between bars', () => {
    expect(frameSize(8160, 6120, fill, 4096)).toEqual({ width: 4096, height: 2304 });
    expect(frameSize(3024, 4032, { ...fill, fit: 'fit' }, 4096)).toEqual({ width: 4096, height: 2304 });
    expect(frameSize(4032, 3024, fill, 320)).toEqual({ width: 320, height: 180 });
  });
  it('lets a filling photo move only along the side it overflows', () => {
    const p = placement(4000, 3000, fill, 1600, 900);
    expect(p.spareX).toBe(0);
    expect(p.spareY).toBeCloseTo(150);
    const fit = placement(3000, 4000, { ...fill, fit: 'fit' }, 1600, 900);
    expect([fit.spareX, fit.spareY]).toEqual([0, 0]);
  });
  it('drags within the overflow and stops at the edges', () => {
    const e = dragEdit(fill, 4000, 3000, 1600, 900, 0, 75);
    expect(e.y).toBeCloseTo(0.5);
    expect(dragEdit(e, 4000, 3000, 1600, 900, 0, 9999).y).toBe(1);
    expect(dragEdit(e, 4000, 3000, 1600, 900, 500, 0).x).toBe(0);
  });
  it('turns a quarter at a time and recentres', () => {
    expect(turn({ ...fill, y: 0.4 }, -90)).toEqual({ ...fill, rotate: 270 });
    expect(turn({ ...fill, rotate: 270 }, 90).rotate).toBe(0);
    expect(turn(turn(fill, 90), 90).rotate).toBe(180);
  });
});
