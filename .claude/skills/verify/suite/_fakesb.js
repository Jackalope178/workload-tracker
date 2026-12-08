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
// Dec 2026 (sync review fixes): opt-in switches make the fake behave more
// like real Supabase / a real network. ALL OFF by default, so scenarios 09,
// 38 and 39 mean what they meant:
//   be.jsonb        — store objects with Postgres JSONB key order (shorter keys first)
//   be.trigger      — a trigger rewrites updated_at to the server's clock on every write
//   be.serverSkew   — ms the server clock runs ahead (+) / behind (-) the test clock
//   be.pgfmt        — timestamps come back as "...123456+00:00" (microseconds)
//   be.delay        — { select: ms before reading, write: ms after commit before replying }
//   be.loseWrite    — next N writes commit, then the reply is lost (network error)
//   be.failNext     — { select: n, write: n } fail the next n calls of that kind
// The client also understands update / insert / .select() after a write
// (PostgREST RETURNING), as real supabase-js does; a device opened with
// { cas: false } gets the older client shape without them. Every write is
// logged as op 'upsert' (with via: upsert | update | insert), so the existing
// "uploaded nothing" checks still count every write.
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
    jsonb: false, trigger: false, serverSkew: 0, pgfmt: false,
    delay: { select: 0, write: 0 }, loseWrite: 0, failNext: { select: 0, write: 0 },
    log: [],
    seedUser(email, password, confirmed = true) {
      const id = 'uid-' + email.split('@')[0];
      be.users[email] = { id, email, password, confirmed };
      return id;
    },
    put(uid, key, value, updatedAtMs) {
      be.rows.set(uid + '|' + key, { user_id: uid, key, data: { value: be.jsonb ? jsonbOrder(value) : value }, updated_at: be.fmt(new Date(updatedAtMs).toISOString()) });
    },
    // Stamp as stored: the client's (or the trigger's), at microsecond precision.
    fmt(iso, us) {
      const ms = new Date(iso).getTime();
      if (!be.pgfmt) return new Date(ms).toISOString();
      const micro = String(us == null ? 0 : us).padStart(3, '0');
      return new Date(ms).toISOString().replace(/\.(\d{3})Z$/, '.$1' + micro + '+00:00');
    },
    stampFor(clientIso) {
      if (!be.trigger) return be.fmt(clientIso || new Date().toISOString());
      return be.fmt(new Date(Date.now() + (be.serverSkew || 0)).toISOString(), Math.floor(Math.random() * 1000));
    },
    get(uid, key) { const r = be.rows.get(uid + '|' + key); return r ? r.data.value : undefined; },
    keys(uid) { return [...be.rows.values()].filter(r => r.user_id === uid).map(r => r.key); },
  };
  const instant = s => { const m = /\.(\d+)/.exec(String(s)); return new Date(s).getTime() * 1000 + Number(((m ? m[1] : '') + '000000').slice(3, 6)); };
  const sleep = ms => ms ? new Promise(r => setTimeout(r, ms)) : null;
  const writeReply = async (res) => {
    if (be.delay && be.delay.write) await sleep(be.delay.write);
    if (be.loseWrite > 0) { be.loseWrite--; return { error: { message: 'FetchError: network (reply lost after commit)' } }; }
    return res;
  };
  be.handle = async (dev, op, a) => {
    if (be.latency) await new Promise(r => setTimeout(r, be.latency));
    const isWrite = op === 'upsert' || op === 'update' || op === 'insert';
    be.log.push({ dev, op: isWrite ? 'upsert' : op, via: op, key: a && (a.row ? a.row.key : a.filters && a.filters.key) });
    if (isWrite && be.failNext && be.failNext.write > 0) { be.failNext.write--; return { error: { message: 'FetchError: Failed to fetch' } }; }
    if (op === 'select' && be.failNext && be.failNext.select > 0) { be.failNext.select--; return { error: { message: 'FetchError: network' } }; }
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
        if (be.delay && be.delay.select) await sleep(be.delay.select);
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
        const stored = JSON.parse(JSON.stringify(a.row));
        if (be.jsonb) stored.data = jsonbOrder(stored.data);
        stored.updated_at = be.stampFor(stored.updated_at);
        be.rows.set(a.row.user_id + '|' + a.row.key, stored);
        return writeReply({ data: a.returning ? [JSON.parse(JSON.stringify(stored))] : null });
      }
      case 'update': {
        if (be.failUpsert) return { error: { message: 'FetchError: Failed to fetch' } };
        const sessU = a.token && userFor(a.token);
        if (!sessU) return { error: { message: 'JWT expired' } };
        let rows = [...be.rows.values()].filter(r => r.user_id === sessU.id);
        for (const [c, v] of Object.entries(a.filters || {})) rows = rows.filter(r => c === 'updated_at' ? instant(r.updated_at) === instant(v) : r[c] === v);
        const out = [];
        for (const r of rows) {
          const vals = JSON.parse(JSON.stringify(a.values));
          if (vals.data !== undefined) r.data = be.jsonb ? jsonbOrder(vals.data) : vals.data;
          r.updated_at = be.stampFor(vals.updated_at);
          out.push(JSON.parse(JSON.stringify(r)));
        }
        return writeReply({ data: a.returning ? out : null });
      }
      case 'insert': {
        if (be.failUpsert) return { error: { message: 'FetchError: Failed to fetch' } };
        const sessU = a.token && userFor(a.token);
        if (!sessU || sessU.id !== a.row.user_id) return { error: { message: 'new row violates row-level security policy for table "user_data"' } };
        const id = a.row.user_id + '|' + a.row.key;
        if (be.rows.has(id)) return { error: { code: '23505', message: 'duplicate key value violates unique constraint "user_data_user_key"' } };
        const stored = JSON.parse(JSON.stringify(a.row));
        if (be.jsonb) stored.data = jsonbOrder(stored.data);
        stored.updated_at = be.stampFor(stored.updated_at);
        be.rows.set(id, stored);
        return writeReply({ data: a.returning ? [JSON.parse(JSON.stringify(stored))] : null });
      }
    }
    return { error: { message: 'unknown op ' + op } };
  };
  return be;
}

