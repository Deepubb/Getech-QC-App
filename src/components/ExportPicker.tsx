import { Check, ChevronDown, ChevronRight, Folder, Minus } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import type { ZipEntry } from '../core/evidence';
import { fmtSize, plural } from '../core/format';
import { showFixture } from '../core/masterList';
import { buildTree, filesUnder, type TreeNode } from '../core/tree';
import { Thumb } from './Thumb';

type State = 'all' | 'some' | 'none';

/**
 * Chooses what goes in the zip: everything by default; untick a folder, a subfolder or single
 * photos. `excluded` holds the photo ids left out, so photos taken later are included by default.
 */
export function ExportPicker({
  entries,
  excluded,
  onChange,
  aside,
}: {
  entries: ZipEntry[];
  excluded: Set<string>;
  onChange: (next: Set<string>) => void;
  aside?: ReactNode;
}) {
  const tree = buildTree(entries.map((z) => ({ path: z.path, value: z })));
  const [open, setOpen] = useState<Set<string>>(new Set());
  const chosen = entries.filter((z) => !excluded.has(z.photo.id));
  const bytes = chosen.reduce((a, z) => a + z.photo.bytes, 0);

  const stateOf = (zs: ZipEntry[]): State => {
    const n = zs.filter((z) => !excluded.has(z.photo.id)).length;
    return n === zs.length ? 'all' : n ? 'some' : 'none';
  };
  const setMany = (zs: ZipEntry[], on: boolean) => {
    const next = new Set(excluded);
    for (const z of zs) {
      if (on) next.delete(z.photo.id);
      else next.add(z.photo.id);
    }
    onChange(next);
  };
  const flip = (key: string) => {
    const next = new Set(open);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    setOpen(next);
  };

  const folder = (n: TreeNode<ZipEntry>, depth: number) => {
    const zs = filesUnder(n);
    const st = stateOf(zs);
    const isOpen = open.has(n.key);
    return (
      <div key={n.key} className="xp-group">
        <div className="xp-row xp-folder" style={{ paddingLeft: 10 + depth * 18 }}>
          <Box state={st} label={`${n.name}: ${st === 'all' ? 'all' : st === 'none' ? 'none' : 'some'} selected`} onClick={() => setMany(zs, st !== 'all')} />
          <button className="xp-open" onClick={() => flip(n.key)} aria-expanded={isOpen} aria-label={`${isOpen ? 'Hide' : 'Show'} what is in ${n.name}`}>
            <Folder className="muted" />
            <span className="grow wrap-anywhere">
              <b>{n.name}</b>
            </span>
            <span className="tnum muted small">
              {zs.length - zs.filter((z) => excluded.has(z.photo.id)).length}/{zs.length}
            </span>
            {isOpen ? <ChevronDown className="muted" /> : <ChevronRight className="muted" />}
          </button>
        </div>
        {isOpen ? (
          <>
            {n.files.map((f) => {
              const on = !excluded.has(f.value.photo.id);
              return (
                <button key={f.value.photo.id} className={`xp-row xp-file ${on ? '' : 'off'}`} style={{ paddingLeft: 10 + (depth + 1) * 18 }} onClick={() => setMany([f.value], !on)} role="checkbox" aria-checked={on}>
                  <Box state={on ? 'all' : 'none'} />
                  <Thumb id={f.value.photo.id} className="thumb xp-thumb" />
                  <span className="mono small grow wrap-anywhere">{showFixture(f.name)}</span>
                </button>
              );
            })}
            {n.folders.map((c) => folder(c, depth + 1))}
          </>
        ) : null}
      </div>
    );
  };

  return (
    <section className="card stack" style={{ gap: 12 }}>
      <div className="between" style={{ alignItems: 'flex-start' }}>
        <span>
          <b>What goes in the zip</b>
          <div className="small muted tnum">
            {chosen.length === entries.length ? `All ${plural(entries.length, 'photo')}` : `${chosen.length} of ${plural(entries.length, 'photo')}`} · {fmtSize(bytes)}
          </div>
        </span>
        {aside}
      </div>
      <div className="btn-row">
        <button className="btn btn-sm" disabled={!excluded.size} onClick={() => onChange(new Set())}>
          <Check /> Select all
        </button>
        <button className="btn btn-sm" disabled={!chosen.length} onClick={() => onChange(new Set(entries.map((z) => z.photo.id)))}>
          <Minus /> Unselect all
        </button>
      </div>
      <div className="xp-tree">
        {tree.folders.map((n) => folder(n, 0))}
      </div>
    </section>
  );
}

function Box({ state, label, onClick }: { state: State; label?: string; onClick?: () => void }) {
  const inner = state === 'all' ? <Check /> : state === 'some' ? <Minus /> : null;
  if (!onClick) {
    return (
      <span className={`xp-box ${state}`} aria-hidden="true">
        {inner}
      </span>
    );
  }
  return (
    <button className={`xp-box ${state}`} role="checkbox" aria-checked={state === 'all' ? true : state === 'some' ? 'mixed' : false} aria-label={label} onClick={onClick}>
      {inner}
    </button>
  );
}
