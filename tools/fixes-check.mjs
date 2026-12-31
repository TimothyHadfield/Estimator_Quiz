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

// ---- 2. The account already has this day (finished on another device while this one was offline)
await part('second device', async () => {
    const db = new FakeDb(Object.assign(DATA(), { users: { ann1: { name: 'Ann', scoringSeen: 1 } } }));
    db.refuse = (path, v, old) => /^users\/[^/]+\/daily\//.test(path) && old !== null && v.score !== old.score;   // the new rule
    const page = await open(db, {}, { user: ann });
    db.online = false;
    await playDaily(page);
    const first = { score: 1500, max: 5000, pts: five(300), guesses: five(10), maxes: five(1000) };
    db.server.users.ann1.daily = { [TODAY]: first };
    db.server.dailyScores = { [TODAY]: { u_ann1: row('Ann', 300) } };
    db.goOnline();
    await tick(80);
    check('2: the first score stays in the account', db.get(`users/ann1/daily/${TODAY}/score`) === 1500, db.get(`users/ann1/daily/${TODAY}/score`));
    check('2: this device takes the account\'s score', page.run('dailyLocal[dailyToday()].score') === 1500, page.run('dailyLocal[dailyToday()].score'));
    check('2: and shows no error', page.message() === '', page.message());
    page.close();
});

// ---- 3. A practice test finished offline
await part('offline practice', async () => {
    for (const user of [null, ann]) {
        const who = user ? 'signed in' : 'signed out';
        const db = new FakeDb(Object.assign(DATA(), user ? { users: { ann1: { name: 'Ann', scoringSeen: 1 } } } : {}));
        const page = await open(db, {}, { user });
        db.online = false;
        playPractice(page);
        await tick(30);
        page.close();
        db.online = true;
        const again = await open(db, {}, { user, storage: page.storage });
        await tick(80);
        const recs = Object.values(db.get('records') || {});
        check(`3 (${who}): finished offline, page closed: the record arrives once on the next visit`, recs.length === 1 && recs[0].score === 5000 && recs[0].answers.length === 5, recs.length);
        if (user) check('3 (signed in): so does the copy in the account', Object.values(db.get('users/ann1/tests') || {}).length === 1);
        again.close();
        const third = await open(db, {}, { user, storage: page.storage });
        await tick(80);
        check(`3 (${who}): a third visit sends nothing more`, Object.values(db.get('records') || {}).length === 1 && (stored(third, 'estimatorQuizPracticeUnsent') || []).length === 0);
        third.close();
    }
});
await part('practice sent twice', async () => {
    // It arrived, but the page closed before hearing so: the next visit sends the same keys, never a second row
    const db = new FakeDb(Object.assign(DATA(), { users: { ann1: { name: 'Ann', scoringSeen: 1 } } }));
    const page = await open(db, {}, { user: ann });
    db.online = false;
    playPractice(page);
    const kept = page.storage.get('estimatorQuizPracticeUnsent');
    db.goOnline();
    await tick(50);
    check('3: online again with the page open: one record, nothing left waiting', Object.keys(db.get('records') || {}).length === 1 && !(stored(page, 'estimatorQuizPracticeUnsent') || []).length);
    page.close();
    if (kept) page.storage.set('estimatorQuizPracticeUnsent', kept);
    const again = await open(db, {}, { user: ann, storage: page.storage });
    await tick(80);
    check('3: an unheard success is not doubled', !!kept && Object.keys(db.get('records')).length === 1 && Object.keys(db.get('users/ann1/tests')).length === 1
        && !(stored(again, 'estimatorQuizPracticeUnsent') || []).length);
    check('3: and shows no error', again.message() === '', again.message());
    again.close();
});
await part('practice, other account', async () => {
    const db = new FakeDb(Object.assign(DATA(), { users: { ann1: { name: 'Ann', scoringSeen: 1 }, bob2: { name: 'Bob', scoringSeen: 1 } } }));
    const page = await open(db, {}, { user: ann });
    db.online = false;
    playPractice(page);
    page.close();
    db.online = true;
    const bob = await open(db, {}, { user: { uid: 'bob2', email: 'b@example.com' }, storage: page.storage });
    await tick(80);
    check('3: another account on the device never gets it', !db.get('users/bob2/tests') && !db.get('records'));
    bob.close();
    const back = await open(db, {}, { user: ann, storage: page.storage });
    await tick(80);
    check('3: ... its own account does, later', Object.keys(db.get('records') || {}).length === 1 && Object.keys(db.get('users/ann1/tests') || {}).length === 1);
    back.close();
});
await part('practice, refused', async () => {
    const db = new FakeDb(DATA());
    db.refuse = path => path.startsWith('records/');
    const page = await open(db);
    playPractice(page);
    await tick(80);
    check('3: a record the rules refuse still says so, as before', page.message() === 'Could not save (permission denied)', page.message());
    check('3: and is not tried forever', !(stored(page, 'estimatorQuizPracticeUnsent') || []).length);
    page.close();
});
await part('practice online', async () => {
    const db = new FakeDb(Object.assign(DATA(), { users: { ann1: { name: 'Ann', scoringSeen: 1 } } }));
    const page = await open(db, {}, { user: ann });
    playPractice(page);
    await tick(80);
    check('3: the usual way: one record, one account copy, no message, progress cleared',
        db.writes.filter(w => /^\/records/.test(w.path)).length === 1 && db.writes.filter(w => /^\/users\/ann1\/tests/.test(w.path)).length === 1
        && page.message() === '' && !page.storage.has('estimatorQuizPracticeNow') && page.run('records.length') === 1);
    page.close();
});

