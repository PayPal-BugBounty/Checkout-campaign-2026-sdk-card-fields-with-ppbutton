# PayPal Card Fields Tester

A security testing tool for PayPal's SDK Card Fields integration. Built with Next.js for Vercel deployment.

## Features

- **Custom Credentials** — Input your own PayPal Client ID and Secret
- **Card Fields** — PayPal-hosted card fields (Number, Expiry, CVV, Name)
- **Full HTTP Logging** — See every request/response to PayPal APIs with headers, bodies, and timing
- **Transaction Events** — Real-time event log showing order creation, captures, errors
- **Configurable Orders** — Set amount, currency, intent (CAPTURE/AUTHORIZE), description
- **Sandbox/Live Toggle** — Switch between sandbox and production environments

## Deploy to Vercel

### One-Click Deploy

1. Push this repo to GitHub
2. Go to [vercel.com/new](https://vercel.com/new)
3. Import the repo
4. Click **Deploy** — no env vars needed, everything is configured at runtime

### CLI Deploy

```bash
npm i -g vercel
vercel
```

## Local Development

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

## Usage

1. Enter your PayPal **Client ID** and **Client Secret**
2. Toggle **Sandbox Mode** (on by default)
3. Click **Load PayPal SDK** — this loads the JS SDK with your client ID
4. Set your order **Amount**, **Currency**, and **Intent**
5. Fill in the card fields and click **Pay**
6. Watch the **Events** tab for transaction status and the **HTTP Logs** tab for raw request/response details

## Sandbox Test Cards

| Card Type | Number | Expiry | CVV |
|-----------|--------|--------|-----|
| Visa | 4032039317984658 | Any future | Any 3 digits |
| Mastercard | 5425233430109903 | Any future | Any 3 digits |
| Amex | 374245455400126 | Any future | Any 4 digits |

## Architecture

```
src/
├── app/
│   ├── page.tsx                          # Main UI (client component)
│   ├── layout.tsx                        # Root layout
│   ├── globals.css                       # Custom styles
│   └── api/paypal/
│       ├── token/route.ts                # POST - Get access token
│       ├── orders/route.ts               # POST - Create order
│       └── orders/[orderId]/
│           ├── route.ts                  # POST - Get order details
│           ├── capture/route.ts          # POST - Capture order
│           └── authorize/route.ts        # POST - Authorize order
└── lib/
    └── paypal.ts                         # PayPal API helper with HTTP logging
```

All PayPal API calls go through your Next.js API routes (server-side), so your Client Secret never hits the browser. The HTTP logs capture the full request/response cycle for debugging.
