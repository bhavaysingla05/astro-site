# Astrologer Website — Booking, Slots & Payments

A complete website with live slot booking, online payment (Razorpay) and an admin dashboard.
No `npm install` needed — it only needs **Node.js 18 or newer**.

## 1. Try it on your computer (demo mode)

```
cp .env.example .env        # then edit .env and set ADMIN_PASSWORD
node server.js
```
- Website: http://localhost:3000
- Admin:   http://localhost:3000/admin

With no Razorpay keys and `payment.manual.enabled` set to `false` in `config.json`, the site runs in **DEMO mode** (yellow banner, fake payments).
With `payment.manual.enabled: true` (default in this version) clients pay by QR/UPI/bank transfer and your father confirms in /admin.

## 2. Make it yours (5 minutes)

Edit **`config.json`** for contact details, payment settings and policies. Edit
**`public/site-content.json`** for the static site copy, consultation services and prices, traditions
and FAQs. Add only real client words to `testimonials`.

Add his photo as **`public/photo.jpg`** (square works best).
Set his working hours and holidays in the **Admin → Availability** tab.

## 3. Receive money in his savings account

Payments are collected by **Razorpay**, which automatically settles the money into a bank account
(normally within 2 working days). Steps:

1. Create an account at razorpay.com in **his name** and complete KYC (PAN, Aadhaar, bank details).
   Add his **savings account** as the settlement account. (Razorpay decides account eligibility
   during KYC — if a savings account isn't accepted for your business type, a current account or
   a proprietorship registration may be needed.)
2. Dashboard → Account & Settings → **API Keys** → generate keys (start with *Test mode*).
3. Put them in `.env`:
   ```
   RAZORPAY_KEY_ID=rzp_test_xxx
   RAZORPAY_KEY_SECRET=xxx
   ```
4. Test a booking with Razorpay's test UPI/card details. When happy, finish KYC, switch to
   **Live keys** and replace them in `.env`.
5. Recommended: Dashboard → **Webhooks** → add `https://YOUR-DOMAIN/api/webhook`, events
   `payment.captured` and `order.paid`, set a secret and put it in `RAZORPAY_WEBHOOK_SECRET`.
   This confirms bookings even if a client closes the browser right after paying.

Razorpay charges a fee per transaction (about 2% + GST at the time of writing — check current rates).
Refunds are done from the Razorpay dashboard.


## 3b. Option B — Paytm QR / bank transfer + WhatsApp screenshot (no Razorpay needed)

The site supports clients paying straight to your father's Paytm/UPI/bank account:

1. Save his **Paytm QR image** as `public/paytm-qr.png` (download it from the Paytm app → "Show QR").
2. Edit the `payment.manual` block in `config.json`:
   `upiId`, `payeeName`, bank details (delete `accountNumber` to hide bank details and show only QR/UPI),
   and `whatsapp` = the number clients should send screenshots to (country code + number, no `+`).
3. Flow for the client: pick slot -> details -> sees QR/UPI/bank details -> pays -> taps
   **"Send screenshot on WhatsApp"** (message is pre-filled with Booking ID) -> taps **"I have paid"**.
4. Your father opens **/admin -> Payments to verify**, checks the screenshot and his Paytm/bank app, and taps
   **Confirm payment** (or Reject). The slot stays reserved while waiting.
5. If Razorpay keys are ALSO set in `.env`, clients can choose between "Pay online" and "QR / bank transfer".
   Set `"enabled": false` in `payment.manual` to turn this option off.

Tip: showing a full bank account number on a public website can attract spam/fraud attempts.
The QR + UPI ID alone is usually enough; delete `accountNumber` from the config to hide the bank block.

## Static consultation content

Consultation names, descriptions, prices, traditions and FAQs are served from
`public/site-content.json`; the public site does not need `/api/config` to display them.

## Google Calendar bookings (no custom backend)

Create one Google Calendar appointment schedule for each consultation duration and set its
availability. Google Calendar's booking page checks the calendar for conflicts and adds an event when
someone books. Add each public booking page URL to `calendarBookingPages` in `public/site-content.json`:
`consult-30` for the 30-minute consultation and `consult-60` for the 60-minute consultation. Some
Google accounts require an eligible paid plan to create multiple booking pages.

The current payment confirmation form collects the client's UTR and receipt after booking. Google
Forms file-upload questions require the client to sign in to a Google account. The form provider may
be changed later without changing the Calendar booking setup.

## 4. Firebase Hosting (static site)

The GitHub Actions workflow deploys the files in `public/` to Firebase Hosting when code is pushed
to `dev`. This publishes the static pages only; it does not deploy the Node API or its admin tools.

Before the workflow can deploy, configure these in the GitHub repository under **Settings → Secrets
and variables → Actions**:

- Repository secret `FIREBASE_SERVICE_ACCOUNT_SHRI_RAM_INTERNATIONAL_GURUKUL`: the JSON key for a
  service account with permission to deploy Firebase Hosting. The project ID is configured in the
  workflow as `shri-ram-international-gurukul`.

Firebase's [GitHub Actions setup guide](https://firebase.google.com/docs/hosting/github-integration)
describes creating the deployment service account and secret. For a manual deployment, run
`firebase login` once and then `firebase deploy --only hosting` from the project directory. Confirm
the Firebase project/site target before deploying.

## 5. Run the Node app online (optional)

The original Node server and `/admin` tools can be hosted on a service that runs Node.js, such as
Render, Railway, Fly.io or a VPS:
- Start command: `node server.js`
- Set the environment variables from `.env` in the host's settings.
- Bookings are stored in `data/db.json`. Attach a persistent disk/volume and point `DATA_DIR` at it,
  or bookings can be lost on redeploy. Back this file up regularly.
- Use HTTPS and connect your own domain.

For the current static booking setup, Google Calendar manages appointment availability and bookings,
and the payment form collects UTRs and receipts. The Node app's admin/API flow is separate.

## 6. Daily use

- Manage availability and appointments in Google Calendar.
- Review UTRs and payment receipts in the payment form's responses and linked Google Sheet.
- The `Calendar Bookings` tab is populated by the Apps Script calendar sync.

## How slots work
- Slots start every 30 minutes (changeable) inside his working hours, in IST.
- A 60-minute service takes two slots, so double bookings are impossible.
- After a client enters details, their slot is **held for 10 minutes** while they pay.
- Clients can't book within 2 hours of now (changeable) or beyond 30 days ahead (changeable).

## Legal pages
Four pages are included: `/terms`, `/privacy`, `/refund-policy`, `/disclaimer` (linked in the footer; clients must tick
a box accepting them before paying). Fill in the `policies` block in `config.json` (legal name, website, address,
jurisdiction city, refund hours / charge %, refund days) and the pages update automatically.
They are standard-practice templates, not legal advice: please have a lawyer or CA review them once before launch.

## Things to review before launch
- Prices and service names in `public/site-content.json` are examples.
- "Hora Shastra" is described generally — adjust the wording to match exactly what he practises.
- Add a Privacy Policy and Terms/Refund page; Razorpay asks for these during KYC.
- Do not promise guaranteed results in any text; the footer disclaimer is already included.
