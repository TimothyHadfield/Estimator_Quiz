// Checks database.rules.json (review fixes, 2026-12-28):
//   - question stats (avgPoints / avgCount / multiplier): players can only change practice questions;
//   - a new board row needs all 5 guesses and points, a score that is their sum, and a day around today:
//     from 14 h before the day starts in UTC (it has begun in UTC+14) to 7 days after it has ended everywhere;
//   - (2026-12-31) a day's score in an account can't be replaced by another one, a practice record is at most 1,000
//     a question, and an old row without answers stays as it is (renames aside);
//   - every write the app makes still works: stats, daily scores (signed in or not, sent late), name changes,
//     late plays, records, guesses, the owner's moves and edits.
//   firebase emulators:start --only database --project demo-estimator
//   node tools/score-rules-check.mjs [rules-file]   (default: database.rules.json; an old copy must fail)
import { readFileSync } from 'node:fs';

const NS = 'demo-estimator-default-rtdb';
const HOST = process.env.RTDB_EMULATOR || 'http://127.0.0.1:9000';
const rulesFile = process.argv[2] || new URL('../database.rules.json', import.meta.url);
const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
const token = claims => `${b64({ alg: 'none', typ: 'JWT' })}.${b64(Object.assign({
    iss: 'https://securetoken.google.com/demo-estimator', aud: 'demo-estimator',
    iat: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + 3600, auth_time: 1,
    firebase: { sign_in_provider: 'custom' } }, claims))}.`;
const OWNER = token({ sub: 'owner1', user_id: 'owner1', email: 'timhadfield7@gmail.com', email_verified: true });
const P1 = token({ sub: 'p1', user_id: 'p1', email: 'p1@example.com', email_verified: false });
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

const rules = JSON.parse(readFileSync(rulesFile, 'utf8').replace(/^\uFEFF/, ''));
let r = await req('PUT', '.settings/rules', rules, 'admin');
if (!r.ok) { console.log('could not load rules', r.status, r.text); process.exit(2); }

const HOUR = 3600000, DAY = 24 * HOUR;
const NOW = Date.now();
const iso = t => new Date(t).toISOString().slice(0, 10);
const day = n => iso(NOW + n * DAY);
const today = day(0);
const five = [572.5, 81.1, 618.7, 969.1, 510.2], G = [28.5, 25000, 20000, 35, 10000000];
const row = (o = {}) => Object.assign({ name: 'Varden', score: 2751.6, pts: five, g: G }, o);
const q = (pool, o = {}) => Object.assign({ text: 'How many bones?', answer: 206, multiplier: 1.2, avgPoints: 0, avgCount: 0, pool }, o);

await req('PUT', '', {
    questions: { 10: q('practice'), 11: q('practice', { avgPoints: 2000, avgCount: 4 }), 12: q('daily'), 13: q('daily', { avgPoints: 2000, avgCount: 4 }),
        14: q('practice'), 15: { text: 'No stats yet?', answer: 5, multiplier: 1, pool: 'practice' } },
    dailyScores: {
        '2026-10-09': { u_p1: { name: 'Old name', score: 2700 }, '-old': { name: 'Varden', score: 2700 }, '-old2': { name: 'Dee', score: 2700 } },
        '2026-10-14': { u_p1: row({ name: 'Old name' }), '-anon': row() },
    },
    dailyLate: { '2026-10-15': { u_p1: row({ name: 'Old name' }) } },
    records: { '-rec1': { category: 'all', date: '2026-10-15T03:53:35.234Z', id: '1792036415234', name: 'Varden', questionsAnswered: 5, score: 704.9 } },
    trueAverage: { totalPoints: 1000, totalAnswers: 2 },
}, 'admin');