// Postgres JSONB key order: shorter keys first, then bytewise.
function jsonbOrder(v) {
  if (Array.isArray(v)) return v.map(jsonbOrder);
  if (v && typeof v === 'object') {
    const o = {};
    Object.keys(v).sort((a, b) => a.length - b.length || (a < b ? -1 : a > b ? 1 : 0)).forEach(k => { o[k] = jsonbOrder(v[k]); });
    return o;
  }
  return v;
}

// Browser-side fake supabase-js (installed before any page script runs).
const CLIENT_SRC = (dev, skewMs, cas) => `
(() => {
  const DEV = ${JSON.stringify(dev)}, SKEW = ${skewMs || 0}, CAS = ${cas === false ? 'false' : 'true'};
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
      const isW = () => st.op === 'upsert' || st.op === 'update' || st.op === 'insert';
      const b = {
        select(cols) { if (isW()) st.returning = true; else st.op = 'select'; return b; },
        eq(c, v) { st.filters[c] = v; return b; },
        upsert(row, opts) { st.op = 'upsert'; st.row = row; return b; },
        async maybeSingle() { const r = await call('select', { filters: st.filters, token: tok() }); if (r.error) return { data: null, error: r.error }; return { data: r.data[0] || null, error: null }; },
        then(res, rej) {
          let p;
          if (st.op === 'upsert' || st.op === 'insert') p = call(st.op, { row: JSON.parse(JSON.stringify(st.row)), returning: !!st.returning, token: tok() });
          else if (st.op === 'update') p = call('update', { values: JSON.parse(JSON.stringify(st.values)), filters: st.filters, returning: !!st.returning, token: tok() });
          else p = call('select', { filters: st.filters, token: tok() });
          return p.then(r => ({ data: r.error ? null : (r.data === undefined ? null : r.data), error: r.error || null })).then(res, rej);
        }
      };
      if (CAS) {
        b.update = values => { st.op = 'update'; st.values = values; return b; };
        b.insert = row => { st.op = 'insert'; st.row = row; return b; };
      }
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
  await ctx.addInitScript(CLIENT_SRC(dev, opts.skew || 0, opts.cas));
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

module.exports = { makeBackend, launchBrowser, device, settle, signIn, reload, appVisible, authText, names, T, jsonbOrder };
