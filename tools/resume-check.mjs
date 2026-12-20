// resume-check: a daily quiz you've opened is never "not started" again (2026-12-20).
//   Tim: "potentially viewing or answering a question on my account and then not finishing the quiz for some reason
//         but then coming back to it and it saying I haven't started it yet and giving me the same first question.
//         Could you investigate this and also make sure this doesn't happen?"
// A daily counts as started once its first question has shown. From then on every way in says Continue and
// opens at the first unanswered question. Progress is kept on the device and, signed in, in the account
// (users/<uid>/dailyPartial/<date>), so another device continues too. Also: the Past quizzes friend picker is
// gone, and a friend's head-to-head lists their days you haven't played.
// Checks, on the phone (WebKit 393×659) and the laptop (Chrome 1440×900), all writes stubbed:
//   1. today: see Q1, reload → home says Continue, opens at Q1 (no intro), same question
//   2. answer 2, close and reopen → Continue "2 of 5 answered", opens at Q3, answers kept
//   3. the account sync keeps the partial (and sends it to the account); an older account copy doesn't win
//   4. coming back after 5+ s away (reconnect) keeps it
//   5. another device on the same account: Continue at Q3 from the account copy
//   6. a past day: Past quizzes row and the day's "Play this quiz" link say Continue, open at the right question
//   7. a stale copy (another tab) saving can't wipe a quiz in progress
//   8. a friend's days you haven't played: listed newest first, finished days left out, tap opens that date
//   9. the Past quizzes friend picker is gone; home still fits; no overflow, page errors or writes
//
//   node tools/resume-check.mjs [--port 8799] [--app <index.html>] [--shots <dir>] [--url <live app url>]
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';

const argv = process.argv.slice(2);
const opt = (name, dflt) => { const i = argv.indexOf('--' + name); return i >= 0 && argv[i + 1] ? argv[i + 1] : dflt; };
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = +opt('port', 8799);
const APP = resolve(opt('app', join(ROOT, 'Estimator_Quiz', 'index.html')));
const SHOTS = opt('shots', '');
const LIVE = opt('url', '');
const URL_ = LIVE || `http://localhost:${PORT}/Estimator_Quiz/`;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const TODAY = '2026-12-19';   // a real scheduled day (its questions are read live)
const PAST = '2026-12-04';
const UID = 'resumeCheckUid';

