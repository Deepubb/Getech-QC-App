import { Loader2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { getPhoto } from '../data/db';
import { useApp } from '../data/store';

/** Object URLs of thumbnails, by photo id and how many times the photo has been made. */
const cache = new Map<string, string>();
const keyOf = (id: string, rev: number) => `${id}:${rev}`;

export function revokeThumb(id: string) {
  for (const [k, url] of cache) {
    if (k.startsWith(`${id}:`)) {
      URL.revokeObjectURL(url);
      cache.delete(k);
    }
  }
}

export function useThumb(id: string | undefined): string | undefined {
  const rev = useApp((s) => (id ? (s.photoRev[id] ?? 0) : 0));
  const key = id ? keyOf(id, rev) : '';
  const [url, setUrl] = useState(() => cache.get(key));
  useEffect(() => {
    if (!id) return;
    if (cache.has(key)) {
      setUrl(cache.get(key));
      return;
    }
    let alive = true;
    getPhoto(id).then((p) => {
      if (!p || !alive) return;
      // A newer copy replaces the old one.
      revokeThumb(id);
      const u = URL.createObjectURL(p.thumb);
      cache.set(key, u);
      setUrl(u);
    });
    return () => {
      alive = false;
    };
  }, [id, key]);
  return url;
}

/** A photo's thumbnail; a spinner while its finished copy is still being made. */
export function Thumb({ id, className = 'thumb', alt = '', pending = false }: { id: string; className?: string; alt?: string; pending?: boolean }) {
  const url = useThumb(id);
  if (url && !pending) return <img className={className} src={url} alt={alt} />;
  return (
    <div className={`${className} thumb-wait`} aria-hidden="true">
      {url ? <img src={url} alt="" /> : null}
      {pending ? <Loader2 className="spin" /> : null}
    </div>
  );
}
