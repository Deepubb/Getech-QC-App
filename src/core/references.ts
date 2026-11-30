import { safeName } from './names';
import { hasFixture } from './masterList';
import type { EvidenceSet, ListFolder } from './types';

/**
 * Reference photos show how a name was photographed on an earlier machine of the same type, so
 * the engineer knows what to capture and how to frame it. They are matched by machine type,
 * folder, subfolder and name (ignoring capitals), and by photo number for names with "{3}".
 */

const norm = (s: string) => safeName(s).toLowerCase();

/** Where a reference belongs: one per machine type, folder, subfolder, name and photo number. */
export const refKey = (machine: string, folder: string, path: string[], name: string, index: number) =>
  `${[machine, folder, ...path, name].map(norm).join('/')}#${Math.max(1, index)}`;

export const refMachine = (machine: string) => norm(machine);

/** A saved reference photo: a 1280 px copy, kept on the phone after its machine is gone. */
export interface RefEntry {
  key: string;
  /** Machine type, lower case, for looking up a type's whole set. */
  machine: string;
  folder: string;
  path: string[];
  name: string;
  index: number;
  ft?: string;
  /** Where it came from: a machine number, or the zip's file name. */
  source: string;
  savedAt: string;
  /** Chosen on purpose ("Use as reference", or imported): later exports do not replace it. */
  pinned?: boolean;
  /** The photo it was made from, when made on this phone. */
  photoId?: string;
  full: Blob;
  thumb: Blob;
}
export type RefMeta = Omit<RefEntry, 'full' | 'thumb'>;

/** A reference to show: a saved copy, or a photo of another machine still on this phone. */
export type Ref = { kind: 'saved'; key: string; label: string; ft?: string } | { kind: 'photo'; photoId: string; label: string; ft?: string };

/** The photo of another machine for this name and photo number (or its first photo of the name). */
export function fromMachine(other: EvidenceSet, folder: string, path: string[], name: string, index: number): { photoId: string; ft?: string } | null {
  const f = other.folders.find((x) => norm(x.name) === norm(folder));
  if (!f) return null;
  const want = [...path, name].map(norm).join('/');
  const photos = f.items.filter((i) => !i.extra && [...i.path, i.name].map(norm).join('/') === want).flatMap((i) => i.photos.filter((p) => !p.pending));
  const p = photos[index - 1] ?? photos[0];
  return p ? { photoId: p.id, ...(p.ft ? { ft: p.ft } : {}) } : null;
}

/** Which references a machine uses: the saved set for its type (default), one other machine, or none. */
export type RefSource = 'auto' | 'none' | string;

/**
 * The reference for one photo of a name: from the chosen machine; or, by default, the saved set
 * for the machine type, then the most recently worked-on other machine of the same type.
 */
export function resolveRef(
  e: EvidenceSet,
  all: EvidenceSet[],
  saved: Map<string, RefMeta>,
  folder: string,
  path: string[],
  name: string,
  index: number,
): Ref | null {
  const source: RefSource = e.refSource ?? 'auto';
  if (source === 'none') return null;
  if (source !== 'auto') {
    const other = all.find((x) => x.id === source);
    const hit = other && fromMachine(other, folder, path, name, index);
    return hit ? { kind: 'photo', photoId: hit.photoId, label: other.number || other.machine, ft: hit.ft } : null;
  }
  const s = saved.get(refKey(e.machine, folder, path, name, index)) ?? saved.get(refKey(e.machine, folder, path, name, 1));
  if (s) return { kind: 'saved', key: s.key, label: s.source, ft: s.ft };
  const others = all.filter((x) => x.id !== e.id && norm(x.machine) === norm(e.machine)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  for (const other of others) {
    const hit = fromMachine(other, folder, path, name, index);
    if (hit) return { kind: 'photo', photoId: hit.photoId, label: other.number || other.machine, ft: hit.ft };
  }
  return null;
}

/** A photo in an export zip, matched back to the master list name it was taken for. */
export interface ZipMatch {
  folder: string;
  path: string[];
  name: string;
  ft?: string;
  /** The " (2)" number in the file name, if any. */
  n?: number;
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Reads "Machine Verification/EPSON/Loader Robot (2).jpg" back to its list name, folder and
 * subfolder, and "Gripper_FT01.jpg" back to "Gripper_{fixture}" with FT01.
 */
export function matchZipPath(list: ListFolder[], filePath: string): ZipMatch | null {
  const parts = filePath.split('/').filter(Boolean);
  if (parts.length < 2 || !/\.jpe?g$/i.test(parts[parts.length - 1])) return null;
  const file = parts[parts.length - 1].replace(/\.jpe?g$/i, '');
  const lf = list.find((f) => norm(f.name) === norm(parts[0]));
  if (!lf) return null;
  const sub = parts.slice(1, -1).map(norm).join('/');
  const numbered = / \((\d+)\)$/.exec(file);
  const tries: { base: string; n?: number }[] = [{ base: file }];
  if (numbered) tries.push({ base: file.slice(0, numbered.index), n: Number(numbered[1]) });
  const shots = lf.shots.filter((s) => s.path.map(norm).join('/') === sub);
  // A name as written wins ("Belt (2)" is a name); then the same name numbered "Belt (2)" = Belt, photo 2.
  for (const t of tries) {
    const s = shots.find((x) => !hasFixture(x.name) && norm(x.name) === norm(t.base));
    if (s) return { folder: lf.name, path: s.path, name: s.name, ...(t.n ? { n: t.n } : {}) };
  }
  // An FT number never ends in " (2)": try the numbered reading first.
  for (const t of [...tries].reverse()) {
    for (const s of shots.filter((x) => hasFixture(x.name))) {
      const pattern = safeName(s.name)
        .split(/\{\s*(?:fixture|ft)\s*\}/i)
        .map(escape)
        .join('(.+?)');
      const m = new RegExp(`^${pattern}$`, 'i').exec(t.base);
      if (m) return { folder: lf.name, path: s.path, name: s.name, ft: m[1], ...(t.n ? { n: t.n } : {}) };
    }
  }
  return null;
}

/** Gives matched zip photos their photo numbers per name, in file-name order. */
export function numberMatches<T extends { match: ZipMatch; file: string }>(machine: string, found: T[]): (T & { key: string; index: number })[] {
  const sorted = [...found].sort((a, b) => a.file.localeCompare(b.file, undefined, { numeric: true }));
  const seen = new Map<string, number>();
  return sorted.map((x) => {
    const base = refKey(machine, x.match.folder, x.match.path, x.match.name, 1).replace(/#1$/, '');
    const index = (seen.get(base) ?? 0) + 1;
    seen.set(base, index);
    return { ...x, key: `${base}#${index}`, index };
  });
}
