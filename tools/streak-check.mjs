// streak-check: daily streak + "N friends played today" on the home Daily card, and the fun fact under an
// answer (2026-12-27). Tim was offered "Daily streak, '3 friends played today', and a fun fact after each
// answer" and said to just do it.
// Checks, on the phone (WebKit 393×659) and the laptop (Chrome 1440×900), all writes stubbed:
//   1. streak: consecutive days finished ON their day; today not played yet keeps it; a missed day ends it; late
//      plays, a quiz in progress and one finished after midnight don't count; hidden below 2 and until the sign-in
//      is known; the same number on two devices of one account; switching accounts on one device
//   2. a real run over midnight: Q1–4 before, Q5 after → still on the board, account copy marked late, no streak day
//   3. friends: 3 / 1 / 0 / no friends, only today's board rows, no scores, updates when a score comes in
//   4. home still fits with everything on it, the line takes no space when empty
//   5. fun fact: nothing before the answer is in (nor while the misclick question is up), right fact after it,
//      escaped, https source only, Next on screen, nothing above it moves, gone on the next question, no gap
//      without one; daily and practice; missing or broken facts.json is harmless
//
//   node tools/streak-check.mjs [--port 8831] [--app <index.html>] [--shots <dir>] [--url <live app url>]
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';

const argv = process.argv.slice(2);
const opt = (name, dflt) => { const i = argv.indexOf('--' + name); return i >= 0 && argv[i + 1] ? argv[i + 1] : dflt; };
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = +opt('port', 8831);
const APP = resolve(opt('app', join(ROOT, 'Estimator_Quiz', 'index.html')));
const SHOTS = opt('shots', '');
const LIVE = opt('url', '');
const URL_ = LIVE || `http://localhost:${PORT}/Estimator_Quiz/`;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const TODAY = '2026-12-19';   // a real scheduled day (its questions are read live)
const NEXT = '2026-12-20';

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

const MAX_FACT = 'The tower grows by up to 15 cm in summer because its iron expands in the heat, and it leans very slightly away from the sun on hot days too.';
const NASTY = 'Tom & Jerry <img src=x onerror="window.__pwned=1"> <b>won</b> seven Oscars.';
const SOURCE = 'https://en.wikipedia.org/wiki/Estimation';

