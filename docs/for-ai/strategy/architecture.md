# High-level architecture (production view)

```mermaid
flowchart LR
  C[Customer browser<br/>React web app] -->|HTTPS| LB[Load balancer]
  LB --> API1[API server 1<br/>Node + TS]
  LB --> API2[API server N]
  API1 & API2 -->|transactions, row locks| DB[(PostgreSQL<br/>orders, stock, coupons,<br/>payments, refunds, outbox)]
  API1 -->|start payment| BANK[Payment provider<br/>simulated: fake bank]
  BANK -->|signed webhook<br/>paid / failed / refund done| LB
  W[Workers<br/>expiry sweep 30s, emails,<br/>refunds, reconciliation] -->|SKIP LOCKED jobs| DB
  W -->|send refund, check status| BANK
  W -->|send email| MAIL[Email provider<br/>simulated: Mailpit]
```

| Component | Responsibility | Local | Production |
|---|---|---|---|
| React web app | Customer UI | Implemented | CDN hosted |
| Load balancer | Spread traffic, HTTPS | Not needed | Add (e.g. ALB) |
| API servers | Orders, payments, refunds; stateless | Implemented (1 copy) | N copies, autoscale |
| PostgreSQL | Source of truth + job queue (outbox) | Implemented (Docker) | Managed Postgres, backups, replica |
| Workers | Expiry timers, emails, refunds, reconciliation | Implemented | Scale separately |
| Fake bank | Payment provider | Simulated | Real provider (e.g. Fena API) |
| Mailpit | Email provider | Simulated | Real (e.g. SES) |
| Monitoring | Logs, metrics, alerts | Basic logs | Add |

Jobs (emails, refunds): **at-least-once processing + idempotent handlers**, not "exactly once". A worker can send an email and crash before it marks the job done; another worker then takes the job again after JOB_LOCK_TIMEOUT_SECONDS. So every handler must be safe to run twice: the email handler skips an email already sent, the refund handler sends the same refundId (the bank's idempotency key), and the DB has UNIQUE constraints (one refund per order, one payment attempt per order, webhook event ids). Known limit: a crash right after SMTP accepted the mail can send one extra email.

Scale later: read replicas for lists, real queue (SQS/RabbitMQ), split workers by job type, cache catalogue.
