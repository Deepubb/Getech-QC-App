import type { PhotoEdit, StoredPhoto } from '../core/types';
import { defaultEdit, FULL_EDGE, stampText } from './frame';
import type { RenderReply, RenderRequest } from './photo.worker';
import { domSurface, renderPhoto } from './render';

export interface Decoded {
  src: ImageBitmap | HTMLImageElement;
  width: number;
  height: number;
  close(): void;
}

/** Decodes a photo the right way up (phones record how they were held in the file). */
export async function decode(file: Blob): Promise<Decoded> {
  if ('createImageBitmap' in window) {
    try {
      const bm = await createImageBitmap(file, { imageOrientation: 'from-image' });
      return { src: bm, width: bm.width, height: bm.height, close: () => bm.close() };
    } catch {
      /* fall through to <img> decoding, e.g. for formats ImageBitmap rejects */
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('That file could not be read as an image.'));
      el.src = url;
    });
    await img.decode?.().catch(() => undefined);
    return { src: img, width: img.naturalWidth, height: img.naturalHeight, close: () => undefined };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** A small copy for the check screen, so turning and dragging stay smooth. */
export async function previewOf(file: Blob, maxEdge = 1280): Promise<{ canvas: HTMLCanvasElement; width: number; height: number }> {
  const d = await decode(file);
  try {
    const scale = Math.min(1, maxEdge / Math.max(d.width, d.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(d.width * scale));
    canvas.height = Math.max(1, Math.round(d.height * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('This browser cannot process photos.');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(d.src, 0, 0, canvas.width, canvas.height);
    return { canvas, width: d.width, height: d.height };
  } finally {
    d.close();
  }
}

let worker: Worker | null | undefined;
let nextId = 1;
const waiting = new Map<number, (r: RenderReply) => void>();

/** The background renderer, when this phone's browser can draw off the main thread. */
function backgroundWorker(): Worker | null {
  if (worker !== undefined) return worker;
  try {
    const able = typeof OffscreenCanvas !== 'undefined' && 'convertToBlob' in OffscreenCanvas.prototype && !!new OffscreenCanvas(1, 1).getContext('2d');
    worker = able ? new Worker(new URL('./photo.worker.ts', import.meta.url), { type: 'module' }) : null;
    worker?.addEventListener('message', (ev: MessageEvent<RenderReply>) => {
      waiting.get(ev.data.id)?.(ev.data);
      waiting.delete(ev.data.id);
    });
    worker?.addEventListener('error', () => {
      // The worker could not start (an older browser): render on the main thread from now on.
      worker = null;
      for (const [id, done] of waiting) done({ id, ok: false, error: 'worker' });
      waiting.clear();
    });
  } catch {
    worker = null;
  }
  return worker;
}

function inWorker(w: Worker, bitmap: ImageBitmap, edit: PhotoEdit, stamp: string | null, maxEdge: number): Promise<RenderReply> {
  const id = nextId++;
  return new Promise((resolve) => {
    waiting.set(id, resolve);
    w.postMessage({ id, bitmap, edit, stamp, maxEdge } satisfies RenderRequest, [bitmap]);
  });
}

/** Renders off the main thread when possible, else on it. */
async function render(file: Blob, asked: PhotoEdit | undefined, stamp: string | null, maxEdge: number): Promise<StoredPhoto & { edit: PhotoEdit }> {
  const w = backgroundWorker();
  if (w) {
    const d = await decode(file);
    const edit = asked ?? defaultEdit(d.width, d.height);
    if (typeof ImageBitmap !== 'undefined' && d.src instanceof ImageBitmap) {
      const r = await inWorker(w, d.src, edit, stamp, maxEdge);
      if (r.ok) return { full: r.full, thumb: r.thumb, edit };
      // Fall back to the main thread with a fresh copy; the worker took the first one.
    } else d.close();
  }
  const d = await decode(file);
  try {
    const edit = asked ?? defaultEdit(d.width, d.height);
    return { ...(await renderPhoto(d.src, d.width, d.height, edit, stamp, domSurface, maxEdge)), edit };
  } finally {
    d.close();
  }
}

/** A 1280 px copy of a finished photo (and a thumbnail), kept as a reference for later machines. */
export async function referenceCopy(file: Blob): Promise<StoredPhoto> {
  const { full, thumb } = await render(file, { rotate: 0, fit: 'fill', x: 0, y: 0 }, null, 1280);
  return { full, thumb };
}

/**
 * Makes the finished photo from the original: turned and framed as chosen, up to 4096 px wide,
 * stamped with the capture time and re-encoded as high-quality JPEG. Re-encoding drops EXIF, including GPS.
 * Without a framing (photos saved straight from the gallery), upright photos are turned to landscape.
 */
export function renderStored(file: Blob, asked: PhotoEdit | undefined, takenAt: Date): Promise<StoredPhoto & { edit: PhotoEdit }> {
  return render(file, asked, stampText(takenAt), FULL_EDGE);
}
