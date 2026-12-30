import React, { useEffect, useMemo, useState } from 'react';
import { Icon } from './Icons';
import {
  api,
  ApiError,
  type SiteAuditReport,
  type SiteAuditUrlItem,
  type WebsiteProject,
} from '../lib/api';

interface SiteAuditPanelProps {
  activeProject: WebsiteProject | null;
  onOpenProjects: () => void;
  onOpenAutopilot: () => void;
  onOpenSettings: () => void;
}

type FilterKey = 'all' | 'indexed' | 'unchecked' | 'article' | 'service' | 'demo' | 'core' | 'issues' | 'not_indexed';

function isOnlyUncrawledIssue(u: SiteAuditUrlItem): boolean {
  return (
    u.issues.length > 0 &&
    u.issues.every((iss) => /tidak dikenali oleh google|belum dikenal|belum di-?crawl/i.test(iss.text))
  );
}

function scoreTone(score: number) {
  if (score >= 85) return 'good';
  if (score >= 65) return 'mid';
  return 'low';
}

function typeLabel(t: SiteAuditUrlItem['type']) {
  if (t === 'article') return 'Artikel';
  if (t === 'service') return 'Halaman Jasa';
  if (t === 'demo') return 'Demo';
  if (t === 'core') return 'Utama';
  return 'Lainnya';
}

