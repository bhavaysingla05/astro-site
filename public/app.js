(function () {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const inr = (n) => '₹' + Number(n).toLocaleString('en-IN');
  const fmtDMY = (d) => { const p = String(d).split('-'); return p.length === 3 ? p[2] + '/' + p[1] + '/' + p[0] : d; };
  const fmtDate = (d) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-IN', { weekday: 'short', timeZone: 'UTC' }) + ', ' + fmtDMY(d);
  const parseDMY = (t) => { const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(t || '').trim()); if (!m) return ''; const iso = m[3] + '-' + m[2] + '-' + m[1]; const dt = new Date(iso + 'T00:00:00Z'); if (isNaN(dt) || dt.toISOString().slice(0, 10) !== iso || +m[3] < 1900) return ''; return iso; };
  const fmtTime = (t) => { const [h, m] = t.split(':').map(Number); return ((h + 11) % 12 + 1) + ':' + String(m).padStart(2, '0') + ' ' + (h < 12 ? 'AM' : 'PM'); };
  const endTime = (t, mins) => { const [h, m] = t.split(':').map(Number); const e = h * 60 + m + mins; return String(Math.floor(e / 60) % 24).padStart(2, '0') + ':' + String(e % 60).padStart(2, '0'); };
  const dur = (m) => (m % 60 === 0 ? m / 60 + ' hr' : m + ' min');
  const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  let C;                 // config from server
  const S = { step: 0, last: null, service: null, date: null, time: null, days: [], d: {}, booking: null, error: '', timer: null, busy: false };

  // ---------- mandala ----------
  function mandala(svg) {
    let h = '<g fill="none" stroke="currentColor" stroke-width="1">';
    [196, 176, 128, 84, 44].forEach((r) => (h += `<circle cx="200" cy="200" r="${r}"/>`));
    for (let i = 0; i < 24; i++) h += `<path transform="rotate(${i * 15} 200 200)" d="M200 8C214 44 214 86 200 128C186 86 186 44 200 8Z"/>`;
    for (let i = 0; i < 12; i++) h += `<path transform="rotate(${i * 30 + 15} 200 200)" d="M200 130C212 150 212 170 200 190C188 170 188 150 200 130Z"/>`;
    for (let i = 0; i < 12; i++) h += `<path transform="rotate(${i * 30} 200 200)" d="M200 84L206 128L200 124L194 128Z"/>`;
    for (let i = 0; i < 36; i++) h += `<circle transform="rotate(${i * 10} 200 200)" cx="200" cy="186" r="1.6" fill="currentColor"/>`;
    svg.innerHTML = h + '</g>';
  }
  ['mandalaA', 'mandalaB', 'mandalaC'].forEach((id) => mandala(document.getElementById(id)));

  // ---------- nav + scroll effects ----------
  const burger = $('#burger'), menu = $('#menu'), nav = $('.nav'), bar = $('#scrollbar'), hero = $('.hero');
  burger.addEventListener('click', () => { const o = menu.classList.toggle('open'); burger.setAttribute('aria-expanded', o); });
  menu.addEventListener('click', (e) => { if (e.target.tagName === 'A') { menu.classList.remove('open'); burger.setAttribute('aria-expanded', false); } });

  let ticking = false;
  function onScroll() {
    if (ticking) return; ticking = true;
    requestAnimationFrame(() => {
      const y = window.scrollY, max = document.documentElement.scrollHeight - window.innerHeight;
      bar.style.transform = 'scaleX(' + (max > 0 ? Math.min(1, y / max) : 0) + ')';
      nav.classList.toggle('scrolled', y > 20);
      if (!reduce && y < window.innerHeight * 1.3) hero.style.setProperty('--py', (y * 0.22).toFixed(1) + 'px');
      ticking = false;
    });
  }
  window.addEventListener('scroll', onScroll, { passive: true }); onScroll();

  // ---------- scroll reveal ----------
  function setupReveal() {
    const groups = [
      ['.sec .kicker', ''], ['.sec h2', ''], ['.sub', ''], ['.tcard', ''], ['.svc', ''], ['.steps li', ''],
      ['.quote', ''], ['details', ''], ['.book', 'zoom'], ['.demo-banner', ''], ['.stats div', ''], ['#aboutText p', ''],
      ['.portrait', 'left'], ['.about > div:last-child > .kicker, .about > div:last-child > h2', 'right'], ['.contact', ''], ['.disc', '']
    ];
    const els = [];
    groups.forEach(([sel, variant]) => document.querySelectorAll(sel).forEach((el) => {
      if (el.classList.contains('reveal')) return;
      el.classList.add('reveal'); if (variant) el.classList.add(variant);
      const sibs = [...el.parentElement.children].filter((c) => c.classList.contains('reveal') || c === el);
      el.style.setProperty('--d', Math.min(sibs.indexOf(el), 5) * 110 + 'ms');
      els.push(el);
    }));
    if (!('IntersectionObserver' in window) || reduce) { els.forEach((e) => e.classList.add('in')); return; }
    const io = new IntersectionObserver((entries) => {
      entries.forEach((en) => {
        if (!en.isIntersecting) return;
        en.target.classList.add('in'); io.unobserve(en.target);
        en.target.querySelectorAll('[data-count]').forEach(countUp);
      });
    }, { threshold: 0.12, rootMargin: '0px 0px -6% 0px' });
    els.forEach((e) => io.observe(e));
  }
  function countUp(el) {
    const end = Number(el.dataset.count); const t0 = performance.now();
    (function step(t) { const p = Math.min(1, (t - t0) / 1400); el.textContent = Math.round(end * (1 - Math.pow(1 - p, 3))) + '+'; if (p < 1) requestAnimationFrame(step); })(t0);
  }

  // ---------- load ----------
  async function loadSiteConfig() {
    try {
      const r = await fetch('/site-content.json');
      if (!r.ok) throw new Error('Static site data unavailable');
      C = Object.assign({}, await r.json(), {
        demo: false,
        razorpay: false,
        manual: null,
        maxAdvanceDays: 30,
        staticOnly: true
      });
    } catch (staticError) {
      // Keep the original API path as a fallback for deployments without the static data file.
      const r = await fetch('/api/config');
      if (!r.ok) throw staticError;
      C = await r.json();
    }
    init();
  }
  loadSiteConfig().catch(() => {
    $('#panel').innerHTML = '<p class="err">Could not load the site data. Please refresh.</p>';
  });

  function init() {
    const s = C.site;
    document.title = `${s.name} — ${s.tagline} | Book Online Consultation`;
    $('#brandName').textContent = s.name; $('#brandTag').textContent = s.title;
    $('#footName').textContent = s.name; $('#footName2').textContent = s.name;
    $('#heroTag').textContent = s.tagline; $('#heroHeading').textContent = s.heroHeading; $('#heroText').textContent = s.heroText;
    $('#aboutText').innerHTML = s.about.map((p) => `<p>${esc(p)}</p>`).join('');
    $('#tzNote').textContent = s.timezoneNote || '';
    $('#yr').textContent = new Date().getFullYear();
    $('#disclaimer').textContent = C.disclaimer;
    if (s.yearsExperience) $('#stats').innerHTML = `<div><b data-count="${esc(s.yearsExperience)}">0+</b><span>Years of practice</span></div>`;
    $('#demoBanner').hidden = !C.demo;

    $('#traditionCards').innerHTML = C.traditions.map((t) => `<article class="tcard"><span class="hi">${esc(t.hi)}</span><h3>${esc(t.title)}</h3><p>${esc(t.text)}</p></article>`).join('');
    $('#serviceCards').innerHTML = C.services.map((v) => `
      <article class="svc"><span class="dur">${dur(v.minutes)}</span><h3>${esc(v.name)}</h3><p>${esc(v.blurb)}</p>
      <ul>${v.points.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>
      <div class="price"><b>${inr(v.price)}</b><button class="btn btn-maroon btn-sm" data-pick="${esc(v.id)}">Book this</button></div></article>`).join('');
    document.querySelectorAll('[data-pick]').forEach((b) => b.addEventListener('click', () => {
      pickService(b.dataset.pick);
      document.getElementById('book').scrollIntoView({ behavior: 'smooth' });
    }));
    if (C.testimonials && C.testimonials.length) {
      $('#voices').hidden = false;
      $('#testimonials').innerHTML = C.testimonials.map((t) => `<figure class="quote" style="margin:0"><p>“${esc(t.text)}”</p><b>${esc(t.name)}</b></figure>`).join('');
    }
    $('#faqList').innerHTML = C.faqs.map((f) => `<details><summary>${esc(f.q)}</summary><p>${esc(f.a)}</p></details>`).join('');

    if (s.whatsapp && s.phone && s.email) {
      const wa = 'https://wa.me/' + s.whatsapp + '?text=' + encodeURIComponent('Namaste, I would like to know more about astrology consultations.');
      $('#waFloat').href = wa;
      $('#contact').innerHTML = `<h4>Contact</h4><a href="${wa}" target="_blank" rel="noopener">WhatsApp: ${esc(s.phone)}</a><a href="tel:${esc(s.phone.replace(/\s/g, ''))}">Call: ${esc(s.phone)}</a><a href="mailto:${esc(s.email)}">${esc(s.email)}</a><span>${esc(s.city || '')}</span>`;
    } else {
      $('#waFloat').hidden = true;
      $('#contact').hidden = true;
    }

    S.d.mode = C.modes[0];
    S.d.method = (C.razorpay || C.demo) ? 'online' : 'manual';
    render();
    setupReveal();
  }

  // ---------- booking wizard ----------
  function pickService(id) {
    if (S.service && S.service.id !== id) { S.date = null; S.time = null; }
    S.service = C.services.find((x) => x.id === id) || null;
    S.step = 0; render();
  }
  function go(step) { S.step = step; S.error = ''; render(); document.getElementById('book').scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' }); }

  function render() {
    if (!C) return;
    document.querySelectorAll('#progress li').forEach((li, i) => { li.className = i === S.step ? 'on' : i < S.step ? 'done' : ''; });
    $('#progress').hidden = S.step === 4;
    const p = $('#panel');
    if (S.last !== S.step) {      // animate only when the step actually changes
      p.style.setProperty('--dir', S.step >= (S.last == null ? 0 : S.last) ? 1 : -1);
      p.classList.remove('swap'); void p.offsetWidth; p.classList.add('swap');
      clearTimeout(S.swapT); S.swapT = setTimeout(() => p.classList.remove('swap'), 1000);
      S.last = S.step;
    }
    if (C.staticOnly) {
      renderStaticBooking(p);
      renderSummary();
      return;
    }
    if (S.step === 0) stepService(p);
    else if (S.step === 1) stepTime(p);
    else if (S.step === 2) stepDetails(p);
    else if (S.step === 3) stepPay(p);
    else stepDone(p);
    renderSummary();
  }

  function renderStaticBooking(p) {
    $('#progress').hidden = false;
    $('#progress').innerHTML = `<li class="${S.step === 0 ? 'on' : 'done'}">Consultation</li><li class="${S.step === 1 ? 'on' : S.step > 1 ? 'done' : ''}">Google Calendar</li><li class="${S.step === 2 ? 'on' : ''}">Payment confirmation</li>`;
    const selected = S.service && C.services.find((v) => v.id === S.service.id);
    if (S.step === 1) {
      let embedUrl = selected && C.calendarBookingEmbeds && C.calendarBookingEmbeds[selected.id];
      try {
        const parsed = embedUrl && new URL(embedUrl);
        embedUrl = parsed && parsed.protocol === 'https:' && parsed.hostname === 'calendar.google.com' && parsed.pathname.startsWith('/calendar/appointments/') ? parsed.href : '';
      } catch (_) { embedUrl = ''; }
      p.innerHTML = `<h3>Choose your date &amp; time</h3><p class="note">Select an available appointment in Google Calendar. It checks the calendar for conflicts when the booking is made. After you finish booking, continue to submit your payment details.</p>
        ${embedUrl ? `<div class="calendar-embed"><iframe src="${esc(embedUrl)}" title="Book ${esc(selected.name)} in Google Calendar" width="100%" height="700" frameborder="0" loading="lazy" referrerpolicy="strict-origin-when-cross-origin"></iframe></div>` : `<p class="calendar-unavailable">${selected ? 'The Google Calendar booking page for this consultation has not been configured yet.' : 'Choose a consultation first.'}</p>`}
        <div class="nav-btns calendar-actions"><button class="btn btn-line" id="static-back">← Back to consultations</button><button class="btn btn-maroon" id="static-payment" ${embedUrl ? '' : 'disabled'}>I booked my slot — continue to payment →</button></div>`;
      $('#static-back').addEventListener('click', () => { S.step = 0; render(); });
      $('#static-payment').addEventListener('click', () => { S.step = 2; render(); });
      return;
    }
    if (S.step === 2) {
      let formUrl = C.paymentConfirmationForm;
      try {
        const parsed = formUrl && new URL(formUrl);
        formUrl = parsed && parsed.protocol === 'https:' && ['forms.gle', 'docs.google.com'].includes(parsed.hostname) ? parsed.href : '';
      } catch (_) { formUrl = ''; }
      p.innerHTML = `<h3>Payment confirmation</h3><p class="note">Submit the payment details and screenshot for your Calendar booking. Use the same name and email address that you used when booking.</p>
        <div class="payment-qr-placeholder"><img src="/payment-qr-placeholder.svg" alt="Decorative QR placeholder; not a real payment code"><div><strong>Payment QR placeholder</strong><p>This is a sample image only. Do not scan or pay with it. The official UPI QR will be added here later.</p></div></div>
        ${formUrl ? `<div class="form-embed"><iframe src="${esc(formUrl)}" title="Payment confirmation form" width="100%" height="1050" frameborder="0" loading="lazy" referrerpolicy="strict-origin-when-cross-origin"></iframe></div><p class="note"><a href="${esc(formUrl)}" target="_blank" rel="noopener">If the form doesn’t load here, open it in a new tab.</a></p>` : '<p class="calendar-unavailable">The payment confirmation form has not been configured yet.</p>'}
        <div class="nav-btns"><button class="btn btn-line" id="static-calendar-back">← Back to Google Calendar</button></div>`;
      $('#static-calendar-back').addEventListener('click', () => { S.step = 1; render(); });
      return;
    }
    p.innerHTML = `<h3>Choose your consultation</h3><div class="opt">${C.services.map((v) => `
      <label><input type="radio" name="static-svc" value="${esc(v.id)}" ${selected && selected.id === v.id ? 'checked' : ''}>
      <span class="t"><b>${esc(v.name)}</b><small>${dur(v.minutes)} · ${esc(v.blurb)}</small></span><span class="p">${inr(v.price)}</span></label>`).join('')}</div>
      <p class="note">Select a consultation, then click “Choose date &amp; time” to view available slots in Google Calendar.</p>
      <div class="nav-btns"><span></span><button class="btn btn-maroon" id="static-next" ${selected ? '' : 'disabled'}>Choose date &amp; time →</button></div>`;
    p.querySelectorAll('input[name="static-svc"]').forEach((input) => input.addEventListener('change', () => {
      S.service = C.services.find((v) => v.id === input.value) || null;
      renderSummary();
      renderStaticBooking(p);
    }));
    $('#static-next').addEventListener('click', () => { S.step = 1; render(); });
  }

  function renderSummary() {
    const el = $('#summary');
    if (S.step === 4) { el.hidden = true; $('.book-grid').style.gridTemplateColumns = '1fr'; return; }
    el.hidden = false; $('.book-grid').style.gridTemplateColumns = '';
    if (!S.service) { el.innerHTML = '<h4>Your booking</h4><p class="sum-empty">Choose a consultation to begin.</p>'; return; }
    const rows = [['Consultation', S.service.name], ['Duration', dur(S.service.minutes)]];
    if (S.date) rows.push(['Date', fmtDate(S.date)]);
    if (S.time) rows.push(['Time (IST)', fmtTime(S.time) + ' – ' + fmtTime(endTime(S.time, S.service.minutes))]);
    if (S.step >= 2 && S.d.mode) rows.push(['Mode', S.d.mode]);
    el.innerHTML = `<h4>Your booking</h4>${rows.map((r) => `<div class="sum-row"><span>${r[0]}</span><span>${esc(r[1])}</span></div>`).join('')}
      <div class="sum-total"><span>Total</span><b>${inr(S.service.price)}</b></div>`;
  }

  function stepService(p) {
    p.innerHTML = `<h3>Choose your consultation</h3><div class="opt">${C.services.map((v) => `
      <label><input type="radio" name="svc" value="${esc(v.id)}" ${S.service && S.service.id === v.id ? 'checked' : ''}>
      <span class="t"><b>${esc(v.name)}</b><small>${dur(v.minutes)} · ${esc(v.blurb)}</small></span><span class="p">${inr(v.price)}</span></label>`).join('')}</div>
      <div class="nav-btns"><span></span><button class="btn btn-maroon" id="next" ${S.service ? '' : 'disabled'}>Choose date &amp; time →</button></div>`;
    p.querySelectorAll('input[name=svc]').forEach((i) => i.addEventListener('change', () => {
      if (S.service && S.service.id !== i.value) { S.date = null; S.time = null; }
      S.service = C.services.find((x) => x.id === i.value); $('#next').disabled = false; renderSummary();
    }));
    $('#next').addEventListener('click', () => go(1));
  }

  async function stepTime(p) {
    if (!S.service) return go(0);
    p.innerHTML = '<h3>Pick a date &amp; time</h3><p class="note">Loading availability…</p>';
    try {
      const r = await fetch('/api/days?service=' + encodeURIComponent(S.service.id));
      const j = await r.json(); S.days = j.days; S.today = j.today;
    } catch (_) { p.innerHTML = '<p class="err">Could not load availability. Please refresh.</p>'; return; }
    if (S.step !== 1) return;
    drawTime(p);
    if (S.date) loadSlots(S.date);
  }

  function drawTime(p) {
    const first = new Date(S.days[0].date + 'T00:00:00Z').getUTCDay();
    const wk = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
    const mon = (d) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-IN', { month: 'short', timeZone: 'UTC' });
    const cells = Array(first).fill('<span class="blank"></span>').concat(S.days.map((d, i) => {
      const n = Number(d.date.slice(8));
      const label = d.date === S.today ? 'Today' : (n === 1 || i === 0 ? mon(d.date) : '');
      return `<button class="day ${d.date === S.date ? 'sel' : ''} ${d.date === S.today ? 'today' : ''}" style="--i:${i}" data-d="${d.date}" ${d.open ? '' : 'disabled'} title="${d.open ? d.open + ' slots open' : 'No slots'}">${n}<small>${label || '&nbsp;'}</small></button>`;
    }));
    p.innerHTML = `<h3>Pick a date &amp; time</h3>
      <div class="cal-head">${wk.map((w) => `<span>${w}</span>`).join('')}</div>
      <div class="cal">${cells.join('')}</div>
      <div id="slotArea"></div>
      <p class="note">${esc(C.site.timezoneNote || 'Times are in IST.')} Greyed-out dates have no free slots.</p>
      <div class="nav-btns"><button class="btn btn-line" id="back">← Back</button><button class="btn btn-maroon" id="next" ${S.time ? '' : 'disabled'}>Enter your details →</button></div>`;
    p.querySelectorAll('.day').forEach((b) => b.addEventListener('click', () => {
      S.date = b.dataset.d; S.time = null;
      p.querySelectorAll('.day').forEach((x) => x.classList.toggle('sel', x === b));
      $('#next').disabled = true; renderSummary(); loadSlots(S.date);
    }));
    $('#back').addEventListener('click', () => go(0));
    $('#next').addEventListener('click', () => go(2));
  }

  async function loadSlots(date) {
    const area = $('#slotArea'); if (!area) return;
    area.innerHTML = '<p class="note">Loading times…</p>';
    try {
      const r = await fetch(`/api/slots?service=${encodeURIComponent(S.service.id)}&date=${date}`);
      const j = await r.json(); if (S.date !== date) return;
      const free = j.slots.filter((s) => s.available);
      area.innerHTML = `<p class="slots-h">Available times on ${fmtDate(date)}</p>` + (free.length
        ? `<div class="slots">${j.slots.map((s, i) => `<button class="slot ${s.time === S.time ? 'sel' : ''}" style="--i:${i}" data-t="${s.time}" ${s.available ? '' : 'disabled'}>${fmtTime(s.time)}</button>`).join('')}</div>`
        : '<p class="note">No free times on this day — please choose another date.</p>');
      area.querySelectorAll('.slot').forEach((b) => b.addEventListener('click', () => {
        S.time = b.dataset.t;
        area.querySelectorAll('.slot').forEach((x) => x.classList.toggle('sel', x === b));
        $('#next').disabled = false; renderSummary();
      }));
    } catch (_) { area.innerHTML = '<p class="err">Could not load times.</p>'; }
  }

  function stepDetails(p) {
    if (!S.time) return go(1);
    const d = S.d;
    const v = (k) => esc(d[k] || '');
    const both = C.razorpay && C.manual;
    p.innerHTML = `<h3>Your details</h3>
      <form class="form" id="form" novalidate>
        <div class="fld"><label>Full name <i>*</i></label><input name="name" value="${v('name')}" autocomplete="name" required maxlength="80"></div>
        <div class="fld"><label>Mobile number <i>*</i></label><input name="phone" value="${v('phone')}" inputmode="tel" autocomplete="tel" placeholder="+91 98765 43210" required maxlength="20"></div>
        <div class="fld full"><label>Email <small>(optional)</small></label><input name="email" type="email" value="${v('email')}" autocomplete="email" maxlength="120"></div>
        <div class="fld"><label>Date of birth <i>*</i> <small>(DD/MM/YYYY)</small></label><input name="dobText" value="${v('dobText')}" inputmode="numeric" placeholder="DD/MM/YYYY" maxlength="10" autocomplete="bday" required></div>
        <div class="fld"><label>Time of birth <small>(if known)</small></label><input name="tob" type="time" value="${v('tob')}"></div>
        <div class="fld full"><label>Place of birth <i>*</i></label><input name="pob" value="${v('pob')}" placeholder="City, State, Country" required maxlength="100"></div>
        <div class="fld full"><label>How would you like to consult?</label><select name="mode">${C.modes.map((m) => `<option ${d.mode === m ? 'selected' : ''}>${esc(m)}</option>`).join('')}</select></div>
        <div class="fld full"><label>What would you like guidance on? <small>(optional)</small></label><textarea name="notes" maxlength="600" placeholder="e.g. career change, marriage timing, health, property…">${v('notes')}</textarea></div>
        <div class="fld full"><label class="agree"><input type="checkbox" name="agree" ${d.agree ? 'checked' : ''}> <span>I agree to the <a href="/terms" target="_blank" rel="noopener">Terms</a>, <a href="/refund-policy" target="_blank" rel="noopener">Cancellation &amp; Refund Policy</a> and <a href="/privacy" target="_blank" rel="noopener">Privacy Policy</a>.</span></label></div>
        ${both ? `<div class="fld full"><label>How would you like to pay?</label><div class="methods">
          <label><input type="radio" name="method" value="online" ${d.method !== 'manual' ? 'checked' : ''}> <span>Pay online<br><small>UPI / Card / Net banking</small></span></label>
          <label><input type="radio" name="method" value="manual" ${d.method === 'manual' ? 'checked' : ''}> <span>Scan QR / Bank transfer<br><small>Send screenshot on WhatsApp</small></span></label></div></div>` : ''}
      </form>
      ${S.error ? `<div class="err" role="alert">${esc(S.error)}</div>` : ''}
      <div class="nav-btns"><button class="btn btn-line" id="back">← Back</button><button class="btn btn-maroon" id="next" ${S.busy ? 'disabled' : ''}>Continue to payment →</button></div>`;
    const form = $('#form');
    form.dobText.addEventListener('input', () => { let d = form.dobText.value.replace(/\D/g, '').slice(0, 8); if (d.length > 4) d = d.slice(0, 2) + '/' + d.slice(2, 4) + '/' + d.slice(4); else if (d.length > 2) d = d.slice(0, 2) + '/' + d.slice(2); form.dobText.value = d; });
    const save = () => { new FormData(form).forEach((val, k) => (S.d[k] = String(val).trim())); S.d.agree = form.agree.checked ? '1' : ''; S.d.dob = parseDMY(S.d.dobText); renderSummary(); };
    form.addEventListener('input', save); form.addEventListener('change', save);
    $('#back').addEventListener('click', () => { save(); go(1); });
    $('#next').addEventListener('click', async () => {
      save();
      const bad = [...form.querySelectorAll('[required]')].find((i) => !i.value.trim());
      if (bad) { bad.focus(); S.error = 'Please fill in the required fields.'; bad.style.borderColor = '#b3261e'; return showErr(); }
      if (!S.d.dob || S.d.dob > S.today) { form.dobText.focus(); form.dobText.style.borderColor = '#b3261e'; S.error = 'Please enter your date of birth as DD/MM/YYYY, for example 25/03/1990.'; return showErr(); }
      if (!S.d.agree) { S.error = 'Please tick the box to accept the Terms, Refund Policy and Privacy Policy.'; return showErr(); }
      S.busy = true; S.error = ''; $('#next').disabled = true; $('#next').textContent = 'Holding your slot…';
      try {
        const r = await fetch('/api/book', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.assign({}, S.d, { serviceId: S.service.id, date: S.date, time: S.time, notes: S.d.notes || '' })) });
        const j = await r.json();
        S.busy = false;
        if (!r.ok) { S.error = j.error || 'Something went wrong.'; if (r.status === 409) { S.time = null; return go(1); } return render(); }
        S.booking = j; S.holdUntil = Date.now() + j.holdMinutes * 60000; go(3);
      } catch (_) { S.busy = false; S.error = 'Network problem. Please try again.'; render(); }
    });
  }
  function showErr() {
    let e = $('.err[role=alert]'); if (!e) { e = document.createElement('div'); e.className = 'err'; e.setAttribute('role', 'alert'); $('#form').after(e); }
    e.style.animation = 'none'; void e.offsetWidth; e.style.animation = ''; e.textContent = S.error;
  }

  // ---------- payment step ----------
  function startHold(manual) {
    clearInterval(S.timer);
    const tick = () => {
      const left = Math.max(0, S.holdUntil - Date.now()); const el = $('#holdT'); if (!el) return clearInterval(S.timer);
      el.textContent = left > 0 ? Math.floor(left / 60000) + ':' + String(Math.floor(left / 1000) % 60).padStart(2, '0') : 'expired';
      if (left <= 0) {
        clearInterval(S.timer);
        if (!manual) { S.booking = null; S.time = null; alert('Your 10-minute hold expired. Please choose a time again.'); go(1); }
      }
    };
    tick(); S.timer = setInterval(tick, 1000);
  }

  function stepPay(p) {
    if (!S.booking) return go(2);
    if (S.booking.method === 'manual') return stepManual(p);
    p.innerHTML = `<h3>Review &amp; pay</h3>
      <div class="pay-box">
        <div class="amt">${inr(S.service.price)}</div>
        <div class="hold">Slot held for <b id="holdT">10:00</b></div><br>
        <button class="btn btn-gold" id="pay" style="min-width:240px">${C.demo ? 'Simulate payment (demo)' : 'Pay securely'}</button>
        <div class="secure"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 018 0v4"/></svg>${C.demo ? 'Demo mode — no real money is charged' : 'Secured by Razorpay · UPI · Cards · Net banking · Wallets'}</div>
      </div>
      ${S.error ? `<div class="err" role="alert">${esc(S.error)}</div>` : ''}
      <p class="note">By paying you agree that astrology is guidance and not a guarantee. Need a different time? Message us on WhatsApp.</p>`;
    startHold(false);
    $('#pay').addEventListener('click', pay);
  }

  function manualWaLink(extra) {
    const m = C.manual, b = S.booking;
    const num = (m.whatsapp || C.site.whatsapp);
    const txt = `Namaste, I have paid ${inr(S.service.price)} for ${S.service.name} on ${fmtDate(S.date)} at ${fmtTime(S.time)} IST. Booking ID: ${b.bookingId}. Name: ${S.d.name}. Payment screenshot attached.${extra || ''}`;
    return 'https://wa.me/' + num + '?text=' + encodeURIComponent(txt);
  }

  function stepManual(p) {
    const m = C.manual, b = S.booking, amount = S.service.price;
    const row = (k, val, copy) => val ? `<div class="row"><span>${k}</span><span><b>${esc(val)}</b>${copy ? `<button type="button" class="copy-btn" data-copy="${esc(val)}">Copy</button>` : ''}</span></div>` : '';
    const mobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
    const upiLink = m.upiId ? `upi://pay?pa=${encodeURIComponent(m.upiId)}&pn=${encodeURIComponent(m.payeeName || C.site.name)}&am=${amount}&cu=INR&tn=${encodeURIComponent(b.bookingId)}` : '';
    p.innerHTML = `<h3>Pay ${inr(amount)} &amp; confirm</h3>
      <div class="hold">Slot held for <b id="holdT">60:00</b></div>
      <div class="mpay">
        <div class="qrbox"><img src="${esc(m.qrImage || '/paytm-qr.png')}" alt="Paytm / UPI QR code" id="qrImg"><small>Scan with any UPI app</small></div>
        <div>
          <div class="kv">
            ${row('Amount', inr(amount), false)}
            ${row('Booking ID', b.bookingId, true)}
            ${row('UPI ID', m.upiId, true)}
            ${row('Payee', m.payeeName, false)}
            ${m.accountNumber ? row('Bank', m.bankName, false) + row('Account name', m.accountName, true) + row('Account no.', m.accountNumber, true) + row('IFSC', m.ifsc, true) : ''}
          </div>
          ${mobile && upiLink ? `<div class="mact"><a class="btn btn-gold btn-sm" href="${upiLink}">Pay with UPI app</a></div>` : ''}
        </div>
      </div>
      <ol class="steps-m">
        <li>Pay <b>${inr(amount)}</b> using the QR, UPI ID or bank details. Add <b>${esc(b.bookingId)}</b> in the payment remarks if possible.</li>
        <li>Send the <b>payment screenshot</b> on WhatsApp (button below).</li>
        <li>Tap <b>“I have paid”</b>. Your slot is confirmed once the payment is verified.</li>
      </ol>
      ${m.note ? `<div class="mnote">${esc(m.note)}</div>` : ''}
      <div class="fld" style="max-width:340px"><label>UTR / transaction ID <small>(optional)</small></label><input id="utr" maxlength="30" placeholder="e.g. 4123 4567 8901"></div>
      ${S.error ? `<div class="err" role="alert">${esc(S.error)}</div>` : ''}
      <div class="mact">
        <a class="btn btn-wa" id="waBtn" href="${manualWaLink()}" target="_blank" rel="noopener">Send screenshot on WhatsApp</a>
        <button class="btn btn-maroon" id="paid">I have paid ✓</button>
      </div>
      <div class="nav-btns"><button class="btn btn-line btn-sm" id="back">← Change details</button></div>`;
    const img = $('#qrImg');
    img.onerror = () => { img.parentElement.innerHTML = '<div class="qr-missing">QR image not added yet.<br>Save it as <code>public/paytm-qr.png</code></div>'; };
    p.querySelectorAll('[data-copy]').forEach((btn) => btn.addEventListener('click', () => copyText(btn.dataset.copy, btn)));
    $('#utr').addEventListener('input', () => { $('#waBtn').href = manualWaLink($('#utr').value ? ' UTR: ' + $('#utr').value : ''); });
    startHold(true);
    $('#back').addEventListener('click', () => { clearInterval(S.timer); go(2); });
    $('#paid').addEventListener('click', async () => {
      const btn = $('#paid'); btn.disabled = true; btn.textContent = 'Submitting…';
      try {
        const r = await fetch('/api/manual-paid', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ bookingId: b.bookingId, utr: $('#utr').value }) });
        const j = await r.json();
        if (r.ok) { S.done = j; clearInterval(S.timer); go(4); }
        else { S.error = j.error || 'Something went wrong.'; render(); }
      } catch (_) { S.error = 'Network problem. Please try again.'; render(); }
    });
  }
  function copyText(text, btn) {
    const ok = () => { const t = btn.textContent; btn.textContent = 'Copied'; btn.classList.add('ok'); setTimeout(() => { btn.textContent = t; btn.classList.remove('ok'); }, 1200); };
    if (navigator.clipboard) navigator.clipboard.writeText(text).then(ok, ok);
    else { const t = document.createElement('textarea'); t.value = text; document.body.appendChild(t); t.select(); try { document.execCommand('copy'); } catch (_) {} t.remove(); ok(); }
  }

  async function pay() {
    const b = S.booking; const btn = $('#pay');
    if (b.demo) return demoModal();
    btn.disabled = true; btn.textContent = 'Opening payment…';
    try {
      await loadRazorpay();
      const rz = new window.Razorpay({
        key: b.keyId, amount: b.amount, currency: 'INR', order_id: b.orderId,
        name: C.site.name, description: S.service.name, prefill: b.prefill, theme: { color: '#4a0f1e' },
        handler: async (resp) => {
          btn.textContent = 'Confirming…';
          const r = await fetch('/api/verify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ bookingId: b.bookingId, razorpay_payment_id: resp.razorpay_payment_id, razorpay_order_id: resp.razorpay_order_id, razorpay_signature: resp.razorpay_signature }) });
          const j = await r.json();
          if (r.ok) { S.done = j; clearInterval(S.timer); go(4); }
          else { S.error = 'We received your payment but could not confirm it automatically. Please WhatsApp us with booking ID ' + b.bookingId + '.'; render(); }
        },
        modal: { ondismiss: () => { btn.disabled = false; btn.textContent = 'Pay securely'; } }
      });
      rz.on('payment.failed', (e) => { S.error = (e.error && e.error.description) || 'Payment failed. Please try again.'; render(); });
      rz.open();
    } catch (_) { btn.disabled = false; btn.textContent = 'Pay securely'; S.error = 'Could not open the payment window. Check your connection.'; render(); }
  }
  function loadRazorpay() {
    return new Promise((res, rej) => {
      if (window.Razorpay) return res();
      const s = document.createElement('script'); s.src = 'https://checkout.razorpay.com/v1/checkout.js'; s.onload = res; s.onerror = rej; document.head.appendChild(s);
    });
  }
  function demoModal() {
    const m = document.createElement('div'); m.className = 'modal';
    m.innerHTML = `<div class="modal-card"><h4>Demo payment</h4><p>This simulates a successful payment of <b>${inr(S.service.price)}</b>. No real money moves.</p><button class="btn btn-gold" id="ok">Pay ${inr(S.service.price)}</button><button class="btn btn-line" id="cx">Cancel</button></div>`;
    document.body.appendChild(m);
    $('#cx', m).onclick = () => m.remove();
    $('#ok', m).onclick = async () => {
      const r = await fetch('/api/demo-pay', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ bookingId: S.booking.bookingId }) });
      const j = await r.json(); m.remove();
      if (r.ok) { S.done = j; clearInterval(S.timer); go(4); } else { S.error = j.error; render(); }
    };
  }

  // ---------- confirmation ----------
  function confetti(host) {
    if (reduce) return;
    const box = document.createElement('div'); box.className = 'confetti';
    const colors = ['#e3b04b', '#e07b1a', '#4a0f1e', '#f0c566', '#1f7a4d', '#c9962b'];
    for (let i = 0; i < 44; i++) {
      const el = document.createElement('i');
      el.style.background = colors[i % colors.length];
      el.style.setProperty('--x', (Math.random() * 440 - 220).toFixed(0) + 'px');
      el.style.setProperty('--y', (Math.random() * 260 + 30).toFixed(0) + 'px');
      el.style.setProperty('--r', (Math.random() * 900 - 450).toFixed(0) + 'deg');
      el.style.animationDelay = (Math.random() * 0.25).toFixed(2) + 's';
      box.appendChild(el);
    }
    host.appendChild(box); setTimeout(() => box.remove(), 2400);
  }

  function stepDone(p) {
    const b = S.done; const waiting = b.status === 'verifying';
    const num = (C.manual && C.manual.whatsapp) || C.site.whatsapp;
    const wa = 'https://wa.me/' + num + '?text=' + encodeURIComponent(`Namaste, ${waiting ? 'I have paid for' : 'I have booked'} ${b.serviceName} on ${fmtDate(b.date)} at ${fmtTime(b.time)} IST. Booking ID: ${b.id}. Name: ${b.name}.${waiting ? ' Payment screenshot attached.' : ''}`);
    p.innerHTML = `<div class="success">
      <div class="tick ${waiting ? 'wait' : ''}"><svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5" stroke-linecap="round" stroke-linejoin="round"/></svg></div>
      <h3>${waiting ? 'Booking received' : 'Your booking is confirmed'}</h3>
      <p class="note">${waiting
        ? `Thank you, ${esc(b.name.split(' ')[0])}. Your slot is reserved. Please send your payment screenshot on WhatsApp — Arun Pathaania will confirm as soon as the payment is verified.`
        : `Thank you, ${esc(b.name.split(' ')[0])}. Arun Pathaania will contact you at your booked time.`}</p>
      <div class="ticket">
        <div class="sum-row"><span>Booking ID</span><span>${esc(b.id)}</span></div>
        <div class="sum-row"><span>Consultation</span><span>${esc(b.serviceName)}</span></div>
        <div class="sum-row"><span>Date</span><span>${fmtDate(b.date)}</span></div>
        <div class="sum-row"><span>Time (IST)</span><span>${fmtTime(b.time)} – ${fmtTime(endTime(b.time, b.minutes))}</span></div>
        <div class="sum-row"><span>Mode</span><span>${esc(b.mode)}</span></div>
        <div class="sum-row" style="border:0"><span>${waiting ? 'Amount (verification pending)' : 'Paid'}</span><span>${inr(b.amount)}</span></div>
      </div>
      <div class="acts"><a class="btn ${waiting ? 'btn-wa' : 'btn-maroon'}" href="${wa}" target="_blank" rel="noopener">${waiting ? 'Send screenshot on WhatsApp' : 'Message on WhatsApp'}</a><button class="btn btn-line" id="ics">Add to calendar</button><button class="btn btn-line" id="again">Book another</button></div>
    </div>`;
    if (!waiting) confetti($('.success'));
    $('#ics').onclick = () => {
      const ymd = b.date.replace(/-/g, ''); const hm = (t) => t.replace(':', '') + '00';
      const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Astrology Booking//EN', 'BEGIN:VEVENT', 'UID:' + b.id + '@booking', 'DTSTAMP:' + new Date().toISOString().replace(/[-:]|\.\d{3}/g, ''),
        `DTSTART;TZID=Asia/Kolkata:${ymd}T${hm(b.time)}`, `DTEND;TZID=Asia/Kolkata:${ymd}T${hm(endTime(b.time, b.minutes))}`,
        'SUMMARY:' + b.serviceName + ' with ' + C.site.name, 'DESCRIPTION:Booking ID ' + b.id, 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([ics], { type: 'text/calendar' })); a.download = 'consultation-' + b.id + '.ics'; a.click();
    };
    $('#again').onclick = () => { Object.assign(S, { step: 0, service: null, date: null, time: null, booking: null, done: null, error: '' }); S.d = { mode: C.modes[0], method: (C.razorpay || C.demo) ? 'online' : 'manual' }; render(); };
  }
})();
