// Runs the app's own script (Estimator_Quiz/index.html, unchanged) in Node, without a browser and without
// the internet: a stand-in page and an in-memory database that behaves like Firebase's where it matters
// here. Writes show locally at once, wait while offline, and are undone and refused when the rules say no.
// Used by tools/fixes-check.mjs. It has no layout: anything about looks still needs a browser check.
//
//   const page = await openPage({ app, db, local, user });
//   page.run('dailyLocal')          evaluates in the page's script, let/const names included
//   db.online = false; db.goOnline()  the connection
//   db.refuse = (path, value, old) => true to refuse a write (on top of the create-only paths)
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const clone = v => (v === undefined ? null : JSON.parse(JSON.stringify(v)));
const parts = path => String(path || '').split('/').filter(Boolean);
export const tick = (ms = 0) => new Promise(r => setTimeout(r, ms));

function getAt(tree, path) {
    let node = tree;
    for (const k of parts(path)) { if (node === null || typeof node !== 'object') return null; node = node[k]; if (node === undefined) return null; }
    return node === undefined ? null : node;
}
function setAt(tree, path, value) {
    const keys = parts(path), v = clone(value);
    if (!keys.length) return v;
    const root = tree && typeof tree === 'object' ? tree : {};
    let node = root;
    keys.slice(0, -1).forEach(k => { if (!node[k] || typeof node[k] !== 'object') node[k] = {}; node = node[k]; });
    if (v === null) delete node[keys[keys.length - 1]]; else node[keys[keys.length - 1]] = v;
    return root;
}

export class FakeDb {
    constructor(data = {}) {
        this.server = clone(data);
        this.online = true;
        this.refuse = () => false;
        this.pending = [];
        this.listeners = [];
        this.writes = [];    // every write asked for: {op, path, value}
        this.reads = [];     // every download: {path, query, bytes}
        this.n = 0;
    }
    view() { return this.pending.reduce((tree, w) => w.changes.reduce((t, [p, v]) => setAt(t, p, v), tree), clone(this.server)); }
    // Real rules: board rows, late rows and records are create-only (an owner may write the same score again)
    refused(path, value, old, uid) {
        if (this.refuse(path, value, old, uid)) return true;
        const m = /^(dailyScores\/[^/]+|dailyLate\/[^/]+|records)\/([^/]+)$/.exec(path);
        if (!m || old === null) return false;
        const owner = m[1] === 'records' ? old.uid : m[2].startsWith('u_') ? m[2].slice(2) : null;
        return !(owner && owner === uid && value && value.score === old.score);
    }
    download(path, query) {
        const value = applyQuery(getAt(this.server, path), query);
        this.reads.push({ path, query: query ? JSON.stringify(query) : '', bytes: value === null ? 4 : JSON.stringify(value).length });
    }
    fire() {
        const tree = this.view();
        this.listeners.slice().forEach(l => {
            if (!l.synced) { if (!this.online) return; l.synced = true; this.download(l.path, l.query); }
            const value = applyQuery(getAt(tree, l.path), l.query), text = JSON.stringify(value);
            if (l.last === text) return;
            l.last = text;
            l.cb(snapshot(l.path, value));
        });
    }
    listen(path, query, cb) {
        const l = { path, query, cb, synced: false, last: undefined };
        this.listeners.push(l);
        setTimeout(() => { if (this.listeners.includes(l)) this.fire(); }, 0);
    }
    write(op, path, changes, uid) {
        return new Promise((resolve, reject) => {
            this.pending.push({ op, path, changes, uid, resolve, reject });
            this.fire();
            setTimeout(() => this.flush(), 0);
        });
    }
    flush() {
        while (this.online && this.pending.length) {
            const w = this.pending.shift();
            const uid = this.uid ? this.uid() : w.uid;   // sent with whoever is signed in when it goes out
            const bad = w.changes.some(([p, v]) => this.refused(p, clone(v), getAt(this.server, p), uid));
            if (!bad) w.changes.forEach(([p, v]) => { this.server = setAt(this.server, p, v); });
            this.fire();   // the page hears about the data first, then about its write
            if (bad) w.reject(Object.assign(new Error('PERMISSION_DENIED: Permission denied'), { code: 'PERMISSION_DENIED' }));
            else w.resolve();
        }
    }
    goOnline() { this.online = true; this.fire(); this.flush(); }
    get(path) { return clone(getAt(this.server, path)); }
}

function applyQuery(value, q) {
    if (!q || value === null || typeof value !== 'object') return value;
    let rows = Object.entries(value).filter(([, v]) => v !== null && v !== undefined);
    if (q.child) {
        if ('equal' in q) rows = rows.filter(([, v]) => v && v[q.child] === q.equal);
        rows.sort((a, b) => ((a[1][q.child] ?? -Infinity) < (b[1][q.child] ?? -Infinity) ? -1 : 1));
    }
    if (q.last) rows = rows.slice(-q.last);
    return rows.length ? Object.fromEntries(rows) : null;
}

