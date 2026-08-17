# LinkPlease 🚀

**LinkPlease** is an Instagram comment-to-DM automation system that automatically detects keywords in Instagram comments and sends a configured direct message to the commenter.

The project is designed around reliability: webhook signature verification, event deduplication, MongoDB-backed job queues, idempotent DM sending, retry handling, rate limiting, delivery verification, and protection against out-of-order comment deletion events.

---

## ✨ Features

* 🔑 **Webhook signature verification** using HMAC-SHA256
* 💬 **Comment-to-DM automation**
* 🔍 **Case-insensitive keyword matching**
* 🛡️ **Duplicate webhook protection**
* 🚫 **Duplicate DM prevention**
* ⚡ **MongoDB-backed DM job queue**
* 🔄 **Automatic retries with exponential backoff**
* ⏱️ **10 requests / 60 seconds rate limiting by default**
* 📦 **Idempotent DM requests**
* ✅ **Delivery status verification**
* 🗑️ **Handles deleted comments and out-of-order webhooks**
* 📊 **Real-time statistics dashboard**
* 🧪 **Built-in load testing with PseudoGram simulation**
* 📡 **Live webhook and DM activity feed**
* ❤️ **MongoDB health monitoring**
* 🎨 **Modern React dashboard**
* 🏗️ **Production build served directly by Express**

---

## 🛠️ Tech Stack

### Frontend

* React 19
* Vite
* JavaScript
* CSS
* Oxlint

### Backend

* Node.js
* Express.js
* Axios
* CORS
* dotenv

### Database

* MongoDB
* Mongoose

### External Platform

* PseudoGram API
* PseudoGram webhook system
* PseudoGram DM delivery/status API

---

## 🏗️ System Architecture

```text
                    ┌─────────────────────┐
                    │     PseudoGram      │
                    │   Mock Instagram    │
                    └──────────┬──────────┘
                               │
                               │ Webhook
                               ▼
                    ┌─────────────────────┐
                    │   Express Server    │
                    │                     │
                    │ HMAC Verification  │
                    │ Event Deduplication│
                    │ Keyword Matching   │
                    └──────────┬──────────┘
                               │
                               ▼
                    ┌─────────────────────┐
                    │      MongoDB        │
                    │                     │
                    │ Rules               │
                    │ Webhook Events      │
                    │ Processing Logs     │
                    │ DM Jobs             │
                    │ Deleted Comments    │
                    └──────────┬──────────┘
                               │
                               │ Queued Jobs
                               ▼
                    ┌─────────────────────┐
                    │  Background Worker  │
                    │                     │
                    │ Rate Limiting       │
                    │ Retries             │
                    │ Idempotency         │
                    │ Delivery Checking  │
                    └──────────┬──────────┘
                               │
                               │ DM API
                               ▼
                    ┌─────────────────────┐
                    │     PseudoGram      │
                    │     DM Service      │
                    └─────────────────────┘

                               ▲
                               │
                    ┌──────────┴──────────┐
                    │    React Dashboard  │
                    │                     │
                    │ Rules               │
                    │ Statistics          │
                    │ Load Testing        │
                    │ Activity Feed       │
                    └─────────────────────┘
```

---

## 📁 Project Structure

```text
linkplease-project/
│
├── backend/
│   ├── public/
│   │   ├── assets/
│   │   ├── favicon.svg
│   │   ├── icons.svg
│   │   └── index.html
│   │
│   ├── config.js
│   ├── db.js
│   ├── server.js
│   ├── worker.js
│   ├── package.json
│   ├── package-lock.json
│   └── .gitignore
│
├── frontend/
│   ├── public/
│   ├── src/
│   │   ├── assets/
│   │   ├── App.jsx
│   │   ├── App.css
│   │   ├── index.css
│   │   └── main.jsx
│   │
│   ├── index.html
│   ├── package.json
│   ├── package-lock.json
│   └── vite.config.js
│
├── run.sh
├── .gitignore
└── FAILURES.md
```

---

## 🔄 How It Works

### 1. Create an Automation Rule

A user creates a rule containing:

