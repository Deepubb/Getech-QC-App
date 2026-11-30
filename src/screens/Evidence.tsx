import { CheckCircle2, ChevronRight, ClipboardList, Images, MoreHorizontal, Package, Pencil, RefreshCw, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { ProgressBar } from '../components/ProgressBar';
import { EvidenceChip } from '../components/StatusChip';
import { Thumb } from '../components/Thumb';
import { AppBar, ConfirmSheet, Field, Sheet, toast } from '../components/ui';
import { evidenceBytes, evidencePhotoCount, evidenceProgress, progressOf, safeName, setTitle } from '../core/evidence';
import { fmtDateTime, fmtSize, plural } from '../core/format';
import { checkProgress } from '../core/checklist';
import { refMachine } from '../core/references';
import type { EvidenceSet } from '../core/types';
import { getReferenceMeta } from '../data/db';
import { hasChanges, listHash, rebaseOnList } from '../core/rebase';
import { useApp } from '../data/store';

export function EvidenceScreen() {
  const { id = '' } = useParams();
  const nav = useNavigate();
  const { evidence, masterLists, checklists, updateEvidence, deleteEvidence, applyList, dismissList } = useApp();
  const e = evidence.find((x) => x.id === id);
  const [menu, setMenu] = useState(false);
  const [sheet, setSheet] = useState<'number' | 'delete' | 'apply' | null>(null);
  const [number, setNumber] = useState(e?.number ?? '');
  if (!e) return <Navigate to="/" replace />;

  const p = evidenceProgress(e);
  const n = evidencePhotoCount(e);
  const list = masterLists.find((l) => l.machine.toLowerCase() === e.machine.toLowerCase());
  const hash = list ? listHash(list.folders) : '';
  const change = list && hash !== e.dismissedList ? rebaseOnList(e.folders, list.folders) : null;
  const showChange = !!change && hasChanges(change);
  const checkSheet = checklists?.sheets.find((s) => s.machine.toLowerCase() === e.machine.toLowerCase());
  const checks = checkSheet ? checkProgress(checkSheet, e.checks) : { done: 0, total: 0 };

  return (
    <div className="shell">
      <AppBar
        title={setTitle(e)}
        sub={e.machine}
        back="/"
        actions={
          <button className="iconbtn" aria-label="More actions" onClick={() => setMenu(true)}>
            <MoreHorizontal />
          </button>
        }
      />
      <main className="content with-bar">
        {showChange ? (
          <div className="banner info" role="status">
            <RefreshCw />
            <span className="stack" style={{ gap: 8 }}>
              <span>
                <b>The master list for {e.machine} changed.</b> {describe(change!)}
              </span>
              <span className="row">
                <button className="btn btn-sm btn-primary" onClick={() => setSheet('apply')}>
                  Apply new names
                </button>
                <button className="btn btn-sm btn-ghost" onClick={() => void dismissList(e.id, hash)}>
                  Keep current
                </button>
              </span>
            </span>
          </div>
        ) : null}
        <section className="card stack">
          <div className="between" style={{ alignItems: 'flex-start' }}>
            <div>
              <div className="eyebrow">Photos taken</div>
              <div className="tnum" style={{ font: '600 30px/1.1 var(--font-head)', marginTop: 4 }}>
                {p.taken}
                <span className="muted" style={{ fontSize: 17 }}> / {p.total}</span>
              </div>
            </div>
            <EvidenceChip e={e} />
          </div>
          <ProgressBar p={p} />
          <div className="small muted tnum">
            {p.missing ? `${p.missing} still to take` : 'Everything on the list is done'}
            {p.na ? ` · ${p.na} not applicable` : ''}
            {n !== p.taken ? ` · ${plural(n, 'photo')} in all` : ''}
          </div>
        </section>

        {checkSheet ? (
          <Link to={`/checklist?m=${encodeURIComponent(checkSheet.machine)}&e=${e.id}`} className="card card-link stack" style={{ gap: 8 }}>
            <span className="row">
              <ClipboardList className="muted" style={{ flex: 'none' }} />
              <span className="grow">
                <b>Checklist</b>
                <span className="small muted tnum" style={{ display: 'block' }}>
                  {checks.done} of {checks.total} ticked
                </span>
              </span>
              {checks.total && checks.done === checks.total ? <CheckCircle2 style={{ color: 'var(--ok)', flex: 'none' }} /> : <ChevronRight className="muted" style={{ flex: 'none' }} />}
            </span>
            <span className="ck-progress">
              <i style={{ width: `${checks.total ? (checks.done / checks.total) * 100 : 0}%` }} />
            </span>
          </Link>
        ) : null}

        <RefSourceCard e={e} />

        {e.folders.map((f) => {
          const fp = progressOf(f.items);
          const recent = f.items.flatMap((i) => i.photos).slice(-5).reverse();
          return (
            <Link key={f.id} to={`/evidence/${e.id}/f/${f.id}`} className="card card-link stack">
              <div className="catcard">
                <div style={{ minWidth: 0 }}>
                  <h3 className="wrap-anywhere">{f.name}</h3>
                  <div className="small muted tnum">
                    {fp.taken} of {fp.total} taken
                    {fp.na ? ` · ${fp.na} N/A` : ''}
                  </div>
                </div>
                {fp.missing ? <ChevronRight className="muted" /> : <CheckCircle2 style={{ color: 'var(--ok)' }} />}
              </div>
              <ProgressBar p={fp} />
              {recent.length ? (
                <div className="strip">
                  {recent.map((ph) => (
                    <Thumb key={ph.id} id={ph.id} pending={ph.pending} />
                  ))}
                </div>
              ) : null}
            </Link>
          );
        })}
      </main>

      <div className="actionbar">
        <div>
          <button className="btn btn-primary btn-block" disabled={!n} onClick={() => nav(`/evidence/${e.id}/export`)}>
            <Package /> Export {plural(n, 'photo')} as zip{n ? ` · ${fmtSize(evidenceBytes(e))}` : ''}
          </button>
        </div>
      </div>

      <Sheet open={menu} onClose={() => setMenu(false)} title={setTitle(e)}>
        <div className="list">
          <button className="li" onClick={() => (setMenu(false), setNumber(e.number), setSheet('number'))}>
            <Pencil className="muted" />
            <span className="t">
              <b>Change machine number</b>
            </span>
            <span />
          </button>
          <button className="li" onClick={() => (setMenu(false), setSheet('delete'))}>
            <Trash2 style={{ color: 'var(--nok)' }} />
            <span className="t">
              <b style={{ color: 'var(--nok)' }}>Delete this photo evidence</b>
              <div className="s">Removes every photo of this machine from the phone</div>
            </span>
            <span />
          </button>
        </div>
      </Sheet>

      <Sheet open={sheet === 'number'} onClose={() => setSheet(null)} title="Machine number">
        <form
          className="stack"
          onSubmit={async (ev) => {
            ev.preventDefault();
            if (!safeName(number)) return;
            await updateEvidence(e.id, (d) => void (d.number = safeName(number)));
            setSheet(null);
            toast('Machine number saved.', 'good');
          }}
        >
          <Field label="Machine number">
            <input className="mono" value={number} onChange={(ev) => setNumber(ev.target.value)} autoFocus autoCapitalize="characters" />
          </Field>
          <button className="btn btn-primary btn-block" type="submit" disabled={!safeName(number)}>
            Save
          </button>
        </form>
      </Sheet>
      <ConfirmSheet
        open={sheet === 'apply' && showChange}
        title="Apply new names?"
        body={`${describe(change ?? { added: 0, removed: 0, kept: 0, recounted: 0 })} Photos already taken are kept.`}
        confirmLabel="Apply"
        onClose={() => setSheet(null)}
        onConfirm={async () => {
          await applyList(e.id);
          toast('New names applied.', 'good');
        }}
      />
      <ConfirmSheet
        open={sheet === 'delete'}
        title="Delete this photo evidence?"
        body={`All ${plural(n, 'photo')} are removed from this phone. Export the zip first if you need them.`}
        confirmLabel="Delete"
        danger
        onClose={() => setSheet(null)}
        onConfirm={async () => {
          await deleteEvidence(e.id);
          toast('Photo evidence deleted.');
          nav('/', { replace: true });
        }}
      />
    </div>
  );
}

function describe(c: { added: number; removed: number; kept: number; recounted: number }): string {
  const parts = [
    c.added ? `${plural(c.added, 'new name')} to take` : '',
    c.removed ? `${plural(c.removed, 'name')} removed` : '',
    c.kept ? `${plural(c.kept, 'removed name')} with photos kept` : '',
    c.recounted ? `${plural(c.recounted, 'name')} with a new photo count` : '',
  ].filter(Boolean);
  return `${parts.join(', ')}.`;
}

/** Which reference photos this machine shows: the saved set for its type, another machine on this phone, or none. */
function RefSourceCard({ e }: { e: EvidenceSet }) {
  const { evidence, setRefSource } = useApp();
  const rev = useApp((s) => s.refsRev);
  const [open, setOpen] = useState(false);
  const [saved, setSaved] = useState<{ count: number; sources: string[] }>({ count: 0, sources: [] });
  useEffect(() => {
    let alive = true;
    void getReferenceMeta(refMachine(e.machine)).then((l) => alive && setSaved({ count: l.length, sources: [...new Set(l.map((r) => r.source))] }));
    return () => {
      alive = false;
    };
  }, [e.machine, rev]);
  const others = evidence
    .filter((x) => x.id !== e.id && x.machine.toLowerCase() === e.machine.toLowerCase())
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const source = e.refSource ?? 'auto';
  const chosen = others.find((x) => x.id === source);
  // A chosen machine that has since been deleted falls back to the default.
  const current = source === 'none' ? 'none' : chosen ? chosen.id : 'auto';
  const autoLabel = saved.count
    ? `Saved set · ${saved.sources.slice(0, 2).join(', ')}${saved.sources.length > 2 ? '…' : ''}`
    : others.length
      ? `Latest ${e.machine} on this phone · ${others[0].number || others[0].machine}`
      : 'None yet';
  const label = current === 'none' ? 'Off' : chosen ? `${chosen.number || chosen.machine} only` : autoLabel;
  const options: { value: string; title: string; sub: string }[] = [
    {
      value: 'auto',
      title: 'Saved reference photos',
      sub: saved.count
        ? `${plural(saved.count, 'photo')} from ${saved.sources.join(', ')}. Names without one use the latest ${e.machine} on this phone.`
        : `None saved yet: uses the latest ${e.machine} on this phone. Exported machines are saved automatically.`,
    },
    ...others.map((x) => ({
      value: x.id,
      title: x.number || x.machine,
      sub: `${plural(x.folders.reduce((a, f) => a + f.items.reduce((b, i) => b + i.photos.length, 0), 0), 'photo')} · ${fmtDateTime(x.updatedAt)}`,
    })),
    { value: 'none', title: 'No reference photos', sub: 'Take photos without examples.' },
  ];
  return (
    <>
      <button className="card card-link" style={{ width: '100%', textAlign: 'left', font: 'inherit', color: 'inherit' }} onClick={() => setOpen(true)}>
        <span className="row">
          <Images className="muted" style={{ flex: 'none' }} />
          <span className="grow" style={{ minWidth: 0 }}>
            <b>Reference photos</b>
            <span className="small muted wrap-anywhere" style={{ display: 'block' }}>
              {label}
            </span>
          </span>
          <ChevronRight className="muted" style={{ flex: 'none' }} />
        </span>
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Reference photos">
        <div className="list" role="radiogroup" aria-label="Reference photos">
          {options.map((o) => (
            <button
              key={o.value}
              className="li"
              role="radio"
              aria-checked={current === o.value}
              onClick={async () => {
                await setRefSource(e.id, o.value);
                setOpen(false);
              }}
            >
              {current === o.value ? <CheckCircle2 style={{ color: 'var(--accent-ink)' }} /> : <span style={{ width: 24 }} />}
              <span className="t">
                <b className="wrap-anywhere">{o.title}</b>
                <div className="s">{o.sub}</div>
              </span>
              <span />
            </button>
          ))}
        </div>
      </Sheet>
    </>
  );
}
