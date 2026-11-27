import { useState, useEffect, useCallback } from 'react';
import {
  DownloadIcon,
  CalendarIcon,
  ArrowRightIcon,
  LoopIcon,
  UpdateIcon,
  TrashIcon,
  FileTextIcon,
} from '@radix-ui/react-icons';
import ReactMarkdown from 'react-markdown';
import { apiFetch } from '../api';

interface CompetitorAnalysis {
  competitor_name: string;
  new_launches?: string[];
  pricing_changes?: string[];
  new_features?: string[];
  community_sentiment?: string;
  github_activity?: string;
  key_insights?: string[];
}

interface ReportContentJson {
  executive_summary?: string;
  competitors?: CompetitorAnalysis[];
}

interface Report {
  id: number;
  period_start: string;
  period_end: string;
  content_markdown: string;
  content_json: ReportContentJson;
  status: string;
}

interface JobState {
  status: 'idle' | 'running' | 'completed' | 'failed';
  error: string | null;
}

export default function Reports() {
  const [reports, setReports] = useState<Report[]>([]);
  const [reportJob, setReportJob] = useState<JobState | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [viewMode, setViewMode] = useState<'structured' | 'markdown'>('structured');
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [error, setError] = useState<string | null>(null);

  const fetchReports = useCallback(async () => {
    try {
      const [repRes, jobsRes] = await Promise.all([
        apiFetch('/api/v1/reports/'),
        apiFetch('/api/v1/jobs'),
      ]);
      if (!repRes.ok) throw new Error(`Failed to fetch reports (${repRes.status})`);
      const data: Report[] = await repRes.json();
      setReports(data);
      setSelectedIds(new Set());
      if (jobsRes.ok) {
        const jobsData = await jobsRes.json();
        setReportJob(jobsData.report ?? null);
      }
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to fetch reports');
    }
  }, []);

  useEffect(() => {
    fetchReports();
  }, [fetchReports]);

  useEffect(() => {
    if (reportJob?.status !== 'running') return;
    const timer = window.setInterval(async () => {
      try {
        const res = await apiFetch('/api/v1/jobs');
        if (!res.ok) return;
        const data = await res.json();
        setReportJob(data.report ?? null);
        if (data.report?.status !== 'running') {
          fetchReports();
        }
      } catch {
        // Ignore transient polling errors
      }
    }, 3000);
    return () => window.clearInterval(timer);
  }, [reportJob?.status, fetchReports]);

  const handleGenerate = async () => {
    setError(null);
    try {
      const res = await apiFetch('/api/v1/reports/generate', { method: 'POST' });
      if (res.status === 409) {
        setReportJob({ status: 'running', error: null });
        return;
      }
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.detail || `Failed to start generation (${res.status})`);
      }
      setReportJob({ status: 'running', error: null });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to start generation');
    }
  };

  const handleDeleteSelected = async () => {
    if (selectedIds.size === 0) return;
    if (!window.confirm(`Are you sure you want to delete ${selectedIds.size} report(s)?`)) return;

    setIsDeleting(true);
    setError(null);
    try {
      const res = await apiFetch('/api/v1/reports/', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ report_ids: Array.from(selectedIds) }),
      });
      if (!res.ok) throw new Error(`Failed to delete reports (${res.status})`);
      await fetchReports();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete reports');
    } finally {
      setIsDeleting(false);
    }
  };

  const handleDownloadMarkdown = (report: Report) => {
    const blob = new Blob([report.content_markdown || ''], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `competity-report-${report.period_start}-to-${report.period_end}.md`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handlePrintPdf = (report: Report) => {
    setExpandedId(report.id);
    window.setTimeout(() => window.print(), 100);
  };

  const toggleSelection = (id: number) => {
    const next = new Set(selectedIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelectedIds(next);
  };

  const toggleSelectAll = () => {
    if (selectedIds.size === reports.length && reports.length > 0) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(reports.map(r => r.id)));
    }
  };

  const isGenerating = reportJob?.status === 'running';

  return (
    <div>
      <header className="no-print" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '2rem' }}>
        <div>
          <h1>Reports</h1>
          <p>Weekly summaries and AI-driven insights.</p>
        </div>
        <div style={{ display: 'flex', gap: '12px' }}>
          <button className="btn btn-secondary" onClick={fetchReports} title="Refresh reports">
            <UpdateIcon width={14} height={14} /> Refresh
          </button>
          <button className="btn btn-primary" onClick={handleGenerate} disabled={isGenerating}>
            {isGenerating ? <LoopIcon className="animate-spin" width={14} height={14} /> : null}
            {isGenerating ? 'Generating...' : 'Generate'}
          </button>
        </div>
      </header>

      {error && (
        <div className="alert-banner alert-error no-print" style={{ marginBottom: '1.5rem' }}>
          {error}
        </div>
      )}

      {isGenerating && (
        <div className="alert-banner alert-info no-print" style={{ marginBottom: '1.5rem' }}>
          Report generation is running in the background. This list will refresh automatically when it completes.
        </div>
      )}

      {reportJob?.status === 'failed' && reportJob.error && (
        <div className="alert-banner alert-error no-print" style={{ marginBottom: '1.5rem' }}>
          Last report generation failed: {reportJob.error}
        </div>
      )}

      <div className="list-container">
        {reports.length > 0 && (
          <div className="no-print" style={{ display: 'flex', alignItems: 'center', padding: '16px 24px', background: 'var(--bg-panel-hover)', borderBottom: '1px solid var(--border-strong)' }}>
            <input
              type="checkbox"
              checked={selectedIds.size === reports.length && reports.length > 0}
              onChange={toggleSelectAll}
              style={{ marginRight: '16px', cursor: 'pointer', transform: 'scale(1.2)' }}
            />
            <span style={{ fontSize: '0.9rem', color: 'var(--text-secondary)', fontWeight: 500, flex: 1 }}>
              {selectedIds.size > 0 ? `${selectedIds.size} selected` : 'Select All'}
            </span>
            {selectedIds.size > 0 && (
              <button
                className="btn btn-danger"
                onClick={handleDeleteSelected}
                disabled={isDeleting}
                style={{ padding: '6px 12px', fontSize: '0.85rem' }}
              >
                <TrashIcon width={14} height={14} />
                {isDeleting ? 'Deleting...' : 'Delete Selected'}
              </button>
            )}
          </div>
        )}

        {reports.length === 0 && (
          <div style={{ textAlign: 'center', padding: '3rem 2rem', color: 'var(--text-secondary)' }}>
            <p>No reports generated yet. Click &ldquo;Generate&rdquo; to create your first report.</p>
          </div>
        )}

        {reports.map((report) => {
          const summary = report.content_json?.executive_summary || 'Report content ready.';
          const analyses = report.content_json?.competitors || [];
          const isExpanded = expandedId === report.id;
          const isSelected = selectedIds.has(report.id);

          return (
            <div
              key={report.id}
              className={isExpanded ? 'report-row expanded' : 'report-row no-print'}
              style={{
                display: 'flex',
                flexDirection: 'column',
                borderBottom: '1px solid var(--border-subtle)',
                background: isSelected ? 'rgba(0, 113, 227, 0.03)' : 'transparent',
              }}
            >
              <div className="list-item" style={{ borderBottom: 'none', background: 'transparent' }}>
                <div style={{ display: 'flex', alignItems: 'flex-start', gap: '16px' }}>
                  <input
                    className="no-print"
                    type="checkbox"
                    checked={isSelected}
                    onChange={() => toggleSelection(report.id)}
                    style={{ marginTop: '4px', cursor: 'pointer', transform: 'scale(1.2)' }}
                  />
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
                      <CalendarIcon width={14} height={14} color="var(--text-secondary)" />
                      <h3 style={{ margin: 0, fontSize: '0.95rem', color: isSelected ? 'var(--accent-primary)' : 'var(--text-primary)' }}>
                        {report.period_start} → {report.period_end}
                      </h3>
                      <span className={`badge ${report.status === 'sent' ? 'badge-active' : 'badge-inactive'}`} style={{ marginLeft: '8px' }}>
                        {report.status}
                      </span>
                    </div>
                    <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--text-muted)' }}>
                      {summary}
                    </p>
                  </div>
                </div>
                <div className="no-print" style={{ display: 'flex', gap: '8px', flexShrink: 0 }}>
                  <button className="btn btn-secondary" title="Download Markdown" onClick={() => handleDownloadMarkdown(report)}>
                    <DownloadIcon width={14} height={14} /> MD
                  </button>
                  <button className="btn btn-secondary" title="Print / Save as PDF" onClick={() => handlePrintPdf(report)}>
                    <FileTextIcon width={14} height={14} /> PDF
                  </button>
                  <button className="btn btn-secondary" title="View Full Report" onClick={() => setExpandedId(isExpanded ? null : report.id)}>
                    {isExpanded ? 'Hide' : 'View'}{' '}
                    <ArrowRightIcon
                      width={14}
                      height={14}
                      style={{ transform: isExpanded ? 'rotate(90deg)' : 'none', transition: 'transform 0.2s' }}
                    />
                  </button>
                </div>
              </div>

              {isExpanded && (
                <div style={{ padding: '0 24px 24px 52px', color: 'var(--text-primary)', fontSize: '0.9rem' }}>
                  <hr style={{ border: 'none', borderTop: '1px solid var(--border-subtle)', margin: '0 0 16px 0' }} />

                  {analyses.length > 0 && (
                    <div className="no-print" style={{ display: 'flex', gap: '8px', marginBottom: '16px' }}>
                      <button
                        className={`btn ${viewMode === 'structured' ? 'btn-primary' : 'btn-secondary'}`}
                        style={{ padding: '6px 12px', fontSize: '0.8rem' }}
                        onClick={() => setViewMode('structured')}
                      >
                        Structured
                      </button>
                      <button
                        className={`btn ${viewMode === 'markdown' ? 'btn-primary' : 'btn-secondary'}`}
                        style={{ padding: '6px 12px', fontSize: '0.8rem' }}
                        onClick={() => setViewMode('markdown')}
                      >
                        Markdown
                      </button>
                    </div>
                  )}

                  {viewMode === 'structured' && analyses.length > 0 ? (
                    <div className="report-cards">
                      {analyses.map((a, idx) => (
                        <div key={`${a.competitor_name}-${idx}`} className="report-card">
                          <h4 style={{ marginBottom: '12px', fontSize: '1rem' }}>{a.competitor_name}</h4>

                          {a.new_launches && a.new_launches.length > 0 && (
                            <div className="report-section">
                              <strong>New Launches</strong>
                              <ul>{a.new_launches.map((item, i) => <li key={i}>{item}</li>)}</ul>
                            </div>
                          )}

                          {a.pricing_changes && a.pricing_changes.length > 0 && (
                            <div className="report-section">
                              <strong>Pricing Changes</strong>
                              <ul>{a.pricing_changes.map((item, i) => <li key={i}>{item}</li>)}</ul>
                            </div>
                          )}

                          {a.new_features && a.new_features.length > 0 && (
                            <div className="report-section">
                              <strong>New Features</strong>
                              <ul>{a.new_features.map((item, i) => <li key={i}>{item}</li>)}</ul>
                            </div>
                          )}

                          {a.github_activity && (
                            <div className="report-section">
                              <strong>GitHub Activity</strong>
                              <p>{a.github_activity}</p>
                            </div>
                          )}

                          {a.community_sentiment && (
                            <div className="report-section">
                              <strong>Community Sentiment</strong>
                              <p>{a.community_sentiment}</p>
                            </div>
                          )}

                          {a.key_insights && a.key_insights.length > 0 && (
                            <div className="report-section">
                              <strong>Key Insights</strong>
                              <ul>{a.key_insights.map((item, i) => <li key={i}>{item}</li>)}</ul>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="markdown-body" style={{ marginTop: '12px', lineHeight: '1.6' }}>
                      {report.content_markdown ? (
                        <ReactMarkdown>{report.content_markdown}</ReactMarkdown>
                      ) : (
                        'No markdown content available.'
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
