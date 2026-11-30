/// <reference lib="webworker" />
import type { PhotoEdit } from '../core/types';
import { offscreenSurface, renderPhoto } from './render';

/** Renders and encodes photos off the main thread, so the screen stays responsive while a photo is saved. */
export interface RenderRequest {
  id: number;
  bitmap: ImageBitmap;
  edit: PhotoEdit;
  stamp: string | null;
  maxEdge: number;
}
export type RenderReply = { id: number; ok: true; full: Blob; thumb: Blob } | { id: number; ok: false; error: string };

const scope = self as unknown as DedicatedWorkerGlobalScope;

scope.onmessage = async (ev: MessageEvent<RenderRequest>) => {
  const { id, bitmap, edit, stamp, maxEdge } = ev.data;
  try {
    const out = await renderPhoto(bitmap, bitmap.width, bitmap.height, edit, stamp, offscreenSurface, maxEdge);
    scope.postMessage({ id, ok: true, ...out } satisfies RenderReply);
  } catch (err) {
    scope.postMessage({ id, ok: false, error: err instanceof Error ? err.message : String(err) } satisfies RenderReply);
  } finally {
    bitmap.close();
  }
};
