// invite-check: Share right under the daily's squares, and "Invite a friend" links (2026-12-29).
// Checks, at 320/375/393 (WebKit) and 1440 (Chrome), all writes stubbed. Run it again with CHECK_FONT=Verdana.
//   1. daily results: Share and Invite under the squares, on screen without scrolling, on one line, also when
//      friends are compared; only one Share button; Records → Friends has the invite too
//   2. what's shared: the link holds the player key, percent-encoded, no email, no name for an account;
//      no button before you've played (or for a name with an @)
//   3. opening a link: nothing is added or written without a tap; [Add friend] adds exactly that key;
//      [Not now] doesn't and isn't asked again; the name comes from the board; markup in it stays text
//   4. bad links (unknown, own, already a friend, script, path, email, too long) ask nothing
//   5. survives the root forwarder page and the new-build reload; the address is clean afterwards
//
//   node tools/invite-check.mjs [--port 8851] [--app <index.html>] [--root <forwarder index.html>] [--shots <dir>]
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';

const argv = process.argv.slice(2);
const opt = (name, dflt) => { const i = argv.indexOf('--' + name); return i >= 0 && argv[i + 1] ? argv[i + 1] : dflt; };
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = +opt('port', 8851);
const APP = resolve(opt('app', join(ROOT, 'Estimator_Quiz', 'index.html')));
const FORWARDER = readFileSync(resolve(opt('root', join(ROOT, 'index.html'))), 'utf8');
const SHOTS = opt('shots', '');
const BASE = `http://localhost:${PORT}/`;
const URL_ = BASE + 'Estimator_Quiz/';
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const TODAY = '2026-12-19';   // a real scheduled day (its questions are read live)

