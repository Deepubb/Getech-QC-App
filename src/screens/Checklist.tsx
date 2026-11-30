import { Check, CheckCircle2, ChevronDown, ClipboardList, Eye, Search, X } from 'lucide-react';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { TabBar } from '../components/TabBar';
import { AppBar, Empty, Sheet, vibrate } from '../components/ui';
import { checkProgress, filterTicked, itemCount, itemKeys, searchChecklist, type ChecklistItem } from '../core/checklist';
import { fmtDateTime, plural } from '../core/format';
import { setTitle } from '../core/evidence';
import { useApp } from '../data/store';

const REMEMBER = 'gqc.checklist.machine';
const remembered = () => {
  try {
    return localStorage.getItem(REMEMBER) ?? '';
  } catch {
    return '';
  }
};

type Show = 'all' | 'todo' | 'done';

/**
 * The machine checklists from Settings. Items are ticked for one machine being worked on (its
 * photo evidence), so SSDLV133 and SSDLV134 each keep their own ticks; or just read.
 */
export function ChecklistScreen() {
  const { checklists, evidence, setCheck } = useApp();
  const [params, setParams] = useSearchParams();
  const [query, setQuery] = useState('');
  const [show, setShow] = useState<Show>('all');
  const [picking, setPicking] = useState(false);
  const sheets = checklists?.sheets ?? [];
  const find = (name: string | null | undefined) => (name ? sheets.find((s) => s.machine.toLowerCase() === name.toLowerCase()) : undefined);
  // The machine asked for, else the last one looked at, else the type of the machine worked on last.
  const byRecent = [...evidence].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const sheet = find(params.get('m')) ?? find(remembered()) ?? find(byRecent[0]?.machine) ?? sheets[0];

  // Machines of this type that items can be ticked for, latest first.
  const machines = sheet ? byRecent.filter((x) => x.machine.toLowerCase() === sheet.machine.toLowerCase()) : [];
  const asked = params.get('e');
  const target = asked === 'none' ? undefined : (machines.find((x) => x.id === asked) ?? machines[0]);

  const set = (next: { m?: string; e?: string }) => {
    const p: Record<string, string> = { m: next.m ?? sheet?.machine ?? '' };
    if (next.e) p.e = next.e;
    setParams(p, { replace: true });
  };
  const choose = (machine: string) => {
    try {
      localStorage.setItem(REMEMBER, machine);
    } catch {
      /* private mode: just not remembered */
    }
    set({ m: machine });
    setShow('all');
    window.scrollTo(0, 0);
  };

  const keys = sheet ? itemKeys(sheet) : new Map<ChecklistItem, string>();
  const checks = target?.checks;
  const searched = sheet ? searchChecklist(sheet, query) : [];
  const shown = target && show !== 'all' ? filterTicked(searched, keys, checks, show) : searched;
  const found = shown.filter((x) => x.kind === 'item').length;
  const progress = sheet && target ? checkProgress(sheet, checks) : null;

  const toggle = (x: ChecklistItem) => {
    const key = keys.get(x);
    if (!target || !key) return;
    vibrate(10);
    void setCheck(target.id, key, !checks?.[key]);
  };

  return (
    <div className="shell">
      <AppBar title="Checklist" sub={sheet ? `${sheet.machine} · ${plural(itemCount(sheet), 'item')}` : undefined} back={false} />
      <main className="content">
        {!sheet ? (
          <Empty icon={<ClipboardList />} title="No checklist yet">
            <p className="small">Publish the checklist Excel in Settings: one sheet per machine.</p>
            <Link className="btn btn-primary" to="/settings">
              Open Settings
            </Link>
          </Empty>
        ) : (
          <>
            {sheets.length > 1 ? (
              <div className="filters" role="tablist" aria-label="Machine type">
                {sheets.map((s) => (
                  <button key={s.machine} role="tab" aria-selected={s === sheet} className={s === sheet ? 'on' : ''} onClick={() => choose(s.machine)}>
                    {s.machine}
                  </button>
                ))}
              </div>
            ) : null}

            {machines.length ? (
              <button className="card ck-target" onClick={() => setPicking(true)}>
                <span className="grow" style={{ minWidth: 0 }}>
                  <span className="tiny muted">{target ? 'Ticking for' : 'Reading only'}</span>
                  <b className="wrap-anywhere">{target ? setTitle(target) : `No machine chosen`}</b>
                  {progress ? (
                    <span className="ck-progress">
                      <i style={{ width: `${progress.total ? (progress.done / progress.total) * 100 : 0}%` }} />
                    </span>
                  ) : null}
                </span>
                {progress ? (
                  <span className="tnum ck-count">
                    {progress.done}/{progress.total}
                  </span>
                ) : null}
                <ChevronDown className="muted" />
              </button>
            ) : (
              <p className="small muted">Start photo evidence for a {sheet.machine} machine to tick items for it.</p>
            )}

            <label className="ck-search">
              <Search aria-hidden="true" />
              <input
                type="search"
                value={query}
                onChange={(ev) => setQuery(ev.target.value)}
                placeholder={`Search ${sheet.machine}`}
                aria-label={`Search the ${sheet.machine} checklist`}
                enterKeyHint="search"
              />
              {query ? (
                <button className="iconbtn" aria-label="Clear search" onClick={() => setQuery('')}>
                  <X />
                </button>
              ) : null}
            </label>

            {target && progress ? (
              <div className="filters" role="tablist" aria-label="Show">
                {(
                  [
                    ['all', `All ${progress.total}`],
                    ['todo', `To do ${progress.total - progress.done}`],
                    ['done', `Done ${progress.done}`],
                  ] as const
                ).map(([k, label]) => (
                  <button key={k} role="tab" aria-selected={show === k} className={show === k ? 'on' : ''} onClick={() => setShow(k)}>
                    {label}
                  </button>
                ))}
              </div>
            ) : null}

            {sheet.notes.length && !query && show === 'all' ? (
              <div className="small muted stack" style={{ gap: 2 }}>
                {sheet.notes.map((n, i) => (
                  <div key={i} className="wrap-anywhere">
                    {n}
                  </div>
                ))}
              </div>
            ) : null}

            {query || show !== 'all' ? (
              <div className="small muted">
                {found ? `${plural(found, 'item')}` : show === 'todo' && !query ? 'Everything is ticked.' : 'Nothing found.'}
              </div>
            ) : null}

            <Items items={shown} keys={keys} checks={target ? (checks ?? {}) : null} onToggle={toggle} />

            {checklists ? (
              <p className="tiny muted" style={{ textAlign: 'center' }}>
                From {checklists.source} · {fmtDateTime(checklists.savedAt)}
              </p>
            ) : null}
          </>
        )}
      </main>
      <TabBar />

      <Sheet open={picking} onClose={() => setPicking(false)} title="Tick items for">
        <div className="list" role="radiogroup" aria-label="Machine">
          {machines.map((x) => {
            const pr = sheet ? checkProgress(sheet, x.checks) : { done: 0, total: 0 };
            return (
              <button
                key={x.id}
                className="li"
                role="radio"
                aria-checked={target?.id === x.id}
                onClick={() => {
                  set({ e: x.id });
                  setPicking(false);
                }}
              >
                {target?.id === x.id ? <CheckCircle2 style={{ color: 'var(--accent-ink)' }} /> : <span style={{ width: 24 }} />}
                <span className="t">
                  <b>{setTitle(x)}</b>
                  <div className="s tnum">
                    {pr.done} of {pr.total} ticked · {fmtDateTime(x.updatedAt)}
                  </div>
                </span>
                <span />
              </button>
            );
          })}
          <button
            className="li"
            role="radio"
            aria-checked={!target}
            onClick={() => {
              set({ e: 'none' });
              setPicking(false);
            }}
          >
            {!target ? <CheckCircle2 style={{ color: 'var(--accent-ink)' }} /> : <Eye className="muted" />}
            <span className="t">
              <b>Just read</b>
              <div className="s">No ticks.</div>
            </span>
            <span />
          </button>
        </div>
      </Sheet>
    </div>
  );
}

