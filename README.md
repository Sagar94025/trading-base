# TRADING BASE - Virtual Indian Stock Trading Simulator
VIRTUAL TRADING - NO REAL MONEY. Educational use only. No deposits, withdrawals, payments or brokerage.

## Run locally
1. Install Node.js 18+ 
2. `npm install`
3. `cp .env.example .env` and set JWT_SECRET (env vars: `export JWT_SECRET=... MARKET_API_KEY=...`)
4. `npm start` -> open http://localhost:3000
The first account you sign up becomes Admin. Each user gets ₹1,00,000 virtual cash.

## Market data
- Without MARKET_API_KEY: clearly labelled **DEMO** (simulated) data.
- With a Twelve Data key (authorized API, NSE plan required): prices show **DELAYED**. Adapter is in `quote()` in server.js; swap in Upstox/Angel One/other licensed feeds there.
- Market depth is shown as unsupported unless your provider supplies it.

## Hosting
Any Node host (Render, Railway, Fly.io, VPS): build `npm install`, start `npm start`, set env vars, attach a persistent disk for `tradingbase.db`. Serve over HTTPS.

## Structure
server.js (API + trading engine) · schema.sql (SQLite) · public/index.html (mobile-first app)
