# Handoff notes — Arun Pathaania (Astro Counsellor) website

Booking website for an astrologer: public site, live slot booking, QR/UPI payment with WhatsApp screenshot
(Razorpay online payment is built in too), policy pages and a password-protected admin page.

**Tech:** plain HTML / CSS / JavaScript front-end + one Node.js file (`server.js`, Node 18+, **no npm packages**).
Bookings are stored in `data/db.json`. Run: `cp .env.example .env` → set `ADMIN_PASSWORD` → `node server.js` → http://localhost:3000

## Files
| File | What it is |
|---|---|
| `config.json` | ALL content: name, phone/WhatsApp, about text, services & prices, FAQs, payment (UPI/bank/WhatsApp), policy values |
| `public/index.html` | Homepage structure (content is filled in by `app.js` from `config.json`) |
| `public/styles.css` | All styling + animations (colour variables at the top: `--maroon`, `--gold`, `--saffron` …) |
| `public/app.js` | Homepage behaviour: scroll animations, 4-step booking wizard, payment screens, confirmation |
| `public/admin.html` | Admin page at `/admin` (bookings, "Payments to verify", availability) |
| `public/terms.html`, `privacy.html`, `refund-policy.html`, `disclaimer.html` + `legal.js` | Policy pages (values come from `config.json` → `policies`) |
| `server.js` | Slot engine, booking + payment API, admin API, serves `public/` |
| `.env.example` | Settings: admin password, Razorpay keys (optional), phone alerts (optional) |

## Business rules (already built)
- Two consultations: **30 min ₹2,100** and **60 min ₹5,100** (edit in `config.json` → `services`). Each combines Lal Kitab + Vedic + Hora.
- Slots start every 30 minutes inside working hours (IST). A 60-min session occupies two consecutive slots, so double booking is impossible.
- Working hours, holidays, notice period and booking window are edited by the astrologer in **/admin → Availability**.
- Slot is held for 60 min (QR payment) / 10 min (online payment) while the client pays.
- QR/UPI payment: client pays → sends screenshot on WhatsApp → taps "I have paid" → astrologer confirms in **/admin → Payments to verify**.

## To do before launch
1. `config.json`: real phone/WhatsApp (`site`), email, UPI ID, bank details (or delete `accountNumber` to hide), `policies` block (website, address, city).
2. Add images: `public/paytm-qr.png` (Paytm QR) and `public/photo.jpg` (astrologer's photo, square).
3. Set `ADMIN_PASSWORD` in `.env` (long and private).
4. Host on a Node.js host (Render / Railway / VPS) with a **persistent disk**; set `DATA_DIR` to it; use HTTPS and the real domain; back up `data/db.json`.
5. (Optional) Razorpay: add keys to `.env` + webhook `https://DOMAIN/api/webhook` (events `payment.captured`, `order.paid`).
6. Have the policy pages reviewed by a lawyer/CA.

## Date format
All dates display as **dd/mm/yyyy** (helpers `fmtDMY` / `fmtDate` in `app.js` and `admin.html`). Date of birth and the admin "block a date" box are typed fields with DD/MM/YYYY; the server always stores ISO `yyyy-mm-dd`.

## Design notes
- Fonts: Playfair Display (headings) + Poppins (body) via Google Fonts; Tiro Devanagari Hindi for Hindi accents.
- Colours: maroon `#4a0f1e`, gold `#e3b04b`, saffron `#e07b1a`, cream `#fbf4e6`.
- Motion is CSS + a small IntersectionObserver; it respects `prefers-reduced-motion`.
- Feel free to restyle anything in `styles.css` / `index.html`. Keep the element ids/classes that `app.js` uses (`#panel`, `#summary`, `#progress`, `.svc`, `[data-pick]`, …) or update `app.js` to match.
