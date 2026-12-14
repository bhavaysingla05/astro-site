(function () {
  'use strict';
  document.getElementById('yr').textContent = new Date().getFullYear();
  fetch('/api/config').then((r) => r.json()).then((c) => {
    const s = c.site || {}, p = c.policies || {};
    const f = {
      name: s.name, email: s.email, phone: s.phone, whatsapp: s.whatsapp,
      legalName: p.legalName || s.name, website: p.website, address: p.address, effectiveDate: p.effectiveDate,
      fullRefundHours: p.fullRefundHours, lateChargePercent: p.lateChargePercent, noRefundHours: p.noRefundHours,
      refundDays: p.refundDays, waitMinutes: p.waitMinutes, jurisdiction: p.jurisdiction, grievanceName: p.grievanceName || s.name
    };
    document.querySelectorAll('[data-f]').forEach((el) => {
      const v = f[el.dataset.f]; if (v == null) return;
      el.textContent = v;
      if (el.dataset.fHref) el.href = el.dataset.fHref + v;
      if (el.dataset.wa) el.href = 'https://wa.me/' + String(f.whatsapp).replace(/\D/g, '');
    });
    document.title = document.title.replace('Acharya Ji', f.name);
  }).catch(() => {});
})();
