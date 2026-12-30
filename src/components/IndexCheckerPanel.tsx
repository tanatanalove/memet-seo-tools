import React, { useEffect, useState } from 'react';
import { Icon } from './Icons';
import {
  api,
  ApiError,
  type IndexDiagnosis,
  type IndexHistoryResponse,
  type IndexInspectionItem,
  type WebsiteProject,
} from '../lib/api';

interface IndexCheckerPanelProps {
  activeProject: WebsiteProject | null;
  onOpenSettings: () => void;
  onOpenProjects: () => void;
  onOpenAutopilot?: () => void;
}

function verdictClass(verdict: string) {
  if (verdict === 'PASS') return 'src-live';
  if (verdict === 'FAIL') return 'src-err';
  return 'src-off';
}

function formatRobotsState(state?: string | null) {
  const s = String(state || '').toUpperCase();
  if (s === 'ALLOWED') return 'Diizinkan (ALLOWED)';
  if (s === 'DISALLOWED') return 'Diblokir (DISALLOWED)';
  if (!s || s === 'ROBOTS_TXT_STATE_UNSPECIFIED') return 'Belum ditentukan';
  return state || '—';
}

export const IndexCheckerPanel: React.FC<IndexCheckerPanelProps> = ({
  activeProject,
  onOpenSettings,
  onOpenProjects,
  onOpenAutopilot,
}) => {
  const [state, setState] = useState<IndexHistoryResponse | null>(null);
  const [urlInput, setUrlInput] = useState('');
  const [forceRefresh, setForceRefresh] = useState(false);
  const [loading, setLoading] = useState(false);
  const [checking, setChecking] = useState(false);
  const [diagnosingUrl, setDiagnosingUrl] = useState<string | null>(null);
  const [diagnoses, setDiagnoses] = useState<Record<string, IndexDiagnosis>>({});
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
    setDiagnoses({});
    if (!activeProject) return;
    loadHistory(activeProject.id);
  }, [activeProject?.id]);

  const handleDiagnoseOne = async (item: IndexInspectionItem) => {
    if (!activeProject) return;
    setDiagnosingUrl(item.url);
    setError(null);
    try {
      const res = await api.diagnoseIndexUrl(activeProject.id, item.url, item);
      setDiagnoses((prev) => ({ ...prev, [item.url]: res.diagnosis }));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal meneliti penyebab gagal indeks.');
    } finally {
      setDiagnosingUrl(null);
    }
  };

  const handleDiagnoseAllFailed = async () => {
    if (!activeProject) return;
    const failed = displayItems.filter((i) => i.verdict !== 'PASS');
    if (failed.length === 0) return;
    setError(null);
    for (const item of failed) {
      setDiagnosingUrl(item.url);
      try {
        const res = await api.diagnoseIndexUrl(activeProject.id, item.url, item);
        setDiagnoses((prev) => ({ ...prev, [item.url]: res.diagnosis }));
      } catch (err) {
        setError(err instanceof ApiError ? err.message : `Gagal diagnosa ${item.url}.`);
      }
    }
    setDiagnosingUrl(null);
  };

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
            <p>Data autentik langsung dari Google URL Inspection API (cache 24 jam) + Diagnosa Forensik live.</p>
          </div>
          <div className="dash-inline-actions">
            {displayItems.some((i) => i.verdict !== 'PASS') && (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={Boolean(diagnosingUrl)}
                onClick={handleDiagnoseAllFailed}
              >
                {diagnosingUrl ? 'Meneliti...' : 'Teliti Semua yang Gagal'}
              </button>
            )}
            <span className="src-badge src-off">{displayItems.length} URL</span>
          </div>
        </div>

        {displayItems.length === 0 ? (
          <div className="dash-empty-inner">
            <Icon name="search-check" size={24} />
            <p>Belum ada hasil inspeksi URL untuk proyek ini.</p>
          </div>
        ) : (
          <div className="inspect-card-list">
            {displayItems.map((item) => (
              <article key={`${item.url}-${item.checkedAt}`} className="inspect-card">
                <div className="inspect-card-head">
                  <div className="inspect-card-url-wrap">
                    <span className={`src-badge ${verdictClass(item.verdict)}`}>
                      {item.verdict}{item.cached ? ' · CACHE' : ''}
                    </span>
                    <a
                      className="inspect-url mono"
                      href={item.url}
                      target="_blank"
                      rel="noreferrer"
                      title={item.url}
                    >
                      {item.url}
                    </a>
                  </div>
                  <button
                    type="button"
                    className={`btn btn-sm ${item.verdict === 'PASS' ? 'btn-outline' : 'btn-primary'}`}
                    disabled={Boolean(diagnosingUrl)}
                    onClick={() => handleDiagnoseOne(item)}
                  >
                    {diagnosingUrl === item.url
                      ? 'Meneliti...'
                      : item.verdict === 'PASS'
                        ? 'Audit Teknis'
                        : 'Teliti Kesalahan'}
                  </button>
                </div>
                <div className="inspect-meta-grid">
                  <div>
                    <small>Coverage State</small>
                    <strong>{item.coverageState || '—'}</strong>
                  </div>
                  <div>
                    <small>Robots.txt</small>
                    <strong>{formatRobotsState(item.robotsTxtState)}</strong>
                  </div>
                  <div>
                    <small>Google Canonical</small>
                    <strong className="mono">{item.googleCanonical || '—'}</strong>
                  </div>
                  <div>
                    <small>Last Crawl</small>
                    <strong>{item.lastCrawlTime ? new Date(item.lastCrawlTime).toLocaleString('id-ID') : '—'}</strong>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      {Object.keys(diagnoses).length > 0 && (
        <section className="dash-card">
          <div className="dash-card-head">
            <div>
              <h3>Hasil Diagnosa Forensik Indeks ({Object.keys(diagnoses).length} URL)</h3>
              <p>Akar masalah berdasarkan status Google + audit HTML live (HTTP, X-Robots-Tag, canonical, kata, heading, alt gambar).</p>
            </div>
            <span className="src-badge src-live">LIVE AUDIT</span>
          </div>
          <div className="dash-stack-sm">
            {Object.entries(diagnoses).map(([url, d]) => (
              <div key={url} className="setup-box">
                <div className="dash-card-head" style={{ marginBottom: 8 }}>
                  <div>
                    <h4 style={{ margin: 0 }}>{d.title}</h4>
                    <small className="mono">{url}</small>
                  </div>
                  <span className={`src-badge ${d.severity === 'ok' ? 'src-live' : d.severity === 'high' ? 'src-err' : 'src-demo'}`}>
                    {d.category}
                  </span>
                </div>
                <p style={{ margin: '0 0 8px' }}><strong>Akar masalah:</strong> {d.rootCause}</p>
                {d.fetchNote && <p className="muted-sm" style={{ margin: '0 0 8px' }}>{d.fetchNote}</p>}
                {d.liveAudit && (
                  <div className="quota-strip" style={{ marginBottom: 10 }}>
                    <span>HTTP <strong>{d.liveAudit.httpStatus}</strong></span>
                    <span>Kata: <strong>{d.liveAudit.wordCount}</strong></span>
                    <span>H1/H2: <strong>{d.liveAudit.h1Count}/{d.liveAudit.h2Count}</strong></span>
                    <span>Title: <strong>{d.liveAudit.titleLength}</strong> kar</span>
                    <span>Meta: <strong>{d.liveAudit.metaDescLength}</strong> kar</span>
                    <span>Img tanpa alt: <strong>{d.liveAudit.missingAlt}/{d.liveAudit.totalImages}</strong></span>
                    <span>Robots: <strong>{d.liveAudit.metaRobots || d.liveAudit.xRobotsTag || 'index, follow'}</strong></span>
                  </div>
                )}
                {d.liveAudit && d.liveAudit.findings.length > 0 && (
                  <div style={{ marginBottom: 8 }}>
                    <strong>Temuan Teknis Live ({d.liveAudit.findings.length}):</strong>
                    <ul className="compact-list" style={{ marginTop: 4 }}>
                      {d.liveAudit.findings.map((f, idx) => <li key={idx}>⚠️ {f}</li>)}
                    </ul>
                  </div>
                )}
                {d.recommendedFixes.length > 0 && (
                  <div>
                    <strong>Langkah Perbaikan Spesifik:</strong>
                    <ul className="compact-list" style={{ marginTop: 4 }}>
                      {d.recommendedFixes.map((f, idx) => <li key={idx}>✅ {f}</li>)}
                    </ul>
                  </div>
                )}
                <div className="dash-inline-actions" style={{ marginTop: 12 }}>
                  <a
                    className="btn btn-primary btn-sm"
                    href={d.inspectionResultLink || `https://search.google.com/search-console/inspect?resource_id=${encodeURIComponent(state?.gscProperty || `sc-domain:${activeProject.domain}`)}&url=${encodeURIComponent(url)}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Buka di Google Search Console (Minta Pengindeksan)
                  </a>
                  {d.sendToAutopilot && onOpenAutopilot && (
                    <button type="button" className="btn btn-outline btn-sm" onClick={onOpenAutopilot}>
                      Perbaiki Konten di SEO Autopilot / Meditor
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};