// ---- 5. Two rows with one name on one day (no account, phone and laptop) are one day
await part('all-time days', async () => {
    const db = new FakeDb(DATA());
    db.server.dailyScores = {};
    for (let i = 1; i <= 11; i++) db.server.dailyScores[`2026-12-${String(i).padStart(2, '0')}`] = { ['-row' + i]: row('Cy', 400) };
    db.server.dailyScores['2026-12-01']['-second'] = row('cy ', 800);
    const page = await open(db);
    page.run(`setLeaderboardMode('average')`);
    const html = page.html('leaderboard');
    check('5: all-time counts days, not rows', html.includes('11 days') && !html.includes('12 days'), (html.match(/\d+ days/) || [])[0]);
    const want = Math.round((4000 + 10 * 2000) / 11).toLocaleString('en-US');
    check('5: with the best score of the day', html.includes(`>${want}<`), want);
    page.run(`document.getElementById('players-search').value = ''; renderPlayersList()`);
    await tick(30);
    const cy = page.run(`buildPlayers().find(p => p.id === 'n_cy')`);
    check('5: the operator\'s list agrees', page.html('players-list').includes('11 dailies') && Math.round(cy.avg).toLocaleString('en-US') === want, Math.round(cy.avg));
    check('5: moving a player still sees every row', cy.days.length === 12, cy.days.length);
    db.server.dailyScores = { '2026-12-01': db.server.dailyScores['2026-12-01'] };
    page.close();
});

