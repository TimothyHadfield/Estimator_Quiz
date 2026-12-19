// late-check: past dailies played late count in the friend features (2026-12-19).
//   Tim: "I like doing past daily quizes with other people at the same time for quizes that we missed and then
//         comparing when we're done."
// A late play goes to dailyLate/<date>/<id> = {name, score, pts[5], g[5]} (same id/name scheme as dailyScores),
// never to dailyScores. Friend features read it (tagged "late"); the official boards and averages don't.
// Checks, on the phone (WebKit 393×659) and the laptop (Chrome 1440×900):
//   1. a real late play of a past day writes one dailyLate row (right shape), and nothing to dailyScores
//   2. the live dailyLate listener is wired (it loads)
//   3. a friend's late row shows in compare (with "late"), head-to-head and the Past quizzes marks / next day
//   4. the official day / all-time boards ignore dailyLate
//   5. an on-day row wins over a late one for the same player and day
//   6. a friend who finishes after you appears in the compare under your results without leaving the screen
//   7. no sideways overflow, no page errors, no database writes outside the stubbed late play
//
//   node tools/late-check.mjs [--port 8798] [--app <index.html>] [--shots <dir>] [--url <live app url>]
// Local: served through tools/fresh-check.mjs --serve (writes are no-ops). --url: the same write stub is
// injected into the live page. Reads are live; the fixture replaces dailyScores/dailyLate in the page only.
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';

const argv = process.argv.slice(2);
const opt = (name, dflt) => { const i = argv.indexOf('--' + name); return i >= 0 && argv[i + 1] ? argv[i + 1] : dflt; };
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = +opt('port', 8798);
const APP = resolve(opt('app', join(ROOT, 'Estimator_Quiz', 'index.html')));
const SHOTS = opt('shots', '');
const LIVE = opt('url', '');
const URL_ = LIVE || `http://localhost:${PORT}/Estimator_Quiz/`;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const TODAY = '2026-12-19';
const PLAY_DAY = '2026-12-05';   // a real past day (its questions are read live)

