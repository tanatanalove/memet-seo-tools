import React, { useEffect, useState } from 'react';
import { Icon } from './Icons';
import { GoogleConnectionPanel } from './GoogleConnectionPanel';
import { api, ApiError, type AuthUser, type WebsiteProject } from '../lib/api';

interface DashboardSettingsProps {
  user: AuthUser;
  expiresAt: string | null;
  activeProject: WebsiteProject | null;
  onPasswordChanged: (message: string) => void;
  onRefreshAll: () => Promise<void>;
}

export const DashboardSettings: React.FC<DashboardSettingsProps> = ({
  user,
  expiresAt,
  activeProject,
  onPasswordChanged,
  onRefreshAll,
}) => {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [gscBanner, setGscBanner] = useState<{ kind: 'success' | 'warning' | 'error'; text: string } | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const gscResult = params.get('gsc');
    if (!gscResult) return;
    if (gscResult === 'connected') {
      setGscBanner({ kind: 'success', text: 'Google Search Console (read-only) berhasil terhubung. Silakan pilih property untuk proyek Anda.' });
    } else if (gscResult === 'denied') {
      setGscBanner({ kind: 'warning', text: 'Otorisasi Google Search Console dibatalkan oleh pengguna.' });
    } else if (gscResult === 'error') {
      setGscBanner({ kind: 'error', text: 'Terjadi kesalahan saat menukar kode OAuth Google. Periksa konfigurasi Client ID, Secret, dan Redirect URI.' });
    }
    params.delete('gsc');
    const clean = params.toString();
    const nextUrl = `${window.location.pathname}${clean ? `?${clean}` : ''}`;
    window.history.replaceState({}, '', nextUrl);
  }, []);

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (newPassword.length < 12) {
      setError('Password baru harus minimal 12 karakter.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Konfirmasi password baru tidak cocok.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await api.changePassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      onPasswordChanged(res.message);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal memperbarui password.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="dash-stack">
      {gscBanner && (
        <div
          className={`alert-box ${gscBanner.kind === 'success' ? 'alert-success' : gscBanner.kind === 'warning' ? 'alert-warning' : 'alert-error'}`}
          role={gscBanner.kind === 'error' ? 'alert' : 'status'}
        >
          <Icon name={gscBanner.kind === 'success' ? 'check' : gscBanner.kind === 'warning' ? 'lock' : 'x'} size={16} />
          <span>{gscBanner.text}</span>
        </div>
      )}
      <GoogleConnectionPanel activeProject={activeProject} onRefreshAll={onRefreshAll} />

      <div className="dash-two-col">
        <section className="dash-card">
          <div className="dash-card-head">
            <div>
              <h3>Ubah Password</h3>
              <p>Seluruh sesi aktif akan dicabut otomatis setelah password diperbarui.</p>
            </div>
            <span className="src-badge src-live">PBKDF2-SHA256</span>
          </div>

          {error && (
            <div className="alert-box alert-error" role="alert">
              <Icon name="x" size={16} />
              <span>{error}</span>
            </div>
          )}

          <form className="auth-form" onSubmit={handlePasswordSubmit}>
            <input
              type="text"
              name="username"
              autoComplete="username"
              value={user.username}
              readOnly
              hidden
              aria-hidden="true"
            />
            <div className="field">
              <label htmlFor="pw-current">Password Saat Ini</label>
              <input
                id="pw-current"
                name="currentPassword"
                type="password"
                autoComplete="current-password"
                required
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="pw-new">Password Baru (min. 12 karakter)</label>
              <input
                id="pw-new"
                name="newPassword"
                type="password"
                autoComplete="new-password"
                required
                minLength={12}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="pw-confirm">Konfirmasi Password Baru</label>
              <input
                id="pw-confirm"
                name="confirmPassword"
                type="password"
                autoComplete="new-password"
                required
                minLength={12}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
              />
            </div>
            <button type="submit" className="btn btn-primary" disabled={submitting}>
              {submitting ? 'Memperbarui...' : 'Perbarui Password & Logout Semua Sesi'}
            </button>
          </form>
        </section>

        <section className="dash-card">
          <div className="dash-card-head">
            <div>
              <h3>Informasi Akun &amp; Sesi</h3>
              <p>Detail autentikasi server-side aktif.</p>
            </div>
          </div>
          <dl className="project-meta single-col">
            <div><dt>Username</dt><dd className="mono">{user.username}</dd></div>
            <div><dt>Role</dt><dd>{user.role}</dd></div>
            <div><dt>ID Akun</dt><dd className="mono">{user.id}</dd></div>
            <div><dt>Sesi Berakhir</dt><dd>{expiresAt ? new Date(expiresAt).toLocaleString('id-ID') : '—'}</dd></div>
            <div><dt>Mekanisme Sesi</dt><dd>HttpOnly Secure Cookie + SameSite=Lax + CSRF Token</dd></div>
            <div><dt>Isolasi Backend</dt><dd className="mono">memet-seo-api · MEMET_SEO_KV</dd></div>
          </dl>
        </section>
      </div>
    </div>
  );
};
