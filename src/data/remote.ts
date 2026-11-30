import type { Checklist } from '../core/checklist';
import type { TeamMaster } from '../core/types';
import type { ParsedList } from '../core/masterList';

const MASTER = '/api/master';
const CHECKLISTS = '/api/checklists';

/** The team's checklists as published from a PC. */
export interface TeamChecklists {
  version: string;
  publishedAt: string;
  publishedBy: string;
  source: string;
  sheets: Checklist[];
}

/**
 * The latest version at `url`, or null when there is none, the phone is offline, or publishing is
 * not set up. 'locked' means this phone has to enter the team code (again) before it gets updates.
 */
async function fetchLatest<T extends { version: string }>(url: string, ok: (v: T) => boolean): Promise<T | null | 'locked'> {
  try {
    const r = await fetch(url, { cache: 'no-store', headers: { accept: 'application/json' } });
    if (r.status === 401) return 'locked';
    if (!r.ok || !r.headers.get('content-type')?.includes('application/json')) return null;
    const m = (await r.json()) as T;
    return m && typeof m.version === 'string' && ok(m) ? m : null;
  } catch {
    return null;
  }
}

export const fetchTeamMaster = () => fetchLatest<TeamMaster>(MASTER, (m) => Array.isArray(m.lists));
export const fetchTeamChecklists = () => fetchLatest<TeamChecklists>(CHECKLISTS, (m) => Array.isArray(m.sheets));

export type PublishError = 'locked' | 'not_set_up' | 'no_server' | 'offline' | 'failed';
type Published = { ok: true } | { ok: false; error: PublishError; missing?: string[] };

export const publishTeamMaster = (lists: ParsedList[], source: string, publishedBy: string) =>
  publish(MASTER, { lists: lists.map(({ machine, folders }) => ({ machine, folders })), source, publishedBy });

export const publishTeamChecklists = (sheets: Checklist[], source: string, publishedBy: string) => publish(CHECKLISTS, { sheets, source, publishedBy });

async function publish(url: string, payload: unknown): Promise<Published> {
  let r: Response;
  try {
    r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) });
  } catch {
    return { ok: false, error: 'offline' };
  }
  if (r.ok) return { ok: true };
  const body = r.headers.get('content-type')?.includes('application/json') ? await r.json().catch(() => null) : null;
  // The Worker script always answers with JSON. Anything else means only the app's files are being served.
  if (!body) return { ok: false, error: 'no_server' };
  if (r.status === 401) return { ok: false, error: 'locked' };
  if (r.status === 503) return { ok: false, error: 'not_set_up', missing: Array.isArray(body.missing) ? body.missing : [] };
  return { ok: false, error: 'failed' };
}
