# Orbit P2P — USDT marketplace demo

A local, **simulated-balance-only** P2P marketplace starter. It includes account registration/login, KYC-gated ads and orders, escrow-style simulated balance locking/release/refund, order expiry, disputes, append-only audit logging, and staff dispute workflow.

## Important legal and operational boundary
This is not a production exchange and is not capable of receiving, holding, transferring or settling real USDT or INR. It has no blockchain wallet, custody, bank/UPI integration, payment verification, real KYC vendor, AML monitoring, Travel Rule, tax reporting or production security review. Do not accept customer money or real crypto through this demo. Before any real-world launch in India, obtain specialist legal/compliance advice and implement applicable FIU-IND/PMLA, VDA tax, KYC/AML, privacy, cybersecurity, custody, consumer-protection and payment requirements. A visual clone of Binance is not a licensed or compliant exchange.

## Requirements
- Node.js 20+
- Docker Desktop / Docker Engine

## Run locally
```bash
docker compose up -d
cp .env.example .env
# Edit .env: set a random JWT_SECRET of 32+ characters and a strong admin password
npm install
npm run db:push
npm run db:guard
npm run db:seed
npm run dev
```
Open http://localhost:4000. The admin credentials are the values you set in `.env`.

New users register from the UI. For testing trades, an admin must approve both users' KYC status using the admin API; the starter intentionally does not fake identity verification. Use a development database only.

## API overview
- `POST /api/auth/register`, `POST /api/auth/login`
- `GET /api/me`, `GET /api/ads`, `POST /api/ads`
- `POST /api/orders`, `GET /api/orders`
- `POST /api/orders/:id/paid|release|cancel|dispute`
- `GET /api/admin/users`, `PATCH /api/admin/users/:id/kyc`, `PATCH /api/admin/users/:id/freeze`
- `GET /api/admin/disputes`, `POST /api/admin/disputes/:orderId/propose|approve`
- `GET /api/health`

Authenticated endpoints require `Authorization: Bearer <token>`. Actor identity is taken from the signed session, never from request body. The seller must independently verify their own bank receipt before using the release action; uploaded screenshots must never trigger release.

## Known limitations
- Admin KYC is a manual demo status switch, not identity verification.
- Payment method strings are display labels only; no account details are collected.
- No deposit/withdrawal or admin credit endpoint is provided; test balances must be seeded in a development database.
- TOTP/2FA, email/SMS OTP, production monitoring, external security audit, key management, backups and deployment hardening remain out of scope.
- Do not expose this demo to the public internet.
