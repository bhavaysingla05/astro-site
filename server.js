'use strict';
/**
 * Astrologer booking site — zero-dependency Node server (Node 18+).
 * - Serves ./public
 * - Slot engine, bookings, Razorpay payments (or DEMO mode when no keys are set)
 * - Admin API (password protected)
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// ---------- tiny .env loader ----------
try {
  fs.readFileSync(path.join(__dirname, '.env'), 'utf8').split(/\r?\n/).forEach((line) => {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !line.trim().startsWith('#') && process.env[m[1]] === undefined) {
      process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
    }
  });
} catch (_) { /* no .env */ }

const PORT = parseInt(process.env.PORT || '3000', 10);
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const RZP_KEY_ID = process.env.RAZORPAY_KEY_ID || '';
const RZP_KEY_SECRET = process.env.RAZORPAY_KEY_SECRET || '';
const RZP_WEBHOOK_SECRET = process.env.RAZORPAY_WEBHOOK_SECRET || '';
const RZP = !!(RZP_KEY_ID && RZP_KEY_SECRET);
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';
const TOKEN_SECRET = process.env.TOKEN_SECRET || crypto.createHash('sha256').update('tok:' + ADMIN_PASSWORD + RZP_KEY_SECRET).digest('hex');
const NTFY_TOPIC = process.env.NTFY_TOPIC || '';
const HOLD_MINUTES = 10;

const CONFIG = JSON.parse(fs.readFileSync(path.join(__dirname, 'config.json'), 'utf8'));
const SERVICES = Object.fromEntries(CONFIG.services.map((s) => [s.id, s]));
// Manual payment = client pays by QR / UPI / bank transfer and sends a screenshot on WhatsApp.
const MANUAL = (CONFIG.payment && CONFIG.payment.manual && CONFIG.payment.manual.enabled) ? CONFIG.payment.manual : null;
const DEMO = !RZP && !MANUAL;
const MANUAL_HOLD_MINUTES = 60;

// ---------- storage ----------
const DEFAULT_SETTINGS = {
  slotMinutes: 30,
  leadMinutes: 120,
  maxAdvanceDays: 30,
  // 0 = Sunday ... 6 = Saturday
  weekly: {
    0: [],
    1: [{ start: '10:00', end: '13:00' }, { start: '16:00', end: '19:00' }],
    2: [{ start: '10:00', end: '13:00' }, { start: '16:00', end: '19:00' }],
    3: [{ start: '10:00', end: '13:00' }, { start: '16:00', end: '19:00' }],
    4: [{ start: '10:00', end: '13:00' }, { start: '16:00', end: '19:00' }],
    5: [{ start: '10:00', end: '13:00' }, { start: '16:00', end: '19:00' }],
    6: [{ start: '10:00', end: '14:00' }]
  },
  blockedDates: []
};

let db;
function loadDb() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  try { db = JSON.parse(fs.readFileSync(DB_FILE, 'utf8')); } catch (_) { db = { bookings: [], settings: DEFAULT_SETTINGS }; saveDb(); }
  db.settings = Object.assign({}, DEFAULT_SETTINGS, db.settings);
}
function saveDb() {
  const tmp = DB_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
  fs.renameSync(tmp, DB_FILE);
}
loadDb();

// ---------- time helpers (everything in IST) ----------
const IST_OFFSET_MS = 5.5 * 3600 * 1000;
const nowIST = () => new Date(Date.now() + IST_OFFSET_MS);
const dateStr = (d) => d.toISOString().slice(0, 10);
const toMin = (hhmm) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };
const fromMin = (n) => String(Math.floor(n / 60)).padStart(2, '0') + ':' + String(n % 60).padStart(2, '0');
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(new Date(s + 'T00:00:00Z'));
const dow = (s) => new Date(s + 'T00:00:00Z').getUTCDay();
const addDays = (s, n) => dateStr(new Date(new Date(s + 'T00:00:00Z').getTime() + n * 86400000));

function isActive(b) {
  if (b.status === 'confirmed' || b.status === 'completed' || b.status === 'verifying') return true;
  if (b.status === 'pending') return new Date(b.holdUntil).getTime() > Date.now();
  return false;
}

