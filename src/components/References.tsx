import { useEffect, useState } from 'react';
import { refMachine, resolveRef, type Ref, type RefMeta } from '../core/references';
import type { EvidenceFolder, EvidenceItem, EvidenceSet } from '../core/types';
import { getPhoto, getReference, getReferenceMeta } from '../data/db';
import { useApp } from '../data/store';

/** Finds the reference photo for any name of this machine, from the source the machine uses. */
export function useReferences(e: EvidenceSet) {
  const all = useApp((s) => s.evidence);
  const rev = useApp((s) => s.refsRev);
  const [saved, setSaved] = useState<Map<string, RefMeta>>(new Map());
  useEffect(() => {
    let alive = true;
    void getReferenceMeta(refMachine(e.machine)).then((list) => alive && setSaved(new Map(list.map((r) => [r.key, r]))));
    return () => {
      alive = false;
    };
  }, [e.machine, rev]);
  /** The reference for photo number `index` of this name (by default the next one to take). */
  return (folder: EvidenceFolder, item: EvidenceItem, index = item.photos.length + 1): Ref | null =>
    item.extra ? null : resolveRef(e, all, saved, folder.name, item.path, item.name, index);
}

/** Loads a reference picture: a saved copy, or another machine's photo. */
function useRefUrl(r: Ref | null, size: 'thumb' | 'full'): string | undefined {
  const id = r ? (r.kind === 'saved' ? r.key : r.photoId) : '';
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (!r) return setUrl(undefined);
    let u: string | undefined;
    let alive = true;
    const load = r.kind === 'saved' ? getReference(r.key) : getPhoto(r.photoId);
    void load.then((p) => {
      if (!p || !alive) return;
      u = URL.createObjectURL(size === 'thumb' ? p.thumb : p.full);
      setUrl(u);
    });
    return () => {
      alive = false;
      if (u) URL.revokeObjectURL(u);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, size]);
  return url;
}

export function RefImage({ r, size = 'full', className = '' }: { r: Ref; size?: 'thumb' | 'full'; className?: string }) {
  const url = useRefUrl(r, size);
  return url ? <img className={className} src={url} alt={`Reference from ${r.label}`} /> : <div className={className} aria-hidden="true" />;
}

/** "Reference · SSDLV132 · FT01" */
export const refCaption = (r: Ref) => ['Reference', r.label, r.ft].filter(Boolean).join(' · ');