```text
Keyword: PRICE

DM Message:
Thanks for your interest! Here is our price list.
```

The rule is stored in MongoDB.

---

### 2. Instagram Comment Event

PseudoGram sends a `comment.created` webhook to:

```text
POST /webhook
```

The server first verifies the HMAC signature.

---

### 3. Event Deduplication

Every webhook contains an `event_id`.

The application stores this ID in MongoDB and ignores the event if it has already been processed.

This prevents the same webhook from being processed multiple times.

---

### 4. Keyword Matching

The comment text is compared against all active rules.

Matching is:

* Case-insensitive
* Performed anywhere within the comment

For example:

```text
"Can you send me the PRICE?"
```

matches:

```text
PRICE
```

---

### 5. Duplicate DM Protection

The `DMJob` collection has a compound unique index:

```text
(userId, ruleId)
```

This guarantees that the same user cannot receive multiple DMs for the same automation rule.

---

### 6. Job Queue

A matching comment creates a DM job:

```text
queued
   │
   ▼
sent_pending_verification
   │
   ▼
delivered
```

If something fails, the job can be retried.

---

### 7. Rate Limiting

The worker uses a rolling-window rate limiter.

Default:

```text
10 requests / 60 seconds
```

This prevents the application from exceeding the platform's sending limit.

---

### 8. Retry Handling

Transient failures use exponential backoff.

The retry delays follow:

```text
2s
4s
8s
16s
32s
```

The maximum number of retries is:

```text
5
```

After the maximum number of attempts, the job becomes:

```text
failed
```

---

### 9. Idempotent Sending

Every DM send uses an idempotency key.

This protects against a situation where:

1. The platform accepts a DM.
2. The response is lost.
3. LinkPlease retries the request.
4. The platform recognizes the same idempotency key.
5. A duplicate DM is avoided.

---

### 10. Delivery Verification

A successfully accepted DM is initially marked:

```text
sent_pending_verification
```

The worker periodically checks the PseudoGram status API.

Only after the platform reports:

```text
delivered
```

is the job counted as successfully delivered.

---

## 🗑️ Deleted Comment Handling

The application handles both normal and out-of-order events.

### Comment deleted before DM is sent

```text
comment.created
       ↓
DM queued
       ↓
comment.deleted
       ↓
DM cancelled
```

### Comment deleted before `comment.created` arrives

The deletion is stored in MongoDB.

When the later `comment.created` event arrives, LinkPlease detects the previous deletion and prevents the DM from being queued.

### Comment deleted after DM delivery

If the DM has already been delivered, the application records:

```text
deleted_after_send
```

The already-delivered DM cannot be retracted.

---

## 📊 Dashboard

The React dashboard provides:

### Statistics

* Delivered DMs
* Queued DMs
* Deduplicated DMs
* Failed DMs

### Automation Rules

Users can:

* Create rules
* View active rules
* Delete rules
* Configure keywords
* Configure DM messages

### Live Activity

The dashboard displays:

* Webhook events
* Comment IDs
* User IDs
* Rule IDs
* DM IDs
* Retry attempts
* Errors
* Timestamps

### Load Testing

The application can start synthetic webhook tests through PseudoGram.

Configurable parameters include:

```text
Number of events
Duration
Webhook URL
```

The dashboard can also retrieve the platform's ground truth for comparison.

---

## 🔌 API Endpoints

### Create Rule

```http
POST /rules
```

Request:

```json
{
  "keyword": "PRICE",
  "dm_message": "Thanks for your interest!"
}
```

Response:

```json
{
  "rule_id": "rule_xxxxx",
  "keyword": "PRICE",
  "dm_message": "Thanks for your interest!"
}
```

---

### Get Statistics

```http
GET /stats
```

Example response:

```json
{
  "sent": 25,
  "failed": 1,
  "queued": 4,
  "duplicates_blocked": 8
}
```

---

### Receive Webhooks

```http
POST /webhook
```

Supported events:

```text
comment.created
comment.deleted
```

Webhook requests must contain a valid:

```text
X-PseudoGram-Signature
```

header.

---

### Health Check

```http
GET /api/health
```

---

### Get Rules

```http
GET /api/rules
```

