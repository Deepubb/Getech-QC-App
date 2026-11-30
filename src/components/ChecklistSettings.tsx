import { ClipboardList, Loader2, Trash2, Upload } from 'lucide-react';
import { useRef, useState } from 'react';
import { itemCount } from '../core/checklist';
import { fmtDateTime, plural } from '../core/format';
import { nowISO } from '../core/ids';
import { useApp } from '../data/store';
import { ConfirmSheet, toast } from './ui';

/** Settings section: upload the checklist Excel (one sheet per machine) shown in the Checklist tab. */
export function ChecklistSettings() {
  const { checklists, saveChecklists, removeChecklists } = useApp();
  const input = useRef<HTMLInputElement>(null);
  const [reading, setReading] = useState(false);
  const [remove, setRemove] = useState(false);

  async function upload(file: File | undefined) {
    if (!file) return;
    setReading(true);
    try {
      const { readChecklistWorkbook } = await import('../core/readWorkbook');
      const r = readChecklistWorkbook(await file.arrayBuffer());
      if (!r.sheets.length) {
        toast('No sheet in that file has checklist items.', 'bad');
        return;
      }
      await saveChecklists({ source: file.name, savedAt: nowISO(), sheets: r.sheets });
      toast(
        `Checklist loaded: ${r.sheets.map((s) => `${s.machine} (${itemCount(s)})`).join(', ')}.${r.skipped.length ? ` Empty sheets left out: ${r.skipped.join(', ')}.` : ''}`,
        'good',
      );
    } catch {
      toast('That file could not be read. Save it as .xlsx and try again.', 'bad');
    } finally {
      setReading(false);
    }
  }

  return (
    <section className="card stack">
      <div className="row">
        <ClipboardList className="muted" />
        <b>Checklists</b>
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
            <button className="iconbtn" aria-label="Remove the checklists" onClick={() => setRemove(true)}>
              <Trash2 />
            </button>
          </div>
        </>
      ) : (
        <p className="small muted">Upload one Excel file with one sheet per machine. It shows in the Checklist tab, to look items up.</p>
      )}
      <button className="btn btn-sm" disabled={reading} onClick={() => input.current?.click()}>
        {reading ? <Loader2 className="spin" /> : <Upload />} {checklists ? 'Upload a newer checklist Excel' : 'Upload checklist Excel'}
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
        title="Remove the checklists?"
        body="The Checklist tab will be empty until a checklist Excel is uploaded again. Photo evidence is not touched."
        confirmLabel="Remove"
        danger
        onClose={() => setRemove(false)}
        onConfirm={async () => {
          await removeChecklists();
          setRemove(false);
          toast('Checklists removed.');
        }}
      />
    </section>
  );
}
