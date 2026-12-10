# High-Level Architecture Diagram (details)

> Draft. This page shows how the Orders module would run **in production**.
> At the end, a small table shows how it runs **on your laptop** today.

## 1. The simple view: one payment, step by step

```mermaid
flowchart TB
  C["Customer<br/>(in the browser)"]
  WEB["Web app<br/>React screens"]
  API["API server<br/>Node + Express"]
  DB[("Database<br/>PostgreSQL")]
  BANK["Payment provider<br/>Fena Open Banking"]
  WORK["Background worker<br/>Node"]
  MAIL["Email service"]

  C -->|"1. clicks Pay"| WEB
  WEB -->|"2. sends the order"| API
  API -->|"3. saves order"| DB
  API -->|"4. starts payment"| BANK
  BANK -->|"5. says: paid"| API
  WORK -->|"6. finds the email job"| DB
  WORK -->|"7. sends email"| MAIL

  classDef box fill:#e8f0fe,stroke:#1a56db,stroke-width:2px,color:#111111
  class C,WEB,API,DB,BANK,WORK,MAIL box
```

1. The customer clicks **Pay** in the web app.
2. The web app sends the order to the API server.
3. The API server saves the order in the database. It holds the stock and starts a 10-minute timer.
4. The API server asks the payment provider to start the payment. The customer approves it in their bank app.
5. The payment provider calls our API to say "paid". This call is a **webhook**. The API marks the order as paid and adds an "email" job to a list in the database.
6. The background worker finds that job.
7. The worker sends the confirmation email.

**Why a background worker?** Sending an email or a refund can be slow, or can fail. The worker does it later and tries again if it fails. The customer never waits for it.

## 2. The production view: what runs where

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
  API --> BANK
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

The label in each box shows its status: **BUILT**, **FAKE today** (simulated) or **TO ADD**.

| Box | What it does |
|---|---|
| CDN | Sends the web app files to the browser, fast, from anywhere. |
| Load balancer | Adds HTTPS. Shares requests between the API copies. |
| API server | Takes requests, checks input, saves orders, starts payments, receives webhooks. |
| Background worker | Expires unpaid orders, sends emails, sends refunds, checks slow payments. |
| PostgreSQL | Stores everything: orders, stock, coupons, payments, refunds, and the job list. |
| Payment provider | Moves the money (Open Banking). Today it is our "fake bank". |
| Email service | Delivers emails. Today it is Mailpit, which keeps them in a test inbox. |
| Logs and alerts | Tells the team when something breaks. Today we only have basic logs. |

**Words used here**

- **Webhook**: the payment provider calls *our* API to give a result. We check its signature, so nobody can fake it.
- **Job list**: a table of "things to do later" (send email, send refund). The API writes the job **in the same save** as the order. So a crash can never lose an email or a refund.

## 3. Two other stories

**A. The customer does not pay**
1. Every 30 seconds, the worker looks for orders whose 10 minutes are over.
2. It marks them "expired" and gives the stock back.
3. If the money arrives *after* that, we refund it automatically.

**B. The customer asks for a refund**
1. The API saves the refund request and adds a "refund" job, in the same save.
2. The worker sends the refund to the payment provider.
3. If it fails, the worker tries again. After too many fails, the refund is marked "failed".

## 4. Why this shape

- **One database holds the truth.** For money, the database must make sure two requests never change the same order at the same time. PostgreSQL does this well.
- **The job list lives in the database.** No extra queue to run. Good enough for this size. Can move to a real queue later.
- **API and worker are separate.** Slow work (bank, email) never blocks the customer. Each can scale alone.
- **The API server remembers nothing between requests** (except the rate limit, see below). So we can run many copies.

## 5. Local (today) vs production

| Part | On your laptop (`docker compose up`) | In production |
|---|---|---|
| Web app | nginx container, port 5173 | CDN |
| API | 1 container, port 3000 | 2 or more copies behind a load balancer |
| Worker | 1 container | 1 or more copies (safe: two workers never take the same job) |
| Database | Postgres 16 container | Managed Postgres (the cloud provider runs it, with backups) |
| Payment provider | Fake bank container, port 4000 | Real provider (e.g. Fena API) |
| Email | Mailpit, inbox at port 8025 | Real email service (e.g. AWS SES) |
| Simulator page | On (demo tools) | Off (`ENABLE_DEV_ENDPOINTS=false`) |

## 6. Must add before production

1. **Real login.** Today the customer is found by email only, with no password.
2. **Real payment provider and email service** instead of the fakes.
3. **Shared rate limit** (e.g. Redis). Today it is in memory, so it only works with one API copy.
4. **Secrets manager** for the webhook secret and DB password (today they are in `.env`).
5. **Alerts and dashboards**: failed jobs, failed refunds, slow bank, error rate.
6. **Database backups** and a tested restore.

**Later, if traffic grows:** read copy of the database for order lists, a real queue (e.g. SQS), one worker per job type.
