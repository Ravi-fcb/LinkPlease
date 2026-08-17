const axios = require('axios');
const https = require('https');
const config = require('./config');
const { DMJob, DeletedComment, WebhookProcessingLog } = require('./db');

const logger = console;

// Constants
const MAX_RETRIES = 5;
const BACKOFF_BASE = 2; // Exponential backoff base (seconds)

// Https agent to bypass local SSL certificate issues (matching Python context)
const httpsAgent = new https.Agent({
  rejectUnauthorized: false
});

// Thread-safe rolling window rate limiter class
class RateLimiter {
  constructor(maxRequests, windowSeconds) {
    this.maxRequests = maxRequests;
    this.windowMs = windowSeconds * 1000;
    this.timestamps = [];
  }

  async waitIfNeeded() {
    while (true) {
      const now = Date.now();
      // Remove timestamps older than the window
      this.timestamps = this.timestamps.filter(t => now - t < this.windowMs);

      if (this.timestamps.length < this.maxRequests) {
        this.timestamps.push(now);
        return;
      }

      // Hit rate limit, sleep until the oldest request falls out of the window
      const oldest = this.timestamps[0];
      const sleepMs = this.windowMs - (now - oldest);
      if (sleepMs > 0) {
        logger.warn(`Rate limiter active. Sleeping for ${(sleepMs / 1000).toFixed(2)}s...`);
        await new Promise(resolve => setTimeout(resolve, sleepMs));
      }
    }
  }

  record429Backoff(retryAfterSeconds) {
    const now = Date.now();
    const blockedUntil = now + (retryAfterSeconds * 1000);
    // Fill the window with fake timestamps expiring at blockedUntil
    const fakeTimestamp = blockedUntil - this.windowMs;
    this.timestamps = Array(this.maxRequests).fill(fakeTimestamp);
    logger.info(`Recorded 429 backoff of ${retryAfterSeconds}s. Next request allowed in ${retryAfterSeconds}s.`);
  }
}

const limiter = new RateLimiter(config.RATE_LIMIT_MAX_REQUESTS, config.RATE_LIMIT_WINDOW_SECONDS);

/**
 * Sends a queued DM job to PseudoGram API
 */
async function sendDM(job) {
  // 1. Check if comment was deleted before sending
  const isDeleted = await DeletedComment.exists({ _id: job.commentId });
  if (isDeleted) {
    logger.info(`Aborting DM send for job ${job._id}: Comment ${job.commentId} was deleted.`);
    job.status = 'cancelled';
    job.errorMessage = 'Comment deleted before send.';
    job.updatedAt = new Date();
    await job.save();
    return true;
  }

  // 2. Wait if rate limit reached
  await limiter.waitIfNeeded();

  // 3. Prepare request
  // Idempotency key is stable across retries of the same send generation.
  // If the platform accepted the DM but the response was lost (network error),
  // the retry returns the original dm_id instead of sending a second DM.
  const sendKey = `${job.idempotencyKey}_gen${job.sendGeneration}`;
  const url = `${config.PSEUDOGRAM_BASE_URL}/v1/dm/send`;
  const headers = {
    'X-API-Key': config.API_KEY,
    'Idempotency-Key': sendKey,
    'Content-Type': 'application/json'
  };
  const payload = {
    recipient_user_id: job.userId,
    message: job.dmMessage,
    comment_id: job.commentId
  };

  logger.info(`Sending DM for job ${job._id} to user ${job.userId}. Attempt ${job.retryCount + 1}/${MAX_RETRIES}...`);

  try {
    const response = await axios.post(url, payload, { headers, httpsAgent, validateStatus: () => true });

    if (response.status === 200 || response.status === 202) {
      // Success / Accepted
      const dmId = response.data.dm_id;
      logger.info(`DM send accepted for job ${job._id} (status ${response.status}). DM ID: ${dmId}`);
      
      job.status = 'sent_pending_verification';
      job.dmId = dmId;
      job.updatedAt = new Date();
      await job.save();
      return true;
    } 
    
    if (response.status === 429) {
      logger.warn(`Rate limited by PseudoGram API:`, response.data);
      const retryAfter = parseFloat(response.headers['retry-after'] || '10');
      limiter.record429Backoff(retryAfter);

      // Reschedule
      job.nextAttemptAt = new Date(Date.now() + (retryAfter + 1) * 1000);
      job.updatedAt = new Date();
      await job.save();
      return false; // Break current processing loop to sleep
    } 
    
    if (response.status === 400) {
      const detail = response.data.detail || 'Invalid request';
      logger.error(`PseudoGram API returned 400 Bad Request for job ${job._id}: ${detail}`);
      job.status = 'failed';
      job.errorMessage = `Bad Request (400): ${detail}`;
      job.updatedAt = new Date();
      await job.save();
      return true;
    } 
    
    // Server Error 500 or other codes
    logger.warn(`PseudoGram API returned unexpected status code ${response.status} for job ${job._id}`);
    await handleTransientFailure(job);
    return true;

  } catch (error) {
    logger.error(`Network error sending DM for job ${job._id}:`, error.message);
    await handleTransientFailure(job);
    return true;
  }
}

