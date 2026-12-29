import React, { useEffect, useState } from 'react';
import { BrandLogo } from '../components/BrandLogo';
import { Icon } from '../components/Icons';
import { api, ApiError, type SessionResponse } from '../lib/api';

interface LoginPageProps {
  onSuccess: (session: SessionResponse) => void;
  onNavigateHome: () => void;
  initialNotice?: string | null;
}

export const LoginPage: React.FC<LoginPageProps> = ({ onSuccess, onNavigateHome, initialNotice }) => {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [authReady, setAuthReady] = useState<boolean | null>(null);

  useEffect(() => {
    document.title = 'Login Workspace — MEMET SEO TOOLS';
    let mounted = true;
    api.health()
      .then((h) => { if (mounted) setAuthReady(h.authBootstrapped); })
      .catch(() => { if (mounted) setAuthReady(null); });
    return () => { mounted = false; };
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setErrorCode(null);
    setSubmitting(true);
    try {
      const session = await api.login(username.trim(), password);
      setPassword('');
      onSuccess(session);
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
        setErrorCode(err.code);
      } else {
        setError('Tidak dapat terhubung ke server autentikasi. Periksa koneksi Anda.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="auth-shell">
      <div className="auth-bg-glow" aria-hidden="true" />
      <div className="auth-container">
        <header className="auth-topbar">
          <button type="button" className="brand-btn" onClick={onNavigateHome}>
            <BrandLogo />
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onNavigateHome}>
            Kembali ke Beranda
          </button>
        </header>

        <main className="auth-grid">
          <section className="auth-info">
            <p className="eyebrow">PRIVATE WORKSPACE · PHASE 2</p>
            <h1>Masuk ke Pusat Kendali SEO Anda.</h1>
            <p>
              Akses manajemen proyek website, integrasi Google Search Console (read-only), dan fondasi analitik organik dengan sesi server-side terenkripsi.
            </p>
            <ul className="auth-security-list">
              <li><Icon name="shield-check" size={16} /> <span>Password hashing PBKDF2-SHA256 &amp; sesi HttpOnly Secure Cookie</span></li>
              <li><Icon name="lock" size={16} /> <span>Perlindungan CSRF, Origin check &amp; rate limiting login</span></li>
              <li><Icon name="check" size={16} /> <span>Tidak ada registrasi publik — khusus pemilik workspace</span></li>
            </ul>
          </section>

          <section className="auth-card" aria-labelledby="login-heading">
            <div className="auth-card-head">
              <h2 id="login-heading">Login Workspace</h2>
              <p>Masukkan kredensial pemilik sistem Anda.</p>
            </div>

            {initialNotice && (
              <div className="alert-box alert-success" role="status">
                <Icon name="check" size={16} />
                <span>{initialNotice}</span>
              </div>
            )}

            {authReady === false && !error && (
              <div className="alert-box alert-warning" role="status">
                <Icon name="lock" size={16} />
                <div>
                  <strong>Akun admin belum diinisialisasi.</strong>
                  <p>
                    Pemilik sistem perlu menjalankan <code>wrangler secret put ADMIN_BOOTSTRAP_PASSWORD</code> atau <code>ADMIN_BOOTSTRAP_HASH</code> pada Worker <code>memet-seo-api</code> sebelum login pertama.
                  </p>
                </div>
              </div>
            )}

            {error && (
              <div className="alert-box alert-error" role="alert">
                <Icon name="x" size={16} />
                <div>
                  <strong>{errorCode === 'RATE_LIMITED' ? 'Terlalu Banyak Percobaan' : errorCode === 'AUTH_NOT_BOOTSTRAPPED' ? 'Bootstrap Diperlukan' : 'Login Gagal'}</strong>
                  <p>{error}</p>
                </div>
              </div>
            )}

            <form className="auth-form" onSubmit={handleSubmit} noValidate>
              <div className="field">
                <label htmlFor="login-username">Username</label>
                <input
                  id="login-username"
                  name="username"
                  type="text"
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  required
                  placeholder="Masukkan username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                />
              </div>

              <div className="field">
                <label htmlFor="login-password">Password</label>
                <div className="password-wrap">
                  <input
                    id="login-password"
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    required
                    placeholder="Masukkan password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                  <button
                    type="button"
                    className="pw-toggle"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Sembunyikan password' : 'Tampilkan password'}
                  >
                    {showPassword ? 'Tutup' : 'Lihat'}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                className="btn btn-primary btn-full btn-lg"
                disabled={submitting || !username.trim() || !password}
              >
                <span>{submitting ? 'Memverifikasi...' : 'Masuk ke Dashboard'}</span>
                {!submitting && <Icon name="arrow-right" size={16} />}
              </button>
            </form>

            <p className="auth-footnote">
              Sesi berakhir otomatis dalam 24 jam. Ganti password secara berkala di menu <strong>Settings</strong> untuk mencabut seluruh sesi lama.
            </p>
          </section>
        </main>
      </div>
    </div>
  );
};
