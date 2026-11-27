import { useState, useEffect, useCallback } from 'react';
import { UpdateIcon, CheckCircledIcon, CrossCircledIcon, ClockIcon } from '@radix-ui/react-icons';
import { apiFetch } from '../api';

interface CollectorStatus {
  name: string;
  enabled: boolean;
  note: string;
}

interface ScheduledJob {
  id: string;
  name: string;
  next_run_time: string | null;
}

interface SystemStatus {
  database: 'ok' | 'error';
  ai: { configured: boolean; model: string };
  telegram: {
    configured: boolean;
    ready: boolean;
    chat_configured: boolean;
    webhook_secret: boolean;
  };
  collectors: CollectorStatus[];
  scheduler: {
    running: boolean;
    jobs: ScheduledJob[];
  };
  security: { api_key_enabled: boolean };
}

function StatusBadge({ ok, labelOk = 'Active', labelBad = 'Not configured' }: { ok: boolean; labelOk?: string; labelBad?: string }) {
  return (
    <span className={`badge ${ok ? 'badge-success' : 'badge-inactive'}`} style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
      {ok ? <CheckCircledIcon width={12} height={12} /> : <CrossCircledIcon width={12} height={12} />}
      {ok ? labelOk : labelBad}
    </span>
  );
}

export default function Settings() {
  const [status, setStatus] = useState<SystemStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchStatus = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch('/api/v1/system/status');
      if (!res.ok) throw new Error(`Failed to fetch system status (${res.status})`);
      const data: SystemStatus = await res.json();
      setStatus(data);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load system status');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchStatus();
  }, [fetchStatus]);

  return (
    <div>
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '2rem' }}>
        <div>
          <h1>Settings &amp; System Status</h1>
          <p>Live status of integrations, data sources, and scheduled jobs.</p>
        </div>
        <button className="btn btn-secondary" onClick={fetchStatus} disabled={loading}>
          <UpdateIcon width={14} height={14} /> Refresh
        </button>
      </header>

      {error && (
        <div className="alert-banner alert-error" style={{ marginBottom: '1.5rem' }}>
          {error}
        </div>
      )}

      {status && (
        <div style={{ display: 'grid', gap: '20px' }}>
          <div className="flat-panel">
            <h2 style={{ fontSize: '1rem', marginBottom: '1rem' }}>Core Services</h2>
            <div className="status-grid">
              <div className="status-row">
                <div>
                  <strong>PostgreSQL Database</strong>
                  <p className="status-note">Primary data store</p>
                </div>
                <StatusBadge ok={status.database === 'ok'} labelOk="Connected" labelBad="Error" />
              </div>

              <div className="status-row">
                <div>
                  <strong>AI Analyzer</strong>
                  <p className="status-note">Model: {status.ai.model}</p>
                </div>
                <StatusBadge ok={status.ai.configured} labelOk="Configured" />
              </div>

              <div className="status-row">
                <div>
                  <strong>Telegram Bot</strong>
                  <p className="status-note">
                    Chat ID: {status.telegram.chat_configured ? 'set' : 'missing'} · Webhook secret: {status.telegram.webhook_secret ? 'enabled' : 'off'}
                  </p>
                </div>
                <StatusBadge
                  ok={status.telegram.ready}
                  labelOk="Ready"
                  labelBad={status.telegram.configured ? 'Not initialized' : 'Not configured'}
                />
              </div>

              <div className="status-row">
                <div>
                  <strong>API Key Protection</strong>
                  <p className="status-note">Optional X-API-Key header guard</p>
                </div>
                <StatusBadge ok={status.security.api_key_enabled} labelOk="Enabled" labelBad="Disabled (open)" />
              </div>
            </div>
          </div>

          <div className="flat-panel">
            <h2 style={{ fontSize: '1rem', marginBottom: '1rem' }}>Data Collectors</h2>
            <div className="status-grid">
              {status.collectors.map((c) => (
                <div key={c.name} className="status-row">
                  <div>
                    <strong style={{ textTransform: 'capitalize' }}>{c.name}</strong>
                    {c.note && <p className="status-note">{c.note}</p>}
                  </div>
                  <StatusBadge ok={c.enabled} labelOk="Enabled" labelBad="Disabled" />
                </div>
              ))}
            </div>
          </div>

          <div className="flat-panel">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
              <h2 style={{ fontSize: '1rem', margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
                <ClockIcon width={16} height={16} /> Scheduler
              </h2>
              <StatusBadge ok={status.scheduler.running} labelOk="Running" labelBad="Stopped" />
            </div>
            {status.scheduler.jobs.length === 0 ? (
              <p style={{ margin: 0, fontSize: '0.9rem' }}>No scheduled jobs registered.</p>
            ) : (
              <div className="status-grid">
                {status.scheduler.jobs.map((job) => (
                  <div key={job.id} className="status-row">
                    <div>
                      <strong>{job.name}</strong>
                      <p className="status-note">ID: {job.id}</p>
                    </div>
                    <span style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                      {job.next_run_time ? `Next: ${new Date(job.next_run_time).toLocaleString()}` : 'Not scheduled'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