// ---- question stats
await yes('a practice answer adds to the stats', 'PATCH', 'questions/10', { avgPoints: 431.2, avgCount: 1, multiplier: 1.2 }, NOBODY);
await yes('first stats of a question without any', 'PATCH', 'questions/15', { avgPoints: 431.2, avgCount: 1, multiplier: 1 }, P1);
await yes('the 5th practice answer adjusts the multiplier', 'PATCH', 'questions/11', { avgPoints: 0, avgCount: 0, multiplier: 1.31 }, P1);
await no('stats on a daily question', 'PATCH', 'questions/12', { avgPoints: 431.2, avgCount: 1, multiplier: 1.2 }, NOBODY);
await no('the multiplier of a daily question', 'PATCH', 'questions/13', { avgPoints: 0, avgCount: 0, multiplier: 1.31 }, P1);
await no('turning a daily question into practice with its stats', 'PATCH', 'questions/13', { pool: 'practice', avgPoints: 0, avgCount: 0, multiplier: 1.31 }, P1);
await yes('owner sets a daily question\'s multiplier', 'PATCH', 'questions/13', { avgPoints: 0, avgCount: 0, multiplier: 3 }, OWNER);
await yes('owner sets a practice question\'s multiplier', 'PATCH', 'questions/14', { avgPoints: 0, avgCount: 0, multiplier: 0.4 }, OWNER);
await yes('owner edits a question', 'PATCH', 'questions/12', { text: 'How many teeth?', answer: 32, kind: 'count', subject: null, pool: 'daily' }, OWNER);
await yes('owner adds a question', 'PUT', 'questions/-new', q('daily', { id: 1, kind: 'count' }), OWNER);

// ---- new board rows: what's in them
await yes('today\'s score, no account', 'PUT', `dailyScores/${today}/-a1`, row(), NOBODY);
await yes('today\'s score, signed in', 'PUT', `dailyScores/${today}/u_p1`, row(), P1);
await no('the same account twice', 'PUT', `dailyScores/${today}/u_p1`, row({ score: 2751.7 }), P1);
await yes('zeros and a 100-point percentage question', 'PUT', `dailyScores/${today}/-a2`, { name: 'Zed Review', score: 112.6, pts: [0, 0, 12.6, 100, 0], g: [0, 1e12, 1e12, 45, 0.5] }, NOBODY);
await yes('a perfect 5,000', 'PUT', `dailyScores/${today}/-a3`, row({ score: 5000, pts: [1000, 1000, 1000, 1000, 1000] }), NOBODY);
await no('a bare score', 'PUT', `dailyScores/${today}/-b1`, { name: 'Cheat', score: 5000 }, NOBODY);
await no('no guesses', 'PUT', `dailyScores/${today}/-b2`, { name: 'Cheat', score: 2751.6, pts: five }, NOBODY);
await no('no points', 'PUT', `dailyScores/${today}/-b3`, { name: 'Cheat', score: 2751.6, g: G }, NOBODY);
await no('a score that isn\'t the sum', 'PUT', `dailyScores/${today}/-b4`, row({ score: 5000 }), NOBODY);
await no('a score below the sum', 'PUT', `dailyScores/${today}/-b5`, row({ score: 100 }), NOBODY);
await no('only 4 answers', 'PUT', `dailyScores/${today}/-b6`, { name: 'Cheat', score: 2241.4, pts: five.slice(0, 4), g: G.slice(0, 4) }, NOBODY);
await no('a question worth more than 1,000', 'PUT', `dailyScores/${today}/-b7`, row({ score: 3000, pts: [3000, 0, 0, 0, 0] }), NOBODY);
await no('someone else\'s account row', 'PUT', `dailyScores/${today}/u_p2`, row(), P1);

// ---- new board rows: which day
const started = n => NOW >= Date.parse(day(n) + 'T00:00:00Z') - 14 * HOUR;   // begun somewhere on Earth
if (started(1)) await yes('tomorrow in UTC, already begun in the far east', 'PUT', `dailyScores/${day(1)}/-d1`, row(), NOBODY);
else await no('tomorrow, not begun anywhere', 'PUT', `dailyScores/${day(1)}/-d1`, row(), NOBODY);
for (const n of [2, 3, 30, 400]) await no(`${n} days ahead`, 'PUT', `dailyScores/${day(n)}/-d2`, row(), NOBODY);
for (const n of [-1, -2, -7]) await yes(`${-n} day${n < -1 ? 's' : ''} ago (finished offline, sent later)`, 'PUT', `dailyScores/${day(n)}/-d3`, row(), NOBODY);
await yes('5 days ago, signed in', 'PUT', `dailyScores/${day(-5)}/u_p1`, row(), P1);
for (const n of [-9, -30, -400]) await no(`${-n} days ago`, 'PUT', `dailyScores/${day(n)}/-d4`, row(), NOBODY);
await no('not a date', 'PUT', 'dailyScores/today/-d5', row(), NOBODY);

