// Teste e2e do canal IFB (host + aparelho) contra um servidor já rodando.
//   PORT=3100 node server/index.js
//   BASE=http://127.0.0.1:3100 node test/ifb-e2e.mjs
import WebSocket from 'ws';

const BASE = process.env.BASE || 'http://127.0.0.1:3100';
const wsBase = BASE.replace(/^http/, 'ws');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const check = (name, ok, extra = '') => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}${extra ? ' ' + extra : ''}`); if (!ok) fails++; };
const api = async (path, opts = {}) => {
  const res = await fetch(BASE + path, { headers: { 'content-type': 'application/json' }, ...opts });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
  return body;
};
const open = (url) => new Promise((resolve, reject) => {
  const ws = new WebSocket(url);
  ws.once('open', () => resolve(ws));
  ws.once('error', reject);
});
const closeCode = (url) => new Promise((resolve) => {
  const ws = new WebSocket(url);
  ws.on('close', (code) => resolve(code));
  ws.on('error', () => {});
});

const studio = await api('/api/studios', { method: 'POST', body: JSON.stringify({ name: 'IFB E2E' }) });
const src = await api('/api/ingest/sources', { method: 'POST', body: JSON.stringify({ name: 'Cam IFB', studioId: studio.id }) });
const { key } = await api(`/api/ifb/key/${studio.id}`);
check('fonte vinculada ao estúdio', src.studioId === studio.id);
check('ifbKey gerada', /^[0-9a-f]{16}$/.test(key));

const host = await open(`${wsBase}/ifb-host?studio=${studio.id}&cam=${src.key}`);
const hostMsgs = [];
host.on('message', (d, bin) => { if (!bin) hostMsgs.push(JSON.parse(d.toString())); });
host.send(JSON.stringify({ type: 'host-hello', studio: studio.id, cam: src.key }));
await sleep(250);
check('host recebe listeners', hostMsgs.some((m) => m.type === 'listeners'));

const dev = await open(`${wsBase}/ifb?studio=${studio.id}&cam=${src.key}&k=${key}`);
let hello = null;
let bytes = 0;
dev.on('message', (d, bin) => { if (bin) bytes += d.length; else { try { hello = JSON.parse(d.toString()); } catch {} } });
await sleep(250);
check('aparelho recebe hello', hello?.type === 'hello' && hello?.audio?.rate === 16000 && hello?.audio?.blockMs === 20);
host.send(Buffer.alloc(640, 0));
await sleep(250);
check('host→aparelho PCM 640 B', bytes === 640, `(${bytes})`);

const profile = await api(`/i/${src.key}?k=${key}`);
check('perfil curto devolve publish+IFB', !!profile.publish?.rtmp && !!profile.ifb?.ws && profile.studio?.id === studio.id);
const badProfile = await fetch(`${BASE}/i/${src.key}?k=0000000000000000`);
check('perfil com chave errada 401', badProfile.status === 401, `(${badProfile.status})`);

const bad = await closeCode(`${wsBase}/ifb?studio=${studio.id}&cam=${src.key}&k=0000000000000000`);
check('chave inválida fecha 4005', bad === 4005, `(${bad})`);
const unbound = await api('/api/ingest/sources', { method: 'POST', body: JSON.stringify({ name: 'Sem estúdio' }) });
const unboundCode = await closeCode(`${wsBase}/ifb?studio=${studio.id}&cam=${unbound.key}&k=${key}`);
check('fonte sem estúdio fecha 4004', unboundCode === 4004, `(${unboundCode})`);

dev.close(); host.close();
await api(`/api/ingest/sources/${src.key}`, { method: 'DELETE' });
await api(`/api/ingest/sources/${unbound.key}`, { method: 'DELETE' });
await api(`/api/studios/${studio.id}`, { method: 'DELETE' });
console.log(fails ? `\n${fails} falha(s)` : '\nTudo OK');
process.exit(fails ? 1 : 0);
