import React, { useEffect, useState } from 'react';
import { Icon } from './Icons';
import { ApiError, phase3Api, type ImageOverviewResponse, type WebsiteProject } from '../lib/api';

interface ImageIntelPanelProps {
  activeProject: WebsiteProject | null;
  onOpenProjects: () => void;
  onOpenSettings: () => void;
}

export const ImageIntelPanel: React.FC<ImageIntelPanelProps> = ({ activeProject, onOpenProjects, onOpenSettings }) => {
  const [data, setData] = useState<ImageOverviewResponse | null>(null);
  const [pageUrl, setPageUrl] = useState('');
  const [checkSamples, setCheckSamples] = useState(true);
  const [loading, setLoading] = useState(false);
  const [auditing, setAuditing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = async (projectId: string) => {
    setLoading(true);
    setError(null);
    try {
      setData(await phase3Api.imageOverview(projectId));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal memuat data Image Intelligence.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setData(null);
    if (!activeProject) return;
    setPageUrl(`https://${activeProject.domain}/`);
    load(activeProject.id);
  }, [activeProject?.id]);

  const handleAudit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProject) return;
    setAuditing(true);
    setError(null);
    try {
      await phase3Api.imageAudit(activeProject.id, { pageUrl: pageUrl.trim(), checkSitemapSamples: checkSamples });
      await load(activeProject.id);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Audit gambar gagal.');
    } finally {
      setAuditing(false);
    }
  };

  if (!activeProject) {
    return (
      <section className="dash-card">
        <div className="dash-empty-inner">
          <Icon name="image" size={26} />
          <p>Pilih proyek website terlebih dahulu untuk menggunakan Google Image Index Intelligence.</p>
          <button type="button" className="btn btn-primary btn-sm" onClick={onOpenProjects}>Buka Website Projects</button>
        </div>
      </section>
    );
  }

  const audit = data?.latestAudit;

  return (
    <div className="dash-stack">
      <section className="dash-card">
        <div className="dash-card-head">
          <div>
            <h3>Google Image Index Intelligence — <span className="mono">{activeProject.domain}</span></h3>
            <p>3 sinyal nyata tanpa klaim jumlah gambar terindeks fiktif.</p>
          </div>
          <span className={`src-badge ${data?.gscImageSearch.dataStatus === 'LIVE' ? 'src-live' : 'src-off'}`}>
            GSC IMAGE: {data?.gscImageSearch.status || (loading ? 'CHECKING' : 'NOT CONNECTED')}
          </span>
        </div>

        <div className="alert-box alert-warning">
          <Icon name="lock" size={16} />
          <p>{data?.limitationNotice || 'Google tidak menyediakan API resmi status indeks per file gambar. Modul ini hanya melaporkan sinyal nyata: GSC Search Analytics (type=image), inventaris <image:loc> dari sitemap, dan audit HTML/HTTP on-demand.'}</p>
        </div>

        {error && (
          <div className="alert-box alert-error" role="alert">
            <Icon name="x" size={16} />
            <span>{error}</span>
          </div>
        )}

        <section className="dash-kpi-grid" aria-label="Sinyal Gambar">
          <article className="dash-kpi">
            <h3>Inventaris image:loc</h3>
            <p className="dash-kpi-val">{data?.sitemapInventory.totalImageLoc ?? '—'}</p>
            <small>{data?.sitemapInventory.available ? `${data.sitemapInventory.uniqueImageLoc} unik (sitemap)` : 'Jalankan Sitemap Analyzer'}</small>
          </article>
          <article className="dash-kpi">
            <h3>GSC Images (30 hari)</h3>
            <p className="dash-kpi-val">{data?.gscImageSearch.dataStatus === 'LIVE' ? data.gscImageSearch.rows.length : '—'}</p>
            <small>{data?.gscImageSearch.dataStatus === 'LIVE' ? 'halaman dengan impresi' : 'NOT CONNECTED'}</small>
          </article>
          <article className="dash-kpi">
            <h3>Audit On-Page &lt;img&gt;</h3>
            <p className="dash-kpi-val">{audit?.onPage.totalImages ?? '—'}</p>
            <small>{audit ? `${audit.onPage.missingAlt ?? 0} tanpa alt · ${audit.onPage.emptyAlt ?? 0} alt kosong` : 'Belum diaudit'}</small>
          </article>
          <article className="dash-kpi">
            <h3>Format Non-Modern</h3>
            <p className="dash-kpi-val">{audit?.onPage.nonModernFormat ?? '—'}</p>
            <small>{audit ? `${audit.onPage.missingDimensions ?? 0} tanpa w/h` : 'Belum diaudit'}</small>
          </article>
        </section>

        <form className="auth-form" onSubmit={handleAudit}>
          <div className="tool-action-bar">
            <div className="field tool-url-field">
              <label htmlFor="image-audit-url">URL Halaman untuk Audit On-Page (domain {activeProject.domain})</label>
              <input
                id="image-audit-url"
                name="pageUrl"
                type="url"
                required
                value={pageUrl}
                onChange={(e) => setPageUrl(e.target.value)}
              />
            </div>
            <button type="submit" className="btn btn-primary" disabled={auditing}>
              {auditing ? 'Mengaudit...' : 'Jalankan Audit Gambar'}
            </button>
          </div>
          <div className="tool-form-footer">
            <label className="check-inline" htmlFor="image-check-samples">
              <input
                id="image-check-samples"
                name="checkSitemapSamples"
                type="checkbox"
                checked={checkSamples}
                onChange={(e) => setCheckSamples(e.target.checked)}
              />
              <span>Cek status HTTP sampel gambar (maks 10 URL domain proyek)</span>
            </label>
            <button type="button" className="btn btn-outline btn-sm" onClick={onOpenSettings}>Koneksi GSC</button>
          </div>
        </form>
      </section>

      {audit && audit.onPage.samples.length > 0 && (
        <section className="dash-card">
          <div className="dash-card-head">
            <div>
              <h3>Hasil Audit On-Page ({audit.onPage.totalImages} gambar)</h3>
              <p>Halaman: <span className="mono">{audit.onPage.pageUrl}</span></p>
            </div>
            <span className="src-badge src-live">LIVE ON-DEMAND</span>
          </div>
          <div className="table-scroll">
            <table className="dash-table">
              <thead>
                <tr><th>#</th><th>Source</th><th>Alt</th><th>Dimensi</th><th>Isu</th></tr>
              </thead>
              <tbody>
                {audit.onPage.samples.map((img) => (
                  <tr key={`${img.index}-${img.src}`}>
                    <td>{img.index + 1}</td>
                    <td className="mono">{img.src}</td>
                    <td>{img.alt === null ? '(tidak ada)' : img.alt || '(kosong)'}</td>
                    <td className="mono">{img.width && img.height ? `${img.width}×${img.height}` : '—'}</td>
                    <td>{img.issues.length > 0 ? img.issues.join(', ') : 'OK'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
};
