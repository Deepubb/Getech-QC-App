import { describe, expect, it } from 'vitest';
import { buildTree, filesUnder } from './tree';

describe('buildTree', () => {
  const paths = ['Machine Verification/CCTV.jpg', 'Machine Verification/EPSON/Loader Robot (1).jpg', 'Machine Verification/EPSON/Loader Robot (2).jpg', 'Fixtures/Gripper_FT01.jpg'];
  const tree = buildTree(paths.map((path, i) => ({ path, value: i })));
  it('groups paths into folders and subfolders in zip order', () => {
    expect(tree.folders.map((f) => f.name)).toEqual(['Machine Verification', 'Fixtures']);
    const mv = tree.folders[0];
    expect(mv.files.map((f) => f.name)).toEqual(['CCTV.jpg']);
    expect(mv.folders.map((f) => [f.key, f.files.length])).toEqual([['Machine Verification/EPSON', 2]]);
  });
  it('lists every file under a folder, subfolders included', () => {
    expect(filesUnder(tree.folders[0])).toEqual([0, 1, 2]);
    expect(filesUnder(tree)).toEqual([0, 1, 2, 3]);
  });
});