---

### Delete Rule

```http
DELETE /api/rules/:id
```

---

### Get Activity

```http
GET /api/activity
```

---

### Start Simulation

```http
POST /api/simulate/start
```

Example:

```json
{
  "webhook_url": "https://your-domain.com/webhook",
  "count": 100,
  "duration_seconds": 10
}
```

---

### Get Simulation Ground Truth

```http
GET /api/simulate/:runId/truth
```

---

## ⚙️ Environment Variables

Create a `.env` file inside the `backend` directory.

```env
PORT=8000

MONGODB_URI=mongodb://localhost:27017/linkplease

PSEUDOGRAM_BASE_URL=https://pseudogram-api.onrender.com

PSEUDOGRAM_API_KEY=your_pseudogram_api_key

WEBHOOK_SECRET=your_webhook_secret

RATE_LIMIT_MAX_REQUESTS=10

RATE_LIMIT_WINDOW_SECONDS=60
```

> **Important:** Never commit API keys, webhook secrets, database passwords, or other credentials to GitHub.

---

## 🚀 Installation

### Prerequisites

Make sure you have installed:

* Node.js
* npm
* MongoDB
* Git

Check Node.js:

```bash
node --version
```

Check npm:

```bash
npm --version
```

Check MongoDB:

```bash
mongod --version
```

---

## 📥 Clone the Repository

```bash
git clone https://github.com/YOUR_USERNAME/linkplease-project.git
cd linkplease-project
```

---

## 📦 Install Backend Dependencies

```bash
cd backend
npm install
```

---

## 📦 Install Frontend Dependencies

Open another terminal:

```bash
cd frontend
npm install
```

---

## 🖥️ Run the Frontend in Development

From the `frontend` directory:

```bash
npm run dev
```

Vite will provide a local development URL, typically:

```text
http://localhost:5173
```

---

## 🔧 Run the Backend

From the `backend` directory:

```bash
npm start
```

The backend runs on:

```text
http://localhost:8000
```

---

## 🏭 Production Build

Build the React frontend:

```bash
cd frontend
npm run build
```

The generated frontend files should be placed in:

```text
backend/public/
```

The Express server is configured to serve the React application from this directory.

Then start the backend:

```bash
cd backend
npm start
```

---

## ⚡ Quick Start

The project also contains a `run.sh` script.

Make it executable:

```bash
chmod +x run.sh
```

Then run:

```bash
./run.sh
```

The script:

1. Configures environment variables.
2. Checks whether MongoDB is running.
3. Starts MongoDB if required.
4. Starts the Node.js backend.
5. Starts the background worker.

For security, configure your own credentials through environment variables instead of storing credentials in scripts.

---

## 🧪 Testing

The application includes a built-in load-testing interface.

From the dashboard:

1. Create an automation rule.
2. Enter the number of events.
3. Select the simulation duration.
4. Enter the webhook URL.
5. Click **Start Load Test**.
6. Wait for the simulation to finish.
7. Fetch the ground truth.
8. Compare the platform results with LinkPlease statistics.

The project has been exercised with high-volume webhook simulations, including duplicate and deletion events.

---

## 🔐 Reliability & Data Integrity

LinkPlease uses several mechanisms to improve reliability.

| Problem               | Solution                                                  |
| --------------------- | --------------------------------------------------------- |
| Duplicate webhook     | Unique `event_id`                                         |
| Duplicate DM          | Unique `(userId, ruleId)` index                           |
| Lost API response     | Idempotency key                                           |
| Temporary API failure | Exponential backoff                                       |
| API rate limit        | Rolling-window rate limiter                               |
| Deleted comment       | `DeletedComment` collection                               |
| Out-of-order events   | Deletion tracking                                         |
| Delivery uncertainty  | Status reconciliation                                     |
| MongoDB failure       | Return HTTP 500 instead of silently accepting the webhook |

---

## 🗄️ MongoDB Collections

### `rules`

Stores automation rules.

```text
rule_id
keyword
dmMessage
createdAt
```

### `webhookevents`

Stores processed webhook events and prevents duplicate processing.

