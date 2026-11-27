import { useState, useEffect, useCallback } from 'react';
import {
  PlusIcon,
  TrashIcon,
  Pencil1Icon,
  ExternalLinkIcon,
  PauseIcon,
  PlayIcon,
} from '@radix-ui/react-icons';
import { apiFetch } from '../api';

interface Competitor {
  id: number;
  name: string;
  domain: string | null;
  github_org: string | null;
  producthunt_slug: string | null;
  keywords: string[] | null;
  is_active: boolean;
}

interface CompetitorForm {
  name: string;
  domain: string;
  github_org: string;
  producthunt_slug: string;
  keywords: string;
  is_active: boolean;
}

const EMPTY_FORM: CompetitorForm = {
  name: '',
  domain: '',
  github_org: '',
  producthunt_slug: '',
  keywords: '',
  is_active: true,
};

export default function Competitors() {
  const [competitors, setCompetitors] = useState<Competitor[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [formData, setFormData] = useState<CompetitorForm>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchCompetitors = useCallback(async () => {
    try {
      const res = await apiFetch('/api/v1/competitors/');
      if (!res.ok) throw new Error(`Failed to load competitors (${res.status})`);
      const data = await res.json();
      setCompetitors(data);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to fetch competitors');
    }
  }, []);

  useEffect(() => {
    fetchCompetitors();
  }, [fetchCompetitors]);

  const openCreate = () => {
    setEditingId(null);
    setFormData(EMPTY_FORM);
    setShowForm(true);
    setError(null);
  };

  const openEdit = (comp: Competitor) => {
    setEditingId(comp.id);
    setFormData({
      name: comp.name,
      domain: comp.domain || '',
      github_org: comp.github_org || '',
      producthunt_slug: comp.producthunt_slug || '',
      keywords: (comp.keywords || []).join(', '),
      is_active: comp.is_active,
    });
    setShowForm(true);
    setError(null);
  };

  const closeForm = () => {
    setShowForm(false);
    setEditingId(null);
    setFormData(EMPTY_FORM);
  };

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    try {
      const keywords = formData.keywords
        .split(',')
        .map(k => k.trim())
        .filter(Boolean);

      const payload: Record<string, unknown> = {
        name: formData.name.trim(),
        domain: formData.domain.trim() || null,
        github_org: formData.github_org.trim() || null,
        producthunt_slug: formData.producthunt_slug.trim() || null,
        keywords,
      };
      if (editingId !== null) {
        payload.is_active = formData.is_active;
      }

      const url = editingId !== null ? `/api/v1/competitors/${editingId}` : '/api/v1/competitors/';
      const method = editingId !== null ? 'PUT' : 'POST';

      const res = await apiFetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.detail || `Failed to save (${res.status})`);
      }
      closeForm();
      await fetchCompetitors();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save competitor');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (comp: Competitor) => {
    setError(null);
    try {
      const res = await apiFetch(`/api/v1/competitors/${comp.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ is_active: !comp.is_active }),
      });
      if (!res.ok) throw new Error(`Failed to update status (${res.status})`);
      await fetchCompetitors();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update status');
    }
  };

  const handleDelete = async (comp: Competitor) => {
    if (!window.confirm(`Delete "${comp.name}" and all its collected data?`)) return;
    setError(null);
    try {
      const res = await apiFetch(`/api/v1/competitors/${comp.id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error(`Failed to delete (${res.status})`);
      if (editingId === comp.id) closeForm();
      await fetchCompetitors();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete competitor');
    }
  };

  return (
    <div>
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '2rem' }}>
        <div>
          <h1>Competitors</h1>
          <p>Manage your tracked companies and data sources.</p>
        </div>
        <button className="btn btn-primary" onClick={openCreate}>
          <PlusIcon width={14} height={14} /> New
        </button>
      </header>

      {error && (
        <div className="alert-banner alert-error" style={{ marginBottom: '1.5rem' }}>
          {error}
        </div>
      )}

      {showForm && (
        <div className="flat-panel" style={{ marginBottom: '2rem' }}>
          <h3 style={{ marginBottom: '1rem' }}>
            {editingId !== null ? 'Edit Competitor' : 'New Competitor'}
          </h3>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
            <div className="input-group">
              <label className="input-label">Name *</label>
              <input
                type="text"
                className="input-field"
                placeholder="Acme"
                value={formData.name}
                onChange={e => setFormData({ ...formData, name: e.target.value })}
              />
            </div>
            <div className="input-group">
              <label className="input-label">Domain</label>
              <input
                type="text"
                className="input-field"
                placeholder="acme.com"
                value={formData.domain}
                onChange={e => setFormData({ ...formData, domain: e.target.value })}
              />
            </div>
            <div className="input-group">
              <label className="input-label">GitHub Organization</label>
              <input
                type="text"
                className="input-field"
                placeholder="acme-corp"
                value={formData.github_org}
                onChange={e => setFormData({ ...formData, github_org: e.target.value })}
              />
            </div>
            <div className="input-group">
              <label className="input-label">Product Hunt Slug</label>
              <input
                type="text"
                className="input-field"
                placeholder="acme-app"
                value={formData.producthunt_slug}
                onChange={e => setFormData({ ...formData, producthunt_slug: e.target.value })}
              />
            </div>
            <div className="input-group" style={{ gridColumn: '1 / -1' }}>
              <label className="input-label">Keywords (comma-separated)</label>
              <input
                type="text"
                className="input-field"
                placeholder="acme, acmecorp, acme ai"
                value={formData.keywords}
                onChange={e => setFormData({ ...formData, keywords: e.target.value })}
              />
            </div>
            {editingId !== null && (
              <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.9rem', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={formData.is_active}
                  onChange={e => setFormData({ ...formData, is_active: e.target.checked })}
                />
                Active monitoring
              </label>
            )}
          </div>
          <div style={{ display: 'flex', gap: '8px', marginTop: '1.25rem' }}>
            <button
              className="btn btn-primary"
              onClick={handleSave}
              disabled={!formData.name.trim() || saving}
            >
              {saving ? 'Saving...' : editingId !== null ? 'Update' : 'Save'}
            </button>
            <button className="btn btn-secondary" onClick={closeForm} disabled={saving}>
              Cancel
            </button>
          </div>
        </div>
      )}

      <div className="list-container">
        {competitors.length === 0 && !showForm && (
          <div style={{ textAlign: 'center', padding: '3rem 2rem', color: 'var(--text-secondary)' }}>
            <p>No competitors added yet. Click &ldquo;New&rdquo; to start tracking.</p>
          </div>
        )}

        {competitors.map((comp) => (
          <div key={comp.id} className="list-item">
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '4px' }}>
                <h3 style={{ margin: 0 }}>{comp.name}</h3>
                <span className={`badge ${comp.is_active ? 'badge-active' : 'badge-inactive'}`}>
                  {comp.is_active ? 'Active' : 'Paused'}
                </span>
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '14px', fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                {comp.domain && (
                  <a
                    href={`https://${comp.domain}`}
                    target="_blank"
                    rel="noreferrer"
                    style={{ color: 'var(--text-secondary)', textDecoration: 'none', display: 'flex', alignItems: 'center', gap: '4px' }}
                  >
                    <ExternalLinkIcon width={12} height={12} /> {comp.domain}
                  </a>
                )}
                {comp.github_org && <span>GH: {comp.github_org}</span>}
                {comp.producthunt_slug && <span>PH: {comp.producthunt_slug}</span>}
                {comp.keywords && comp.keywords.length > 0 && (
                  <span>Keywords: {comp.keywords.join(', ')}</span>
                )}
              </div>
            </div>
            <div style={{ display: 'flex', gap: '8px' }}>
              <button
                className="btn btn-secondary"
                style={{ padding: '6px 10px' }}
                title={comp.is_active ? 'Pause monitoring' : 'Resume monitoring'}
                onClick={() => handleToggleActive(comp)}
              >
                {comp.is_active ? <PauseIcon width={14} height={14} /> : <PlayIcon width={14} height={14} />}
              </button>
              <button
                className="btn btn-secondary"
                style={{ padding: '6px 10px' }}
                title="Edit competitor"
                onClick={() => openEdit(comp)}
              >
                <Pencil1Icon width={14} height={14} />
              </button>
              <button
                className="btn btn-danger"
                style={{ padding: '6px 10px' }}
                title="Delete competitor"
                onClick={() => handleDelete(comp)}
              >
                <TrashIcon width={14} height={14} />
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
