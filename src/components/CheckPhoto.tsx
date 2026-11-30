import { Camera, Check, Eye, EyeOff, Loader2, RotateCcw, RotateCw, X } from 'lucide-react';
import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { defaultEdit, dragEdit, drawFrame, FRAME, turn } from '../camera/frame';
import { previewOf } from '../camera/processImage';
import { safeName } from '../core/evidence';
import type { Ref } from '../core/references';
import type { PhotoEdit } from '../core/types';
import { refCaption, RefImage } from './References';
import { toast } from './ui';

export type AfterSave = 'done' | 'another' | 'all';

/**
 * Shows a photo exactly as it will be saved, in the landscape 16:9 frame of the QC report, so the
 * engineer can turn it, choose fill or fit, drag it into line and give its FT number before saving.
 */
export function CheckPhoto({
  file,
  title,
  sub,
  initial,
  editing = false,
  askFt = false,
  ftUsed = [],
  fileName,
  rest = 0,
  reference = null,
  onSave,
  onRetake,
  onDiscard,
}: {
  file: Blob;
  title: string;
  sub?: string;
  /** The framing so far, when reframing a saved photo. */
  initial?: PhotoEdit;
  /** Reframing a saved photo, rather than checking a new one. */
  editing?: boolean;
  askFt?: boolean;
  ftUsed?: string[];
  /** The file name the photo gets with this FT number. */
  fileName: (ft: string) => string;
  /** More photos from the gallery waiting after this one. */
  rest?: number;
  /** How this name was photographed on an earlier machine, to compare with. */
  reference?: Ref | null;
  onSave: (edit: PhotoEdit, ft: string, then: AfterSave) => void;
  onRetake?: () => void;
  onDiscard: () => void;
}) {
  const view = useRef<HTMLCanvasElement>(null);
  const [src, setSrc] = useState<{ canvas: HTMLCanvasElement; width: number; height: number } | null>(null);
  const [edit, setEdit] = useState<PhotoEdit | null>(initial ?? null);
  const [ft, setFt] = useState('');
  const [compare, setCompare] = useState(false);
  const drag = useRef<{ x: number; y: number; id: number } | null>(null);
  const clean = safeName(ft);

  useEffect(() => {
    let alive = true;
    setSrc(null);
    previewOf(file)
      .then((p) => {
        if (!alive) return;
        setSrc(p);
        setEdit((e) => e ?? defaultEdit(p.width, p.height));
      })
      .catch(() => {
        if (!alive) return;
        toast('That photo could not be read. Please take it again.', 'bad');
        onDiscard();
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file]);

  // Redraw whenever the framing or the screen width changes.
  useEffect(() => {
    const c = view.current;
    if (!c || !src || !edit) return;
    const draw = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = c.clientWidth;
      c.width = Math.round(w * dpr);
      c.height = Math.round((w / FRAME) * dpr);
      const ctx = c.getContext('2d');
      if (ctx) drawFrame(ctx, src.canvas, src.canvas.width, src.canvas.height, edit, c.width, c.height);
    };
    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(c);
    return () => ro.disconnect();
  }, [src, edit]);

  const onDown = (ev: PointerEvent<HTMLCanvasElement>) => {
    if (edit?.fit !== 'fill') return;
    ev.currentTarget.setPointerCapture(ev.pointerId);
    drag.current = { x: ev.clientX, y: ev.clientY, id: ev.pointerId };
  };
  const onMove = (ev: PointerEvent<HTMLCanvasElement>) => {
    const d = drag.current;
    const c = view.current;
    if (!d || d.id !== ev.pointerId || !c || !src || !edit) return;
    const k = c.width / c.clientWidth;
    setEdit(dragEdit(edit, src.canvas.width, src.canvas.height, c.width, c.height, (ev.clientX - d.x) * k, (ev.clientY - d.y) * k));
    drag.current = { ...d, x: ev.clientX, y: ev.clientY };
  };
  const onUp = () => (drag.current = null);

  const ready = !!src && !!edit;
  const needFt = askFt && !clean;
  const save = (then: AfterSave) => edit && onSave(edit, clean, then);

  return (
    <div className="check-screen" role="dialog" aria-modal="true" aria-label={`Check photo: ${title}`}>
      <header className="check-head">
        <div className="grow" style={{ minWidth: 0 }}>
          <b className="wrap-anywhere">{title}</b>
          {sub ? <div className="tiny">{sub}</div> : null}
        </div>
        <button className="iconbtn" aria-label={editing ? 'Cancel' : 'Discard this photo'} onClick={onDiscard}>
          <X />
        </button>
      </header>

      <div className="check-body">
        <div className="check-frame">
          <canvas
            ref={view}
            className={edit?.fit === 'fill' ? 'draggable' : ''}
            onPointerDown={onDown}
            onPointerMove={onMove}
            onPointerUp={onUp}
            onPointerCancel={onUp}
            aria-label="The photo as it will be saved. Drag to line it up."
          />
          {!ready ? (
            <div className="check-wait">
              <Loader2 className="spin" />
            </div>
          ) : null}
          {reference && compare ? (
            <div className="check-ref">
              <RefImage r={reference} />
              <span className="tiny">{refCaption(reference)}</span>
            </div>
          ) : null}
          {reference ? (
            <button className="check-compare" aria-pressed={compare} onClick={() => setCompare(!compare)}>
              {compare ? <EyeOff /> : <Eye />} {compare ? 'My photo' : 'Reference'}
            </button>
          ) : null}
        </div>

        <div className="check-tools">
          <button className="btn" disabled={!ready} onClick={() => edit && setEdit(turn(edit, -90))} aria-label="Turn left">
            <RotateCcw /> Left
          </button>
          <button className="btn" disabled={!ready} onClick={() => edit && setEdit(turn(edit, 90))} aria-label="Turn right">
            <RotateCw /> Right
          </button>
          <div className="seg" role="radiogroup" aria-label="Framing">
            {(['fill', 'fit'] as const).map((f) => (
              <button
                key={f}
                role="radio"
                aria-checked={edit?.fit === f}
                className={edit?.fit === f ? 'on' : ''}
                disabled={!ready}
                onClick={() => edit && setEdit({ ...edit, fit: f, x: 0, y: 0 })}
              >
                {f === 'fill' ? 'Fill' : 'Fit'}
              </button>
            ))}
          </div>
        </div>
        {edit?.fit === 'fill' ? <p className="tiny check-hint">Drag the photo to line it up.</p> : null}

        {askFt ? (
          <form
            className="stack check-ft"
            onSubmit={(ev) => {
              ev.preventDefault();
              if (ready && clean) save('done');
            }}
          >
            <label className="field">
              <span className="label">FT number</span>
              <input
                className="mono"
                value={ft}
                onChange={(ev) => setFt(ev.target.value)}
                placeholder="e.g. FT01"
                autoCapitalize="characters"
                autoComplete="off"
                enterKeyHint="done"
              />
            </label>
            {ftUsed.length ? (
              <div className="cats">
                {ftUsed.map((f) => (
                  <button key={f} type="button" className={`cat-chip ft-chip ${f.toLowerCase() === clean.toLowerCase() ? 'on' : ''}`} onClick={() => setFt(f)}>
                    {f}
                  </button>
                ))}
              </div>
            ) : null}
          </form>
        ) : null}
        <div className="mono tiny check-name wrap-anywhere">{fileName(clean)}</div>
      </div>

      <footer className="check-actions">
        {editing ? (
          <div className="btn-row">
            <button className="btn" onClick={onDiscard}>
              Cancel
            </button>
            <button className="btn btn-accent" disabled={!ready} onClick={() => save('done')}>
              <Check /> Save
            </button>
          </div>
        ) : (
          <>
            <div className="btn-row">
              {onRetake ? (
                <button className="btn" onClick={onRetake}>
                  <RotateCcw /> Retake
                </button>
              ) : null}
              <button className="btn" disabled={!ready || needFt} onClick={() => save('another')}>
                <Camera /> Save + another
              </button>
            </div>
            <button className="btn btn-accent btn-block check-save" disabled={!ready || needFt} onClick={() => save('done')}>
              <Check /> {rest ? `Save · ${rest} more` : 'Save'}
            </button>
            {needFt || rest ? (
              <div className="btn-row">
                {needFt ? (
                  <button className="btn btn-ghost" disabled={!ready} onClick={() => save('done')}>
                    Save without FT for now
                  </button>
                ) : null}
                {rest ? (
                  <button className="btn btn-ghost" disabled={!ready} onClick={() => save('all')}>
                    Save all {rest + 1} as they are
                  </button>
                ) : null}
              </div>
            ) : null}
          </>
        )}
      </footer>
    </div>
  );
}
