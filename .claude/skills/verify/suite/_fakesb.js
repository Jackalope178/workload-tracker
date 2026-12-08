// Simulated Supabase backend for the sync scenarios (38, 39). NOT real Supabase.
// Copied from the Dec 2026 audit probes. Each "device" is its own Chromium
// context with a fake supabase-js installed before any page script runs; the
// table lives in Node. WT_APP overrides the page (used to run a scenario
// against the unfixed file), WT_CHROME is provided by run.sh.
// Assumptions modelled: upsert stores the client-supplied updated_at verbatim
// (no server trigger); RLS filters selects to the session user and rejects
// upserts whose user_id != session user; signUp with email confirmation ON
// returns {user (identities:[]), session:null} for an existing email (anti-
// enumeration); onAuthStateChange subscribers are awaited inside signIn.
const path = require('path');
const { chromium } = require('playwright-core');
const APP = 'file://' + (process.env.WT_APP || path.resolve(__dirname, '..', '..', '..', '..', 'index.html'));
const CHROME = process.env.WT_CHROME;

function makeBackend() {
  const be = {
    users: {},            // email -> {id,password,confirmed,email}
    rows: new Map(),      // uid|key -> row
    confirmRequired: false,
    failUpsert: false, failSelect: false, latency: 0,
    log: [],
    seedUser(email, password, confirmed = true) {
      const id = 'uid-' + email.split('@')[0];
      be.users[email] = { id, email, password, confirmed };
      return id;
    },
    put(uid, key, value, updatedAtMs) {
      be.rows.set(uid + '|' + key, { user_id: uid, key, data: { value }, updated_at: new Date(updatedAtMs).toISOString() });
    },
    get(uid, key) { const r = be.rows.get(uid + '|' + key); return r ? r.data.value : undefined; },
    keys(uid) { return [...be.rows.values()].filter(r => r.user_id === uid).map(r => r.key); },
  };
  be.handle = async (dev, op, a) => {
    if (be.latency) await new Promise(r => setTimeout(r, be.latency));
    be.log.push({ dev, op, key: a && (a.row ? a.row.key : a.filters && a.filters.key) });
    const userFor = tok => Object.values(be.users).find(u => u.id === tok);
    switch (op) {
      case 'signIn': {
        const u = be.users[a.email];
        if (!u || u.password !== a.password) return { error: { message: 'Invalid login credentials' } };
        if (!u.confirmed) return { error: { message: 'Email not confirmed' } };
        return { user: { id: u.id, email: u.email, user_metadata: {} } };
      }
      case 'signUp': {
        const ex = be.users[a.email];
        if (ex) {
          if (be.confirmRequired) return { user: { id: 'obf-' + Math.random().toString(36).slice(2), email: a.email, confirmed_at: null, identities: [] }, session: null };
          return { error: { message: 'User already registered' } };
        }
        if (a.password.length < 6) return { error: { message: 'Password should be at least 6 characters.' } };
        const id = be.seedUser(a.email, a.password, !be.confirmRequired);
        const user = { id, email: a.email, user_metadata: a.meta || {}, confirmed_at: be.confirmRequired ? null : new Date().toISOString(), identities: [{ id }] };
        return { user, session: be.confirmRequired ? null : { user } };
      }
      case 'select': {
        if (be.failSelect) return { error: { message: 'FetchError: network' } };
        const sessU = a.token && userFor(a.token);
        let rows = [...be.rows.values()].filter(r => sessU && r.user_id === sessU.id);
        for (const [c, v] of Object.entries(a.filters || {})) rows = rows.filter(r => r[c] === v);
        return { data: JSON.parse(JSON.stringify(rows)) };
      }
      case 'upsert': {
        if (be.failUpsert) return { error: { message: 'FetchError: Failed to fetch' } };
        const sessU = a.token && userFor(a.token);
        if (!sessU || sessU.id !== a.row.user_id) return { error: { message: 'new row violates row-level security policy for table "user_data"' } };
        const size = JSON.stringify(a.row.data).length;
        if (be.maxBytes && size > be.maxBytes) return { error: { message: 'Payload too large' } };
        be.rows.set(a.row.user_id + '|' + a.row.key, JSON.parse(JSON.stringify(a.row)));
        return { data: null };
      }
    }
    return { error: { message: 'unknown op ' + op } };
  };
  return be;
}

