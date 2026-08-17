const express = require('express');
const cors = require('cors');
const path = require('path');
const crypto = require('crypto');
const mongoose = require('mongoose');
const axios = require('axios');
const https = require('https');
const config = require('./config');
const { Rule, WebhookEvent, WebhookProcessingLog, DeletedComment, DMJob } = require('./db');
const { startWorker } = require('./worker');

const logger = console;
const app = express();

const httpsAgent = new https.Agent({ rejectUnauthorized: false });

// Middleware to capture raw body for HMAC signature verification
app.use(express.json({
  verify: (req, res, buf) => {
    req.rawBody = buf;
  }
}));

app.use(cors());

// Verify Signature function
function verifySignature(req) {
  const signatureHeader = req.headers['x-pseudogram-signature'];
  if (!signatureHeader || !signatureHeader.startsWith('sha256=')) {
    logger.warn('Missing or invalid signature header prefix');
    return false;
  }

  const expected = signatureHeader.split('=')[1];
  
  // Use plain email as the secret (as reverse-engineered in the Python prototype)
  const hmac = crypto.createHmac('sha256', config.WEBHOOK_SECRET);
  hmac.update(req.rawBody);
  const computed = hmac.digest('hex');

  try {
    return crypto.timingSafeEqual(Buffer.from(computed), Buffer.from(expected));
  } catch (e) {
    logger.error('Signature buffers size mismatch:', e.message);
    return false;
  }
}

// Serve React static assets in production
app.use(express.static(path.join(__dirname, 'public')));

// --- API Contract Routes ---

// Create Rule
app.post('/rules', async (req, res) => {
  const { keyword, dm_message } = req.body;
  if (!keyword || !dm_message) {
    return res.status(400).json({ error: 'Missing keyword or dm_message' });
  }

  const ruleId = `rule_${crypto.randomBytes(6).toString('hex')}`;
  try {
    const newRule = new Rule({
      _id: ruleId,
      keyword,
      dmMessage: dm_message
    });
    await newRule.save();
    
    logger.log(`Rule created: ${ruleId} for keyword '${keyword}'`);
    return res.status(201).json({
      rule_id: ruleId,
      keyword,
      dm_message
    });
  } catch (error) {
    logger.error('Error creating rule:', error.message);
    return res.status(500).json({ error: 'Internal server error' });
  }
});

// Stats endpoint
app.get('/stats', async (req, res) => {
  try {
    const sent = await DMJob.countDocuments({ status: 'delivered' });
    const failed = await DMJob.countDocuments({ status: 'failed' });
    const queued = await DMJob.countDocuments({ status: { $in: ['queued', 'sent_pending_verification'] } });
    const duplicates_blocked = await WebhookProcessingLog.countDocuments({ action: 'duplicate_blocked' });

    return res.json({
      sent,
      failed,
      queued,
      duplicates_blocked
    });
  } catch (error) {
    logger.error('Error fetching stats:', error.message);
    return res.status(500).json({ error: 'Internal server error' });
  }
});

// Webhook endpoint
app.post('/webhook', async (req, res) => {
  // 1. Verify signature
  if (!verifySignature(req)) {
    logger.warn('Signature verification failed');
    return res.status(401).send('Invalid signature');
  }

  const { event_id, event_type, sent_at, data } = req.body || {};
  if (!event_id || !event_type) {
    return res.status(400).send('Missing event_id or event_type');
  }

  try {
    // 2. Webhook Deduplication.
    // WebhookEvent uses event_id as its unique _id. The insert below is the
    // atomic guard: a concurrent redelivery of the same event_id can pass the
    // `exists` check, but only one insert will succeed. The loser gets a 200.
    const alreadyProcessed = await WebhookEvent.exists({ _id: event_id });
    if (alreadyProcessed) {
      logger.info(`Webhook ${event_id} already processed. Ignoring.`);
      return res.status(200).send('OK');
    }

    const commentId = data && data.comment_id;

    if (event_type === 'comment.created') {
      const { post_id, text, created_at, from } = data || {};
      const userId = from && from.user_id;
      const username = from && from.username;

      const eventRecord = new WebhookEvent({
        _id: event_id,
        eventType: event_type,
        commentId,
        postId: post_id,
        text,
        userId,
        username,
        sentAt: sent_at
      });
      try {
        await eventRecord.save();
      } catch (err) {
        if (err.code === 11000) {
          // Concurrent delivery of the same event_id slipped past `exists`.
          // The other request is already processing it; nothing to do here.
          return res.status(200).send('OK');
        }
        throw err;
      }

      // Retrieve rules to match comment text
      const rules = await Rule.find();
      let matched = false;

      for (const rule of rules) {
        // Case-insensitive match anywhere in the text
        if (text && text.toLowerCase().includes(rule.keyword.toLowerCase())) {
          matched = true;

          // Check if comment was already deleted (out of order webhook handling)
          const isDeleted = await DeletedComment.exists({ _id: commentId });
          if (isDeleted) {
            logger.info(`Comment ${commentId} was already deleted before created event arrived. Blocking DM.`);
            await WebhookProcessingLog.create({
              eventId: event_id,
              commentId,
              userId,
              ruleId: rule._id,
              action: 'deleted_before_send'
            });
            continue;
          }

          // Queue the DM job.
          // Enforces compound index UNIQUE(userId, ruleId) to block duplicate sends atomically.
          try {
            const job = new DMJob({
              userId,
              ruleId: rule._id,
              commentId,
              dmMessage: rule.dmMessage,
              idempotencyKey: `linkplease_${userId}_${rule._id}_base`
            });
            await job.save();

            await WebhookProcessingLog.create({
              eventId: event_id,
              commentId,
              userId,
              ruleId: rule._id,
              action: 'queued'
            });

            logger.log(`Comment ${commentId} matched rule ${rule._id}. Outcome: queued`);
          } catch (err) {
            // Check if mongoose unique validation failed (code 11000)
            if (err.code === 11000) {
              logger.info(`Duplicate DM blocked: User ${userId} already has a job for rule ${rule._id}`);
              await WebhookProcessingLog.create({
                eventId: event_id,
                commentId,
                userId,
                ruleId: rule._id,
                action: 'duplicate_blocked'
              });
            } else {
              throw err;
            }
          }
        }
      }

      if (!matched) {
        await WebhookProcessingLog.create({
          eventId: event_id,
          commentId,
          userId,
          action: 'no_match'
        });
      }

    } else if (event_type === 'comment.deleted') {
      // Save WebhookEvent
      const eventRecord = new WebhookEvent({
        _id: event_id,
        eventType: event_type,
        commentId,
        sentAt: sent_at
      });
      try {
        await eventRecord.save();
      } catch (err) {
        if (err.code === 11000) {
          return res.status(200).send('OK');
        }
        throw err;
      }

      // Record comment deletion to handle out-of-order created webhooks
      await DeletedComment.updateOne(
        { _id: commentId },
        { $setOnInsert: { _id: commentId } },
        { upsert: true }
      );

      // Cancel pending DM job if it hasn't been sent yet
      const cancelResult = await DMJob.updateOne(
        { commentId, status: 'queued' },
        { status: 'cancelled', errorMessage: 'Comment deleted.' }
      );

      const cancelled = cancelResult.modifiedCount > 0;
      const action = cancelled ? 'cancelled_before_send' : 'deleted_after_send';
      await WebhookProcessingLog.create({
        eventId: event_id,
        commentId,
        action
      });
      logger.info(`Processed comment.deleted for comment ${commentId}. Action: ${action}`);

    } else {
      logger.warn(`Unknown event type: ${event_type}`);
      await WebhookProcessingLog.create({
        eventId: event_id,
        commentId,
        action: `ignored_unknown_type_${event_type}`
      });
    }

    return res.status(200).send('OK');
  } catch (error) {
    // Genuine internal failure (e.g. MongoDB unreachable). Return 500 so the
    // delivery mechanism can retry. Returning 200 here would silently drop the
    // event and the DM would be lost forever.
    logger.error('Error processing webhook:', error);
    return res.status(500).send('Internal error');
  }
});

