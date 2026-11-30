import { safeName } from './names';

/**
 * Machine checklists, for reference only: one Excel file, one sheet per machine. Any layout of
 * heading row and item rows is shown as it is written; nothing is ticked or saved.
 */
export interface ChecklistItem {
  kind: 'section' | 'item';
  title: string;
  /** The item's number, from a "No." column, if the sheet has one. */
  no?: string;
  /** The other filled columns of the row, as "heading: value". */
  details: { label: string; value: string }[];
}

export interface Checklist {
  machine: string;
  /** Lines above the heading row: a title, a document number, notes. */
  notes: string[];
  items: ChecklistItem[];
}

export interface ChecklistBook {
  source: string;
  savedAt: string;
  sheets: Checklist[];
}

const clean = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim();
const NO_HEADING = /^(no\.?|nos?\.?|#|s\/?\s?no\.?|sl\.?\s*no\.?|sr\.?\s*no\.?|item\s*no\.?|index|seq\.?)$/i;

/**
 * Reads one sheet. `wide` holds "row:column" of cells merged across two or more columns, which
 * mark section headings ("1. Mechanical") rather than items.
 */
export function sheetToChecklist(sheetName: string, raw: unknown[][], wide: Set<string> = new Set()): Checklist | null {
  const machine = safeName(sheetName);
  const rows = raw.map((r, i) => ({ i, cells: (r ?? []).map(clean) })).filter((r) => r.cells.some(Boolean));
  if (!machine || !rows.length) return null;
  const width = Math.max(...rows.map((r) => r.cells.length));

  const headerAt = rows.findIndex((r) => r.cells.filter(Boolean).length >= 2);
  const notes = (headerAt < 0 ? [] : rows.slice(0, headerAt)).map((r) => r.cells.filter(Boolean).join(' · '));
  const header = headerAt < 0 ? [] : rows[headerAt].cells;
  const body = headerAt < 0 ? rows : rows.slice(headerAt + 1);
  if (!body.length) return null;

  // Columns with something in them below the heading; blank result columns are left out.
  const used = Array.from({ length: width }, (_, c) => body.some((r) => r.cells[c]));
  const noCol = header.findIndex((h, c) => used[c] && NO_HEADING.test(h));
  // The item text column: the one with the most text, ignoring the number column.
  const textCol = Array.from({ length: width }, (_, c) => c)
    .filter((c) => used[c] && c !== noCol)
    .sort((a, b) => length(body, b) - length(body, a))[0];
  if (textCol === undefined) return null;

  const items: ChecklistItem[] = [];
  for (const r of body) {
    const filled = r.cells.map((v, c) => ({ v, c })).filter((x) => x.v);
    if (filled.length === 1 && (wide.has(`${r.i}:${filled[0].c}`) || filled[0].c < textCol)) {
      items.push({ kind: 'section', title: filled[0].v, details: [] });
      continue;
    }
    const title = r.cells[textCol] || filled.find((x) => x.c !== noCol)?.v || filled[0].v;
    const no = noCol >= 0 ? r.cells[noCol] || undefined : undefined;
    const details = filled
      .filter((x) => x.c !== noCol && x.v !== title)
      .map((x) => ({ label: header[x.c] || `Column ${x.c + 1}`, value: x.v }));
    items.push({ kind: 'item', title, ...(no ? { no } : {}), details });
  }
  return items.some((x) => x.kind === 'item') ? { machine, notes, items } : null;
}

function length(rows: { cells: string[] }[], c: number) {
  return rows.reduce((a, r) => a + (r.cells[c]?.length ?? 0), 0);
}

export const itemCount = (c: Checklist) => c.items.filter((x) => x.kind === 'item').length;

/** Items whose title, number or details contain every word typed, with the section each sits in. */
export function searchChecklist(c: Checklist, query: string): ChecklistItem[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return c.items;
  const out: ChecklistItem[] = [];
  let section: ChecklistItem | null = null;
  let shown: ChecklistItem | null = null;
  for (const x of c.items) {
    if (x.kind === 'section') {
      section = x;
      continue;
    }
    const text = [x.no, x.title, ...x.details.flatMap((d) => [d.label, d.value]), section?.title].join(' ').toLowerCase();
    if (!words.every((w) => text.includes(w))) continue;
    if (section && shown !== section) {
      out.push(section);
      shown = section;
    }
    out.push(x);
  }
  return out;
}

/**
 * A stable name for each item, so its tick survives a newer checklist being published as long as
 * the item itself (its section, number and text) is unchanged.
 */
export function itemKeys(c: Checklist): Map<ChecklistItem, string> {
  const out = new Map<ChecklistItem, string>();
  const seen = new Map<string, number>();
  let section = '';
  for (const x of c.items) {
    if (x.kind === 'section') {
      section = x.title;
      continue;
    }
    const base = [section, x.no ?? '', x.title].map((s) => s.toLowerCase().replace(/\s+/g, ' ').trim()).join('|');
    // The same item text twice in one section stays two separate ticks.
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    out.set(x, n > 1 ? `${base}#${n}` : base);
  }
  return out;
}

/** How many of this checklist's items are ticked for one machine. */
export function checkProgress(c: Checklist, checks: Record<string, string> | undefined): { done: number; total: number } {
  const keys = [...itemKeys(c).values()];
  return { done: keys.filter((k) => checks?.[k]).length, total: keys.length };
}

/** Narrows items to those ticked or not, keeping the section headings of what is left. */
export function filterTicked(items: ChecklistItem[], keys: Map<ChecklistItem, string>, checks: Record<string, string> | undefined, want: 'todo' | 'done'): ChecklistItem[] {
  const out: ChecklistItem[] = [];
  let section: ChecklistItem | null = null;
  for (const x of items) {
    if (x.kind === 'section') {
      section = x;
      continue;
    }
    const ticked = !!checks?.[keys.get(x) ?? ''];
    if (ticked !== (want === 'done')) continue;
    if (section) {
      out.push(section);
      section = null;
    }
    out.push(x);
  }
  return out;
}