function snapshot(path, value) {
    return {
        key: parts(path).pop() || null,
        val: () => clone(value),
        exists: () => value !== null && value !== undefined,
        forEach: fn => { Object.entries(value || {}).forEach(([k, v]) => fn(snapshot(path + '/' + k, v))); }
    };
}

function makeRef(db, path, query = null) {
    const uid = () => (db.uid ? db.uid() : null);
    const log = (op, value) => db.writes.push({ op, path: '/' + path, value: clone(value) });
    const again = more => makeRef(db, path, Object.assign({}, query, more));
    return {
        key: parts(path).pop() || null,
        toString: () => 'https://fake.firebaseio.com/' + path,
        child: p => makeRef(db, path + '/' + p),
        orderByChild: child => again({ child }),
        equalTo: equal => again({ equal }),
        limitToLast: last => again({ last }),
        on: (type, cb) => { db.listen(path, query, cb); return cb; },
        off: () => { db.listeners = db.listeners.filter(l => l.path !== path); },
        once: () => new Promise(resolve => {
            const known = db.listeners.some(l => l.synced && !l.query && (path === l.path || path.startsWith(l.path + '/')));
            const answer = () => {
                if (!known && !db.online) { setTimeout(answer, 5); return; }   // Firebase waits for a connection too
                if (!known) db.download(path, query);
                resolve(snapshot(path, applyQuery(getAt(db.view(), path), query)));
            };
            setTimeout(answer, 0);
        }),
        set: value => { log('set', value); return db.write('set', path, [[path, value]], uid()); },
        remove: () => { log('remove', null); return db.write('remove', path, [[path, null]], uid()); },
        update: values => { log('update', values); return db.write('update', path, Object.entries(values).map(([k, v]) => [path ? path + '/' + k : k, v]), uid()); },
        transaction: fn => {
            log('transaction', null);
            if (db.cancelTransactions) return Promise.reject(new Error('disconnect'));   // what a reconnect does to one
            return db.write('transaction', path, [[path, fn(clone(getAt(db.view(), path)))]], uid());
        },
        push: value => {
            const ref = makeRef(db, path + '/-fake' + String(Date.now()).slice(-6) + String(++db.n).padStart(4, '0'));
            if (value === undefined) return ref;
            log('push', value);
            const p = db.write('push', path, [[parts(ref.toString().replace('https://fake.firebaseio.com', '')).join('/'), value]], uid());
            ref.then = (a, b) => p.then(() => undefined).then(a, b);
            ref.catch = b => p.then(() => undefined).catch(b);
            return ref;
        }
    };
}

// ---- The page: enough of a DOM for the script to run; elements by id keep what was written to them
const ENT = { '&': '&amp;', '<': '&lt;', '>': '&gt;' };
function element(name = '') {
    const cls = new Set(), found = {}, kids = [];
    const el = {
        id: name, tagName: 'DIV', dataset: {}, attributes: {}, value: '', disabled: false, hidden: false, options: [], children: kids,
        scrollHeight: 0, clientHeight: 0, scrollWidth: 0, clientWidth: 0, offsetParent: null, selectedIndex: 0, content: '',
        style: {}, html: '', _text: '',
        classList: { add: (...c) => c.forEach(x => cls.add(x)), remove: (...c) => c.forEach(x => cls.delete(x)), contains: c => cls.has(c),
            toggle: (c, on) => { const want = on === undefined ? !cls.has(c) : !!on; want ? cls.add(c) : cls.delete(c); return want; } },
        get className() { return [...cls].join(' '); }, set className(v) { cls.clear(); String(v).split(/\s+/).filter(Boolean).forEach(c => cls.add(c)); },
        get innerHTML() { return el.html; }, set innerHTML(v) { el.html = String(v); el._text = String(v).replace(/<[^>]*>/g, ''); },
        get textContent() { return el._text; }, set textContent(v) { el._text = String(v ?? ''); el.html = el._text.replace(/[&<>]/g, c => ENT[c]); },
        setAttribute: (k, v) => { el.attributes[k] = v; }, getAttribute: k => (k in el.attributes ? el.attributes[k] : null), removeAttribute: k => { delete el.attributes[k]; },
        appendChild: k => { kids.push(k); return k; }, append: (...k) => kids.push(...k), after() {}, before() {}, remove() {},
        querySelector: s => found[s] || (found[s] = element(s)), querySelectorAll: () => [], closest: () => null, matches: () => false, contains: () => false,
        addEventListener() {}, removeEventListener() {}, focus() {}, blur() {}, click() {}, select() {}, scrollIntoView() {}, setSelectionRange() {},
        getBoundingClientRect: () => ({ top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 })
    };
    return el;
}

