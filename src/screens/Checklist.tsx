import { ClipboardList, Search, X } from 'lucide-react';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { TabBar } from '../components/TabBar';
import { AppBar, Empty } from '../components/ui';
import { itemCount, searchChecklist, type ChecklistItem } from '../core/checklist';
import { fmtDateTime, plural } from '../core/format';
import { useApp } from '../data/store';

const REMEMBER = 'gqc.checklist.machine';
const remembered = () => {
  try {
    return localStorage.getItem(REMEMBER) ?? '';
  } catch {
    return '';
  }
};

/** The machine checklists from Settings, to look items up while working. Read only. */
export function ChecklistScreen() {
  const { checklists, evidence } = useApp();
  const [params, setParams] = useSearchParams();
  const [query, setQuery] = useState('');
  const sheets = checklists?.sheets ?? [];
  const find = (name: string | null | undefined) => (name ? sheets.find((s) => s.machine.toLowerCase() === name.toLowerCase()) : undefined);
  // The machine asked for, else the last one looked at, else the type of the machine worked on last.
  const latest = [...evidence].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
  const sheet = find(params.get('m')) ?? find(remembered()) ?? find(latest?.machine) ?? sheets[0];

  const choose = (machine: string) => {
    try {
      localStorage.setItem(REMEMBER, machine);
    } catch {
      /* private mode: just not remembered */
    }
    setParams({ m: machine }, { replace: true });
    window.scrollTo(0, 0);
  };

  const shown = sheet ? searchChecklist(sheet, query) : [];
  const found = shown.filter((x) => x.kind === 'item').length;

  return (
    <div className="shell">
      <AppBar title="Checklist" sub={sheet ? `${sheet.machine} · ${plural(itemCount(sheet), 'item')}` : undefined} back={false} />
      <main className="content">
        {!sheet ? (
          <Empty icon={<ClipboardList />} title="No checklist yet">
            <p className="small">Upload the checklist Excel in Settings: one sheet per machine.</p>
            <Link className="btn btn-primary" to="/settings">
              Open Settings
            </Link>
          </Empty>
        ) : (
          <>
            {sheets.length > 1 ? (
              <div className="filters" role="tablist" aria-label="Machine">
                {sheets.map((s) => (
                  <button key={s.machine} role="tab" aria-selected={s === sheet} className={s === sheet ? 'on' : ''} onClick={() => choose(s.machine)}>
                    {s.machine}
                  </button>
                ))}
              </div>
            ) : null}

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

            {sheet.notes.length && !query ? (
              <div className="small muted stack" style={{ gap: 2 }}>
                {sheet.notes.map((n, i) => (
                  <div key={i} className="wrap-anywhere">
                    {n}
                  </div>
                ))}
              </div>
            ) : null}

            {query ? <div className="small muted">{found ? plural(found, 'item') + ' found' : 'Nothing found.'}</div> : null}

            <Items items={shown} />

            {checklists ? (
              <p className="tiny muted" style={{ textAlign: 'center' }}>
                From {checklists.source} · {fmtDateTime(checklists.savedAt)}
              </p>
            ) : null}
          </>
        )}
      </main>
      <TabBar />
    </div>
  );
}

/** Items grouped under their section headings, as written in the sheet. */
function Items({ items }: { items: ChecklistItem[] }) {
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
              {g.items.map((x, n) => (
                <div key={n} className="ck-item">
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
                </div>
              ))}
            </div>
          ) : null}
        </section>
      ))}
    </>
  );
}
