// Checks the "Remember these?" rules (2026-12-29): users/<uid>/remember = {q: {<question key>: {t, s, g, a}},
// late: {<date>: time}} and the answer (a) now kept with an account's practice answers. Owner-only, only those
// fields, and nothing it didn't allow before.
//   firebase emulators:start --only database --project demo-estimator
//   node tools/remember-rules-check.mjs [rules-file]   (default: database.rules.json; an old copy must fail)
import { readFileSync } from 'node:fs';

const NS = 'demo-estimator-default-rtdb';
const HOST = process.env.RTDB_EMULATOR || 'http://127.0.0.1:9000';
const rulesFile = process.argv[2] || new URL('../database.rules.json', import.meta.url);
const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
const token = claims => `${b64({ alg: 'none', typ: 'JWT' })}.${b64(Object.assign({
    iss: 'https://securetoken.google.com/demo-estimator', aud: 'demo-estimator',
    iat: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + 3600, auth_time: 1,
    firebase: { sign_in_provider: 'custom' } }, claims))}.`;
const P1 = token({ sub: 'p1', user_id: 'p1', email: 'p1@example.com', email_verified: false });
const P2 = token({ sub: 'p2', user_id: 'p2', email: 'p2@example.com', email_verified: false });
const NOBODY = '';

async function req(method, path, body, auth) {
    const url = `${HOST}/${path}.json?ns=${NS}` + (auth === 'admin' || !auth ? '' : `&auth=${auth}`);
    const headers = { 'Content-Type': 'application/json' };
    if (auth === 'admin') headers.Authorization = 'Bearer owner';
    const r = await fetch(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    return { ok: r.ok, status: r.status, text: await r.text() };
}
let fails = 0, total = 0;
const check = (name, cond, extra = '') => { total++; console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' · ' + extra : ''}`); if (!cond) fails++; };
const yes = async (name, ...a) => { const r = await req(...a); check('allowed: ' + name, r.ok, r.ok ? '' : `${r.status} ${r.text}`); };
const no = async (name, ...a) => { const r = await req(...a); check('refused: ' + name, r.status === 401, String(r.status)); };

const r = await req('PUT', '.settings/rules', JSON.parse(readFileSync(rulesFile, 'utf8').replace(/^\uFEFF/, '')), 'admin');
if (!r.ok) { console.log('could not load rules', r.status, r.text); process.exit(2); }
await req('PUT', '', { users: { p1: { name: 'Varden', created: 1 }, p2: { name: 'Kim', created: 1 } } }, 'admin');

const NOW = Date.now();
const row = (o = {}) => Object.assign({ t: NOW, s: 1, g: 9500, a: 10000 }, o);
const one = 'users/p1/remember/q/123';

await yes('an answer', 'PUT', one, row(), P1);
await yes('a push-id key, a miss, a decimal guess', 'PUT', 'users/p1/remember/q/-OaBc_12', row({ s: 0, g: 0.25 }), P1);
await yes('several answers and a late day in one update', 'PATCH', 'users/p1/remember', { 'q/5': row(), 'q/6': row({ s: 3, g: -4 }), 'late/2026-12-16': NOW }, P1);
await yes('answering again', 'PUT', one, row({ s: 2 }), P1);
await yes('the player reads it', 'GET', 'users/p1/remember', undefined, P1);
await no('another account reads it', 'GET', 'users/p1/remember', undefined, P2);
await no('signed out reads it', 'GET', 'users/p1/remember', undefined, NOBODY);
await no('another account writes it', 'PUT', one, row(), P2);
await no('signed out writes it', 'PUT', one, row(), NOBODY);
await no('a missing field', 'PUT', one, { t: NOW, s: 1, g: 9500 }, P1);
await no('an extra field', 'PUT', one, row({ x: 1 }), P1);
await no('text as a guess', 'PUT', one, row({ g: 'lots' }), P1);
await no('a huge guess', 'PUT', one, row({ g: 1e15 }), P1);
await no('a step above 3', 'PUT', one, row({ s: 4 }), P1);
await no('a time in the future', 'PUT', one, row({ t: NOW + 3 * 86400000 }), P1);
await no('a key that is too long', 'PUT', 'users/p1/remember/q/' + 'a'.repeat(41), row(), P1);
await no('a late day that is no date', 'PUT', 'users/p1/remember/late/today', NOW, P1);
await no('anything else in the node', 'PUT', 'users/p1/remember/other', 1, P1);

const test = answers => ({ mode: 'estimation', score: 704.9, n: 1, category: 'all', date: NOW, answers });
await yes('a practice test with the answer kept', 'POST', 'users/p1/tests', test([{ k: '10', g: 200, p: 990, a: 206 }]), P1);
await yes('... and without (an old copy of the page)', 'POST', 'users/p1/tests', test([{ k: '10', g: 200, p: 990 }]), P1);
await no('... with text as the answer', 'POST', 'users/p1/tests', test([{ k: '10', g: 200, p: 990, a: 'x' }]), P1);
await no('the public practice records don\'t take it', 'POST', 'records', { category: 'all', date: new Date().toISOString(), id: '1798443123693', name: 'Varden', questionsAnswered: 5, score: 704.9, answers: [{ k: '10', g: 200, p: 990, a: 206 }] }, NOBODY);

console.log(fails ? `${fails} of ${total} FAILED` : `all ${total} passed`);
process.exitCode = fails ? 1 : 0;
