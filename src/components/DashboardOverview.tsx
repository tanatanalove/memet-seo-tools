import React from 'react';
import { Icon } from './Icons';
import type { DashboardOverviewResponse, OverviewMetric } from '../lib/api';

interface DashboardOverviewProps {
  data: DashboardOverviewResponse | null;
  loading: boolean;
  onNavigate: (tab: string) => void;
}

function renderSourceBadge(source: OverviewMetric['source']) {
  if (source === 'LIVE') return <span className="src-badge src-live">LIVE</span>;
  if (source === 'DEMO') return <span className="src-badge src-demo">DEMO</span>;
  return <span className="src-badge src-off">NOT CONNECTED</span>;
}

export const DashboardOverview: React.FC<DashboardOverviewProps> = ({ data, loading, onNavigate }) => {
  if (loading && !data) {
    return (
      <div className="dash-card dash-empty">
        <p>Memuat ringkasan workspace...</p>
      </div>
    );
  }

  const m = data?.metrics;
  const cards: Array<{ key: string; title: string; metric?: OverviewMetric; icon: string }> = [
    { key: 'totalWebsites', title: 'Total Registered Websites', metric: m?.totalWebsites, icon: 'globe' },
    { key: 'totalUrlsDiscovered', title: 'Total URLs Discovered', metric: m?.totalUrlsDiscovered, icon: 'layers' },
    { key: 'indexedUrls', title: 'Indexed URLs', metric: m?.indexedUrls, icon: 'search-check' },
    { key: 'notIndexedUrls', title: 'Not Indexed URLs', metric: m?.notIndexedUrls, icon: 'shield-check' },
    { key: 'organicClicks', title: 'Organic Clicks', metric: m?.organicClicks, icon: 'trending-up' },
    { key: 'organicImpressions', title: 'Organic Impressions', metric: m?.organicImpressions, icon: 'bar-chart' },
    { key: 'averageCtr', title: 'Average CTR', metric: m?.averageCtr, icon: 'target' },
    { key: 'averagePosition', title: 'Average Position', metric: m?.averagePosition, icon: 'sparkles' },
  ];

  const gscBannerText =
    data?.gscStatus === 'CONNECTED'
      ? 'Google Search Console terhubung dalam mode read-only.'
      : data?.gscStatus === 'OAUTH_NOT_CONFIGURED'
        ? 'Google OAuth belum dikonfigurasi pada backend. Metrik pencarian tetap berlabel NOT CONNECTED — tidak ada angka palsu yang ditampilkan.'
        : 'Akun Google Search Console belum dihubungkan. Hubungkan di menu Settings untuk menarik data resmi.';

  return (
    <div className="dash-stack">
      <div className="dash-banner">
        <div className="dash-banner-info">
          <span className={`src-badge ${data?.gscStatus === 'CONNECTED' ? 'src-live' : 'src-off'}`}>
            {data?.gscStatus === 'CONNECTED' ? 'GSC CONNECTED' : 'GSC NOT CONNECTED'}
          </span>
          <p>{gscBannerText}</p>
        </div>
        <button type="button" className="btn btn-outline btn-sm" onClick={() => onNavigate('settings')}>
          Kelola Koneksi Google
        </button>
      </div>

      <section className="dash-kpi-grid" aria-label="Metrik ringkasan SEO">
        {cards.map((c) => (
          <article key={c.key} className="dash-kpi">
            <div className="dash-kpi-top">
              <span className="dash-kpi-icon"><Icon name={c.icon} size={16} /></span>
              {c.metric && renderSourceBadge(c.metric.source)}
            </div>
            <h3>{c.title}</h3>
            <p className="dash-kpi-val">
              {c.metric?.value === null || c.metric?.value === undefined ? '—' : c.metric.value}
            </p>
            <small>{c.metric?.label || 'Belum terhubung'}</small>
          </article>
        ))}
      </section>

      <div className="dash-two-col">
        <section className="dash-card">
          <div className="dash-card-head">
            <div>
              <h3>Keyword Opportunities</h3>
              <p>Rekomendasi kata kunci potensial berdasarkan data nyata.</p>
            </div>
            {m?.keywordOpportunities ? renderSourceBadge(m.keywordOpportunities.source) : <span className="src-badge src-off">NOT CONNECTED</span>}
          </div>
          <div className="dash-empty-inner">
            <Icon name="sparkles" size={24} />
            <p>
              {m?.keywordOpportunities?.source === 'LIVE'
                ? `Ditemukan ${m.keywordOpportunities.value} peluang dari data GSC 28 hari (${m.keywordOpportunities.label}).`
                : 'Belum ada data keyword live yang ditarik. Buka Organic Traffic atau Keyword Research untuk melihat peluang dari data GSC nyata.'}
            </p>
            <div className="dash-inline-actions">
              <button type="button" className="btn btn-primary btn-sm" onClick={() => onNavigate('organic-traffic')}>
                Buka Organic Traffic
              </button>
              <button type="button" className="btn btn-outline btn-sm" onClick={() => onNavigate('keyword-research')}>
                Keyword Research
              </button>
            </div>
          </div>
        </section>

        <section className="dash-card">
          <div className="dash-card-head">
            <div>
              <h3>Recent SEO Activity</h3>
              <p>Log aktivitas server-side autentik dari workspace Anda.</p>
            </div>
            <span className="src-badge src-live">LIVE</span>
          </div>
          {data?.recentActivity && data.recentActivity.length > 0 ? (
            <ul className="activity-list">
              {data.recentActivity.map((item) => (
                <li key={item.id}>
                  <span className="activity-dot" aria-hidden="true" />
                  <div>
                    <strong>{item.detail}</strong>
                    <small>{item.action} · {new Date(item.ts).toLocaleString('id-ID')}</small>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted-sm">Belum ada aktivitas tercatat.</p>
          )}
        </section>
      </div>
    </div>
  );
};
