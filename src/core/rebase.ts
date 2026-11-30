import { uid } from './ids';
import type { EvidenceFolder, EvidenceItem, ListFolder } from './types';

const key = (folder: string, path: string[], name: string) => [folder, ...path, name].map((p) => p.trim().toLowerCase()).join('/');

/** A short fingerprint of a list, to remember which version an engineer chose to ignore. */
export function listHash(folders: ListFolder[]): string {
  const s = JSON.stringify(folders);
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return `${s.length}-${(h >>> 0).toString(36)}`;
}

export interface Rebased {
  folders: EvidenceFolder[];
  /** New names from the list, now waiting to be taken. */
  added: number;
  /** Names no longer on the list that had no photos; they disappear. */
  removed: number;
  /** Names no longer on the list that have photos; they stay, marked as not on the list. */
  kept: number;
  /** Names whose "{3}" photo count changed. */
  recounted: number;
}

/**
 * Brings a machine already in progress onto a newer master list without losing a photo.
 * Matching is by folder, subfolder and name as written in the list; a renamed photo counts
 * as one removed and one added, so its photos stay under the old name.
 */
export function rebaseOnList(current: EvidenceFolder[], list: ListFolder[]): Rebased {
  // Items waiting to be matched, per name, in list order: a name the list repeats is matched
  // one occurrence at a time, so each copy keeps its own photos.
  const queues = new Map<string, EvidenceItem[]>();
  for (const f of current) {
    for (const i of f.items) {
      const k = key(f.name, i.path, i.name);
      queues.set(k, [...(queues.get(k) ?? []), i]);
    }
  }
  const used = new Set<string>();
  let added = 0;
  let recounted = 0;

  const folders: EvidenceFolder[] = list.map((lf) => {
    const existing = current.find((f) => f.name.trim().toLowerCase() === lf.name.trim().toLowerCase());
    const items = lf.shots.map((s): EvidenceItem => {
      const match = queues.get(key(lf.name, s.path, s.name))?.shift();
      if (match) {
        used.add(match.id);
        if ((match.need ?? 1) !== (s.count ?? 1)) recounted++;
        const { need: _old, ...rest } = match;
        void _old;
        return { ...rest, path: s.path, name: s.name, extra: false, ...(s.count ? { need: s.count } : {}) };
      }
      added++;
      return { id: uid(), path: s.path, name: s.name, extra: false, na: false, photos: [], ...(s.count ? { need: s.count } : {}) };
    });
    return { id: existing?.id ?? uid(), name: lf.name, items };
  });

  let removed = 0;
  let kept = 0;
  for (const f of current) {
    for (const i of f.items) {
      if (used.has(i.id)) continue;
      if (!i.photos.length && !i.extra) {
        removed++;
        continue;
      }
      if (!i.extra) kept++;
      let target = folders.find((x) => x.name.trim().toLowerCase() === f.name.trim().toLowerCase());
      if (!target) folders.push((target = { id: f.id, name: f.name, items: [] }));
      target.items.push({ ...i, extra: true });
    }
  }
  return { folders, added, removed, kept, recounted };
}

export const hasChanges = (r: Rebased) => r.added + r.removed + r.kept + r.recounted > 0;
