# Production Readiness (details)

> Draft. What we would need to run this app for real customers.
> The most important parts come first. The boxes match [docs/one-pagers/architecture.md](../one-pagers/architecture.md).

## 1. Must do before go-live

These block a real launch.

| # | What | Why | How |
|---|---|---|---|
| 1 | **Real login** | Today anyone who knows an email can see its orders. | Use the existing auth system (out of scope in the brief). Check every order belongs to the logged-in user. Remove the demo email page: the email saved in the browser (localStorage) and the "Demo tip" that shows sample emails after an unknown email. That tip also tells a stranger which emails exist. |
| 2 | **Real payment provider** | The fake bank moves no money. | Connect to an Open Banking provider (e.g. Fena's API). Keep the same flow: start payment → signed webhook → status check if the bank is silent. Test in their sandbox first. |
| 3 | **Real email provider** | Mailpit is a test inbox. | AWS SES, Postmark or similar. Set up SPF/DKIM so emails don't land in spam. |
| 4 | **Secrets manager** | Today the webhook secret and DB password are in `.env`. | AWS Secrets Manager or similar. Rotate the webhook secret. |
| 5 | **Managed PostgreSQL with backups** | All money data lives here. Losing it is the worst case. | AWS RDS or similar: daily backups, point-in-time restore, a standby copy. **Test a restore** once. |
| 6 | **HTTPS + load balancer** | Customers and the bank must talk to us over HTTPS. | A load balancer in front of the API copies. The web app on a CDN. |
| 7 | **Turn off demo tools** | The simulator page can change payment results. | Keep `ENABLE_DEV_ENDPOINTS` unset. It is already `false` by default. |

## 2. Needed to operate it safely

| What | Why | How |
|---|---|---|
| **Alerts** | Someone must know when money gets stuck. | Alert on: failed refund, failed email jobs, orders "processing" too long, webhook signature failures, error rate. |
| **Dashboards** | See health at a glance. | Orders per hour, payment success rate, job queue size, oldest pending job. |
| **Central logs** | Find what happened to one order. | Send the JSON logs (already with a request id, emails hidden) to a log service. |
| **CI/CD deploy** | Safe, repeatable releases. | CI already runs the tests. Add: build Docker images → deploy to staging → smoke test → production. |
| **DB migrations in the deploy** | Schema changes must be safe while old code still runs. | Run migrations as a separate deploy step. Only add columns first, remove later. |
| **Support tools** | Some cases need a human (refund failed after 3 tries). | A small admin view or a runbook: how to retry a job, how to refund by hand. |

## 3. Data and compliance

- **Personal data (GDPR):** we store names, emails and delivery countries. We need a retention rule (how long we keep orders and emails), a way to delete or export a customer's data, and a privacy notice.
- **Card data (PCI DSS):** not needed. Open Banking payments happen in the customer's bank app, so we never see card or bank login details.
- **Regulation:** the payment provider (e.g. Fena) is the regulated payment company. We only start payments and receive results.
- **Audit trail:** already there. Every order change is saved in `order_events`, so we can explain any order later.

## 4. Already in place

These parts are already built for production, not just for the demo:

- API and worker are **separate processes**, and the API is **stateless** (except the rate limit, see below).
- Jobs use `FOR UPDATE SKIP LOCKED`, so **several workers can run** safely.
- **Graceful shutdown**: on deploy, the API finishes open requests and the worker finishes its current job.
- A `/health` endpoint for the load balancer.
- **Signed, deduplicated webhooks** and **idempotent jobs** (safe to run twice).
- Logs in JSON, with a **request id** and **no personal data or secrets**.
- **Config from environment variables** (timers, VAT rates, retry counts). No code change needed per environment.
- Docker images for the API, worker, web app and fake bank.

## 5. Later: high traffic and many customers at once

Start simple. Add these only when the numbers show the need.

| When we see… | Then we… |
|---|---|
| API is slow under load | Add more API copies (it is already stateless). Move the **rate limit to Redis**, so all copies share one count. |
| Too many DB connections | Put a connection pooler in front of Postgres (e.g. PgBouncer). |
| Order lists slow down the DB | Read order lists from a **read replica** (a read-only copy of the DB). |
| The job table gets very busy | Move jobs to a real queue (e.g. AWS SQS). Keep the outbox: a small process copies jobs from the table to the queue. |
| One job type slows the others | Run one worker group per job type (emails, refunds, expiry). |
| Product pages are hit very often | Cache the product list for a short time. |
| Orders table becomes huge | Archive old orders, or split the table by month (partitioning). |

**What stays the same, even at high traffic:** the database rules that protect money (row locks, unique constraints, one transaction per change). These are the parts we must never "optimise away".
