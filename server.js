const express = require('express');
const stripe = require('stripe')(process.env.STRIPE_SECRET_KEY);

const app = express();
const PORT = process.env.PORT || 3000;

// In-memory storage for premium users
const premiumUsers = new Set();

// Middleware for JSON parsing (except webhook which needs raw body)
app.use((req, res, next) => {
  if (req.path === '/webhook') {
    next();
  } else {
    express.json()(req, res, next);
  }
});

// CORS middleware for Chrome extension
app.use((req, res, next) => {
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.header('Access-Control-Allow-Headers', 'Content-Type');
  
  if (req.method === 'OPTIONS') {
    return res.sendStatus(200);
  }
  next();
});

// Health check endpoint
app.get('/', (req, res) => {
  res.json({ 
    status: 'ok',
    premiumUsersCount: premiumUsers.size
  });
});

// POST /create-checkout-session
app.post('/create-checkout-session', async (req, res) => {
  try {
    const { email } = req.body;

    if (!email || !email.includes('@')) {
      return res.status(400).json({ error: 'Valid email is required' });
    }

    if (!process.env.STRIPE_SECRET_KEY) {
      return res.status(500).json({ error: 'Stripe not configured' });
    }

    // Create Stripe checkout session
    const session = await stripe.checkout.sessions.create({
      payment_method_types: ['card'],
      line_items: [
        {
          price_data: {
            currency: 'usd',
            product_data: {
              name: 'Volume Max2 Premium',
              description: 'Unlock premium features for Volume Max2 extension',
            },
            unit_amount: 100, // $1.00 in cents
          },
          quantity: 1,
        },
      ],
      mode: 'payment',
      success_url: process.env.SUCCESS_URL || 'https://chrome.google.com/webstore/detail/fckloonmmgfipllfhafekgpdpdieppii',
      cancel_url: process.env.CANCEL_URL || 'https://chrome.google.com/webstore/detail/fckloonmmgfipllfhafekgpdpdieppii',
      customer_email: email,
      metadata: {
        email: email,
        extension_id: 'fckloonmmgfipllfhafekgpdpdieppii'
      }
    });

    res.json({ url: session.url });
  } catch (error) {
    console.error('Error creating checkout session:', error);
    res.status(500).json({ error: 'Failed to create checkout session' });
  }
});

// POST /webhook
app.post('/webhook', express.raw({ type: 'application/json' }), async (req, res) => {
  const sig = req.headers['stripe-signature'];
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;

  if (!webhookSecret) {
    console.error('⚠️ STRIPE_WEBHOOK_SECRET not configured');
    return res.status(400).send('Webhook secret not configured');
  }

  let event;

  try {
    // Verify webhook signature using raw body
    event = stripe.webhooks.constructEvent(req.body, sig, webhookSecret);
  } catch (err) {
    console.error('⚠️ Webhook signature verification failed:', err.message);
    return res.status(400).send(`Webhook Error: ${err.message}`);
  }

  // Handle checkout.session.completed event
  if (event.type === 'checkout.session.completed') {
    const session = event.data.object;
    const customerEmail = session.customer_email || session.metadata?.email;

    if (customerEmail) {
      const email = customerEmail.toLowerCase();
      
      // Add to premium users set
      if (!premiumUsers.has(email)) {
        premiumUsers.add(email);
        console.log(`✅ Premium user added: ${email}`);
        console.log(`📊 Total premium users: ${premiumUsers.size}`);
      } else {
        console.log(`ℹ️ User already premium: ${email}`);
      }
    } else {
      console.warn('⚠️ No customer email found in checkout session');
    }
  }

  res.json({ received: true });
});

// GET /is-premium?email=
app.get('/is-premium', (req, res) => {
  try {
    const email = req.query.email;

    if (!email || !email.includes('@')) {
      return res.status(400).json({ error: 'Valid email is required' });
    }

    const emailLower = email.toLowerCase();
    const premium = premiumUsers.has(emailLower);

    res.json({ premium });
  } catch (error) {
    console.error('Error checking premium status:', error);
    res.status(500).json({ error: 'Failed to check premium status' });
  }
});

// Start server
app.listen(PORT, () => {
  console.log(`🚀 Server running on port ${PORT}`);
  console.log(`📧 Premium users storage: In-memory (${premiumUsers.size} users)`);
});

module.exports = app;