// ---- the day's window worked out in the rule, against the calendar, for every date it knows
const text = rules.rules.dailyScores.$date.$id['.write'];
const exprs = [...text.matchAll(/now (?:>=|<=) (\(\(\$date\.beginsWith.*?- 1\)\)) ([-+] \d+)/g)];
check('the rule has a first and a last moment', exprs.length === 2, String(exprs.length));
if (exprs.length === 2) {
    String.prototype.beginsWith = String.prototype.startsWith;
    String.prototype.contains = String.prototype.includes;
    String.prototype.matches = function (re) { return re.test(this); };
    const [from, to] = exprs.map(e => new Function('$date', `return ${e[1]} ${e[2]};`));
    let bad = 0, n = 0;
    for (let t = Date.UTC(2026, 0, 1); t < Date.UTC(2046, 0, 1); t += DAY, n++) if (from(iso(t)) !== t - 14 * HOUR || to(iso(t)) !== t + 8 * DAY + 12 * HOUR) bad++;
    check(`window right for all ${n} dates from 2026 to 2045`, bad === 0, `${bad} wrong`);
}

// ---- rows already there: renames, answers added to old rows
await yes('account renames an old row without answers', 'PUT', 'dailyScores/2026-10-09/u_p1/name', 'New name', P1);
await yes('account renames an old row with answers', 'PUT', 'dailyScores/2026-10-14/u_p1/name', 'New name', P1);
await yes('account renames today\'s row', 'PUT', `dailyScores/${today}/u_p1/name`, 'New name', P1);
await no('renaming someone else\'s row', 'PUT', 'dailyScores/2026-10-14/-anon/name', 'Hacked', P1);
// (until 2026-12-31 a row without answers could be filled in, and its score moved, by anyone)
await no('answers on an old row, signed out', 'PATCH', 'dailyScores/2026-10-09/-old', { g: G, pts: five, score: 2751.6 }, NOBODY);
await no('an old row up by 900 with matching points', 'PATCH', 'dailyScores/2026-10-09/-old2', { g: G, pts: [1000, 1000, 1000, 600, 0], score: 3600 }, NOBODY);
await no('an account changing its old row\'s score', 'PATCH', 'dailyScores/2026-10-09/u_p1', { g: G, pts: five, score: 2751.6 }, P1);
await no('changing a score', 'PATCH', 'dailyScores/2026-10-14/-anon', { score: 5000 }, NOBODY);
await no('a player deleting a row', 'DELETE', 'dailyScores/2026-10-14/-anon', undefined, P1);

