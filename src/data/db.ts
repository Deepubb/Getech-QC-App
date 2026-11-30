import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { RefEntry, RefMeta } from '../core/references';
import type { EvidenceSet, MasterList, Settings, StoredPhoto } from '../core/types';

/**
 * A picture as stored: normally a Blob. Safari on iPhone sometimes refuses to store a Blob
 * ("Error preparing Blob/File data to be stored in object store"); it is then stored as its bytes.
 */
type Stored = Blob | { bytes: ArrayBuffer; type: string };
type Packed<T, K extends keyof T> = Omit<T, K> & { [P in K]: Stored };

interface QcDB extends DBSchema {
  evidence: { key: string; value: EvidenceSet };
  masterLists: { key: string; value: MasterList };
  photos: { key: string; value: Packed<StoredPhoto, 'full' | 'thumb'> };
  /** Photos as the camera gave them, kept until the machine is exported so they can be turned or reframed. */
  originals: { key: string; value: Stored };
  /** Reference photos per machine type, kept after their machines are deleted. */
  references: { key: string; value: Packed<RefEntry, 'full' | 'thumb'>; indexes: { machine: string } };
  meta: { key: string; value: unknown };
}

const unpack = (v: Stored): Blob => (v instanceof Blob ? v : new Blob([v.bytes], { type: v.type }));

/** Set once this phone has refused a Blob, so later pictures go straight in as bytes. */
let bytesOnly = false;

/**
 * Stores pictures so they always go in: first as a fresh copy held in memory (a File picked from
 * the camera, or a picture made in the background, can point at data Safari cannot hand over), then,
 * if this phone still refuses, as plain bytes.
 */
async function putPictures<T>(value: T, fields: (keyof T)[], write: (v: T) => Promise<unknown>): Promise<void> {
  const as = async (mode: 'blob' | 'bytes') => {
    const out = { ...value } as Record<keyof T, unknown>;
    for (const f of fields) {
      const b = value[f] as unknown as Blob;
      const bytes = await b.arrayBuffer();
      out[f] = mode === 'blob' ? new Blob([bytes], { type: b.type }) : { bytes, type: b.type };
    }
    return out as T;
  };
  if (!bytesOnly) {
    try {
      await write(await as('blob'));
      return;
    } catch (err) {
      // Only a refused Blob is worth a second try; a full disk is not.
      if (err instanceof DOMException && err.name === 'QuotaExceededError') throw err;
      bytesOnly = true;
    }
  }
  await write(await as('bytes'));
}

/** Stores a single picture, keyed. */
async function putPicture(store: 'originals', key: string, blob: Blob): Promise<void> {
  const d = await db();
  await putPictures({ v: blob }, ['v'], ({ v }) => d.put(store, v, key));
}

export type DocStore = 'evidence' | 'masterLists';

const DB_NAME = 'getech-qc';
const DB_VERSION = 5;
let dbPromise: Promise<IDBPDatabase<QcDB>> | null = null;

/** Every read and write goes through this module, so sync or encryption can be added later in one place. */
export function db(): Promise<IDBPDatabase<QcDB>> {
  dbPromise ??= openDB<QcDB>(DB_NAME, DB_VERSION, {
    upgrade(d, oldVersion) {
      if (oldVersion < 1) {
        d.createObjectStore('evidence', { keyPath: 'id' });
        d.createObjectStore('photos');
        d.createObjectStore('meta');
      }
      if (oldVersion < 3) {
        // Version 3 is photo evidence only: checklists, their templates and the old photo
        // templates are gone; photo names now come from uploaded master lists.
        const raw = d as unknown as IDBDatabase;
        for (const old of ['checklists', 'templates', 'shotlists', 'photoTemplates']) {
          if (raw.objectStoreNames.contains(old)) raw.deleteObjectStore(old);
        }
        d.createObjectStore('masterLists', { keyPath: 'id' });
      }
      if (oldVersion < 4) d.createObjectStore('originals');
      if (oldVersion < 5) d.createObjectStore('references', { keyPath: 'key' }).createIndex('machine', 'machine');
    },
  });
  return dbPromise;
}

export async function loadAll() {
  const d = await db();
  const [evidence, masterLists, settings] = await Promise.all([
    d.getAll('evidence'),
    d.getAll('masterLists'),
    d.get('meta', 'settings') as Promise<Settings | undefined>,
  ]);
  return { evidence, masterLists, settings };
}

