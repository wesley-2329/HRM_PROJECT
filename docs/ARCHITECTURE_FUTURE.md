# Architecture for upcoming integrations

Plans only. Nothing here is connected to a provider or run against production data until the provider and plan are approved.

## 1. Multi-company (multi-tenancy): needed before the second client

**Today:** no model has a company id; one deployment serves one company.

**Recommended:** shared database with a `companyId` on every document.
1. Add a `Company` (tenant) model: name, plan, status, billing ids, settings.
2. Put `companyId` on the JWT and on every model (a Mongoose plugin adds the field and an index).
3. A query plugin adds `{ companyId }` to every find/update/delete automatically, and refuses a query without it, so a forgotten filter cannot leak another company's data.
4. Unique indexes become compound (`{ companyId, email }`, `{ companyId, month }` for payroll runs).
5. Migration: add `companyId` of the existing company to every document with a script that has `--dry-run`, counts per collection before and after, and runs on a copy of the database first.

Alternative for large or regulated clients: a separate database per company (same code, database chosen from the login). Higher cost and more operations work; offer it as an Enterprise option.

## 2. Database scale and migration

MongoDB Atlas remains the right database: the code uses Mongoose throughout and Atlas scales from M10 (one client) to sharded clusters. "Changing the database" should mean a bigger Atlas tier and region, not a different engine.

- Region: Atlas on AWS Mumbai (ap-south-1) for latency and data residency.
- Indexes: add compound indexes for the hottest queries (timesheets by employee and date, leaves by employee and status, notifications by user and read flag, payroll entries by employee and month).
- Backups: Atlas continuous backup on M10+, plus a monthly restore test into a scratch cluster.
- Migration steps (any move between clusters): freeze writes for the cut-over window, `mongodump`/`mongorestore` or Atlas Live Migrate, compare document counts and checksums per collection, switch `MONGODB_URI`, keep the old cluster read-only for 7 days.
- Do not use Amazon DocumentDB: it is not fully MongoDB-compatible and would need the whole app retested.

## 3. Subscription billing (payment gateway)

Provider-neutral design so Razorpay, Cashfree or Stripe can be plugged in:

- Models: `Plan` (level, price per employee, minimum bill, billing period), `Subscription` (company, plan, status: trialing / active / past_due / cancelled, current period, seats), `Invoice` (number, GST, lines, status), `PaymentEvent` (raw webhook payloads, idempotency key).
- A `billing` service with one interface (`createCheckout`, `handleWebhook`, `cancel`, `changePlan`) and one adapter per provider.
- Webhooks are the source of truth: verify the signature, store the event once (idempotency key), then update the subscription.
- Monthly seat count = active employees on a fixed snapshot day (as in the pricing proposal), saved on the invoice.
- Failed payment: past_due with reminders for a grace period, then read-only access, never data deletion.

## 4. Notifications (email, SMS, WhatsApp)

- One `notify(event, recipients, data)` service. Events: leave applied/decided, payslip released, ticket updated, OTP, attendance reminder.
- Channels: in-app (exists), email (Resend), SMS and WhatsApp later. Each channel is an adapter; preferences per user and per company.
- SMS in India needs DLT registration of the sender id and every template before sending; templates are stored with their DLT template ids.
- A queue (database-backed job table to start) with retries; never block an API request on a provider call.
- Replace 30-second notification polling with Socket.IO push when the backend runs on a server host (AWS ECS); until then poll every 2 minutes and pause in hidden tabs.
