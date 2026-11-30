import { create } from 'zustand';
import { renderStored } from '../camera/processImage';
import { toast } from '../components/ui';
import { itemName, needsFt, safeName } from '../core/evidence';
import { uid, nowISO } from '../core/ids';
import { diffLists, type ParsedList } from '../core/masterList';
import { plural } from '../core/format';
import { rebaseOnList } from '../core/rebase';
import type { EvidenceFolder, EvidenceItem, EvidencePhoto, EvidenceSet, MasterList, PhotoEdit, Settings, TeamInfo } from '../core/types';
import { deleteDoc, deleteOriginals, deletePhotos, getMeta, getOriginal, loadAll, putDoc, putOriginal, putPhoto, saveSettingsDoc, setMeta, wipeDatabase } from './db';
import { fetchTeamMaster, publishTeamMaster, type PublishError } from './remote';

interface AppState {
  ready: boolean;
  storageError: string | null;
  settings: Settings;
  evidence: EvidenceSet[];
  masterLists: MasterList[];
  /** The team master list this phone last downloaded. */
  team: TeamInfo | null;
  /** The server asked for the team code: this phone gets no updates until it is entered again. */
  locked: boolean;
  /** Goes up each time a photo's finished copy is made again, so thumbnails and previews reload. */
  photoRev: Record<string, number>;

  init(): Promise<void>;
  saveSettings(patch: Partial<Settings>): Promise<void>;

  /** Adds new machines and replaces lists of machines already known (matched by name). */
  saveMasterLists(lists: ParsedList[], source: string): Promise<void>;
  deleteMasterList(id: string): Promise<void>;
  /** Downloads the team master list if it changed. Returns a line for the engineer, or null when nothing changed. */
  syncTeam(): Promise<string | null>;
  publishTeam(lists: ParsedList[], source: string): Promise<{ ok: true; message: string } | { ok: false; error: PublishError; missing?: string[] }>;
  /** Moves a machine in progress onto the current master list for its machine. */
  applyList(evidenceId: string): Promise<void>;
  dismissList(evidenceId: string, hash: string): Promise<void>;

  createEvidence(listId: string, number: string): Promise<string>;
  updateEvidence(id: string, change: (e: EvidenceSet) => void, opts?: { touch?: boolean }): Promise<void>;
  deleteEvidence(id: string): Promise<void>;
  /**
   * Stores the photo as taken straight away, so it can never be lost, and makes the finished photo
   * in the background. With `replaceId`, it takes that photo's place (and FT number).
   */
  addPhoto(evidenceId: string, itemId: string, file: Blob, opts: { edit?: PhotoEdit; ft?: string; replaceId?: string }): Promise<string>;
  /** Turns or reframes a photo again from its original. */
  editPhoto(evidenceId: string, itemId: string, photoId: string, edit: PhotoEdit): Promise<void>;
  /** After export: frees the originals of a machine's photos. */
  dropOriginals(evidenceId: string): Promise<void>;
  setPhotoFt(evidenceId: string, itemId: string, photoId: string, ft: string): Promise<void>;
  deletePhoto(evidenceId: string, itemId: string, photoId: string): Promise<void>;
  addExtraItem(evidenceId: string, folderId: string, path: string[], name: string): Promise<string>;
  deleteItem(evidenceId: string, itemId: string): Promise<void>;
  wipeAll(): Promise<void>;
}

const defaultSettings = (): Settings => ({
  engineerName: '',
  splitMB: 90,
  theme: 'system',
  deviceId: uid(),
});

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const findItem = (e: EvidenceSet, itemId: string) => e.folders.flatMap((f) => f.items).find((i) => i.id === itemId);

/**
 * Before version 3, photo evidence had free categories with a typed name per photo.
 * Each category becomes a folder and each name an extra item, so nothing taken is lost.
 */