// ---- the app's other writes are as before
await yes('a past day played late', 'PUT', 'dailyLate/2026-10-20/-l1', row(), NOBODY);
await yes('renaming a late row', 'PUT', 'dailyLate/2026-10-15/u_p1/name', 'New name', P1);
await yes('a practice record', 'POST', 'records', { category: 'all', date: new Date().toISOString(), id: '1798443123693', name: 'Varden', questionsAnswered: 5, score: 704.9, answers: [{ k: '10', g: 200, p: 990 }] }, NOBODY);
const rec = (o = {}) => Object.assign({ category: 'all', date: new Date().toISOString(), id: '1798443123693', name: 'Varden', questionsAnswered: 5, score: 4200, answers: [{ k: '10', g: 200, p: 990 }] }, o);
await yes('a practice record of 5 questions with 4,200', 'POST', 'records', rec(), NOBODY);
await yes('a perfect practice test', 'POST', 'records', rec({ score: 5000 }), NOBODY);
await yes('a perfect 30-question test', 'POST', 'records', rec({ score: 30000, questionsAnswered: 30 }), NOBODY);
await no('1 question with 30,000', 'POST', 'records', rec({ score: 30000, questionsAnswered: 1 }), NOBODY);
await no('5 questions with 5,000.1', 'POST', 'records', rec({ score: 5000.1 }), NOBODY);
const kept = rec({ uid: 'p1' });   // the app sends the very same row again
await yes('a practice record under its own key, signed in', 'PUT', 'records/-mine', kept, P1);
await yes('... sent again under that key', 'PUT', 'records/-mine', kept, P1);
await yes('... renamed', 'PUT', 'records/-mine/name', 'New name', P1);
await yes('a practice record under its own key, signed out', 'PUT', 'records/-anon', rec(), NOBODY);
await no('... sent again (the row is there; the app reads that as sent)', 'PUT', 'records/-anon', rec(), NOBODY);
const test = { mode: 'estimation', score: 4200, n: 5, category: 'all', date: NOW, answers: [{ k: '10', g: 200, p: 990, a: 206 }] };
await yes('the account copy of a practice test', 'PUT', 'users/p1/tests/-mine', test, P1);
await yes('... sent again under that key', 'PUT', 'users/p1/tests/-mine', test, P1);
await yes('a guess', 'POST', 'guesses/12', { g: 206, t: NOW, p: 1000, a: 206, d: true }, NOBODY);
await yes('feedback', 'POST', 'feedback/12', { k: 'easy', t: NOW, g: 206, p: 1000, a: 206, b: 1.2, d: true }, NOBODY);
await yes('the true average', 'PUT', 'trueAverage', { totalPoints: 1500, totalAnswers: 3 }, NOBODY);
await yes('the account copy of a daily', 'PUT', `users/p1/daily/${today}`, { score: 2751.6, max: 5000, pts: five, guesses: G, maxes: [1000, 1000, 1000, 1000, 1000], late: true }, P1);
// The first score of a day stands in the account too (a second device that was offline)
const copy = (score, o = {}) => Object.assign({ score, max: 5000, pts: five, guesses: G, maxes: [1000, 1000, 1000, 1000, 1000] }, o);
await yes('the account copy of an on-time daily', 'PUT', `users/p1/daily/${day(-1)}`, copy(3000), P1);
await no('another score for that day', 'PUT', `users/p1/daily/${day(-1)}`, copy(4000), P1);
await no('... or only its score', 'PUT', `users/p1/daily/${day(-1)}/score`, 4000, P1);
await yes('the same score again, marked late', 'PUT', `users/p1/daily/${day(-1)}`, copy(3000, { late: true }), P1);
await yes('a past day played late, in the account', 'PUT', 'users/p1/daily/2026-10-20', copy(2751.6, { late: true }), P1);
await yes('an account\'s name', 'PUT', 'users/p1/name', 'New name', P1);
await yes('a new account\'s name and start', 'PATCH', 'users/p1', { name: 'New name', created: NOW }, P1);
await yes('a quiz in progress', 'PUT', `users/p1/dailyPartial/${today}`, { t: NOW, pts: five.slice(0, 2), guesses: G.slice(0, 2), maxes: [1000, 1000] }, P1);
await yes('removing a quiz in progress', 'DELETE', `users/p1/dailyPartial/${today}`, undefined, P1);

// ---- the owner keeps full access
await yes('owner moves old results to an account', 'PATCH', '', {
    'dailyScores/2026-10-14/u_vu1': row({ name: 'vardenh' }), 'dailyScores/2026-10-14/-anon': null,
    'records/-rec1/name': 'vardenh', 'records/-rec1/uid': 'vu1',
    'users/vu1/daily/2026-10-14': { score: 2751.6, max: 5000, pts: five, maxes: [1000, 1000, 1000, 1000, 1000], guesses: G } }, OWNER);
await yes('owner moves an old row without answers', 'PATCH', '', { 'dailyScores/2026-10-10/u_vu1': { name: 'vardenh', score: 3000 } }, OWNER);
await yes('owner swaps a scheduled question', 'PUT', `daily/${day(20)}/q/0`, { k: '12', text: 'How many teeth?', a: 32 }, OWNER);
await yes('owner deletes a row', 'DELETE', `dailyScores/${today}/-a3`, undefined, OWNER);

console.log(fails ? `${fails} of ${total} FAILED` : `all ${total} passed`);
process.exitCode = fails ? 1 : 0;