export const SiteAuditPanel: React.FC<SiteAuditPanelProps> = ({
  activeProject,
  onOpenProjects,
  onOpenAutopilot,
  onOpenSettings,
}) => {
  const [audit, setAudit] = useState<SiteAuditReport | null>(null);
  const [scanning, setScanning] = useState(false);
  const [batchChecking, setBatchChecking] = useState(false);
  const [checkingUrl, setCheckingUrl] = useState<string | null>(null);
  const [filter, setFilter] = useState<FilterKey>('all');
  const [search, setSearch] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const runScan = async (projectId: string) => {
    setScanning(true);
    setError(null);
    try {
      const res = await api.scanSiteAudit(projectId);
      setAudit(res.audit);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal memindai seluruh URL website.');
    } finally {
      setScanning(false);
    }
  };

  useEffect(() => {
    setAudit(null);
    setError(null);
    setNotice(null);
    if (!activeProject) return;
    let alive = true;
    (async () => {
      try {
        const res = await api.getSiteAudit(activeProject.id);
        if (!alive) return;
        if (res.audit) {
          setAudit(res.audit);
        } else {
          // Auto-discover immediately on first open — zero manual effort!
          await runScan(activeProject.id);
        }
      } catch {
        if (alive) await runScan(activeProject.id);
      }
    })();
    return () => { alive = false; };
  }, [activeProject?.id]);

  const handleCheckSingle = async (item: SiteAuditUrlItem) => {
    if (!activeProject) return;
    setCheckingUrl(item.url);
    setError(null);
    setNotice(null);
    try {
      await api.checkIndexUrls(activeProject.id, [item.url], false);
      setNotice(`Status indeks Google diperbarui untuk ${item.url}. Memuat ulang skor...`);
      await runScan(activeProject.id);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal memeriksa status indeks Google.');
    } finally {
      setCheckingUrl(null);
    }
  };

  const handleBatchCheck10 = async () => {
    if (!activeProject || !audit) return;
    const priority = [
      ...audit.urls.filter((u) => !u.gscVerdict && (u.type === 'article' || u.type === 'service' || u.type === 'core')),
      ...audit.urls.filter((u) => !u.gscVerdict && u.type === 'demo'),
    ].slice(0, 10);
    if (priority.length === 0) {
      setNotice('Seluruh URL sudah pernah diperiksa di Google URL Inspection API!');
      return;
    }
    setBatchChecking(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.checkIndexUrls(activeProject.id, priority.map((p) => p.url), false);
      setNotice(`Batch selesai: ${res.results.length} URL diperiksa (${res.apiCallsMade} panggilan API Google). Skor audit diperbarui!`);
      await runScan(activeProject.id);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal menjalankan cek indeks batch.');
    } finally {
      setBatchChecking(false);
    }
  };

  const filteredUrls = useMemo(() => {
    if (!audit) return [];
    const q = search.trim().toLowerCase();
    return audit.urls.filter((u) => {
      if (filter === 'indexed' && !u.isIndexed) return false;
      if (filter === 'unchecked' && Boolean(u.gscVerdict)) return false;
      if (filter === 'article' && u.type !== 'article') return false;
      if (filter === 'service' && u.type !== 'service') return false;
      if (filter === 'demo' && u.type !== 'demo') return false;
      if (filter === 'core' && u.type !== 'core') return false;
      if (filter === 'issues' && u.issues.length === 0) return false;
      if (filter === 'not_indexed' && u.isIndexed) return false;
      if (q) {
        const hay = `${u.url} ${u.title || ''} ${u.category || ''} ${u.summary || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [audit, filter, search]);

  const uncheckedUrlsCount = audit ? audit.urls.filter((u) => !u.gscVerdict).length : 0;
  const nextBatchCount = Math.min(10, uncheckedUrlsCount);

  if (!activeProject) {
    return (
      <section className="dash-card">
        <div className="dash-empty-inner">
          <Icon name="shield-check" size={26} />
          <p>Pilih proyek website terlebih dahulu untuk memindai seluruh URL &amp; audit SEO menyeluruh.</p>
          <button type="button" className="btn btn-primary btn-sm" onClick={onOpenProjects}>Buka Website Projects</button>
        </div>
      </section>
    );
  }

  return (
    <div className="dash-stack">
      <section className="dash-card">
        <div className="dash-card-head">
          <div>
            <h3>Website SEO Audit — <span className="mono">{activeProject.domain}</span></h3>
            <p>Auto-deteksi seluruh URL dari sitemap, API artikel, API demo, dan Google Search Console — lengkap dengan skor SEO &amp; keyword nyata.</p>
          </div>
          <div className="dash-inline-actions">
            <button type="button" className="btn btn-outline btn-sm" disabled={scanning || batchChecking} onClick={() => runScan(activeProject.id)}>
              {scanning ? 'Memindai...' : 'Pindai Ulang Semua URL'}
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={scanning || batchChecking || !audit || uncheckedUrlsCount === 0}
              onClick={handleBatchCheck10}
              title={uncheckedUrlsCount > 0 ? `Cek ${nextBatchCount} URL berikutnya dari ${uncheckedUrlsCount} URL yang belum diperiksa di Google URL Inspection API` : 'Seluruh URL sudah pernah dicek'}
            >
              {batchChecking
                ? `Cek ${nextBatchCount} URL...`
                : uncheckedUrlsCount > 0
                  ? `Cek Indeks Batch (${nextBatchCount} / ${uncheckedUrlsCount} belum dicek)`
                  : 'Semua URL Sudah Dicek'}
            </button>
          </div>
        </div>

        {audit && (
          <div className="audit-sources-row">
            {audit.sourcesUsed.map((s) => (
              <span key={s.id} className={`src-badge ${s.ok ? 'src-live' : 'src-off'}`}>{s.label}</span>
            ))}
            <button
              type="button"
              className="src-badge src-warn-btn"
              onClick={() => setFilter('unchecked')}
              title="Klik untuk memfilter URL yang belum dicek ke Google URL Inspection API"
            >
              {uncheckedUrlsCount} URL belum dicek
            </button>
            <span className="muted-sm">Update: {new Date(audit.scannedAt).toLocaleString('id-ID')}</span>
          </div>
        )}

        {error && (
          <div className="alert-box alert-error" role="alert">
            <Icon name="x" size={16} />
            <div>
              <span>{error}</span>{' '}
              {error.toLowerCase().includes('google') && (
                <button type="button" className="btn btn-outline btn-sm" style={{ marginLeft: 8 }} onClick={onOpenSettings}>Buka Settings</button>
              )}
            </div>
          </div>
        )}
        {notice && <div className="alert-box alert-success" role="status"><Icon name="check" size={16} /><span>{notice}</span></div>}
      </section>

      {scanning && !audit && (
        <section className="dash-card">
          <div className="dash-empty-inner">
            <Icon name="sparkles" size={26} />
            <p>Sedang mendeteksi otomatis seluruh URL, artikel, demo, dan data Search Console <strong>{activeProject.domain}</strong>...</p>
          </div>
        </section>
      )}

      {audit && (
        <>
          <section className="dash-kpi-grid" aria-label="Ringkasan skor audit SEO">
            <div className="dash-kpi">
              <div className="dash-kpi-top"><span className="dash-kpi-label">Total URL Terdeteksi</span><span className="dash-kpi-icon"><Icon name="globe" size={16} /></span></div>
              <strong className="dash-kpi-value">{audit.counts.total}</strong>
              <small className="dash-kpi-sub">{audit.counts.article} Artikel · {audit.counts.service} Jasa · {audit.counts.demo} Demo</small>
            </div>
            <div className="dash-kpi">
              <div className="dash-kpi-top"><span className="dash-kpi-label">Skor Kesehatan SEO</span><span className="dash-kpi-icon"><Icon name="shield-check" size={16} /></span></div>
              <strong className="dash-kpi-value">{audit.avgSeoScore}<span style={{ fontSize: '0.95rem', color: 'var(--muted)' }}>/100</span></strong>
              <div className="audit-meter"><span className={`audit-meter-fill tone-${scoreTone(audit.avgSeoScore)}`} style={{ width: `${audit.avgSeoScore}%` }} /></div>
            </div>
            <div className="dash-kpi" style={{ cursor: 'pointer' }} onClick={() => setFilter('indexed')} title="Klik untuk melihat seluruh halaman yang sudah terindeks Google">
              <div className="dash-kpi-top"><span className="dash-kpi-label">Sudah Terindeks Google</span><span className="dash-kpi-icon"><Icon name="search-check" size={16} /></span></div>
              <strong className="dash-kpi-value">{audit.counts.indexedPass} <span style={{ fontSize: '0.95rem', color: 'var(--accent-bright)' }}>URL</span></strong>
              <small className="dash-kpi-sub">{audit.counts.indexedVerifiedPass ?? 0} PASS · {audit.counts.indexedByImpressions ?? 0} Impresi GSC · {audit.counts.unchecked} Belum dicek</small>
            </div>
            <div className="dash-kpi">
              <div className="dash-kpi-top"><span className="dash-kpi-label">Temuan / Masalah</span><span className="dash-kpi-icon"><Icon name="alert" size={16} /></span></div>
              <strong className="dash-kpi-value">{audit.counts.totalIssues}</strong>
              <small className="dash-kpi-sub">Pada {audit.counts.withIssues} halaman terdeteksi</small>
            </div>
          </section>

          {audit.topQueries.length > 0 && (
            <section className="dash-card">
              <div className="dash-card-head">
                <div>
                  <h3>Keyword Nyata dari Google Search Console (28 Hari)</h3>
                  <p>Data pencarian resmi tanpa angka fiktif.</p>
                </div>
                <span className="src-badge src-live">{audit.topQueries.length} QUERY LIVE</span>
              </div>
              <div className="table-scroll">
                <table className="dash-table">
                  <thead>
                    <tr><th>Keyword / Query</th><th>Klik</th><th>Impresi</th><th>CTR</th><th>Posisi Rata-rata</th></tr>
                  </thead>
                  <tbody>
                    {audit.topQueries.map((q) => (
                      <tr key={q.query}>
                        <td><strong>{q.query}</strong></td>
                        <td>{q.clicks}</td>
                        <td>{q.impressions}</td>
                        <td>{q.ctr}%</td>
                        <td>#{q.position}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          <section className="dash-card">
            <div className="audit-toolbar">
              <div className="audit-pills" role="tablist" aria-label="Filter tipe URL">
                {[
                  { id: 'all', label: `Semua (${audit.counts.total})` },
                  { id: 'indexed', label: `Sudah Terindeks (${audit.counts.indexedPass})` },
                  { id: 'unchecked', label: `Belum Dicek (${uncheckedUrlsCount})` },
                  { id: 'article', label: `Artikel (${audit.counts.article})` },
                  { id: 'service', label: `Jasa (${audit.counts.service})` },
                  { id: 'demo', label: `Demo (${audit.counts.demo})` },
                  { id: 'core', label: `Utama (${audit.counts.core})` },
                  { id: 'issues', label: `Ada Masalah (${audit.counts.withIssues})` },
                  { id: 'not_indexed', label: `Belum Terindeks (${audit.counts.total - audit.counts.indexedPass})` },
                ].map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    role="tab"
                    aria-selected={filter === p.id}
                    className={`audit-pill ${filter === p.id ? 'is-active' : ''}`}
                    onClick={() => setFilter(p.id as FilterKey)}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
              <input
                type="search"
                className="audit-search"
                placeholder="Cari URL, judul, atau kata kunci..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                aria-label="Cari URL atau kata kunci"
              />
            </div>

            <div className="inspect-card-list" style={{ marginTop: 14 }}>
              {filteredUrls.length === 0 ? (
                <p className="muted-sm">Tidak ada URL yang cocok dengan filter ini.</p>
              ) : (
                filteredUrls.map((u) => {
                  const tone = scoreTone(u.seoScore);
                  return (
                    <article key={u.url} className="inspect-card">
                      <div className="inspect-card-head">
                        <div className="inspect-card-url-wrap" style={{ flexWrap: 'wrap' }}>
                          <span className={`audit-score-pill tone-${tone}`}>{u.seoScore}/100</span>
                          <span className="src-badge src-demo">{typeLabel(u.type)}</span>
                          <span className={`src-badge ${u.isIndexed ? 'src-live' : u.gscVerdict === 'FAIL' ? 'src-err' : 'src-off'}`}>
                            {u.gscVerdict === 'PASS' ? 'TERINDEKS (PASS)' : u.gscSeen ? 'TERINDEKS (GSC)' : u.gscVerdict || 'BELUM DICEK'}
                          </span>
                          <a className="inspect-url mono" href={u.url} target="_blank" rel="noreferrer">{u.url}</a>
                        </div>
                        <div className="dash-inline-actions">
                          <button
                            type="button"
                            className="btn btn-outline btn-sm"
                            disabled={checkingUrl === u.url || batchChecking}
                            onClick={() => handleCheckSingle(u)}
                          >
                            {checkingUrl === u.url ? 'Cek...' : 'Cek Indeks'}
                          </button>
                          <a
                            className="btn btn-outline btn-sm"
                            href={u.gscInspectionLink || `https://search.google.com/search-console/inspect?resource_id=${encodeURIComponent(`sc-domain:${activeProject.domain}`)}&url=${encodeURIComponent(u.url)}`}
                            target="_blank"
                            rel="noreferrer"
                          >
                            Buka GSC
                          </a>
                          {u.lockedByIndex || u.isIndexed ? (
                            <span className="src-badge src-live" title="Aturan SEO: halaman yang sudah terindeks Google dikunci & tidak diubah otomatis.">
                              DIKUNCI · TERINDEKS
                            </span>
                          ) : isOnlyUncrawledIssue(u) ? (
                            <span className="src-badge src-off" title="SEO & metadata sudah rapi. Tinggal menunggu Googlebot meng-crawl atau klik Buka GSC → Minta pengindeksan.">
                              Menunggu Crawl Google
                            </span>
                          ) : u.issues.length > 0 && u.type === 'article' ? (
                            <button type="button" className="btn btn-primary btn-sm" onClick={onOpenAutopilot}>
                              Perbaiki AI
                            </button>
                          ) : null}
                        </div>
                      </div>

                      {u.title && <div className="audit-item-title">{u.title}</div>}

                      <div className="inspect-meta-grid">
                        <div>
                          <small>Title / Meta</small>
                          <strong>{u.title ? `${u.title.length} kar` : '—'} · {u.summary ? `${u.summary.length} kar` : '—'}</strong>
                        </div>
                        <div>
                          <small>Cover Alt</small>
                          <strong>{u.coverUrl ? (u.coverAlt ? `${u.coverAlt.split(/\s+/).length} kata` : 'Kosong') : '—'}</strong>
                        </div>
                        <div>
                          <small>GSC Impresi / Klik</small>
                          <strong>{u.impressions !== null ? `${u.impressions} imp · ${u.clicks} klik` : '—'}</strong>
                        </div>
                        <div>
                          <small>Posisi Rata-rata</small>
                          <strong>{u.position !== null ? `#${u.position} (${u.ctr}%)` : '—'}</strong>
                        </div>
                      </div>

                      {u.issues.length > 0 && (
                        <ul className="audit-issues-list">
                          {u.issues.map((iss, idx) => (
                            <li key={idx} className={`iss-${iss.severity}`}>
                              {iss.severity === 'high' ? '🔴' : iss.severity === 'medium' ? '🟡' : 'ℹ️'} {iss.text}
                            </li>
                          ))}
                        </ul>
                      )}
                    </article>
                  );
                })
              )}
            </div>
          </section>
        </>
      )}
    </div>
  );
};
