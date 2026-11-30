import { safeName } from './names';
import type { ListFolder, ListShot, MasterList } from './types';

/**
 * A master sheet: the first row holds the main folders (one per column), and every cell below
 * a heading is a photo for that folder. "EPSON > Loader Robot" puts the photo "Loader Robot" in
 * the subfolder "EPSON"; a cell without ">" is just the photo name. A number in braces at the end,
 * "CCTV {3}", asks for that many photos of the name.
 */
export interface ParsedList {
  machine: string;
  folders: ListFolder[];
  warnings: string[];
}

export const shotKey = (s: ListShot) => [...s.path, s.name].map((p) => p.toLowerCase()).join('/');

const COUNT = /\{\s*(\d{1,2})\s*\}\s*$/;

/** Reads one cell. Returns null when nothing usable is left after cleaning. */
export function parseCell(cell: unknown): ListShot | null {
  let text = String(cell ?? '');
  const count = Number(COUNT.exec(text)?.[1] ?? 1);
  text = text.replace(COUNT, '');
  const parts = text.split('>').map((p) => safeName(p));
  const name = parts.pop() ?? '';
  if (!name) return null;
  return { path: parts.filter(Boolean), name, ...(count > 1 ? { count } : {}) };
}

export function sheetToList(sheetName: string, rows: unknown[][]): ParsedList | null {
  const machine = safeName(sheetName);
  const warnings: string[] = [];
  const headerAt = rows.findIndex((r) => r.some((c) => String(c ?? '').trim()));
  if (!machine || headerAt < 0) return null;
  const header = rows[headerAt];
  const width = Math.max(...rows.map((r) => r.length));
  const folders: ListFolder[] = [];
  const seenFolders = new Set<string>();

  for (let col = 0; col < width; col++) {
    const name = safeName(String(header[col] ?? ''));
    const cells = rows.slice(headerAt + 1).map((r) => r[col]).filter((c) => String(c ?? '').trim());
    if (!name) {
      if (cells.length) warnings.push(`Column ${col + 1} has photo names but no heading, so it was left out.`);
      continue;
    }
    if (seenFolders.has(name.toLowerCase())) {
      warnings.push(`Two columns are called "${name}"; only the first was used.`);
      continue;
    }
    seenFolders.add(name.toLowerCase());
    // Every row is kept as written, repeats included; a repeated name is numbered in the zip.
    // A heading with nothing under it stays as an empty folder.
    const shots = cells.map(parseCell).filter((s): s is ListShot => !!s);
    folders.push({ name, shots });
  }
  return folders.some((f) => f.shots.length) ? { machine, folders, warnings } : null;
}

/** Photos a list asks for, counting "{3}" names three times. */
export const shotCount = (l: Pick<MasterList, 'folders'>) => l.folders.reduce((a, f) => a + f.shots.reduce((b, s) => b + (s.count ?? 1), 0), 0);

const PLACEHOLDER = /\{\s*(fixture|ft)\s*\}/gi;

export const hasFixture = (text: string) => new RegExp(PLACEHOLDER.source, 'i').test(text);

export const usesFixture = (l: Pick<MasterList, 'folders'>) => l.folders.some((f) => f.shots.some((s) => [...s.path, s.name].some(hasFixture)));

/** Fills {fixture} with the FT number. Left as written until an FT number is given. */
export function fillFixture(text: string, ft: string): string {
  const v = safeName(ft);
  return v ? text.replace(PLACEHOLDER, v) : text;
}

/** How a name with {fixture} reads before an FT number is given: "End Effector_[FT]". */
export const showFixture = (text: string) => text.replace(PLACEHOLDER, '[FT]');

/** What uploading a new version of a list changes, counted by folder/subfolder/name (repeats and "{3}" count each time). */
export function diffLists(before: Pick<MasterList, 'folders'>, after: Pick<MasterList, 'folders'>) {
  const counts = (l: Pick<MasterList, 'folders'>) => {
    const m = new Map<string, number>();
    for (const f of l.folders) for (const s of f.shots) {
      const k = `${f.name.toLowerCase()}/${shotKey(s)}`;
      m.set(k, (m.get(k) ?? 0) + (s.count ?? 1));
    }
    return m;
  };
  const a = counts(before);
  const b = counts(after);
  let added = 0;
  let removed = 0;
  for (const k of new Set([...a.keys(), ...b.keys()])) {
    const d = (b.get(k) ?? 0) - (a.get(k) ?? 0);
    if (d > 0) added += d;
    else removed -= d;
  }
  return { added, removed };
}
