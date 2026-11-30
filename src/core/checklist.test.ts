import * as XLSX from 'xlsx';
import { describe, expect, it } from 'vitest';
import { checkProgress, filterTicked, itemCount, itemKeys, searchChecklist, sheetToChecklist } from './checklist';
import { readChecklistWorkbook } from './readWorkbook';

/** Like a buyoff checklist: a title, a heading row, merged section rows, blank result columns. */
const SSDLV = [
  ['SSDLV Buyoff Checklist', '', '', '', ''],
  ['Doc No: QC-CL-01', '', '', '', ''],
  ['', '', '', '', ''],
  ['No.', 'Check Item', 'Criteria', 'Result', 'Remarks'],
  ['1. Mechanical', '', '', '', ''],
  ['1.1', 'Machine levelling', 'Within 0.05 mm/m', '', ''],
  ['1.2', 'All guards fitted', '', '', ''],
  ['2. Safety', '', '', '', ''],
  ['2.1', 'E-stop stops all motion', 'Stop < 0.5 s', '', 'Test each E-stop'],
];

describe('sheetToChecklist', () => {
  const c = sheetToChecklist('SSDLV', SSDLV, new Set(['4:0', '7:0']))!;
  it('keeps the title lines, sections and items as written', () => {
    expect(c.machine).toBe('SSDLV');
    expect(c.notes).toEqual(['SSDLV Buyoff Checklist', 'Doc No: QC-CL-01']);
    expect(c.items.map((x) => `${x.kind}:${x.no ?? ''}:${x.title}`)).toEqual([
      'section::1. Mechanical',
      'item:1.1:Machine levelling',
      'item:1.2:All guards fitted',
      'section::2. Safety',
      'item:2.1:E-stop stops all motion',
    ]);
    expect(itemCount(c)).toBe(3);
  });
  it('shows the other filled columns by their heading, leaving blank ones out', () => {
    expect(c.items[1].details).toEqual([{ label: 'Criteria', value: 'Within 0.05 mm/m' }]);
    expect(c.items[2].details).toEqual([]);
    expect(c.items[4].details).toEqual([
      { label: 'Criteria', value: 'Stop < 0.5 s' },
      { label: 'Remarks', value: 'Test each E-stop' },
    ]);
  });
  it('finds sections without merged cells when they sit left of the item text', () => {
    const plain = sheetToChecklist('SSDLV', SSDLV)!;
    expect(plain.items.filter((x) => x.kind === 'section').map((x) => x.title)).toEqual(['1. Mechanical', '2. Safety']);
  });
  it('treats an item with only its text filled as an item, not a section', () => {
    const c2 = sheetToChecklist('LMS', [['Item', 'Spec'], ['Check belt', '5 mm'], ['Clean lens', '']])!;
    expect(c2.items.map((x) => x.kind)).toEqual(['item', 'item']);
  });
  it('reads a plain one-column list', () => {
    const c3 = sheetToChecklist('M', [['Check belt'], ['Clean lens']])!;
    expect(c3.items.map((x) => x.title)).toEqual(['Check belt', 'Clean lens']);
  });
  it('skips an empty sheet', () => {
    expect(sheetToChecklist('Empty', [['', ''], []])).toBeNull();
    expect(sheetToChecklist('Head only', [['No.', 'Item']])).toBeNull();
  });
});

describe('searchChecklist', () => {
  const c = sheetToChecklist('SSDLV', SSDLV, new Set(['4:0', '7:0']))!;
  it('matches every word in the item, its details or its section, and keeps the section heading', () => {
    expect(searchChecklist(c, 'e-stop').map((x) => x.title)).toEqual(['2. Safety', 'E-stop stops all motion']);
    expect(searchChecklist(c, 'mechanical guards').map((x) => x.title)).toEqual(['1. Mechanical', 'All guards fitted']);
    expect(searchChecklist(c, '0.05').map((x) => x.no)).toEqual([undefined, '1.1']);
    expect(searchChecklist(c, 'nothing here')).toEqual([]);
    expect(searchChecklist(c, '  ')).toBe(c.items);
  });
});

describe('readChecklistWorkbook', () => {
  it('reads one checklist per sheet and uses merged cells for sections', () => {
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet(SSDLV);
    ws['!merges'] = [XLSX.utils.decode_range('A5:E5'), XLSX.utils.decode_range('A8:E8')];
    XLSX.utils.book_append_sheet(wb, ws, 'SSDLV');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Item', 'Spec'], ['Check belt', '5 mm']]), 'LMS');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([[]]), 'Blank');
    const r = readChecklistWorkbook(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }));
    expect(r.sheets.map((s) => [s.machine, itemCount(s)])).toEqual([['SSDLV', 3], ['LMS', 1]]);
    expect(r.sheets[0].items[0]).toMatchObject({ kind: 'section', title: '1. Mechanical' });
    expect(r.skipped).toEqual(['Blank']);
  });
});

describe('ticks', () => {
  const c = sheetToChecklist('SSDLV', SSDLV, new Set(['4:0', '7:0']))!;
  const keys = itemKeys(c);
  const k = (title: string) => keys.get(c.items.find((x) => x.title === title)!)!;
  it('names each item by its section, number and text', () => {
    expect(keys.size).toBe(3);
    expect(k('Machine levelling')).toBe('1. mechanical|1.1|machine levelling');
  });
  it('keeps a tick when the same checklist is published again, and drops it when the item changes', () => {
    const again = sheetToChecklist('SSDLV', SSDLV, new Set(['4:0', '7:0']))!;
    const checks = { [k('Machine levelling')]: '2026-11-30T08:00:00Z' };
    expect(checkProgress(again, checks)).toEqual({ done: 1, total: 3 });
    const edited = sheetToChecklist('SSDLV', SSDLV.map((r) => (r[1] === 'Machine levelling' ? [r[0], 'Machine levelling (all feet)', ...r.slice(2)] : r)), new Set(['4:0', '7:0']))!;
    expect(checkProgress(edited, checks)).toEqual({ done: 0, total: 3 });
  });
  it('keeps two identical items in one section apart', () => {
    const twice = sheetToChecklist('M', [['Item', 'Spec'], ['Check bolt', 'A'], ['Check bolt', 'B']])!;
    expect(new Set(itemKeys(twice).values()).size).toBe(2);
  });
  it('shows what is still to do, or done, with their section headings', () => {
    const checks = { [k('All guards fitted')]: 'x' };
    expect(filterTicked(c.items, keys, checks, 'done').map((x) => x.title)).toEqual(['1. Mechanical', 'All guards fitted']);
    expect(filterTicked(c.items, keys, checks, 'todo').map((x) => x.title)).toEqual(['1. Mechanical', 'Machine levelling', '2. Safety', 'E-stop stops all motion']);
  });
});