const results = [];
const check = (name, ok, detail = '') => { results.push(!!ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  (' + detail + ')' : ''}`); };

const server = spawn(process.execPath, [join(ROOT, 'tools', 'fresh-check.mjs'), '--serve', '--port', String(PORT), '--app', APP], { stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((ok, fail) => { server.stdout.once('data', ok); server.once('exit', () => fail(new Error('server did not start'))); });
let pw;
try { pw = await import('playwright'); }
catch { pw = createRequire(join(homedir(), '.claude', 'tools', 'package.json'))('playwright'); }

async function run(browserType, opts, label) {
    const browser = await browserType.launch(browserType.name() === 'chromium' ? { channel: 'chrome' } : {});
    const errors = [];
    let frames = 0;
    const part = async (name, fn) => { try { await fn(); } catch (e) { check(`${label}: ${name}`, false, String(e.message).split('\n')[0]); } };

    // A new device each time. local = its localStorage
    async function open(url, local = {}, wait = true) {
        const context = await browser.newContext(opts);
        await context.addInitScript(([today, local]) => { try {
            if (!localStorage.getItem('__inviteCheck')) {
                localStorage.setItem('__inviteCheck', '1');
                localStorage.setItem('estimatorQuizTestDate', today);
                Object.entries(local).forEach(([k, v]) => localStorage.setItem(k, v));
            }
            sessionStorage.setItem('loads', String(Number(sessionStorage.getItem('loads') || 0) + 1));
        } catch (e) {} }, [TODAY, local]);
        await context.route(u => u.pathname === '/', route => route.fulfill({ contentType: 'text/html', body: FORWARDER }));
        const page = await context.newPage();
        page.on('pageerror', e => { if (!/firebaseio\.com\/\.lp\?disconn/.test(e.message)) errors.push(e.message); });
        page.on('websocket', ws => ws.on('framesent', f => { if (/"a":"(p|m|o|om|oc)"/.test(String(f.payload))) frames++; }));
        await page.goto(url);
        if (wait) {
            await page.waitForFunction(() => typeof dailyScoresAll !== 'undefined' && Object.keys(dailyScoresAll).length > 5 && accountReady
                && recordsLoaded && dailyLateLoaded && questions.length > 1000, null, { timeout: 40000 });
            await page.waitForTimeout(1300);
        }
        return page;
    }
    const ask = page => page.evaluate(() => { const d = document.getElementById('ask-dialog'); return d.classList.contains('show') ? document.getElementById('ask-dialog-title').textContent : ''; });
    const friendsOf = page => page.evaluate(() => friends.slice());
    const shot = async (page, name) => { if (SHOTS) { await page.waitForTimeout(250); await page.screenshot({ path: join(SHOTS, `${label}-${name}.png`) }); } };

    // Real players to invite: an account and a name without one, off the public board
    const first = await open(URL_);
    const who = await first.evaluate(() => {
        const names = playerNames(), keys = Object.keys(names).sort();
        const u = keys.find(k => /^u_[A-Za-z0-9_-]+$/.test(k) && names[k]), n = keys.find(k => /^n_[a-z]{3,12}$/.test(k));
        return { u, uName: names[u], n, nName: names[n] };
    });
    const link = key => `${URL_}?friend=${encodeURIComponent(key)}`;

    await part('results', async () => {
        const results_ = f => first.evaluate(async f => {
            const five = v => [v, v, v, v, v], d = dailyToday();
            currentUser = f.uid ? { uid: f.uid, email: 'secret@example.com' } : null;
            accountData = f.uid ? { name: 'Tim H' } : null;
            dailyLocal = f.played === false ? {} : { [d]: { done: true, name: f.name || 'Tim H', id: f.uid ? 'u_' + f.uid : '-x1', score: 3456, max: 5000, pts: five(691.2), guesses: five(77), maxes: five(1000) } };
            friends = f.friends || [];
            const pat = { name: 'Pat', score: 4321, pts: five(864.2), g: five(77) };
            database.ref('dailyScores').off();
            dailyScoresAll = Object.assign({}, dailyScoresAll, { [d]: { u_pat: pat, u_kim: { ...pat, name: 'Kim' } } });
            await loadDailyQuestions(d);
            window.__shared = [];
            navigator.share = o => { window.__shared.push(o.text); return Promise.resolve(); };
            Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: t => { window.__shared.push(t); return Promise.resolve(); } } });
            if (f.played !== false) { switchTab('test'); showDailyResults(d); }
            window.scrollTo(0, 0);
        }, f);
        const where = () => first.evaluate(() => {
            const seen = e => e && e.offsetHeight > 0, box = e => { const r = e.getBoundingClientRect(); return { t: Math.round(r.top), b: Math.round(r.bottom), l: Math.round(r.left), r: Math.round(r.right), h: Math.round(r.height) }; };
            const share = [...document.querySelectorAll('#final-results button')].filter(b => seen(b) && b.textContent.trim() === 'Share');
            const inv = [...document.querySelectorAll('#final-results button')].find(b => seen(b) && b.textContent.trim() === 'Invite a friend');
            return { n: share.length, share: share[0] && box(share[0]), inv: inv && box(inv), sq: box(document.getElementById('daily-squares')), card: box(document.getElementById('daily-final')), cmp: seen(document.getElementById('daily-compare')) ? box(document.getElementById('daily-compare')) : null,
                ih: innerHeight, iw: innerWidth, y: scrollY, over: document.documentElement.scrollWidth > document.documentElement.clientWidth };
        });
        for (const [name, f] of [['alone', { uid: 'shareMe' }], ['with friends compared', { uid: 'shareMe', friends: ['u_pat', 'u_kim'] }]]) {
            await results_(f);
            const w = await where();
            check(`${label}: results ${name}: one Share, right under the squares, on screen without scrolling`, w.n === 1 && w.share.t >= w.sq.b && w.share.t - w.sq.b < 30 && w.share.b <= w.ih && w.y === 0 && (!w.cmp || w.share.b <= w.cmp.t), JSON.stringify(w));
            check(`${label}: results ${name}: Invite beside it, one line, inside the card`, w.inv && w.inv.t < w.share.b && w.inv.h <= 50 && w.inv.l >= w.share.r && w.inv.r <= w.card.r && w.share.l >= w.card.l && !w.over, JSON.stringify([w.share, w.inv, w.card]));
            check(`${label}: results ${name}: friends are compared`, !!w.cmp === !!f.friends);
            await shot(first, name === 'alone' ? 'results' : 'results-friends');
        }
        await first.evaluate(() => { shareDaily(); shareInvite(); });
        const shared = await first.evaluate(() => window.__shared);
        check(`${label}: Share still shares the score`, /^timothyhadfield\.github\.io\/Estimator_Quiz, Dec\. 19\n/.test(shared[0]), JSON.stringify(shared[0]));
        check(`${label}: the invite link carries the account's key and nothing else`, shared[1] && shared[1].endsWith('https://timothyhadfield.github.io/Estimator_Quiz/?friend=u_shareMe') && !/@|secret|Tim H/.test(shared[1]), shared[1]);
        await first.evaluate(() => { switchTab('records'); showRecordsView('friends'); });
        const fr = () => first.evaluate(() => { const b = document.querySelector('#friends-scroll .invite-btn'); if (!b || !b.offsetHeight) return null; const r = b.getBoundingClientRect(); return { t: Math.round(r.top), b: Math.round(r.bottom), ih: innerHeight }; });
        let f = await fr();
        check(`${label}: Records → Friends has the invite on screen`, f && f.t > 0 && f.b <= f.ih, JSON.stringify(f));
        await shot(first, 'friends');
        await first.evaluate(() => { friends = []; renderFriends(); });
        f = await fr();
        check(`${label}: ... with no friends yet too`, f && f.b <= f.ih, JSON.stringify(f));
        await shot(first, 'friends-none');
        await results_({ name: 'Mary Ann & Co' });
        const n = await first.evaluate(() => { window.__shared = []; shareInvite(); return window.__shared[0]; });
        check(`${label}: signed out: the link carries the name's key, encoded`, n && n.endsWith('?friend=n_mary%20ann%20%26%20co'), n);
        for (const [why, f] of [['a name with an @', { name: 'me@example.com' }], ['nothing played', { played: false }]]) {
            await results_(f);
            const r = await first.evaluate(() => { window.__shared = []; shareInvite(); showRecordsView('friends'); return { shared: window.__shared.length, btn: !!document.querySelector('#friends-scroll .invite-btn'), row: document.querySelector('.share-row .invite-btn').hidden }; });
            check(`${label}: ${why}: no invite`, r.shared === 0 && !r.btn && (f.played === false || r.row), JSON.stringify(r));
        }
    });
    await first.context().close();

    await part('open an invite, add', async () => {
        const page = await open(link(who.u));
        check(`${label}: an invite asks, with the name from the board`, await ask(page) === `Add ${who.uName} as a friend?`, await ask(page));
        check(`${label}: ... nothing added or written before a tap`, (await friendsOf(page)).length === 0 && !(await page.evaluate(() => window.__writes.list.some(w => /friends/.test(w)))));
        check(`${label}: ... the address is clean`, await page.evaluate(() => location.search) === '', await page.evaluate(() => location.href));
        const fits = await page.evaluate(() => { const b = [...document.querySelectorAll('#ask-dialog button')].filter(x => x.offsetHeight).map(x => x.getBoundingClientRect()); return b.length === 2 && b.every(r => r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight && r.height < 60); });
        check(`${label}: ... both buttons on screen`, fits);
        await shot(page, 'invite-ask');
        await page.click('#ask-dialog-ok');
        check(`${label}: one tap adds exactly that player`, JSON.stringify(await friendsOf(page)) === JSON.stringify([who.u]), JSON.stringify(await friendsOf(page)));
        await page.reload(); await page.waitForTimeout(3500);
        check(`${label}: ... kept, and not asked again`, await ask(page) === '' && (await friendsOf(page)).length === 1);
        await page.goto(link(who.u)); await page.waitForTimeout(3500);
        check(`${label}: the same link again: already a friend, no question`, await ask(page) === '' && (await friendsOf(page)).length === 1);
        await page.context().close();
    });
    await part('open an invite, not now', async () => {
        const page = await open(link(who.n));
        check(`${label}: a signed-out player's invite asks too`, await ask(page) === `Add ${who.nName} as a friend?`, await ask(page));
        await page.click('#ask-dialog-cancel');
        await page.reload(); await page.waitForTimeout(3500);
        check(`${label}: Not now adds nothing and isn't asked again`, await ask(page) === '' && (await friendsOf(page)).length === 0);
        await page.context().close();
    });
    await part('forwarder', async () => {
        const page = await open(link(who.u).replace(URL_, BASE));
        check(`${label}: through the root forwarder page`, await ask(page) === `Add ${who.uName} as a friend?`, page.url());
        await page.context().close();
    });
    await part('new-build reload', async () => {
        // The first copy says it's old, so the page reloads itself once while the invite is waiting
        const page = await open(link(who.u) + '&fresh', {}, false);
        await page.waitForFunction(() => typeof testState !== 'undefined', null, { timeout: 20000 });
        const before = page.url();
        await page.evaluate(() => location.reload());
        await page.waitForFunction(() => Number(sessionStorage.getItem('loads')) >= 2 && typeof dailyLateLoaded !== 'undefined' && dailyLateLoaded && dailyScoresLoaded && accountReady, null, { timeout: 40000 });
        await page.waitForTimeout(1300);
        check(`${label}: a reload before the answer keeps the invite`, await ask(page) === `Add ${who.uName} as a friend?`, before);
        check(`${label}: other address parts stay`, before.endsWith('?fresh'), before);
        await page.context().close();
    });
    await part('waits for a quiz', async () => {
        const page = await open(URL_);
        const r = await page.evaluate(k => { testState.isActive = true; localStorage.setItem('estimatorQuizInvite', JSON.stringify({ k, t: Date.now() })); offerInvite(); const during = document.getElementById('ask-dialog').classList.contains('show'); testState.isActive = false; offerInvite(); return [during, document.getElementById('ask-dialog').classList.contains('show')]; }, who.u);
        check(`${label}: not asked during a quiz, asked after`, !r[0] && r[1], JSON.stringify(r));
        // A player whose name holds markup, and your own key
        const x = await page.evaluate(() => { closeAsk(false); return new Promise(ok => setTimeout(() => {
            playerNamesCache.names.u_evil = '<img src=x onerror="window.__pwned=1">';
            localStorage.setItem('estimatorQuizInvite', JSON.stringify({ k: 'u_evil', t: Date.now() })); offerInvite();
            const t = document.getElementById('ask-dialog-title'); const out = [t.textContent, t.children.length];
            closeAsk(false); setTimeout(() => { currentUser = { uid: 'evil', email: 'x' }; localStorage.setItem('estimatorQuizInvite', JSON.stringify({ k: 'u_evil', t: Date.now() })); offerInvite();
                ok(out.concat(document.getElementById('ask-dialog').classList.contains('show'), window.__pwned || 0)); currentUser = null; }, 50);
        }, 50)); });
        check(`${label}: markup in a name stays text`, x[0] === 'Add <img src=x onerror="window.__pwned=1"> as a friend?' && x[1] === 0 && x[3] === 0, JSON.stringify(x));
        check(`${label}: your own link asks nothing`, x[2] === false);
        await page.context().close();
    });
    await part('bad links', async () => {
        const page = await open(URL_);
        for (const bad of ['u_nobodyByThisId', 'n_nobody at all', 'u_a/../../x', '<script>window.__pwned=1</script>', 'n_<img src=x onerror=alert(1)>', 'n_me@example.com', 'x_' + who.u, 'u_' + 'a'.repeat(80), '__proto__', 'n___proto__', 'u_constructor', '', 'n_a\u202eb']) {
            await page.goto(link(bad)); await page.waitForFunction(() => typeof dailyLateLoaded !== 'undefined' && dailyLateLoaded && dailyScoresLoaded && recordsLoaded && accountReady, null, { timeout: 40000 });
            await page.waitForTimeout(600);
            await page.waitForFunction(() => !localStorage.getItem('estimatorQuizInvite'), null, { timeout: 5000 }).catch(() => {});   // looked at and dropped (a busy laptop takes longer)
            const r = await page.evaluate(() => ({ ask: document.getElementById('ask-dialog').classList.contains('show'), n: friends.length, left: localStorage.getItem('estimatorQuizInvite'), q: location.search, p: window.__pwned || 0 }));
            check(`${label}: bad link ${JSON.stringify(bad.slice(0, 30))} does nothing`, !r.ask && r.n === 0 && !r.left && r.q === '' && !r.p, JSON.stringify(r));
        }
        await page.context().close();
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
