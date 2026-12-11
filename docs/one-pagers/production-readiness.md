# Production Readiness

What a real launch needs. Items match the grey "To add" boxes in the [architecture](architecture.md). Each section links to its detail in the annex.

## 1. Must do before launch

📖 **Read more:** [this section in detail](../annex/production-readiness-details.md#1-must-do-before-go-live)

| What | Why | How |
|---|---|---|
| Real login | Today anyone with an email sees its orders. | Use the real auth system. Check every order belongs to the user. Remove the demo email page: the saved email and the "Demo tip" with sample emails. |
| Real payment provider | The fake bank moves no money. | Open Banking provider (e.g. Fena API). Same flow: start payment, signed webhook, status check if silent. Test in their sandbox. |
| Real email provider | Mailpit is a test inbox. | SES or Postmark, with SPF/DKIM (settings that stop emails going to spam). |
| Secrets manager | Secrets are in `.env` today. | A secrets manager (e.g. AWS Secrets Manager). Change the webhook secret regularly. |
| Managed PostgreSQL | All money data lives here. | The cloud provider runs it: daily backups, restore to any minute, a standby copy. **Test a restore once.** |
| HTTPS + load balancer + CDN | Customers and the bank need HTTPS. | A load balancer shares requests between the API copies. The web app is served from a CDN. |
| Demo tools off | The simulator can change payment results. | `ENABLE_DEV_ENDPOINTS` stays unset (default is off). |

## 2. Needed to operate safely

📖 **Read more:** [this section in detail](../annex/production-readiness-details.md#2-needed-to-operate-it-safely)

- **Alerts:** failed refund, failed email jobs, orders stuck in "processing", webhook signature failures, error rate.
- **Dashboards and central logs:** orders per hour, payment success rate, oldest pending job. Logs are already JSON with a request id and no personal data.
- **CI/CD:** CI already runs tests. Add: build, deploy to a test copy (staging), run a quick check, then deploy to production. Run DB migrations as a separate step, and only make changes that the old code still works with.
- **Support runbook** (a step-by-step guide for the support team): how to retry a job, or refund by hand after 3 failed tries.

## 3. Data and compliance

📖 **Read more:** [this section in detail](../annex/production-readiness-details.md#3-data-and-compliance)

- **GDPR (EU and UK data law):** we store names and emails. We need a rule for how long we keep data, a way to delete or export a customer's data, and a privacy notice.
- **PCI (rules for card payments):** not needed. Open Banking payments happen in the customer's bank, so we never see card or login data.
- **Regulation:** the provider is the regulated payment firm. We only start payments and receive results.
- **Audit trail:** already built. Every order change is stored as an event.

## 4. Already in place

📖 **Read more:** [this section in detail](../annex/production-readiness-details.md#4-already-in-place)

Separate API and worker. The API keeps no state in memory, so it can have many copies. Several workers can run safely (`SKIP LOCKED` stops two workers taking the same job). On deploy, the app finishes its current work before it stops. A `/health` endpoint. Signed, deduplicated webhooks. Jobs safe to run twice. Config from environment variables. Docker images.

## 5. Later: high traffic

📖 **Read more:** [this section in detail](../annex/production-readiness-details.md#5-later-high-traffic-and-many-customers-at-once)

| When we see | Then we |
|---|---|
| Slow API | Add API copies. Move the rate limit to Redis so copies share one count. |
| Too many DB connections | Add a tool that shares connections between copies (PgBouncer). |
| Slow order lists | Read them from a read-only copy of the database. |
| Busy job table | Move to a real queue (SQS). Keep the outbox. |
| One job type slows others | One worker group per job type. |
| Huge orders table | Move old orders to an archive, or split the table by month. |

**Never remove these to go faster:** row locks, unique constraints, and one transaction per change. They protect the money.
