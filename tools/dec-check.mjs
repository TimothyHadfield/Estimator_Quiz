// dec-check (2026-12-01): reload mid-practice, double taps, shared devices, two tabs, unsent scores,
// midnight on screen, everyone's guesses in the daily results, loading order, phone fit, keyboard.
//   node tools/dec-check.mjs [--app path/to/index.html] [--port 8797]
// Served through tools/fresh-check.mjs --serve: every database write is a counted no-op.
import { spawn } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
const argv = process.argv.slice(2);
const opt = (n, d) => { const i = argv.indexOf('--' + n); return i >= 0 ? argv[i + 1] : d; };
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = +opt('port', 8797);
const APP = resolve(opt('app', join(ROOT, 'Estimator_Quiz', 'index.html')));
const URL_ = `http://localhost:${PORT}/Estimator_Quiz/`;
const server = spawn(process.execPath, [join(ROOT, 'tools', 'fresh-check.mjs'), '--serve', '--port', String(PORT), '--app', APP], { stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((ok, fail) => { server.stdout.once('data', ok); server.once('exit', () => fail(new Error('server did not start'))); });
const pw = createRequire(join(homedir(), '.claude', 'tools', 'package.json'))('playwright');
let failed = 0, n = 0;
const check = (name, ok, d = '') => { n++; if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${d !== '' ? '  (' + d + ')' : ''}`); };
const browser = await pw.webkit.launch({ headless: true });
const DAY = '2026-11-03', NEXT = '2026-11-04';   // days with several players
const errors = [];
let wsWrites = 0;
try {
    const ready = page => page.waitForFunction(() => accountReady && questions.length > 0 && Object.keys(dailyScoresAll).length > 0, null, { timeout: 30000 });
    const fresh = async (local = {}, opts) => {
        const c = await browser.newContext(opts || { ...pw.devices['iPhone 15'], viewport: { width: 393, height: 659 } });
        c.setDefaultTimeout(4000);
        const page = await c.newPage();
        page.on('pageerror', e => { if (!/\.lp\?disconn/.test(e.message)) errors.push(e.message); });
        page.on('websocket', ws => ws.on('framesent', f => { if (/"a":"(p|m|o|om|oc)"/.test(String(f.payload))) wsWrites++; }));
        await c.addInitScript(l => { if (!sessionStorage.seeded) { sessionStorage.seeded = 1; for (const k in l) if (!localStorage.getItem(k)) localStorage.setItem(k, l[k]); } }, local);
        await page.goto(URL_, { timeout: 30000 });
        await ready(page);
        page.done = () => c.close();
        return page;
    };
    // One failing step (old code) must not stop the rest
    const part = async (name, fn) => { try { await fn(); } catch (e) { check(name + ' ran', false, String(e.message).split('\n')[0]); } };
    // A far-off guess is held once by the misclick catcher (2026-12-17); the same number again goes through
    const put = (page, v) => page.evaluate(x => {
        document.getElementById('test-answer').value = String(x);
        submitAnswer();
        if (document.getElementById('ask-dialog').classList.contains('show') && typeof closeAsk === 'function') { closeAsk(true); submitAnswer(); }
    }, v);
    const startDay = async page => {
        await page.evaluate(() => openDaily());
        await page.fill('#daily-player-name', 'dec check');
        await page.evaluate(() => startDaily());
        await page.waitForSelector('#test-question-container', { state: 'visible' });
    };

    await part('practice', async () => {
        const p = await fresh({ estimatorQuizName: 'dec check' });
        await p.locator('.test-mode-option').click();
        check('practice: the last name used is filled in', await p.inputValue('#player-name') === 'dec check');
        await p.fill('#player-name', 'dec check');
        await p.locator('.test-length-option').first().click();
        await p.evaluate(() => startTest());
        await p.evaluate(() => { document.getElementById('current-question-text').textContent = "The Trans-Siberian Railway crosses Russia from Moscow all the way to the Pacific Ocean. How many miles of track does it cover?"; });
        check('phone: no Leave link (the tabs are there)', !await p.locator('.leave-quiz-btn').isVisible().catch(() => false) && await p.locator('#tab-records, .tabs').first().isVisible());
        await put(p, 1234);
        const pad = await p.evaluate(() => [document.documentElement.scrollHeight, innerHeight]);
        check('phone: an answered question fits the screen', pad[0] <= pad[1], pad.join('/'));
        await p.evaluate(() => { resetTest(); document.getElementById('player-name').value = 'dec check'; selectedTestLength = 5; startTest(); });
        await p.evaluate(() => { document.getElementById('test-answer').value = String(Math.max(1, Math.round(Number(testState.shuffledQuestions[testState.currentIndex].answer)))); submitAnswer(); document.getElementById('next-question-btn').click(); });
        check('double tap on Submit does not skip the answer', await p.evaluate(() => testState.currentIndex === 0));
        await p.evaluate(() => { if (testState.currentIndex === 0) nextQuestion(); });
        await put(p, '9'.repeat(400)).catch(() => {});
        check('a 400-digit answer is refused', await p.evaluate(() => testState.answers.length === 1));
        const q2 = await p.evaluate(() => testState.shuffledQuestions[1].text);
        await p.reload(); await ready(p);
        check('home offers to continue the practice test', /1 of 5 answered/.test(await p.locator('.test-mode-option .mode-desc').textContent()));
        await p.evaluate(() => { askedQuestionIds = []; });
        await p.locator('.test-mode-option').click();
        await p.click('#ask-dialog-ok', { timeout: 2000 }).catch(() => {});
        check('continues at the same question with the score kept', await p.evaluate(q => testState.currentIndex === 1 && testState.answers.length === 1
            && testState.shuffledQuestions[1].text === q && Math.abs(testState.totalScore - testState.answers[0].points) < 1e-9, q2));
        if (await p.evaluate(() => testState.isActive)) {
            for (let i = 1; i < 5; i++) { await put(p, 500); await p.evaluate(() => nextQuestion()); }
            check('finishing clears the saved test and records it once', await p.evaluate(() => !localStorage.estimatorQuizPracticeNow && window.__writes.list.filter(w => /^set \/records\//.test(w)).length === 1));
        }
        await p.evaluate(() => {
            const pool = questions.filter(q => q.pool !== 'daily');
            askedQuestionIds = pool.slice(0, pool.length - 2).map(q => q.id);
            resetTest(); selectedTestLength = 10; document.getElementById('player-name').value = 'dec check'; startTest();
        });
        check('two unseen questions left: the test still has 10 different ones', await p.evaluate(() => new Set(testState.shuffledQuestions.map(q => q.id)).size) === 10);
        check('answers under a million show commas', await p.evaluate(() => formatNumber(238900)) === '238,900');
        check('names are safe inside attributes', !/"/.test(await p.evaluate(() => escapeHtml('a"b'))));
        await p.evaluate(() => showNotification('one')); await p.waitForTimeout(1800);
        await p.evaluate(() => showNotification('two')); await p.waitForTimeout(1600);
        check('a newer message keeps its full time', await p.evaluate(() => document.getElementById('notification').classList.contains('show')));
        await p.done();
    });

    await part('daily', async () => {
        const p = await fresh({ estimatorQuizTestDate: DAY });
        await startDay(p);
        for (let i = 0; i < 5; i++) { await put(p, 1000); if (i < 4) await p.evaluate(() => nextQuestion()); }
        const sets = () => p.evaluate(d => window.__writes.list.filter(w => w.startsWith('set /dailyScores/' + d)).length, DAY);
        check('the score goes up with the last answer, before See Results', await sets() === 1);
        await p.evaluate(() => nextQuestion());
        await p.waitForSelector('#final-results', { state: 'visible' });
        check('and only once', await sets() === 1);
        await p.waitForSelector('#score-breakdown .breakdown-item');
        const item = p.locator('#score-breakdown .breakdown-item').first();
        await item.click();
        const want = await p.evaluate(d => Object.values(dailyScoresAll[d]).filter(r => r.pts).map(r => r.name).sort().join(), DAY);
        const got = (await item.locator('.bd-others .qb-name').allTextContents()).sort().join();
        check("results: a tapped question lists everyone's guesses", got === want && want.length > 10, got);
        await p.evaluate(d => { dailyScoresAll[d] = Object.assign({ zz: { name: '<b>New', score: 1, pts: [5, 0, 0, 0, 0], g: [7, 1, 1, 1, 1] } }, dailyScoresAll[d]); renderRecords(); }, DAY);
        check('a score coming in is added, the question stays open, names stay text', await item.evaluate(e => e.classList.contains('open') && /<b>New/.test(e.textContent) && !e.querySelector('.bd-others b')));
        const sw = await p.evaluate(() => document.documentElement.scrollWidth);
        check('results: no sideways overflow', sw <= 393, sw);
        await p.done();
    });

    await part('unsent', async () => {
        const entry = { name: 'Off', pts: [1, 2, 3, 4, 5], guesses: [1, 1, 1, 1, 1], maxes: [1000, 1000, 1000, 1000, 1000], score: 15, max: 5000, done: true, id: 'decCheckId', unsent: true };
        // Within the board's 7 days (later ones become late plays: tools/review-check.mjs)
        const p = await fresh({ estimatorQuizTestDate: NEXT, estimatorQuizDaily: JSON.stringify({ [DAY]: entry }) });
        await p.waitForTimeout(500);
        check('a score that never reached the board is sent on the next visit, once', await p.evaluate(d => window.__writes.list.filter(w => w === `set /dailyScores/${d}/decCheckId`).length === 1 && !JSON.parse(localStorage.estimatorQuizDaily)[d].unsent, DAY));
        await p.done();
    });

    await part('accounts', async () => {
        const e = id => ({ name: 'A', pts: [1, 2, 3, 4, 5], guesses: [1, 1, 1, 1, 1], maxes: [1000, 1000, 1000, 1000, 1000], score: 15, max: 5000, done: true, id });
        const p = await fresh({ estimatorQuizDaily: JSON.stringify({ [DAY]: e('u_A'), [NEXT]: e('anon') }) });
        const r = await p.evaluate(d => {
            const sign = (uid, daily) => {
                window.__writes.list.length = 0; currentUser = { uid }; accountData = { name: uid, daily }; syncDailyWithAccount();
                return { writes: window.__writes.list.filter(w => /\/users\//.test(w)), days: Object.keys(dailyLocal) };
            };
            const remoteA = { [d]: { score: 15, max: 5000, pts: [1, 2, 3, 4, 5], guesses: [1, 1, 1, 1, 1] } };
            return { b: sign('B', {}), a: sign('A', remoteA) };
        }, DAY);
        check("another account's result is not copied into yours", !r.b.writes.some(w => w.includes('/B/daily/' + DAY)) && !r.b.days.includes(DAY), JSON.stringify(r.b));
        check('a signed-out result still goes to the account that signs in', r.b.writes.some(w => w.includes('/B/daily/' + NEXT)));
        check('and not to the next account too; that one gets its own back', !r.a.writes.some(w => w.includes('/A/daily/' + NEXT)) && r.a.days.includes(DAY), JSON.stringify(r.a));
        await p.done();
    });

    await part('two tabs', async () => {
        const p = await fresh({ estimatorQuizTestDate: DAY });
        await startDay(p);
        await put(p, 1000); await p.evaluate(() => nextQuestion());
        const q = await p.context().newPage();
        await q.goto(URL_, { timeout: 30000 }); await ready(q);
        await q.evaluate(() => openDaily());
        await q.waitForSelector('#test-question-container', { state: 'visible' });
        await put(q, 2000);
        await p.waitForTimeout(400);
        await put(p, 3000);
        await p.waitForTimeout(400);
        const g = await p.evaluate(d => JSON.parse(localStorage.estimatorQuizDaily)[d].guesses.join(), DAY);
        check('two tabs: the second answer to one question is not taken', g === '1000,2000', g);
        await p.done();
    });

    await part('midnight', async () => {
        const p = await fresh({ estimatorQuizTestDate: DAY });
        await p.evaluate(() => openDaily());
        await p.fill('#daily-player-name', 'dec check');
        await p.evaluate(d => localStorage.setItem('estimatorQuizTestDate', d), NEXT);
        await p.evaluate(() => startDaily());
        await p.waitForTimeout(800);
        check('an intro opened before midnight moves to the new day', await p.evaluate(([d, n]) => dailyIntroDate === n && !dailyLocal[d], [DAY, NEXT]));
        await p.evaluate(() => resetTest());
        await p.evaluate(d => localStorage.setItem('estimatorQuizTestDate', d), '2026-11-05');
        await p.waitForTimeout(16000);
        check('home left on screen over midnight shows the new day by itself', /Nov\. 5/.test(await p.textContent('#daily-card-number')));
        await p.done();
    });

    await part('board', async () => {
        const p = await fresh({ estimatorQuizTestDate: DAY });
        await p.evaluate(() => { switchTab('records'); setLeaderboardMode('practice'); });
        await p.locator('#leaderboard .leaderboard-item').first().click();
        await p.evaluate(() => renderRecords());
        check('opened answers stay open when other data arrives', await p.locator('.leaderboard-detail').count() === 1);
        await p.evaluate(() => document.querySelector('#leaderboard .leaderboard-item').focus());
        const before = await p.locator('.leaderboard-detail').count();
        await p.keyboard.press('Enter');
        check('a leaderboard row works from the keyboard', await p.locator('.leaderboard-detail').count() !== before);
        await p.evaluate(() => openAccountModal()); await p.keyboard.press('Escape');
        check('Escape closes the Account panel', !await p.evaluate(() => document.getElementById('account-modal').classList.contains('show')));
        await p.done();
    });

    await part('laptop', async () => {
        const p = await fresh({ estimatorQuizTestDate: DAY }, { viewport: { width: 1440, height: 900 } });
        await p.locator('.test-mode-option').click(); await p.fill('#player-name', 'dec check');
        await p.evaluate(() => startTest());
        await p.locator('#leaderboard-day-link').click(); await p.waitForTimeout(200);
        check('laptop: "Play today\'s quiz" mid-practice asks before dropping the test', await p.evaluate(() => testState.isActive && !testState.isDaily && document.getElementById('ask-dialog').classList.contains('show')));
        await p.click('#ask-dialog-cancel', { timeout: 1000 }).catch(() => p.evaluate(() => { resetTest(); document.getElementById('player-name').value = 'dec check'; startTest(); }));
        // a near guess, so the misclick catcher (2026-12-17) doesn't hold it
        const near = await p.evaluate(() => String(Math.max(1, Math.round(Number(testState.shuffledQuestions[testState.currentIndex].answer)))));
        await p.fill('#test-answer', near); await p.press('#test-answer', 'Enter');
        await p.waitForTimeout(500);
        await p.keyboard.press('Enter');
        check('laptop: Enter submits, Enter again goes on', await p.evaluate(() => testState.currentIndex === 1));
        const gap = await p.evaluate(() => { const l = document.querySelector('.leave-quiz-btn').getBoundingClientRect(); return [...document.querySelectorAll('#submit-answer-btn, #next-question-btn')].filter(b => b.offsetParent).every(b => b.getBoundingClientRect().bottom <= l.top); });
        check('laptop: Leave does not overlap the button', gap);
        await p.locator('.leave-quiz-btn').click({ timeout: 1000 }); await p.click('#ask-dialog-ok');
        await p.waitForTimeout(200);
        check('laptop: Leave goes home', await p.locator('#test-mode-selection').isVisible());
        const s = await p.evaluate(() => [document.documentElement.scrollHeight, innerHeight, document.documentElement.scrollWidth, innerWidth]);
        check('laptop home fits', s[0] <= s[1] && s[2] <= s[3], s.join());
        await p.done();
    });

    await part('speed', async () => {
        // The page as it is while the 1 MB question list is still downloading: the daily must start
        const c = await browser.newContext({ ...pw.devices['iPhone 15'] });
        c.setDefaultTimeout(6000);
        const p = await c.newPage();
        await c.addInitScript(d => {
            localStorage.setItem('estimatorQuizTestDate', d);
            document.addEventListener('DOMContentLoaded', () => {   // registered before the app's own init
                const R = firebase.database.Reference.prototype, on = R.on;
                R.on = function () { return /\/questions$/.test(String(this)) ? arguments[1] : on.apply(this, arguments); };
            });
        }, DAY);
        await p.goto(URL_, { timeout: 30000 });
        await p.waitForFunction(() => accountReady, null, { timeout: 15000 });
        await p.waitForTimeout(1500);
        check('(the question list is really held back)', await p.evaluate(() => questions.length === 0));
        await p.evaluate(() => openDaily());
        await p.fill('#daily-player-name', 'dec check'); await p.evaluate(() => startDaily());
        await p.waitForTimeout(1500);
        check('daily starts before the whole question list has arrived', await p.evaluate(() => testState.isActive && testState.shuffledQuestions.length === 5));
        const b = await p.evaluate(async () => Promise.all((testState.shuffledQuestions || []).map(async q => (await database.ref('questions/' + q._key + '/multiplier').get()).val() === q.multiplier)));
        check('with the same multipliers as the live questions', b.length === 5 && b.every(Boolean), b.join());
        await c.close();
    });
    check('no database writes sent', wsWrites === 0, wsWrites);
    check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
} finally { await browser.close(); server.kill(); }
console.log(`\n${n - failed} of ${n} passed`);
process.exit(failed ? 1 : 0);