const results = [];
const check = (name, ok, detail = '') => { results.push(!!ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  (' + detail + ')' : ''}`); };

const STUB = `<script>(function () {
    window.__writes = { count: 0, list: [] };
    var R = firebase.database.Reference.prototype;
    function note(op, ref) { window.__writes.count++; window.__writes.list.push(op + ' ' + String(ref).replace(/^https?:\\/\\/[^/]+/, '')); }
    ['set', 'update', 'remove', 'setWithPriority', 'setPriority'].forEach(function (m) { if (R[m]) R[m] = function () { note(m, this); return Promise.resolve(); }; });
    R.transaction = function () { note('transaction', this); return Promise.resolve({ committed: false, snapshot: null }); };
    var push = R.push;
    R.push = function (value) { var ref = push.call(this); if (value === undefined) return ref; note('push', this);
        ref.then = function (a, b) { return Promise.resolve().then(a, b); }; ref.catch = function () { return Promise.resolve(); }; return ref; };
})();</script>`;

let server = null;
if (!LIVE) {
    server = spawn(process.execPath, [join(ROOT, 'tools', 'fresh-check.mjs'), '--serve', '--port', String(PORT), '--app', APP], { stdio: ['ignore', 'pipe', 'inherit'] });
    await new Promise((ok, fail) => { server.stdout.once('data', ok); server.once('exit', () => fail(new Error('server did not start'))); });
}
let pw;
try { pw = await import('playwright'); }
catch { pw = createRequire(join(homedir(), '.claude', 'tools', 'package.json'))('playwright'); }

async function newContext(browser, opts) {
    const context = await browser.newContext(opts);
    // Only the first page of a context starts clean; a reload or a reopened page keeps what was saved
    await context.addInitScript(today => { try {
        localStorage.setItem('estimatorQuizTestDate', today);
        if (!localStorage.getItem('__resumeCheck')) { localStorage.removeItem('estimatorQuizDaily'); localStorage.setItem('__resumeCheck', '1'); }
    } catch (e) {} }, TODAY);
    if (LIVE) {
        await context.route(u => u.href.split(/[?#]/)[0].replace(/index\.html$/, '') === URL_.replace(/index\.html$/, ''), async route => {
            const res = await route.fetch();
            const body = (await res.text()).replace('firebase-auth-compat.js"></script>', 'firebase-auth-compat.js"></script>\n' + STUB);
            await route.fulfill({ response: res, body, headers: Object.assign({}, res.headers(), { 'cache-control': 'no-store' }) });
        });
    }
    return context;
}

async function run(browserType, opts, label, phone) {
    const browser = await browserType.launch(browserType.name() === 'chromium' ? { channel: 'chrome' } : {});
    const context = await newContext(browser, opts);
    const errors = [];
    let writes = 0;
    const allWrites = [];
    let page;
    const watch = p => {
        p.on('pageerror', e => { if (!/firebaseio\.com\/\.lp\?disconn/.test(e.message)) errors.push(e.message); });
        p.on('websocket', ws => ws.on('framesent', f => { if (/"a":"(p|m|o|om|oc)"/.test(String(f.payload))) writes++; }));
    };
    const ready = async () => {
        await page.waitForFunction(() => typeof dailyScoresAll !== 'undefined' && Object.keys(dailyScoresAll).length > 5 && accountReady, null, { timeout: 30000 });
        await page.waitForTimeout(1200);
        await noModal();
        // Keep the values written (the stub only notes the path)
        await page.evaluate(() => {
            window.__setVals = [];
            const R = firebase.database.Reference.prototype, s = R.set;
            R.set = function (v) { window.__setVals.push([String(this).replace(/^https?:\/\/[^/]+/, ''), JSON.stringify(v === undefined ? null : v)]); return s.apply(this, arguments); };
        });
    };
    const keepWrites = async () => { try { allWrites.push(...await page.evaluate(() => window.__writes.list.slice())); } catch (e) {} };
    const open = async () => { page = await context.newPage(); watch(page); await page.goto(URL_); await ready(); };
    const reload = async () => { await keepWrites(); await page.reload(); await ready(); };
    const reopen = async () => { await keepWrites(); await page.close(); await open(); };
    const shot = async name => { if (!SHOTS) return; await page.evaluate(() => document.getElementById('notification').classList.remove('show')); await page.screenshot({ path: join(SHOTS, `${label}-${name}.png`) }); };
    const noModal = () => page.evaluate(() => document.querySelectorAll('.report-modal.show').forEach(m => m.classList.remove('show')));
    const overflow = () => page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
    const tap = async sel => { await noModal(); await page.locator(sel).first().click(); };
    const part = async (name, fn) => { try { await fn(); } catch (e) { check(`${label}: ${name}`, false, String(e.message).split('\n')[0]); } };
    const screen = () => page.evaluate(() => ({
        q: document.getElementById('test-question-container').style.display === 'block',
        intro: document.getElementById('daily-intro').style.display === 'block',
        num: document.getElementById('question-num').textContent,
        text: document.getElementById('current-question-text').textContent,
        title: document.getElementById('test-categories').textContent,
        date: testState.dailyDate
    }));
    const waitQ = () => page.waitForFunction(() => document.getElementById('test-question-container').style.display === 'block'
        || document.getElementById('daily-intro').style.display === 'block', null, { timeout: 15000 }).catch(() => {});
    // An old build shows the intro where it should continue: start from it so later steps still measure something
    const ensureQ = async () => {
        if (await page.evaluate(() => document.getElementById('daily-intro').style.display === 'block')) {
            await page.fill('#daily-player-name', 'Resume Check');
            await page.evaluate(() => startDaily());
            await page.waitForSelector('#test-question-container', { state: 'visible', timeout: 15000 });
        }
    };
    const answer = async n => { await ensureQ(); for (let i = 0; i < n; i++) {
        await page.evaluate(() => { const a = testState.shuffledQuestions[testState.currentIndex].answer; document.getElementById('test-answer').value = String(a); submitAnswer(); });
        await page.waitForTimeout(450);
        await page.evaluate(() => nextQuestion());
    } };
    const card = () => page.evaluate(() => ({ btn: document.getElementById('daily-card-btn').textContent.trim(), sub: document.getElementById('daily-card-sub').textContent.trim() }));
    const stored = d => page.evaluate(d => (JSON.parse(localStorage.getItem('estimatorQuizDaily') || '{}'))[d] || null, d);

    await open();
    let q1 = '';

    // 1. Today: open, see Q1, reload
    await part('today Q1 → reload', async () => {
        const c0 = await card();
        check(`${label}: fresh device: home says Play`, c0.btn === 'Play', c0.btn);
        await tap('#daily-card-btn');
        await page.waitForSelector('#daily-intro', { state: 'visible', timeout: 15000 });
        await page.fill('#daily-player-name', 'Resume Check');
        await page.evaluate(() => startDaily());
        await page.waitForSelector('#test-question-container', { state: 'visible', timeout: 15000 });
        q1 = (await screen()).text;
        await reload();
        const c = await card();
        check(`${label}: Q1 seen, reload → home says Continue`, c.btn === 'Continue' && c.sub === '0 of 5 answered', `${c.btn} | ${c.sub}`);
        if (phone) check(`${label}: home still fits with Continue (scrollHeight ≤ 659)`, await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight),
            String(await page.evaluate(() => document.documentElement.scrollHeight)));
        await shot('home-continue');
        await tap('#daily-card-btn');
        await waitQ();
        const s = await screen();
        check(`${label}: Continue opens straight at Q1 (no intro), same question`, s.q && !s.intro && s.num === 'Question 1 of 5' && s.text === q1, `${s.num} intro ${s.intro}`);
    });

    // 2. Answer 2, close and reopen
    await part('answer 2 → reopen', async () => {
        await answer(2);
        const before = await stored(TODAY);
        await reopen();
        const c = await card();
        check(`${label}: 2 answered, app closed and reopened → Continue · 2 of 5`, c.btn === 'Continue' && c.sub === '2 of 5 answered', `${c.btn} | ${c.sub}`);
        await tap('#daily-card-btn');
        await waitQ();
        const s = await screen();
        const after = await stored(TODAY);
        check(`${label}: opens at Q3 with both answers kept`, s.q && s.num === 'Question 3 of 5' && after && after.pts.length === 2
            && JSON.stringify(after.guesses) === JSON.stringify(before.guesses), `${s.num} ${after && after.pts.length}`);
        await page.evaluate(() => resetTest());
    });

    // 3. The account sync (signed in) keeps it, sends it to the account, and an older account copy doesn't win
    let sent = null;
    await part('account sync', async () => {
        const r = await page.evaluate(({ uid, today }) => {
            window.__setVals = [];
            currentUser = { uid, email: 'resume@example.com' };
            accountData = { name: 'Resume Check', daily: {} };
            syncDailyWithAccount();
            const first = (dailyLocal[today] || {}).pts;
            const sentNow = window.__setVals.find(v => v[0].includes(`/users/${uid}/dailyPartial/${today}`));
            // The listener fires again with an older account copy (1 answer): this device's 2 stay
            accountData = { name: 'Resume Check', daily: {}, dailyPartial: { [today]: { t: 1, pts: [10], guesses: [1], maxes: [1000] } } };
            syncDailyWithAccount();
            const second = (dailyLocal[today] || {}).pts;
            currentUser = null; accountData = null;
            renderDailyCard();
            return { first: first && first.length, second: second && second.length, sent: sentNow ? sentNow[1] : null };
        }, { uid: UID, today: TODAY });
        sent = r.sent ? JSON.parse(r.sent) : null;
        check(`${label}: account sync keeps the 2 answers`, r.first === 2 && r.second === 2, `${r.first} then ${r.second}`);
        check(`${label}: ... and saves them to users/<uid>/dailyPartial/<date>`, sent && sent.pts.length === 2 && sent.guesses.length === 2 && typeof sent.t === 'number', r.sent || 'nothing sent');
        const c = await card();
        check(`${label}: home still says Continue after the sync`, c.btn === 'Continue' && c.sub === '2 of 5 answered', `${c.btn} | ${c.sub}`);
    });

    // 4. Away 5+ s (reconnect) and back
    await part('reconnect', async () => {
        const r = await page.evaluate(async today => {
            let reconnects = 0;
            const off = database.goOffline.bind(database);
            database.goOffline = () => { reconnects++; off(); };
            let state = 'hidden';
            Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
            document.dispatchEvent(new Event('visibilitychange'));
            await new Promise(ok => setTimeout(ok, 5300));
            state = 'visible';
            document.dispatchEvent(new Event('visibilitychange'));
            await new Promise(ok => setTimeout(ok, 3000));
            delete document.visibilityState;
            return { reconnects, pts: ((dailyLocal[today] || {}).pts || []).length, btn: document.getElementById('daily-card-btn').textContent.trim() };
        }, TODAY);
        const s = await stored(TODAY);
        check(`${label}: back after 5 s away: reconnected, partial kept (2), Continue`, r.reconnects >= 1 && r.pts === 2 && s && s.pts.length === 2 && r.btn === 'Continue', JSON.stringify(r));
    });

    // 7. A stale copy saving (another tab, or a page frozen in the background) can't wipe progress
    await part('stale copy', async () => {
        const r = await page.evaluate(() => {
            const all = JSON.parse(localStorage.getItem('estimatorQuizDaily') || '{}');
            all['2026-12-02'] = { name: 'Other Tab', pts: [400], guesses: [5], maxes: [1000], done: false, late: true };
            localStorage.setItem('estimatorQuizDaily', JSON.stringify(all));   // the other tab's save (no event in this tab)
            delete dailyLocal['2026-12-02'];
            saveDailyLocal();                                                 // this tab saves its older copy
            const now = JSON.parse(localStorage.getItem('estimatorQuizDaily') || '{}')['2026-12-02'];
            return now ? now.pts.length : -1;
        });
        check(`${label}: an older copy saving keeps another tab's quiz in progress`, r === 1, String(r));
    });

    // 6. A past day: start from Past quizzes, see Q1, reload; then 1 answer, reload
    await part('past day', async () => {
        await page.evaluate(d => { switchTab('test'); openDailyArchive(); openDaily(d, 'archive'); }, PAST);
        await page.waitForSelector('#daily-intro', { state: 'visible', timeout: 15000 });
        await page.fill('#daily-player-name', 'Resume Check');
        await page.evaluate(() => startDaily());
        await page.waitForSelector('#test-question-container', { state: 'visible', timeout: 15000 });
        const p1 = (await screen()).text;
        await reload();
        const row = await page.evaluate(d => { switchTab('test'); openDailyArchive(); const li = document.querySelector(`#daily-archive-list li[data-date="${d}"]`); return li ? li.lastElementChild.textContent.trim() : null; }, PAST);
        check(`${label}: past day, Q1 seen, reload → Past quizzes row says Continue`, row === 'Continue', row);
        const link = await page.evaluate(d => { switchTab('records'); showRecordsView('board'); setLeaderboardMode('day'); setLeaderboardView(d); renderRecords();
            const l = document.getElementById('leaderboard-day-link'); return l.textContent; }, PAST);
        check(`${label}: the day's link on Records says Continue this quiz`, link === 'Continue this quiz', link);
        await page.evaluate(d => { switchTab('test'); openDailyArchive(); }, PAST);
        await tap(`#daily-archive-list li[data-date="${PAST}"]`);
        await waitQ();
        let s = await screen();
        check(`${label}: tapping it opens Q1 directly, same question`, s.q && !s.intro && s.num === 'Question 1 of 5' && s.text === p1 && s.date === PAST, `${s.num} ${s.date}`);
        await answer(1);
        await reload();
        await page.evaluate(d => { switchTab('test'); openDailyArchive(); openDaily(d, 'archive'); }, PAST);
        await waitQ();
        s = await screen();
        const e = await stored(PAST);
        check(`${label}: past day, 1 answered, reload → Q2, kept as late`, s.q && s.num === 'Question 2 of 5' && e && e.late === true && e.pts.length === 1 && !e.done, `${s.num} late ${e && e.late}`);
        await page.evaluate(() => resetTest());
    });

    // 5. Another device, same account: the account copy continues there
    await part('another device', async () => {
        const ctx2 = await newContext(browser, opts);
        const p2 = await ctx2.newPage(); watch(p2);
        const keep = page; page = p2;
        await page.goto(URL_); await ready();
        const r = await page.evaluate(({ uid, today, partial }) => {
            const before = document.getElementById('daily-card-btn').textContent.trim();
            currentUser = { uid, email: 'resume@example.com' };
            accountData = { name: 'Resume Check', daily: {}, dailyPartial: partial ? { [today]: partial } : {} };
            syncDailyWithAccount();
            renderDailyCard();
            return { before, after: document.getElementById('daily-card-btn').textContent.trim(), sub: document.getElementById('daily-card-sub').textContent.trim() };
        }, { uid: UID, today: TODAY, partial: sent });
        check(`${label}: other device, signed in → home says Continue · 2 of 5`, r.before === 'Play' && r.after === 'Continue' && r.sub === '2 of 5 answered', JSON.stringify(r));
        await tap('#daily-card-btn');
        await waitQ();
        const s = await screen();
        check(`${label}: ... and opens at Q3`, s.q && s.num === 'Question 3 of 5' && s.date === TODAY, s.num);
        await page.evaluate(() => { resetTest(); currentUser = null; accountData = null; });
        await keepWrites();
        await ctx2.close();
        page = keep;
    });

    // 8 + 9. Friends: their days you haven't played; the picker is gone
    await part('friend days to play', async () => {
        const five = v => [v, v, v, v, v];
        const row = (name, each) => ({ name, score: each * 5, pts: five(each), g: five(10) });
        await page.evaluate(({ scores, late, today }) => {
            database.ref('dailyScores').off();
            database.ref('dailyLate').off();
            dailyScoresAll = Object.assign({}, dailyScoresAll, scores);
            dailyLateAll = Object.assign({}, dailyLateAll, late);
            dailyLocal['2026-12-08'] = { done: true, name: 'Me', id: '-me08', score: 2000, max: 5000, pts: five400(), guesses: [1, 1, 1, 1, 1], maxes: [1000, 1000, 1000, 1000, 1000] };
            function five400() { return [400, 400, 400, 400, 400]; }
            saveFriends(['u_friendPat', 'n_samfix'], false);
            renderDailyCard(); renderRecords();
        }, {
            scores: { [TODAY]: { u_friendPat: row('Pat', 600) }, '2026-12-10': { u_friendPat: row('Pat', 500) }, '2026-12-08': { u_friendPat: row('Pat', 300), '-me08': row('Me', 400) },
                [PAST]: { u_friendPat: row('Pat', 450) }, '2026-12-03': { u_friendPat: row('Pat', 200) } },
            late: { '2026-12-06': { u_friendPat: row('Pat', 350) } }, today: TODAY
        });
        await page.evaluate(() => { switchTab('records'); showRecordsView('friends'); closeHeadToHead(); });
        const meta = await page.evaluate(() => { const li = document.querySelector('#friends-scroll .leaderboard-item[data-key="u_friendPat"]'); return li ? li.querySelector('.leaderboard-meta').textContent : null; });
        check(`${label}: Friends list says how many of Pat's days are left to play`, /· 5 to play$/.test(meta || ''), meta);
        await tap('#friends-scroll .leaderboard-item[data-key="u_friendPat"]');
        const list = await page.evaluate(() => [...document.querySelectorAll('#friends-scroll .h2h-todo')].map(r => r.dataset.date + ' ' + [...r.children].map(c => c.textContent.trim()).join('|')));
        const want = [`${TODAY} Dec. 19, 2026|3,000|Continue`, '2026-12-10 Dec. 10, 2026|2,500|Play', '2026-12-06 Dec. 6, 2026late|1,750|Play', `${PAST} Dec. 4, 2026|2,250|Continue`, '2026-12-03 Dec. 3, 2026|1,000|Play'];
        check(`${label}: Pat's days you haven't played, newest first, finished 12-08 left out, Continue on started ones`, JSON.stringify(list) === JSON.stringify(want), list.join(' / '));
        const vis = await page.evaluate(() => { const r = document.querySelector('#friends-scroll .h2h-todo'); if (!r) return null; const b = r.getBoundingClientRect(); return { bottom: Math.round(b.bottom), ih: innerHeight }; });
        check(`${label}: the first of those days is on screen without scrolling`, vis && vis.bottom <= vis.ih, JSON.stringify(vis));
        check(`${label}: Friends page has no sideways overflow`, !await overflow());
        await shot('friend-days');
        await tap('#friends-scroll .h2h-todo[data-date="2026-12-10"]');
        await waitQ();
        const intro = await page.evaluate(() => ({ shown: document.getElementById('daily-intro').style.display === 'block', date: dailyIntroDate, from: dailyFrom }));
        check(`${label}: tapping Dec. 10 opens that day's quiz`, intro.shown && intro.date === '2026-12-10' && intro.from === 'archive', JSON.stringify(intro));
        await page.evaluate(() => { leaveDaily(); switchTab('records'); showRecordsView('friends'); openHeadToHead('u_friendPat'); });
        await tap(`#friends-scroll .h2h-todo[data-date="${PAST}"]`);
        await waitQ();
        const s = await screen();
        check(`${label}: tapping a started day continues it (Q2)`, s.q && s.date === PAST && s.num === 'Question 2 of 5', `${s.date} ${s.num}`);
        await page.evaluate(() => { resetTest(); openDailyArchive(); });
        const tools = await page.evaluate(() => ({ picker: !!document.querySelector('#archive-tools select, #archive-with'), next: (document.getElementById('archive-next') || {}).textContent }));
        check(`${label}: Past quizzes with 2 friends: no friend picker`, !tools.picker, JSON.stringify(tools));
        check(`${label}: ... "Next" looks at all friends`, tools.next === 'Next one none of us has done', tools.next);
        check(`${label}: Past quizzes has no sideways overflow`, !await overflow());
    });

    await keepWrites();
    const bad = allWrites.filter(w => /\/(dailyScores|dailyLate)\//.test(w));
    check(`${label}: an unfinished daily never wrote to dailyScores / dailyLate`, bad.length === 0, bad.join(', ') || 'none');
    check(`${label}: no page errors`, errors.length === 0, errors.join(' | '));
    check(`${label}: no database writes reached the server`, writes === 0, String(writes));
    await browser.close();
}

try {
    await run(pw.webkit, { ...pw.devices['iPhone 13'], viewport: { width: 393, height: 659 } }, 'phone', true);
    await run(pw.chromium, { viewport: { width: 1440, height: 900 } }, 'laptop', false);
} finally { if (server) server.kill(); }
const failed = results.filter(r => !r).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
