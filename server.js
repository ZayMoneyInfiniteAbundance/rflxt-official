/**
 * ═══════════════════════════════════════════════
 * RFLXT — Stripe Checkout Server + Order Admin
 * ═══════════════════════════════════════════════
 * 
 * Endpoints:
 *   POST /create-checkout-session  → Create Stripe Checkout Session
 *   POST /api/log-order            → Log size selection before Stripe redirect
 *   GET  /admin                    → Admin dashboard (order log)
 *   GET  /api/orders               → JSON order data
 *   GET  /success                  → Payment success page
 *   GET  /cancel                   → Payment cancelled page
 */

require('dotenv').config();
const express = require('express');
const path = require('path');
const fs = require('fs');

const app = express();
const PORT = process.env.PORT || 4242;
const DOMAIN = process.env.DOMAIN || `http://localhost:${PORT}`;

// ── Stripe Init ──
const stripe = require('stripe')(process.env.STRIPE_SECRET_KEY);

// ── Order Log File ──
const ORDERS_FILE = path.join(__dirname, 'orders.json');
function loadOrders() {
  try { return JSON.parse(fs.readFileSync(ORDERS_FILE, 'utf8')); }
  catch { return []; }
}
function saveOrder(order) {
  const orders = loadOrders();
  orders.push(order);
  fs.writeFileSync(ORDERS_FILE, JSON.stringify(orders, null, 2));
  console.log(`📦 Order logged: #${orders.length} — ${order.product} (Size ${order.size})`);
  return orders.length;
}

// ── Middleware ──
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// CORS
app.use((req, res, next) => {
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Headers', 'Content-Type');
  res.header('Access-Control-Allow-Methods', 'POST, GET, OPTIONS');
  if (req.method === 'OPTIONS') return res.sendStatus(200);
  next();
});

// Serve static files
app.use(express.static(path.join(__dirname)));

// ═══ PRODUCT CONFIG ═══
const PRODUCTS = {
  jacket: {
    name: 'RFLXT Varsity Jacket',
    description: 'Premium wool & leather varsity jacket with hand-embroidered artwork. Certificate of authenticity included.',
    price: 14900,
    shipping: 1499,
    images: [`${DOMAIN}/assets/jacket-hero.jpg`],
  },
  package: {
    name: 'RFLXT — The Mystery Box',
    description: 'RFLXT varsity jacket + "Freedom" 14K gold pendant + 3-5 exclusive surprise items. Valued at $600+ retail. Every box is unique. Free worldwide shipping.',
    price: 39900,
    shipping: 0,
    images: [`${DOMAIN}/assets/full-package.png`],
  }
};

// ═══ LOG ORDER (called before Stripe redirect) ═══
app.post('/api/log-order', (req, res) => {
  const { tier, size, price } = req.body;
  const product = PRODUCTS[tier] || PRODUCTS.package;
  
  const order = {
    id: Date.now().toString(36).toUpperCase(),
    timestamp: new Date().toISOString(),
    product: product.name,
    tier: tier || 'package',
    size: size || 'M',
    price: price || (product.price / 100),
    status: 'pending_payment',
    source: 'stripe_payment_link'
  };

  const orderNum = saveOrder(order);
  res.json({ success: true, orderNumber: orderNum, orderId: order.id });
});

