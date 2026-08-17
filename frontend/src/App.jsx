import React, { useState, useEffect, useCallback, useRef } from 'react';
import './App.css';

// We use relative URLs in production because Express serves the static build.
// In development, Vite proxies these to the backend (see vite.config.js).
const API_BASE = '';

const StatIcon = {
  sent: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M22 2L11 13" /><path d="M22 2l-7 20-4-9-9-4 20-7z" />
    </svg>
  ),
  queued: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="10" /><path d="M12 6v6l4 2" />
    </svg>
  ),
  blocked: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" /><path d="m9 12 2 2 4-4" />
    </svg>
  ),
  failed: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="10" /><path d="M12 8v4" /><path d="M12 16h.01" />
    </svg>
  ),
};

function StatCard({ label, value, sub, tone, icon }) {
  return (
    <div className={`stat-card tone-${tone}`}>
      <div className="stat-icon">{StatIcon[icon]}</div>
      <div className="stat-body">
        <div className="stat-label">{label}</div>
        <div className="stat-value">{value}</div>
        <div className="stat-sub">{sub}</div>
      </div>
    </div>
  );
}

function ActionBadge({ action }) {
  const toneMap = {
    queued: 'queued',
    duplicate_blocked: 'blocked',
    no_match: 'dim',
    cancelled_before_send: 'dim',
    deleted_before_send: 'dim',
    deleted_after_send: 'failed',
    delivered: 'ok',
    sent_pending_verification: 'pending',
    failed: 'failed',
    cancelled: 'dim',
  };
  const tone = toneMap[action] || 'dim';
  return <span className={`badge badge-${tone}`}>{action.replace(/_/g, ' ')}</span>;
}

function fmtTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function App() {
  const [stats, setStats] = useState({ sent: 0, failed: 0, queued: 0, duplicates_blocked: 0 });
  const [rules, setRules] = useState([]);
  const [activity, setActivity] = useState({ logs: [], jobs: [] });
  const [health, setHealth] = useState({ ok: false, db: 'unknown' });

  const [keyword, setKeyword] = useState('');
  const [dmMessage, setDmMessage] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [activeTab, setActiveTab] = useState('events');

  const [simCount, setSimCount] = useState(100);
  const [simDuration, setSimDuration] = useState(10);
  const [simWebhook, setSimWebhook] = useState('');
  const [simState, setSimState] = useState('idle'); // idle | running | error
  const [simError, setSimError] = useState('');
  const [runId, setRunId] = useState(null);
  const [truth, setTruth] = useState(null);
  const [truthLoading, setTruthLoading] = useState(false);
  const truthTimer = useRef(null);

  const fetchData = useCallback(async () => {
    try {
      const [statsRes, rulesRes, activityRes, healthRes] = await Promise.allSettled([
        fetch(`${API_BASE}/stats`),
        fetch(`${API_BASE}/api/rules`),
        fetch(`${API_BASE}/api/activity`),
        fetch(`${API_BASE}/api/health`),
      ]);
      if (statsRes.status === 'fulfilled' && statsRes.value.ok) setStats(await statsRes.value.json());
      if (rulesRes.status === 'fulfilled' && rulesRes.value.ok) setRules(await rulesRes.value.json());
      if (activityRes.status === 'fulfilled' && activityRes.value.ok) setActivity(await activityRes.value.json());
      if (healthRes.status === 'fulfilled' && healthRes.value.ok) setHealth(await healthRes.value.json());
    } catch (err) {
      console.error('Error fetching dashboard data:', err);
    }
  }, []);

  useEffect(() => {
    fetchData();
    const timer = setInterval(fetchData, 2000);
    return () => clearInterval(timer);
  }, [fetchData]);

  // Default webhook URL for simulations (the URL this dashboard is served from)
  useEffect(() => {
    if (!simWebhook) {
      setSimWebhook(`${window.location.origin}/webhook`);
    }
  }, [simWebhook]);

  const handleCreateRule = async (e) => {
    e.preventDefault();
    if (!keyword.trim() || !dmMessage.trim()) return;
    setIsSubmitting(true);
    try {
      const response = await fetch(`${API_BASE}/rules`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ keyword: keyword.trim(), dm_message: dmMessage.trim() }),
      });
      if (response.ok) {
        setKeyword('');
        setDmMessage('');
        fetchData();
      } else {
        alert('Failed to create rule.');
      }
    } catch (err) {
      console.error('Error creating rule:', err);
      alert('Failed to create rule.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeleteRule = async (ruleId) => {
    if (!window.confirm('Delete this rule? Existing DM jobs are unaffected.')) return;
    try {
      const response = await fetch(`${API_BASE}/api/rules/${ruleId}`, { method: 'DELETE' });
      if (response.ok) fetchData();
      else alert('Failed to delete rule.');
    } catch (err) {
      console.error('Error deleting rule:', err);
    }
  };

  const handleStartSimulation = async () => {
    setSimState('running');
    setSimError('');
    setRunId(null);
    setTruth(null);
    try {
      const response = await fetch(`${API_BASE}/api/simulate/start`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          webhook_url: simWebhook.trim() || `${window.location.origin}/webhook`,
          count: parseInt(simCount, 10) || 100,
          duration_seconds: parseInt(simDuration, 10) || 10,
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || `Simulation failed (${response.status})`);
      }
      setRunId(data.run_id || data.runId || null);
      // Auto-fetch truth once the run has had time to complete
      const delayMs = (parseInt(simDuration, 10) || 10) * 1000 + 8000;
      if (truthTimer.current) clearTimeout(truthTimer.current);
      truthTimer.current = setTimeout(() => fetchTruth(data.run_id || data.runId), delayMs);
    } catch (err) {
      console.error('Error starting simulation:', err);
      setSimState('error');
      setSimError(err.message || 'Failed to start simulation.');
    }
  };

  const fetchTruth = async (id) => {
    const run = id || runId;
    if (!run) return;
    setTruthLoading(true);
    try {
      const response = await fetch(`${API_BASE}/api/simulate/${run}/truth`);
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Failed to fetch truth');
      setTruth(data);
    } catch (err) {
      console.error('Error fetching truth:', err);
      setTruth(err.message);
    } finally {
      setTruthLoading(false);
    }
  };

  const summarizeTruth = (t) => {
    if (!t) return null;
    const keys = Object.keys(t);
    const has = (k) => keys.some((key) => key.toLowerCase().includes(k.toLowerCase()));
    const val = (k) => {
      const found = keys.find((key) => key.toLowerCase().includes(k.toLowerCase()));
      return found ? t[found] : undefined;
    };
    const arrs = keys.filter((k) => Array.isArray(t[k]));
    const totalEvents = val('event') && typeof val('event') === 'number'
      ? val('event')
      : Array.isArray(val('events'))
        ? val('events').length
        : null;
    return { has, val, arrs, totalEvents };
  };

  const truthSummary = summarizeTruth(truth);
  const truthIsObject = truth && typeof truth === 'object';
  const truthArrays = truthIsObject ? Object.keys(truth).filter((k) => Array.isArray(truth[k])) : [];

  const renderRuleForm = () => (
    <form onSubmit={handleCreateRule}>
      <div className="form-group">
        <label htmlFor="keyword">Trigger keyword</label>
        <input
          type="text"
          id="keyword"
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
          placeholder="e.g. PRICE, DISCOUNT, RATE"
          required
        />
        <div className="field-hint">Case-insensitive, matched anywhere in the comment.</div>
      </div>
      <div className="form-group">
        <label htmlFor="message">DM message</label>
        <textarea
          id="message"
          value={dmMessage}
          onChange={(e) => setDmMessage(e.target.value)}
          placeholder="Here's the price list: ..."
          rows="4"
          required
        />
      </div>
      <button type="submit" className="btn-primary" disabled={isSubmitting}>
        {isSubmitting ? 'Creating rule…' : 'Create rule'}
      </button>
    </form>
  );

  const renderRulesList = () =>
    rules.length === 0 ? (
      <div className="empty-state">
        No rules yet. Create one to start auto-replying when someone comments a keyword.
      </div>
    ) : (
      <div className="rules-list">
        {rules.map((rule) => (
          <div key={rule.rule_id} className="rule-item">
            <div className="rule-info">
              <div className="rule-keyword-row">
                <span className="rule-keyword">{rule.keyword}</span>
                <span className="rule-id">{rule.rule_id}</span>
              </div>
              <p className="rule-message">{rule.dm_message}</p>
            </div>
            <button onClick={() => handleDeleteRule(rule.rule_id)} className="btn-delete" aria-label="Delete rule">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M3 6h18" /><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
                <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
              </svg>
            </button>
          </div>
        ))}
      </div>
    );

  const renderSimulation = () => (
    <div className="sim-panel">
      <div className="form-group">
        <label htmlFor="sim-count">Events to fire</label>
        <input
          type="number"
          id="sim-count"
          min="1"
          max="1000"
          value={simCount}
          onChange={(e) => setSimCount(e.target.value)}
        />
      </div>
      <div className="form-group">
        <label htmlFor="sim-duration">Duration (seconds)</label>
        <input
          type="number"
          id="sim-duration"
          min="1"
          max="60"
          value={simDuration}
          onChange={(e) => setSimDuration(e.target.value)}
        />
      </div>
      <div className="form-group">
        <label htmlFor="sim-webhook">Webhook URL</label>
        <input
          type="text"
          id="sim-webhook"
          value={simWebhook}
          onChange={(e) => setSimWebhook(e.target.value)}
          placeholder="https://your-app.example.com/webhook"
        />
      </div>
      <button
        type="button"
        className="btn-primary btn-sim"
        onClick={handleStartSimulation}
        disabled={simState === 'running'}
      >
        {simState === 'running' ? 'Starting run…' : 'Start load test'}
      </button>

      {simError && <div className="sim-error">{simError}</div>}

      {runId && (
        <div className="sim-run">
          <div className="sim-run-id">
            <span>Run ID</span>
            <code>{runId}</code>
          </div>
          <button type="button" className="btn-ghost" onClick={() => fetchTruth()} disabled={truthLoading}>
            {truthLoading ? 'Fetching…' : 'Fetch ground truth'}
          </button>
        </div>
      )}

      {truthSummary && (
        <div className="sim-truth">
          <div className="sim-truth-title">Ground truth</div>
          {truthSummary.totalEvents != null && (
            <div className="sim-truth-stat">
              <span>Total events</span>
              <b>{truthSummary.totalEvents}</b>
            </div>
          )}
          {truthArrays.map((k) => (
            <div className="sim-truth-stat" key={k}>
              <span>{k}</span>
              <b>{truth[k].length}</b>
            </div>
          ))}
          {truthIsObject && (
            <pre className="sim-truth-raw">{JSON.stringify(truth, null, 2)}</pre>
          )}
          {typeof truth === 'string' && <div className="sim-truth-raw">{truth}</div>}
        </div>
      )}
    </div>
  );

  const renderLogs = () =>
    activity.logs.length === 0 ? (
      <div className="empty-state">
        No webhook events yet. Fire a load test above or wait for real comments.
      </div>
    ) : (
      activity.logs.map((log) => (
        <div key={log._id} className="feed-item">
          <div className="feed-head">
            <span className="feed-title">{log.eventId}</span>
            <ActionBadge action={log.action} />
          </div>
          <div className="feed-detail">
            {log.commentId && <span className="chip chip-comment">{log.commentId}</span>}
            {log.userId && <span className="chip chip-user">{log.userId}</span>}
            {log.ruleId && <span className="chip chip-rule">{log.ruleId}</span>}
          </div>
          <div className="feed-time">{fmtTime(log.createdAt)}</div>
        </div>
      ))
    );

  const renderJobs = () =>
    activity.jobs.length === 0 ? (
      <div className="empty-state">No DM jobs yet. They appear here once comments match a rule.</div>
    ) : (
      activity.jobs.map((job) => (
        <div key={job.idempotencyKey} className="feed-item">
          <div className="feed-head">
            <span className="feed-title">{job.commentId}</span>
            <ActionBadge action={job.status} />
          </div>
          <div className="feed-detail">
            {job.userId && <span className="chip chip-user">{job.userId}</span>}
            {job.dmId && <span className="chip chip-dm">{job.dmId}</span>}
            <span className="chip chip-attempt">attempt {job.retryCount + 1}</span>
          </div>
          {job.errorMessage && <div className="feed-error">{job.errorMessage}</div>}
          <div className="feed-time">{fmtTime(job.updatedAt)}</div>
        </div>
      ))
    );

  return (
    <div className="app">
      <header className="app-header">
        <div className="brand">
          <div className="brand-mark">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M22 2L11 13" /><path d="M22 2l-7 20-4-9-9-4 20-7z" />
            </svg>
          </div>
          <div className="brand-text">
            <h1>LinkPlease</h1>
            <p>Instagram comment-to-DM automation</p>
          </div>
        </div>
        <div className="header-right">
          <div className={`status-badge ${health.ok ? 'online' : 'offline'}`}>
            <span className="status-dot" />
            <span>{health.ok ? 'Live' : 'Starting…'}</span>
            {health.ok && <span className="status-sep">·</span>}
            {health.ok && <span className="status-db">Mongo {health.db}</span>}
          </div>
        </div>
      </header>

      <section className="stats-grid">
        <StatCard label="Delivered" value={stats.sent} sub="Confirmed by platform" tone="green" icon="sent" />
        <StatCard label="Queued" value={stats.queued} sub="Waiting to send or verify" tone="blue" icon="queued" />
        <StatCard label="Deduplicated" value={stats.duplicates_blocked} sub="Blocked duplicate DMs" tone="amber" icon="blocked" />
        <StatCard label="Failed" value={stats.failed} sub="Gave up after retries" tone="red" icon="failed" />
      </section>

      <main className="dashboard-grid">
        <div className="column-left">
          <section className="card">
            <div className="card-head">
              <h2>Automation rules</h2>
              <span className="card-chip">{rules.length} active</span>
            </div>
            <div className="card-sub">When a comment contains a keyword, DM the commenter your message.</div>
            {renderRuleForm()}
            <div className="rules-divider" />
            {renderRulesList()}
          </section>

          <section className="card">
            <div className="card-head">
              <h2>Load test</h2>
              <span className="card-chip">PseudoGram simulate</span>
            </div>
            <div className="card-sub">Fire synthetic comment events at your webhook and check your work against ground truth.</div>
            {renderSimulation()}
          </section>
        </div>

        <section className="card card-feed">
          <div className="card-head">
            <h2>Live activity</h2>
            <div className="tabs">
              <button
                className={`tab-btn ${activeTab === 'events' ? 'active' : ''}`}
                onClick={() => setActiveTab('events')}
              >
                Events
              </button>
              <button
                className={`tab-btn ${activeTab === 'jobs' ? 'active' : ''}`}
                onClick={() => setActiveTab('jobs')}
              >
                DM queue
              </button>
            </div>
          </div>
          <div className="feed-list">
            {activeTab === 'events' ? renderLogs() : renderJobs()}
          </div>
        </section>
      </main>

      <footer className="app-footer">
        <span>LinkPlease · mock Instagram automation</span>
        <span className="footer-muted">Signatures verified · idempotent sends · delivery reconciled</span>
      </footer>
    </div>
  );
}

export default App;
