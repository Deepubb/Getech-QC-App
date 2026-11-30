import type { PhotoEdit } from '../core/types';

/**
 * Every saved photo is a landscape 16:9 frame, because the QC report it goes into is landscape.
 * The photo is turned in quarter turns and either fills the frame (cropped; `x`/`y` choose which
 * part shows) or fits whole inside it with plain bars at the sides.
 */
export const FRAME = 16 / 9;
/** Longest side of a saved photo: a 12 MP phone photo keeps its own pixels, and every phone browser can draw it. */
export const FULL_EDGE = 4096;
export const THUMB_EDGE = 320;
export const BARS = '#1b1d1e';

/** Upright photos are turned to landscape by default; the engineer turns them back on the check screen if needed. */
export function defaultEdit(width: number, height: number): PhotoEdit {
  return { rotate: width < height ? 270 : 0, fit: 'fill', x: 0, y: 0 };
}

const clamp = (v: number) => Math.max(-1, Math.min(1, Number.isFinite(v) ? v : 0));

/** Width and height of the photo once turned. */
export function turned(width: number, height: number, rotate: PhotoEdit['rotate']): [number, number] {
  return rotate % 180 ? [height, width] : [width, height];
}

/** The saved frame: as many of the photo's own pixels as fit, up to `maxEdge` wide. */
export function frameSize(width: number, height: number, edit: PhotoEdit, maxEdge: number): { width: number; height: number } {
  const [w, h] = turned(width, height, edit.rotate);
  const native = edit.fit === 'fill' ? Math.min(w, h * FRAME) : Math.max(w, h * FRAME);
  const out = Math.max(1, Math.round(Math.min(maxEdge, native)));
  return { width: out, height: Math.max(1, Math.round(out / FRAME)) };
}

/**
 * How the photo sits in a frame of `frameW`×`frameH`: its scale, how far it can move each way
 * (only when it fills and overflows), and the offset of its centre for the chosen `x`/`y`.
 */
export function placement(width: number, height: number, edit: PhotoEdit, frameW: number, frameH: number) {
  const [w, h] = turned(width, height, edit.rotate);
  const scale = edit.fit === 'fill' ? Math.max(frameW / w, frameH / h) : Math.min(frameW / w, frameH / h);
  const spareX = Math.max(0, (w * scale - frameW) / 2);
  const spareY = Math.max(0, (h * scale - frameH) / 2);
  return { scale, spareX, spareY, dx: clamp(edit.x) * spareX, dy: clamp(edit.y) * spareY };
}

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** Draws the photo into a frame of `frameW`×`frameH`, exactly as it will be saved. */
export function drawFrame(ctx: Ctx, src: CanvasImageSource, width: number, height: number, edit: PhotoEdit, frameW: number, frameH: number) {
  const { scale, dx, dy } = placement(width, height, edit, frameW, frameH);
  ctx.fillStyle = BARS;
  ctx.fillRect(0, 0, frameW, frameH);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.save();
  ctx.translate(frameW / 2 + dx, frameH / 2 + dy);
  ctx.rotate((edit.rotate * Math.PI) / 180);
  ctx.drawImage(src, (-width * scale) / 2, (-height * scale) / 2, width * scale, height * scale);
  ctx.restore();
}

export function stampText(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** The capture time, bottom left, drawn last so it is always upright on the finished photo. */
export function drawStamp(ctx: Ctx, stamp: string, frameW: number, frameH: number) {
  const fs = Math.max(14, Math.round(frameW / 55));
  const pad = Math.round(fs * 0.45);
  ctx.font = `600 ${fs}px system-ui, sans-serif`;
  const tw = ctx.measureText(stamp).width;
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  ctx.fillRect(pad, frameH - fs - pad * 3, tw + pad * 2, fs + pad * 2);
  ctx.fillStyle = '#fff';
  ctx.textBaseline = 'top';
  ctx.fillText(stamp, pad * 2, frameH - fs - pad * 2);
}

/** Moves the framing by a drag of `dxPx`×`dyPx` on a preview `frameW`×`frameH` wide. */
export function dragEdit(edit: PhotoEdit, width: number, height: number, frameW: number, frameH: number, dxPx: number, dyPx: number): PhotoEdit {
  const { spareX, spareY } = placement(width, height, edit, frameW, frameH);
  return {
    ...edit,
    x: spareX ? clamp(edit.x + dxPx / spareX) : 0,
    y: spareY ? clamp(edit.y + dyPx / spareY) : 0,
  };
}

/** A quarter turn left (-90) or right (+90); the framing starts from the centre again. */
export function turn(edit: PhotoEdit, by: 90 | -90): PhotoEdit {
  return { ...edit, rotate: (((edit.rotate + by) % 360) + 360) % 360 as PhotoEdit['rotate'], x: 0, y: 0 };
}
