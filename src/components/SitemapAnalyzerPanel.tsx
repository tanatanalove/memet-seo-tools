import React, { useEffect, useState } from 'react';
import { Icon } from './Icons';
import { api, ApiError, type SitemapReport, type WebsiteProject } from '../lib/api';

interface SitemapAnalyzerPanelProps {
  activeProject: WebsiteProject | null;
  onOpenProjects: () => void;
}

export const SitemapAnalyzerPanel: React.FC<SitemapAnalyzerPanelProps> = ({ activeProject, onOpenProjects }) => {
  const [report, setReport] = useState<SitemapReport | null>(null);
  const [manualUrl, setManualUrl] = useState('');
  const [loading, setLoading] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [cachedFlag, setCachedFlag] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setReport(null);
    setError(null);
    setCachedFlag(false);
    if (!activeProject) return;
    let mounted = true;
    setLoading(true);
    api.getLatestSitemap(activeProject.id)
      .then((res) => { if (mounted) setReport(res.report); })
      .catch((err) => { if (mounted) setError(err instanceof ApiError ? err.message : 'Gagal memuat riwayat analisis sitemap.'); })
      .finally(() => { if (mounted) setLoading(false); });
    return () => { mounted = false; };
  }, [activeProject?.id]);

  const handleAnalyze = async (force = false) => {
    if (!activeProject) return;
    setError(null);
    setAnalyzing(true);
    try {
      const res = await api.analyzeSitemap(activeProject.id, {
        sitemapUrl: manualUrl.trim() || undefined,
        force,
      });
      setReport(res.report);
      setCachedFlag(res.cached);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal menganalisis sitemap.');
    } finally {
      setAnalyzing(false);
    }
  };

  if (!activeProject) {
    return (
      <section className="dash-card">
        <div className="dash-empty-inner">
          <Icon name="git-branch" size={26} />
          <p>Pilih atau tambahkan proyek website terlebih dahulu untuk menjalankan Sitemap Analyzer.</p>
          <button type="button" className="btn btn-primary btn-sm" onClick={onOpenProjects}>
            Buka Website Projects
          </button>
        </div>
      </section>
    );
  }

  return (
    <div className="dash-stack">
      <section className="dash-card">
        <div className="dash-card-head">
          <div>
            <h3>Sitemap Analyzer — <span className="mono">{activeProject.domain}</span></h3>
            <p>On-demand &amp; terlindungi SSRF. Hanya berjalan ketika Anda menekan tombol analisis.</p>
          </div>
          <span className="src-badge src-live">SSRF-SAFE · ON-DEMAND</span>
        </div>

        {error && (
          <div className="alert-box alert-error" role="alert">
            <Icon name="x" size={16} />
            <span>{error}</span>
          </div>
        )}

        <div className="tool-action-bar">
          <div className="field tool-url-field">
            <label htmlFor="sitemap-custom-url">URL Sitemap Opsional (harus domain {activeProject.domain})</label>
            <input
              id="sitemap-custom-url"
              name="sitemapUrl"
              type="url"
              placeholder={`https://${activeProject.domain}/sitemap.xml`}
              value={manualUrl}
              onChange={(e) => setManualUrl(e.target.value)}
            />
          </div>
          <div className="dash-inline-actions">
            <button type="button" className="btn btn-primary" disabled={analyzing} onClick={() => handleAnalyze(false)}>
              {analyzing ? 'Menganalisis...' : 'Analisis Sitemap'}
            </button>
            {report && (
              <button type="button" className="btn btn-outline" disabled={analyzing} onClick={() => handleAnalyze(true)}>
                Scan Ulang
              </button>
            )}
          </div>
        </div>

        <p className="muted-sm">
          Rate limit: 10 scan / jam per proyek · Cache otomatis: 6 jam · Maks 5 child sitemap &amp; 2 MB per file XML.
        </p>
      </section>

      {loading && !report && (
        <section className="dash-card"><p className="muted-sm">Memuat laporan terakhir...</p></section>
      )}

      {!loading && !report && (
        <section className="dash-card">
          <div className="dash-empty-inner">
            <Icon name="git-branch" size={24} />
            <p>Belum ada hasil analisis sitemap tersimpan untuk <strong className="mono">{activeProject.domain}</strong>. Klik <strong>Analisis Sitemap</strong> untuk membaca <code>robots.txt</code> dan file XML secara langsung.</p>
          </div>
        </section>
      )}

      {report && (
        <>
          <section className="dash-kpi-grid" aria-label="Ringkasan Sitemap">
            <article className="dash-kpi">
              <h3>Total URL Ditemukan</h3>
              <p className="dash-kpi-val">{report.totals.urlCount}</p>
              <small>{report.totals.uniqueUrlCount} unik · {cachedFlag ? 'dari cache' : 'live on-demand'}</small>
            </article>
            <article className="dash-kpi">
              <h3>URL Duplikat</h3>
              <p className="dash-kpi-val">{report.totals.duplicateCount}</p>
              <small>{report.totals.filesAnalyzed} file dianalisis</small>
            </article>
            <article className="dash-kpi">
              <h3>Status lastmod</h3>
              <p className="dash-kpi-val">{report.totals.lastmodPresent}</p>
              <small>{report.totals.lastmodMissing} kosong · {report.totals.lastmodInvalid} tidak valid</small>
            </article>
            <article className="dash-kpi">
              <h3>Ekstraksi image:loc</h3>
              <p className="dash-kpi-val">{report.totals.imageLocTotal}</p>
              <small>{report.totals.imageLocUnique} gambar unik</small>
            </article>
          </section>

          <section className="dash-card">
            <div className="dash-card-head">
              <div>
                <h3>Deteksi robots.txt &amp; File XML</h3>
                <p>Dianalisis pada {new Date(report.analyzedAt).toLocaleString('id-ID')}</p>
              </div>
              <span className={`src-badge ${report.totals.invalidXmlFiles === 0 ? 'src-live' : 'src-demo'}`}>
                {report.totals.validXmlFiles}/{report.totals.filesAnalyzed} XML VALID
              </span>
            </div>

            <div className="setup-box">
              <h4>robots.txt</h4>
              <p className="mono">
                {report.robotsTxt.url} — {report.robotsTxt.accessible ? `HTTP ${report.robotsTxt.httpStatus}` : `Tidak dapat diakses (${report.robotsTxt.code || report.robotsTxt.httpStatus})`}
              </p>
              {report.robotsTxt.sitemapsDeclared.length > 0 && (
                <ul>
                  {report.robotsTxt.sitemapsDeclared.map((s) => <li key={s} className="mono">{s}</li>)}
                </ul>
              )}
            </div>

            {report.files.length > 0 && (
              <div className="table-scroll">
                <table className="dash-table">
                  <thead>
                    <tr>
                      <th>File Sitemap</th>
                      <th>Tipe</th>
                      <th>Valid XML</th>
                      <th>URL</th>
                      <th>Duplikat</th>
                      <th>image:loc</th>
                      <th>HTTP</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.files.map((f) => (
                      <tr key={f.sourceUrl}>
                        <td className="mono">{f.sourceUrl}</td>
                        <td>{f.type}</td>
                        <td>{f.validXml ? 'Ya' : 'Tidak'}</td>
                        <td>{f.type === 'sitemapindex' ? `${f.childSitemaps.length} child` : f.urlCount}</td>
                        <td>{f.duplicateCount}</td>
                        <td>{f.images.total}</td>
                        <td>{f.httpStatus}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {report.errors.length > 0 && (
              <div className="alert-box alert-warning">
                <Icon name="lock" size={16} />
                <div>
                  <strong>Catatan / Error Fetch ({report.errors.length})</strong>
                  <ul>
                    {report.errors.map((e, i) => (
                      <li key={`${e.url}-${i}`}><span className="mono">{e.url}</span> — {e.message} ({e.code})</li>
                    ))}
                  </ul>
                </div>
              </div>
            )}

            <p className="muted-sm">{report.note}</p>
          </section>
        </>
      )}
    </div>
  );
};
