// remember-check: "Remember these?" (2026-12-29). Every database write is stubbed and RECORDED, with its values.
//   1. the card: nothing below 10 answered questions; home stays 659px at 393; on screen without scrolling
//   2. a round, played through the page: picks (due only, worst first miss first), then vs now, end totals, spacing
//   3. the only writes are users/<uid>/remember (signed in) or none (signed out): no records, tests, guesses,
//      question stats, daily, averages; the saved practice test, asked list and practice log don't change
//   4. reworded, changed and deleted questions; late dailies and practice tests count as answered
//   5. device → account merge, later answer wins, nothing leaks to another account; leaving halfway keeps answers
//   6. a normal practice test and a daily after a round look and save as before
// 320/375/393 (WebKit) and 1440 (Chrome). Run it again with CHECK_FONT=Verdana.
//
//   node tools/remember-check.mjs [--port 8851] [--app <index.html>] [--shots <dir>]
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';

const argv = process.argv.slice(2);
const opt = (name, dflt) => { const i = argv.indexOf('--' + name); return i >= 0 && argv[i + 1] ? argv[i + 1] : dflt; };
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = +opt('port', 8851);
const APP = resolve(opt('app', join(ROOT, 'Estimator_Quiz', 'index.html')));
const SHOTS = opt('shots', '');
const URL_ = `http://localhost:${PORT}/Estimator_Quiz/`;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const TODAY = '2026-12-19';
const DAYS = ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04'];   // real scheduled days, read live