type OldSet = Omit<EvidenceSet, 'folders' | 'machine' | 'number'> & {
  title?: string;
  machineCode?: string;
  categories?: { name: string; photos: (EvidencePhoto & { name: string })[] }[];
};
function migrateEvidence(raw: EvidenceSet | OldSet): EvidenceSet | null {
  if ('folders' in raw && raw.folders) return null;
  const old = raw as OldSet;
  const folders: EvidenceFolder[] = (old.categories ?? []).map((c) => {
    const items: EvidenceItem[] = [];
    c.photos.forEach((p, n) => {
      const name = safeName(p.name) || `Photo ${n + 1}`;
      const same = items.find((i) => sameName(i.name, name));
      const photo = { id: p.id, takenAt: p.takenAt, bytes: p.bytes };
      if (same) same.photos.push(photo);
      else items.push({ id: uid(), path: [], name, extra: true, na: false, photos: [photo] });
    });
    return { id: uid(), name: safeName(c.name) || 'General', items };
  });
  const { title, machineCode, categories: _drop, ...rest } = old;
  void _drop;
  return { ...rest, machine: safeName(title) || safeName(machineCode) || 'Machine', number: safeName(machineCode) || safeName(title), folders };
}

/**
 * Earlier builds of version 3 had one "FT number" per machine. It identified the machine, so it
 * becomes the machine number, and photos that used it for {fixture} keep it as their own FT number.
 */
function migrateFt(e: EvidenceSet & { ft?: string }): EvidenceSet | null {
  if (typeof e.number === 'string') return null;
  const { ft = '', ...rest } = e;
  const folders = rest.folders.map((f) => ({
    ...f,
    items: f.items.map((i) => (needsFt(i) ? { ...i, photos: i.photos.map((p) => ({ ...p, ft: p.ft ?? ft })) } : i)),
  }));
  return { ...rest, number: ft || rest.machine, folders };
}

