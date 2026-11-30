import { CheckCircle2, FileArchive, Images, Loader2, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { fmtDateTime, plural } from '../core/format';
import { referenceSummary } from '../data/db';
import { useApp } from '../data/store';
import { ConfirmSheet, Sheet, toast } from './ui';

/**
 * Settings section for reference photos: whether to show one before the camera, the saved sets per
 * machine type, and importing a past export zip (e.g. one the QC lead shared on Teams).
 */
export function ReferenceSettings() {
  const { settings, saveSettings, masterLists, importReferences, removeReferences } = useApp();
  const rev = useApp((s) => s.refsRev);
  const [sets, setSets] = useState<Awaited<ReturnType<typeof referenceSummary>>>([]);
  const input = useRef<HTMLInputElement>(null);
  const [zip, setZip] = useState<File | null>(null);
  const [machine, setMachine] = useState('');
  const [progress, setProgress] = useState<string | null>(null);
  const [remove, setRemove] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    void referenceSummary().then((s) => alive && setSets(s.sort((a, b) => a.machine.localeCompare(b.machine))));
    return () => {
      alive = false;
    };
  }, [rev]);

  const display = (m: string) => masterLists.find((l) => l.machine.toLowerCase() === m)?.machine ?? m.toUpperCase();
  const machines = [...masterLists].sort((a, b) => a.machine.localeCompare(b.machine));

  function chosen(file: File | undefined) {
    if (!file) return;
    // "SSDLV132.zip" is most likely for SSDLV: pick the longest machine name it starts with.
    const base = file.name.replace(/(_part\d+)?\.zip$/i, '').toLowerCase();
    const guess = machines.filter((l) => base.startsWith(l.machine.toLowerCase())).sort((a, b) => b.machine.length - a.machine.length)[0];
    setMachine(guess?.machine ?? machines[0]?.machine ?? '');
    setZip(file);
  }

  async function run() {
    if (!zip || !machine) return;
    setProgress('Reading the zip…');
    try {
      const r = await importReferences(zip, zip.name, machine, (done, total) => setProgress(`Saving ${done + 1} of ${total}…`));
      toast(
        r.saved
          ? `${plural(r.saved, 'reference photo')} saved for ${machine}.${r.unmatched ? ` ${plural(r.unmatched, 'file')} did not match the ${machine} list.` : ''}`
          : `No photo in that zip matched the ${machine} list.`,
        r.saved ? 'good' : 'bad',
      );
      setZip(null);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'That zip could not be read.', 'bad');
    } finally {
      setProgress(null);
    }
  }

  return (
    <section className="card stack">
      <div className="row">
        <Images className="muted" />
        <b>Reference photos</b>
      </div>
      <label className="row small" style={{ alignItems: 'flex-start', cursor: 'pointer' }}>
        <input type="checkbox" className="check-box" checked={settings.refPeek} onChange={(ev) => void saveSettings({ refPeek: ev.target.checked })} />
        <span>
          <b>Show the reference before the camera opens</b>
          <div className="muted">How the name was photographed on an earlier machine of the same type.</div>
        </span>
      </label>

      {sets.length ? (
        <div className="list">
          {sets.map((s) => (
            <div key={s.machine} className="li">
              <FileArchive className="muted" />
              <span className="t">
                <b>{display(s.machine)}</b>
                <div className="s wrap-anywhere">
                  {plural(s.count, 'photo')} · {s.sources.join(', ')} · {fmtDateTime(s.savedAt)}
                </div>
              </span>
              <button className="iconbtn" aria-label={`Delete the ${display(s.machine)} reference photos`} onClick={() => setRemove(s.machine)}>
                <Trash2 />
              </button>
            </div>
          ))}
        </div>
      ) : (
        <p className="small muted">None saved yet. A machine's photos are kept as references when it is exported.</p>
      )}

      <button className="btn btn-sm" disabled={!machines.length} onClick={() => input.current?.click()}>
        <FileArchive /> Import from an export zip
      </button>
      <input
        ref={input}
        type="file"
        accept=".zip,application/zip"
        hidden
        onChange={(ev) => {
          chosen(ev.target.files?.[0]);
          ev.target.value = '';
        }}
      />

      <Sheet open={!!zip} onClose={() => !progress && setZip(null)} title="Import reference photos">
        <div className="mono small wrap-anywhere">{zip?.name}</div>
        <div className="small muted">Which machine are these photos of? They are matched to its master list by folder and name.</div>
        <div className="list" role="radiogroup" aria-label="Machine">
          {machines.map((l) => (
            <button key={l.id} className="li" role="radio" aria-checked={machine === l.machine} disabled={!!progress} onClick={() => setMachine(l.machine)}>
              {machine === l.machine ? <CheckCircle2 style={{ color: 'var(--accent-ink)' }} /> : <span style={{ width: 24 }} />}
              <span className="t">
                <b>{l.machine}</b>
              </span>
              <span />
            </button>
          ))}
        </div>
        <button className="btn btn-primary btn-block" disabled={!machine || !!progress} onClick={() => void run()}>
          {progress ? (
            <>
              <Loader2 className="spin" /> {progress}
            </>
          ) : (
            'Import'
          )}
        </button>
      </Sheet>

      <ConfirmSheet
        open={!!remove}
        title={`Delete the ${remove ? display(remove) : ''} reference photos?`}
        body="Photo evidence is not touched. References come back when the next machine of this type is exported."
        confirmLabel="Delete"
        danger
        onClose={() => setRemove(null)}
        onConfirm={async () => {
          if (remove) await removeReferences(remove);
          setRemove(null);
          toast('Reference photos deleted.');
        }}
      />
    </section>
  );
}
