/**
 * /api/checklists: the team's machine checklists, shown in the app's Checklist tab for reference.
 *
 * GET  returns the latest published checklists (404 until someone publishes).
 * POST publishes new ones. Anyone past the team code can publish; the previous version is kept.
 *
 * Stored in the same KV namespace as the master list (MASTER). The Excel is read on the
 * publisher's PC; only the checklist text (sections, items and their columns) is sent here.
 */
import type { Context } from './master';

const KEY = 'checklists';
const MAX_BODY = 3_000_000;
const MAX_ITEMS = 30_000;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

const text = (v: unknown, max = 2000): v is string => typeof v === 'string' && v.length <= max;
const name = (v: unknown): v is string => text(v, 200) && v.trim().length > 0;

/** Checks the shape so a bad publish can never leave phones with checklists they cannot show. */
export function validChecklists(v: unknown): boolean {
  if (!Array.isArray(v) || !v.length || v.length > 200) return false;
  let items = 0;
  for (const s of v) {
    if (!s || !name(s.machine) || !Array.isArray(s.notes) || s.notes.length > 50 || !s.notes.every((n: unknown) => text(n))) return false;
    if (!Array.isArray(s.items) || !s.items.length) return false;
    for (const x of s.items) {
      if (!x || (x.kind !== 'section' && x.kind !== 'item') || !text(x.title) || (x.no !== undefined && !text(x.no, 50))) return false;
      if (!Array.isArray(x.details) || x.details.length > 50) return false;
      if (!x.details.every((d: { label?: unknown; value?: unknown }) => d && text(d.label, 200) && text(d.value))) return false;
      if (++items > MAX_ITEMS) return false;
    }
  }
  return true;
}

const notSetUp = () => json({ error: 'not_set_up', missing: ['MASTER'] }, 503);

export async function getChecklists({ env }: Context): Promise<Response> {
  if (!env.MASTER) return notSetUp();
  const stored = await env.MASTER.get(KEY);
  return stored ? new Response(stored, { headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } }) : json({ error: 'none' }, 404);
}

export async function postChecklists({ request, env }: Context): Promise<Response> {
  if (!env.MASTER) return notSetUp();
  const body = await request.text();
  if (body.length > MAX_BODY) return json({ error: 'too_large' }, 413);
  let data: { sheets?: unknown; source?: unknown; publishedBy?: unknown };
  try {
    data = JSON.parse(body);
  } catch {
    return json({ error: 'bad_request' }, 400);
  }
  if (!validChecklists(data.sheets)) return json({ error: 'bad_request' }, 400);
  const book = {
    version: crypto.randomUUID(),
    publishedAt: new Date().toISOString(),
    publishedBy: typeof data.publishedBy === 'string' ? data.publishedBy.slice(0, 80) : '',
    source: typeof data.source === 'string' ? data.source.slice(0, 200) : '',
    sheets: data.sheets,
  };
  const previous = await env.MASTER.get(KEY);
  if (previous) await env.MASTER.put(`${KEY}:previous`, previous);
  await env.MASTER.put(KEY, JSON.stringify(book));
  return json({ version: book.version, publishedAt: book.publishedAt });
}
