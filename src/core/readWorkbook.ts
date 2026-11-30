import * as XLSX from 'xlsx';
import { sheetToChecklist, type Checklist } from './checklist';
import { sheetToList, type ParsedList } from './masterList';

/** Reads every sheet of an uploaded master Excel. Loaded on demand, so the Excel reader stays out of the app start-up. */
export function readMasterWorkbook(data: ArrayBuffer): { lists: ParsedList[]; skipped: string[] } {
  const wb = XLSX.read(data, { type: 'array' });
  const lists: ParsedList[] = [];
  const skipped: string[] = [];
  for (const name of wb.SheetNames) {
    const rows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[name], { header: 1, defval: '', blankrows: false, raw: false });
    const list = sheetToList(name, rows);
    if (list) lists.push(list);
    else skipped.push(name);
  }
  return { lists, skipped };
}

/** Reads every sheet of a checklist Excel: one machine per sheet, kept as written. */
export function readChecklistWorkbook(data: ArrayBuffer): { sheets: Checklist[]; skipped: string[] } {
  const wb = XLSX.read(data, { type: 'array' });
  const sheets: Checklist[] = [];
  const skipped: string[] = [];
  for (const name of wb.SheetNames) {
    const ws = wb.Sheets[name];
    if (!ws['!ref']) {
      skipped.push(name);
      continue;
    }
    const start = XLSX.utils.decode_range(ws['!ref']).s;
    // Rows keep their place (blank ones included) so merged cells line up with them.
    const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: '', blankrows: true, raw: false });
    const wide = new Set((ws['!merges'] ?? []).filter((m) => m.e.c > m.s.c).map((m) => `${m.s.r - start.r}:${m.s.c - start.c}`));
    const list = sheetToChecklist(name, rows, wide);
    if (list) sheets.push(list);
    else skipped.push(name);
  }
  return { sheets, skipped };
}
