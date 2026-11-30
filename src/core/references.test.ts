import { describe, expect, it } from 'vitest';
import { fromMachine, matchZipPath, numberMatches, refKey, resolveRef, type RefMeta } from './references';
import type { EvidenceItem, EvidenceSet, ListFolder } from './types';

const item = (id: string, name: string, path: string[] = [], photos: string[] = [], o: Partial<EvidenceItem> = {}): EvidenceItem => ({
  id, name, path, extra: false, na: false, photos: photos.map((p) => ({ id: p, takenAt: '', bytes: 1 })), ...o,
});
const machine = (id: string, number: string, updatedAt: string, items: EvidenceItem[], o: Partial<EvidenceSet> = {}): EvidenceSet => ({
  id, machine: 'SSDLV', number, engineer: '', createdAt: '', updatedAt, deviceId: '', exportedAt: null,
  folders: [{ id: `${id}-f`, name: 'Machine Verification', items }], ...o,
});

describe('refKey', () => {
  it('ignores capitals and characters files cannot hold', () => {
    expect(refKey('SSDLV', 'Machine Verification', ['EPSON'], 'Loader Robot', 2)).toBe(refKey('ssdlv', 'machine verification', ['epson'], 'LOADER ROBOT', 2));
    expect(refKey('SSDLV', 'MV', [], 'CCTV', 0)).toMatch(/#1$/);
  });
});

describe('resolveRef', () => {
  const now = machine('now', 'SSDLV133', '2026-11-30', [item('a', 'CCTV'), item('b', 'Loader Robot', ['EPSON'])]);
  const old = machine('old', 'SSDLV131', '2026-11-01', [item('x', 'CCTV', [], ['p-old'])]);
  const recent = machine('rec', 'SSDLV132', '2026-11-20', [item('y', 'CCTV', [], ['p1', 'p2']), item('z', 'Loader Robot', ['epson'], ['p3'])]);
  const other = { ...machine('lms', 'LMS207', '2026-11-29', [item('q', 'CCTV', [], ['p-lms'])]), machine: 'LMS' };
  const all = [now, old, recent, other];
  const none = new Map<string, RefMeta>();

  it('uses the latest other machine of the same type when nothing is saved', () => {
    expect(resolveRef(now, all, none, 'Machine Verification', [], 'CCTV', 1)).toEqual({ kind: 'photo', photoId: 'p1', label: 'SSDLV132' });
    expect(resolveRef(now, all, none, 'Machine Verification', [], 'CCTV', 2)).toMatchObject({ photoId: 'p2' });
    expect(resolveRef(now, all, none, 'Machine Verification', ['EPSON'], 'Loader Robot', 1)).toMatchObject({ photoId: 'p3' });
  });
  it('prefers the saved set, then falls back to its first photo of the name', () => {
    const key = refKey('SSDLV', 'Machine Verification', [], 'CCTV', 1);
    const saved = new Map<string, RefMeta>([[key, { key, machine: 'ssdlv', folder: 'Machine Verification', path: [], name: 'CCTV', index: 1, source: 'SSDLV120.zip', savedAt: '' }]]);
    expect(resolveRef(now, all, saved, 'Machine Verification', [], 'CCTV', 3)).toEqual({ kind: 'saved', key, label: 'SSDLV120.zip' });
  });
  it('follows the machine the engineer chose, or none', () => {
    expect(resolveRef({ ...now, refSource: 'old' }, all, none, 'Machine Verification', [], 'CCTV', 1)).toMatchObject({ photoId: 'p-old', label: 'SSDLV131' });
    expect(resolveRef({ ...now, refSource: 'none' }, all, none, 'Machine Verification', [], 'CCTV', 1)).toBeNull();
  });
  it('skips photos still being finished and names on site', () => {
    const pending = machine('p', 'SSDLV140', '2026-12-01', [item('c', 'CCTV', [], [], { photos: [{ id: 'busy', takenAt: '', bytes: 1, pending: true }] })]);
    expect(fromMachine(pending, 'Machine Verification', [], 'CCTV', 1)).toBeNull();
    const extra = machine('e', 'SSDLV141', '2026-12-01', [item('c', 'CCTV', [], ['ex'], { extra: true })]);
    expect(fromMachine(extra, 'Machine Verification', [], 'CCTV', 1)).toBeNull();
  });
});

describe('matchZipPath', () => {
  const list: ListFolder[] = [
    {
      name: 'Machine Verification',
      shots: [
        { path: [], name: 'CCTV', count: 3 },
        { path: ['EPSON'], name: 'Loader Robot' },
        { path: [], name: 'Belt (2)' },
      ],
    },
    { name: 'Fixtures', shots: [{ path: [], name: 'Gripper_{fixture}' }] },
  ];
  it('reads folders, subfolders and Windows numbering back to the list name', () => {
    expect(matchZipPath(list, 'Machine Verification/CCTV (2).jpg')).toEqual({ folder: 'Machine Verification', path: [], name: 'CCTV', n: 2 });
    expect(matchZipPath(list, 'machine verification/epson/LOADER ROBOT.JPG')).toEqual({ folder: 'Machine Verification', path: ['EPSON'], name: 'Loader Robot' });
    expect(matchZipPath(list, 'Machine Verification/Belt (2).jpg')).toEqual({ folder: 'Machine Verification', path: [], name: 'Belt (2)' });
  });
  it('reads the FT number out of a fixture name', () => {
    expect(matchZipPath(list, 'Fixtures/Gripper_FT07.jpg')).toEqual({ folder: 'Fixtures', path: [], name: 'Gripper_{fixture}', ft: 'FT07' });
    expect(matchZipPath(list, 'Fixtures/Gripper_FT07 (2).jpg')).toMatchObject({ ft: 'FT07', n: 2 });
  });
  it('leaves out files that are not on the list', () => {
    expect(matchZipPath(list, 'Machine Verification/Unknown.jpg')).toBeNull();
    expect(matchZipPath(list, 'Other/CCTV.jpg')).toBeNull();
    expect(matchZipPath(list, 'CCTV.jpg')).toBeNull();
    expect(matchZipPath(list, 'Machine Verification/notes.txt')).toBeNull();
  });
  it('numbers the photos of each name in file order', () => {
    const files = ['Machine Verification/CCTV (10).jpg', 'Machine Verification/CCTV (2).jpg', 'Machine Verification/CCTV (1).jpg', 'Fixtures/Gripper_FT02.jpg', 'Fixtures/Gripper_FT01.jpg'];
    const out = numberMatches('SSDLV', files.map((file) => ({ file, match: matchZipPath(list, file)! })));
    expect(out.map((x) => `${x.file.split('/')[1]}#${x.index}`)).toEqual(['Gripper_FT01.jpg#1', 'Gripper_FT02.jpg#2', 'CCTV (1).jpg#1', 'CCTV (2).jpg#2', 'CCTV (10).jpg#3']);
    expect(out[2].key).toBe(refKey('SSDLV', 'Machine Verification', [], 'CCTV', 1));
  });
});
