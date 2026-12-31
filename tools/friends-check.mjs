// friends-check: Tim's 2026-12-19 friends list.
//   "I like doing past daily quizes with other people at the same time for quizes that we missed and then
//    comparing when we're done … making a group or friends … easily find the daily quizes you haven't done
//    yet … for each daily quiz that you've both taken, who got the higher score, or the same thing but with
//    questions." + "I think the past quizes button should be more clear aswell."
// Checks, on the phone (WebKit 393×659) and the laptop (Chrome 1440×900):
//   1. home: a labelled Past quizzes button with the count, visible without scrolling; home still fits
//   2. add and remove a friend from a real leaderboard row (device list)
//   3. the Friends filter on today's board, a past day's board and the all-time board (fixture)
//   4. Past quizzes: each friend's mark per day; "Next one neither of us has done" opens the right day
//   5. head-to-head numbers against a hand-computed fixture (real dailyScores row shapes)
//   6. compare screen (Records and after a daily) lights the closer guess
//   7. no sideways overflow, no page errors, no database writes
//
//   node tools/friends-check.mjs [--port 8799] [--app <index.html>] [--shots <dir>] [--url <live app url>]
// Local: served through tools/fresh-check.mjs --serve (writes are no-ops). --url: the same write stub is
// injected into the live page. Reads are live; the fixture replaces dailyScores in the page only.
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
const TODAY = '2026-12-19';   // pinned with estimatorQuizTestDate so the fixture's days never move

