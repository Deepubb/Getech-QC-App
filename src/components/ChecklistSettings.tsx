import { ClipboardList, Loader2, RefreshCw, Trash2, Upload, Users } from 'lucide-react';
import { useRef, useState } from 'react';
import { itemCount } from '../core/checklist';
import { fmtDateTime, plural } from '../core/format';
import { nowISO } from '../core/ids';
import { useApp } from '../data/store';
import { publishMessage } from './MachineLists';
import { ConfirmSheet, toast } from './ui';

/**
 * Settings section: the checklist Excel (one sheet per machine) shown in the Checklist tab.
 * Published from a PC, it reaches every phone the next time the app opens, like the master list.
 */
export function ChecklistSettings() {
  const { checklists, checklistTeam, saveChecklists, removeChecklists, syncChecklists, publishChecklists } = useApp();
  const input = useRef<HTMLInputElement>(null);
  const mode = useRef<'team' | 'phone'>('team');
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(false);
  const [remove, setRemove] = useState(false);

  const pick = (m: 'team' | 'phone') => {
    mode.current = m;
    input.current?.click();
  };

  async function upload(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    try {
      const { readChecklistWorkbook } = await import('../core/readWorkbook');
      let r: ReturnType<typeof readChecklistWorkbook>;
      try {
        r = readChecklistWorkbook(await file.arrayBuffer());
      } catch {
        toast('That file could not be read. Save it as .xlsx and try again.', 'bad');
        return;
      }
      if (!r.sheets.length) {
        toast('No sheet in that file has checklist items.', 'bad');
        return;
      }
      const book = { source: file.name, savedAt: nowISO(), sheets: r.sheets };
      const summary = r.sheets.map((s) => `${s.machine} (${itemCount(s)})`).join(', ');
      const skipped = r.skipped.length ? ` Empty sheets left out: ${r.skipped.join(', ')}.` : '';
      if (mode.current === 'phone') {
        await saveChecklists(book);
        toast(`Checklist saved on this phone: ${summary}.${skipped}`, 'good');
        return;
      }
      const p = await publishChecklists(book);
      toast(p.ok ? `${p.message} ${summary}.${skipped}` : publishMessage(p), p.ok ? 'good' : 'bad');
    } finally {
      setBusy(false);
    }
  }

  async function checkNow() {
    setChecking(true);
    const message = await syncChecklists();
    setChecking(false);
    toast(message ?? (checklistTeam ? 'You have the latest checklist.' : 'No team checklist found yet.'), message ? 'good' : 'info');
  }

  return (
    <section className="card stack">
      <div className="row">
        <ClipboardList className="muted" />
        <b>Checklists</b>
      </div>

      <div className="banner info">
        <Users />
        <span className="stack" style={{ gap: 6 }}>
          {checklistTeam ? (
            <span>
              <b>Team checklist</b> published {fmtDateTime(checklistTeam.publishedAt)}
              {checklistTeam.publishedBy ? ` by ${checklistTeam.publishedBy}` : ''}.
            </span>
          ) : (
            <span>
              <b>No team checklist yet.</b>
            </span>
          )}
          <span>
            <button className="btn btn-sm" disabled={checking} onClick={() => void checkNow()}>
              {checking ? <Loader2 className="spin" /> : <RefreshCw />} Check now
            </button>
          </span>
        </span>
      </div>

      {checklists ? (
        <>
          <div className="list">
            {checklists.sheets.map((s) => (
              <div key={s.machine} className="li">
                <ClipboardList className="muted" />
                <span className="t">
                  <b>{s.machine}</b>
                  <div className="s">{plural(itemCount(s), 'item')}</div>
                </span>
                <span />
              </div>
            ))}
          </div>
          <div className="row small muted" style={{ justifyContent: 'space-between' }}>
            <span className="wrap-anywhere">
              {checklists.source} · {fmtDateTime(checklists.savedAt)}
            </span>
            <button className="iconbtn" aria-label="Remove the checklists from this phone" onClick={() => setRemove(true)}>
              <Trash2 />
            </button>
          </div>
        </>
      ) : (
        <p className="small muted">One Excel file, one sheet per machine. It shows in the Checklist tab, to look items up.</p>
      )}

      <button className="btn btn-primary btn-block" disabled={busy} onClick={() => pick('team')}>
        {busy ? <Loader2 className="spin" /> : <Upload />} Publish checklist Excel to the team
      </button>
      <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => pick('phone')}>
        Use a file on this phone only
      </button>
      <input
        ref={input}
        type="file"
        accept=".xlsx,.xls,.xlsm,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
        hidden
        onChange={(ev) => {
          void upload(ev.target.files?.[0]);
          ev.target.value = '';
        }}
      />
      <ConfirmSheet
        open={remove}
        title="Remove the checklists from this phone?"
        body="Other phones are not affected. The team checklist comes back the next time this phone checks for it."
        confirmLabel="Remove"
        danger
        onClose={() => setRemove(false)}
        onConfirm={async () => {
          await removeChecklists();
          setRemove(false);
          toast('Checklists removed from this phone.');
        }}
      />
    </section>
  );
}
