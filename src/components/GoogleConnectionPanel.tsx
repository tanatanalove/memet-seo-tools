import React, { useEffect, useState } from 'react';
import { Icon } from './Icons';
import { api, ApiError, type GoogleProperty, type GoogleStatusResponse, type WebsiteProject } from '../lib/api';

interface GoogleConnectionPanelProps {
  activeProject: WebsiteProject | null;
  onRefreshAll: () => Promise<void>;
}

export const GoogleConnectionPanel: React.FC<GoogleConnectionPanelProps> = ({ activeProject, onRefreshAll }) => {
  const [status, setStatus] = useState<GoogleStatusResponse | null>(null);
  const [properties, setProperties] = useState<GoogleProperty[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const s = await api.googleStatus();
      setStatus(s);
      if (s.connected) {
        const p = await api.googleProperties();
        setProperties(p.properties || []);
      } else {
        setProperties([]);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal membaca status Google Search Console.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleConnect = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await api.googleOAuthStart();
      window.location.href = res.authUrl;
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal memulai OAuth Google.');
      setBusy(false);
    }
  };

  const handleDisconnect = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.googleDisconnect();
      setNotice('Koneksi Google Search Console diputus dan token terenkripsi telah dihapus.');
      await load();
      await onRefreshAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal memutus koneksi Google.');
    } finally {
      setBusy(false);
    }
  };

  const handleSelectProperty = async (siteUrl: string) => {
    setBusy(true);
    setError(null);
    try {
      await api.googleSelectProperty(siteUrl, activeProject?.id || null);
      setNotice(`Property GSC ${siteUrl} dipilih.`);
      await load();
      await onRefreshAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal menyimpan pilihan property.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="dash-card">
      <div className="dash-card-head">
        <div>
          <h3>Google Search Console (Read-Only)</h3>
          <p>Fondasi OAuth 2.0 resmi tanpa meminta atau menyimpan password Google Anda.</p>
        </div>
        <span className={`src-badge ${status?.connected ? 'src-live' : 'src-off'}`}>
          {loading ? 'CHECKING' : status?.connected ? 'CONNECTED' : status?.configured ? 'NOT CONNECTED' : 'OAUTH NOT CONFIGURED'}
        </span>
      </div>

      {error && <div className="alert-box alert-error" role="alert"><Icon name="x" size={16} /><span>{error}</span></div>}
      {notice && <div className="alert-box alert-success" role="status"><Icon name="check" size={16} /><span>{notice}</span></div>}

      {status && !status.configured && (
        <div className="dash-stack-sm">
          <div className="info-callout">
            <Icon name="lock" size={16} />
            <p>
              <strong>OAuth belum dikonfigurasi pada backend.</strong> Sistem tidak menampilkan kredensial maupun property palsu. Scope yang disiapkan: <code>{status.scopes?.[0]}</code>.
            </p>
          </div>
          <div className="setup-box">
            <h4>Secret Backend yang Dibutuhkan</h4>
            <ul>
              {(status.missingSecrets || []).map((s) => (
                <li key={s}><code className="mono">{s}</code></li>
              ))}
            </ul>
            <h4>Redirect URI Resmi</h4>
            <p><code className="mono">{status.redirectUri}</code></p>
            <h4>Langkah Setup Pemilik Sistem</h4>
            <ol>
              {(status.setupInstructions || []).map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
          </div>
        </div>
      )}

      {status && status.configured && !status.connected && (
        <div className="dash-stack-sm">
          <p className="muted-sm">
            Kredensial OAuth server siap. Klik tombol di bawah untuk memberi izin <strong>read-only</strong> ke properti Google Search Console milik Anda.
          </p>
          <div className="dash-inline-actions">
            <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={handleConnect}>
              {busy ? 'Mengarahkan...' : 'Hubungkan Google Search Console'}
            </button>
          </div>
        </div>
      )}

      {status && status.connected && (
        <div className="dash-stack-sm">
          <p className="muted-sm">
            Property terpilih: <strong className="mono">{status.selectedProperty || 'Belum dipilih'}</strong>
          </p>
          {properties.length > 0 ? (
            <div className="gsc-props-list">
              {properties.map((prop) => (
                <div key={prop.siteUrl} className="gsc-prop-row">
                  <div>
                    <strong className="mono">{prop.siteUrl}</strong>
                    <small>{prop.permissionLevel}</small>
                  </div>
                  <button
                    type="button"
                    className={`btn btn-sm ${status.selectedProperty === prop.siteUrl ? 'btn-primary' : 'btn-outline'}`}
                    disabled={busy || status.selectedProperty === prop.siteUrl}
                    onClick={() => handleSelectProperty(prop.siteUrl)}
                  >
                    {status.selectedProperty === prop.siteUrl ? 'Dipilih' : 'Pilih'}
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <p className="muted-sm">Tidak ada property yang ditemukan pada akun Google ini.</p>
          )}
          <div className="dash-inline-actions">
            <button type="button" className="btn btn-danger btn-sm" disabled={busy} onClick={handleDisconnect}>
              Putuskan Koneksi Google
            </button>
          </div>
        </div>
      )}
    </section>
  );
};
