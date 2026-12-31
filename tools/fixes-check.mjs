// The fixes from the 2026-12-31 code review, each tested on the app's own script in Node (tools/page-sandbox.mjs):
// no browser, no internet, nothing reaches the live database.
//   node tools/fixes-check.mjs [--app <index.html>]    an old copy must fail
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FakeDb, openPage, tick } from './page-sandbox.mjs';

const argv = process.argv.slice(2);
const opt = (n, d) => { const i = argv.indexOf('--' + n); return i >= 0 ? argv[i + 1] : d; };
const APP = resolve(opt('app', join(dirname(fileURLToPath(import.meta.url)), '..', 'Estimator_Quiz', 'index.html')));
let total = 0, failed = 0;
const check = (name, ok, detail = '') => { total++; if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail !== '' ? '  (' + detail + ')' : ''}`); };
const part = async (name, fn) => { try { await fn(); } catch (e) { check(name + ' ran', false, String(e.stack || e).split('\n').slice(0, 3).join(' | ')); } };

// ---- Data in the live shapes: 12 practice questions, 10 daily ones, a schedule
const TODAY = '2026-12-31';
const Q = {};
for (let i = 1; i <= 12; i++) Q[100 + i] = { id: 1000 + i, text: `How many practice things are in box ${i}?`, title: `Box ${i}`, answer: 100 * i, multiplier: 1.2, avgPoints: 0, avgCount: 0, pool: 'practice', kind: 'count', subject: 'everyday', source: 'x' };
for (let i = 1; i <= 10; i++) Q[200 + i] = { id: 2000 + i, text: `How many daily things are in box ${i}?`, title: `Daily ${i}`, answer: 50 * i, multiplier: 1.1, avgPoints: 0, avgCount: 0, pool: 'daily', kind: 'count', subject: 'nature', source: 'x' };
const day = from => ({ q: [0, 1, 2, 3, 4].map(i => ({ key: String(200 + from + i), text: Q[200 + from + i].text, answer: Q[200 + from + i].answer })) });
const DATA = () => ({ questions: Q, daily: { [TODAY]: day(1), '2026-12-30': day(6) }, scoring: { v: 1 }, trueAverage: { totalPoints: 1000, totalAnswers: 2 } });
const five = v => [v, v, v, v, v];
const row = (name, each) => ({ name, score: each * 5, pts: five(each), g: five(10) });
const mine = (id, each, more = {}) => Object.assign({ done: true, name: 'Ann', id, score: each * 5, max: 5000, pts: five(each), guesses: five(10), maxes: five(1000) }, more);
const record = (name, score, n = 5, more = {}) => Object.assign({ id: '1798443123693', name, score, questionsAnswered: n, category: 'all', date: '2026-12-20T03:53:35.234Z', answers: [{ k: '101', g: 90, p: 900 }] }, more);
const base = { estimatorQuizTestDate: TODAY, estimatorQuizScoringSeen: '1', estimatorQuizAnswersBackfilled: '1' };
const open = (db, local = {}, more = {}) => openPage(Object.assign({ app: APP, db, local: Object.assign({}, base, local) }, more));
const ann = { uid: 'ann1', email: 'ann@example.com', displayName: 'Ann' };
const stored = (page, key) => JSON.parse(page.storage.get(key) || 'null');

// Play a whole practice test (length 5), answering every question
const playPractice = page => page.run(`(() => { selectedTestLength = 5; document.getElementById('player-name').value = 'Ann'; startTest();
    for (let i = 0; i < 5; i++) { document.getElementById('test-answer').value = String(testState.shuffledQuestions[i].answer); submitAnswer(); nextQuestion(); } })()`);
const playDaily = async page => {
    page.run(`runDaily(dailyToday(), 'Ann')`);
    for (let i = 0; i < 100 && !page.run('testState.isActive'); i++) await tick(5);
    page.run(`(() => { for (let i = 0; i < 5; i++) { document.getElementById('test-answer').value = String(testState.shuffledQuestions[i].answer); submitAnswer(); if (i < 4) nextQuestion(); } })()`);
};

// ---- 1. Past quizzes: a played day keeps its short label into the new year
await part('labels', async () => {
    const labels = async today => {
        const page = await open(new FakeDb(DATA()), { estimatorQuizTestDate: today });
        page.run('openDailyArchive()');
        const out = Object.fromEntries([...page.html('daily-archive-list').matchAll(/data-date="([^"]+)".*?archive-date">([^<]+)</g)].map(m => [m[1], m[2]]));
        page.close();
        return out;
    };
    const now = await labels('2026-12-31');
    check('1: on Dec 31, "Dec. 30" and "Oct. 9"', now['2026-12-30'] === 'Dec. 30' && now['2026-10-09'] === 'Oct. 9', now['2026-12-30']);
    const jan = await labels('2027-01-01');
    check('1: on Jan 1 still "Dec. 30"', jan['2026-12-30'] === 'Dec. 30', jan['2026-12-30']);
    check('1: ... and every other day so far has no year', Object.values(jan).every(l => !/\d{4}/.test(l)), Object.values(jan).slice(-1)[0]);
    const nov = await labels('2027-11-01');
    check('1: a day over 11 months old says its year', nov['2026-11-01'] === 'Nov. 1, 2026' && nov['2026-10-09'] === 'Oct. 9, 2026', nov['2026-11-01']);
    check('1: no two days share a label', new Set(Object.values(nov)).size === Object.values(nov).length);
});

console.log(`\n${total - failed} of ${total} passed`);
process.exit(failed ? 1 : 0);