export const useApp = create<AppState>((set, get) => ({
  ready: false,
  storageError: null,
  settings: defaultSettings(),
  evidence: [],
  masterLists: [],
  team: null,
  locked: false,
  photoRev: {},

  async init() {
    try {
      const data = await loadAll();
      const settings = { ...defaultSettings(), ...(data.settings ?? {}) };
      if (!data.settings) await saveSettingsDoc(settings);
      const evidence = await Promise.all(
        (data.evidence as (EvidenceSet | OldSet)[]).map(async (e) => {
          const current = migrateEvidence(e) ?? (e as EvidenceSet);
          const migrated = migrateFt(current);
          if (migrated || current !== e) await putDoc('evidence', migrated ?? current);
          return migrated ?? current;
        }),
      );
      const team = (await getMeta<TeamInfo>('team')) ?? null;
      set({ evidence, masterLists: data.masterLists, settings, team, ready: true });
      // Photos saved just before the app was closed are finished now.
      void finishPending();
      // Ask once for persistent storage so the browser does not evict inspections.
      if (!(await getMeta<boolean>('persistAsked')) && navigator.storage?.persist) {
        await setMeta('persistAsked', true);
        navigator.storage.persist().catch(() => undefined);
      }
    } catch (err) {
      set({ ready: true, storageError: err instanceof Error ? err.message : String(err) });
    }
  },

  async saveSettings(patch) {
    const settings = { ...get().settings, ...patch };
    set({ settings });
    await saveSettingsDoc(settings);
  },

  async saveMasterLists(lists, source) {
    let all = [...get().masterLists];
    for (const l of lists) {
      const existing = all.find((x) => sameName(x.machine, l.machine));
      const t = nowISO();
      const next: MasterList = existing
        ? { ...existing, machine: l.machine, folders: l.folders, source, updatedAt: t }
        : { id: uid(), createdAt: t, updatedAt: t, deviceId: get().settings.deviceId, machine: l.machine, folders: l.folders, source };
      all = existing ? all.map((x) => (x.id === next.id ? next : x)) : [...all, next];
      await putDoc('masterLists', next);
    }
    set({ masterLists: all });
  },

  async deleteMasterList(id) {
    set({ masterLists: get().masterLists.filter((l) => l.id !== id) });
    await deleteDoc('masterLists', id);
  },

  async syncTeam() {
    const result = await fetchTeamMaster();
    if (result === 'locked' || get().locked) set({ locked: result === 'locked' });
    const remote = result === 'locked' ? null : result;
    const known = get().team;
    if (!remote || remote.version === known?.version) return null;
    const before = get().masterLists;
    // The team list is the source of truth: machines missing from it are removed from the phone.
    const gone = before.filter((l) => !remote.lists.some((r) => sameName(r.machine, l.machine)));
    for (const l of gone) await deleteDoc('masterLists', l.id);
    set({ masterLists: before.filter((l) => !gone.includes(l)) });
    await get().saveMasterLists(
      remote.lists.map((l) => ({ ...l, warnings: [] })),
      remote.source,
    );
    const { version, publishedAt, publishedBy, source } = remote;
    const team = { version, publishedAt, publishedBy, source };
    await setMeta('team', team);
    set({ team });
    if (!known) return `Master list downloaded: ${plural(remote.lists.length, 'machine')}.`;
    const changes = remote.lists
      .map((l) => {
        const old = before.find((b) => sameName(b.machine, l.machine));
        if (!old) return `${l.machine} new`;
        const d = diffLists(old, l);
        return d.added || d.removed ? `${l.machine} +${d.added} −${d.removed}` : '';
      })
      .concat(gone.map((l) => `${l.machine} removed`))
      .filter(Boolean);
    return changes.length ? `Master list updated: ${changes.join(', ')}` : null;
  },

  async publishTeam(lists, source) {
    const r = await publishTeamMaster(lists, source, get().settings.engineerName);
    if (!r.ok) return r;
    await get().syncTeam();
    return { ok: true, message: `Published to the team: ${plural(lists.length, 'machine')}.` };
  },

  async applyList(evidenceId) {
    const e = get().evidence.find((x) => x.id === evidenceId);
    const list = e && get().masterLists.find((l) => sameName(l.machine, e.machine));
    if (!e || !list) return;
    const r = rebaseOnList(e.folders, list.folders);
    await get().updateEvidence(evidenceId, (d) => {
      d.folders = r.folders;
      delete d.dismissedList;
    });
  },

  async dismissList(evidenceId, hash) {
    await get().updateEvidence(evidenceId, (d) => void (d.dismissedList = hash), { touch: false });
  },

  async createEvidence(listId, number) {
    const list = get().masterLists.find((l) => l.id === listId);
    if (!list) throw new Error('That machine list is no longer on this phone.');
    const t = nowISO();
    // The list is copied in, so a newer upload never changes photo evidence already started.
    const e: EvidenceSet = {
      id: uid(),
      createdAt: t,
      updatedAt: t,
      deviceId: get().settings.deviceId,
      machine: list.machine,
      number: safeName(number),
      engineer: get().settings.engineerName,
      exportedAt: null,
      folders: list.folders.map((f) => ({
        id: uid(),
        name: f.name,
        items: f.shots.map((s) => ({ id: uid(), path: s.path, name: s.name, extra: false, na: false, photos: [], ...(s.count ? { need: s.count } : {}) })),
      })),
    };
    set({ evidence: [...get().evidence, e] });
    await putDoc('evidence', e);
    return e.id;
  },

  async updateEvidence(id, change, opts = { touch: true }) {
    const current = get().evidence.find((e) => e.id === id);
    if (!current) return;
    const next = structuredClone(current);
    change(next);
    if (opts.touch !== false) next.updatedAt = nowISO();
    set({ evidence: get().evidence.map((e) => (e.id === id ? next : e)) });
    await putDoc('evidence', next);
  },

  async deleteEvidence(id) {
    const e = get().evidence.find((x) => x.id === id);
    set({ evidence: get().evidence.filter((x) => x.id !== id) });
    await deleteDoc('evidence', id);
    if (e) await deletePhotos(e.folders.flatMap((f) => f.items.flatMap((i) => i.photos.map((p) => p.id))));
  },

  async addPhoto(evidenceId, itemId, file, { edit, ft, replaceId }) {
    const photo: EvidencePhoto = { id: uid(), takenAt: nowISO(), bytes: file.size, pending: true, ...(edit ? { edit } : {}) };
    const clean = safeName(ft);
    if (clean) photo.ft = clean;
    await putOriginal(photo.id, file);
    await get().updateEvidence(evidenceId, (e) => {
      const item = findItem(e, itemId);
      if (!item) return;
      const at = replaceId ? item.photos.findIndex((p) => p.id === replaceId) : -1;
      if (at >= 0) item.photos[at] = { ...photo, ...(!clean && item.photos[at].ft ? { ft: item.photos[at].ft } : {}) };
      else item.photos.push(photo);
      item.na = false;
    });
    if (replaceId) await deletePhotos([replaceId]);
    void finishPending();
    return photo.id;
  },

  async editPhoto(evidenceId, itemId, photoId, edit) {
    await get().updateEvidence(evidenceId, (e) => {
      const p = findItem(e, itemId)?.photos.find((x) => x.id === photoId);
      if (!p) return;
      p.edit = edit;
      p.pending = true;
    });
    void finishPending();
  },

  async dropOriginals(evidenceId) {
    const e = get().evidence.find((x) => x.id === evidenceId);
    if (!e) return;
    await deleteOriginals(e.folders.flatMap((f) => f.items.flatMap((i) => i.photos.filter((p) => !p.pending).map((p) => p.id))));
  },

  async setPhotoFt(evidenceId, itemId, photoId, ft) {
    await get().updateEvidence(evidenceId, (e) => {
      const p = findItem(e, itemId)?.photos.find((x) => x.id === photoId);
      if (p) p.ft = safeName(ft);
    });
  },

  async deletePhoto(evidenceId, itemId, photoId) {
    await get().updateEvidence(evidenceId, (e) => {
      const item = findItem(e, itemId);
      if (item) item.photos = item.photos.filter((p) => p.id !== photoId);
    });
    await deletePhotos([photoId]);
  },

  async addExtraItem(evidenceId, folderId, path, name) {
    const item: EvidenceItem = { id: uid(), path, name, extra: true, na: false, photos: [] };
    await get().updateEvidence(evidenceId, (e) => void e.folders.find((f) => f.id === folderId)?.items.push(item));
    return item.id;
  },

  async deleteItem(evidenceId, itemId) {
    const e = get().evidence.find((x) => x.id === evidenceId);
    const item = e && findItem(e, itemId);
    await get().updateEvidence(evidenceId, (d) => {
      for (const f of d.folders) f.items = f.items.filter((i) => i.id !== itemId);
    });
    if (item) await deletePhotos(item.photos.map((p) => p.id));
  },

  async wipeAll() {
    const keep = { engineerName: get().settings.engineerName };
    await wipeDatabase();
    const settings = { ...defaultSettings(), ...keep };
    await saveSettingsDoc(settings);
    if (get().team) await setMeta('team', get().team);
    // Machine lists are set-up, not work, so they stay.
    set({ evidence: [], settings });
  },
}));

