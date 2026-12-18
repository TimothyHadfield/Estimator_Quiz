// dist-check: tapping a player on the All-time leaderboard opens a small histogram of their daily scores
// (Tim 2026-12-18: "if you click down on a user, could we show a small graph that shows the distribution
// of their daily scores?"). Bars must add up to the player's day count; tapping again closes it.
//
//   node tools/dist-check.mjs [--port 8798] [--app <index.html>] [--shots <dir>]
// Served through tools/fresh-check.mjs --serve: every database write is a no-op (reads are live).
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
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const results = [];
const check = (name, ok, detail = '') => { results.push(!!ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  (' + detail + ')' : ''}`); };

const server = spawn(process.execPath, [join(ROOT, 'tools', 'fresh-check.mjs'), '--serve', '--port', String(PORT), '--app', APP], { stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((ok, fail) => { server.stdout.once('data', ok); server.once('exit', () => fail(new Error('server did not start'))); });
let pw;
try { pw = await import('playwright'); }
catch { pw = createRequire(join(homedir(), '.claude', 'tools', 'package.json'))('playwright'); }

async function run(browserType, opts, label) {
    const browser = await browserType.launch(browserType.name() === 'chromium' ? { channel: 'chrome' } : {});
    const context = await browser.newContext(opts);
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', e => { if (!/firebaseio\.com\/\.lp\?disconn/.test(e.message)) errors.push(e.message); });
    let writes = 0;
    page.on('websocket', ws => ws.on('framesent', f => { if (/"a":"(p|m|o|om|oc)"/.test(String(f.payload))) writes++; }));
    await page.goto(`http://localhost:${PORT}/Estimator_Quiz/`);
    await page.waitForFunction(() => typeof dailyScoresAll !== 'undefined' && Object.keys(dailyScoresAll).length > 5, null, { timeout: 30000 });
    await page.evaluate(() => {
        document.querySelectorAll('.report-modal.show').forEach(m => m.classList.remove('show'));
        switchTab('records'); showRecordsView('board'); setLeaderboardMode('average');
    });
    const first = page.locator('#leaderboard .leaderboard-item').first();
    check(`${label}: all-time rows are tappable`, await first.evaluate(li => li.classList.contains('tappable')));
    const days = parseInt(await first.locator('.leaderboard-meta').textContent(), 10);
    await first.click();
    await page.waitForSelector('#leaderboard .leaderboard-detail .dist-chart svg', { timeout: 5000 }).catch(() => {});
    const info = await page.evaluate(() => {
        const svg = document.querySelector('#leaderboard .leaderboard-detail .dist-chart svg');
        if (!svg) return null;
        const counts = [...svg.querySelectorAll('.dist-count')].map(t => +t.textContent);
        const r = svg.getBoundingClientRect();
        return { counts, bars: svg.querySelectorAll('rect[rx]').length, avg: !!svg.querySelector('.dist-avg'), w: r.width, h: r.height,
            overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth };
    });
    check(`${label}: tap opens the histogram`, !!info);
    if (info) {
        const sum = info.counts.reduce((a, b) => a + b, 0);
        check(`${label}: bar counts add up to the player's days`, sum === days, `${sum} vs ${days}`);
        check(`${label}: one bar per non-empty bin, average line shown`, info.bars === info.counts.length && info.avg);
        check(`${label}: chart is small (≤ 130px tall)`, info.h > 40 && info.h <= 130, `${Math.round(info.w)}×${Math.round(info.h)}`);
        check(`${label}: no sideways overflow`, !info.overflow);
    }
    if (SHOTS) await page.screenshot({ path: join(SHOTS, `${label}-dist.png`) });
    await first.click();
    check(`${label}: second tap closes it`, await page.locator('#leaderboard .leaderboard-detail').count() === 0);
    check(`${label}: no page errors`, errors.length === 0, errors.join(' | '));
    check(`${label}: no database writes`, writes === 0, String(writes));
    await browser.close();
}

try {
    await run(pw.webkit, { ...pw.devices['iPhone 13'], viewport: { width: 393, height: 659 } }, 'phone');
    await run(pw.chromium, { viewport: { width: 1440, height: 900 } }, 'laptop');
} finally { server.kill(); }
const failed = results.filter(r => !r).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