```text
event_id
eventType
commentId
postId
text
userId
username
sentAt
receivedAt
```

### `webhookprocessinglogs`

Stores the processing outcome of webhook events.

Possible actions include:

```text
queued
duplicate_blocked
no_match
deleted_before_send
cancelled_before_send
deleted_after_send
```

### `deletedcomments`

Tracks deleted comments to handle out-of-order webhook delivery.

### `dmjobs`

Stores the complete lifecycle of each DM job.

Possible statuses:

```text
queued
sent_pending_verification
delivered
failed
cancelled
```

---

## 📈 Example Workflow

Suppose a rule is configured:

```text
Keyword: DISCOUNT

Message:
Thanks! Here is your discount information.
```

A user comments:

```text
Is there any discount available?
```

The flow becomes:

```text
Instagram Comment
       ↓
PseudoGram Webhook
       ↓
Signature Verification
       ↓
Event Deduplication
       ↓
Keyword Matching
       ↓
Duplicate DM Check
       ↓
MongoDB DM Job
       ↓
Background Worker
       ↓
Rate Limiter
       ↓
PseudoGram DM API
       ↓
Delivery Verification
       ↓
Delivered
```

---

## 🧠 Design Decisions

### Why MongoDB?

MongoDB provides persistent storage for:

* Rules
* Webhook events
* DM jobs
* Processing logs
* Deleted comments

It also supports unique indexes that are important for duplicate prevention.

### Why a Background Worker?

Sending DMs directly inside the webhook handler would make webhook processing slower and less reliable.

Instead:

```text
Webhook → Database Queue → Worker → DM API
```

The webhook can acknowledge the event quickly while the worker handles sending, retries and rate limiting.

### Why Idempotency Keys?

Network failures can happen after the platform accepts a request but before LinkPlease receives the response.

Without idempotency:

```text
Request accepted
      ↓
Response lost
      ↓
Retry
      ↓
Duplicate DM
```

With idempotency:

```text
Request accepted
      ↓
Response lost
      ↓
Retry with same key
      ↓
Platform deduplicates request
```

---

## ⚠️ Known Limitations

See [`FAILURES.md`](./FAILURES.md) for a detailed analysis of known edge cases.

Important limitations include:

* MongoDB being unavailable can prevent webhook processing.
* The webhook endpoint must be publicly reachable by PseudoGram.
* Platform-side idempotency storage is outside LinkPlease's control.
* A DM already delivered cannot be retracted when its comment is subsequently deleted.
* The current rate limiter is in-memory and intended for a single worker process.
* Horizontal scaling would require a distributed rate limiter.

---

## 🔮 Future Improvements

Potential improvements include:

* Redis-backed distributed job queue
* Redis-based distributed rate limiting
* Multiple worker processes
* Authentication for the dashboard
* Role-based access control
* WebSocket-based real-time updates
* Docker containerization
* Automated unit and integration tests
* Centralized logging
* Monitoring with Prometheus/Grafana
* Production-grade secret management
* Automated CI/CD pipeline
* Persistent simulation history

---

## 📌 Project Highlights

This project demonstrates practical implementation of:

* REST APIs
* Webhooks
* HMAC authentication
* Event-driven architecture
* MongoDB data modeling
* Database indexes
* Atomic duplicate prevention
* Background workers
* Job queues
* Rate limiting
* Exponential backoff
* Idempotency
* Failure handling
* React dashboards
* Load testing
* API integration
* Production-oriented system design

---

## 📄 Failure Analysis

A detailed discussion of failure scenarios and system limitations is available in:

```text
FAILURES.md
```

It covers:

* MongoDB failures
* Unreachable webhook deployments
* Webhook secret rotation
* Idempotency-store eviction
* Deleted comments
* Rate limiter limitations
* Counting semantics

---

## 👨‍💻 Author

**Ravi Kiran Badipati**

Built as a full-stack automation and reliability-focused project using React, Node.js, Express, MongoDB and the PseudoGram API.

---

## ⭐ If You Like This Project

If this project helped you understand webhook-driven automation, job queues, idempotency, or reliable API integrations, consider giving the repository a ⭐ on GitHub.
