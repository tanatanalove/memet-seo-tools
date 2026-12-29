import React, { useState } from 'react';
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

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (newPassword.length < 10) {
      setError('Password baru harus minimal 10 karakter.');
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
            <label className="field" htmlFor="pw-current">
              <span>Password Saat Ini</span>
              <input
                id="pw-current"
                name="currentPassword"
                type="password"
                autoComplete="current-password"
                required
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
              />
            </label>
            <label className="field" htmlFor="pw-new">
              <span>Password Baru (min. 10 karakter)</span>
              <input
                id="pw-new"
                name="newPassword"
                type="password"
                autoComplete="new-password"
                required
                minLength={10}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
              />
            </label>
            <label className="field" htmlFor="pw-confirm">
              <span>Konfirmasi Password Baru</span>
              <input
                id="pw-confirm"
                name="confirmPassword"
                type="password"
                autoComplete="new-password"
                required
                minLength={10}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
              />
            </label>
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