export async function openPage({ app, db, local = {}, user = null, storage = null, wait = 60 }) {
    const html = readFileSync(app, 'utf8');
    const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
    const code = scripts[scripts.length - 1];
    const byId = {}, bySel = {}, handlers = {};
    const store = storage || new Map(Object.entries(local));
    const listen = (type, fn) => { (handlers[type] = handlers[type] || []).push(fn); };
    const document = {
        lastModified: 'Thu, 31 Dec 2026 00:00:00 GMT', visibilityState: 'visible', activeElement: null,
        body: element('body'), documentElement: element('html'),
        getElementById: id => byId[id] || (byId[id] = element(id)),
        querySelector: s => (/\.show\b/.test(s) ? null : bySel[s] || (bySel[s] = element(s === '.tab-content.active' ? 'test-tab' : s))),
        querySelectorAll: () => [], createElement: () => element(), addEventListener: listen, removeEventListener() {}, execCommand() {}
    };
    const auth = { state: null, currentUser: user };
    const firebase = {
        initializeApp() {},
        database: () => ({ ref: p => makeRef(db, parts(p).join('/')), goOffline() { db.online = false; }, goOnline() { db.goOnline(); } }),
        auth: Object.assign(() => ({
            getRedirectResult: () => Promise.resolve(null), signOut: () => Promise.resolve(),
            onAuthStateChanged: fn => { auth.state = fn; setTimeout(() => fn(auth.currentUser), 0); }
        }), { GoogleAuthProvider: class { setCustomParameters() {} } })
    };
    db.uid = () => (auth.currentUser ? auth.currentUser.uid : null);
    const timers = new Set();
    const ctx = {
        console: { log() {}, warn: (...a) => page.warnings.push(a.map(String).join(' ')), error: (...a) => page.warnings.push(a.map(String).join(' ')) },
        document, firebase, URLSearchParams, URL,
        localStorage: { getItem: k => (store.has(k) ? store.get(k) : null), setItem: (k, v) => { store.set(k, String(v)); }, removeItem: k => { store.delete(k); } },
        sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
        location: { hostname: 'localhost', pathname: '/Estimator_Quiz/', search: '', hash: '', href: 'http://localhost/Estimator_Quiz/', reload() {} },
        history: { state: null, replaceState(s) { this.state = s; }, pushState(s) { this.state = s; }, go() {} },
        navigator: { userAgent: 'sandbox' }, performance: { getEntriesByType: () => [], now: () => Date.now() },
        matchMedia: () => ({ matches: false, addEventListener() {} }), getComputedStyle: () => ({ fontSize: '20px' }),
        MutationObserver: class { observe() {} disconnect() {} }, MouseEvent: class {}, Event: class {}, FileReader: class {}, Blob: class {},
        requestAnimationFrame: fn => ctx.setTimeout(fn, 0), innerWidth: 393, innerHeight: 659, scrollY: 0, addEventListener: listen, removeEventListener() {},
        fetch: () => Promise.reject(new Error('no network in the sandbox')),
        setTimeout: (fn, ms, ...a) => { const t = setTimeout(() => { timers.delete(t); if (!page.closed) fn(...a); }, ms); timers.add(t); return t; },
        clearTimeout: t => clearTimeout(t), setInterval: (fn, ms) => { const t = setInterval(() => { if (!page.closed) fn(); }, ms); timers.add(t); return t; }, clearInterval: t => clearInterval(t)
    };
    ctx.window = ctx; ctx.globalThis = ctx; ctx.self = ctx;
    const page = {
        warnings: [], closed: false, storage: store, db, byId,
        run: js => vm.runInContext(js, ctx),
        text: id => document.getElementById(id).textContent,
        html: id => document.getElementById(id).innerHTML,
        // The message box: what it says while it is showing
        message: () => { const n = document.getElementById('notification'); return n.classList.contains('show') ? n.textContent : ''; },
        signIn: async u => { auth.currentUser = u; auth.state(u); await tick(wait); },
        // Close the tab: its waiting writes are lost, the device's storage stays (pass page.storage on)
        close: () => { page.closed = true; timers.forEach(t => { clearTimeout(t); clearInterval(t); }); db.listeners = []; db.pending = []; }
    };
    vm.createContext(ctx);
    vm.runInContext(code, ctx, { filename: 'index.html' });
    (handlers.DOMContentLoaded || []).forEach(fn => fn());
    // Ready once the first data is in (a busy laptop can take a while)
    for (let i = 0; i < 300 && !page.run('questions.length > 0 && accountReady && dailyScoresLoaded && recordsLoaded'); i++) await tick(10);
    await tick(wait);
    return page;
}
