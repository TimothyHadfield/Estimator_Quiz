// review-check: the fixes from the independent review (2026-12-28). Phone (WebKit 393×659) and laptop
// (Chrome 1440×900), all writes stubbed:
//   1. a double tap on "Next Question" types nothing into the next answer; the pad works right after
//   2. a near-perfect guess says "2% high", never "1× high"
//   3. the Records rows (Leaderboard | Friends | You, the filter, the date) fit on one line, 320 to 430 px
//   4. the browser's Back (iPhone back swipe) goes to the previous screen in the app, daily progress kept; from
//      home it leaves the site; the app's own buttons leave no stale entries; a random walk keeps history right
//   5. a score sent late: on the board up to 7 days after its day (as the rules allow), after that a late play
//   6. every phone screen at 393 and 375, in Segoe UI and in Verdana (what iPhones show): nothing wrapped or cut
//      that shouldn't be, no sideways scroll, home and Records not scrolling, all questions with Submit on screen
// The rules themselves:tools/score-rules-check.mjs.
//
//   node tools/review-check.mjs [--port 8831] [--app <index.html>] [--shots <dir>] [--url <live app url>]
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

async function run(browserType, opts, label, phone) {
    const browser = await browserType.launch(browserType.name() === 'chromium' ? { channel: 'chrome' } : {});
    const context = await browser.newContext(opts);
    await context.addInitScript(today => { try {
        if (!location.protocol.startsWith('http')) return;
        if (!localStorage.getItem('__reviewCheck')) { localStorage.clear(); localStorage.setItem('__reviewCheck', '1'); localStorage.setItem('estimatorQuizName', 'Review'); }
        localStorage.setItem('estimatorQuizTestDate', today);
    } catch (e) {} }, TODAY);
    if (LIVE) {
        await context.route(u => u.href.split(/[?#]/)[0].replace(/index\.html$/, '') === URL_.replace(/index\.html$/, ''), async route => {
            const res = await route.fetch();
            const body = (await res.text()).replace('firebase-auth-compat.js"></script>', 'firebase-auth-compat.js"></script>\n' + STUB);
            await route.fulfill({ response: res, body, headers: Object.assign({}, res.headers(), { 'cache-control': 'no-store' }) });
        });
    }
    let page;
    const errors = [];
    let writes = 0;
    const newPage = async () => {
        if (page) await page.close();
        page = await context.newPage();
        page.on('pageerror', e => { if (!/firebaseio\.com\/\.lp\?disconn/.test(e.message)) errors.push(e.message); });
        page.on('websocket', ws => ws.on('framesent', f => { if (/"a":"(p|m|o|om|oc)"/.test(String(f.payload))) writes++; }));
        await page.goto('about:blank');
    };
    // Loaded, with fixed scores: Ada played the last days, you only 12-18 (real row shapes)
    const ready = async () => {
        await page.waitForFunction(() => typeof dailyScoresAll !== 'undefined' && Object.keys(dailyScoresAll).length > 5 && accountReady
            && typeof questions !== 'undefined' && questions.length > 1000, null, { timeout: 40000 });
        await page.waitForTimeout(700);
        await page.evaluate(() => {
            database.ref('dailyScores').off();
            database.ref('dailyLate').off();
            document.querySelectorAll('.report-modal.show').forEach(m => m.classList.remove('show'));
            const pts = [900, 850, 700, 400, 1000], g = [10, 20, 30, 40, 50], maxes = [1000, 1000, 1000, 1000, 1000];
            dailyScoresAll = Object.fromEntries(['2026-12-16', '2026-12-17', '2026-12-18'].map(d => [d, { '-ada': { name: 'Ada', score: 3850, pts, g } }]));
            dailyScoresAll['2026-12-18']['-me18'] = { name: 'Review', score: 2000, pts: [400, 400, 400, 400, 400], g };
            dailyLateAll = {};
            if (!dailyLocal['2026-12-18']) {
                dailyLocal['2026-12-18'] = { done: true, name: 'Review', id: '-me18', score: 2000, max: 5000, pts: [400, 400, 400, 400, 400], guesses: g, maxes };
                saveDailyLocal();
            }
            friends = ['n_ada'];
            renderDailyCard();
            renderRecords();
            renderFriends();
        });
        await page.waitForTimeout(200);
    };
    const open = async () => { await newPage(); await page.goto(URL_); await ready(); };
    const part = async (name, fn) => { try { await fn(); } catch (e) { check(`${label}: ${name}`, false, String(e.message).split('\n')[0]); } };
    const shot = async name => { if (SHOTS) await page.screenshot({ path: join(SHOTS, `${label}-${name}.png`) }); };
    const settle = () => page.waitForTimeout(350);

    // What is on screen, read from the page itself
    const screen = () => page.url().startsWith('about:') ? Promise.resolve('LEFT') : page.evaluate(phone => {
        const seen = id => { const el = document.getElementById(id); return !!el && !!el.getClientRects().length; };
        const panel = document.querySelector('.login-modal.show, .report-modal.show');
        const out = [];
        for (const [id, name] of [['test-mode-selection', 'home'], ['daily-intro', 'intro'], ['daily-archive', 'archive'], ['test-intro', 'practice'],
            ['test-question-container', 'quiz'], ['final-results', 'results'], ['info-tab', 'info']]) if (seen(id)) out.push(name);
        if (seen('records-tab')) out.push(seen('compare-view') ? 'compare' : seen('q-breakdown') ? 'question' : seen('you-view') ? 'you'
            : seen('friends-view') ? (document.querySelector('#friends-scroll .qb-title') ? 'friend' : 'friends') : 'board');
        if (panel) out.push('+' + panel.id);
        return out.join(' ');
    }, phone);
    const side = s => phone ? s : `${s} board`;   // the laptop has the board beside the quiz
    const at = async (name, want) => { const got = await screen(); check(`${label}: ${name}`, got === want, got === want ? got : `${got}, not ${want}`); };
    const back = async () => { await page.goBack({ timeout: 6000 }).catch(() => {}); await settle(); };
    const forward = async () => { await page.goForward({ timeout: 6000 }).catch(() => {}); await settle(); };
    const press = async sel => { const el = page.locator(sel).first(); await (phone ? el.tap() : el.click()); await settle(); };
    const answer = async factor => {
        const value = await page.evaluate(f => String(Math.round(testState.shuffledQuestions[testState.currentIndex].answer * f * 1000) / 1000), factor || 1.5);
        await page.waitForTimeout(450);
        if (phone) for (const c of value) await page.locator(`#number-pad [data-key="${c}"]`).tap();
        else await page.fill('#test-answer', value);
        await press('#submit-answer-btn');
        return value;
    };
    const next = async () => { await page.waitForTimeout(450); await press('#next-question-btn'); };
    const records = async () => { if (phone) await press('.tab-btn[onclick*="records"]'); };

    // ---- 1 and 2: the pad and "2% high", on a real daily
    await open();
    await part('double tap', async () => {
        await press('#daily-card-btn');
        await press('#daily-intro .btn-primary');
        await answer(1.02);
        const said = await page.evaluate(() => [document.getElementById('correct-answer-value').textContent, testState.answers[0]]);
        const real = Math.round((said[1].userAnswer / said[1].correctAnswer - 1) * 100);
        check(`${label}: a guess 2% over says so`, real === 2 && /\(2% high\)$/.test(said[0]), said[0]);
        if (phone) {
            await page.waitForTimeout(450);
            for (let q = 0; q < 2; q++) {   // twice: two questions' layouts
                const b = await page.locator('#next-question-btn').boundingBox();
                const x = b.x + b.width / 2, y = b.y + b.height / 2;
                await page.touchscreen.tap(x, y);
                await page.touchscreen.tap(x, y);
                await page.waitForTimeout(100);
                const s = await page.evaluate(([x, y]) => ({ value: document.getElementById('test-answer').value, i: testState.currentIndex,
                    key: (document.elementFromPoint(x, y).closest('[data-key]') || { dataset: {} }).dataset.key }), [x, y]);
                check(`${label}: double tap on Next types nothing (question ${s.i + 1}, key ${s.key || 'none'} is under it)`, s.value === '' && s.i === q + 1, `"${s.value}"`);
                await page.evaluate(() => { document.getElementById('test-answer').value = ''; });
                await page.waitForTimeout(400);
                await page.locator('#number-pad [data-key="7"]').tap();
                check(`${label}: the pad types right after`, await page.inputValue('#test-answer') === '7', await page.inputValue('#test-answer'));
                await page.locator('#number-pad [data-key="back"]').tap();
                await answer();
                await page.waitForTimeout(450);
            }
        }
    });

    await part('miss text', async () => {
        const cases = [[102, 100, '2% high'], [98, 100, '2% low'], [104.9, 100, '5% high'], [18666000000, 18300000000, '2% high'], [100.4, 100, '0.4% high'],
            [100.96, 100, '1% high'], [40100001, 40100000, '<0.1% high'], [100, 100, 'exact'], [105, 100, '1.1× high'], [130, 100, '1.3× high'], [40, 100, '2.5× low'], [957e9, 957, '1,000,000,000× high'], [0, 100, '']];
        const got = await page.evaluate(cs => cs.map(c => missText(c[0], c[1], 'How many?')), cases);
        const bad = cases.filter((c, i) => got[i] !== c[2]).map((c, i) => `${c[0]} for ${c[1]}: ${got[cases.indexOf(c)]}`);
        check(`${label}: how far off, ${cases.length} cases`, !bad.length, bad.join('; '));
        check(`${label}: percentage questions still say points`, await page.evaluate(() => missText(52, 50, 'What percentage?')) === '2 pts high');
        const ones = await page.evaluate(() => { let n = 0; for (let g = 900; g <= 1100; g++) if (/^1× |^0% /.test(missText(g, 1000, ''))) n++; return n; });
        check(`${label}: never "1×" or "0%"`, ones === 0, String(ones));
    });

    // ---- 3: the switch at narrow widths
    if (phone) await part('switch', async () => {
        await page.evaluate(() => { resetTest(); switchTab('records'); showRecordsView('board'); });
        for (const width of [320, 360, 375, 390, 392, 393, 430]) {
            await page.setViewportSize({ width, height: 659 });
            await page.waitForTimeout(150);
            const m = await page.evaluate(() => {
                const box = document.getElementById('records-switch').getBoundingClientRect();
                const section = document.getElementById('estimation-records-section'), s = section.getBoundingClientRect(), css = getComputedStyle(section);
                const buttons = [...document.querySelectorAll('#records-switch button')];
                return { w: Math.round(box.width * 10) / 10, over: Math.round(box.right - (s.right - parseFloat(css.paddingRight))), h: Math.round(box.height),
                    cut: buttons.some(b => b.scrollWidth > b.clientWidth + 1), pad: getComputedStyle(buttons[0]).paddingLeft, font: getComputedStyle(buttons[0]).fontSize,
                    gap: Math.min(...buttons.map(b => { const r = document.createRange(); r.selectNodeContents(b); return (b.getBoundingClientRect().width - r.getBoundingClientRect().width) / 2; })) };
            });
            check(`${label}: ${width}px: the switch fits its box, one line, room around each word`, m.over <= 0 && !m.cut && m.h < 45 && m.gap >= 5, JSON.stringify(m));
            // Day | All-time | Practice + Friends, and ‹ date ›: in this laptop's font and in Verdana (what
            // iPhones show, about 20% wider)
            for (const font of ['', 'Verdana']) {
                const r = await page.evaluate(font => {
                    let st = document.getElementById('__font');
                    if (!st) { st = document.createElement('style'); st.id = '__font'; document.head.appendChild(st); }
                    st.textContent = font ? `body, button, select { font-family: ${font} !important; }` : '';
                    const card = document.getElementById('estimation-records-section').getBoundingClientRect();
                    const text = e => { const g = document.createRange(); g.selectNodeContents(e); return g.getBoundingClientRect(); };
                    const rect = id => document.getElementById(id).getBoundingClientRect();
                    const words = [...document.querySelectorAll('#lb-mode button')].concat(document.getElementById('lb-friends'));
                    const side = Math.min(...words.map(b => { const t = text(b), q = b.getBoundingClientRect(); return Math.min(t.left - q.left, q.right - t.right); }));
                    const mode = rect('lb-mode'), fr = rect('lb-friends'), prev = rect('lb-prev'), next = rect('lb-next');
                    const sel = document.getElementById('leaderboard-view'), css = getComputedStyle(sel), cv = document.createElement('canvas').getContext('2d');
                    cv.font = css.font;
                    // the widest day there can be, not just the one showing
                    const days = DAILY_MONTHS.map(m => `Today · ${m} 28, 2026`), need = Math.max(...days.map(d => cv.measureText(d).width));
                    const extra = days.map(d => sel.appendChild(new Option(d, d)));
                    const room = sel.getBoundingClientRect().width - 2 - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight);
                    extra.forEach(o => o.remove());
                    const n = v => Math.round(v * 10) / 10;
                    return { side: n(side), modeH: n(mode.height), frH: n(fr.height), inside: Math.min(mode.left, prev.left) - card.left >= 12 && card.right - Math.max(fr.right, next.right) >= 12,
                        inMode: n(Math.min(text(words[0]).left - mode.left, mode.right - text(words[2]).right)), dateRoom: n(room), dateNeeds: n(need), step: n(prev.width),
                        look: [css.font.split(' ')[0], css.padding, getComputedStyle(words[0]).padding, getComputedStyle(words[0]).fontSize, getComputedStyle(words[3]).padding].join(' / '),
                        wide: document.documentElement.scrollWidth > innerWidth };
                }, font);
                const f = font || 'Segoe UI';
                check(`${label}: ${width}px ${f}: Day | All-time | Practice and Friends on one line, nothing cut`, r.modeH < 36 && r.frH < 36 && r.side >= 3.5 && r.inMode >= 3.5 && r.inside && !r.wide, JSON.stringify(r));
                check(`${label}: ${width}px ${f}: the whole date shows`, r.dateRoom >= r.dateNeeds - 1, `${r.dateRoom} for ${r.dateNeeds}`);
                if ([320, 360, 375, 393].includes(width)) await shot(`switch-${width}${font && '-verdana'}`);
            }
            await page.evaluate(() => { document.getElementById('__font').textContent = ''; });
        }
        await page.setViewportSize({ width: 393, height: 659 });
        await page.evaluate(() => switchTab('test'));
    });

    // ---- 6: every phone screen in both fonts. An iPhone has no Segoe UI (this laptop's font) and shows Verdana,
    // about 20% wider. `sels` = must stay on one line and uncut; the page never wider than the screen.
    if (phone) for (const width of [393, 375]) for (const font of ['Segoe UI', 'Verdana']) await part(`${width}px ${font}`, async () => {
        const is = (name, ok, detail) => check(`${label}: ${width}px ${font}: ${name}`, ok, detail);
        const file = name => `fit-${width}-${font === 'Verdana' ? 'verdana' : 'segoe'}-${name.replace(/\W+/g, '-').slice(0, 28)}`;
        await open();
        await page.setViewportSize({ width, height: 659 });   // (after open: a new page starts at 393)
        await page.evaluate(font => {
            const st = document.createElement('style');
            st.textContent = `body, button, select, input, textarea { font-family: ${font} !important; }`;
            document.head.appendChild(st);
            window.dispatchEvent(new Event('resize'));
            const g = [478500, 20.5, 1937, 4100000, 50], pts = [870.4, 455, 999.9, 12.3, 230], maxes = [1000, 1000, 1000, 1000, 1000], days = {};
            for (let i = 1; i <= 72; i++) days[new Date(Date.UTC(2026, 11, 19 - i)).toISOString().slice(0, 10)] = i;
            dailyLocal = Object.fromEntries(Object.entries(days).map(([d, i]) => [d, { done: true, name: 'Review', id: '-me' + d, score: 2567.6, max: 5000, pts, guesses: g, maxes }]));
            const row = (name, score, p) => ({ name, score, pts: p, g });
            dailyScoresAll = Object.fromEntries(Object.entries(days).filter(([, i]) => i < 43).map(([d, i]) => [d, { '-ada': i % 2 ? row('Alexander Smith', 3850.4, [900, 850, 700, 400.4, 1000]) : row('Alexander Smith', 1500, [300, 300, 300, 300, 300]),
                '-bo': row('Bo', 4100, [900, 900, 900, 400, 1000]), ['-me' + d]: row('Review', 2567.6, pts) }]));
            dailyScoresAll[dailyToday()] = Object.fromEntries([...Array(12)].map((_, i) => ['-p' + i, row('Pal ' + i, 1000, [200, 200, 200, 200, 200])]));
            dailyLateAll = {};
            friends = Array.from({ length: 12 }, (_, i) => 'n_pal ' + i);
            localStorage.removeItem('estimatorQuizNotesDismissed');
            renderDailyCard(); renderHomeNote();
            // What is wrong with these elements: nothing when each is on one line, uncut and inside the screen
            window.__bad = sels => [...document.querySelectorAll(sels)].filter(e => e.getClientRects().length && e.textContent.trim()).map(e => {
                const r = document.createRange(); r.selectNodeContents(e);
                const rects = [...r.getClientRects()].filter(b => b.width > 0), left = Math.min(...rects.map(b => b.left)), right = Math.max(...rects.map(b => b.right));
                const lines = [...new Set(rects.map(b => Math.round(b.bottom)))].sort((a, b) => a - b).filter((b, i, all) => !i || b - all[i - 1] > 8).length;
                let cut = left < -0.5 || right > innerWidth + 0.5;
                for (let p = e; p && p !== document.body; p = p.parentElement) {
                    const b = p.getBoundingClientRect();
                    if ((getComputedStyle(p).overflowX !== 'visible' || p.matches('.btn, .records-section')) && (right > b.right + 1 || left < b.left - 1)) cut = true;
                }
                return lines > 1 || cut ? `"${e.textContent.trim().slice(0, 40)}" ${lines > 1 ? lines + ' lines' : 'cut'}` : '';
            }).filter(Boolean);
            window.__page = () => ({ w: document.documentElement.scrollWidth, h: document.documentElement.scrollHeight });
        }, font);
        // fits = the whole page is on screen, no scrolling
        const see = async (name, sels, fits) => {
            await page.waitForTimeout(250);
            const r = await page.evaluate(sels => ({ bad: __bad(sels), n: document.querySelectorAll(sels).length, page: __page() }), sels);
            is(name, r.n > 0 && !r.bad.length && r.page.w <= width && (!fits || r.page.h <= 659), JSON.stringify({ bad: r.bad.slice(0, 4), n: r.n, page: r.page }));
            await shot(file(name));
        };
        const HOME = '#daily-card-number, #daily-card-extra, #daily-card-btn, #home-past-btn, .tab-btn, .mode-name, #home-note-action';
        // (the date part of the card's title may take its own line)
        await see('home, 72-day streak and 12 friends', HOME, true);
        await page.evaluate(() => { dailyLocal[dailyToday()] = { done: false, name: 'Review', pts: [400, 300], guesses: [1, 2], maxes: [1000, 1000] }; renderDailyCard(); });
        await see('home with Continue', HOME, true);
        const gap = await page.evaluate(() => { const r = document.createRange(); r.selectNodeContents(document.getElementById('daily-card-number'));
            return Math.round(document.getElementById('daily-card-btn').getBoundingClientRect().left - r.getBoundingClientRect().right); });
        is('the date is clear of the Continue button', gap >= 0, `${gap}px`);
        await page.evaluate(() => { dailyLocal[dailyToday()] = { done: true, name: 'Review', id: '-t', score: 2567.6, max: 5000, pts: [870.4, 455, 999.9, 12.3, 230], guesses: [1, 2, 3, 4, 5], maxes: [1000, 1000, 1000, 1000, 1000] }; renderDailyCard(); });
        await see('home, played today', HOME, true);

        // Every question there is: Submit on screen. The longest ones answered, with the longest fact: Next on screen
        const q = await page.evaluate(() => {
            const bottom = id => { const e = document.getElementById(id); return e.offsetHeight ? Math.round(e.getBoundingClientRect().bottom) : 0; };
            const show = q => { Object.assign(testState, { playerName: 'Review', currentIndex: 0, answers: [], totalScore: 0, isActive: true, isDaily: false, selectedCategory: 'all', shuffledQuestions: [q, q] }); displayCurrentQuestion(); };
            hideTestScreens();
            document.getElementById('test-question-container').style.display = 'block'; document.body.classList.add('answering');
            const text = document.getElementById('current-question-text');
            const all = questions.map(q => { show(q); return { q, submit: Math.max(bottom('submit-answer-btn'), bottom('number-pad')), scroll: document.documentElement.scrollHeight - innerHeight, size: parseFloat(getComputedStyle(text).fontSize) }; });
            const f = 'The tower grows by up to 15 cm in summer because its iron expands in the heat, and it leans very slightly away from the sun on hot days too.';
            const long = all.slice().sort((a, b) => b.q.text.length - a.q.text.length).slice(0, 60).map(({ q }) => {
                show(q); facts = { [String(q._key)]: { f, s: 'https://en.wikipedia.org/wiki/Estimation' } };
                document.getElementById('test-answer').value = String(q.answer * 1.5); submitAnswer();
                if (document.getElementById('ask-dialog').classList.contains('show')) closeAsk(true);
                return bottom('next-question-btn');
            });
            const worst = Math.max(...all.map(x => x.submit));
            show(all.find(x => x.submit === worst).q);
            return { n: all.length, submit: worst, off: all.filter(x => x.submit > innerHeight).length, scroll: all.filter(x => x.scroll > 0).length, smallest: Math.min(...all.map(x => x.size)), next: Math.max(...long), sure: Math.min(...long) };
        });
        is('every question fits, Submit on screen', q.n > 2000 && q.off === 0 && q.scroll === 0 && q.submit > 300 && q.smallest >= 15, JSON.stringify(q));
        is('Next on screen after the longest questions, longest fact', q.sure > 0 && q.next <= 659, `${q.next}px`);
        await shot(file('long question'));
        await page.evaluate(() => { const q = Object.assign({}, questions[0], { answer: 10000 }); testState.shuffledQuestions = [q, q]; testState.answers = []; displayCurrentQuestion(); document.getElementById('test-answer').value = '15000'; submitAnswer(); });
        await see('the answer line', '.correct-answer, #points-earned, #next-question-btn');
        await page.evaluate(() => { nextQuestion(); document.getElementById('test-answer').value = '15000'; submitAnswer(); nextQuestion(); });
        await see('practice results', '#final-title, #final-buttons .btn');
        await page.evaluate(() => { resetTest(); friends = ['n_alexander smith', 'n_bo']; openDailyArchive(); });
        await see('past quizzes', '#daily-archive h2, #archive-tools button, .archive-date');
        await page.evaluate(() => { dailyFrom = 'archive'; showDailyResults('2026-12-18'); });
        await page.waitForSelector('.cmp-g');
        await see('daily results, compare', '#final-title, #daily-final-buttons .btn, #daily-compare .cmp-g, #daily-compare .cmp-p, #daily-compare .cmp-total td');
        await page.evaluate(() => { resetTest(); switchTab('records'); showRecordsView('board'); setLeaderboardView('2026-12-18'); renderRecords(); });
        const LB = '#records-switch button, #lb-mode button, #lb-friends, #leaderboard .rank, #leaderboard .leaderboard-name, #leaderboard .leaderboard-score, .day-q-avg, .lb-links button, #signin-warning';
        await see('a day on the leaderboard', LB, true);
        await page.evaluate(() => setLeaderboardMode('average'));
        await see('all-time', LB.replace('#leaderboard .leaderboard-name, ', ''), true);   // (real names, up to 20 letters)
        await page.evaluate(() => setLeaderboardMode('practice'));
        await see('practice board', LB.replace('#leaderboard .leaderboard-name, ', ''), true);
        await page.evaluate(() => { setLeaderboardMode('day'); showRecordsView('friends'); });
        await see('friends', '#records-switch button, .friends-list .leaderboard-name, .friends-list .leaderboard-score', true);
        await page.evaluate(() => openHeadToHead('n_alexander smith'));
        await see('head to head', '.qb-back, #friends-scroll .you-num, #friends-scroll .you-num-label, .h2h-day span, .h2h-lines div', true);
        await page.evaluate(() => openCompare('2026-12-17', 'friends'));
        await page.waitForSelector('#compare-scroll .cmp-g');
        await see('compare', '#compare-view .qb-back, #compare-scroll .cmp-g, #compare-scroll .cmp-p, #compare-scroll .cmp-total td', true);
        await page.evaluate(() => { closeCompare(); showRecordsView('you'); });
        await page.waitForTimeout(600);
        await see('You', '#you-numbers .you-num, #you-numbers .you-num-label, .you-group-switch button, .you-bar-value, #you-daily-chart text, #you-side-chart text', true);
        await page.evaluate(() => { showRecordsView('board'); switchTab('info'); });
        await see('Info', '#info-tab h2, #score-curve text');
        await page.evaluate(() => { switchTab('test'); openAccountModal(); });
        await see('account', '#account-modal button', true);
        await page.evaluate(() => { closeAccountModal(); document.getElementById('report-modal').classList.add('show'); });
        await see('report', '#report-modal .btn', true);
        await page.evaluate(() => document.getElementById('report-modal').classList.remove('show'));
    });
    if (phone) await page.setViewportSize({ width: 393, height: 659 });

    // ---- 4: Back
    await part('daily and Back', async () => {
        await page.evaluate(() => { localStorage.removeItem('estimatorQuizDaily'); });
        await open();
        await at('starts on home', side('home'));
        await press('#daily-card-btn');
        await at('Play opens the start screen', side('intro'));
        await back();
        await at('Back from the start screen: home', side('home'));
        await press('#daily-card-btn');
        await press('#daily-intro .btn-primary');
        await answer();
        await next();
        await answer();
        await shot('back-0-quiz');
        await back();
        await at('Back during the daily: home', side('home'));
        const card = await page.evaluate(() => document.getElementById('daily-card').innerText.replace(/\s+/g, ' '));
        check(`${label}: the daily's 2 answers are kept`, /Continue/.test(card) && /2 of 5 answered/.test(card), card);
        await shot('back-1-home');
        await back();
        await at('Back from home leaves the site', 'LEFT');
        await page.goto(URL_);
        await ready();
        await press('#daily-card-btn');
        check(`${label}: it continues at question 3`, /^Question 3 of 5/.test(await page.evaluate(() => document.getElementById('question-num').textContent)));
        for (let i = 0; i < 3; i++) { await answer(); await next(); }
        await at('results at the end', side('results'));
        await back();
        await at('Back from the results: home, not the quiz', side('home'));
        await forward();
        await at('Forward: the results again', side('results'));
        if (phone) {
            await records();
            await at('to Records', 'board');
            await back();
            await at('Back from Records: the results I came from', 'results');
        }
        await press('#daily-final-buttons .btn');
        await at('Done: home', side('home'));
        await back();
        await at('one Back leaves', 'LEFT');
    });

    await part('past quizzes and Back', async () => {
        await open();
        await press('#home-past-btn');
        await press('#daily-archive-list li[data-date="2026-12-15"]');
        await at('a past day opens', side('intro'));
        await press('#daily-intro .btn-primary');
        await answer();
        await back();
        await at('Back from a past day\'s quiz: the list', side('archive'));
        check(`${label}: that day says Continue`, /Continue/.test(await page.evaluate(() => document.querySelector('#daily-archive-list li[data-date="2026-12-15"]').innerText)));
        await back();
        await at('Back from the list: home', side('home'));
        await press('#home-past-btn');
        await press('#daily-archive .btn-secondary');
        await at('the app\'s own Back: home', side('home'));
        await back();
        await at('and then Back leaves (no stale entry)', 'LEFT');
    });

    await part('Records and Back', async () => {
        await open();
        const L = s => phone ? s : `home ${s}`;
        await records();
        await press('#records-switch-friends');
        await press('#friends-scroll .friends-list li');
        await at('a friend', L('friend'));
        await press('.h2h-day');
        await at('one shared day', L('compare'));
        await shot('back-2-compare');
        await back(); await at('Back: the friend', L('friend'));
        await press('.h2h-todo');
        await at('one of their days', side('intro').replace('board', 'friend'));
        await back(); await at('Back: the friend again', L('friend'));
        await back(); await at('Back: the friends list', L('friends'));
        await back(); await at('Back: the leaderboard', L('board'));
        await page.evaluate(() => { setLeaderboardView('2026-12-18'); renderRecords(); });
        await press('#day-q-avgs .day-q-cell');
        await at('a question\'s guesses', L('question'));
        await back(); await at('Back: the leaderboard', L('board'));
        if (phone) { await back(); await at('Back: home', 'home'); }
        await back(); await at('Back leaves', 'LEFT');
    });

    await part('practice and Back', async () => {
        await open();
        await press('.test-mode-option');
        await press('#test-intro .btn-primary');
        await answer();
        await back();
        await at('Back during a practice test asks first', side('quiz') + ' +ask-dialog');
        await shot('back-3-ask');
        await press('#ask-dialog-cancel');
        await at('Stay stays', side('quiz'));
        check(`${label}: with its answer`, await page.evaluate(() => testState.isActive && testState.answers.length === 1));
        await back();
        await back();
        await at('Back on the question closes it, the test stays', side('quiz'));
        await back();
        await press('#ask-dialog-ok');
        await at('Leave leaves', side('home'));
        await back();
        await at('then Back leaves the site', 'LEFT');
        // An unfinished test: Back on "Continue your test?" is neither answer
        await page.goto(URL_);
        await ready();
        await press('.test-mode-option');
        await press('#test-intro .btn-primary');
        await answer();
        await page.reload();
        await ready();
        await at('after a reload: home', side('home'));
        await press('.test-mode-option');
        await at('it offers to continue', side('home') + ' +ask-dialog');
        await back();
        await at('Back just closes that', side('home'));
        check(`${label}: and the test is still there`, await page.evaluate(() => !!loadPracticeNow()));
        await back();
        await at('reloading a quiz left no extra Backs', 'LEFT');
    });

    await part('panels and Back', async () => {
        await open();
        await records();
        const where = await screen();
        await press('#profile-btn');
        await at('the account panel', where + ' +account-modal');
        await back();
        await at('Back closes it and stays', where);
        await press('#profile-btn');
        await press('#account-close');
        await at('its own Close', where);
        if (!phone) {
            await press('.info-open-btn');
            await at('Info over the page', 'home info board');
            await back();
            await at('Back closes Info', 'home board');
        }
        await page.reload();
        await ready();
        await at('a reload from Records: home', side('home'));
        await back();
        await at('then one Back leaves', 'LEFT');
    });

    // Random walk over everything a player can tap, Back and Forward included. After each step the top history
    // entry is the screen shown; at the end Back gets out, one screen at a time.
    await part('random walk', async () => {
        await open();
        let seed = 7;
        const rnd = n => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor(seed / 2147483648 * n); };
        const wrong = [];
        const steps = phone ? 140 : 110;
        const seen = new Set();
        for (let i = 0; i < steps; i++) {
            const kind = rnd(10);
            const here = await screen();
            seen.add(here);
            let did = 'Back';
            if (kind < 2 && !/^home( board)?$/.test(here)) await page.evaluate(() => history.back());
            else if (kind === 2) { did = 'Forward'; await page.evaluate(() => history.forward()); }
            else did = await page.evaluate(k => {
                // Buttons in the panel if one is open, else anything on screen
                const panel = document.querySelector('.login-modal.show, .report-modal.show');
                const skip = /accountGoogle|accountSignIn|accountCreate|accountForgot|shareDaily|sendFeedback|toggleFriend/;
                const all = [...(panel || document.body).querySelectorAll('button, [role="button"], .daily-card')].filter(b => b.getClientRects().length && !b.disabled
                    && !skip.test(b.getAttribute('onclick') || '') && !b.dataset.key && !b.classList.contains('friend-btn'));
                const b = all[Math.floor(k * all.length)];
                if (b.id === 'submit-answer-btn') document.getElementById('test-answer').value = '12';
                b.click();
                return (b.id || b.className || b.tagName) + ' ' + b.textContent.trim().slice(0, 20);
            }, rnd(100000) / 100000);
            await page.waitForTimeout(rnd(4) ? 220 : 15);   // now and then faster than the history can follow
            if (rnd(4)) {
                await page.waitForTimeout(250);
                const bad = await page.evaluate(() => {
                    const nav = history.state && history.state.nav;
                    if (!nav) return 'no history entry';
                    const want = navTarget(nav);
                    return nav[0].t !== 'home' ? 'does not begin at home' : JSON.stringify(want) !== JSON.stringify(nav) ? `history ${JSON.stringify(nav)}, screen ${JSON.stringify(want)}` : '';
                });
                if (bad) wrong.push(`step ${i} (${did}): ${bad}`);
            }
        }
        check(`${label}: ${steps} random steps over ${seen.size} different screens, history always matches`, !wrong.length, wrong.slice(0, 2).join(' | '));
        await page.waitForTimeout(400);
        let backs = 0, stuck = 0, before = await screen();
        while (before !== 'LEFT' && backs < 60 && stuck < 2) {
            await back(); backs++;
            let now = await screen();
            if (/ask-dialog/.test(now)) { await press('#ask-dialog-ok'); now = await screen(); }
            stuck = now === before ? stuck + 1 : 0;
            before = now;
        }
        check(`${label}: then Back gets out, never stuck`, before === 'LEFT', `${backs} Backs, at ${before}`);
    });

    // ---- 5: scores that reach the database late
    await part('late scores', async () => {
        await open();
        const sent = await page.evaluate(async () => {
            const five = v => [v, v, v, v, v];
            const entry = o => Object.assign({ done: true, name: 'Review', score: 2000, max: 5000, pts: five(400), guesses: five(10), maxes: five(1000), unsent: true }, o);
            dailyLocal['2026-12-16'] = entry({ id: '-r3' });    // 3 days ago
            dailyLocal['2026-12-12'] = entry({ id: '-r7' });    // 7
            dailyLocal['2026-12-11'] = entry({ id: '-r8' });    // 8
            __writes.list.length = 0;
            dailyScoresLoaded = dailyLateLoaded = true;
            resendDailyScores();
            await new Promise(r => setTimeout(r, 300));
            return { list: __writes.list.slice(), e: dailyLocal['2026-12-11'], ok: dailyLocal['2026-12-12'] };
        });
        const w = sent.list.join(', ');
        check(`${label}: finished offline 3 and 7 days ago: on the board`, /set \/dailyScores\/2026-12-16\/-r3/.test(w) && /set \/dailyScores\/2026-12-12\/-r7/.test(w) && !sent.ok.unsent && !sent.ok.late, w);
        check(`${label}: 8 days ago: kept as a late play, not lost`, /set \/dailyLate\/2026-12-11\/-r8/.test(w) && !/dailyScores\/2026-12-11/.test(w) && sent.e.late === true && !sent.e.unsent && !sent.e.lateUnsent, JSON.stringify(sent.e));
        const finish = async (date) => page.evaluate(async date => {
            dailyLocal[date] = { name: 'Review', done: false, pts: [400, 400, 400, 400, 400], guesses: [1, 2, 3, 4, 5], maxes: [1000, 1000, 1000, 1000, 1000] };
            testState.dailyDate = date; testState.totalScore = 2000;
            __writes.list.length = 0;
            recordDaily();
            await new Promise(r => setTimeout(r, 100));
            return { w: __writes.list.join(', '), late: !!dailyLocal[date].late, after: !!dailyLocal[date].after };
        }, date);
        const a = await finish('2026-12-13'), b = await finish('2026-12-10');
        check(`${label}: begun on its day, finished 6 days later: board`, /dailyScores\/2026-12-13/.test(a.w) && a.after && !a.late, JSON.stringify(a));
        check(`${label}: finished 9 days later: late play`, /dailyLate\/2026-12-10/.test(b.w) && b.late, JSON.stringify(b));
    });

    check(`${label}: no page errors`, !errors.length, errors.slice(0, 2).join(' | '));
    check(`${label}: nothing written to the live database`, writes === 0, String(writes));
    await browser.close();
}

const only = opt('only', '');
if (only !== 'laptop') await run(pw.webkit, { viewport: { width: 393, height: 659 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true,
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' }, 'phone', true);
if (only !== 'phone') await run(pw.chromium, { viewport: { width: 1440, height: 900 } }, 'laptop', false);
if (server) server.kill();
const bad = results.filter(ok => !ok).length;
console.log(bad ? `${bad} of ${results.length} FAILED` : `all ${results.length} passed`);
process.exitCode = bad ? 1 : 0;
