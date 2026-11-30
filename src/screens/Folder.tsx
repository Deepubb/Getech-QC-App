import { Ban, Camera, Check, ChevronRight, Crop, ImagePlus, Loader2, MoreHorizontal, Pin, Plus, RotateCcw, Trash2, Undo2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { useCamera } from '../components/Camera';
import { CheckPhoto, type AfterSave } from '../components/CheckPhoto';
import { refCaption, RefImage, useReferences } from '../components/References';
import { PhotoView } from '../components/PhotoView';
import { ProgressBar } from '../components/ProgressBar';
import { revokeThumb, Thumb } from '../components/Thumb';
import { AppBar, ConfirmSheet, Sheet, toast, vibrate } from '../components/ui';
import {
  groupByPath,
  isMissing,
  itemName,
  itemPath,
  nameClash,
  needOf,
  needsFt,
  nextMissing,
  photoFileNames,
  progressOf,
  safeName,
  setTitle,
  usedFts,
} from '../core/evidence';
import { fmtDateTime, plural } from '../core/format';
import { fillFixture, parseCell, showFixture } from '../core/masterList';
import type { Ref } from '../core/references';
import type { EvidenceFolder, EvidenceItem, EvidencePhoto, EvidenceSet, PhotoEdit } from '../core/types';
import { getOriginal, hasOriginal } from '../data/db';
import { useApp } from '../data/store';

type Target = { itemId: string; replaceId?: string } | { extra: { path: string[]; name: string } };
type Filter = 'all' | 'todo' | 'done';

export function FolderScreen() {
  const { id = '', folderId = '' } = useParams();
  const e = useApp((s) => s.evidence.find((x) => x.id === id));
  if (!e) return <Navigate to="/" replace />;
  const folder = e.folders.find((f) => f.id === folderId);
  if (!folder) return <Navigate to={`/evidence/${e.id}`} replace />;
  return <FolderView key={folder.id} e={e} folder={folder} />;
}

const findFolder = (evidenceId: string, folderId: string) =>
  useApp
    .getState()
    .evidence.find((x) => x.id === evidenceId)
    ?.folders.find((f) => f.id === folderId);
const findItem = (evidenceId: string, folderId: string, itemId: string) => findFolder(evidenceId, folderId)?.items.find((i) => i.id === itemId);

/** Photos waiting on the check screen: one from the camera, or several picked from the gallery. */
type Checking = { files: File[]; at: number; itemId: string; replaceId?: string; createdExtra?: boolean; savedAny?: boolean };
/** A saved photo being turned or reframed again from its original. */
type Reframing = { itemId: string; photo: EvidencePhoto; file: Blob };

function FolderView({ e, folder }: { e: EvidenceSet; folder: EvidenceFolder }) {
  const nav = useNavigate();
  const { addPhoto, addExtraItem, deleteItem, editPhoto, settings } = useApp();
  const refOf = useReferences(e);
  /** A name whose reference photo is shown before the camera opens. */
  const [peek, setPeek] = useState<string | null>(null);
  const [last, setLast] = useState<string | undefined>();
  const [filter, setFilter] = useState<Filter>('all');
  const [openItem, setOpenItem] = useState<string | null>(null);
  /** The add-a-photo sheet, open with the subfolder it starts on. */
  const [extra, setExtra] = useState<string[] | null>(null);
  const [check, setCheck] = useState<Checking | null>(null);
  const [reframe, setReframe] = useState<Reframing | null>(null);
  const p = progressOf(folder.items);
  /** Names still to photograph; the filters count names, the progress bar counts photos. */
  const todoItems = folder.items.filter(isMissing).length;
  const next = nextMissing(folder.items, last);
  const idx = e.folders.findIndex((f) => f.id === folder.id);
  const nextFolder = e.folders[idx + 1];

  const savedToast = (itemId: string, photoId: string) => {
    const item = findItem(e.id, folder.id, itemId);
    const at = item?.photos.findIndex((x) => x.id === photoId) ?? -1;
    if (item && at >= 0) toast(`Saved ${photoFileNames(item, findFolder(e.id, folder.id))[at]}`, 'good');
  };

  const camera = useCamera<Target>(async (files, t) => {
    if ('extra' in t) {
      const itemId = await addExtraItem(e.id, folder.id, t.extra.path, t.extra.name);
      setCheck({ files, at: 0, itemId, createdExtra: true });
    } else setCheck({ files, at: 0, itemId: t.itemId, replaceId: t.replaceId });
  });

  /** Leaves the check screen, or moves on to the next photo picked from the gallery. */
  const nextChecked = (c: Checking) => {
    if (c.at + 1 < c.files.length) setCheck({ ...c, at: c.at + 1, replaceId: undefined });
    else {
      setCheck(null);
      // A photo name added on site that ended up with no photo is not kept. (A photo saved
      // moments ago may not be on the item yet, hence savedAny.)
      const it = findItem(e.id, folder.id, c.itemId);
      if (c.createdExtra && !c.savedAny && it && !it.photos.length) void deleteItem(e.id, c.itemId);
    }
  };

  const saveChecked = (c: Checking, edit: PhotoEdit, ft: string, then: AfterSave) => {
    // The camera has to open inside the tap itself, so it goes first; saving carries on behind it.
    if (then === 'another') camera.open({ itemId: c.itemId });
    const item = findItem(e.id, folder.id, c.itemId);
    const saves = [addPhoto(e.id, c.itemId, c.files[c.at], { edit, ft, replaceId: c.replaceId })];
    if (then === 'all') for (const f of c.files.slice(c.at + 1)) saves.push(addPhoto(e.id, c.itemId, f, {}));
    vibrate(15);
    setLast(c.itemId);
    void Promise.all(saves).then(
      (ids) => {
        if (ids.length > 1) toast(`${ids.length} photos saved to ${item ? itemName(item) : 'this name'}.`, 'good');
        else if (item && needsFt(item) && !ft) toast('Saved without an FT number. Add it before you export.', 'info');
        else savedToast(c.itemId, ids[0]);
      },
      () => toast('The photo could not be saved. Please take it again.', 'bad'),
    );
    if (then === 'all' || then === 'another') setCheck(null);
    else nextChecked({ ...c, savedAny: true });
  };

  /** Shows the reference first when there is one (and the engineer wants that), else opens the camera. */
  const take = (it: EvidenceItem) => {
    if (settings.refPeek && refOf(folder, it)) setPeek(it.id);
    else camera.open({ itemId: it.id });
  };

  const openReframe = async (itemId: string, photo: EvidencePhoto) => {
    const file = await getOriginal(photo.id);
    if (file) setReframe({ itemId, photo, file });
    else toast('The original of this photo is no longer kept, so it cannot be turned. Retake it instead.', 'info');
  };

  const shown = folder.items.filter((i) => (filter === 'all' ? true : filter === 'todo' ? isMissing(i) : !isMissing(i)));
  const item = folder.items.find((i) => i.id === openItem);
  const checkItem = check ? folder.items.find((i) => i.id === check.itemId) : undefined;
  const peekItem = peek ? folder.items.find((i) => i.id === peek) : undefined;
  const peekRef = peekItem ? refOf(folder, peekItem) : null;
  /** Which photo of the name is on the check screen, to compare with the same photo of the reference. */
  const checkNumber = checkItem && check ? (check.replaceId ? checkItem.photos.findIndex((x) => x.id === check.replaceId) + 1 : checkItem.photos.length + 1) : 1;
  const reframeItem = reframe ? folder.items.find((i) => i.id === reframe.itemId) : undefined;
  /** The file name a new photo of `it` gets: the next number, with this FT number filled in. */
  const nameAfter = (it: EvidenceItem, ft: string) => {
    const draft: EvidencePhoto = { id: '__new', takenAt: '', bytes: 0, ...(ft ? { ft } : {}) };
    const f = { items: folder.items.map((x) => (x.id === it.id ? { ...x, photos: [...x.photos, draft] } : x)) };
    return showFixture(photoFileNames({ ...it, photos: [...it.photos, draft] }, f).at(-1) ?? '');
  };

  return (
    <div className="shell">
      <AppBar title={folder.name} sub={`${setTitle(e)} · ${p.taken} of ${p.total} taken`} back={`/evidence/${e.id}`} />
      <main className="content with-bar">
        <section className="card stack" style={{ gap: 10 }}>
          <ProgressBar p={p} />
          <div className="between small muted tnum">
            <span>
              {p.taken} taken{p.na ? ` · ${p.na} not applicable` : ''}
            </span>
            <span>{p.missing ? `${p.missing} to take` : 'All done'}</span>
          </div>
        </section>

        <div className="filters" role="tablist" aria-label="Show">
          {(
            [
              ['all', `All ${folder.items.length}`],
              ['todo', `To take ${todoItems}`],
              ['done', `Done ${folder.items.length - todoItems}`],
            ] as const
          ).map(([k, label]) => (
            <button key={k} role="tab" aria-selected={filter === k} className={filter === k ? 'on' : ''} onClick={() => setFilter(k)}>
              {label}
            </button>
          ))}
        </div>

        {groupByPath(shown).map((g) => (
          <section key={g.path.join('/') || '-'} className="stack" style={{ gap: 8 }}>
            {g.path.length ? (
              <div className="group-head">
                <span>{itemPath({ path: g.path }).join(' › ')}</span>
                <span className="row" style={{ gap: 10 }}>
                  <span className="tnum">
                    {g.items.filter((i) => !isMissing(i)).length}/{g.items.length}
                  </span>
                  <button className="group-add" onClick={() => setExtra(g.path)} aria-label={`Add a photo to ${itemPath({ path: g.path }).join(' › ')}`}>
                    <Plus /> Add
                  </button>
                </span>
              </div>
            ) : null}
            <div className="list">
              {g.items.map((i) => (
                <ItemRow
                  folder={folder}
                  key={i.id}
                  item={i}
                  isNext={i.id === next?.id}
                  reference={i.photos.length ? null : refOf(folder, i, 1)}
                  onTap={() => (isMissing(i) ? take(i) : setOpenItem(i.id))}
                  onMore={() => setOpenItem(i.id)}
                />
              ))}
            </div>
          </section>
        ))}
        {!shown.length ? (
          <p className="muted" style={{ textAlign: 'center', padding: 16 }}>
            {filter === 'todo' ? 'Nothing left to take here.' : 'No photos taken yet.'}
          </p>
        ) : null}

        <button className="btn btn-block" onClick={() => setExtra([])}>
          <Plus /> Add a photo not on the list
        </button>
      </main>

      <div className="actionbar">
        <div>
          {next ? (
            <button className="btn btn-accent btn-block" style={{ minHeight: 58 }} disabled={camera.busy} onClick={() => take(next)}>
              {camera.busy ? <Loader2 className="spin" /> : <Camera />}
              <span className="wrap-anywhere" style={{ textAlign: 'left' }}>
                Take next: <b>{itemName(next)}</b>
                {needOf(next) > 1 ? <span className="tnum"> · {next.photos.length + 1} of {needOf(next)}</span> : null}
              </span>
            </button>
          ) : nextFolder ? (
            <button className="btn btn-primary btn-block" onClick={() => nav(`/evidence/${e.id}/f/${nextFolder.id}`, { replace: true })}>
              <Check /> Done here · next: {nextFolder.name} <ChevronRight />
            </button>
          ) : (
            <button className="btn btn-primary btn-block" onClick={() => nav(`/evidence/${e.id}`)}>
              <Check /> Folder done · back to machine
            </button>
          )}
        </div>
      </div>

      {camera.inputs}
      {item ? (
        <ItemSheet
          e={e}
          folder={folder}
          item={item}
          onClose={() => setOpenItem(null)}
          onCapture={(t, from) => {
            setOpenItem(null);
            camera.open(t, from);
          }}
          onReframe={(photo) => void openReframe(item.id, photo)}
        />
      ) : null}
      <Sheet open={!!peekItem && !!peekRef} onClose={() => setPeek(null)} title={peekItem ? itemName(peekItem) : ''}>
        {peekItem && peekRef ? (
          <>
            <div className="ref-peek">
              <RefImage r={peekRef} />
              <span className="cap tiny">{refCaption(peekRef)}</span>
            </div>
            {needOf(peekItem) > 1 ? (
              <div className="small muted tnum">
                Photo {peekItem.photos.length + 1} of {needOf(peekItem)}
              </div>
            ) : null}
            <div className="btn-row">
              <button
                className="btn btn-accent"
                onClick={() => {
                  setPeek(null);
                  camera.open({ itemId: peekItem.id });
                }}
              >
                <Camera /> Open camera
              </button>
              <button
                className="btn"
                onClick={() => {
                  setPeek(null);
                  camera.open({ itemId: peekItem.id }, 'gallery');
                }}
              >
                <ImagePlus /> Gallery
              </button>
            </div>
          </>
        ) : null}
      </Sheet>
      {check && checkItem ? (
        <CheckPhoto
          key={`${check.itemId}-${check.at}-${check.files.length}`}
          file={check.files[check.at]}
          title={itemName(checkItem)}
          sub={
            check.files.length > 1
              ? `Photo ${check.at + 1} of ${check.files.length} from the gallery`
              : needOf(checkItem) > 1 && !check.replaceId
                ? `Photo ${Math.min(checkItem.photos.length + 1, needOf(checkItem))} of ${needOf(checkItem)}`
                : undefined
          }
          askFt={needsFt(checkItem)}
          ftUsed={usedFts(e).slice(0, 8)}
          fileName={(ft) => nameAfter(checkItem, ft)}
          rest={check.files.length - check.at - 1}
          reference={refOf(folder, checkItem, Math.max(1, checkNumber))}
          onSave={(edit, ft, then) => saveChecked(check, edit, ft, then)}
          onRetake={() => {
            const c = check;
            camera.open({ itemId: c.itemId, ...(c.replaceId ? { replaceId: c.replaceId } : {}) });
            setCheck(null);
          }}
          onDiscard={() => nextChecked(check)}
        />
      ) : null}
      {reframe && reframeItem ? (
        <CheckPhoto
          key={reframe.photo.id}
          file={reframe.file}
          title={itemName(reframeItem)}
          sub="Turn or reframe this photo"
          editing
          initial={reframe.photo.edit}
          fileName={() => {
            const at = reframeItem.photos.findIndex((x) => x.id === reframe.photo.id);
            return photoFileNames(reframeItem, folder)[at] ?? '';
          }}
          onSave={(edit) => {
            void editPhoto(e.id, reframe.itemId, reframe.photo.id, edit).then(() => toast('Photo updated.', 'good'));
            setReframe(null);
          }}
          onDiscard={() => setReframe(null)}
        />
      ) : null}
      {extra ? (
        <ExtraSheet
          key={extra.join('/')}
          folder={folder}
          startPath={extra}
          onClose={() => setExtra(null)}
          onTake={(path, name, from) => {
            setExtra(null);
            camera.open({ extra: { path, name } }, from);
          }}
          onAddTo={(itemId, from) => {
            setExtra(null);
            camera.open({ itemId }, from);
          }}
        />
      ) : null}
    </div>
  );
}

function ItemRow({
  folder,
  item,
  isNext,
  reference,
  onTap,
  onMore,
}: {
  folder: EvidenceFolder;
  item: EvidenceItem;
  isNext: boolean;
  /** How this name looked on an earlier machine, shown until it has a photo. */
  reference: Ref | null;
  onTap: () => void;
  onMore: () => void;
}) {
  const n = item.photos.length;
  const need = needOf(item);
  const latest = item.photos[n - 1];
  const fixture = needsFt(item);
  const fts = item.photos.map((x) => safeName(x.ft)).filter(Boolean);
  const noFt = fixture ? n - fts.length : 0;
  return (
    <div className={`li item-row ${isNext ? 'next' : ''}`}>
      <button className="item-main" onClick={onTap}>
        {latest ? (
          <Thumb id={latest.id} pending={latest.pending} />
        ) : item.na ? (
          <span className="thumb slot" aria-hidden="true">
            <Ban />
          </span>
        ) : reference ? (
          <span className="thumb slot ref-slot" aria-hidden="true">
            <RefImage r={reference} size="thumb" />
            <Camera />
          </span>
        ) : (
          <span className="thumb slot todo-slot" aria-hidden="true">
            <Camera />
          </span>
        )}
        <span className="t">
          <b className="wrap-anywhere">
            {itemName(item)}
            {need > 1 ? <span className={`count-badge tnum ${n >= need ? 'done' : ''}`}>{Math.min(n, need)}/{need}</span> : null}
          </b>
          <div className="s">
            {n && n < need && !item.na ? (
              <span className="tnum">{plural(need - n, 'more photo')} to take</span>
            ) : n ? (
              <span className="ok-text">
                <Check size={13} style={{ verticalAlign: '-2px' }} />{' '}
                {fixture ? (fts.length ? fts.join(', ') : plural(n, 'photo')) : n > 1 ? plural(n, 'photo') : photoFileNames(item, folder)[0]}
              </span>
            ) : item.na ? (
              'Not applicable'
            ) : (
              'Tap to take'
            )}
            {noFt ? <span className="bad-text"> · {noFt} {noFt === 1 ? 'needs' : 'need'} FT number</span> : null}
            {item.extra ? ' · not on the list' : ''}
          </div>
        </span>
      </button>
      <button className="iconbtn" aria-label={`More for ${itemName(item)}`} onClick={onMore}>
        <MoreHorizontal />
      </button>
    </div>
  );
}

function ItemSheet({
  e,
  folder,
  item,
  onClose,
  onCapture,
  onReframe,
}: {
  e: EvidenceSet;
  folder: EvidenceFolder;
  item: EvidenceItem;
  onClose: () => void;
  onCapture: (t: Target, from: 'camera' | 'gallery') => void;
  onReframe: (photo: EvidencePhoto) => void;
}) {
  const { updateEvidence, deleteItem } = useApp();
  const [photo, setPhoto] = useState<{ p: EvidencePhoto; index: number } | null>(null);
  const [remove, setRemove] = useState(false);
  const name = itemName(item);
  const names = photoFileNames(item, folder);
  const fixture = needsFt(item);
  const setNa = (na: boolean) =>
    updateEvidence(e.id, (d) => {
      const it = d.folders.find((f) => f.id === folder.id)?.items.find((i) => i.id === item.id);
      if (it) it.na = na;
    });

  if (photo) {
    const current = item.photos.find((x) => x.id === photo.p.id) ?? photo.p;
    return (
      <PhotoSheet
        e={e}
        item={item}
        photo={current}
        file={names[photo.index] ?? ''}
        onClose={() => setPhoto(null)}
        onRetake={() => onCapture({ itemId: item.id, replaceId: photo.p.id }, 'camera')}
        onReframe={() => onReframe(current)}
      />
    );
  }

  return (
    <>
      <Sheet open={!remove} onClose={onClose} title={name}>
        <div className="mono tiny muted wrap-anywhere">{[safeName(folder.name), ...itemPath(item)].join('/')}/</div>
        {item.photos.length ? (
          <div className="pgrid">
            {item.photos.map((p, i) => (
              <button key={p.id} className="pcell" onClick={() => setPhoto({ p, index: i })} aria-label={`Open ${names[i]}`}>
                <Thumb id={p.id} className="img" pending={p.pending} />
                {fixture && !safeName(p.ft) ? <span className="nm bad">Needs FT number</span> : <span className="nm">{names[i]}</span>}
              </button>
            ))}
          </div>
        ) : item.na ? (
          <div className="banner info">
            <Ban />
            <span>Marked not applicable.</span>
          </div>
        ) : null}
        <div className="btn-row">
          <button className="btn btn-accent" onClick={() => onCapture({ itemId: item.id }, 'camera')}>
            <Camera /> {item.photos.length ? (fixture ? 'Another FT' : 'Add photo') : 'Take photo'}
            {needOf(item) > 1 ? <span className="tnum"> · {item.photos.length}/{needOf(item)}</span> : null}
          </button>
          <button className="btn" onClick={() => onCapture({ itemId: item.id }, 'gallery')}>
            <ImagePlus /> Gallery
          </button>
        </div>
        {item.photos.length || item.extra ? null : item.na ? (
          <button className="btn btn-block" onClick={() => void setNa(false).then(onClose)}>
            <Undo2 /> Needed after all
          </button>
        ) : (
          <button className="btn btn-block" onClick={() => void setNa(true).then(onClose)}>
            <Ban /> Not applicable on this machine
          </button>
        )}
        {item.extra ? (
          <button className="btn btn-danger btn-block" onClick={() => setRemove(true)}>
            <Trash2 /> Remove this photo name
          </button>
        ) : null}
      </Sheet>
      <ConfirmSheet
        open={remove}
        title={`Remove ${name}?`}
        body={item.photos.length ? `Its ${plural(item.photos.length, 'photo')} are deleted from this phone.` : 'It has no photos.'}
        confirmLabel="Remove"
        danger
        onClose={() => setRemove(false)}
        onConfirm={async () => {
          item.photos.forEach((p) => revokeThumb(p.id));
          await deleteItem(e.id, item.id);
          onClose();
        }}
      />
    </>
  );
}

function PhotoSheet({
  e,
  item,
  photo,
  file,
  onClose,
  onRetake,
  onReframe,
}: {
  e: EvidenceSet;
  item: EvidenceItem;
  photo: EvidencePhoto;
  file: string;
  onClose: () => void;
  onRetake: () => void;
  onReframe: () => void;
}) {
  const { deletePhoto, setPhotoFt, pinReference } = useApp();
  const [confirm, setConfirm] = useState(false);
  const [pinning, setPinning] = useState(false);
  // The original is kept until the machine is exported; older photos have none.
  const [canReframe, setCanReframe] = useState(false);
  useEffect(() => {
    let alive = true;
    void hasOriginal(photo.id).then((v) => alive && setCanReframe(v));
    return () => {
      alive = false;
    };
  }, [photo.id]);
  const [ft, setFt] = useState(photo.ft ?? '');
  const fixture = needsFt(item);
  const clean = safeName(ft);
  return (
    <>
      <Sheet open={!confirm} onClose={onClose} title={fixture && !safeName(photo.ft) ? itemName(item) : file}>
        <PhotoView id={photo.id} alt={file} />
        <div className="tiny muted">Taken {fmtDateTime(photo.takenAt)}</div>
        {fixture ? (
          <form
            className="row"
            onSubmit={async (ev) => {
              ev.preventDefault();
              if (!clean) return;
              await setPhotoFt(e.id, item.id, photo.id, clean);
              toast(`Saved ${safeName(fillFixture(item.name, clean))}.jpg`, 'good');
            }}
          >
            <input className="input grow mono" value={ft} onChange={(ev) => setFt(ev.target.value)} placeholder="FT number" aria-label="FT number" autoCapitalize="characters" />
            <button className="btn" type="submit" disabled={!clean || clean === safeName(photo.ft)}>
              Save FT
            </button>
          </form>
        ) : null}
        <div className="btn-row">
          {canReframe ? (
            <button className="btn" disabled={photo.pending} onClick={onReframe}>
              <Crop /> Turn / reframe
            </button>
          ) : null}
          <button className="btn" onClick={onRetake}>
            <RotateCcw /> Retake
          </button>
          {item.extra ? null : (
            <button
              className="btn"
              disabled={photo.pending || pinning}
              onClick={async () => {
                setPinning(true);
                try {
                  await pinReference(e.id, item.id, photo.id);
                  toast(`Saved as the reference for ${itemName(item)} on later ${e.machine} machines.`, 'good');
                } catch (err) {
                  toast(err instanceof Error ? err.message : 'Could not save the reference.', 'bad');
                } finally {
                  setPinning(false);
                }
              }}
            >
              {pinning ? <Loader2 className="spin" /> : <Pin />} Use as reference
            </button>
          )}
          <button className="btn btn-danger" onClick={() => setConfirm(true)}>
            <Trash2 /> Delete
          </button>
        </div>
      </Sheet>
      <ConfirmSheet
        open={confirm}
        title={`Delete ${file}?`}
        body={item.photos.length > 1 && !fixture ? 'The other photos of this item are renumbered.' : 'It is removed from this phone.'}
        confirmLabel="Delete"
        danger
        onClose={() => setConfirm(false)}
        onConfirm={async () => {
          revokeThumb(photo.id);
          await deletePhoto(e.id, item.id, photo.id);
          toast('Photo deleted.');
          onClose();
        }}
      />
    </>
  );
}

/**
 * Adds a photo name that is not on the list: pick where it goes (no subfolder, a subfolder
 * already in this folder, or a new one), type the name, and the camera opens. Typing
 * "EPSON > Loader Robot" in the name still works as it does in the master list.
 */
function ExtraSheet({
  folder,
  startPath,
  onClose,
  onTake,
  onAddTo,
}: {
  folder: EvidenceFolder;
  /** The subfolder chosen to begin with, e.g. from that subfolder's "Add". */
  startPath: string[];
  onClose: () => void;
  onTake: (path: string[], name: string, from: 'camera' | 'gallery') => void;
  /** The name is already here: add another photo to that item instead. */
  onAddTo: (itemId: string, from: 'camera' | 'gallery') => void;
}) {
  const keyOf = (p: string[]) => p.map((x) => safeName(x).toLowerCase()).join('/');
  // Subfolders already in this folder, in list order.
  const subs = [...new Map(folder.items.filter((i) => i.path.length).map((i) => [keyOf(i.path), i.path])).values()];
  const [where, setWhere] = useState<string>(keyOf(startPath));
  const [newSub, setNewSub] = useState('');
  const [text, setText] = useState('');

  const base = where === 'new' ? newSub.split('>').map((x) => safeName(x)).filter(Boolean) : (subs.find((p) => keyOf(p) === where) ?? []);
  const typed = parseCell(text);
  const shot = typed ? { path: [...base, ...typed.path], name: typed.name } : null;
  const clashItem = shot ? folder.items.find((i) => keyOf([...i.path, i.name]) === keyOf([...shot.path, shot.name])) : undefined;
  const clash = !!shot && (!!clashItem || nameClash(folder, shot.path, shot.name));
  const ok = !!shot && !clash && (where !== 'new' || base.length > 0);
  const take = (from: 'camera' | 'gallery') => {
    if (!shot || !ok) return;
    onTake(shot.path, shot.name, from);
  };
  const where2 = [safeName(folder.name), ...(shot ? [...itemPath(shot), itemName(shot)] : itemPath({ path: base }))];

  return (
    <Sheet open onClose={onClose} title="Add a photo not on the list">
      <form
        className="stack"
        onSubmit={(ev) => {
          ev.preventDefault();
          take('camera');
        }}
      >
        <div className="field">
          <span className="label">Where in {folder.name}</span>
          <div className="chip-wrap" role="radiogroup" aria-label="Subfolder">
            <button type="button" role="radio" aria-checked={where === ''} className={where === '' ? 'on' : ''} onClick={() => setWhere('')}>
              No subfolder
            </button>
            {subs.map((p) => (
              <button key={keyOf(p)} type="button" role="radio" aria-checked={where === keyOf(p)} className={where === keyOf(p) ? 'on' : ''} onClick={() => setWhere(keyOf(p))}>
                {itemPath({ path: p }).join(' › ')}
              </button>
            ))}
            <button type="button" role="radio" aria-checked={where === 'new'} className={where === 'new' ? 'on' : ''} onClick={() => setWhere('new')}>
              <Plus /> New subfolder
            </button>
          </div>
        </div>
        {where === 'new' ? (
          <label className="field">
            <span className="label">New subfolder name</span>
            <input value={newSub} onChange={(ev) => setNewSub(ev.target.value)} placeholder="e.g. EPSON" autoFocus enterKeyHint="next" />
          </label>
        ) : null}
        <label className="field">
          <span className="label">Photo name</span>
          <input value={text} onChange={(ev) => setText(ev.target.value)} placeholder="e.g. Loader Robot base" autoFocus={where !== 'new'} enterKeyHint="go" />
        </label>
        <div className="extra-path mono small wrap-anywhere">
          {where2.join(' / ')}
          {shot ? '.jpg' : ' /'}
        </div>
        {clash ? (
          <div className="banner info">
            <span className="stack" style={{ gap: 8 }}>
              <span>
                <b>{clashItem ? itemName(clashItem) : shot ? itemName(shot) : ''}</b> is already here.
              </span>
              {clashItem ? (
                <span className="row">
                  <button type="button" className="btn btn-sm btn-primary" onClick={() => onAddTo(clashItem.id, 'camera')}>
                    <Camera /> Add another photo to it
                  </button>
                </span>
              ) : null}
            </span>
          </div>
        ) : null}
        <div className="btn-row">
          <button type="submit" className="btn btn-accent" disabled={!ok}>
            <Camera /> Take photo
          </button>
          <button type="button" className="btn" disabled={!ok} onClick={() => take('gallery')}>
            <ImagePlus /> Gallery
          </button>
        </div>
      </form>
    </Sheet>
  );
}