// ═══ CREATE CHECKOUT SESSION ═══
app.post('/create-checkout-session', async (req, res) => {
  try {
    const { tier, size } = req.body;
    const product = PRODUCTS[tier || 'package'];

    // Log the order
    const order = {
      id: Date.now().toString(36).toUpperCase(),
      timestamp: new Date().toISOString(),
      product: product.name,
      tier: tier || 'package',
      size: size || 'M',
      price: product.price / 100,
      status: 'checkout_started',
      source: 'stripe_checkout_session'
    };
    saveOrder(order);

    const lineItems = [
      {
        price_data: {
          currency: 'usd',
          product_data: {
            name: product.name,
            description: `Size: ${size || 'M'} — ${product.description}`,
            images: product.images,
          },
          unit_amount: product.price,
        },
        quantity: 1,
      }
    ];

    if (product.shipping > 0) {
      lineItems.push({
        price_data: {
          currency: 'usd',
          product_data: { name: 'Shipping & Handling', description: 'Standard shipping (5-7 business days)' },
          unit_amount: product.shipping,
        },
        quantity: 1,
      });
    }

    const session = await stripe.checkout.sessions.create({
      payment_method_types: ['card'],
      line_items: lineItems,
      mode: 'payment',
      success_url: `${DOMAIN}/success`,
      cancel_url: `${DOMAIN}/cancel`,
      shipping_address_collection: {
        allowed_countries: [
          'US','CA','GB','DE','FR','IT','ES','AU','JP',
          'BR','MX','NL','SE','NO','DK','FI','CH','AT',
          'BE','PT','IE','NZ','PR','DO','CO','CL','PE'
        ],
      },
      metadata: { tier: tier || 'package', size: size || 'M', product_name: product.name },
      allow_promotion_codes: true,
    });

    console.log(`✅ Checkout session: ${session.id} — ${product.name} (Size ${size || 'M'})`);
    res.json({ url: session.url });

  } catch (err) {
    console.error('❌ Stripe error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ═══ API: GET ORDERS (JSON) ═══
app.get('/api/orders', (req, res) => {
  const orders = loadOrders();
  res.json(orders.reverse()); // newest first
});

// ═══ ADMIN DASHBOARD ═══
app.get('/admin', (req, res) => {
  res.send(`<!DOCTYPE html><html><head>
<meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0">
<title>RFLXT Admin — Orders</title>
<style>
*{margin:0;padding:0;box-sizing:border-box}
body{background:#0a0a0a;color:#f5f5f7;font-family:-apple-system,BlinkMacSystemFont,sans-serif;padding:24px;min-height:100vh}
.header{display:flex;align-items:center;justify-content:space-between;margin-bottom:32px;padding-bottom:16px;border-bottom:1px solid rgba(255,255,255,0.06)}
.header h1{font-size:24px;font-weight:800;letter-spacing:-0.5px}
.header .badge{background:rgba(212,175,55,0.15);color:#d4af37;padding:4px 12px;border-radius:980px;font-size:12px;font-weight:700}
.stats-row{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin-bottom:32px}
.stat-card{background:#1d1d1f;border-radius:16px;padding:20px;text-align:center;border:1px solid rgba(255,255,255,0.04)}
.stat-card .val{font-size:28px;font-weight:900;color:#fff;letter-spacing:-1px}
.stat-card .lbl{font-size:11px;color:#86868b;text-transform:uppercase;letter-spacing:1px;margin-top:4px}
.refresh{background:#1d1d1f;color:#86868b;border:1px solid rgba(255,255,255,0.08);padding:8px 16px;border-radius:12px;font-size:12px;font-weight:600;cursor:pointer;font-family:inherit;transition:all 0.2s}
.refresh:hover{background:#2d2d2f;color:#fff}
table{width:100%;border-collapse:collapse;background:#1d1d1f;border-radius:16px;overflow:hidden}
th{text-align:left;padding:12px 16px;font-size:11px;font-weight:700;color:#86868b;text-transform:uppercase;letter-spacing:1px;background:#161616;border-bottom:1px solid rgba(255,255,255,0.04)}
td{padding:12px 16px;font-size:13px;border-bottom:1px solid rgba(255,255,255,0.03);color:#ccc}
tr:hover td{background:rgba(255,255,255,0.02)}
.size-badge{display:inline-block;background:rgba(0,113,227,0.15);color:#2997ff;padding:2px 10px;border-radius:8px;font-weight:700;font-size:12px}
.tier-badge{display:inline-block;padding:2px 10px;border-radius:8px;font-weight:700;font-size:11px}
.tier-package{background:rgba(212,175,55,0.15);color:#d4af37}
.tier-jacket{background:rgba(255,255,255,0.06);color:#86868b}
.status{font-size:11px;font-weight:600;padding:2px 8px;border-radius:6px}
.status-pending{background:rgba(255,165,0,0.15);color:#ffa500}
.status-checkout{background:rgba(0,113,227,0.15);color:#2997ff}
.status-paid{background:rgba(48,209,88,0.15);color:#30d158}
.empty{text-align:center;padding:60px;color:#86868b}
.time{color:#555;font-size:11px}
</style>
</head><body>
<div class="header">
  <h1>⚡ RFLXT Admin</h1>
  <div style="display:flex;align-items:center;gap:12px">
    <div class="badge" id="mode">Loading...</div>
    <button class="refresh" onclick="load()">↻ Refresh</button>
  </div>
</div>

<div class="stats-row">
  <div class="stat-card"><div class="val" id="totalOrders">-</div><div class="lbl">Total Orders</div></div>
  <div class="stat-card"><div class="val" id="mysteryCount">-</div><div class="lbl">Mystery Boxes</div></div>
  <div class="stat-card"><div class="val" id="jacketCount">-</div><div class="lbl">Jackets Only</div></div>
  <div class="stat-card"><div class="val" id="revenue">-</div><div class="lbl">Est. Revenue</div></div>
</div>

<table>
  <thead><tr>
    <th>#</th><th>Time</th><th>Product</th><th>Size</th><th>Price</th><th>Status</th><th>Source</th>
  </tr></thead>
  <tbody id="orderBody"></tbody>
</table>
<div class="empty" id="empty" style="display:none">No orders yet. They'll appear here as customers click Buy.</div>

<script>
async function load() {
  const res = await fetch('/api/orders');
  const orders = await res.json();
  
  document.getElementById('mode').textContent = '🟢 Live';
  document.getElementById('totalOrders').textContent = orders.length;
  document.getElementById('mysteryCount').textContent = orders.filter(o => o.tier === 'package').length;
  document.getElementById('jacketCount').textContent = orders.filter(o => o.tier === 'jacket').length;
  document.getElementById('revenue').textContent = '$' + orders.reduce((sum, o) => sum + (o.price || 0), 0).toLocaleString();
  
  const tbody = document.getElementById('orderBody');
  const empty = document.getElementById('empty');
  
  if (orders.length === 0) { empty.style.display = 'block'; tbody.innerHTML = ''; return; }
  empty.style.display = 'none';
  
  tbody.innerHTML = orders.map((o, i) => {
    const tierClass = o.tier === 'package' ? 'tier-package' : 'tier-jacket';
    const tierLabel = o.tier === 'package' ? '🎁 Mystery Box' : '👔 Jacket';
    const statusClass = o.status?.includes('paid') ? 'status-paid' : o.status?.includes('checkout') ? 'status-checkout' : 'status-pending';
    const time = new Date(o.timestamp).toLocaleString();
    return '<tr>' +
      '<td style="color:#555;font-weight:700">' + o.id + '</td>' +
      '<td class="time">' + time + '</td>' +
      '<td><span class="tier-badge ' + tierClass + '">' + tierLabel + '</span></td>' +
      '<td><span class="size-badge">' + (o.size || 'M') + '</span></td>' +
      '<td style="font-weight:700;color:#fff">$' + (o.price || 0) + '</td>' +
      '<td><span class="status ' + statusClass + '">' + (o.status || 'pending') + '</span></td>' +
      '<td style="color:#555;font-size:11px">' + (o.source || '-') + '</td>' +
    '</tr>';
  }).join('');
}
load();
setInterval(load, 5000); // Auto-refresh every 5s
</script>
</body></html>`);
});

// ═══ SUCCESS PAGE ═══
app.get('/success', (req, res) => {
  res.send(`<!DOCTYPE html><html><head>
    <meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0">
    <title>Order Confirmed — RFLXT</title>
    <!-- Google Ads Conversion Tracking -->
    <script async src="https://www.googletagmanager.com/gtag/js?id=AW-XXXXXXXXXX"></script>
    <script>
      window.dataLayer = window.dataLayer || [];
      function gtag(){dataLayer.push(arguments);}
      gtag('js', new Date());
      gtag('config', 'AW-XXXXXXXXXX');
      // Fire purchase conversion — Replace CONVERSION_LABEL with your label from Google Ads
      gtag('event', 'conversion', {
        'send_to': 'AW-XXXXXXXXXX/CONVERSION_LABEL',
        'value': 399.00,
        'currency': 'USD',
        'transaction_id': Date.now().toString(36)
      });
    </script>
    <style>
      *{margin:0;padding:0;box-sizing:border-box}
      body{background:#000;color:#f5f5f7;font-family:-apple-system,BlinkMacSystemFont,sans-serif;min-height:100vh;display:flex;align-items:center;justify-content:center;text-align:center;padding:24px}
      .wrap{max-width:480px}
      .icon{font-size:72px;margin-bottom:24px}
      h1{font-size:36px;font-weight:800;letter-spacing:-1.5px;margin-bottom:12px}
      p{font-size:17px;color:#86868b;line-height:1.6;margin-bottom:32px}
      a{display:inline-block;background:#0071e3;color:#fff;padding:12px 28px;border-radius:980px;font-size:15px;font-weight:700;text-decoration:none}
      a:hover{background:#2997ff}
    </style>
  </head><body>
    <div class="wrap">
      <div class="icon">⚡</div>
      <h1>You're in.</h1>
      <p>Your RFLXT order is confirmed. You'll receive a confirmation email shortly with tracking details. Ships within 5-7 business days.</p>
      <a href="/">Back to RFLXT</a>
    </div>
  </body></html>`);
});

// ═══ CANCEL PAGE ═══
app.get('/cancel', (req, res) => {
  res.send(`<!DOCTYPE html><html><head>
    <meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0">
    <title>Order Cancelled — RFLXT</title>
    <style>
      *{margin:0;padding:0;box-sizing:border-box}
      body{background:#000;color:#f5f5f7;font-family:-apple-system,BlinkMacSystemFont,sans-serif;min-height:100vh;display:flex;align-items:center;justify-content:center;text-align:center;padding:24px}
      .wrap{max-width:480px}
      .icon{font-size:72px;margin-bottom:24px}
      h1{font-size:36px;font-weight:800;letter-spacing:-1.5px;margin-bottom:12px}
      p{font-size:17px;color:#86868b;line-height:1.6;margin-bottom:32px}
      a{display:inline-block;background:#0071e3;color:#fff;padding:12px 28px;border-radius:980px;font-size:15px;font-weight:700;text-decoration:none}
      a:hover{background:#2997ff}
    </style>
  </head><body>
    <div class="wrap">
      <div class="icon">🔙</div>
      <h1>Changed your mind?</h1>
      <p>No worries. Your items are still waiting. Only 500 pieces exist — don't sleep on it.</p>
      <a href="/#pricing">Back to RFLXT</a>
    </div>
  </body></html>`);
});

// ═══ STRIPE WEBHOOK ═══
app.post('/webhook', express.raw({ type: 'application/json' }), (req, res) => {
  const sig = req.headers['stripe-signature'];
  let event;
  try {
    event = stripe.webhooks.constructEvent(req.body, sig, process.env.STRIPE_WEBHOOK_SECRET);
  } catch (err) {
    console.error('⚠️ Webhook verification failed:', err.message);
    return res.status(400).send(`Webhook Error: ${err.message}`);
  }

  if (event.type === 'checkout.session.completed') {
    const session = event.data.object;
    // Update order status to paid
    const orders = loadOrders();
    const matching = orders.filter(o => o.status !== 'paid').pop();
    if (matching) {
      matching.status = 'paid';
      matching.email = session.customer_details?.email;
      fs.writeFileSync(ORDERS_FILE, JSON.stringify(orders, null, 2));
    }
    console.log('🎉 Payment received!', {
      email: session.customer_details?.email,
      amount: session.amount_total / 100,
      tier: session.metadata?.tier,
      size: session.metadata?.size
    });
  }

  res.json({ received: true });
});

// ═══ START SERVER ═══
app.listen(PORT, '0.0.0.0', () => {
  console.log(`
  ⚡ RFLXT — The Collection
  ────────────────────────────────
  🌐 Landing Page:  ${DOMAIN}
  🛒 Checkout API:  ${DOMAIN}/create-checkout-session
  📦 Order Log:     ${DOMAIN}/api/log-order
  🔐 Admin Panel:   ${DOMAIN}/admin
  ────────────────────────────────
  Stripe: ${process.env.STRIPE_SECRET_KEY?.startsWith('sk_live') || process.env.STRIPE_SECRET_KEY?.startsWith('rk_live') ? '🔴 LIVE MODE' : '🟡 TEST MODE'}
  `);
});