const results = [];
const check = (name, ok, detail = '') => { results.push(!!ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  (' + detail + ')' : ''}`); };

// Same no-op write stub as fresh-check.mjs (for the live page), plus the values written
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

// ---- Fixture (real row shapes {name, score, pts[5], g[5]}). "Me" plays signed out on this device.
// Friends: Pat (account u_friendPat) and Samfix (no account: push ids, same name). Zed is not a friend.
const five = v => [v, v, v, v, v];
const row = (name, each, g) => ({ name, score: Math.round(each * 5 * 10) / 10, pts: five(each), g: five(g) });
const SCORES = {
    '2026-12-18': { u_friendPat: row('Pat', 500, 10) },
    '2026-12-16': { '-meOn16': row('Me', 600, 11), u_friendPat: row('Pat', 500, 12) },
    '2026-12-14': { u_notAFriend: row('Zed', 200, 13) },
    '2026-12-13': { '-meOn13': row('Me', 300, 14) },
};
const LATE = {
    '2026-12-17': { u_friendPat: row('Pat', 700, 15) },                                   // Pat only, late
    '2026-12-16': { u_friendPat: row('Pat', 800, 16) },                                   // on-day row must win
    '2026-12-14': { '-meLate14': row('Me', 480, 17), u_friendPat: row('Pat', 400, 18) },  // both late
    '2026-12-12': { '-samLate12': row('Samfix', 300, 19) },                               // Samfix late
    '2026-12-08': { u_notAFriend: row('Zed', 999.8, 20) },                                // not on any board
};
const local = (id, r, late) => Object.assign({ done: true, name: 'Me', id, score: r.score, max: 5000, pts: r.pts, guesses: r.g, maxes: five(1000) }, late ? { late: true } : {});
const LOCAL = {
    '2026-12-16': local('-meOn16', SCORES['2026-12-16']['-meOn16']),
    '2026-12-14': local('-meLate14', LATE['2026-12-14']['-meLate14'], true),
    '2026-12-13': local('-meOn13', SCORES['2026-12-13']['-meOn13']),
};
// Hand-computed: me vs Pat shared days = 12-16 (3,000 vs on-day 2,500, not late 4,000 → W +500) and
// 12-14 (late 2,400 vs late 2,000 → W +400) → 2–0–0, avg +450. 12-13: Pat didn't play.
// Next day neither of us has done (newest first): 12-18 Pat on-day, 12-17 Pat late, 12-16 both, 12-15 → 2026-12-15.
// With Samfix: 12-18 nobody → 2026-12-18.

let server = null;
if (!LIVE) {
    server = spawn(process.execPath, [join(ROOT, 'tools', 'fresh-check.mjs'), '--serve', '--port', String(PORT), '--app', APP], { stdio: ['ignore', 'pipe', 'inherit'] });
    await new Promise((ok, fail) => { server.stdout.once('data', ok); server.once('exit', () => fail(new Error('server did not start'))); });
}
let pw;
try { pw = await import('playwright'); }
catch { pw = createRequire(join(homedir(), '.claude', 'tools', 'package.json'))('playwright'); }

async function run(browserType, opts, label) {
    const browser = await browserType.launch(browserType.name() === 'chromium' ? { channel: 'chrome' } : {});
    const context = await browser.newContext(opts);
    await context.addInitScript(today => { try { localStorage.setItem('estimatorQuizTestDate', today); localStorage.removeItem('estimatorQuizDaily'); } catch (e) {} }, TODAY);
    if (LIVE) {
        await context.route(u => u.href.split(/[?#]/)[0].replace(/index\.html$/, '') === URL_.replace(/index\.html$/, ''), async route => {
            const res = await route.fetch();
            const body = (await res.text()).replace('firebase-auth-compat.js"></script>', 'firebase-auth-compat.js"></script>\n' + STUB);
            await route.fulfill({ response: res, body, headers: Object.assign({}, res.headers(), { 'cache-control': 'no-store' }) });
        });
    }
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', e => { if (!/firebaseio\.com\/\.lp\?disconn/.test(e.message)) errors.push(e.message); });
    let writes = 0;
    page.on('websocket', ws => ws.on('framesent', f => { if (/"a":"(p|m|o|om|oc)"/.test(String(f.payload))) writes++; }));
    const shot = async name => { if (!SHOTS) return; await page.evaluate(() => document.getElementById('notification').classList.remove('show')); await page.screenshot({ path: join(SHOTS, `${label}-${name}.png`) }); };
    const noModal = () => page.evaluate(() => document.querySelectorAll('.report-modal.show').forEach(m => m.classList.remove('show')));
    const overflow = () => page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
    const tap = async sel => { await noModal(); await page.locator(sel).first().click(); };
    const part = async (name, fn) => { try { await fn(); } catch (e) { check(`${label}: ${name}`, false, String(e.message).split('\n')[0]); } };

    await page.goto(URL_);
    await page.waitForFunction(() => typeof dailyScoresAll !== 'undefined' && Object.keys(dailyScoresAll).length > 5 && accountReady
        && typeof questions !== 'undefined', null, { timeout: 30000 });
    await page.waitForTimeout(1500);
    await noModal();

    // 2. The live listener is wired and loads (public read)
    check(`${label}: dailyLate is read live`, await page.evaluate(() => typeof dailyLateLoaded !== 'undefined' && dailyLateLoaded === true));

    // 1. A real late play: Past quizzes → a past day → 5 answers → results
    await part('late play writes dailyLate', async () => {
        await page.evaluate(() => {
            window.__setVals = [];
            const R = firebase.database.Reference.prototype, s = R.set;
            R.set = function (v) { window.__setVals.push([String(this).replace(/^https?:\/\/[^/]+/, ''), JSON.stringify(v)]); return s.apply(this, arguments); };
            window.__writes.list = [];
        });
        await page.evaluate(d => { switchTab('test'); openDailyArchive(); openDaily(d, 'archive'); }, PLAY_DAY);
        await page.waitForSelector('#daily-intro', { state: 'visible', timeout: 10000 }).catch(async () => {
            throw new Error('intro not shown: ' + await page.evaluate(d => JSON.stringify({ entry: dailyLocal[d], intro: document.getElementById('daily-intro').style.display,
                fin: document.getElementById('final-results').style.display, q: document.getElementById('test-question-container').style.display }), PLAY_DAY));
        });
        await page.fill('#daily-player-name', 'Late Check');
        await page.evaluate(() => startDaily());
        await page.waitForSelector('#test-question-container', { state: 'visible', timeout: 15000 });
        // Guess each real answer (a far-off guess stops at the misclick catcher)
        const guesses = [];
        for (let i = 0; i < 5; i++) {
            guesses.push(await page.evaluate(() => { const a = testState.shuffledQuestions[testState.currentIndex].answer; document.getElementById('test-answer').value = String(a); submitAnswer(); return a; }));
            await page.waitForTimeout(150);
            await page.evaluate(() => nextQuestion());
        }
        await page.waitForSelector('#final-results', { state: 'visible', timeout: 10000 });
        await page.waitForTimeout(300);
        const w = await page.evaluate(d => ({
            list: window.__writes.list.slice(), vals: window.__setVals.slice(),
            entry: JSON.parse(localStorage.getItem('estimatorQuizDaily'))[d]
        }), PLAY_DAY);
        const late = w.list.filter(x => x.includes('/dailyLate/'));
        const board = w.list.filter(x => x.includes('/dailyScores/'));
        check(`${label}: finishing a past day writes one dailyLate row`, late.length === 1 && late[0] === `set /dailyLate/${PLAY_DAY}/${w.entry.id}`, late.join(', ') || 'none');
        check(`${label}: ... and nothing to dailyScores (the board)`, board.length === 0, board.join(', ') || 'none');
        const v = w.vals.find(x => x[0].includes('/dailyLate/'));
        const body = v ? JSON.parse(v[1]) : null;
        const sum = body ? body.pts.reduce((a, b) => a + b, 0) : NaN;
        check(`${label}: the row is {name, score, pts[5], g[5]} like a board row`, body && Object.keys(body).sort().join() === 'g,name,pts,score'
            && body.name === 'Late Check' && body.pts.length === 5 && body.g.length === 5 && Math.abs(sum - body.score) < 0.5
            && body.g.join() === guesses.map(Number).join(), v && v[1]);
        check(`${label}: the play is still kept as late on this device`, w.entry && w.entry.late === true && w.entry.done && !w.entry.lateUnsent,
            w.entry && `late ${w.entry.late} lateUnsent ${w.entry.lateUnsent}`);
        await page.evaluate(() => { resetTest(); switchTab('test'); });
    });

    // Fixture in (both live listeners off so they can't overwrite it)
    await page.evaluate(({ scores, late, local }) => {
        database.ref('dailyScores').off();
        database.ref('dailyLate').off();
        dailyScoresAll = scores;
        dailyLateAll = late;
        dailyLocal = local;
        saveFriends(['u_friendPat', 'n_samfix'], false);
        localStorage.removeItem('estimatorQuizArchiveWith');
        localStorage.setItem('estimatorQuizBoardFriends', '0');
        boardFriendsOnly = false;
        renderDailyCard(); renderRecords();
    }, { scores: SCORES, late: LATE, local: LOCAL });

    // 4. Official boards ignore dailyLate
    await part('official boards', async () => {
        const board = async (view, mode) => page.evaluate(({ view, mode }) => {
            switchTab('records'); showRecordsView('board');
            setLeaderboardMode(mode); if (mode === 'day') setLeaderboardView(view);
            renderRecords();
            return [...document.querySelectorAll('#leaderboard .leaderboard-item')].map(li =>
                li.querySelector('.leaderboard-name').textContent + ' ' + li.querySelector('.leaderboard-score').textContent.trim());
        }, { view, mode });
        let b = await board('2026-12-14', 'day');
        check(`${label}: day board 12-14 shows only the on-day row (Zed), not the late plays`, b.length === 1 && /^Zed /.test(b[0]), b.join(' | '));
        b = await board('2026-12-08', 'day');
        check(`${label}: day board 12-08 (only a late play) stays empty`, b.length === 0, b.join(' | '));
        b = await board('2026-12-17', 'day');
        check(`${label}: day board 12-17 (Pat late only) stays empty`, b.length === 0, b.join(' | '));
        await page.evaluate(() => { if (!boardFriendsOnly) toggleBoardFriends(); });
        b = await board('', 'average');
        const pat = b.find(x => /^Pat /.test(x)) || '';
        check(`${label}: all-time average ignores late plays (Pat 2,500 from 12-18 + 12-16 on-day)`, /2,500$/.test(pat), b.join(' | '));
        check(`${label}: all-time has no late-only player`, !b.some(x => /^Zed /.test(x)), b.join(' | '));
        await page.evaluate(() => { if (boardFriendsOnly) toggleBoardFriends(); });
    });

    // 3 + 5. Head-to-head and Friends list
    await part('head-to-head', async () => {
        await page.evaluate(() => { switchTab('records'); showRecordsView('friends'); });
        const list = await page.evaluate(() => [...document.querySelectorAll('#friends-scroll .leaderboard-item')].map(li => li.querySelector('.leaderboard-name').textContent + ' ' + li.querySelector('.leaderboard-score').textContent));
        check(`${label}: Friends tab: Pat 2–0–0 (a late day counts)`, list.includes('Pat 2–0–0'), list.join(' | '));
        await tap('#friends-scroll .leaderboard-item[data-key="u_friendPat"]');
        const h = await page.evaluate(() => ({
            record: document.getElementById('h2h-record').textContent, margin: document.getElementById('h2h-margin').textContent,
            days: [...document.querySelectorAll('#friends-scroll .h2h-day')].map(d => d.dataset.date + (d.querySelector('.late-tag') ? ' late' : '') + ' ' + d.children[1].textContent.trim())
        }));
        check(`${label}: head-to-head 2–0–0, avg +450`, h.record === '2–0–0' && h.margin === '+450', `${h.record} ${h.margin}`);
        check(`${label}: on-day row wins (12-16: 3,000 – 2,500, no tag)`, h.days.includes('2026-12-16 3,000 – 2,500'), h.days.join(' | '));
        check(`${label}: the late day is listed with a "late" tag (12-14: 2,400 – 2,000)`, h.days.includes('2026-12-14 late 2,400 – 2,000'), h.days.join(' | '));
        check(`${label}: head-to-head has no sideways overflow`, !await overflow());
        await shot('h2h-late');
    });

    // 3. Compare with a late friend (from the head-to-head)
    const cmp = root => page.evaluate(root => {
        const t = document.querySelector(root + ' .cmp-table');
        if (!t) return null;
        const ths = [...t.querySelectorAll('thead th')].slice(1);
        const rows = [...t.querySelectorAll('tbody tr')];
        return { head: ths.map(th => (th.querySelector('.cmp-name') || th).textContent + (th.querySelector('.late-tag') ? '(late)' : '')).join(','),
            total: [...rows[rows.length - 1].querySelectorAll('td')].slice(1).map(td => td.textContent.trim()).join(','),
            tagVisible: ths.every(th => { const g = th.querySelector('.late-tag'); if (!g) return true; const r = g.getBoundingClientRect(), p = th.getBoundingClientRect(); return r.width > 0 && r.right <= p.right + 1 && r.left >= p.left - 1; }) };
    }, root);
    await part('compare', async () => {
        await tap('#friends-scroll .h2h-day[data-date="2026-12-14"]');
        await page.waitForSelector('#compare-scroll .cmp-table', { timeout: 10000 });
        let c = await cmp('#compare-scroll');
        check(`${label}: compare on a late day: You (late), Pat (late)`, c && c.head === 'You(late),Pat(late)', c && c.head);
        check(`${label}: compare totals 2,400 / 2,000`, c && c.total === '2,400,2,000', c && c.total);
        check(`${label}: "late" tags fit inside their columns`, c && c.tagVisible);
        check(`${label}: compare has no sideways overflow`, !await overflow());
        await shot('compare-late');
        await tap('#compare-view .qb-back');
        await tap('#friends-scroll .h2h-day[data-date="2026-12-16"]');
        await page.waitForSelector('#compare-scroll .cmp-table', { timeout: 10000 });
        c = await cmp('#compare-scroll');
        check(`${label}: compare 12-16: Pat's on-day 2,500 wins over the late 4,000 (no tag)`, c && c.head === 'You,Pat' && c.total === '3,000,2,500', c && `${c.head} ${c.total}`);
        await tap('#compare-view .qb-back');
        // Under a past day's board: Compare offered when the friend only played it late (12-14)
        const link = await page.evaluate(() => { closeHeadToHead(); showRecordsView('board'); setLeaderboardMode('day'); setLeaderboardView('2026-12-14'); renderRecords();
            return document.getElementById('lb-compare-link').style.display; });
        check(`${label}: a past day's board offers Compare when a friend played it late`, link === 'block', link);
    });

    // 6. You finish a late play; a friend finishes the same day after you: the compare appears live
    await part('live refresh after a late play', async () => {
        await page.evaluate(() => {
            delete dailyLateAll['2026-12-14'].u_friendPat;
            dailyLateAll = Object.assign({}, dailyLateAll);
            switchTab('test'); dailyFrom = 'archive'; showDailyResults('2026-12-14'); renderRecords();
        });
        await page.waitForTimeout(500);
        const before = await page.evaluate(() => document.getElementById('daily-compare').style.display);
        // What the dailyLate listener does when Pat's row arrives
        await page.evaluate(row => { dailyLateAll = Object.assign({}, dailyLateAll, { '2026-12-14': Object.assign({}, dailyLateAll['2026-12-14'], { u_friendPat: row }) }); renderRecords(); }, LATE['2026-12-14'].u_friendPat);
        await page.waitForSelector('#daily-compare .cmp-table', { timeout: 10000 }).catch(() => {});
        const c = await cmp('#daily-compare');
        check(`${label}: results of your late play: no compare until a friend has played`, before === 'none', before);
        check(`${label}: Pat finishes after you → "You vs friends" appears with both late`, c && c.head === 'You(late),Pat(late)' && c.total === '2,400,2,000', c && `${c.head} ${c.total}`);
        check(`${label}: results have no sideways overflow`, !await overflow());
        await page.evaluate(() => document.getElementById('daily-compare').scrollIntoView({ block: 'start' }));
        await shot('results-compare-late');
    });

    // 3. Past quizzes marks and the next day neither has done
    await part('Past quizzes', async () => {
        await page.evaluate(() => { leaveDaily(); openDailyArchive(); });
        const a = await page.evaluate(() => {
            const row = d => { const li = document.querySelector(`#daily-archive-list li[data-date="${d}"]`); return li ? [...li.querySelectorAll('.fr-mark')].map(m => m.textContent + (m.classList.contains('late') ? '~' : m.classList.contains('did') ? '+' : '-')).join('') : null; };
            const next = document.getElementById('archive-next');
            return { d17: row('2026-12-17'), d16: row('2026-12-16'), d12: row('2026-12-12'), d14: row('2026-12-14'), nextDate: next && next.dataset.date,
                title: (document.querySelector('#daily-archive-list li[data-date="2026-12-17"] .fr-mark') || {}).title };
        });
        check(`${label}: 12-17 Pat played late: Pat's mark is the late kind`, a.d17 === 'P~S-' && a.title === 'Pat played late', `${a.d17} "${a.title}"`);
        check(`${label}: 12-16 Pat on-day (and late): normal filled mark`, a.d16 === 'P+S-', a.d16);
        check(`${label}: 12-12 Samfix (no account) late: marked late`, a.d12 === 'P-S~', a.d12);
        check(`${label}: "Next one neither of us has done" skips Pat's late day → 12-15`, a.nextDate === '2026-12-15', a.nextDate);
        check(`${label}: Past quizzes has no sideways overflow`, !await overflow());
        await shot('missed-late');
    });

    check(`${label}: no page errors`, errors.length === 0, errors.join(' | '));
    check(`${label}: no database writes reached the server`, writes === 0, String(writes));
    await browser.close();
}

try {
    await run(pw.webkit, { ...pw.devices['iPhone 13'], viewport: { width: 393, height: 659 } }, 'phone');
    await run(pw.chromium, { viewport: { width: 1440, height: 900 } }, 'laptop');
} finally { if (server) server.kill(); }
const failed = results.filter(r => !r).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