const results = [];
const check = (name, ok, detail = '') => { results.push(!!ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail && !ok ? '  (' + detail + ')' : ''}`); };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const server = spawn(process.execPath, [join(ROOT, 'tools', 'fresh-check.mjs'), '--serve', '--port', String(PORT), '--app', APP], { stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((ok, fail) => { server.stdout.once('data', ok); server.once('exit', () => fail(new Error('server did not start'))); });
let pw;
try { pw = await import('playwright'); }
catch { pw = createRequire(join(homedir(), '.claude', 'tools', 'package.json'))('playwright'); }

async function run(browserType, opts, label) {
    const browser = await browserType.launch(browserType.name() === 'chromium' ? { channel: 'chrome' } : {});
    const errors = [];
    let frames = 0;
    const context = await browser.newContext(opts);
    await context.addInitScript(today => { try {
        localStorage.setItem('estimatorQuizTestDate', today);
        localStorage.setItem('estimatorQuizScoringSeen', '999');
    } catch (e) {} }, TODAY);
    const page = await context.newPage();
    page.on('pageerror', e => { if (!/firebaseio\.com\/\.lp\?disconn/.test(e.message)) errors.push(e.message); });
    page.on('websocket', ws => ws.on('framesent', f => { if (/"a":"(p|m|o|om|oc)"/.test(String(f.payload))) frames++; }));
    await page.goto(URL_);
    await page.waitForFunction(() => typeof dailyScoresAll !== 'undefined' && Object.keys(dailyScoresAll).length > 5 && accountReady
        && recordsLoaded && dailyLateLoaded && questions.length > 1000, null, { timeout: 40000 });
    await page.waitForTimeout(1300);
    const part = async (name, fn) => { try { await fn(); } catch (e) { check(`${label}: ${name}`, false, String(e.message).split('\n')[0]); } };
    const shot = async name => { if (SHOTS) { await page.waitForTimeout(250); await page.screenshot({ path: join(SHOTS, `${label}-${name}.png`) }); } };
    const ev = (fn, arg) => page.evaluate(fn, arg);

    // Values of every write, beside the stub's own list of paths
    await ev(() => {
        const R = firebase.database.Reference.prototype;
        window.__vals = [];
        ['set', 'update', 'push', 'remove', 'transaction'].forEach(m => {
            const own = R[m];
            R[m] = function (v) {
                if (m !== 'push' || v !== undefined) window.__vals.push({ op: m, path: decodeURIComponent(String(this).replace(/^https?:\/\/[^/]+/, '')), v: typeof v === 'function' ? 'fn' : v });
                return own.apply(this, arguments);
            };
        });
    });

    // A player: uid (or signed out) with n finished days; guess of each question = answer × factor(i)
    const player = f => ev(async f => {
        document.querySelectorAll('.show').forEach(e => { if (/modal|dialog/.test(e.className)) e.classList.remove('show'); });
        resetTest();
        currentUser = f.uid ? { uid: f.uid, email: 'remember@example.com' } : null;
        accountData = f.uid ? Object.assign({ name: 'Rem Ember' }, f.account || {}) : null;
        accountReady = true;
        friends = [];
        if (!f.keep) {
            localStorage.removeItem('estimatorQuizRemember');
            localStorage.setItem('estimatorQuizPracticeLog', JSON.stringify(f.log || []));
            dailyLocal = {};
            let n = 0;
            for (const date of f.days || []) {
                const list = await loadDailyQuestions(date);
                const guesses = list.map(q => { n++; return q.answer * (f.factors || [1.5])[(n - 1) % (f.factors || [1.5]).length]; });
                const pts = list.map((q, i) => { const live = questions.find(x => String(x._key) === String(q.key)); return calculatePoints(guesses[i], q.answer, (live || q).multiplier || 1, q.text); });
                dailyLocal[date] = { done: true, name: 'Rem Ember', id: f.uid ? 'u_' + f.uid : '-x1', score: pts.reduce((a, b) => a + b, 0), max: 5000, pts, guesses, maxes: [1000, 1000, 1000, 1000, 1000] };
                if (f.late && f.late.includes(date)) { dailyLocal[date].late = true; }
            }
        }
        window.__vals = [];
        renderAccount();
        switchTab('test');
    }, f);
    const intro = async () => { await ev(() => { selectTestMode('estimation', document.querySelector('#test-mode-selection .test-mode-option'), true); window.scrollTo(0, 0); }); await page.waitForTimeout(700); };
    const card = () => ev(() => { const c = document.getElementById('remember-card'); if (!c || !c.offsetHeight) return null; const r = c.getBoundingClientRect(); return { t: r.top, b: r.bottom, l: r.left, r: r.right, ih: innerHeight, iw: innerWidth, text: document.getElementById('remember-desc').textContent, off: c.classList.contains('none-due'), over: document.documentElement.scrollWidth > innerWidth }; });
    const answer = async factor => {
        await ev(f => { const q = testState.shuffledQuestions[testState.currentIndex]; document.getElementById('test-answer').value = String(q.answer * f); submitAnswer(); }, factor);
        if (await ev(() => document.getElementById('ask-dialog').classList.contains('show'))) { await page.click('#ask-dialog-ok'); await page.waitForTimeout(200); await ev(() => submitAnswer()); }
        await page.waitForTimeout(450);
    };
    const next = async () => { await ev(() => nextTapped()); await page.waitForTimeout(250); };
    const vals = () => ev(() => window.__vals.map(w => ({ op: w.op, path: w.path, v: w.v === undefined ? null : w.v })));
    const side = () => ev(() => JSON.stringify({ log: localStorage.getItem('estimatorQuizPracticeLog'), now: localStorage.getItem('estimatorQuizPracticeNow'), asked: askedQuestionIds, avg: trueAverageData, rec: records.length, daily: dailyLocal,
        q: questions.map(q => [q.avgPoints, q.avgCount, q.multiplier]) }));

    await part('few answers', async () => {
        await player({ uid: 'rem1', days: DAYS.slice(0, 1) });
        if (opts.viewport.width === 393) check(`${label}: home is still one screen`, await ev(() => document.documentElement.scrollHeight) <= 659, String(await ev(() => document.documentElement.scrollHeight)));
        await intro();
        check(`${label}: with 5 answered, nothing extra shows`, await card() === null && await ev(() => !!document.getElementById('remember-card')));
        check(`${label}: ... and the start does nothing`, await ev(async () => { startRemember(); await new Promise(r => setTimeout(r, 400)); return !testState.isActive; }));
    });

    await part('a round', async () => {
        // First guesses ×1.02 … ×6: the worst misses are known
        await player({ uid: 'rem1', days: DAYS, factors: [1.02, 6, 1.3, 0.2, 1.1, 2, 0.5] });
        await intro();
        const c = await card();
        check(`${label}: the card shows with 5 questions, on screen`, c && /^5 questions/.test(c.text) && !c.off && c.l >= 0 && c.r <= c.iw && !c.over, JSON.stringify(c));
        check(`${label}: ... without scrolling`, c && (c.b <= c.ih || opts.viewport.width < 390), JSON.stringify(c));
        await shot('card');
        // A saved, unfinished practice test and the rest of the state: must be the same afterwards
        await ev(() => { localStorage.setItem('estimatorQuizPracticeNow', JSON.stringify({ marker: 1 })); });
        const before = await side();
        await ev(() => { window.__vals = []; });
        await page.click('#remember-card');
        await page.waitForTimeout(600);
        // Worked out here from the player's days, not with the page's own ranking
        const picks = await ev(async () => {
            const off = {};
            for (const d of Object.keys(dailyLocal)) (await loadDailyQuestions(d)).forEach((q, i) => { const live = questions.find(x => String(x._key) === String(q.key)); if (live) off[q.key] = Math.abs(Math.log(dailyLocal[d].guesses[i] / q.answer)); });
            return { got: testState.shuffledQuestions.map(q => +off[q._key].toFixed(6)), want: Object.values(off).sort((a, b) => b - a).slice(0, 5).map(v => +v.toFixed(6)) };
        });
        check(`${label}: a tap starts at once, with the five worst first guesses in order`, await ev(() => testState.isActive && testState.isRemember) && picks.got.length === 5 && same(picks.got, picks.want), JSON.stringify(picks));
        await shot('question');
        const heads = [];
        const factors = [1, 1.09, 1.12, 1, 3];   // remembered, remembered, missed, remembered, missed
        for (const f of factors) {
            await answer(f);
            heads.push(await ev(() => { const e = document.getElementById('then-now'); const r = e.getBoundingClientRect(); return { t: e.hidden ? '' : e.textContent, shown: r.height > 0, h: r.height, b: r.bottom, ih: innerHeight, fb: [...document.querySelectorAll('.feedback-row')].some(x => x.offsetHeight > 0), nb: document.getElementById('next-question-btn').getBoundingClientRect().bottom, over: document.documentElement.scrollWidth > innerWidth }; }));
            if (heads.length === 1) await shot('answer');
            await next();
        }
        check(`${label}: then and now after each answer`, heads.every(h => h.shown && /^First time: .+ · Now: .+$/.test(h.t) && !h.over), JSON.stringify(heads.map(h => h.t)));
        check(`${label}: ... on screen with Next, no feedback row`, heads.every(h => !h.fb && h.b <= h.ih && (h.nb <= h.ih || opts.viewport.width < 390)), JSON.stringify(heads));
        const after = await side();
        check(`${label}: averages, asked list, practice log, saved test, records and daily are untouched`, before === after);
        const w = await vals();
        check(`${label}: the only writes are the account's remember list`, w.length === 5 && w.every(x => x.op === 'update' && x.path === '/users/rem1/remember'), JSON.stringify(w.map(x => x.op + ' ' + x.path)));
        const rows = w.flatMap(x => Object.values(x.v));
        check(`${label}: ... within 10% is remembered, further is a miss`, same(rows.map(r => r.s), [1, 1, 0, 1, 0]), JSON.stringify(rows));
        check(`${label}: ... each row is what the rules allow`, rows.every(r => same(Object.keys(r).sort(), ['a', 'g', 's', 't'])));
        const end = await ev(() => ({ title: document.getElementById('final-title').textContent, nums: [...document.querySelectorAll('#remember-numbers .you-num')].map(e => e.textContent), rows: document.querySelectorAll('#score-breakdown .breakdown-item').length,
            seen: ['final-score', 'final-score-label', 'daily-final', 'final-buttons', 'daily-final-buttons', 'daily-compare'].filter(id => document.getElementById(id).offsetHeight > 0), more: document.getElementById('remember-more').offsetHeight > 0, box: document.getElementById('remember-final').getBoundingClientRect().bottom, ih: innerHeight,
            over: document.documentElement.scrollWidth > innerWidth, text: document.getElementById('score-breakdown').textContent }));
        await page.waitForTimeout(400);
        check(`${label}: the end shows then, now and how many`, end.title === 'Remember these?' && end.nums.length === 3 && end.nums[2] === '3 of 5' && Number(end.nums[1].replace(/,/g, '')) > Number(end.nums[0].replace(/,/g, '')), JSON.stringify(end.nums));
        check(`${label}: ... on screen, nothing from the other results, first guesses in the list`, !end.seen.length && end.box <= end.ih && !end.over && (end.text.match(/First time/g) || []).length === 5, JSON.stringify([end.seen, end.box, end.ih]));
        check(`${label}: ... More when more are due`, await ev(() => document.getElementById('remember-more').offsetHeight > 0));
        await ev(() => window.scrollTo(0, 0));
        await shot('end');
    });

    await part('picks', async () => {
        const r = await ev(async () => {
            const items = await rememberHistory(), due = rememberDue(items);
            const off = due.map(i => Math.abs(Math.log(i.first.g / i.q.answer)));
            const st = JSON.parse(localStorage.getItem('estimatorQuizRemember')).u_rem1.q;
            const day = t => rememberDay(t), today = dailyDayIndex(dailyToday());
            const dueIn = Object.keys(st).map(k => { const it = items.find(i => i.key === k); return [st[k].s, it.due - today]; });
            return { n: items.length, due: due.length, sorted: off.every((v, i) => !i || off[i - 1] >= v - 1e-9), dueIn, top: off[0] };
        });
        check(`${label}: the ones just asked are not due, the rest are, worst first`, r.due === r.n - 5 && r.sorted, JSON.stringify(r));
        check(`${label}: remembered or missed: back in a week`, r.dueIn.every(x => x[1] === 7), JSON.stringify(r.dueIn));
        const steps = await ev(async () => {
            const all = JSON.parse(localStorage.getItem('estimatorQuizRemember')), q = all.u_rem1.q, keys = Object.keys(q), today = dailyDayIndex(dailyToday()), out = [];
            for (const s of [2, 3]) { q[keys[0]].s = s; localStorage.setItem('estimatorQuizRemember', JSON.stringify(all)); out.push((await rememberHistory()).find(i => i.key === keys[0]).due - today); }
            q[keys[0]].a += 1; localStorage.setItem('estimatorQuizRemember', JSON.stringify(all)); out.push((await rememberHistory()).find(i => i.key === keys[0]).due - today);
            const item = (await rememberHistory()).find(i => i.key === keys[1]); testState.rememberFor = 'u_rem1';
            const seq = []; for (const f of [1, 1, 1, 2]) { saveRemembered(item.q, item.q.answer * f); seq.push(rememberState().q[keys[1]].s); }
            return { out, seq };
        });
        check(`${label}: then a month, then three; a changed answer starts over`, same(steps.out, [30, 90, 7]), JSON.stringify(steps));
        check(`${label}: steps go up to 3 and a miss goes back to 0`, same(steps.seq, [2, 3, 3, 0]), JSON.stringify(steps.seq));
    });

    await part('you', async () => {
        await ev(() => { switchTab('records'); showRecordsView('you'); });
        await page.waitForTimeout(900);
        const you = await ev(() => { const e = document.getElementById('you-remember'); return { t: e.hidden ? '' : e.textContent, h: e.offsetHeight }; });
        check(`${label}: Records → You: "You remember N of M"`, /^You remember \d+ of (19|20)$/.test(you.t) && you.h > 0 && you.h < 40, JSON.stringify(you));
        await shot('you');
        await player({ uid: 'rem9', days: DAYS });
        await ev(() => { switchTab('records'); showRecordsView('you'); });
        await page.waitForTimeout(700);
        check(`${label}: ... not before a first round`, await ev(() => document.getElementById('you-remember').hidden));
    });

    await part('week', async () => {
        await player({ uid: 'rem2', days: ['2026-12-14', '2026-12-15', '2026-12-16'] });
        await intro();
        const c = await card();
        check(`${label}: nothing from the last 7 days; says when the next ones come`, c && c.off && c.text === 'Next ones Dec. 21', JSON.stringify(c));
        await shot('none-due');
        check(`${label}: ... and a tap does nothing`, await ev(async () => { startRemember(); await new Promise(r => setTimeout(r, 400)); return !testState.isActive; }));
        await player({ uid: 'rem2', days: ['2026-12-01', '2026-12-15', '2026-12-16'] });
        await ev(async () => { const l = dailyLocal['2026-12-01']; l.guesses.length = 3; l.guesses.push(null, null); });
        await intro();
        const c3 = await card();
        check(`${label}: fewer than 5 due: uses what's due`, c3 && /^3 questions/.test(c3.text), JSON.stringify(c3));
    });

    await part('late and practice', async () => {
        await player({ uid: 'rem3', days: DAYS, late: DAYS });
        await intro();
        const c = await card();
        const w = await vals();
        check(`${label}: late dailies count, and wait a week from when they were seen`, c && c.off && c.text === 'Next ones Dec. 26', JSON.stringify(c));
        check(`${label}: ... their days go to the remember list only`, w.length === 1 && w[0].path === '/users/rem3/remember' && same(Object.keys(w[0].v), DAYS.map(d => 'late/' + d)), JSON.stringify(w));
        const r = await ev(async () => {
            const old = Date.parse('2026-11-20T12:00:00'), qs = questions.filter(q => q.answer > 0 && !/percentage/i.test(q.text)).slice(0, 12);
            const P = (q, g) => calculatePoints(g, q.answer, q.multiplier || 1, q.text);
            const log = qs.map((q, i) => ({ k: String(q._key), g: q.answer * 2, p: P(q, q.answer * 2), a: i === 1 ? q.answer * 5 : q.answer, t: old, u: 'rem4' }));
            log.push({ k: '-GoneQuestion', g: 5, p: 5, a: 5, t: old, u: 'rem4' }, { k: '__proto__', g: 5, p: 5, a: 5, t: old, u: 'rem4' });
            log.push({ k: String(questions[50]._key), g: 5, p: 5, a: 5, t: old, u: 'someoneElse' });
            localStorage.setItem('estimatorQuizPracticeLog', JSON.stringify(log));
            // On the account: no answer stored; the second one's points can't come from today's answer
            const b = questions.filter(q => q.answer > 0 && !/percentage/i.test(q.text)).slice(20, 22);
            const tests = { t1: { date: old, answers: [{ k: String(b[0]._key), g: b[0].answer * 1.5, p: P(b[0], b[0].answer * 1.5) }, { k: String(b[1]._key), g: b[1].answer, p: 3 }] } };
            dailyLocal = {}; localStorage.removeItem('estimatorQuizRemember');
            currentUser = { uid: 'rem4', email: 'x' }; accountData = { name: 'R', tests };
            const items = await rememberHistory(), of = q => items.find(i => i.key === String(q._key));
            return { n: items.length, changed: of(qs[1]).first.same, ok: of(qs[0]).first.same, acc: of(b[0]).first.same, accBad: of(b[1]).first.same };
        });
        check(`${label}: practice counts (device and account); deleted ones and other people's don't`, r.n === 14, JSON.stringify(r));
        check(`${label}: a changed answer isn't compared, an unchanged one is`, r.ok && r.acc && !r.changed && !r.accBad, JSON.stringify(r));
        // Play the changed one: no comparison on the answer, and the totals say so
        const shown = await ev(() => { const l = JSON.parse(localStorage.getItem('estimatorQuizPracticeLog')); l.forEach((x, i) => { if (i !== 1) x.g = x.a * 1.2; }); l[1].g = l[1].a * 50; localStorage.setItem('estimatorQuizPracticeLog', JSON.stringify(l)); startRemember(); });
        await page.waitForTimeout(500);
        await answer(1);
        check(`${label}: ... no comparison under that answer`, await ev(() => document.getElementById('then-now').hidden && testState.isRemember));
        for (let i = 0; i < 4; i++) { await next(); await answer(1); }
        await next(); await page.waitForTimeout(400);
        check(`${label}: ... and the end says it isn't in the totals`, /^1 not in the totals: the answer changed\./.test(await ev(() => document.getElementById('remember-note').textContent)), await ev(() => document.getElementById('remember-note').textContent));
        await ev(() => window.scrollTo(0, 0));
        await shot('end-changed');
    });

    await part('signed out, then in', async () => {
        await player({ days: DAYS });
        await intro();
        await page.click('#remember-card'); await page.waitForTimeout(500);
        await answer(1); await next(); await answer(1);
        await ev(() => switchTab('records')); await page.waitForTimeout(400);
        const a = await ev(() => ({ all: JSON.parse(localStorage.getItem('estimatorQuizRemember')), active: testState.isActive, asked: document.getElementById('ask-dialog').classList.contains('show') }));
        check(`${label}: signed out: kept on the device, nothing written`, Object.keys(a.all.device.q).length === 2 && (await vals()).length === 0, JSON.stringify(a.all));
        check(`${label}: leaving halfway asks nothing and keeps the answers`, !a.active && !a.asked);
        const m = await ev(() => {
            const keys = Object.keys(JSON.parse(localStorage.getItem('estimatorQuizRemember')).device.q), dev = JSON.parse(localStorage.getItem('estimatorQuizRemember')).device.q;
            // The account: an older, further step for one; a newer miss for the other; one more only it has
            const remember = { q: { [keys[0]]: { t: dev[keys[0]].t - 9e8, s: 2, g: 1, a: dev[keys[0]].a }, [keys[1]]: { t: dev[keys[1]].t + 5, s: 0, g: 1, a: dev[keys[1]].a }, only: { t: 5, s: 1, g: 1, a: 1 } } };
            currentUser = { uid: 'rem5', email: 'x' }; accountData = { name: 'R', remember }; window.__vals = [];
            syncRememberWithAccount(); syncRememberWithAccount();
            const all = JSON.parse(localStorage.getItem('estimatorQuizRemember'));
            const first = window.__vals.slice();
            currentUser = { uid: 'rem6', email: 'x' }; accountData = { name: 'S' }; window.__vals = [];
            syncRememberWithAccount();
            const q6 = JSON.parse(localStorage.getItem('estimatorQuizRemember')).u_rem6.q, w6 = window.__vals.length;
            currentUser = null; accountData = null;
            return { keys, s: keys.map(k => all.u_rem5.q[k].s), only: !!all.u_rem5.q.only, dev: !!all.device, w: first.map(x => [x.path, Object.keys(x.v)]), other: Object.keys(q6).length, w6, out: Object.keys(rememberState().q).length };
        });
        check(`${label}: signing in merges: the later answer decides, progress isn't lost`, same(m.s, [2, 0]) && m.only && !m.dev, JSON.stringify(m));
        check(`${label}: ... sends only the difference, once`, m.w.length === 1 && m.w[0][0] === '/users/rem5/remember' && same(m.w[0][1], ['q/' + m.keys[0]]), JSON.stringify(m.w));
        check(`${label}: another account on this device gets none of it, nor does signed out`, m.other === 0 && m.w6 === 0 && m.out === 0, JSON.stringify(m));
        const p = await ev(() => { localStorage.setItem('estimatorQuizPracticeLog', JSON.stringify([{ k: 'a', g: 1, p: 1, a: 1, t: 1 }])); currentUser = { uid: 'rem5' }; accountData = { name: 'R' }; syncRememberWithAccount(); return JSON.parse(localStorage.getItem('estimatorQuizPracticeLog'))[0].c; });
        check(`${label}: practice given signed out belongs to the first account that signs in`, p === 'rem5', p);
    });

    await part('account changes halfway', async () => {
        await player({ uid: 'rem7', days: DAYS });
        await ev(() => startRemember()); await page.waitForTimeout(500);
        await ev(() => { currentUser = { uid: 'rem8', email: 'x' }; accountData = { name: 'T' }; window.__vals = []; });
        await answer(1);
        check(`${label}: another account signed in halfway gets nothing`, (await vals()).length === 0 && await ev(() => !(JSON.parse(localStorage.getItem('estimatorQuizRemember')) || {}).u_rem8));
    });

    await part('normal test after', async () => {
        await player({ uid: 'rem1', days: DAYS });
        await ev(() => startRemember()); await page.waitForTimeout(500);
        for (let i = 0; i < 5; i++) { await answer(1); await next(); }
        await ev(() => resetTest());
        await intro();
        await ev(() => { document.getElementById('player-name').value = 'Rem Ember'; selectedTestLength = 5; window.__vals = []; startTest(); });
        await page.waitForTimeout(400);
        const st = await ev(() => ({ on: testState.isActive, rem: testState.isRemember, cls: document.body.classList.contains('remembering'), n: testState.shuffledQuestions.length }));
        for (let i = 0; i < st.n; i++) {
            await answer(1.5);
            if (!i) check(`${label}: a practice test after it: no then/now, feedback is back`, await ev(() => document.getElementById('then-now').hidden && [...document.querySelectorAll('.feedback-row')].some(x => x.offsetHeight > 0)));
            await next();
        }
        const w = await vals(), test = w.find(x => /^\/users\/rem1\/tests/.test(x.path)), rec = w.find(x => /^\/records/.test(x.path));
        check(`${label}: ... it counts as before, records unchanged in shape`, st.on && !st.rem && !st.cls && w.filter(x => /^\/guesses/.test(x.path)).length === st.n && rec && rec.v.answers.every(a => same(Object.keys(a), ['k', 'g', 'p'])), JSON.stringify(w.map(x => x.path)));
        check(`${label}: ... and the account's copy keeps the answer`, test && test.v.answers.every(a => typeof a.a === 'number'), JSON.stringify(test));
        const e = await ev(() => ({ score: document.getElementById('final-score').offsetHeight > 0, btn: document.getElementById('final-buttons').offsetHeight > 0, rem: document.getElementById('remember-final').offsetHeight }));
        check(`${label}: ... with its own results screen`, e.score && e.btn && !e.rem, JSON.stringify(e));
        await ev(() => { resetTest(); showDailyResults('2026-12-01'); });
        await page.waitForTimeout(300);
        check(`${label}: ... and a daily's results are as before`, await ev(() => document.getElementById('final-score').offsetHeight > 0 && document.getElementById('daily-final').offsetHeight > 0 && !document.getElementById('remember-final').offsetHeight));
    });

    check(`${label}: no page errors`, errors.length === 0, errors.slice(0, 3).join(' | '));
    check(`${label}: no database writes reached the server`, frames === 0, String(frames));
    await browser.close();
}

try {
    const phone = (width, height) => ({ ...pw.devices['iPhone 13'], viewport: { width, height } });
    await run(pw.webkit, phone(393, 659), '393');
    await run(pw.webkit, phone(375, 553), '375');
    await run(pw.webkit, phone(320, 568), '320');
    await run(pw.chromium, { viewport: { width: 1440, height: 900 } }, '1440');
} finally { server.kill(); }
const failed = results.filter(r => !r).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
