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

Scale later: read replicas for lists, real queue (SQS/RabbitMQ), split workers by job type, cache catalogue.