const results = [];
const check = (name, ok, detail = '') => { results.push(!!ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  (' + detail + ')' : ''}`); };

// Same no-op write stub as fresh-check.mjs, for the live page
const STUB = `<script>(function () {
    window.__writes = { count: 0, list: [] };
    var R = firebase.database.Reference.prototype;
    function note(op, ref) { window.__writes.count++; window.__writes.list.push(op + ' ' + String(ref)); }
    ['set', 'update', 'remove', 'setWithPriority', 'setPriority'].forEach(function (m) { if (R[m]) R[m] = function () { note(m, this); return Promise.resolve(); }; });
    R.transaction = function () { note('transaction', this); return Promise.resolve({ committed: false, snapshot: null }); };
    var push = R.push;
    R.push = function (value) { var ref = push.call(this); if (value === undefined) return ref; note('push', this);
        ref.then = function (a, b) { return Promise.resolve().then(a, b); }; ref.catch = function () { return Promise.resolve(); }; return ref; };
})();</script>`;

// ---- The fixture: rows copied from real dailyScores shapes ({name, score, pts[5], g[5]}; ids are push ids or
// u_<uid>). "Me" plays signed out on this device (dailyLocal ids match the board rows). Friends: Pat (account)
// and Samfix (no account: a new push id every day, same name). Zed is not a friend.
const ME = (id, score, pts, g, late) => ({ id, score, pts, g, late });
const days = {
    '2026-12-19': { pat: [2222.2, [500, 400, 322.2, 500, 500], [10, 20, 30, 40, 50]], zed: [3333.3, [700, 700, 700, 633.3, 600], [1, 2, 3, 4, 5]] },
    '2026-12-18': { me: ME('-meA18', 2500, [600, 400, 500, 500, 500], [11, 22, 33, 44, 55]), pat: [2600, [400, 600, 500, 600, 500], [12, 21, 33, 40, 55]] },
    '2026-12-17': { pat: [1900.5, [380.1, 380.1, 380.1, 380.1, 380.1], [1, 1, 1, 1, 1]] },
    '2026-12-16': { me: ME('-meA16', 3044.1, [993.7, 697.8, 804.2, 102.1, 446.3], [10000000, 2500, 30, 2000000000, 17]),
        pat: [3030.4, [766, 906.7, 609.5, 748.2, 0], [25000000, 4000, 150, 10000000000, 1500]],
        zed: [2749.1, [871.3, 995.7, 0, 0, 882.1], [20000000, 6000, 50000, 80000000, 60]] },
    '2026-12-15': { me: ME('-meA15', 1783.5, [0, 2.7, 960.9, 102.1, 717.8], [40000, 125, 75, 2000000000, 75]),
        pat: [2749.1, [871.3, 995.7, 0, 0, 882.1], [20000000, 6000, 50000, 80000000, 60]] },
    '2026-12-14': { me: ME('-meA14', 2065.2, [382.1, 39.1, 82.6, 667, 894.4], [2500000, 350, 500, 70000000000, 30]),
        pat: [2065.2, [382.1, 39.1, 82.6, 667, 894.4], [2500000, 350, 500, 70000000000, 30]] },
    '2026-12-13': { me: ME('-meA13', 3225.6, [475.4, 987.9, 232.5, 635.4, 894.4], [3000000, 8000, 300, 8000000000, 30]),
        pat: [1268.2, [0, 0, 846.1, 400, 22.1], [10000, 12, 100, 5000000000, 300]] },
    '2026-12-12': { pat: [1942.4, [16.4, 431.2, 82.6, 748.2, 664], [500000, 30000, 500, 10000000000, 80]], sam: [2000, [400, 400, 400, 400, 400], [1, 1, 1, 1, 1]] },
    '2026-12-11': { me: ME('-meA11', 2500, [500, 500, 500, 500, 500], [5, 5, 5, 5, 5], true), sam: [2100, [420, 420, 420, 420, 420], [2, 2, 2, 2, 2]] },
    '2026-12-10': { zed: [1500, [300, 300, 300, 300, 300], [3, 3, 3, 3, 3]] },
    '2026-12-09': { me: ME('-meA09', 2400, [480, 480, 480, 480, 480], [4, 4, 4, 4, 4]), zed: [2000, [400, 400, 400, 400, 400], [6, 6, 6, 6, 6]] },
};
// Hand-computed, me vs Pat, shared days 12-18 L −100 · 12-16 W +13.7 · 12-15 L −965.6 · 12-14 T 0 · 12-13 W +1,957.4
//   W–L–T 2–2–1; average margin (−100 + 13.7 − 965.6 + 0 + 1957.4) / 5 = 905.5 / 5 = +181.1 → "+181"
//   biggest win Dec. 13 +1,957; biggest loss Dec. 15 −966; streak: newest is a loss, the one before a win → L1
//   closer questions (more points): 12-18 me 1 Pat 2 same 2 · 12-16 me 3 Pat 2 · 12-15 me 2 Pat 3 · 12-14 same 5
//   · 12-13 me 4 Pat 1 → me 10, Pat 8, same 7
// Me vs Samfix: only 12-11 (my late play, on this device only; 2,500 vs 2,100) → 1–0–0
// Next day neither did (newest first, before today): with Pat → 2026-12-10; with Samfix → 2026-12-17
const H2H_PAT = { record: '2–2–1', margin: '+181', streak: 'L1', closer: '10–8', best: 'Dec. 13, 2026', bestM: '+1,957', worst: 'Dec. 15, 2026', worstM: '−966', days: 5 };

function buildFixture() {
    const scores = {}, local = {};
    let n = 0;
    for (const [date, d] of Object.entries(days)) {
        const rows = scores[date] = {};
        if (d.me && !d.me.late) rows[d.me.id] = { name: 'Me', score: d.me.score, pts: d.me.pts, g: d.me.g };
        if (d.me) local[date] = Object.assign({ done: true, name: 'Me', id: d.me.id, score: d.me.score, max: 5000, pts: d.me.pts, guesses: d.me.g, maxes: [1000, 1000, 1000, 1000, 1000] }, d.me.late ? { late: true } : {});
        if (d.pat) rows.u_friendPat = { name: 'Pat', score: d.pat[0], pts: d.pat[1], g: d.pat[2] };
        if (d.sam) rows['-samfix' + (n++)] = { name: 'Samfix', score: d.sam[0], pts: d.sam[1], g: d.sam[2] };
        if (d.zed) rows.u_notAFriend = { name: 'Zed', score: d.zed[0], pts: d.zed[1], g: d.zed[2] };
    }
    return { scores, local };
}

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
    await context.addInitScript(today => { try { localStorage.setItem('estimatorQuizTestDate', today); } catch (e) {} }, TODAY);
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

    await page.goto(URL_);
    await page.waitForFunction(() => typeof dailyScoresAll !== 'undefined' && Object.keys(dailyScoresAll).length > 5 && accountReady, null, { timeout: 30000 });
    await page.waitForTimeout(800);
    await noModal();

    // 1. Home
    const home = await page.evaluate(() => {
        const b = document.getElementById('home-past-btn');
        const r = b && b.getBoundingClientRect();
        const after = b ? getComputedStyle(b, '::after').content : '';
        return { exists: !!b, text: b ? b.textContent.trim() : '', count: b ? b.dataset.count || '' : '', after, bottom: r ? r.bottom : 0, h: r ? r.height : 0,
            border: b ? getComputedStyle(b).borderTopWidth : '', sh: document.documentElement.scrollHeight, ih: innerHeight };
    });
    const pastDays = Math.round((Date.UTC(2026, 11, 19) - Date.UTC(2026, 9, 9)) / 86400000);   // 10-09 … 12-18
    check(`${label}: home has a labelled Past quizzes button`, home.exists && home.text === 'Past quizzes' && home.border !== '0px', `${home.text} border ${home.border}`);
    check(`${label}: it says how many past days are left to play`, home.count === `${pastDays} to play` && /to play/.test(home.after), `${home.count} | ${home.after}`);
    check(`${label}: visible without scrolling`, home.exists && home.h > 20 && home.bottom <= home.ih, `bottom ${Math.round(home.bottom)} of ${home.ih}`);
    if (phone) check(`${label}: home still fits (scrollHeight ${home.sh} ≤ ${home.ih})`, home.sh <= home.ih);
    check(`${label}: home has no sideways overflow`, !await overflow());
    await shot('home');

    // Each part reports a FAIL instead of stopping the run when the app lacks something (an old build)
    const part = async (name, fn) => { try { await fn(); } catch (e) { check(`${label}: ${name}`, false, String(e.message).split('\n')[0]); } };

    // 2. Add and remove a friend from a real leaderboard row (Day board of a real past day with players)
    await part('add/remove a friend', async () => {
    await page.evaluate(() => {
        switchTab('records'); showRecordsView('board'); setLeaderboardMode('day');
        const d = Object.keys(dailyScoresAll).filter(k => /^\d{4}-/.test(k) && k < dailyToday() && Object.keys(dailyScoresAll[k] || {}).length >= 2).sort().pop();
        setLeaderboardView(d); renderRecords();
    });
    await tap('#leaderboard .leaderboard-item.tappable:not(.mine)');
    const addBtn = page.locator('#leaderboard .leaderboard-detail .friend-btn');
    check(`${label}: a tapped player has "+ Add friend"`, await addBtn.count() === 1 && (await addBtn.textContent()) === '+ Add friend');
    if (await addBtn.count()) {
        const key = await addBtn.getAttribute('data-key');
        await noModal(); await addBtn.click();
        const added = await page.evaluate(k => ({ list: JSON.parse(localStorage.getItem('estimatorQuizFriends') || '[]'), inMem: friends.includes(k) }), key);
        check(`${label}: Add friend saves the player on this device`, added.inMem && added.list.includes(key), key);
        check(`${label}: the button now says Remove friend`, (await addBtn.textContent()) === 'Remove friend');
        await noModal(); await addBtn.click();
        const removed = await page.evaluate(k => ({ list: JSON.parse(localStorage.getItem('estimatorQuizFriends') || '[]'), inMem: friends.includes(k) }), key);
        check(`${label}: Remove friend takes them off`, !removed.inMem && !removed.list.includes(key));
    } else { check(`${label}: Add friend saves the player on this device`, false); }
    });

    // Fixture in (the live dailyScores listener is switched off first so it can't overwrite it)
    await part('Friends filter on the boards', async () => {
    const fx = buildFixture();
    await page.evaluate(({ scores, local }) => {
        database.ref('dailyScores').off();
        dailyScoresAll = scores;
        dailyLocal = local;
        saveFriends(['u_friendPat', 'n_samfix'], false);
        localStorage.removeItem('estimatorQuizArchiveWith');
        renderDailyCard(); renderRecords();
    }, fx);

    // 3. Friends filter on the three day/all-time boards
    const board = async (view, mode) => page.evaluate(({ view, mode }) => {
        setLeaderboardMode(mode); if (mode === 'day') { setLeaderboardView(view); renderRecords(); }
        return [...document.querySelectorAll('#leaderboard .leaderboard-item .leaderboard-name')].map(e => e.textContent);
    }, { view, mode });
    let names = await board(TODAY, 'day');
    check(`${label}: today, Friends off shows everyone`, names.includes('Zed') && names.includes('Pat'), names.join(','));
    await tap('#lb-friends');
    names = await board(TODAY, 'day');
    check(`${label}: today, Friends on: only friends (and you)`, names.join(',') === 'Pat', names.join(','));
    check(`${label}: Friends switch shows as on`, await page.evaluate(() => document.getElementById('lb-friends').classList.contains('active')));
    names = await board('2026-12-16', 'day');
    check(`${label}: past day, Friends on: you + Pat, not Zed`, names.join(',') === 'Me,Pat', names.join(','));
    check(`${label}: past day you played with a friend on it offers Compare`, await page.locator('#lb-compare-link').isVisible());
    await shot('board-friends');
    names = await board('', 'average');
    check(`${label}: all-time, Friends on: you + friends whatever their day count`, names.slice().sort().join(',') === 'Me,Pat,Samfix', names.join(','));
    await tap('#lb-friends');
    names = await board('', 'average');
    check(`${label}: all-time, Friends off: back to the 11+ day rule (nobody in the fixture)`, names.length === 0, names.join(','));
    check(`${label}: Friends filter stays put after a reload-style re-render`, await page.evaluate(() => localStorage.getItem('estimatorQuizBoardFriends') === '0'));
    check(`${label}: boards have no sideways overflow`, !await overflow());
    });

    // 4. Past quizzes: marks and the next day neither has done
    await part('Past quizzes marks + next one', async () => {
    await page.evaluate(() => { switchTab('test'); openDailyArchive(); });
    const arch = await page.evaluate(() => {
        const row = d => { const li = document.querySelector(`#daily-archive-list li[data-date="${d}"]`); return li ? [...li.querySelectorAll('.fr-mark')].map(m => m.textContent + (m.classList.contains('did') ? '+' : '-')).join('') + '|' + li.lastElementChild.textContent.trim() : null; };
        const next = document.getElementById('archive-next');
        return { d16: row('2026-12-16'), d17: row('2026-12-17'), d12: row('2026-12-12'), d10: row('2026-12-10'), d11: row('2026-12-11'),
            next: next && next.textContent, nextDate: next && next.dataset.date, picker: !!document.getElementById('archive-with'),
            rows: document.querySelectorAll('#daily-archive-list li').length };
    });
    check(`${label}: Past quizzes lists every day 10-09 to yesterday`, arch.rows === pastDays, String(arch.rows));
    check(`${label}: both played (12-16): Pat filled, Samfix empty, your score`, /^P\+S-\|3,044/.test(arch.d16 || ''), arch.d16);
    check(`${label}: only Pat (12-17): Pat filled, you Play`, arch.d17 === 'P+S-|Play', arch.d17);
    check(`${label}: both friends, not you (12-12)`, arch.d12 === 'P+S+|Play', arch.d12);
    check(`${label}: you only, late (12-11): your score, Samfix filled`, /^P-S\+\|2,500/.test(arch.d11 || ''), arch.d11);
    check(`${label}: nobody you follow (12-10)`, arch.d10 === 'P-S-|Play', arch.d10);
    // 2026-12-20: the friend picker is gone (Tim: "it only switches the order of the list"); "next" looks at every friend
    check(`${label}: button "Next one none of us has done" → 12-10 (nobody of you, Pat, Samfix)`, arch.next === 'Next one none of us has done' && arch.nextDate === '2026-12-10', `${arch.next} ${arch.nextDate}`);
    check(`${label}: several friends: no friend picker any more`, !arch.picker);
    check(`${label}: Past quizzes has no sideways overflow`, !await overflow());
    await shot('missed');
    const one = await page.evaluate(() => { saveFriends(['n_samfix'], false); openDailyArchive(); const b = document.getElementById('archive-next'); const r = { t: b.textContent, d: b.dataset.date }; saveFriends(['u_friendPat', 'n_samfix'], false); openDailyArchive(); return r; });
    check(`${label}: one friend (Samfix) → "Next one neither of us has done" → 12-17`, one.t === 'Next one neither of us has done' && one.d === '2026-12-17', `${one.t} ${one.d}`);
    await tap('#archive-next');
    await page.waitForFunction(() => document.getElementById('daily-intro').style.display === 'block', null, { timeout: 8000 }).catch(() => {});
    const intro = await page.evaluate(() => ({ shown: document.getElementById('daily-intro').style.display === 'block', date: dailyIntroDate, label: document.getElementById('daily-intro-number').textContent }));
    check(`${label}: the button opens that day's quiz`, intro.shown && intro.date === '2026-12-10', `${intro.date} ${intro.label}`);
    });

    // 5. Head-to-head
    await part('head-to-head', async () => {
    await page.evaluate(() => { resetTest(); switchTab('records'); showRecordsView('friends'); });
    const list = await page.evaluate(() => [...document.querySelectorAll('#friends-scroll .leaderboard-item')].map(li => li.querySelector('.leaderboard-name').textContent + ' ' + li.querySelector('.leaderboard-score').textContent));
    check(`${label}: Friends tab lists Pat 2–2–1 and Samfix 1–0–0`, list.join('|') === 'Pat 2–2–1|Samfix 1–0–0', list.join('|'));
    await tap('#friends-scroll .leaderboard-item[data-key="u_friendPat"]');
    const h = await page.evaluate(() => {
        const t = id => (document.getElementById(id) || {}).textContent || '';
        return { record: t('h2h-record'), margin: t('h2h-margin'), streak: t('h2h-streak'), closer: t('h2h-closer'), best: t('h2h-best'), worst: t('h2h-worst'),
            days: document.querySelectorAll('#friends-scroll .h2h-day').length, title: document.querySelector('#friends-scroll .qb-title').textContent };
    });
    check(`${label}: head-to-head title`, h.title === 'You vs Pat', h.title);
    check(`${label}: W–L–T ${H2H_PAT.record}`, h.record === H2H_PAT.record, h.record);
    check(`${label}: average margin ${H2H_PAT.margin}`, h.margin === H2H_PAT.margin, h.margin);
    check(`${label}: current streak ${H2H_PAT.streak}`, h.streak === H2H_PAT.streak, h.streak);
    check(`${label}: closer guesses ${H2H_PAT.closer}`, h.closer === H2H_PAT.closer, h.closer);
    check(`${label}: biggest win ${H2H_PAT.best} ${H2H_PAT.bestM}`, h.best.includes(H2H_PAT.best) && h.best.includes(H2H_PAT.bestM), h.best);
    check(`${label}: biggest loss ${H2H_PAT.worst} ${H2H_PAT.worstM}`, h.worst.includes(H2H_PAT.worst) && h.worst.includes(H2H_PAT.worstM), h.worst);
    check(`${label}: ${H2H_PAT.days} shared days listed`, h.days === H2H_PAT.days, String(h.days));
    check(`${label}: head-to-head has no sideways overflow`, !await overflow());
    await shot('h2h');
    });

    // 6. Compare (from a shared day) — 12-16: Q1 you 993.7 vs Pat 766 → yours lit; Q2 Pat's; total yours
    await part('compare', async () => {
    await tap('#friends-scroll .h2h-day[data-date="2026-12-16"]');
    await page.waitForSelector('#compare-scroll .cmp-table', { timeout: 10000 }).catch(() => {});
    const cmp = async root => page.evaluate(root => {
        const t = document.querySelector(root + ' .cmp-table');
        if (!t) return null;
        const rows = [...t.querySelectorAll('tbody tr')];
        const lit = r => [...r.querySelectorAll('td')].slice(1).map(td => td.classList.contains('closer') ? 1 : 0).join('');
        return { head: [...t.querySelectorAll('thead th')].slice(1).map(th => th.textContent).join(','), q1: lit(rows[0]), q2: lit(rows[1]), total: lit(rows[rows.length - 1]),
            n: rows.length, g1: rows[0].querySelectorAll('td')[1].querySelector('.cmp-g').textContent };
    }, root);
    let c = await cmp('#compare-scroll');
    check(`${label}: compare opens from head-to-head (You, Pat)`, c && c.head === 'You,Pat', c && c.head);
    check(`${label}: compare lights the closer guess (Q1 yours, Q2 Pat's, total yours)`, c && c.q1 === '10' && c.q2 === '01' && c.total === '10', c && `${c.q1} ${c.q2} ${c.total}`);
    check(`${label}: compare shows the guesses (Q1 "10 mil.")`, c && c.g1 === '10 mil.', c && c.g1);
    check(`${label}: compare has no sideways overflow`, !await overflow());
    await shot('compare');
    await tap('#compare-view .qb-back');
    check(`${label}: Back returns to the head-to-head`, await page.evaluate(() => document.getElementById('friends-view').style.display !== 'none' && !!document.querySelector('#friends-scroll .h2h-day')));

    // ... and right after a daily: the results of 12-16 show the compare under the score
    await page.evaluate(() => { switchTab('test'); dailyFrom = 'archive'; showDailyResults('2026-12-16'); });
    await page.waitForSelector('#daily-compare .cmp-table', { timeout: 10000 }).catch(() => {});
    c = await cmp('#daily-compare');
    check(`${label}: a daily's results compare with friends who played it`, c && c.head === 'You,Pat' && c.q1 === '10' && c.total === '10', c && `${c.head} ${c.q1} ${c.total}`);
    check(`${label}: results have no sideways overflow`, !await overflow());
    await page.evaluate(() => document.getElementById('daily-compare').scrollIntoView({ block: 'start' }));
    await shot('results-compare');
    await page.evaluate(() => { showDailyResults('2026-12-09'); });   // only you and Zed (not a friend)
    await page.waitForTimeout(300);
    check(`${label}: no friend on that day: no compare box`, await page.evaluate(() => document.getElementById('daily-compare').style.display === 'none'));
    });

    check(`${label}: no page errors`, errors.length === 0, errors.join(' | '));
    check(`${label}: no database writes`, writes === 0, String(writes));
    await browser.close();
}

try {
    await run(pw.webkit, { ...pw.devices['iPhone 13'], viewport: { width: 393, height: 659 } }, 'phone', true);
    await run(pw.chromium, { viewport: { width: 1440, height: 900 } }, 'laptop', false);
} finally { if (server) server.kill(); }
const failed = results.filter(r => !r).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
