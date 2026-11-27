import { useState, useEffect, useCallback } from 'react';
import {
  TargetIcon,
  ExclamationTriangleIcon,
  LightningBoltIcon,
  ActivityLogIcon,
  LoopIcon,
  PlayIcon,
  FileTextIcon,
} from '@radix-ui/react-icons';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from 'recharts';
import { apiFetch } from '../api';

interface ActivityItem {
  competitor: string;
  total: number;
  by_source: Record<string, number>;
}

interface LatestReport {
  id: number;
  period_start: string;
  period_end: string;
  status: string;
  created_at: string;
  executive_summary: string;
  new_launches: number;
  new_features: number;
  pricing_changes: number;
}

interface DashboardStats {
  competitors_total: number;
  competitors_active: number;
  items_last_7_days: number;
  last_collected_at: string | null;
  reports_total: number;
  latest_report: LatestReport | null;
  activity: ActivityItem[];
}

interface JobState {
  status: 'idle' | 'running' | 'completed' | 'failed';
  started_at: string | null;
  finished_at: string | null;
  error: string | null;
}

export default function Dashboard() {
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [collectJob, setCollectJob] = useState<JobState | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchStats = useCallback(async () => {
    try {
      const [statsRes, jobsRes] = await Promise.all([
        apiFetch('/api/v1/dashboard/stats'),
        apiFetch('/api/v1/jobs'),
      ]);
      if (!statsRes.ok) {
        throw new Error(`Failed to load stats (${statsRes.status})`);
      }
      const statsData: DashboardStats = await statsRes.json();
      setStats(statsData);
      if (jobsRes.ok) {
        const jobsData = await jobsRes.json();
        setCollectJob(jobsData.collect ?? null);
      }
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load dashboard data');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchStats();
  }, [fetchStats]);

  useEffect(() => {
    if (collectJob?.status !== 'running') return;
    const timer = window.setInterval(async () => {
      try {
        const res = await apiFetch('/api/v1/jobs');
        if (!res.ok) return;
        const data = await res.json();
        setCollectJob(data.collect ?? null);
        if (data.collect?.status !== 'running') {
          fetchStats();
        }
      } catch {
        // Ignore transient polling errors
      }
    }, 3000);
    return () => window.clearInterval(timer);
  }, [collectJob?.status, fetchStats]);

  const handleCollectNow = async () => {
    setError(null);
    try {
      const res = await apiFetch('/api/v1/collect', { method: 'POST' });
      if (res.status === 409) {
        setCollectJob({ status: 'running', started_at: null, finished_at: null, error: null });
        return;
      }
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.detail || `Failed to start collection (${res.status})`);
      }
      setCollectJob({ status: 'running', started_at: new Date().toISOString(), finished_at: null, error: null });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to start collection');
    }
  };

  const isCollecting = collectJob?.status === 'running';
  const latest = stats?.latest_report;
  const launchesAndFeatures = (latest?.new_launches ?? 0) + (latest?.new_features ?? 0);
  const pricingChanges = latest?.pricing_changes ?? 0;

  return (
    <div>
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '2rem', gap: '16px', flexWrap: 'wrap' }}>
        <div>
          <h1>Overview</h1>
          <p>
            Real-time competitive landscape and AI-driven insights.
            {stats?.last_collected_at && (
              <span style={{ marginLeft: '8px', color: 'var(--text-muted)', fontSize: '0.85rem' }}>
                Last collected: {new Date(stats.last_collected_at).toLocaleString()}
              </span>
            )}
          </p>
        </div>
        <button className="btn btn-primary" onClick={handleCollectNow} disabled={isCollecting}>
          {isCollecting ? <LoopIcon className="animate-spin" width={14} height={14} /> : <PlayIcon width={14} height={14} />}
          {isCollecting ? 'Collecting...' : 'Collect Data Now'}
        </button>
      </header>

      {error && (
        <div className="alert-banner alert-error" style={{ marginBottom: '1.5rem' }}>
          {error}
        </div>
      )}

      {collectJob?.status === 'failed' && collectJob.error && (
        <div className="alert-banner alert-error" style={{ marginBottom: '1.5rem' }}>
          Last collection failed: {collectJob.error}
        </div>
      )}

      <div className="dashboard-grid">
        <div className="flat-panel stat-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
            <div className="stat-info">
              <p>Active Competitors</p>
              <h3>{loading ? '—' : `${stats?.competitors_active ?? 0}`}</h3>
              {!loading && stats && (
                <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                  of {stats.competitors_total} total
                </span>
              )}
            </div>
            <TargetIcon width={20} height={20} color="var(--text-secondary)" />
          </div>
        </div>

        <div className="flat-panel stat-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
            <div className="stat-info">
              <p>Signals (7 Days)</p>
              <h3>{loading ? '—' : `${stats?.items_last_7_days ?? 0}`}</h3>
              {!loading && stats && (
                <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                  {stats.reports_total} report(s) generated
                </span>
              )}
            </div>
            <ActivityLogIcon width={20} height={20} color="var(--text-secondary)" />
          </div>
        </div>

        <div className="flat-panel stat-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
            <div className="stat-info">
              <p>Launches &amp; Features</p>
              <h3>{loading ? '—' : `${launchesAndFeatures}`}</h3>
              <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                {latest ? `Latest report #${latest.id}` : 'No reports yet'}
              </span>
            </div>
            <LightningBoltIcon width={20} height={20} color="var(--text-secondary)" />
          </div>
        </div>

        <div className="flat-panel stat-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
            <div className="stat-info">
              <p>Pricing Alerts</p>
              <h3>{loading ? '—' : `${pricingChanges}`}</h3>
              <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                {latest ? `${latest.period_start} → ${latest.period_end}` : 'Awaiting first report'}
              </span>
            </div>
            <ExclamationTriangleIcon width={20} height={20} color="var(--text-secondary)" />
          </div>
        </div>
      </div>

      {latest?.executive_summary && (
        <div className="flat-panel" style={{ marginTop: '1.5rem', padding: '20px 24px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '0.5rem' }}>
            <FileTextIcon width={16} height={16} color="var(--accent-primary)" />
            <h2 style={{ margin: 0, fontSize: '0.95rem' }}>Latest Executive Summary</h2>
          </div>
          <p style={{ margin: 0, color: 'var(--text-primary)', fontSize: '0.92rem' }}>
            {latest.executive_summary}
          </p>
        </div>
      )}

      <div className="flat-panel" style={{ marginTop: '1.5rem', padding: '24px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '1.5rem' }}>
          <ActivityLogIcon width={18} height={18} color="var(--text-primary)" />
          <h2 style={{ margin: 0, fontSize: '1rem' }}>Collected Activity (Last 7 Days)</h2>
        </div>

        {!loading && (!stats || stats.activity.length === 0) ? (
          <div style={{ textAlign: 'center', padding: '3rem 1rem', color: 'var(--text-secondary)' }}>
            <p style={{ margin: 0 }}>
              No collected activity yet. Add competitors and click &ldquo;Collect Data Now&rdquo; to begin.
            </p>
          </div>
        ) : (
          <div style={{ height: '300px', width: '100%' }}>
            <ResponsiveContainer>
              <BarChart data={stats?.activity ?? []} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border-subtle)" vertical={false} />
                <XAxis
                  dataKey="competitor"
                  stroke="var(--text-secondary)"
                  tick={{ fill: 'var(--text-secondary)', fontSize: 12 }}
                  axisLine={false}
                  tickLine={false}
                  dy={10}
                />
                <YAxis
                  allowDecimals={false}
                  stroke="var(--text-secondary)"
                  tick={{ fill: 'var(--text-secondary)', fontSize: 12 }}
                  axisLine={false}
                  tickLine={false}
                  dx={-10}
                />
                <Tooltip
                  cursor={{ fill: 'var(--bg-panel-hover)' }}
                  contentStyle={{
                    background: 'var(--bg-panel)',
                    border: '1px solid var(--border-subtle)',
                    borderRadius: '12px',
                    boxShadow: 'var(--shadow-apple)',
                    color: 'var(--text-primary)',
                  }}
                />
                <Bar dataKey="total" name="Collected items" fill="var(--accent-primary)" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>
    </div>
  );
}
