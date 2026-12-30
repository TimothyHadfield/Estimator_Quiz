// newuser-check: what a new-user test found on 2026-12-30.
//   1. A stray 0 is held once by the misclick question; the same 0 again goes through; a lone "." isn't an answer
//   2. Without Google's Firebase files a visitor sees the home screen and a message, never the owner's page
//
//   node tools/newuser-check.mjs       options: --port 8797  --app <an old index.html, to watch it fail>  --shots <dir>
// Served through fresh-check --serve: every database write is a counted no-op.
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';

const argv = process.argv.slice(2);
const opt = (name, dflt) => { const i = argv.indexOf('--' + name); return i >= 0 && argv[i + 1] ? argv[i + 1] : dflt; };
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = +opt('port', 8797), SHOTS = opt('shots', '');
const APP = resolve(opt('app', join(ROOT, 'Estimator_Quiz', 'index.html')));
const URL_ = `http://localhost:${PORT}/Estimator_Quiz/`;
const DAILY_DAY = '2026-10-17';
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const results = [];
const check = (name, ok, detail = '') => { results.push(!!ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  (' + detail + ')' : ''}`); };

const server = spawn(process.execPath, [join(ROOT, 'tools', 'fresh-check.mjs'), '--serve', '--port', String(PORT), '--app', APP], { stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((ok, fail) => { server.stdout.once('data', ok); server.once('exit', () => fail(new Error('server did not start'))); });
const pw = createRequire(join(homedir(), '.claude', 'tools', 'package.json'))('playwright');
const webkit = await pw.webkit.launch(), chrome = await pw.chromium.launch();
try {
    for (const [who, browser, size] of [['phone', webkit, { ...pw.devices['iPhone 15'], viewport: { width: 393, height: 659 } }], ['laptop', chrome, { viewport: { width: 1440, height: 900 } }]]) {
        // ---- 1. The daily, one try
        const context = await browser.newContext(size);
        const page = await context.newPage();
        let writes = 0;
        page.on('websocket', ws => ws.on('framesent', f => { if (/"a":"(p|m|o|om|oc)"/.test(String(f.payload))) writes++; }));
        await page.addInitScript(d => { if (!localStorage.getItem('estimatorQuizTestDate')) localStorage.setItem('estimatorQuizTestDate', d); }, DAILY_DAY);
        await page.goto(URL_);
        await page.waitForFunction(() => typeof accountReady !== 'undefined' && accountReady && questions.length > 0, null, { timeout: 30000 });
        await page.evaluate(() => { document.querySelectorAll('.report-modal.show:not(#ask-dialog)').forEach(m => m.classList.remove('show')); openDaily(); });
        await page.waitForSelector('#daily-intro', { state: 'visible' });
        await page.fill('#daily-player-name', 'newuser check');
        await page.evaluate(() => startDaily());
        await page.waitForSelector('#test-question-container', { state: 'visible' });
        await page.waitForTimeout(450);
        const state = () => page.evaluate(() => ({
            dialog: document.getElementById('ask-dialog').classList.contains('show'), title: document.getElementById('ask-dialog-title').textContent,
            answers: testState.answers.length, note: document.getElementById('notification').className + ' ' + document.getElementById('notification').textContent,
            value: document.getElementById('test-answer').value, q: testState.shuffledQuestions[testState.currentIndex]
        }));
        const type = async keys => {
            await page.evaluate(() => { document.getElementById('test-answer').value = ''; });
            if (who === 'phone') for (const k of keys) await page.locator(`#number-pad>button[data-key='${k}']`).tap();
            else await page.locator('#test-answer').pressSequentially(keys);
            await page.locator('#submit-answer-btn').click();
            await page.waitForTimeout(250);
        };
        let s = await state();
        check(`${who}: the test question is one where 0 can't be right`, s.q.answer >= 1 && !/percentage/i.test(s.q.text), `${s.q.answer}`);
        await type('.');
        s = await state();
        check(`${who}: a lone "." is not an answer`, s.answers === 0 && !s.dialog && /show Please enter a number/.test(s.note), `answers ${s.answers}, ${s.note}`);
        if (s.answers) { await page.waitForTimeout(450); await page.evaluate(() => nextQuestion()); await page.waitForTimeout(450); }   // old page: go on with the next one
        const before = (await state()).answers;
        await type('0');
        s = await state();
        check(`${who}: 0 asks "Was that a misclick?"`, s.dialog && s.title === 'Was that a misclick?' && s.answers === before, `answers ${s.answers}`);
        if (s.dialog) {
            if (SHOTS) await page.screenshot({ path: join(SHOTS, `zero-${who}.png`) });
            await page.locator('#ask-dialog-ok').click();
            await page.locator('#submit-answer-btn').click();
            await page.waitForTimeout(250);
            s = await state();
            check(`${who}: the same 0 again goes through, +0 as before`, !s.dialog && s.answers === before + 1 && await page.evaluate(() => testState.answers.at(-1).points) === 0);
        }
        check(`${who}: nothing written to the database`, writes === 0, `${writes}`);
        await context.close();

        // ---- 2. Firebase's files blocked
        for (const [what, pattern] of [['all files', /gstatic\.com\/firebasejs/], ['only the sign-in file', /firebase-auth-compat/]]) {
            const c = await browser.newContext(size), p = await c.newPage();
            await c.route(pattern, r => r.abort());
            await p.goto(URL_);
            await p.waitForTimeout(500);
            const seen = await p.evaluate(() => ({
                owner: document.getElementById('questions-tab').getClientRects().length > 0,
                play: document.getElementById('daily-card-btn').getClientRects().length > 0,
                text: document.getElementById('home-note').innerText.replace(/\s+/g, ' ').trim(), wide: document.documentElement.scrollWidth - innerWidth
            }));
            check(`${who}, ${what} blocked: the owner's page is not shown`, !seen.owner && seen.play);
            check(`${who}, ${what} blocked: it says so`, seen.text === "Can't load the quiz. Check your connection. Try again" && seen.wide <= 0, seen.text);
            if (seen.text) {
                if (SHOTS) await p.screenshot({ path: join(SHOTS, `nofirebase-${who}.png`) });
                await p.locator('#daily-card-btn').click();
                check(`${who}, ${what} blocked: Play answers with the message`, await p.evaluate(() => document.getElementById('notification').classList.contains('show')));
                await c.unroute(pattern);
                await Promise.all([p.waitForNavigation(), p.locator('#home-note-action').click()]);
                check(`${who}, ${what} blocked: Try again loads the page again`, await p.waitForFunction(() => typeof accountReady !== 'undefined' && accountReady, null, { timeout: 20000 }).then(() => true, () => false));
            }
            await c.close();
        }
    }
} catch (e) { check('ran to the end', false, e.message.split('\n')[0]); }
await webkit.close(); await chrome.close(); server.kill();
const failed = results.filter(r => !r).length;
console.log(failed ? `\n${failed} of ${results.length} checks FAILED` : `\nAll ${results.length} checks passed`);
process.exit(failed ? 1 : 0);