function slotsFor(date, service) {
  const s = db.settings;
  const now = nowIST();
  const today = dateStr(now);
  const maxDate = addDays(today, s.maxAdvanceDays);
  if (date < today || date > maxDate || s.blockedDates.includes(date)) return [];
  const windows = s.weekly[dow(date)] || [];
  const busy = db.bookings.filter((b) => b.date === date && isActive(b)).map((b) => [toMin(b.time), toMin(b.time) + b.minutes]);
  const nowMin = now.getUTCHours() * 60 + now.getUTCMinutes() + s.leadMinutes;
  const out = [];
  for (const w of windows) {
    for (let t = toMin(w.start); t + service.minutes <= toMin(w.end); t += s.slotMinutes) {
      if (date === today && t < nowMin) continue;
      const free = !busy.some(([a, b]) => t < b && t + service.minutes > a);
      out.push({ time: fromMin(t), available: free });
    }
  }
  return out;
}

// ---------- http helpers ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'application/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.json': 'application/json', '.txt': 'text/plain' };
function send(res, code, body, headers = {}) {
  const isObj = typeof body === 'object' && !Buffer.isBuffer(body);
  res.writeHead(code, Object.assign({
    'Content-Type': isObj ? 'application/json' : 'text/plain; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'same-origin',
    'X-Frame-Options': 'SAMEORIGIN'
  }, headers));
  res.end(isObj ? JSON.stringify(body) : body);
}
function readBody(req, limit = 100 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    req.on('data', (c) => { size += c.length; if (size > limit) { reject(new Error('too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}
async function readJson(req) {
  const buf = await readBody(req);
  try { return JSON.parse(buf.toString('utf8') || '{}'); } catch (_) { return null; }
}
const clean = (v, max = 200) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
const safeEq = (a, b) => { const A = Buffer.from(String(a)); const B = Buffer.from(String(b)); return A.length === B.length && crypto.timingSafeEqual(A, B); };

// ---------- admin auth ----------
const loginFails = new Map();
function makeToken() {
  const exp = Date.now() + 12 * 3600 * 1000;
  const sig = crypto.createHmac('sha256', TOKEN_SECRET).update(String(exp)).digest('hex');
  return exp + '.' + sig;
}
function checkToken(req) {
  const h = req.headers.authorization || '';
  const tok = h.startsWith('Bearer ') ? h.slice(7) : '';
  const [exp, sig] = tok.split('.');
  if (!exp || !sig || Number(exp) < Date.now()) return false;
  const expect = crypto.createHmac('sha256', TOKEN_SECRET).update(String(exp)).digest('hex');
  return safeEq(sig, expect);
}

// ---------- Razorpay ----------
async function rzpCreateOrder(amountPaise, receipt, notes) {
  const r = await fetch('https://api.razorpay.com/v1/orders', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Basic ' + Buffer.from(RZP_KEY_ID + ':' + RZP_KEY_SECRET).toString('base64') },
    body: JSON.stringify({ amount: amountPaise, currency: 'INR', receipt, notes })
  });
  const j = await r.json();
  if (!r.ok) throw new Error((j.error && j.error.description) || 'Razorpay order failed');
  return j;
}

function confirmBooking(b, paymentId) {
  if (b.status === 'confirmed' || b.status === 'completed') return;
  b.status = 'confirmed';
  b.paymentId = paymentId || b.paymentId || null;
  b.paidAt = new Date().toISOString();
  saveDb();
  notify(b);
}

function notify(b, title) {
  if (!NTFY_TOPIC) return;
  const svc = SERVICES[b.serviceId];
  fetch('https://ntfy.sh/' + encodeURIComponent(NTFY_TOPIC), {
    method: 'POST',
    headers: { Title: (title || 'New booking') + ': ' + b.name, Tags: 'crystal_ball' },
    body: `${svc ? svc.name : b.serviceId}\n${b.date} ${b.time} IST (${b.minutes} min)\n${b.mode} · ${b.phone}`
  }).catch(() => {});
}

// ---------- API ----------
async function api(req, res, url) {
  const p = url.pathname;
  const method = req.method;

  if (method === 'GET' && p === '/api/config') {
    return send(res, 200, {
      site: CONFIG.site, traditions: CONFIG.traditions, services: CONFIG.services, modes: CONFIG.modes,
      faqs: CONFIG.faqs, policies: CONFIG.policies || {}, testimonials: CONFIG.testimonials, disclaimer: CONFIG.disclaimer,
      demo: DEMO, razorpay: RZP, razorpayKeyId: RZP ? RZP_KEY_ID : null, manual: MANUAL, maxAdvanceDays: db.settings.maxAdvanceDays
    });
  }

  if (method === 'GET' && p === '/api/days') {
    const svc = SERVICES[url.searchParams.get('service')];
    if (!svc) return send(res, 400, { error: 'Unknown service' });
    const today = dateStr(nowIST());
    const days = [];
    for (let i = 0; i <= db.settings.maxAdvanceDays; i++) {
      const d = addDays(today, i);
      days.push({ date: d, open: slotsFor(d, svc).filter((x) => x.available).length });
    }
    return send(res, 200, { today, days });
  }

  if (method === 'GET' && p === '/api/slots') {
    const svc = SERVICES[url.searchParams.get('service')];
    const date = url.searchParams.get('date') || '';
    if (!svc || !isDate(date)) return send(res, 400, { error: 'Bad request' });
    return send(res, 200, { slots: slotsFor(date, svc) });
  }

  if (method === 'POST' && p === '/api/book') {
    const d = await readJson(req);
    if (!d) return send(res, 400, { error: 'Invalid request' });
    const svc = SERVICES[d.serviceId];
    if (!svc) return send(res, 400, { error: 'Please choose a service.' });
    const name = clean(d.name, 80), phone = clean(d.phone, 20), email = clean(d.email, 120);
    if (name.length < 2) return send(res, 400, { error: 'Please enter your name.' });
    if (!/^\+?[0-9][0-9\s-]{8,16}$/.test(phone)) return send(res, 400, { error: 'Please enter a valid phone number.' });
    if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return send(res, 400, { error: 'Please enter a valid email.' });
    const date = clean(d.date, 10), time = clean(d.time, 5);
    if (!isDate(date) || !/^\d{2}:\d{2}$/.test(time)) return send(res, 400, { error: 'Please choose a date and time.' });
    const dob = clean(d.dob, 10), tob = clean(d.tob, 5), pob = clean(d.pob, 100);
    if (!dob || !pob) return send(res, 400, { error: 'Date and place of birth are required for a reading.' });
    const mode = CONFIG.modes.includes(d.mode) ? d.mode : CONFIG.modes[0];

    const slot = slotsFor(date, svc).find((s) => s.time === time);
    if (!slot || !slot.available) return send(res, 409, { error: 'Sorry, that slot was just taken. Please pick another time.' });

    const useManual = !!MANUAL && (!RZP || d.method === 'manual');
    const holdMin = useManual ? MANUAL_HOLD_MINUTES : HOLD_MINUTES;
    const id = 'BK' + crypto.randomBytes(4).toString('hex').toUpperCase();
    const booking = {
      id, serviceId: svc.id, date, time, minutes: svc.minutes, amount: svc.price,
      name, phone, email, dob, tob, pob, mode, notes: clean(d.notes, 600),
      status: 'pending', createdAt: new Date().toISOString(),
      holdUntil: new Date(Date.now() + holdMin * 60000).toISOString(), method: useManual ? 'manual' : 'online',
      orderId: null, paymentId: null
    };
    // Reserve the slot immediately (synchronously) so two people cannot take it.
    db.bookings.push(booking); saveDb();

    try {
      if (useManual) {
        booking.orderId = null;
      } else if (DEMO) {
        booking.orderId = 'demo_' + id;
      } else {
        const order = await rzpCreateOrder(svc.price * 100, id, { booking: id, service: svc.id, name, phone });
        booking.orderId = order.id;
      }
      saveDb();
    } catch (e) {
      db.bookings = db.bookings.filter((b) => b.id !== id); saveDb();
      console.error('Order error:', e.message);
      return send(res, 502, { error: 'Could not start the payment. Please try again.' });
    }
    return send(res, 200, {
      bookingId: id, orderId: booking.orderId, amount: svc.price * 100, method: booking.method, demo: DEMO && !useManual,
      keyId: (DEMO || useManual) ? null : RZP_KEY_ID, holdMinutes: holdMin,
      prefill: { name, email, contact: phone }
    });
  }

  // Client-side verification after Razorpay checkout succeeds
  if (method === 'POST' && p === '/api/verify') {
    const d = await readJson(req);
    const b = d && db.bookings.find((x) => x.id === d.bookingId);
    if (!b || !RZP || b.method === 'manual') return send(res, 400, { error: 'Invalid request' });
    const expect = crypto.createHmac('sha256', RZP_KEY_SECRET).update(b.orderId + '|' + d.razorpay_payment_id).digest('hex');
    if (!safeEq(expect, d.razorpay_signature || '')) return send(res, 400, { error: 'Payment verification failed.' });
    confirmBooking(b, d.razorpay_payment_id);
    return send(res, 200, publicBooking(b));
  }

  // Demo mode: pretend the payment succeeded
  if (method === 'POST' && p === '/api/demo-pay') {
    if (!DEMO) return send(res, 404, { error: 'Not found' });
    const d = await readJson(req);
    const b = d && db.bookings.find((x) => x.id === d.bookingId);
    if (!b) return send(res, 400, { error: 'Invalid request' });
    if (b.status === 'pending' && new Date(b.holdUntil) < new Date()) {
      const clash = !slotsFor(b.date, SERVICES[b.serviceId]).find((s) => s.time === b.time && s.available);
      if (clash) return send(res, 409, { error: 'Your hold expired. Please book again.' });
    }
    confirmBooking(b, 'demo_payment');
    return send(res, 200, publicBooking(b));
  }

  // Manual payment: client says "I have paid" (screenshot goes to WhatsApp). Admin confirms later.
  if (method === 'POST' && p === '/api/manual-paid') {
    if (!MANUAL) return send(res, 404, { error: 'Not found' });
    const d = await readJson(req);
    const b = d && db.bookings.find((x) => x.id === d.bookingId && x.method === 'manual');
    if (!b) return send(res, 400, { error: 'Invalid request' });
    if (b.status === 'pending') {
      const free = isActive(b) || slotsFor(b.date, SERVICES[b.serviceId]).some((s) => s.time === b.time && s.available);
      if (!free) return send(res, 409, { error: 'Your slot hold expired and the time was taken. Please WhatsApp us — we will help.' });
      b.status = 'verifying';
      b.utr = clean(d.utr, 40);
      b.paidClaimAt = new Date().toISOString();
      saveDb();
      notify(b, 'Payment to verify');
    }
    return send(res, 200, publicBooking(b));
  }

  // Razorpay webhook (backup confirmation if the browser closes mid-payment)
  if (method === 'POST' && p === '/api/webhook') {
    const raw = await readBody(req);
    const sig = req.headers['x-razorpay-signature'] || '';
    if (!RZP_WEBHOOK_SECRET) return send(res, 503, { error: 'Webhook not configured' });
    const expect = crypto.createHmac('sha256', RZP_WEBHOOK_SECRET).update(raw).digest('hex');
    if (!safeEq(expect, sig)) return send(res, 400, { error: 'Bad signature' });
    let ev; try { ev = JSON.parse(raw.toString('utf8')); } catch (_) { return send(res, 400, { error: 'Bad JSON' }); }
    if (ev.event === 'payment.captured' || ev.event === 'order.paid') {
      const pay = ev.payload && ev.payload.payment && ev.payload.payment.entity;
      const b = pay && db.bookings.find((x) => x.orderId === pay.order_id);
      if (b && b.status !== 'cancelled') confirmBooking(b, pay.id);
    }
    return send(res, 200, { ok: true });
  }

  // ----- admin -----
  if (method === 'POST' && p === '/api/admin/login') {
    const ip = req.socket.remoteAddress;
    const f = loginFails.get(ip) || { n: 0, until: 0 };
    if (f.until > Date.now()) return send(res, 429, { error: 'Too many attempts. Try again in a few minutes.' });
    const d = await readJson(req);
    if (!ADMIN_PASSWORD) return send(res, 503, { error: 'ADMIN_PASSWORD is not set on the server.' });
    if (d && safeEq(d.password || '', ADMIN_PASSWORD)) { loginFails.delete(ip); return send(res, 200, { token: makeToken() }); }
    f.n++; if (f.n >= 5) { f.until = Date.now() + 10 * 60000; f.n = 0; }
    loginFails.set(ip, f);
    return send(res, 401, { error: 'Wrong password.' });
  }

  if (p.startsWith('/api/admin/')) {
    if (!checkToken(req)) return send(res, 401, { error: 'Unauthorized' });

    if (method === 'GET' && p === '/api/admin/bookings') {
      const list = db.bookings.filter((b) => b.status !== 'pending' || isActive(b))
        .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time))
        .map((b) => Object.assign({}, b, { serviceName: (SERVICES[b.serviceId] || {}).name || b.serviceId }));
      return send(res, 200, { bookings: list, today: dateStr(nowIST()), demo: DEMO });
    }
    const m = p.match(/^\/api\/admin\/bookings\/(BK[0-9A-F]+)$/);
    if (method === 'PATCH' && m) {
      const b = db.bookings.find((x) => x.id === m[1]);
      const d = await readJson(req);
      if (!b || !d) return send(res, 404, { error: 'Not found' });
      if (['confirmed', 'completed', 'cancelled'].includes(d.status)) {
        if (d.status === 'confirmed' && !isActive(b)) {
          const mins = b.minutes, t0 = toMin(b.time);
          const clash = db.bookings.some((o) => o !== b && o.date === b.date && isActive(o) && t0 < toMin(o.time) + o.minutes && t0 + mins > toMin(o.time));
          if (clash) return send(res, 409, { error: 'That time now overlaps another booking. Reschedule with the client instead.' });
        }
        b.status = d.status;
        if (d.status === 'confirmed' && !b.paidAt) b.paidAt = new Date().toISOString();
      }
      if (d.adminNote !== undefined) b.adminNote = clean(d.adminNote, 500);
      saveDb();
      return send(res, 200, { ok: true });
    }
    if (method === 'GET' && p === '/api/admin/settings') return send(res, 200, db.settings);
    if (method === 'PUT' && p === '/api/admin/settings') {
      const d = await readJson(req);
      if (!d) return send(res, 400, { error: 'Invalid' });
      const s = db.settings;
      const weekly = {};
      for (let i = 0; i < 7; i++) {
        weekly[i] = ((d.weekly && d.weekly[i]) || []).filter((w) => /^\d{2}:\d{2}$/.test(w.start) && /^\d{2}:\d{2}$/.test(w.end) && toMin(w.start) < toMin(w.end))
          .map((w) => ({ start: w.start, end: w.end }));
      }
      s.weekly = weekly;
      s.blockedDates = (d.blockedDates || []).filter(isDate).sort();
      s.slotMinutes = [15, 30, 60].includes(+d.slotMinutes) ? +d.slotMinutes : 30;
      s.leadMinutes = Math.max(0, Math.min(2880, parseInt(d.leadMinutes, 10) || 0));
      s.maxAdvanceDays = Math.max(1, Math.min(90, parseInt(d.maxAdvanceDays, 10) || 30));
      saveDb();
      return send(res, 200, { ok: true });
    }
    return send(res, 404, { error: 'Not found' });
  }

  return send(res, 404, { error: 'Not found' });
}

function publicBooking(b) {
  const svc = SERVICES[b.serviceId] || {};
  return { id: b.id, status: b.status, serviceName: svc.name, date: b.date, time: b.time, minutes: b.minutes, mode: b.mode, amount: b.amount, name: b.name };
}

// ---------- static files ----------
function serveStatic(req, res, url) {
  let rel = decodeURIComponent(url.pathname);
  if (rel === '/') rel = '/index.html';
  const ALIAS = { '/admin': '/admin.html', '/terms': '/terms.html', '/privacy': '/privacy.html', '/privacypolicy': '/privacy.html', '/refund-policy': '/refund-policy.html', '/disclaimer': '/disclaimer.html' };
  if (ALIAS[rel]) rel = ALIAS[rel];
  const file = path.normalize(path.join(__dirname, 'public', rel));
  if (!file.startsWith(path.join(__dirname, 'public') + path.sep)) return send(res, 403, 'Forbidden');
  fs.readFile(file, (err, buf) => {
    if (err) return send(res, 404, 'Not found');
    const ext = path.extname(file).toLowerCase();
    const cache = ext === '.html' ? 'no-cache' : 'public, max-age=3600';
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': cache, 'X-Content-Type-Options': 'nosniff' });
    res.end(buf);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed');
    return serveStatic(req, res, url);
  } catch (e) {
    console.error(e);
    if (!res.headersSent) send(res, 500, { error: 'Something went wrong.' });
  }
});

if (require.main === module) {
  server.listen(PORT, () => {
    console.log(`\n  Site running at http://localhost:${PORT}`);
    console.log(`  Payments: ${[RZP && 'Razorpay', MANUAL && 'QR / bank transfer (manual confirm)'].filter(Boolean).join(' + ') || 'DEMO MODE (no real money) — configure payment in config.json / .env'}`);
    console.log(`  Admin:    http://localhost:${PORT}/admin ${ADMIN_PASSWORD ? '' : '  (set ADMIN_PASSWORD in .env first!)'}\n`);
  });
}
module.exports = server;
