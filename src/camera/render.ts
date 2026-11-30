import type { PhotoEdit } from '../core/types';
import { drawFrame, drawStamp, frameSize, FULL_EDGE, THUMB_EDGE } from './frame';

/** A canvas the renderer can draw on and encode: OffscreenCanvas in the background worker, a <canvas> otherwise. */
export interface Surface {
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
  encode(quality: number): Promise<Blob>;
}
export type MakeSurface = (width: number, height: number) => Surface;

export const FULL_QUALITY = 0.92;
const THUMB_QUALITY = 0.7;

/**
 * The finished photo and its list thumbnail, both cut to the chosen landscape frame. Without a
 * stamp and with a smaller `maxEdge`, it makes the copies kept as reference photos.
 */
export async function renderPhoto(src: CanvasImageSource, width: number, height: number, edit: PhotoEdit, stamp: string | null, make: MakeSurface, maxEdge = FULL_EDGE) {
  const f = frameSize(width, height, edit, maxEdge);
  const full = make(f.width, f.height);
  drawFrame(full.ctx, src, width, height, edit, f.width, f.height);
  if (stamp) drawStamp(full.ctx, stamp, f.width, f.height);
  const fullBlob = await full.encode(maxEdge === FULL_EDGE ? FULL_QUALITY : 0.8);

  const t = frameSize(width, height, edit, THUMB_EDGE);
  const thumb = make(t.width, t.height);
  drawFrame(thumb.ctx, src, width, height, edit, t.width, t.height);
  const thumbBlob = await thumb.encode(THUMB_QUALITY);
  return { full: fullBlob, thumb: thumbBlob };
}

export const offscreenSurface: MakeSurface = (width, height) => {
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('No 2D canvas');
  return { ctx, encode: (quality) => canvas.convertToBlob({ type: 'image/jpeg', quality }) };
};

export const domSurface: MakeSurface = (width, height) => {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('This browser cannot process photos.');
  return {
    ctx,
    encode: (quality) =>
      new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not save the photo.'))), 'image/jpeg', quality)),
  };
};