// ---- 6. More than 100 practice records
await part('records past 100', async () => {
    const db = new FakeDb(DATA());
    db.server.records = {};
    for (let i = 0; i < 104; i++) db.server.records['-r' + String(i).padStart(3, '0')] = record('Player ' + i, 9000 - i, 10);
    db.server.records['-low'] = record('Dee', 700, 5);
    db.server.records['-mine'] = record('Ann', 600, 5, { uid: 'ann1' });
    db.server.users = { ann1: { name: 'Ann', scoringSeen: 1, friends: ['n_dee'] } };
    const page = await open(db, {}, { user: ann });
    const shown = () => (page.html('leaderboard').match(/class="leaderboard-item/g) || []).length;
    page.run(`setLeaderboardMode('practice')`);
    check('6: the board still shows the top 100', shown() === 100, shown());
    page.run(`boardFriendsOnly = true; renderRecords()`);
    check('6: the Friends filter finds a friend below the top 100', page.html('leaderboard').includes('>Dee<'), shown());
    page.run('boardFriendsOnly = false');
    await page.run(`showOnLeaderboard('practice', 600, 5)`);
    check('6: "show on leaderboard" finds your own test below the top 100', /flash[\s\S]*>Ann</.test(page.html('leaderboard')), shown());
    page.run(`database.ref('users/ann1/name').set('Annie')`);
    await tick(80);
    check('6: a new name reaches it too', db.get('records/-mine/name') === 'Annie', db.get('records/-mine/name'));
    page.close();
});

// ---- 7. A daily score that didn't arrive isn't "already saved"
await part('refused daily', async () => {
    const db = new FakeDb(DATA());
    db.refuse = path => path.startsWith('dailyScores/');
    const page = await open(db);
    await playDaily(page);
    await tick(80);
    check('7: refused with no row there: still marked to send', page.run('dailyLocal[dailyToday()].unsent') === true);
    check('7: and not tried in a loop', db.writes.filter(w => /^\/dailyScores/.test(w.path)).length === 1, db.writes.filter(w => /^\/dailyScores/.test(w.path)).length);
    page.close();
    db.refuse = () => false;
    const again = await open(db, {}, { storage: page.storage });
    await tick(80);
    check('7: the next visit puts it on the board, once', Object.values(db.get('dailyScores/' + TODAY) || {}).length === 1 && !again.run('dailyLocal[dailyToday()].unsent'));
    again.close();
    // The other case: a row is there already
    const db2 = new FakeDb(Object.assign(DATA(), { users: { ann1: { name: 'Ann', scoringSeen: 1 } } }));
    const p2 = await open(db2, {}, { user: ann });
    db2.online = false;
    await playDaily(p2);
    db2.server.dailyScores = { [TODAY]: { u_ann1: row('Ann', 300) } };
    db2.goOnline();
    await tick(80);
    check('7: refused because the row is there: done', !p2.run('dailyLocal[dailyToday()].unsent'));
    p2.close();
});

// ---- 8. A reconnect cancels the shared average's update: nothing the player should see
await part('average cancelled', async () => {
    const db = new FakeDb(DATA());
    const page = await open(db);
    db.cancelTransactions = true;
    page.run('recordTrueAverage(500)');
    await tick(30);
    check('8: no "Could not save" for a cancelled average', page.message() === '', page.message());
    db.cancelTransactions = false;
    page.run('recordTrueAverage(500)');
    await tick(30);
    check('8: the average still counts answers', db.get('trueAverage/totalAnswers') === 3, db.get('trueAverage/totalAnswers'));
    page.close();
});

// ---- 9. Two accounts on one device: You shows each its own practice answers
await part('shared device', async () => {
    const log = JSON.stringify([{ k: '101', g: 1, p: 100, c: 'ann1' }, { k: '102', g: 2, p: 200, u: 'ann1' }, { k: '103', g: 3, p: 300 }, { k: '104', g: 4, p: 400, c: 'bob2' }]);
    for (const [uid, want] of [['bob2', '103,104'], ['ann1', '101,102,103']]) {
        const db = new FakeDb(Object.assign(DATA(), { users: { [uid]: { name: uid, scoringSeen: 1 } } }));
        const page = await open(db, { estimatorQuizPracticeLog: log }, { user: { uid, email: 'x@example.com' } });
        const got = (await page.run('collectYourAnswers()')).map(a => a.k).sort().join();
        // (signing in adopts the ownerless answer, so it stays with whoever signs in)
        check(`9: signed in as ${uid}, You has only its own answers`, got === want, got);
        page.close();
    }
});

// ---- 10. The October backfill is gone; the unread categories list isn't downloaded
await part('leftovers', async () => {
    const db = new FakeDb(DATA());
    db.server.dailyScores = { '2026-12-30': { '-old': { name: 'Ann', score: 1500 } } };
    const page = await open(db, { estimatorQuizAnswersBackfilled: '', estimatorQuizDaily: JSON.stringify({ '2026-12-30': mine('-old', 400) }) });
    await tick(80);
    check('10: an old board row without answers is left alone', !db.writes.some(w => /^\/dailyScores/.test(w.path)), db.writes.length + ' writes');
    check('dead code: categories is not downloaded', !db.reads.some(r => r.path === 'categories'));
    page.close();
});

console.log(`\n${total - failed} of ${total} passed`);
process.exit(failed ? 1 : 0);
