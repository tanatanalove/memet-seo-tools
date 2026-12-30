import React, { useEffect, useState } from 'react';
import { Icon } from './Icons';
import {
  api,
  ApiError,
  type IndexHistoryResponse,
  type IndexInspectionItem,
  type WebsiteProject,
} from '../lib/api';

interface IndexCheckerPanelProps {
  activeProject: WebsiteProject | null;
  onOpenSettings: () => void;
  onOpenProjects: () => void;
}

function verdictClass(verdict: string) {
  if (verdict === 'PASS') return 'src-live';
  if (verdict === 'FAIL') return 'src-err';
  return 'src-off';
}

export const IndexCheckerPanel: React.FC<IndexCheckerPanelProps> = ({
  activeProject,
  onOpenSettings,
  onOpenProjects,
}) => {
  const [state, setState] = useState<IndexHistoryResponse | null>(null);
  const [urlInput, setUrlInput] = useState('');
  const [forceRefresh, setForceRefresh] = useState(false);
  const [loading, setLoading] = useState(false);
  const [checking, setChecking] = useState(false);
  const [latestResults, setLatestResults] = useState<IndexInspectionItem[]>([]);
  const [apiErrors, setApiErrors] = useState<Array<{ url: string; status: number; message: string }>>([]);
  const [error, setError] = useState<string | null>(null);

  const loadHistory = async (projectId: string) => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getIndexHistory(projectId);
      setState(res);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal memuat riwayat pemeriksaan indeks.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setState(null);
    setLatestResults([]);
    setApiErrors([]);
    if (!activeProject) return;
    loadHistory(activeProject.id);
  }, [activeProject?.id]);

  const handleCheck = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProject) return;
    const urls = urlInput
      .split(/\r?\n/)
      .map((u) => u.trim())
      .filter(Boolean);
    if (urls.length === 0) {
      setError('Masukkan minimal 1 URL untuk diperiksa.');
      return;
    }
    if (urls.length > 10) {
      setError('Maksimum 10 URL per pemeriksaan batch.');
      return;
    }
    setChecking(true);
    setError(null);
    setApiErrors([]);
    try {
      const res = await api.checkIndexUrls(activeProject.id, urls, forceRefresh);
      setLatestResults(res.results);
      setApiErrors(res.errors || []);
      await loadHistory(activeProject.id);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal memeriksa status indexing URL.');
    } finally {
      setChecking(false);
    }
  };

  if (!activeProject) {
    return (
      <section className="dash-card">
        <div className="dash-empty-inner">
          <Icon name="search-check" size={26} />
          <p>Pilih atau tambahkan proyek website terlebih dahulu untuk menggunakan Google Index Checker.</p>
          <button type="button" className="btn btn-primary btn-sm" onClick={onOpenProjects}>
            Buka Website Projects
          </button>
        </div>
      </section>
    );
  }

  const displayItems = latestResults.length > 0 ? latestResults : state?.history || [];

  return (
    <div className="dash-stack">
      <section className="dash-card">
        <div className="dash-card-head">
          <div>
            <h3>Google Index Checker — <span className="mono">{activeProject.domain}</span></h3>
            <p>Menggunakan Google URL Inspection API resmi (read-only). Tidak pernah mengirim Request Indexing otomatis.</p>
          </div>
          <span className={`src-badge ${state?.ready ? 'src-live' : 'src-off'}`}>
            {loading ? 'CHECKING' : state?.ready ? 'GSC READY' : state?.gscStatus || 'NOT CONNECTED'}
          </span>
        </div>

        {state && !state.ready && (
          <div className="alert-box alert-warning">
            <Icon name="lock" size={16} />
            <div>
              <strong>Sumber data Google belum terhubung.</strong>
              <p>
                {state.gscStatus === 'OAUTH_NOT_CONFIGURED'
                  ? 'OAuth Google belum dikonfigurasi pada backend. Tidak ada status indexing palsu yang ditampilkan.'
                  : state.gscStatus === 'PROPERTY_NOT_SELECTED'
                    ? 'Proyek ini belum dihubungkan ke property Google Search Console.'
                    : 'Hubungkan akun Google Search Console di menu Settings untuk memeriksa status indeks resmi.'}
              </p>
              <div style={{ marginTop: 8 }}>
                <button type="button" className="btn btn-outline btn-sm" onClick={onOpenSettings}>
                  Buka Pengaturan Koneksi Google
                </button>
              </div>
            </div>
          </div>
        )}

        {error && (
          <div className="alert-box alert-error" role="alert">
            <Icon name="x" size={16} />
            <span>{error}</span>
          </div>
        )}

        {state?.quota && (
          <div className="quota-strip">
            <span>Kuota Harian Proyek ({state.quota.day} UTC): <strong>{state.quota.used} / {state.quota.softCap}</strong></span>
            <span>Sisa Soft Cap: <strong>{state.quota.remaining}</strong> · Batas Google API: {state.quota.googleDailyLimit.toLocaleString('id-ID')}/hari</span>
          </div>
        )}

        <form className="auth-form" onSubmit={handleCheck}>
          <div className="field">
            <label htmlFor="inspect-urls">URL Tunggal atau Batch (1 URL per baris, maks 10 URL)</label>
            <textarea
              id="inspect-urls"
              name="inspectUrls"
              rows={4}
              placeholder={`https://${activeProject.domain}/\nhttps://${activeProject.domain}/artikel`}
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
            />
          </div>
          <div className="tool-form-footer">
            <label className="check-inline" htmlFor="inspect-force-refresh">
              <input
                id="inspect-force-refresh"
                name="forceRefresh"
                type="checkbox"
                checked={forceRefresh}
                onChange={(e) => setForceRefresh(e.target.checked)}
              />
              <span>Abaikan cache 24 jam (gunakan kuota API)</span>
            </label>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={checking || !state?.ready}
            >
              {checking ? 'Memeriksa Google API...' : 'Periksa Status Indexing'}
            </button>
          </div>
        </form>
      </section>

      {apiErrors.length > 0 && (
        <section className="dash-card">
          <div className="alert-box alert-warning">
            <Icon name="lock" size={16} />
            <div>
              <strong>Sebagian URL gagal diperiksa</strong>
              <ul>
                {apiErrors.map((e) => (
                  <li key={e.url}><span className="mono">{e.url}</span> — HTTP {e.status}: {e.message}</li>
                ))}
              </ul>
            </div>
          </div>
        </section>
      )}

      <section className="dash-card">
        <div className="dash-card-head">
          <div>
            <h3>{latestResults.length > 0 ? 'Hasil Pemeriksaan Terbaru' : 'Riwayat Pemeriksaan Tersimpan'}</h3>
            <p>Data autentik langsung dari Google URL Inspection API (cache 24 jam).</p>
          </div>
          <span className="src-badge src-off">{displayItems.length} URL</span>
        </div>

        {displayItems.length === 0 ? (
          <div className="dash-empty-inner">
            <Icon name="search-check" size={24} />
            <p>Belum ada hasil inspeksi URL untuk proyek ini.</p>
          </div>
        ) : (
          <div className="table-scroll">
            <table className="dash-table">
              <thead>
                <tr>
                  <th>URL</th>
                  <th>Status</th>
                  <th>Coverage State</th>
                  <th>Robots</th>
                  <th>Google Canonical</th>
                  <th>User Canonical</th>
                  <th>Last Crawl</th>
                </tr>
              </thead>
              <tbody>
                {displayItems.map((item) => (
                  <tr key={`${item.url}-${item.checkedAt}`}>
                    <td className="mono">{item.url}</td>
                    <td>
                      <span className={`src-badge ${verdictClass(item.verdict)}`}>
                        {item.verdict}{item.cached ? ' · CACHE' : ''}
                      </span>
                    </td>
                    <td>{item.coverageState || '—'}</td>
                    <td>{item.robotsTxtState || '—'}</td>
                    <td className="mono">{item.googleCanonical || '—'}</td>
                    <td className="mono">{item.userCanonical || '—'}</td>
                    <td>{item.lastCrawlTime ? new Date(item.lastCrawlTime).toLocaleString('id-ID') : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