// Browser-side fake supabase-js (installed before any page script runs).
const CLIENT_SRC = (dev, skewMs) => `
(() => {
  const DEV = ${JSON.stringify(dev)}, SKEW = ${skewMs || 0};
  if (SKEW) { const _D = Date; class D extends _D { constructor(...a){ if(!a.length) super(_D.now()+SKEW); else super(...a); } static now(){ return _D.now()+SKEW; } } window.Date = D; }
  const SK = 'sb-fake-auth-token';
  const call = (op, a) => window.__sb(DEV, op, a);
  const sess = () => { try { return JSON.parse(localStorage.getItem(SK) || 'null'); } catch (e) { return null; } };
  window.createFake = () => {
    const subs = [];
    const fire = async (ev, s) => { for (const cb of subs) { try { await cb(ev, s); } catch (e) { console.error(e); } } };
    window.__fireAuth = (ev) => { if (ev === 'SIGNED_OUT') localStorage.removeItem(SK); return fire(ev, sess()); };
    window.__dropToken = () => { const s = sess(); if (s) { s.access_token = 'expired'; localStorage.setItem(SK, JSON.stringify(s)); } };
    const auth = {
      async getSession() { return { data: { session: sess() }, error: null }; },
      onAuthStateChange(cb) { subs.push(cb); return { data: { subscription: { unsubscribe(){} } } }; },
      async signInWithPassword({ email, password }) {
        const r = await call('signIn', { email, password });
        if (r.error) return { data: { user: null, session: null }, error: r.error };
        const s = { user: r.user, access_token: r.user.id };
        localStorage.setItem(SK, JSON.stringify(s));
        await fire('SIGNED_IN', s);
        return { data: { user: r.user, session: s }, error: null };
      },
      async signUp({ email, password, options }) {
        const r = await call('signUp', { email, password, meta: options && options.data });
        if (r.error) return { data: { user: null, session: null }, error: r.error };
        if (r.session) { const s = { user: r.user, access_token: r.user.id }; localStorage.setItem(SK, JSON.stringify(s)); await fire('SIGNED_IN', s); }
        return { data: { user: r.user, session: r.session }, error: null };
      },
      async signOut() { localStorage.removeItem(SK); await fire('SIGNED_OUT', null); return { error: null }; }
    };
    const from = table => {
      const st = { filters: {}, op: 'select' };
      const tok = () => { const s = sess(); return s && s.access_token; };
      const b = {
        select(cols) { st.op = 'select'; return b; },
        eq(c, v) { st.filters[c] = v; return b; },
        upsert(row, opts) { st.op = 'upsert'; st.row = row; return b; },
        async maybeSingle() { const r = await call('select', { filters: st.filters, token: tok() }); if (r.error) return { data: null, error: r.error }; return { data: r.data[0] || null, error: null }; },
        then(res, rej) {
          const p = st.op === 'upsert'
            ? call('upsert', { row: JSON.parse(JSON.stringify(st.row)), token: tok() }).then(r => ({ data: null, error: r.error || null }))
            : call('select', { filters: st.filters, token: tok() }).then(r => ({ data: r.error ? null : r.data, error: r.error || null }));
          return p.then(res, rej);
        }
      };
      return b;
    };
    return { auth, from };
  };
  window.supabase = { createClient: () => window.createFake() };
})();`;

async function launchBrowser() { return chromium.launch({ executablePath: CHROME, headless: true }); }

async function device(browser, be, dev, opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 }, acceptDownloads: true });
  await ctx.route(/^https?:\/\//, r => r.abort());
  await ctx.exposeBinding('__sb', (src, d, op, a) => be.handle(d, op, a));
  if (opts.seed) await ctx.addInitScript(s => { if (!sessionStorage.getItem('__seeded')) { sessionStorage.setItem('__seeded', '1'); for (const [k, v] of Object.entries(s)) localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v)); } }, opts.seed);
  await ctx.addInitScript(CLIENT_SRC(dev, opts.skew || 0));
  const page = await ctx.newPage();
  page.errors = [];
  page.on('pageerror', e => page.errors.push(e.message));
  page.on('dialog', d => d.accept());
  await page.goto(APP, { waitUntil: 'domcontentloaded' });
  await settle(page);
  return { ctx, page };
}

async function settle(page, ms = 800) {
  await page.waitForFunction(() => {
    const a = document.getElementById('appWrapper'), s = document.getElementById('authScreen');
    return (a && a.style.display !== 'none') || (s && s.style.display !== 'none');
  }, null, { timeout: 15000 });
  await page.waitForTimeout(ms);
}

async function signIn(page, email, password) {
  await page.evaluate(() => { const l = document.getElementById('authLoginForm'); l.style.display = ''; document.getElementById('authSignupForm').style.display = 'none'; });
  await page.fill('#authEmail', email); await page.fill('#authPassword', password);
  await page.click('#authSubmitBtn');
  await page.waitForTimeout(1200);
}
async function reload(page) { await page.reload({ waitUntil: 'domcontentloaded' }); await settle(page); }
const appVisible = page => page.evaluate(() => document.getElementById('appWrapper').style.display !== 'none');
const authText = page => page.evaluate(() => ({ err: document.getElementById('authError').style.display !== 'none' ? document.getElementById('authError').textContent : '', ok: document.getElementById('authSuccess').style.display !== 'none' ? document.getElementById('authSuccess').textContent : '', toast: document.getElementById('syncToast').style.display !== 'none' ? document.getElementById('syncToastMsg').textContent : '' }));
const names = arr => (arr || []).map(t => t.name);
const T = (id, name) => ({ id, name, project: 'cwc', subCode: '', priority: 'med', due: '', est: 1, category: '', notes: '', timer: 0, timerStart: null, completed: false });

module.exports = { makeBackend, launchBrowser, device, settle, signIn, reload, appVisible, authText, names, T };