/**
 * Handles backoff reschedule on transient failures
 */
async function handleTransientFailure(job, newSendGeneration = false) {
  if (job.retryCount >= MAX_RETRIES) {
    logger.error(`Job ${job._id} failed after maximum retries (${MAX_RETRIES}). Giving up.`);
    job.status = 'failed';
    job.errorMessage = `Failed after ${MAX_RETRIES} attempts.`;
  } else {
    job.retryCount += 1;
    // Only rotate the idempotency key when the platform confirmed the previous
    // send attempt itself failed (e.g. DM status check returned 'failed'). A
    // fresh key forces a genuinely new send. For response-loss / 500 / 429 cases
    // the key stays stable so the platform can dedupe.
    if (newSendGeneration) {
      job.sendGeneration += 1;
      logger.warn(`Rotating idempotency key for job ${job._id} (gen ${job.sendGeneration}) after confirmed platform failure.`);
    }
    const backoffSeconds = Math.pow(BACKOFF_BASE, job.retryCount);
    logger.info(`Rescheduling job ${job._id} in ${backoffSeconds}s (attempt ${job.retryCount} failed)`);
    job.status = 'queued';
    job.nextAttemptAt = new Date(Date.now() + backoffSeconds * 1000);
  }
  job.updatedAt = new Date();
  await job.save();
}

/**
 * Checks platform delivery status of pending DMs
 */
async function verifyDMStatuses() {
  const pendingJobs = await DMJob.find({ status: 'sent_pending_verification' })
    .sort({ updatedAt: 1 })
    .limit(20);

  if (pendingJobs.length === 0) return;

  const headers = { 'X-API-Key': config.API_KEY };

  for (const job of pendingJobs) {
    // Check comment deletion during verification
    const isDeleted = await DeletedComment.exists({ _id: job.commentId });
    if (isDeleted) {
      logger.info(`Cancelling pending verification job ${job._id}: Comment ${job.commentId} was deleted.`);
      job.status = 'cancelled';
      job.errorMessage = 'Comment deleted during verification.';
      job.updatedAt = new Date();
      await job.save();
      continue;
    }

    if (!job.dmId) {
      logger.error(`Job ${job._id} is in status sent_pending_verification but lacks dmId.`);
      job.status = 'queued';
      job.nextAttemptAt = new Date(Date.now() + 5000);
      job.updatedAt = new Date();
      await job.save();
      continue;
    }

    try {
      const url = `${config.PSEUDOGRAM_BASE_URL}/v1/dm/${job.dmId}`;
      const response = await axios.get(url, { headers, httpsAgent, validateStatus: () => true });

      if (response.status === 200) {
        const status = response.data.status;
        if (status === 'delivered') {
          logger.info(`DM ${job.dmId} successfully delivered for job ${job._id}`);
          job.status = 'delivered';
          job.updatedAt = new Date();
          await job.save();
        } else if (status === 'failed') {
          logger.warn(`DM ${job.dmId} failed delivery at platform layer for job ${job._id}`);
          await handleTransientFailure(job, true);
        } else {
          logger.debug(`DM ${job.dmId} still queued on platform for job ${job._id}`);
        }
      } else if (response.status === 404) {
        logger.warn(`DM status returned 404 Not Found for ${job.dmId} of job ${job._id}. Re-queueing.`);
        await handleTransientFailure(job, true);
      } else {
        logger.warn(`PseudoGram API returned unexpected status ${response.status} when checking DM ${job.dmId}`);
      }
    } catch (error) {
      logger.error(`Error checking status for DM ${job.dmId} of job ${job._id}:`, error.message);
    }

    // Throttle status checks slightly
    await new Promise(resolve => setTimeout(resolve, 100));
  }
}

/**
 * Main worker loop running forever
 */
async function workerLoop() {
  logger.log('Worker loop started.');
  while (true) {
    try {
      // 1. Reconcile statuses
      await verifyDMStatuses();

      // 2. Fetch and send queued jobs
      const queuedJobs = await DMJob.find({
        status: 'queued',
        nextAttemptAt: { $lte: new Date() }
      })
      .sort({ createdAt: 1 })
      .limit(5);

      if (queuedJobs.length > 0) {
        for (const job of queuedJobs) {
          const success = await sendDM(job);
          if (!success) {
            // We hit a 429 rate limit, break loop to wait out the backoff
            break;
          }
        }
      } else {
        // No jobs, wait 1s before checking again
        await new Promise(resolve => setTimeout(resolve, 1000));
      }
    } catch (error) {
      logger.error('Unhandled error in worker loop:', error);
      await new Promise(resolve => setTimeout(resolve, 2000));
    }
  }
}

function startWorker() {
  workerLoop();
  logger.log('Background worker initialized.');
}

module.exports = {
  startWorker
};
