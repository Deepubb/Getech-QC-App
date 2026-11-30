import * as XLSX from 'xlsx';
import { describe, expect, it } from 'vitest';
import { itemCount, searchChecklist, sheetToChecklist } from './checklist';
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
