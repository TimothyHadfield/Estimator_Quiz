// dec17-check: Tim's 2026-12-17 list.
//   1. Calibrate is gone (no tab, button, panel or calibration listener, also in forced operator mode)
//   2. The Records day arrows step through EVERY calendar day (a day nobody played says so)
//   3. The all-time list only shows players with 11+ daily quizzes, with a note saying so
//   4. Reworded daily questions only count toward the all-time average when they helped
//   5. Misclick catcher: a drastically wrong guess is held once with a message; the same number again goes through
//
//   node tools/dec17-check.mjs                      (exit 1 on failure)
//   options: --port 8797  --app <path to an index.html> (an old copy, to watch it fail)  --shots <dir>
//
// Serves the app through tools/fresh-check.mjs --serve: every database write is a counted no-op
// (nothing reaches the LIVE database; reads still work). Today's real leaderboard data is read.
import { spawn } from 'node:child_process';
import { readFileSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';

const argv = process.argv.slice(2);
const opt = (name, dflt) => { const i = argv.indexOf('--' + name); return i >= 0 && argv[i + 1] ? argv[i + 1] : dflt; };
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = +opt('port', 8797);
const APP = resolve(opt('app', join(ROOT, 'Estimator_Quiz', 'index.html')));
const SHOTS = opt('shots', '');
const URL_ = `http://localhost:${PORT}/Estimator_Quiz/`;
const EMPTY_DAY = '2026-10-13';   // measured 2026-12-17: no dailyScores rows
const DAILY_DAY = '2026-10-17';   // a scheduled day, for the daily misclick test
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

const results = [];
const check = (name, ok, detail = '') => { results.push(!!ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  (' + detail + ')' : ''}`); };

// ---- Pure functions pulled out of the app
const html = readFileSync(APP, 'utf8');
const grab = name => (html.match(new RegExp(`function ${name}\\([\\s\\S]*?\\r?\\n        \\}\\r?\\n`)) || [])[0] || '';

// 4. Reworded rule on a tiny fixture
const adjSrc = grab('dailyAverageAdjusted');
check('app defines dailyAverageAdjusted()', !!adjSrc);
if (adjSrc) {
    const f = new Function(adjSrc + '\nreturn dailyAverageAdjusted;')();
    // Non-reworded answers: 600,600,600,600,600 and 400,400,400,400 → mean 520 per question
    const days = [
        { date: '2026-10-10', score: 3000, pts: [600, 600, 600, 600, 600] },
        { date: '2026-10-11', score: 1700, pts: [100, 400, 400, 400, 400] },   // Q1 reworded, scored low (100)
        { date: '2026-10-12', score: 3300, pts: [900, 600, 600, 600, 600] }    // Q1 reworded, scored high (900)
    ];
    const reworded = { '2026-10-11': [0], '2026-10-12': [0] };
    // mean over non-reworded = (5*600 + 4*400 + 4*600) / 13 = 7000 / 13 = 538.46
    const mean = 7000 / 13;
    const want = (3000 + (1700 - 100 + mean) + 3300) / 3;
    const got = f(days, reworded);
    check('reworded low score is replaced by the player\'s mean; high score stays', Math.abs(got - want) < 1e-9, `got ${got.toFixed(2)}, want ${want.toFixed(2)}`);
    check('no reworded questions = plain average', Math.abs(f(days, {}) - 8000 / 3) < 1e-9);
    check('rows without pts keep their real score', Math.abs(f([{ date: '2026-10-11', score: 2000, pts: null }], reworded) - 2000) < 1e-9);
    check('pts stored as {index: points} work too', Math.abs(f([{ date: '2026-10-10', score: 2000, pts: { 0: 0, 1: 500, 2: 500, 3: 500, 4: 500 } }], { '2026-10-10': [0] }) - 2500) < 1e-9);
}
check('REWORDED_DAILY constant exists', /const REWORDED_DAILY = \{/.test(html));
check('ALLTIME_MIN_DAYS = 11', /const ALLTIME_MIN_DAYS = 11;/.test(html));

// 5. Misclick rule
const mcSrc = grab('looksLikeMisclick');
check('app defines looksLikeMisclick()', !!mcSrc);
if (mcSrc) {
    const consts = (html.match(/const MISCLICK_MIN_RATIO = [^;]+;\s*const MISCLICK_MIN_B = [^;]+;/) || [''])[0];
    const f = new Function('function dailyQuestionMax(t){return t.toLowerCase().includes("percentage")?100:1000}' + consts + mcSrc + '\nreturn looksLikeMisclick;')();
    check('1000x too high, B 1 → held', f(1e9, 1e6, 1, 'q'));
    check('1000x too low, B 1 → held', f(1e3, 1e6, 1, 'q'));
    check('50x off → not held (under 100x)', !f(5e7, 1e6, 1, 'q'));
    check('500x off but B 3 (needs 3B = 9 on ln scale) → not held', !f(5e8, 1e6, 3, 'q'));
    check('2x off → not held', !f(2e6, 1e6, 1, 'q'));
    check('0 → held (2026-12-30: one stray tap cost a daily question)', f(0, 1e6, 1, 'q') && f(0, 12, 3, 'q'));
    check('0 where 0 is a fair guess → not held', !f(0, 0, 1, 'q') && !f(0, 0.4, 1, 'q') && !f(0, -40, 1, 'q') && !f(0, 1, 1, 'What percentage of x'));
    check('percentage question → not held', !f(1000, 1, 1, 'What percentage of x'));
}

// ---- In the browser
const server = spawn(process.execPath, [join(ROOT, 'tools', 'fresh-check.mjs'), '--serve', '--port', String(PORT), '--app', APP], { stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((ok, fail) => { server.stdout.once('data', ok); server.once('exit', () => fail(new Error('server did not start'))); });
let pw;
try { pw = await import('playwright'); }
catch { pw = createRequire(join(homedir(), '.claude', 'tools', 'package.json'))('playwright'); }

async function setup(browser, contextOpts) {
    const context = await browser.newContext(contextOpts);
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', e => { if (!/firebaseio\.com\/\.lp\?disconn/.test(e.message)) errors.push(e.message); });
    const sock = { writes: 0, frames: 0, calibration: 0 };
    page.on('websocket', ws => ws.on('framesent', f => {
        const s = String(f.payload);
        sock.frames++;
        if (/"a":"(p|m|o|om|oc)"/.test(s)) sock.writes++;
        if (/calibration/.test(s)) sock.calibration++;
    }));
    const ready = async () => {
        await page.waitForFunction(() => typeof accountReady !== 'undefined' && accountReady
            && typeof questions !== 'undefined' && questions.length > 0
            && typeof dailyScoresAll !== 'undefined' && Object.keys(dailyScoresAll).length > 5, null, { timeout: 30000 });
        await page.evaluate(() => document.querySelectorAll('.report-modal.show:not(#ask-dialog)').forEach(m => m.classList.remove('show')));
    };
    return { context, page, errors, sock, ready };
}

const calibrateLeft = page => page.evaluate(() => {
    const found = [...document.querySelectorAll('body *:not(script):not(style)')].filter(el =>
        /calibrat/i.test(el.id + ' ' + (typeof el.className === 'string' ? el.className : '') + ' ' + (el.getAttribute('onclick') || ''))
        || (el.children.length === 0 && /calibrat/i.test(el.textContent)));
    return found.map(el => el.tagName + '#' + el.id + '.' + el.className).slice(0, 5);
});

// (the operator-mode step leaves an expected "Could not load guesses" toast: owner-read data; hidden for the picture)
const shot = async (page, name) => {
    if (!SHOTS) return;
    await page.evaluate(() => document.getElementById('notification').classList.remove('show'));
    await page.screenshot({ path: join(SHOTS, name) });
};

async function startPractice(page) {
    await page.evaluate(() => { switchTab('test'); hideTestScreens(); document.getElementById('test-mode-selection').style.display = ''; });
    await page.locator('.test-mode-option').first().click();
    await page.fill('#player-name', 'dec17 check');
    await page.locator('.test-length-option', { hasText: '5' }).first().click();
    await page.locator('#test-intro .btn-primary').click();
    await page.waitForSelector('#test-question-container', { state: 'visible' });
}
const currentQ = page => page.evaluate(() => {
    const q = testState.shuffledQuestions[testState.currentIndex];
    return { answer: Number(q.answer), B: q.multiplier || 1, text: q.text, index: testState.currentIndex };
});
// A guess far enough out to count as a misclick for this question (1000x, or more when B is large)
const farGuess = q => String(Math.round(q.answer * Math.max(1000, Math.exp(3 * q.B) * 2)));
const state = page => page.evaluate(() => ({
    dialog: document.getElementById('ask-dialog').classList.contains('show'),
    title: document.getElementById('ask-dialog-title').textContent,
    text: document.getElementById('ask-dialog-text').textContent,
    result: document.getElementById('result-display').classList.contains('show'),
    value: document.getElementById('test-answer').value,
    answers: testState.answers.length
}));

const webkit = await pw.webkit.launch({ headless: true });
const chrome = await pw.chromium.launch({ headless: true, channel: 'chrome' });
try {
    // ======== Phone (WebKit, iPhone 393x659)
    const P = await setup(webkit, { ...pw.devices['iPhone 15'], viewport: { width: 393, height: 659 } });
    const { page } = P;
    await page.goto(URL_);
    await page.evaluate(() => { localStorage.removeItem('estimatorQuizTestDate'); localStorage.removeItem('estimatorQuizDaily'); });
    await page.reload();
    await P.ready();

    // 1. Calibrate gone
    const homeH = await page.evaluate(() => document.documentElement.scrollHeight);
    check('home still 659px tall at 393 wide', homeH === 659, `${homeH}px`);
    let left = await calibrateLeft(page);
    check('no Calibrate element on the player page', left.length === 0, left.join(', '));
    await page.evaluate(() => setOperatorMode(true));
    await page.waitForTimeout(500);
    left = await calibrateLeft(page);
    check('no Calibrate element with forced setOperatorMode(true)', left.length === 0, left.join(', '));
    const tabs = await page.evaluate(() => [...document.querySelectorAll('.tabs .tab-btn')].map(b => b.textContent.trim()));
    check('operator tabs: Info, Types, Questions, Stats, Test, Records', tabs.join(',') === 'Info,Types,Questions,Stats,Test,Records', tabs.join(','));
    const switched = await page.evaluate(() => {
        const out = [];
        ['info', 'types', 'questions', 'stats', 'test', 'records'].forEach(t => {
            try { switchTab(t); out.push(t + (document.getElementById(t + '-tab').classList.contains('active') ? '' : ':notactive')); }
            catch (e) { out.push(t + ':' + e.message); }
        });
        return out;
    });
    check('switchTab works for every operator tab', switched.every(s => !s.includes(':')), switched.join(' '));
    await page.evaluate(() => { setOperatorMode(false); switchTab('test'); });
    check('no calibration path requested from the database', P.sock.calibration === 0, `${P.sock.calibration} frames`);

    // 2. Day arrows step through every calendar day back to day #1
    await page.evaluate(() => { switchTab('records'); showRecordsView('board'); setLeaderboardMode('day'); });
    const walk = await page.evaluate(empty => {
        const sel = document.getElementById('leaderboard-view');
        const seen = [sel.value];
        let emptyText = null;
        for (let i = 0; i < 400 && !document.getElementById('lb-prev').disabled; i++) {
            document.getElementById('lb-prev').click();
            seen.push(sel.value);
            if (sel.value === empty) emptyText = document.getElementById('leaderboard').textContent.replace(/\s+/g, ' ').trim();
        }
        return { seen, emptyText, rowsOnEmpty: !!dailyScoresAll[empty] };
    }, EMPTY_DAY);
    const dayIdx = d => Math.round(Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) / 86400000);
    const gaps = [];
    for (let i = 1; i < walk.seen.length; i++) if (dayIdx(walk.seen[i - 1]) - dayIdx(walk.seen[i]) !== 1) gaps.push(walk.seen[i - 1] + '→' + walk.seen[i]);
    check(`${EMPTY_DAY} really has no dailyScores rows`, !walk.rowsOnEmpty);
    check('‹ goes one calendar day at a time, no skips', gaps.length === 0 && walk.seen.length > 60, `${walk.seen.length} days ${walk.seen[0]} … ${walk.seen[walk.seen.length - 1]}; gaps ${gaps.slice(0, 4).join(', ')}${gaps.length > 4 ? ' +' + (gaps.length - 4) : ''}`);
    check('arrows reach day #1 (2026-10-09)', walk.seen[walk.seen.length - 1] === '2026-10-09', walk.seen[walk.seen.length - 1]);
    check(`${EMPTY_DAY} shows "Nobody played this day"`, /Nobody played this day/.test(walk.emptyText || ''), (walk.emptyText || 'never visited').slice(0, 80));
    await page.evaluate(empty => { const s = document.getElementById('leaderboard-view'); s.value = empty; leaderboardFocus = null; renderRecords(); }, EMPTY_DAY);
    const playLink = await page.evaluate(() => { const l = document.getElementById('leaderboard-day-link'); return l.style.display !== 'none' ? l.textContent : ''; });
    check('a no-player day still offers to play it', /Play this quiz|Your results/.test(playLink), playLink);
    await shot(page, 'phone-empty-day.png');

    // 3. All-time list: only 11+ days; a 3-day player injected locally is hidden
    const all = await page.evaluate(() => {
        ['2026-10-10', '2026-10-11', '2026-10-12'].forEach(d => {
            dailyScoresAll[d] = dailyScoresAll[d] || {};
            dailyScoresAll[d]['zz-dec17-check'] = { name: 'Few Days Fred', score: 5000 };
        });
        setLeaderboardMode('average');
        const items = [...document.querySelectorAll('#leaderboard .leaderboard-item')];
        return {
            names: items.map(li => li.querySelector('.leaderboard-name').textContent),
            days: items.map(li => parseInt((li.querySelector('.leaderboard-meta') || {}).textContent || '0', 10)),
            note: (document.querySelector('#leaderboard .lb-note') || {}).textContent || '',
            text: document.getElementById('leaderboard').textContent.replace(/\s+/g, ' ').trim().slice(0, 120)
        };
    });
    check('all-time list hides a player with 3 days (Few Days Fred, 5,000 avg)', !all.names.includes('Few Days Fred'), all.names.join(', '));
    check('every player shown has 11+ days', all.days.every(d => d >= 11), all.days.join(','));
    check('note under the list: "Players with 11+ daily quizzes"', /Players with 11\+ daily quizzes/.test(all.note || all.text), all.note || all.text);
    await page.evaluate(() => { ['2026-10-10', '2026-10-11', '2026-10-12'].forEach(d => { delete dailyScoresAll[d]['zz-dec17-check']; }); renderRecords(); });
    await shot(page, 'phone-alltime.png');
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
    check('Records: no sideways overflow at 393', !overflow);

    // 5a. Misclick, practice, phone key grid
    await startPractice(page);
    let q = await currentQ(page);
    const far = farGuess(q);
    const tapNumber = async digits => {
        await page.evaluate(() => { document.getElementById('test-answer').value = ''; });
        await page.waitForTimeout(450);   // the pad ignores presses right after a question appears
        for (const d of digits) await page.locator(`#number-pad>button[data-key='${d}']`).click();
    };
    const touch = await page.evaluate(() => document.body.classList.contains('touch-keys'));
    if (touch) await tapNumber(far); else await page.fill('#test-answer', far);
    await page.locator('#submit-answer-btn').click();
    await page.waitForTimeout(200);
    let s = await state(page);
    check('phone: a ' + Math.round(Number(far) / q.answer) + 'x guess is held with the misclick message', s.dialog && !s.result && s.answers === 0 && /misclick/i.test(s.title + s.text), `${s.title} / ${s.text}`);
    check('phone: the number stays in the box', s.value.replace(/,/g, '') === far, s.value);
    check('message does not give away the answer or its direction', !/high|low|bigger|smaller|more|less|\d/i.test(s.text.replace(/misclick/i, '')), s.text);
    await shot(page, 'phone-misclick.png');
    await page.locator('#ask-dialog-ok').click();
    await page.locator('#submit-answer-btn').click();
    await page.waitForTimeout(200);
    s = await state(page);
    check('phone: the same number again is accepted', !s.dialog && s.result && s.answers === 1, `answers ${s.answers}`);
    await page.evaluate(() => nextQuestion());
    q = await currentQ(page);
    const near = String(Math.round(q.answer * 2) || 1);
    if (touch) await tapNumber(near); else await page.fill('#test-answer', near);
    await page.locator('#submit-answer-btn').click();
    await page.waitForTimeout(200);
    s = await state(page);
    check('phone: a normal miss (2x) goes straight through', !s.dialog && s.result && s.answers === 2, `answers ${s.answers}`);
    await page.evaluate(() => { testState.isActive = false; resetTest && resetTest(); });

    // 5b. Misclick in the daily (scheduled day, local results only; board writes are stubbed)
    await page.evaluate(d => { localStorage.setItem('estimatorQuizTestDate', d); localStorage.removeItem('estimatorQuizDaily'); }, DAILY_DAY);
    await page.reload();
    await P.ready();
    await page.evaluate(() => openDaily());
    await page.waitForSelector('#daily-intro', { state: 'visible' });
    await page.fill('#daily-player-name', 'dec17 check');
    await page.evaluate(() => startDaily());
    await page.waitForSelector('#test-question-container', { state: 'visible' });
    q = await currentQ(page);
    await page.evaluate(v => { document.getElementById('test-answer').value = v; submitAnswer(); }, farGuess(q));
    s = await state(page);
    check('daily: a far-off guess is held too', s.dialog && !s.result && s.answers === 0);
    await page.evaluate(() => closeAsk(true));
    await page.evaluate(() => submitAnswer());
    s = await state(page);
    check('daily: same number again is accepted', !s.dialog && s.result && s.answers === 1);
    await page.evaluate(() => { localStorage.removeItem('estimatorQuizTestDate'); localStorage.removeItem('estimatorQuizDaily'); });

    check('phone: no database writes sent (all stubbed)', P.sock.writes === 0 && P.sock.frames > 0, `${P.sock.writes} write frames of ${P.sock.frames}`);
    check('phone: no page errors', P.errors.length === 0, P.errors.slice(0, 3).join(' | '));
    await P.context.close();

    // ======== Laptop (Chrome 1440x900): keyboard Enter
    const D = await setup(chrome, { viewport: { width: 1440, height: 900 } });
    const dp = D.page;
    await dp.goto(URL_);
    await D.ready();
    left = await calibrateLeft(dp);
    check('laptop: no Calibrate button or panel', left.length === 0, left.join(', '));
    await dp.evaluate(() => { showRecordsView('board'); setLeaderboardMode('average'); });
    await shot(dp, 'laptop-alltime.png');
    await dp.evaluate(empty => { setLeaderboardMode('day'); const s = document.getElementById('leaderboard-view'); s.value = empty; renderRecords(); }, EMPTY_DAY);
    const dEmpty = await dp.evaluate(() => document.getElementById('leaderboard').textContent);
    check('laptop: no-player day says so', /Nobody played this day/.test(dEmpty));
    await shot(dp, 'laptop-empty-day.png');
    await startPractice(dp);
    q = await currentQ(dp);
    await dp.locator('#test-answer').fill(farGuess(q));
    await dp.locator('#test-answer').press('Enter');
    await dp.waitForTimeout(300);
    s = await state(dp);
    check('laptop: Enter on a far-off guess shows the message and it stays open', s.dialog && !s.result && s.answers === 0);
    await shot(dp, 'laptop-misclick.png');
    await dp.keyboard.press('Enter');   // OK
    await dp.waitForTimeout(200);
    const focused = await dp.evaluate(() => document.activeElement && document.activeElement.id);
    check('laptop: after OK the cursor is back in the answer box', focused === 'test-answer', focused);
    await dp.locator('#test-answer').press('Enter');
    await dp.waitForTimeout(200);
    s = await state(dp);
    check('laptop: Enter again with the same number submits', !s.dialog && s.result && s.answers === 1);
    check('laptop: no database writes sent', D.sock.writes === 0 && D.sock.frames > 0, `${D.sock.writes} of ${D.sock.frames}`);
    check('laptop: no calibration path requested', D.sock.calibration === 0);
    check('laptop: no page errors', D.errors.length === 0, D.errors.slice(0, 3).join(' | '));
    await D.context.close();
} catch (e) {
    check('ran to the end', false, e.message.split('\n')[0]);
} finally {
    await webkit.close();
    await chrome.close();
    server.kill();
}
const failed = results.filter(r => !r).length;
console.log(failed ? `\n${failed} of ${results.length} checks FAILED` : `\nAll ${results.length} checks passed`);
process.exit(failed ? 1 : 0);
