# High-Level Architecture Diagram

How the Orders module would run **in production**. Green = built. Yellow = fake today. Grey = must be added.

```mermaid
flowchart TB
  C["Customer browser"]
  CDN["CDN<br/>hosts the web app"]
  LB["Load balancer<br/>HTTPS<br/>TO ADD"]

  subgraph OURS["Our system"]
    API["API server<br/>2 or more copies<br/>BUILT"]
    WORK["Background worker<br/>BUILT"]
    DB[("Managed PostgreSQL<br/>BUILT")]
  end

  BANK["Payment provider<br/>FAKE today"]
  MAIL["Email service<br/>FAKE today"]
  MON["Logs and alerts<br/>TO ADD"]

  C --> CDN
  C --> LB --> API
  API --> DB
  WORK --> DB
  API -->|start payment| BANK
  BANK ==>|"webhook: paid or failed"| API
  WORK --> BANK
  WORK --> MAIL
  OURS -.-> MON

  classDef built fill:#d9f7e3,stroke:#1a7f37,stroke-width:2px,color:#111111
  classDef fake fill:#fff4d6,stroke:#b7791f,stroke-width:2px,color:#111111
  classDef add fill:#eeeeee,stroke:#555555,stroke-width:2px,stroke-dasharray:5 4,color:#111111
  classDef plain fill:#e8f0fe,stroke:#1a56db,stroke-width:2px,color:#111111
  class API,WORK,DB,CDN built
  class BANK,MAIL fake
  class LB,MON add
  class C plain
```

## How one payment flows

📖 **Read more:** [this section in detail](../annex/architecture-details.md#1-the-simple-view-one-payment-step-by-step) · [expiry and refund stories](../annex/architecture-details.md#3-two-other-stories)

1. The customer creates an order. The **API server** saves it, holds the stock, and starts a 10-minute timer.
2. The API asks the **payment provider** to start a payment. The customer approves it in their bank.
3. The provider calls our API (a **webhook**, the thick arrow in the diagram) to say "paid" or "failed". The API marks the order paid and, in the same database save, adds an "email" job. Several API copies behind a load balancer can take webhooks safely, because each event id is saved once (a repeated event changes nothing).
4. The **background worker** takes the job and sends the confirmation email.
5. If nobody pays, the worker expires the order after 10 minutes. If money arrives late, we refund it automatically.
6. A refund works like an email: a job in the database, sent to the provider by the worker, retried if it fails.

## The boxes

📖 **Read more:** [Details of every box](../annex/architecture-details.md#2-the-production-view-what-runs-where) · [local vs production](../annex/architecture-details.md#5-local-today-vs-production)

| Box | Job | Status |
|---|---|---|
| Web app (on a CDN) | The screens | Built |
| API server | Orders, payments, webhooks. It keeps nothing in memory between requests, so we can run many copies. | Built |
| Background worker | Expiry, emails, refunds, slow-payment checks | Built |
| PostgreSQL | All data **and** the job list (outbox) | Built |
| Payment provider | Moves the money (Open Banking, e.g. Fena) | **Fake** today ("Demo Bank") |
| Email service | Sends emails | **Fake** today (Mailpit) |
| Load balancer | HTTPS, shares traffic between API copies | To add |
| Logs and alerts | Tells the team when something breaks | To add (basic logs exist) |

**Why this shape** ([details](../annex/architecture-details.md#4-why-this-shape)): slow work (bank, email) never makes the customer wait. One database with transactions keeps the money rules safe.

Locally, `docker compose up` runs all of it: 1 API, 1 worker, Postgres, Demo Bank, Mailpit.

What to add before launch: [must add before production](../annex/architecture-details.md#6-must-add-before-production) · [production readiness](production-readiness.md)
