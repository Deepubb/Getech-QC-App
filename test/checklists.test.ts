import { describe, expect, it } from 'vitest';
import { getChecklists, postChecklists, validChecklists } from '../worker/checklists';
import type { Env } from '../worker/master';

const kv = () => {
  const m = new Map<string, string>();
  return { get: async (k: string) => m.get(k) ?? null, put: async (k: string, v: string) => void m.set(k, v), m };
};
const SHEETS = [
  {
    machine: 'SSDLV',
    notes: ['SSDLV Buyoff Checklist'],
    items: [
      { kind: 'section', title: '1. Mechanical', details: [] },
      { kind: 'item', no: '1.1', title: 'Machine levelling', details: [{ label: 'Criteria', value: 'Within 0.05 mm/m' }] },
    ],
  },
];
const post = (env: Env, body: unknown) => postChecklists({ env, request: new Request('https://x/api/checklists', { method: 'POST', body: JSON.stringify(body) }) });
const get = (env: Env) => getChecklists({ env, request: new Request('https://x/api/checklists') });

describe('/api/checklists', () => {
  it('names the storage when Cloudflare has not set it up', async () => {
    expect((await get({})).status).toBe(503);
    expect(await (await post({}, { sheets: SHEETS })).json()).toEqual({ error: 'not_set_up', missing: ['MASTER'] });
  });
  it('has nothing until someone publishes, then serves it to every phone', async () => {
    const env = { MASTER: kv() };
    expect((await get(env)).status).toBe(404);
    const r = await post(env, { sheets: SHEETS, source: 'QC_Checklists.xlsx', publishedBy: 'Deepak' });
    expect(r.status).toBe(200);
    const { version } = await r.json();
    expect(await (await get(env)).json()).toMatchObject({ version, source: 'QC_Checklists.xlsx', publishedBy: 'Deepak', sheets: SHEETS });
  });
  it('keeps the previous checklists one step back, apart from the master list', async () => {
    const store = kv();
    await post({ MASTER: store }, { sheets: SHEETS });
    const first = store.m.get('checklists');
    await post({ MASTER: store }, { sheets: SHEETS });
    expect(store.m.get('checklists:previous')).toBe(first);
    expect(store.m.has('master')).toBe(false);
  });
  it('refuses checklists phones could not show', async () => {
    expect(validChecklists(SHEETS)).toBe(true);
    expect(validChecklists([])).toBe(false);
    expect(validChecklists([{ ...SHEETS[0], items: [] }])).toBe(false);
    expect(validChecklists([{ ...SHEETS[0], items: [{ kind: 'other', title: 'x', details: [] }] }])).toBe(false);
    expect(validChecklists([{ ...SHEETS[0], machine: '' }])).toBe(false);
    expect((await post({ MASTER: kv() }, { sheets: 'nope' })).status).toBe(400);
    const r = await postChecklists({ env: { MASTER: kv() }, request: new Request('https://x', { method: 'POST', body: '{' }) });
    expect(r.status).toBe(400);
  });
});