/** Items grouped under their section headings, as written in the sheet; with tick boxes when ticking for a machine. */
function Items({
  items,
  keys,
  checks,
  onToggle,
}: {
  items: ChecklistItem[];
  keys: Map<ChecklistItem, string>;
  /** Ticks of the machine being ticked for, or null to just read. */
  checks: Record<string, string> | null;
  onToggle: (x: ChecklistItem) => void;
}) {
  const groups: { head: ChecklistItem | null; items: ChecklistItem[] }[] = [];
  for (const x of items) {
    if (x.kind === 'section') groups.push({ head: x, items: [] });
    else {
      if (!groups.length) groups.push({ head: null, items: [] });
      groups[groups.length - 1].items.push(x);
    }
  }
  return (
    <>
      {groups.map((g, i) => (
        <section key={i} className="stack" style={{ gap: 8 }}>
          {g.head ? <h2 className="ck-section wrap-anywhere">{g.head.title}</h2> : null}
          {g.items.length ? (
            <div className="list">
              {g.items.map((x, n) => {
                const body = (
                  <>
                    {x.no ? <span className="ck-no tnum">{x.no}</span> : null}
                    <div className="ck-body">
                      <b className="wrap-anywhere">{x.title}</b>
                      {x.details.map((d, k) => (
                        <div key={k} className="small wrap-anywhere">
                          <span className="muted">{d.label}: </span>
                          {d.value}
                        </div>
                      ))}
                    </div>
                  </>
                );
                if (!checks) {
                  return (
                    <div key={n} className="ck-item">
                      {body}
                    </div>
                  );
                }
                const on = !!checks[keys.get(x) ?? ''];
                return (
                  <button key={n} className={`ck-item ck-tick ${on ? 'on' : ''}`} role="checkbox" aria-checked={on} onClick={() => onToggle(x)}>
                    <span className="ck-box" aria-hidden="true">
                      {on ? <Check /> : null}
                    </span>
                    {body}
                  </button>
                );
              })}
            </div>
          ) : null}
        </section>
      ))}
    </>
  );
}
