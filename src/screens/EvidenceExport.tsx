import { Download, FileArchive, Loader2, Share2, TriangleAlert } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, Navigate, useParams } from 'react-router-dom';
import { ExportPicker } from '../components/ExportPicker';
import { EvidenceChip } from '../components/StatusChip';
import { AppBar, toast } from '../components/ui';
import { ftMissing, isMissing, itemName, itemPath, needOf, setTitle, stillToTake, zipEntries } from '../core/evidence';
import { checkProgress } from '../core/checklist';
import { fmtDateTime, fmtSize, plural } from '../core/format';
import { nowISO } from '../core/ids';
import { getPhoto } from '../data/db';
import { useApp } from '../data/store';
import { buildEvidencePack, type EvidencePack } from '../export/evidencePack';
import { canShareFiles, downloadBlob, shareFiles, toFile } from '../export/share';

export function EvidenceExport() {
  const { id = '' } = useParams();
  const { evidence, settings, checklists, updateEvidence, dropOriginals, saveReferences } = useApp();
  const e = evidence.find((x) => x.id === id);
  const [pack, setPack] = useState<EvidencePack | null>(null);
  const [progress, setProgress] = useState('Preparing…');
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<Set<string>>(new Set());
  /** Photos (by id) the engineer left out of the zip. Everything is in by default. */
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  const entries = e ? zipEntries(e) : [];
  const chosen = entries.filter((z) => !excluded.has(z.photo.id));
  const partial = chosen.length < entries.length;
  // Only what goes in the zip can stop it: leaving a photo out lets the rest be exported.
  const noFt = e ? ftMissing(e).filter((x) => !excluded.has(x.photo.id)) : [];
  const clashes = [...new Set(chosen.map((z) => z.path.toLowerCase()).filter((p, i, all) => all.indexOf(p) !== i))].map(
    (p) => chosen.find((z) => z.path.toLowerCase() === p)!.path,
  );
  /** Photos saved moments ago whose finished copy is still being made. */
  const finishing = chosen.filter((z) => z.photo.pending).length;
  const blocked = clashes.length > 0 || noFt.length > 0 || finishing > 0;
  const selection = [...excluded].sort().join(',');

  // Build the zip as soon as the screen opens (and shortly after the selection changes), so Share can run straight from the tap.
  const version = e?.updatedAt;
  useEffect(() => {
    if (!e || !chosen.length || blocked) return;
    let alive = true;
    setPack(null);
    setError(null);
    setSaved(new Set());
    setProgress('Preparing…');
    const only = partial ? new Set(chosen.map((z) => z.photo.id)) : undefined;
    const wait = setTimeout(
      () =>
        void buildEvidencePack(e, getPhoto, settings.splitMB, (m) => alive && setProgress(m), only)
          .then((p) => alive && setPack(p))
          .catch((err) => alive && setError(err instanceof Error ? err.message : String(err))),
      selection ? 600 : 0,
    );
    return () => {
      alive = false;
      clearTimeout(wait);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, version, settings.splitMB, blocked, selection]);

  if (!e) return <Navigate to="/" replace />;
  const n = chosen.length;
  const missing = e.folders.map((f) => ({ f, items: f.items.filter(isMissing) })).filter((x) => x.items.length);
  const missingCount = missing.reduce((a, x) => a + x.items.reduce((b, i) => b + stillToTake(i), 0), 0);
  const checkSheet = checklists?.sheets.find((s) => s.machine.toLowerCase() === e.machine.toLowerCase());
  const checks = checkSheet ? checkProgress(checkSheet, e.checks) : null;
  const unticked = checks ? checks.total - checks.done : 0;
  const zipFiles = pack ? pack.parts.map((p) => toFile(p.blob, p.name, 'application/zip')) : [];
  const shareable = zipFiles.length > 0 && canShareFiles(zipFiles);
  const markExported = async () => {
    // A zip of some photos only does not count as the machine's export.
    if (partial) return;
    await updateEvidence(e.id, (d) => void (d.exportedAt = nowISO()), { touch: false });
    // The zip is out: the photos as taken are no longer needed for turning or reframing.
    await dropOriginals(e.id);
    // Its photos become the examples for the next machine of this type.
    void saveReferences(e.id).then(
      (n) => n && toast(`${plural(n, 'photo')} kept as references for the next ${e.machine}.`, 'good'),
      () => undefined,
    );
  };

  async function onShare() {
    const r = await shareFiles(zipFiles, `${setTitle(e!)} photos`);
    if (r === 'shared') {
      await markExported();
      toast(partial ? `Shared ${plural(n, 'selected photo')}.` : 'Shared. Marked as exported.', 'good');
    } else if (r === 'failed') toast('Sharing failed. Use Download instead.', 'bad');
  }
  async function onDownload(i: number) {
    if (!pack) return;
    const part = pack.parts[i];
    downloadBlob(part.blob, part.name);
    const next = new Set(saved).add(part.name);
    setSaved(next);
    if (next.size === pack.parts.length) {
      await markExported();
      toast(
        partial ? `Downloaded ${plural(n, 'selected photo')}.` : pack.parts.length > 1 ? 'All parts downloaded. Marked as exported.' : 'Downloaded. Marked as exported.',
        'good',
      );
    }
  }

  return (
    <div className="shell">
      <AppBar title="Export photos" sub={setTitle(e)} back={`/evidence/${e.id}`} />
      <main className="content">
        {missingCount ? (
          <details className="banner missing">
            <summary>
              <TriangleAlert />
              <span>
                <b>{plural(missingCount, 'photo')} not taken yet.</b> You can still export; tap to see which.
              </span>
            </summary>
            <div className="stack" style={{ gap: 10, marginTop: 10 }}>
              {missing.map(({ f, items }) => (
                <div key={f.id}>
                  <Link to={`/evidence/${e.id}/f/${f.id}`}>
                    <b>{f.name}</b> · {items.reduce((a, i) => a + stillToTake(i), 0)}
                  </Link>
                  <ul className="small">
                    {items.map((i) => (
                      <li key={i.id} className="wrap-anywhere">
                        {[...itemPath(i), itemName(i)].join(' › ')}
                        {needOf(i) > 1 ? ` (${stillToTake(i)} of ${needOf(i)})` : ''}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </details>
        ) : null}

        {unticked ? (
          <div className="banner missing">
            <TriangleAlert />
            <span>
              <b>{plural(unticked, 'checklist item')} not ticked yet.</b> You can still export.{' '}
              <Link to={`/checklist?m=${encodeURIComponent(e.machine)}&e=${e.id}`}>Open the checklist</Link>
            </span>
          </div>
        ) : null}

        {entries.length ? <ExportPicker entries={entries} excluded={excluded} onChange={setExcluded} aside={<EvidenceChip e={e} />} /> : null}

        {finishing ? (
          <section className="card row muted">
            <Loader2 className="spin" /> Finishing {plural(finishing, 'photo')}…
          </section>
        ) : noFt.length ? (
          <div className="banner bad">
            <TriangleAlert />
            <span className="stack" style={{ gap: 6 }}>
              <b>{plural(noFt.length, 'photo')} still {noFt.length === 1 ? 'needs' : 'need'} an FT number.</b>
              <span className="small">Add it, or untick {noFt.length === 1 ? 'that photo' : 'those photos'} above to export the rest.</span>
              {[...new Map(noFt.map((x) => [x.item.id, x])).values()].map(({ folder, item }) => (
                <Link key={item.id} to={`/evidence/${e.id}/f/${folder.id}`} className="wrap-anywhere" style={{ color: 'inherit' }}>
                  {folder.name} › {[...itemPath(item), itemName(item)].join(' › ')}
                </Link>
              ))}
            </span>
          </div>
        ) : clashes.length ? (
          <div className="banner bad">
            <TriangleAlert />
            <span>
              <b>Two photos would get the same file name:</b> {clashes.join(', ')}. Remove or rename the photo added on site, or untick one above, then export.
            </span>
          </div>
        ) : (
          <section className="card stack">
            {error ? (
              <div className="banner bad">Could not build the zip: {error}</div>
            ) : !entries.length ? (
              <p className="muted">No photos yet.</p>
            ) : !n ? (
              <p className="muted">Nothing selected. Tick the photos to export above.</p>
            ) : !pack ? (
              <div className="row muted">
                <Loader2 className="spin" /> {progress}
              </div>
            ) : (
              <>
                <b>
                  {pack.parts.length > 1 ? `${pack.parts.length} zip parts` : 'Zip ready'} · {fmtSize(pack.totalBytes)}
                  {partial ? ` · ${n} of ${entries.length} photos` : ''}
                </b>
                {partial ? <p className="hint">Only the selected photos. The machine is marked as exported when all its photos go out.</p> : null}
                {pack.parts.length > 1 ? <p className="hint">Send every part.</p> : null}
                <div className="filelist">
                  {pack.parts.map((p, i) => (
                    <div key={p.name}>
                      <span className="row grow" style={{ alignItems: 'flex-start' }}>
                        <FileArchive size={18} className="muted" style={{ flex: 'none', marginTop: 2 }} />
                        <span className="mono wrap-anywhere">{p.name}</span>
                      </span>
                      <span className="row" style={{ flex: 'none' }}>
                        <span className="muted tnum">{fmtSize(p.size)}</span>
                        {pack.parts.length > 1 ? (
                          <button className="btn btn-sm" onClick={() => void onDownload(i)} aria-label={`Download ${p.name}`}>
                            <Download />
                          </button>
                        ) : null}
                      </span>
                    </div>
                  ))}
                </div>
                {shareable ? (
                  <button className="btn btn-primary btn-block" onClick={onShare}>
                    <Share2 /> Share to WhatsApp, Drive, Files…
                  </button>
                ) : null}
                {pack.parts.length === 1 ? (
                  <button className={`btn btn-block ${shareable ? '' : 'btn-primary'}`} onClick={() => void onDownload(0)}>
                    <Download /> Download zip
                  </button>
                ) : null}
                {e.exportedAt ? <div className="tiny muted">Last exported {fmtDateTime(e.exportedAt)}</div> : null}
              </>
            )}
          </section>
        )}
      </main>
    </div>
  );
}