export async function putDoc<S extends DocStore>(store: S, value: QcDB[S]['value']): Promise<void> {
  await (await db()).put(store, value);
}

export async function deleteDoc(store: DocStore, id: string): Promise<void> {
  await (await db()).delete(store, id);
}

export async function saveSettingsDoc(s: Settings): Promise<void> {
  await (await db()).put('meta', s, 'settings');
}

export async function getMeta<T>(key: string): Promise<T | undefined> {
  return (await (await db()).get('meta', key)) as T | undefined;
}

export async function setMeta(key: string, value: unknown): Promise<void> {
  await (await db()).put('meta', value, key);
}

export async function getPhoto(id: string): Promise<StoredPhoto | null> {
  const p = await (await db()).get('photos', id);
  return p ? { full: unpack(p.full), thumb: unpack(p.thumb) } : null;
}

export async function putPhoto(id: string, photo: StoredPhoto): Promise<void> {
  const d = await db();
  await putPictures(photo, ['full', 'thumb'], (v) => d.put('photos', v, id));
}

/** Deletes the finished photos and their originals. */
export async function deletePhotos(ids: string[]): Promise<void> {
  if (!ids.length) return;
  const tx = (await db()).transaction(['photos', 'originals'], 'readwrite');
  await Promise.all([...ids.flatMap((id) => [tx.objectStore('photos').delete(id), tx.objectStore('originals').delete(id)]), tx.done]);
}

export async function putOriginal(id: string, file: Blob): Promise<void> {
  await putPicture('originals', id, file);
}

export async function getOriginal(id: string): Promise<Blob | null> {
  const v = await (await db()).get('originals', id);
  return v ? unpack(v) : null;
}

export async function hasOriginal(id: string): Promise<boolean> {
  return (await (await db()).getKey('originals', id)) !== undefined;
}

/** Frees the space originals take once a machine is exported; the finished photos stay. */
export async function deleteOriginals(ids: string[]): Promise<void> {
  if (!ids.length) return;
  const tx = (await db()).transaction('originals', 'readwrite');
  await Promise.all([...ids.map((id) => tx.store.delete(id)), tx.done]);
}

/** A machine type's reference photos, without loading the pictures. */
export async function getReferenceMeta(machine: string): Promise<RefMeta[]> {
  const all = await (await db()).getAllFromIndex('references', 'machine', machine);
  return all.map(({ full: _f, thumb: _t, ...meta }) => (void _f, void _t, meta));
}

export async function getReference(key: string): Promise<RefEntry | null> {
  const r = await (await db()).get('references', key);
  return r ? { ...r, full: unpack(r.full), thumb: unpack(r.thumb) } : null;
}

export async function putReferences(entries: RefEntry[]): Promise<void> {
  const d = await db();
  for (const r of entries) await putPictures(r, ['full', 'thumb'], (v) => d.put('references', v));
}

/** Every machine type with saved references: how many, and where they came from. */
export async function referenceSummary(): Promise<{ machine: string; count: number; sources: string[]; savedAt: string }[]> {
  const out = new Map<string, { machine: string; count: number; sources: Set<string>; savedAt: string }>();
  let cursor = await (await db()).transaction('references').store.openCursor();
  while (cursor) {
    const r = cursor.value;
    const m = out.get(r.machine) ?? { machine: r.machine, count: 0, sources: new Set<string>(), savedAt: '' };
    m.count++;
    m.sources.add(r.source);
    if (r.savedAt > m.savedAt) m.savedAt = r.savedAt;
    out.set(r.machine, m);
    cursor = await cursor.continue();
  }
  return [...out.values()].map((m) => ({ ...m, sources: [...m.sources] }));
}

export async function deleteReferences(machine: string): Promise<void> {
  const d = await db();
  const keys = await d.getAllKeysFromIndex('references', 'machine', machine);
  const tx = d.transaction('references', 'readwrite');
  await Promise.all([...keys.map((k) => tx.store.delete(k)), tx.done]);
}

/** Deletes all photo evidence and settings; machine lists are kept. */
export async function wipeDatabase(): Promise<void> {
  const d = await db();
  const tx = d.transaction(['evidence', 'photos', 'originals', 'references', 'meta'], 'readwrite');
  await Promise.all([...tx.objectStoreNames].map((n) => tx.objectStore(n).clear()));
  await tx.done;
}
