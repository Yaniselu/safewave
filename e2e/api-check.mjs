// API + authorization checks against a running server (default http://localhost:8080). Exits non-zero on failure.
const B = process.env.BASE_URL ?? 'http://localhost:8080';
let failed = 0;
const check = (name, ok, extra = '') => { console.log(`${ok ? '✔' : '✘'} ${name}${extra ? ' — ' + extra : ''}`); if (!ok) failed++; };

async function session(client, account) {
  const r = await fetch(`${B}/api/auth/demo-login`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-SafeWave-Client': client }, body: JSON.stringify({ account }) });
  if (!r.ok) throw new Error(`demo login ${account}: ${r.status}`);
  const j = await r.json();
  const h = { 'X-SafeWave-Client': client, Authorization: `Bearer ${j.accessToken}` };
  const call = (method, path, body) => fetch(B + path, { method, headers: body instanceof FormData ? h : { ...h, 'Content-Type': 'application/json' }, body: body instanceof FormData ? body : body ? JSON.stringify(body) : undefined });
  return { user: j.user, get: (p) => call('GET', p), post: (p, b) => call('POST', p, b ?? {}), raw: h };
}

const p = await session('mobile', 'participant');
const m = await session('control', 'manager');
const s = await session('control', 'staff');
const fid = (await (await p.get('/api/festivals')).json())[0].id;
const map = await (await p.get(`/api/festivals/${fid}/map`)).json();
const main = map.zones.find((z) => z.code === 'MAIN_STAGE').id;
check('map bundle', map.zones.length > 0 && map.venues.length > 0, `${map.zones.length} zones, ${map.venues.length} venues`);

check('demo reset (manager)', (await m.post(`/api/ops/festivals/${fid}/demo/reset`)).status === 204);
const fd = new FormData();
fd.set('category', 'CROWDED_AREA'); fd.set('description', 'Huge crowd at the main stage, people pushing near the barrier'); fd.set('zoneId', main);
const created = await p.post(`/api/festivals/${fid}/reports`, fd);
check('participant creates report', created.status === 201);
const rid = (await created.json()).id;
await new Promise((r) => setTimeout(r, 3000));

const detail = await (await m.get(`/api/ops/reports/${rid}`)).json();
check('AI analysed the report', detail.report.ai.status === 'DONE' || detail.report.ai.status === 'FALLBACK', `${detail.report.ai.category} / ${detail.report.ai.priority} (${detail.report.ai.provider})`);
const insights = await (await m.get(`/api/ops/festivals/${fid}/ai/insights`)).json();
check('attention insight raised', insights.some((i) => i.kind === 'ATTENTION' && i.zoneId === main));

const teams = await (await m.get(`/api/ops/festivals/${fid}/teams`)).json();
const member = teams.flatMap((t) => t.members).find((x) => x.status === 'AVAILABLE' && !x.you);
check('assign staff', (await m.post(`/api/ops/reports/${rid}/assign`, { memberId: member.id })).ok);
check('public update', (await m.post(`/api/ops/reports/${rid}/updates`, { message: 'Stewards are on their way.' })).ok);
const notes = await (await p.get('/api/notifications')).json();
check('participant notified', notes.some((n) => n.refId === rid), `${notes.filter((n) => n.refId === rid).length} notifications`);

for (const [name, path, body] of [
  ['overview', `/api/ops/festivals/${fid}/overview`], ['analytics', `/api/ops/festivals/${fid}/analytics?hours=6`],
  ['forecast', `/api/ops/festivals/${fid}/crowd/forecast`], ['briefing', `/api/ops/festivals/${fid}/ai/briefing`],
]) check(name, (await m.get(path, body)).ok);
check('assistant', (await m.post(`/api/ops/festivals/${fid}/ai/assistant`, { question: 'Which zone needs attention?' })).ok);

// Authorization boundaries
// Velo AI (participant assistant): grounded answer with a route action; emergencies always lead with 112.
const velo = async (text) => (await p.post(`/api/festivals/${fid}/velo/chat`, { messages: [{ role: 'user', text }] }));
const v1 = await (await velo('Take me to the Food Corner')).json();
check('Velo AI routes to a place', v1.actions?.some((x) => x.type === 'NAVIGATE' && x.targetId), `${v1.engine}: ${v1.reply?.slice(0, 60)}`);
const v2 = await (await velo('My friend collapsed and is not breathing')).json();
check('Velo AI emergency → 112 first', v2.emergency && v2.reply.includes('112') && v2.actions.some((x) => x.type === 'CALL'));
check('Velo AI rejects bad input (400)', (await p.post(`/api/festivals/${fid}/velo/chat`, { messages: [] })).status === 400);
check('Velo AI needs sign-in (401)', (await fetch(`${B}/api/festivals/${fid}/velo/chat`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"messages":[{"role":"user","text":"hi"}]}' })).status === 401);
check('participant → ops is 403', (await p.get(`/api/ops/festivals/${fid}/overview`)).status === 403);
check('no token is 401', (await fetch(`${B}/api/me`)).status === 401);
check('staff cannot publish alerts (403)', (await s.post(`/api/ops/festivals/${fid}/alerts`, { title: 'x', message: 'xxxxx', priority: 'INFO', zoneId: null, expiresInMinutes: 30, aiAssisted: false })).status === 403);
check('staff cannot reset demo (403)', (await s.post(`/api/ops/festivals/${fid}/demo/reset`)).status === 403);
const ctlAsParticipant = await fetch(`${B}/api/auth/demo-login`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-SafeWave-Client': 'control' }, body: JSON.stringify({ account: 'participant' }) });
check('participant refused by control app', ctlAsParticipant.status === 403);
check('forged token rejected', (await fetch(`${B}/api/me`, { headers: { Authorization: 'Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ4In0.invalid' } })).status === 401);
check('unknown API path is 404', (await m.get('/api/does-not-exist')).status === 404);
const headers = (await fetch(`${B}/`)).headers;
check('CSP header present', (headers.get('content-security-policy') ?? '').includes("script-src 'self'"));
// On plain http (local / iOS simulator) WebKit would upgrade every asset to https and show a blank page.
check('no https upgrade over plain http', !B.startsWith('http:') || !(headers.get('content-security-policy') ?? '').includes('upgrade-insecure-requests'));
check('clickjacking protection', headers.get('x-frame-options') === 'DENY');

// Role-scoped Control: a medic only sees medical work; management sees everything.
const sScope = await (await s.get(`/api/ops/festivals/${fid}/scope`)).json();
const mScope = await (await m.get(`/api/ops/festivals/${fid}/scope`)).json();
check('medic scope is Medical only', !sScope.full && sScope.teams.join() === 'MEDICAL' && sScope.topics.every((t) => t.endsWith('.ops.MEDICAL')), sScope.teams.join());
check('manager scope is full', mScope.full && mScope.topics.length === 1);
const medList = await (await s.get(`/api/ops/festivals/${fid}/reports?hours=72`)).json();
check('medic sees only medical reports', medList.length > 0 && medList.every((r) => r.category === 'MEDICAL' || r.ai?.category === 'MEDICAL' || !!r.assignee), `${medList.length} reports`);
const allList = await (await m.get(`/api/ops/festivals/${fid}/reports?hours=72`)).json();
check('manager sees more than the medic', allList.length > medList.length, `${allList.length} vs ${medList.length}`);
const lostItem = allList.find((r) => r.category === 'LOST_ITEM' && r.ai?.category !== 'MEDICAL' && !r.assignee);
if (lostItem) check('medic cannot open a lost-item report (404)', (await s.get(`/api/ops/reports/${lostItem.id}`)).status === 404);
const medHelp = await (await s.get(`/api/ops/festivals/${fid}/help`)).json();
check('medic sees only medical help requests', medHelp.every((h) => h.requestedTeam === 'MEDICAL' || h.assignedTeam === 'Medical' || h.assignee), `${medHelp.length} requests`);
check('medic: lost & found refused (403)', (await s.get(`/api/ops/festivals/${fid}/lost-found`)).status === 403);
check('medic: feedback refused (403)', (await s.get(`/api/ops/festivals/${fid}/feedback`)).status === 403);
check('medic: AI assistant refused (403)', (await s.post(`/api/ops/festivals/${fid}/ai/assistant`, { question: 'status?' })).status === 403);
check('medic: festival review refused (403)', (await s.get(`/api/ops/festivals/${fid}/debrief`)).status === 403);
const sAn = await (await s.get(`/api/ops/festivals/${fid}/analytics?hours=6`)).json();
check('medic analytics hide organiser & AI stats', sAn.organizer === null && sAn.ai === null && sAn.teams.every((t) => t.kind === 'MEDICAL'));
check('participant: festival review refused (403)', (await p.get(`/api/ops/festivals/${fid}/debrief`)).status === 403);

// End-of-festival AI review (management).
const gen = await (await m.post(`/api/ops/festivals/${fid}/debrief`)).json();
check('review generation starts', gen.state === 'GENERATING' || gen.state === 'READY', gen.state);
let rv = gen;
for (let i = 0; i < 90 && rv.state === 'GENERATING'; i++) { await new Promise((r) => setTimeout(r, 2000)); rv = await (await m.get(`/api/ops/festivals/${fid}/debrief`)).json(); }
check('review ready with recommendations', rv.state === 'READY' && rv.debrief?.recommendations?.length > 0,
  `${rv.provider}: ${rv.debrief?.recommendations?.length} recs, ${rv.data?.reports?.total} reports, ${rv.data?.lostFound?.lost} lost items`);

console.log(failed ? `\n${failed} check(s) failed` : '\nAll checks passed');
process.exit(failed ? 1 : 0);
