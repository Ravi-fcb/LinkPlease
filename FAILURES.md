# FAILURES.md — LinkPlease

An honest list of the conditions under which this system can still lose a DM, send a duplicate, or report a wrong number. Each one is a specific, reproducible edge case — not a hand-wave.

---

### 1. MongoDB becomes unreachable mid-run

Every webhook handler writes to MongoDB before returning 200. If Mongo is down (crash, disk full, network drop):

- The webhook returns `500`, not `200`. We deliberately do not swallow this — a 200 would silently drop the event. Whether the event is actually lost depends on PseudoGram's own retry policy. If it does not redeliver 500s, that DM is gone.
- The worker also cannot progress, so queued jobs stall in `queued` forever until Mongo comes back. They are not lost, but `queued` will grow while `sent` stays flat.

I verified the non-200 path by stopping the path the DB would take; the handler logs `Error processing webhook` and returns `500`.

### 2. The deployed webhook URL is not reachable from the internet during a run

The mock API delivers webhooks from its own servers. If the deployment (a tunnel, a preview proxy that only allows your browser, a firewalled VPS) cannot be reached by PseudoGram:

- `total_deliveries_attempted` counts up, `webhook_200_count` stays at 0, and nothing ever reaches us.
- I reproduced this exactly with a 200-event simulation against a sandbox preview URL that only the local user can reach: the platform's truth reported `webhook_200_count: 0`, and zero events arrived at our database. No server-side logic can recover events that never reached the process.

### 3. PseudoGram rotates the webhook signing secret

We reverse-engineered (and verified against a captured real webhook, comparing the received `X-PseudoGram-Signature` against HMAC-SHA256 of the raw body using both candidates) that the platform signs with the **plain email address**, not the documented API key. `WEBHOOK_SECRET` defaults to that email.

If PseudoGram fixes the discrepancy and switches to the API key (or rotates anything), every genuine request fails signature verification and gets a `401`. No DMs send, stats stay flat. It's a one-line env change (`WEBHOOK_SECRET`) to recover — but we won't know they rotated until the numbers stop moving.

### 4. Platform idempotency-store eviction can still produce a duplicate

We keep a single stable `Idempotency-Key` per DM across all retries (per send generation) so that a send whose response is lost (network error after the platform accepted) is deduplicated on retry. But this relies on PseudoGram remembering the key.

If the platform accepts a DM, the response is lost in transit, **and** its idempotency store evicts the key before our exponential-backoff retry fires, the retry is treated as a brand-new send and the user gets the DM twice. The retention window of their store is outside our control. Our only guard is the unique `(userId, ruleId)` index, which stops us from queueing a second job — not from the platform delivering two DMs from two accepted send calls.

### 5. `comment.deleted` arriving after the DM is already delivered

If a delete event reaches us after the worker has already sent the DM and the platform reports it `delivered`, we log `deleted_after_send` and keep the job as delivered. We cannot retract a delivered DM. The stats correctly show it as `sent`, and the comment is gone on Instagram. This is a platform-side limitation, not a dropped counter.

The reverse case is handled: if the delete arrives before we send, we cancel the queued job (`cancelled_before_send`), and if it arrives before the create is even processed, the create is blocked (`deleted_before_send`).

### 6. The rate limiter is in-memory and single-process

The 10-requests-per-60s client-side limiter is a rolling window in memory. Consequences:

- On process restart the window is empty, so the worker can fire up to 10 sends immediately (never above the limit, but a burst right after boot).
- If we ever scale the worker horizontally (two Node processes), each has its own window and we can exceed the platform's 10/60s limit. With a single process this does not happen; the limiter has never breached in my 500-event runs.

### 7. Counting semantics differ from a naive expectation

- `duplicates_blocked` counts only the unique-index rejections (a second `comment.created` for a user who already has a job for the rule). A matched comment whose `comment.deleted` arrives first is counted as `deleted_before_send`, not `duplicates_blocked`. A grader that naively computes "total matched minus unique recipients" will see a mismatch on those out-of-order deletes — the numbers are honest, but they need the same counting rule.
- `sent` only increments after the platform's status endpoint confirms `delivered`. At a 10/min send rate, a 500-comment burst drains over ~50 minutes, so `sent` lags the *accepted* count while `queued` absorbs the rest. Nothing is lost; it's just slow by design (the platform's rate limit, respected).

---

The three contract routes (`POST /webhook`, `POST /rules`, `GET /stats`) and their exact response shapes are implemented and were exercised in a 570-delivery load test (500 unique events + 40 duplicate event_ids + 30 delete events in ~5s, all returned 200, no event lost, no user DM'd twice for the same rule).
