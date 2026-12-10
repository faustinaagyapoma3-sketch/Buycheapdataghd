/**
 * Moolre server-side adapter for Buycheapdata.
 *
 * Install: npm i express
 * Run with: MOOLRE_USER=... MOOLRE_PUBLIC_KEY=... MOOLRE_ACCOUNT_NUMBER=... \
 *           MOOLRE_WALLET_SECRET=... PUBLIC_BASE_URL=https://your-domain.example \
 *           node moolre-server.example.js
 *
 * Replace the in-memory orders map with a database before production use.
 */
const crypto = require('node:crypto');
const express = require('express');

const app = express();
const orders = new Map();
const {
  MOOLRE_USER,
  MOOLRE_PUBLIC_KEY,
  MOOLRE_ACCOUNT_NUMBER,
  MOOLRE_WALLET_SECRET,
  PUBLIC_BASE_URL
} = process.env;

const moolreConfigured = Boolean(
  MOOLRE_USER && MOOLRE_PUBLIC_KEY && MOOLRE_ACCOUNT_NUMBER && MOOLRE_WALLET_SECRET && PUBLIC_BASE_URL
);

function verifyMoolreSignature(rawBody, header) {
  const parts = Object.fromEntries(String(header || '').split(',').map(part => part.trim().split('=')));
  const timestamp = Number(parts.t);
  if (!Number.isInteger(timestamp) || !parts.v1 || Math.abs(Date.now() / 1000 - timestamp) > 300) return false;
  const expected = crypto.createHmac('sha256', MOOLRE_WALLET_SECRET)
    .update(`${timestamp}.${rawBody}`)
    .digest('hex');
  const actual = Buffer.from(parts.v1, 'hex');
  const wanted = Buffer.from(expected, 'hex');
  return actual.length === wanted.length && crypto.timingSafeEqual(actual, wanted);
}

// The callback must read the exact raw bytes sent by Moolre.
app.post('/api/moolre/callback', express.raw({ type: '*/*' }), (req, res) => {
  const rawBody = req.body.toString('utf8');
  if (!moolreConfigured) return res.sendStatus(503);
  if (!verifyMoolreSignature(rawBody, req.get('X-Moolre-Signature'))) return res.sendStatus(400);

  const payload = JSON.parse(rawBody);
  const data = payload.data || {};
  const reference = data.externalref;
  const order = orders.get(reference);
  if (order && payload.code === 'P01' && data.txstatus === 1) {
    if (Number(data.amount) !== Number(order.amount)) return res.sendStatus(422);
    order.status = 'paid';
    order.transactionid = data.transactionid;
  } else if (order && payload.code === 'P02' && data.txstatus === 2) {
    order.status = 'failed';
    order.reason = data.reason || payload.message || 'Payment failed';
  }
  return res.sendStatus(200);
});

app.use(express.json());
app.use(express.static(__dirname));

app.post('/api/moolre/create-payment', async (req, res) => {
  if (!moolreConfigured) return res.status(503).json({ message: 'Moolre credentials are not configured yet.' });
  const { email, phone, amount, externalref, bundle } = req.body || {};
  if (!email || !phone || !amount || !externalref || !bundle) return res.status(400).json({ message: 'Missing payment details.' });
  if (orders.has(externalref)) return res.status(409).json({ message: 'Payment reference already exists.' });

  orders.set(externalref, { status: 'pending', amount: Number(amount), email, phone, bundle });
  const moolre = await fetch('https://api.moolre.com/embed/link', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-API-USER': MOOLRE_USER, 'X-API-PUBKEY': MOOLRE_PUBLIC_KEY },
    body: JSON.stringify({
      type: 1,
      amount: Number(amount).toFixed(2),
      email,
      externalref,
      reusable: '0',
      currency: 'GHS',
      accountnumber: MOOLRE_ACCOUNT_NUMBER,
      callback: `${PUBLIC_BASE_URL}/api/moolre/callback`,
      redirect: `${PUBLIC_BASE_URL}/?moolre_ref=${encodeURIComponent(externalref)}`,
      metadata: { bundle, recipient_phone: phone }
    })
  });
  const result = await moolre.json();
  if (!moolre.ok || result.status !== 1 || !result.data?.authorization_url) {
    orders.delete(externalref);
    return res.status(502).json({ message: result.message || 'Moolre could not create checkout.' });
  }
  return res.json({ authorization_url: result.data.authorization_url, reference: externalref });
});

app.get('/api/moolre/status', (req, res) => {
  const order = orders.get(req.query.reference);
  if (!order) return res.status(404).json({ status: 'unknown' });
  return res.json({ status: order.status, transactionid: order.transactionid, reason: order.reason });
});

app.get('/health', (req, res) => res.json({ ok: true, service: 'buycheapdata' }));
app.listen(process.env.PORT || 3000, () => console.log('Moolre adapter listening'));