let finishing = false;

/**
 * Makes the finished photo for every photo saved as taken, one at a time so the phone never holds
 * more than one full-size photo in memory. Runs again whenever a photo is saved or reframed.
 */
async function finishPending(): Promise<void> {
  if (finishing) return;
  finishing = true;
  try {
    for (;;) {
      const job = useApp
        .getState()
        .evidence.flatMap((e) => e.folders.flatMap((f) => f.items.flatMap((item) => item.photos.filter((p) => p.pending).map((photo) => ({ e, item, photo })))))[0];
      if (!job) break;
      const { e, item, photo } = job;
      const asked = JSON.stringify(photo.edit ?? null);
      try {
        const file = await getOriginal(photo.id);
        if (!file) throw new Error('The photo as taken is no longer on this phone.');
        const { edit, ...stored } = await renderStored(file, photo.edit, new Date(photo.takenAt));
        await putPhoto(photo.id, stored);
        await useApp.getState().updateEvidence(e.id, (d) => {
          const p = findItem(d, item.id)?.photos.find((x) => x.id === photo.id);
          if (!p) return;
          p.bytes = stored.full.size;
          // Reframed again while this one was being made: leave it for the next round.
          if (JSON.stringify(p.edit ?? null) !== asked) return;
          p.edit = edit;
          delete p.pending;
        });
      } catch {
        await useApp.getState().updateEvidence(e.id, (d) => {
          const it = findItem(d, item.id);
          if (it) it.photos = it.photos.filter((x) => x.id !== photo.id);
        });
        await deletePhotos([photo.id]);
        toast(`A photo of ${itemName(item)} could not be saved. Please take it again.`, 'bad');
      }
      const rev = useApp.getState().photoRev;
      useApp.setState({ photoRev: { ...rev, [photo.id]: (rev[photo.id] ?? 0) + 1 } });
    }
  } finally {
    finishing = false;
  }
}