async function run(browserType, opts, label, phone) {
    const browser = await browserType.launch(browserType.name() === 'chromium' ? { channel: 'chrome' } : {});
    const context = await browser.newContext(opts);
    await context.addInitScript(today => { try {
        if (!localStorage.getItem('__streakCheck')) { localStorage.clear(); localStorage.setItem('__streakCheck', '1'); }
        localStorage.setItem('estimatorQuizTestDate', today);
    } catch (e) {} }, TODAY);
    if (LIVE) {
        await context.route(u => u.href.split(/[?#]/)[0].replace(/index\.html$/, '') === URL_.replace(/index\.html$/, ''), async route => {
            const res = await route.fetch();
            const body = (await res.text()).replace('firebase-auth-compat.js"></script>', 'firebase-auth-compat.js"></script>\n' + STUB);
            await route.fulfill({ response: res, body, headers: Object.assign({}, res.headers(), { 'cache-control': 'no-store' }) });
        });
    }
    // facts.json as this test wants it
    let factsReply = { status: 200, body: '{}' };
    let factsAsked = 0;
    await context.route(/\/facts\.json(\?|$)/, route => { factsAsked++; return route.fulfill({ status: factsReply.status, contentType: 'application/json', body: factsReply.body }); });

    const page = await context.newPage();
    const errors = [];
    let writes = 0;
    page.on('pageerror', e => { if (!/firebaseio\.com\/\.lp\?disconn/.test(e.message)) errors.push(e.message); });
    page.on('websocket', ws => ws.on('framesent', f => { if (/"a":"(p|m|o|om|oc)"/.test(String(f.payload))) writes++; }));
    const noModal = () => page.evaluate(() => document.querySelectorAll('.report-modal.show').forEach(m => m.classList.remove('show')));
    const shot = async name => { if (!SHOTS) return; await noModal(); await page.evaluate(() => document.getElementById('notification').classList.remove('show')); await page.screenshot({ path: join(SHOTS, `${label}-${name}.png`) }); };
    const overflow = () => page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
    const part = async (name, fn) => { try { await fn(); } catch (e) { check(`${label}: ${name}`, false, String(e.message).split('\n')[0]); } };
    const load = async () => {
        await page.goto(URL_);
        await page.waitForFunction(() => typeof dailyScoresAll !== 'undefined' && Object.keys(dailyScoresAll).length > 5 && accountReady
            && typeof questions !== 'undefined' && questions.length > 1000, null, { timeout: 40000 });
        await page.waitForTimeout(1200);
        await noModal();
        await page.evaluate(() => {
            database.ref('dailyScores').off();
            database.ref('dailyLate').off();
            window.__setVals = [];
            const R = firebase.database.Reference.prototype, s = R.set;
            R.set = function (v) { window.__setVals.push([String(this).replace(/^https?:\/\/[^/]+/, ''), JSON.stringify(v === undefined ? null : v)]); return s.apply(this, arguments); };
        });
    };
    await load();

    // ---- Home fixtures. days: {date: 1 | {…extra}} finished on this device; remote: the account's copy
    // (real shapes: entry {done, name, id, score, max, pts, guesses, maxes}, row {name, score, pts, g})
    const home = f => page.evaluate(f => {
        const five = v => [v, v, v, v, v];
        const entry = (x, id) => Object.assign({ done: true, name: 'Me', id, score: 2000, max: 5000, pts: five(400), guesses: five(10), maxes: five(1000) }, x === 1 ? {} : x);
        const record = x => Object.assign({ score: 2000, max: 5000, pts: five(400), guesses: five(10), maxes: five(1000) }, x === 1 ? {} : x);
        const map = (o, fn) => Object.fromEntries(Object.entries(o || {}).map(([d, x]) => [d, fn(x, d)]));
        localStorage.setItem('estimatorQuizTestDate', f.today);
        if (!f.keep) { localStorage.removeItem('estimatorQuizDaily'); localStorage.removeItem('estimatorQuizDailyOthers'); dailyLocal = map(f.days, (x, d) => entry(x, f.owner || '-me' + d)); }
        currentUser = f.uid ? { uid: f.uid, email: 'streak@example.com' } : null;
        accountData = f.uid ? { name: 'Me', daily: map(f.remote, record) } : null;
        friends = f.friends || [];
        dailyScoresAll = { [f.today]: map(f.rows, x => ({ name: x, score: 4321, pts: five(864.2), g: five(77) })) };
        dailyLateAll = { [f.today]: map(f.lateRows, x => ({ name: x, score: 4321, pts: five(864.2), g: five(77) })) };
        accountReady = f.ready !== false;
        if (f.uid) syncDailyWithAccount();
        renderDailyCard();
        const el = document.getElementById('daily-card-extra');
        accountReady = true;
        return { text: el.offsetHeight ? el.textContent : '', h: el.offsetHeight, card: document.getElementById('daily-card').innerText };
    }, Object.assign({ today: TODAY }, f));
    const D = n => new Date(Date.UTC(2026, 11, 19 - n)).toISOString().slice(0, 10);   // n days before TODAY
    const days = (...ns) => Object.fromEntries(ns.map(n => [D(n), 1]));

    await part('streak', async () => {
        const is = async (name, f, want) => { const r = await home(f); check(`${label}: ${name} → ${want || 'nothing shown'}`, r.text === want, `"${r.text}"`); };
        await is('today + 3 days before', { days: days(0, 1, 2, 3) }, '4-day streak');
        await is('today not played yet, 3 days up to yesterday', { days: days(1, 2, 3) }, '3-day streak');
        await is('yesterday missed, 3 days before it', { days: days(2, 3, 4) }, '');
        await is('today played after a missed day', { days: days(0, 2, 3, 4) }, '');
        await is('only one day', { days: days(1) }, '');
        await is('nothing played', { days: {} }, '');
        await is('a late play of the missed day does not mend it', { days: { ...days(0, 1, 3, 4), [D(2)]: { late: true } } }, '2-day streak');
        await is('only late plays', { days: { [D(1)]: { late: true }, [D(2)]: { late: true }, [D(3)]: { late: true } } }, '');
        await is('yesterday finished after midnight does not count', { days: { ...days(2, 3), [D(1)]: { after: true } } }, '');
        await is("today's quiz in progress does not count", { days: { ...days(1, 2), [D(0)]: { done: false, pts: [400], guesses: [10], maxes: [1000] } } }, '2-day streak');
        await is('over New Year', { today: '2027-01-01', days: { '2027-01-01': 1, '2026-12-31': 1, '2026-12-30': 1 } }, '3-day streak');
        await is('sign-in not known yet', { days: days(0, 1, 2), ready: false }, '');
    });

    await part('streak on an account', async () => {
        const remote = { ...days(0, 1, 2, 4, 5), [D(3)]: { late: true } };
        const a = await home({ uid: 'streakA', remote, days: days(0, 1, 2, 3, 4, 5), owner: 'u_streakA' });   // this device's copy of D3 lacks the late mark
        const b = await home({ uid: 'streakA', remote, days: {} });                                           // a new device
        check(`${label}: two devices of one account show the same number`, a.text === '3-day streak' && b.text === a.text, `"${a.text}" / "${b.text}"`);
        const c = await home({ uid: 'streakA', remote: days(1, 2), days: { [D(0)]: 1 } });
        check(`${label}: a day finished signed out joins the account's streak`, c.text === '3-day streak', `"${c.text}"`);
        await home({ uid: 'streakA', remote, days: {} });
        const other = await home({ uid: 'streakB', remote: {}, keep: true });
        check(`${label}: another account on the same device doesn't get it`, other.text === '', `"${other.text}"`);
        const back = await home({ uid: 'streakA', remote, keep: true });
        check(`${label}: ... and it's back with the first account`, back.text === '3-day streak', `"${back.text}"`);
        const you = await page.evaluate(() => { switchTab('records'); showRecordsView('you'); const n = [...document.querySelectorAll('#you-numbers > div')].map(d => d.textContent).find(t => /Streak/.test(t)); showRecordsView('board'); switchTab('test'); return n; });
        check(`${label}: Records → You says the same`, you === '3Streak', you);
    });

    await part('friends today', async () => {
        const f3 = ['u_pat', 'n_samfix', 'u_kim', 'u_absent'];
        const rows = { u_pat: 'Pat', '-x1': 'Samfix', u_kim: 'Kim', u_stranger: 'Zed' };
        let r = await home({ friends: f3, rows });
        check(`${label}: 3 of 4 friends on today's board`, r.text === '3 friends played today', `"${r.text}"`);
        check(`${label}: no scores on the card before you've finished`, !/4,?321|864|77/.test(r.card), r.card.replace(/\n/g, ' | '));
        r = await home({ friends: ['u_pat'], rows });
        check(`${label}: one friend`, r.text === '1 friend played today', `"${r.text}"`);
        r = await home({ friends: ['u_absent'], rows });
        check(`${label}: friends, none played → nothing`, r.text === '' && r.h === 0, `"${r.text}"`);
        r = await home({ friends: [], rows });
        check(`${label}: no friends → nothing`, r.text === '' && r.h === 0, `"${r.text}"`);
        r = await home({ friends: ['n_samfix'], rows: { '-x1': 'Samfix', '-x2': 'samfix ' } });
        check(`${label}: a friend with two rows counts once`, r.text === '1 friend played today', `"${r.text}"`);
        r = await home({ friends: ['u_pat'], rows: {}, lateRows: { u_pat: 'Pat' } });
        check(`${label}: a late row doesn't count`, r.text === '', `"${r.text}"`);
        r = await home({ friends: ['n_me'], rows: { ['-me' + D(0)]: 'Me' }, days: days(0) });
        check(`${label}: your own row doesn't count`, r.text === '', `"${r.text}"`);
        r = await home({ friends: f3, rows, days: days(1, 2, 3, 4) });
        check(`${label}: both on one line`, r.text === '4-day streak · 3 friends played today' && r.h > 0 && r.h < 30, `"${r.text}" ${r.h}px`);
        await page.evaluate(() => { dailyScoresAll = { [dailyToday()]: { u_pat: { name: 'Pat', score: 1 } } }; renderRecords(); });
        const live = await page.evaluate(() => document.getElementById('daily-card-extra').textContent);
        check(`${label}: changes when the scores do`, live === '4-day streak · 1 friend played today', live);
        // A page left open past midnight
        const after = await page.evaluate(d => { localStorage.setItem('estimatorQuizTestDate', d); syncDay(); return document.getElementById('daily-card-extra').textContent; }, NEXT);
        check(`${label}: at midnight the friends reset and the unplayed day ends the streak`, after === '', `"${after}"`);
    });

    await part('home fits', async () => {
        const size = () => page.evaluate(() => { const n = document.getElementById('home-note'); return { sh: document.documentElement.scrollHeight, ih: innerHeight, note: !n.hidden, noteBottom: Math.round(n.getBoundingClientRect().bottom), cardH: document.getElementById('daily-card').offsetHeight }; });
        const friends = ['u_a', 'u_b', 'u_c', 'u_d', 'u_e', 'u_f', 'u_g', 'u_h', 'u_i', 'u_j', 'u_k', 'u_l'];
        const rows = Object.fromEntries(friends.map(k => [k, k]));
        const long = Object.fromEntries(Array.from({ length: 72 }, (_, i) => [D(i + 1), 1]));
        const r = await home({ friends, rows, days: long });
        await page.evaluate(() => { localStorage.removeItem('estimatorQuizNotesDismissed'); renderHomeNote(); });
        let s = await size();
        check(`${label}: home fits with a long line and the note`, s.sh <= s.ih && s.note && s.noteBottom <= s.ih && r.h < 30, `"${r.text}" ${JSON.stringify(s)}`);
        await home({ friends, rows, days: { ...days(1, 2, 3), [D(0)]: 1 } });
        s = await size();
        check(`${label}: ... and with today finished (score + squares)`, s.sh <= s.ih && s.noteBottom <= s.ih, JSON.stringify(s));
        check(`${label}: home has no sideways overflow`, !await overflow());
        await home({ friends: ['u_a', 'u_b', 'u_c'], rows, days: days(1, 2, 3, 4) });
        await shot('home');
        await home({ days: {} });
        s = await size();
        const bare = await page.evaluate(() => { const e = document.getElementById('daily-card-extra'), p = e.parentNode; e.remove(); const h = p.offsetHeight; p.appendChild(e); return h; });
        check(`${label}: an empty line takes no space`, s.cardH === bare, `${s.cardH}px / ${bare}px without it`);
    });

    // 2. Over midnight for real: four answers on the day, the fifth after it (signed in)
    const answerNow = () => page.evaluate(() => { const a = testState.shuffledQuestions[testState.currentIndex].answer; document.getElementById('test-answer').value = String(a); submitAnswer(); });
    await part('over midnight', async () => {
        await home({ uid: 'streakM', remote: days(1, 2), days: {} });
        await page.evaluate(d => runDaily(d, 'Me'), TODAY);
        await page.waitForSelector('#test-question-container', { state: 'visible', timeout: 15000 });
        for (let i = 0; i < 4; i++) { await answerNow(); await page.evaluate(() => nextQuestion()); }
        await page.evaluate(d => { localStorage.setItem('estimatorQuizTestDate', d); window.__setVals = []; }, NEXT);
        await answerNow();
        await page.evaluate(() => nextQuestion());
        const r = await page.evaluate(d => ({ vals: window.__setVals, late: dailyLocal[d].late, done: dailyLocal[d].done }), TODAY);
        const acct = r.vals.find(v => v[0] === `/users/streakM/daily/${TODAY}`);
        check(`${label}: finished after midnight: still on that day's board`, r.done && !r.late && r.vals.some(v => v[0] === `/dailyScores/${TODAY}/u_streakM`) && !r.vals.some(v => v[0].includes('/dailyLate/')), r.vals.map(v => v[0]).join(', '));
        check(`${label}: ... the account copy is marked late (so no device counts it)`, acct && JSON.parse(acct[1]).late === true, acct && acct[1]);
        const t = await page.evaluate(() => { resetTest(); return document.getElementById('daily-card-extra').textContent; });
        check(`${label}: ... and the streak doesn't include it`, t === '', `"${t}"`);
    });

    // 5. Fun facts
    await part('fun facts', async () => {
        const keys = await page.evaluate(d => loadDailyQuestions(d).then(l => l.map(q => String(q.key))), TODAY);
        const practice = await page.evaluate(() => questions.filter(q => q.pool !== 'daily').sort((a, b) => b.text.length - a.text.length).map(q => String(q._key)));
        factsReply = { status: 200, body: JSON.stringify({
            [keys[0]]: { f: MAX_FACT, s: SOURCE },
            [keys[1]]: { f: NASTY, s: 'javascript:window.__pwned=2' },
            // keys[2]: none
            [keys[3]]: { f: 'Only a source is odd here.', s: 42 }, [keys[4]]: { s: SOURCE },
            [practice[0]]: { f: MAX_FACT, s: SOURCE }
        }) };
        factsAsked = 0;
        await load();
        check(`${label}: facts aren't fetched on home, only once a quiz starts`, factsAsked === 0, String(factsAsked));
        const fact = () => page.evaluate(() => { const e = document.getElementById('fun-fact'), a = e.querySelector('a'), r = e.getBoundingClientRect();
            return { text: e.textContent, h: e.offsetHeight, bottom: Math.round(r.bottom), href: a && a.href, target: a && a.target, rel: a && a.rel, kids: e.querySelectorAll(':not(a)').length, pwned: window.__pwned || 0 }; });
        const inDom = s => page.evaluate(s => document.documentElement.innerHTML.includes(s), s);
        const tops = () => page.evaluate(() => { const o = {}; ['question-num', 'current-question-text', 'test-answer', 'next-question-btn', 'correct-answer-value', 'points-earned'].forEach(id => { o[id] = Math.round(document.getElementById(id).getBoundingClientRect().top * 10) / 10; }); return JSON.stringify(o); });
        const noShift = async () => { const a = await tops(); await page.evaluate(() => { document.getElementById('fun-fact').style.display = 'none'; }); const b = await tops(); await page.evaluate(() => { document.getElementById('fun-fact').style.display = ''; }); return a === b; };
        const nextBox = () => page.evaluate(() => { const r = document.getElementById('next-question-btn').getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom), ih: innerHeight, y: scrollY }; });

        await page.evaluate(d => { delete dailyLocal[d]; localStorage.removeItem('estimatorQuizDaily'); runDaily(d, 'Me'); }, TODAY);
        await page.waitForSelector('#test-question-container', { state: 'visible', timeout: 15000 });
        await page.waitForFunction(() => facts, null, { timeout: 10000 });
        check(`${label}: daily Q1 not answered: the fact is nowhere on the page`, !await inDom(MAX_FACT.slice(0, 30)) && (await fact()).h === 0);
        // A wild guess is held by "Was that a misclick?": still no fact
        await page.evaluate(() => { document.getElementById('test-answer').value = String(testState.shuffledQuestions[0].answer * 1e9); submitAnswer(); });
        check(`${label}: ... nor while "Was that a misclick?" is up`, await page.evaluate(() => document.getElementById('ask-dialog').classList.contains('show') && !testState.answers.length) && !await inDom(MAX_FACT.slice(0, 30)));
        await page.evaluate(() => closeAsk(true));
        await answerNow();
        let f = await fact(), n = await nextBox();
        check(`${label}: answered: its fact shows, with a Source link`, f.text === MAX_FACT + ' Source' && f.h > 0 && f.href === SOURCE && f.target === '_blank' && /noopener/.test(f.rel), JSON.stringify(f));
        check(`${label}: Next and the whole fact are on screen without scrolling`, n.top >= 0 && n.bottom <= n.ih && f.bottom <= n.ih && n.y === 0, `${JSON.stringify(n)} fact bottom ${f.bottom}`);
        check(`${label}: nothing above the fact moves because of it`, await noShift(), await tops());
        check(`${label}: no sideways overflow with a fact`, !await overflow());
        await page.waitForTimeout(300);
        await shot('daily-fact');
        await page.evaluate(() => nextQuestion());
        f = await fact();
        check(`${label}: next question: the fact is gone`, f.text === '' && f.h === 0, JSON.stringify(f));
        await answerNow();
        f = await fact();
        check(`${label}: text is escaped, a non-web source gets no link`, f.text === NASTY && f.kids === 0 && !f.href && !f.pwned, JSON.stringify(f));
        await page.evaluate(() => nextQuestion());
        await answerNow();
        f = await fact();
        const gap = await page.evaluate(() => { const box = document.getElementById('result-display'), e = document.getElementById('fun-fact'), h = box.offsetHeight, p = e.parentNode, next = e.nextSibling; e.remove(); const bare = box.offsetHeight; p.insertBefore(e, next); return h - bare; });
        check(`${label}: a question without a fact: nothing, no gap`, f.text === '' && f.h === 0 && gap === 0, `gap ${gap}px`);
        await page.evaluate(() => nextQuestion());
        await answerNow();
        f = await fact();
        check(`${label}: an odd source: the fact without a link`, f.text === 'Only a source is odd here.' && !f.href, JSON.stringify(f));
        await page.evaluate(() => nextQuestion());
        await answerNow();
        f = await fact();
        check(`${label}: an entry without a fact: nothing`, f.text === '' && f.h === 0, JSON.stringify(f));
        await page.evaluate(() => { nextQuestion(); resetTest(); });

        // Practice, on the longest practice question there is
        const startPractice = key => page.evaluate(key => { hideTestScreens(); Object.assign(testState, { playerName: 'Me', currentIndex: 0, answers: [], totalScore: 0, isActive: true, isDaily: false, selectedCategory: 'all',
            shuffledQuestions: [questionByKey(key), questionByKey(key)] }); document.getElementById('test-question-container').style.display = 'block'; document.body.classList.add('answering'); document.getElementById('test-categories').textContent = ''; displayCurrentQuestion(); }, key);
        await startPractice(practice[0]);
        check(`${label}: practice, not answered: no fact`, (await fact()).h === 0 && !await inDom(MAX_FACT.slice(0, 30)));
        await answerNow();
        f = await fact(); n = await nextBox();
        check(`${label}: practice answered: its fact shows`, f.text === MAX_FACT + ' Source' && f.h > 0, f.text);
        check(`${label}: practice, longest question: Next is on screen and nothing above moves`, n.top >= 0 && n.bottom <= n.ih && n.y === 0 && await noShift(), `${JSON.stringify(n)} fact bottom ${f.bottom}`);
        await page.waitForTimeout(300);
        await shot('practice-fact');
        await page.evaluate(() => resetTest());
        await startPractice(practice[1]);

        // facts.json missing, broken, or not an object
        for (const [name, reply] of [['missing', { status: 404, body: 'not found' }], ['broken', { status: 200, body: '{"1": {"f": "cut o' }], ['null', { status: 200, body: 'null' }]]) {
            factsReply = reply;
            await page.evaluate(() => { facts = null; });
            await startPractice(practice[0]);
            await page.waitForFunction(() => !factsLoading, null, { timeout: 10000 });
            await answerNow();
            f = await fact(); n = await nextBox();
            check(`${label}: facts.json ${name}: the quiz goes on without a fact`, f.h === 0 && f.text === '' && n.bottom > n.top, JSON.stringify(f));
            await page.evaluate(() => resetTest());
        }
    });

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
