import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { RefEntry, RefMeta } from '../core/references';
import type { EvidenceSet, MasterList, Settings, StoredPhoto } from '../core/types';

interface QcDB extends DBSchema {
  evidence: { key: string; value: EvidenceSet };
  masterLists: { key: string; value: MasterList };
  photos: { key: string; value: StoredPhoto };
  /** Photos as the camera gave them, kept until the machine is exported so they can be turned or reframed. */
  originals: { key: string; value: Blob };
  /** Reference photos per machine type, kept after their machines are deleted. */
  references: { key: string; value: RefEntry; indexes: { machine: string } };
  meta: { key: string; value: unknown };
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
  return (await (await db()).get('photos', id)) ?? null;
}

export async function putPhoto(id: string, photo: StoredPhoto): Promise<void> {
  await (await db()).put('photos', photo, id);
}

/** Deletes the finished photos and their originals. */
export async function deletePhotos(ids: string[]): Promise<void> {
  if (!ids.length) return;
  const tx = (await db()).transaction(['photos', 'originals'], 'readwrite');
  await Promise.all([...ids.flatMap((id) => [tx.objectStore('photos').delete(id), tx.objectStore('originals').delete(id)]), tx.done]);
}

export async function putOriginal(id: string, file: Blob): Promise<void> {
  await (await db()).put('originals', file, id);
}

export async function getOriginal(id: string): Promise<Blob | null> {
  return (await (await db()).get('originals', id)) ?? null;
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
  return (await (await db()).get('references', key)) ?? null;
}

export async function putReferences(entries: RefEntry[]): Promise<void> {
  if (!entries.length) return;
  const tx = (await db()).transaction('references', 'readwrite');
  await Promise.all([...entries.map((r) => tx.store.put(r)), tx.done]);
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