// --- Dashboard Extra Routes ---

// Health check for the dashboard status badge
app.get('/api/health', (req, res) => {
  const dbStates = ['disconnected', 'connected', 'connecting', 'disconnecting'];
  res.json({
    ok: true,
    db: dbStates[mongoose.connection.readyState] || 'unknown',
    ts: Date.now()
  });
});

// Proxy to PseudoGram simulation start (lets the dashboard trigger load tests)
app.post('/api/simulate/start', async (req, res) => {
  try {
    const { webhook_url, count, duration_seconds } = req.body || {};
    const host = req.get('host') || 'localhost:8000';
    const proto = req.get('x-forwarded-proto') || (host.startsWith('localhost') ? 'http' : 'https');
    const payload = {
      webhook_url: webhook_url || `${proto}://${host}/webhook`,
      count: Math.min(Math.max(parseInt(count, 10) || 100, 1), 1000),
      duration_seconds: Math.min(Math.max(parseInt(duration_seconds, 10) || 10, 1), 60)
    };
    const response = await axios.post(`${config.PSEUDOGRAM_BASE_URL}/v1/simulate/start`, payload, {
      headers: { 'X-API-Key': config.API_KEY, 'Content-Type': 'application/json' },
      httpsAgent,
      validateStatus: () => true,
      timeout: 30000
    });
    return res.status(response.status).json(response.data);
  } catch (error) {
    logger.error('Simulation start error:', error.message);
    return res.status(500).json({ error: 'Failed to start simulation' });
  }
});

// Proxy to PseudoGram simulation truth (for verifying our own work)
app.get('/api/simulate/:runId/truth', async (req, res) => {
  try {
    const response = await axios.get(`${config.PSEUDOGRAM_BASE_URL}/v1/simulate/${req.params.runId}/truth`, {
      headers: { 'X-API-Key': config.API_KEY },
      httpsAgent,
      validateStatus: () => true,
      timeout: 30000
    });
    return res.status(response.status).json(response.data);
  } catch (error) {
    logger.error('Simulation truth error:', error.message);
    return res.status(500).json({ error: 'Failed to fetch simulation truth' });
  }
});

// Get active rules list
app.get('/api/rules', async (req, res) => {
  try {
    const rules = await Rule.find().sort({ createdAt: -1 });
    return res.json(rules.map(r => ({
      rule_id: r._id,
      keyword: r.keyword,
      dm_message: r.dmMessage,
      createdAt: r.createdAt
    })));
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
});

// Delete a rule
app.delete('/api/rules/:id', async (req, res) => {
  try {
    await Rule.findByIdAndDelete(req.params.id);
    return res.json({ success: true });
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
});

// Get recent logs and jobs activity
app.get('/api/activity', async (req, res) => {
  try {
    const logs = await WebhookProcessingLog.find().sort({ createdAt: -1 }).limit(10);
    const jobs = await DMJob.find().sort({ updatedAt: -1 }).limit(10);
    return res.json({ logs, jobs });
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
});

// Catch-all route to serve React frontend index.html
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Start Express Server and Worker
app.listen(config.PORT, () => {
  logger.log(`Express server running on port ${config.PORT}`);
  // Run background worker
  startWorker();
});
