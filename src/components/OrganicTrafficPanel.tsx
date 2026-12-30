import React, { useEffect, useState } from 'react';
import { Icon } from './Icons';
import { ApiError, phase3Api, type TrafficIntelligenceResponse, type WebsiteProject } from '../lib/api';

interface OrganicTrafficPanelProps {
  activeProject: WebsiteProject | null;
  onOpenProjects: () => void;
  onOpenSettings: () => void;
}

function formatDelta(val: number | null, suffix = '') {
  if (val === null || !Number.isFinite(val)) return '—';
  const sign = val > 0 ? '+' : '';
  return `${sign}${val.toFixed(1)}${suffix}`;
}

export const OrganicTrafficPanel: React.FC<OrganicTrafficPanelProps> = ({ activeProject, onOpenProjects, onOpenSettings }) => {
  const [data, setData] = useState<TrafficIntelligenceResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = async (projectId: string, refresh = false) => {
    setLoading(true);
    setError(null);
    try {
      setData(await phase3Api.trafficIntelligence(projectId, refresh));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal memuat Organic Traffic Intelligence.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setData(null);
    if (!activeProject) return;
    load(activeProject.id);
  }, [activeProject?.id]);

  if (!activeProject) {
    return (
      <section className="dash-card">
        <div className="dash-empty-inner">
          <Icon name="trending-up" size={26} />
          <p>Pilih proyek website terlebih dahulu untuk menganalisis trafik organik.</p>
          <button type="button" className="btn btn-primary btn-sm" onClick={onOpenProjects}>Buka Website Projects</button>
        </div>
      </section>
    );
  }

  const ins = data?.insights;

  return (
    <div className="dash-stack">
      <section className="dash-card">
        <div className="dash-card-head">
          <div>
            <h3>Organic Traffic Intelligence — <span className="mono">{activeProject.domain}</span></h3>
            <p>Perbandingan 28 hari, peluang striking distance, dan optimasi CTR berbasis data resmi GSC.</p>
          </div>
          <span className={`src-badge ${data?.dataStatus === 'LIVE' ? 'src-live' : 'src-off'}`}>
            {loading ? 'LOADING' : data?.dataStatus === 'LIVE' ? 'LIVE GSC' : data?.status || 'NOT CONNECTED'}
          </span>
        </div>

        {error && <div className="alert-box alert-error" role="alert"><Icon name="x" size={16} /><span>{error}</span></div>}

        {data && data.dataStatus !== 'LIVE' && (
          <div className="alert-box alert-warning">
            <Icon name="lock" size={16} />
            <div>
              <strong>Data trafik organik live belum tersedia.</strong>
              <p>{data.message || 'Hubungkan Google Search Console terlebih dahulu. Tidak ada data simulasi yang ditampilkan sebagai data live.'}</p>
              <div style={{ marginTop: 8 }}>
                <button type="button" className="btn btn-outline btn-sm" onClick={onOpenSettings}>Buka Pengaturan Google</button>
              </div>
            </div>
          </div>
        )}

        {ins && data?.period && (
          <>
            <div className="quota-strip">
              <span>Periode Kini: <strong>{data.period.current.startDate} – {data.period.current.endDate}</strong></span>
              <span>Periode Pembanding: <strong>{data.period.previous.startDate} – {data.period.previous.endDate}</strong></span>
              <button type="button" className="btn btn-outline btn-sm" onClick={() => load(activeProject.id, true)}>Muat Ulang</button>
            </div>

            <section className="dash-kpi-grid">
              <article className="dash-kpi">
                <h3>Clicks (28d)</h3>
                <p className="dash-kpi-val">{ins.currentSummary.clicks.toLocaleString('id-ID')}</p>
                <small>Delta: {formatDelta(ins.delta.clicksPct, '%')}</small>
              </article>
              <article className="dash-kpi">
                <h3>Impressions (28d)</h3>
                <p className="dash-kpi-val">{ins.currentSummary.impressions.toLocaleString('id-ID')}</p>
                <small>Delta: {formatDelta(ins.delta.impressionsPct, '%')}</small>
              </article>
              <article className="dash-kpi">
                <h3>Average CTR</h3>
                <p className="dash-kpi-val">{(ins.currentSummary.ctr * 100).toFixed(2)}%</p>
                <small>Delta: {formatDelta(ins.delta.ctrDelta * 100, ' pp')}</small>
              </article>
              <article className="dash-kpi">
                <h3>Average Position</h3>
                <p className="dash-kpi-val">{ins.currentSummary.position ? ins.currentSummary.position.toFixed(1) : '—'}</p>
                <small>Delta: {formatDelta(ins.delta.positionDelta)}</small>
              </article>
            </section>
          </>
        )}
      </section>

      {ins && (
        <div className="dash-two-col">
          <section className="dash-card">
            <div className="dash-card-head">
              <div><h3>Striking Distance (Posisi 5–20)</h3><p>Query berimpresi tinggi yang dekat halaman pertama.</p></div>
              <span className="src-badge src-live">{ins.strikingDistance.length}</span>
            </div>
            {ins.strikingDistance.length === 0 ? <p className="muted-sm">Belum ada query pada rentang posisi 5–20.</p> : (
              <div className="table-scroll">
                <table className="dash-table">
                  <thead><tr><th>Query</th><th>Impr.</th><th>Clicks</th><th>Pos.</th></tr></thead>
                  <tbody>
                    {ins.strikingDistance.map((r) => (
                      <tr key={r.query}><td>{r.query}</td><td>{r.impressions}</td><td>{r.clicks}</td><td>{r.position}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="dash-card">
            <div className="dash-card-head">
              <div><h3>Peluang Optimasi CTR</h3><p>Top 10 dengan CTR di bawah ekspektasi posisi.</p></div>
              <span className="src-badge src-demo">{ins.ctrOpportunities.length}</span>
            </div>
            {ins.ctrOpportunities.length === 0 ? <p className="muted-sm">Tidak ada peluang CTR di bawah ambang saat ini.</p> : (
              <div className="table-scroll">
                <table className="dash-table">
                  <thead><tr><th>Query</th><th>Impr.</th><th>CTR</th><th>Pos.</th></tr></thead>
                  <tbody>
                    {ins.ctrOpportunities.map((r) => (
                      <tr key={r.query}><td>{r.query}</td><td>{r.impressions}</td><td>{(r.ctr * 100).toFixed(2)}%</td><td>{r.position}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
};
