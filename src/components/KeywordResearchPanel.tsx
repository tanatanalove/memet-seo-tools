import React, { useEffect, useState } from 'react';
import { Icon } from './Icons';
import {
  ApiError,
  phase3Api,
  type KeywordCluster,
  type KeywordItem,
  type KeywordStatusResponse,
  type WebsiteProject,
} from '../lib/api';

interface KeywordResearchPanelProps {
  activeProject: WebsiteProject | null;
  initialMode?: 'research' | 'cluster';
  onOpenProjects: () => void;
  onOpenSettings: () => void;
}

export const KeywordResearchPanel: React.FC<KeywordResearchPanelProps> = ({
  activeProject,
  initialMode = 'research',
  onOpenProjects,
  onOpenSettings,
}) => {
  const [mode, setMode] = useState<'research' | 'cluster'>(initialMode);
  const [status, setStatus] = useState<KeywordStatusResponse | null>(null);
  const [seed, setSeed] = useState('');
  const [clusterInput, setClusterInput] = useState('');
  const [items, setItems] = useState<KeywordItem[]>([]);
  const [clusters, setClusters] = useState<KeywordCluster[]>([]);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => { setMode(initialMode); }, [initialMode]);

  useEffect(() => {
    setStatus(null);
    setItems([]);
    setClusters([]);
    setInfoMsg(null);
    if (!activeProject) return;
    phase3Api.keywordStatus(activeProject.id).then(setStatus).catch(() => undefined);
  }, [activeProject?.id]);

  const handleResearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProject) return;
    setBusy(true); setError(null); setInfoMsg(null);
    try {
      const res = await phase3Api.keywordResearch(activeProject.id, seed.trim());
      setItems(res.items || []);
      setClusters(res.clusters || []);
      if (res.status === 'PROVIDER_NOT_CONFIGURED') {
        setInfoMsg(res.message || 'Provider DataForSEO belum dikonfigurasi.');
      } else if (res.cached) {
        setInfoMsg('Hasil dimuat dari cache KV 7 hari (menghemat biaya API).');
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal menjalankan riset keyword.');
    } finally {
      setBusy(false);
    }
  };

  const handleGscMine = async () => {
    if (!activeProject) return;
    setBusy(true); setError(null); setInfoMsg(null);
    try {
      const res = await phase3Api.keywordGscMining(activeProject.id);
      setItems(res.items || []);
      setClusters(res.clusters || []);
      if (res.dataStatus !== 'LIVE') {
        setInfoMsg(`GSC Query Mining belum aktif (${res.status}). Hubungkan Google Search Console di menu Settings.`);
      } else {
        setInfoMsg(`Berhasil menambang ${res.items.length} query nyata dari GSC (${res.startDate} s.d. ${res.endDate}).`);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal menambang query GSC.');
    } finally {
      setBusy(false);
    }
  };

  const handleCluster = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProject) return;
    const list = clusterInput.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
    if (list.length === 0) { setError('Masukkan minimal 1 keyword per baris.'); return; }
    setBusy(true); setError(null); setInfoMsg(null);
    try {
      const res = await phase3Api.keywordCluster(activeProject.id, list);
      setClusters(res.clusters || []);
      setInfoMsg(res.note);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal mengelompokkan keyword.');
    } finally {
      setBusy(false);
    }
  };

  if (!activeProject) {
    return (
      <section className="dash-card">
        <div className="dash-empty-inner">
          <Icon name="sparkles" size={26} />
          <p>Pilih proyek website terlebih dahulu untuk riset &amp; clustering keyword.</p>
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
            <h3>{mode === 'cluster' ? 'Keyword Clustering' : 'Advanced Keyword Research'} — <span className="mono">{activeProject.domain}</span></h3>
            <p>Volume, CPC &amp; KD hanya dari provider nyata (DataForSEO). Zero angka fiktif.</p>
          </div>
          <span className={`src-badge ${status?.dataForSeoConfigured ? 'src-live' : 'src-off'}`}>
            {status?.providerStatus || 'PROVIDER_NOT_CONFIGURED'}
          </span>
        </div>

        <div className="dash-inline-actions">
          <button type="button" className={`btn btn-sm ${mode === 'research' ? 'btn-primary' : 'btn-outline'}`} onClick={() => setMode('research')}>
            Riset &amp; GSC Mining
          </button>
          <button type="button" className={`btn btn-sm ${mode === 'cluster' ? 'btn-primary' : 'btn-outline'}`} onClick={() => setMode('cluster')}>
            Clustering Manual (Offline)
          </button>
          <button type="button" className="btn btn-outline btn-sm" onClick={onOpenSettings}>
            Status GSC
          </button>
        </div>

        {status?.dailyBudget && (
          <div className="quota-strip">
            <span>Budget API Keyword Harian: <strong>{status.dailyBudget.used} / {status.dailyBudget.cap}</strong></span>
            <span>GSC Query Mining: <strong>{status.gscMiningReady ? 'READY' : status.gscStatus}</strong></span>
          </div>
        )}

        {error && <div className="alert-box alert-error" role="alert"><Icon name="x" size={16} /><span>{error}</span></div>}
        {infoMsg && <div className="alert-box alert-warning" role="status"><Icon name="lock" size={16} /><span>{infoMsg}</span></div>}

        {mode === 'research' ? (
          <form className="tool-action-bar" onSubmit={handleResearch}>
            <div className="field tool-url-field">
              <label htmlFor="kw-seed">Seed Keyword</label>
              <input
                id="kw-seed"
                name="seedKeyword"
                type="text"
                placeholder="contoh: jasa pembuatan website"
                value={seed}
                onChange={(e) => setSeed(e.target.value)}
              />
            </div>
            <div className="dash-inline-actions">
              <button type="submit" className="btn btn-primary" disabled={busy || seed.trim().length < 2}>
                {busy ? 'Memproses...' : 'Riset (DataForSEO)'}
              </button>
              <button type="button" className="btn btn-outline" disabled={busy} onClick={handleGscMine}>
                Mine Query GSC
              </button>
            </div>
          </form>
        ) : (
          <form className="auth-form" onSubmit={handleCluster}>
            <div className="field">
              <label htmlFor="kw-cluster-list">Daftar Keyword (1 per baris, maks 100 — deterministik tanpa API berbayar)</label>
              <textarea
                id="kw-cluster-list"
                name="keywords"
                rows={5}
                placeholder={'jasa pembuatan website\nbiaya pembuatan website perusahaan\ncara memilih jasa website\nwebsite sekolah ppdb'}
                value={clusterInput}
                onChange={(e) => setClusterInput(e.target.value)}
              />
            </div>
            <div className="dash-inline-actions">
              <button type="submit" className="btn btn-primary" disabled={busy}>
                {busy ? 'Mengelompokkan...' : 'Kelompokkan Keyword'}
              </button>
            </div>
          </form>
        )}
      </section>

      {items.length > 0 && (
        <section className="dash-card">
          <div className="dash-card-head">
            <div><h3>Hasil Keyword ({items.length})</h3><p>Termasuk klasifikasi search intent &amp; penanda long-tail.</p></div>
          </div>
          <div className="table-scroll">
            <table className="dash-table">
              <thead>
                <tr><th>Keyword</th><th>Intent</th><th>Volume</th><th>CPC</th><th>KD</th><th>Long-tail</th><th>Sumber</th></tr>
              </thead>
              <tbody>
                {items.map((it) => (
                  <tr key={it.keyword}>
                    <td className="mono">{it.keyword}</td>
                    <td>{it.intent}</td>
                    <td>{it.searchVolume ?? '—'}</td>
                    <td>{it.cpc ?? '—'}</td>
                    <td>{it.keywordDifficulty ?? '—'}</td>
                    <td>{it.isLongTail ? 'Ya' : 'Tidak'}</td>
                    <td>{it.source}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {clusters.length > 0 && (
        <section className="dash-card">
          <div className="dash-card-head">
            <div><h3>Cluster Topik ({clusters.length})</h3><p>Pengelompokan semantik berbasis kemiripan topik.</p></div>
          </div>
          <div className="projects-grid">
            {clusters.map((c) => (
              <article key={c.clusterId} className="project-card">
                <div className="project-card-top">
                  <div>
                    <h4>{c.label}</h4>
                    <span className="mono">{c.primaryKeyword}</span>
                  </div>
                  <span className="src-badge src-demo">{c.intent} · {c.count}</span>
                </div>
                <ul className="compact-list">
                  {c.keywords.slice(0, 8).map((k) => (
                    <li key={k.keyword}>{k.keyword}</li>
                  ))}
                </ul>
              </article>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};
