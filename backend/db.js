const mongoose = require('mongoose');
const config = require('./config');

const logger = console;

// Connect to MongoDB
mongoose.connect(config.MONGODB_URI)
  .then(() => logger.log('Connected to MongoDB successfully.'))
  .catch((err) => logger.error('MongoDB connection error:', err));

// Rules Schema
const RuleSchema = new mongoose.Schema({
  _id: { type: String, required: true }, // Custom rule_id (e.g. rule_xxxx)
  keyword: { type: String, required: true },
  dmMessage: { type: String, required: true },
  createdAt: { type: Date, default: Date.now }
});

// Webhook Events Schema (to prevent duplicate webhook processing)
const WebhookEventSchema = new mongoose.Schema({
  _id: { type: String, required: true }, // event_id from PseudoGram
  eventType: { type: String, required: true },
  commentId: { type: String },
  postId: { type: String },
  text: { type: String },
  userId: { type: String },
  username: { type: String },
  sentAt: { type: String },
  receivedAt: { type: Date, default: Date.now }
});

// Webhook Processing Log Schema (to calculate duplicates_blocked and outcomes)
// NOTE: _id is auto-generated. Multiple rules can match a single comment, so a
// single event_id can legitimately produce several logs. Using event_id as _id
// would throw duplicate-key errors on the second match and drop work.
const WebhookProcessingLogSchema = new mongoose.Schema({
  eventId: { type: String, index: true }, // original event_id from PseudoGram
  commentId: { type: String },
  userId: { type: String },
  ruleId: { type: String },
  action: { type: String, required: true }, // 'queued', 'duplicate_blocked', 'no_match', 'deleted_before_send', 'deleted_after_send'
  createdAt: { type: Date, default: Date.now }
});

// Deleted Comments Schema (to handle out-of-order comments deleted before created)
const DeletedCommentSchema = new mongoose.Schema({
  _id: { type: String, required: true }, // commentId
  createdAt: { type: Date, default: Date.now }
});

// DM Jobs Schema
const DMJobSchema = new mongoose.Schema({
  userId: { type: String, required: true },
  ruleId: { type: String, required: true },
  commentId: { type: String, required: true },
  dmMessage: { type: String, required: true },
  dmId: { type: String, unique: true, sparse: true },
  status: { 
    type: String, 
    enum: ['queued', 'sent_pending_verification', 'delivered', 'failed', 'cancelled'], 
    default: 'queued' 
  },
  idempotencyKey: { type: String, required: true, unique: true },
  // Bumped only when the platform *confirms* a send attempt failed (DM status
  // 'failed' or 404). Until then we keep the same idempotency key across retries
  // so a lost response never produces a second DM.
  sendGeneration: { type: Number, default: 0 },
  retryCount: { type: Number, default: 0 },
  lastAttemptAt: { type: Date },
  nextAttemptAt: { type: Date, default: Date.now },
  errorMessage: { type: String },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
});

// VERY IMPORTANT: Enforce compound unique constraint on userId and ruleId
// This guarantees: "The same user never gets DMed twice for the same rule, no matter how many times they comment."
DMJobSchema.index({ userId: 1, ruleId: 1 }, { unique: true });

// Indexes for the worker loop and comment.deleted lookups under load
DMJobSchema.index({ status: 1, nextAttemptAt: 1 });
DMJobSchema.index({ commentId: 1 });

// Compile models
const Rule = mongoose.model('Rule', RuleSchema);
const WebhookEvent = mongoose.model('WebhookEvent', WebhookEventSchema);
const WebhookProcessingLog = mongoose.model('WebhookProcessingLog', WebhookProcessingLogSchema);
const DeletedComment = mongoose.model('DeletedComment', DeletedCommentSchema);
const DMJob = mongoose.model('DMJob', DMJobSchema);

module.exports = {
  Rule,
  WebhookEvent,
  WebhookProcessingLog,
  DeletedComment,
  DMJob
};
