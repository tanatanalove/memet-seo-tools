import React, { useState } from 'react';
import { Icon } from './Icons';
import { Modal } from './Modal';
import { api, ApiError, type WebsiteProject } from '../lib/api';

interface ProjectsManagerProps {
  projects: WebsiteProject[];
  activeProjectId: string | null;
  onRefresh: () => Promise<void>;
  onOpenSettings: () => void;
}

export const ProjectsManager: React.FC<ProjectsManagerProps> = ({
  projects,
  activeProjectId,
  onRefresh,
  onOpenSettings,
}) => {
  const [name, setName] = useState('');
  const [domain, setDomain] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<WebsiteProject | null>(null);
  const [deleting, setDeleting] = useState(false);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setSubmitting(true);
    try {
      const res = await api.createProject(name.trim(), domain.trim());
      setName('');
      setDomain('');
      setNotice(`Proyek "${res.project.name}" (${res.project.domain}) berhasil ditambahkan. Crawling otomatis tetap nonaktif sampai Anda memberi izin.`);
      await onRefresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal menambahkan proyek website.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSelect = async (project: WebsiteProject) => {
    setError(null);
    try {
      await api.selectProject(project.id);
      setNotice(`Proyek aktif diganti ke ${project.name} (${project.domain}).`);
      await onRefresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal mengganti proyek aktif.');
    }
  };

  const handleDeleteConfirm = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setError(null);
    try {
      await api.deleteProject(deleteTarget.id);
      setNotice(`Proyek "${deleteTarget.name}" (${deleteTarget.domain}) telah dihapus.`);
      setDeleteTarget(null);
      await onRefresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal menghapus proyek.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="dash-stack">
      <section className="dash-card">
        <div className="dash-card-head">
          <div>
            <h3>Tambah Website Project</h3>
            <p>Daftarkan domain yang Anda kelola. Tidak ada crawling otomatis yang dijalankan tanpa izin eksplisit.</p>
          </div>
          <span className="src-badge src-live">ISOLATED KV</span>
        </div>

        {error && (
          <div className="alert-box alert-error" role="alert">
            <Icon name="x" size={16} />
            <span>{error}</span>
          </div>
        )}
        {notice && (
          <div className="alert-box alert-success" role="status">
            <Icon name="check" size={16} />
            <span>{notice}</span>
          </div>
        )}

        <form className="project-form" onSubmit={handleCreate}>
          <label className="field" htmlFor="project-name">
            <span>Nama Proyek</span>
            <input
              id="project-name"
              name="projectName"
              type="text"
              required
              minLength={2}
              maxLength={80}
              placeholder="Contoh: Memet Digital"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <label className="field" htmlFor="project-domain">
            <span>Domain Utama</span>
            <input
              id="project-domain"
              name="projectDomain"
              type="text"
              required
              placeholder="contoh: memet.web.id"
              value={domain}
              onChange={(e) => setDomain(e.target.value)}
            />
          </label>
          <div className="project-form-btn">
            <button type="submit" className="btn btn-primary" disabled={submitting}>
              {submitting ? 'Menyimpan...' : 'Tambah Website'}
            </button>
          </div>
        </form>
      </section>

      <section className="dash-card">
        <div className="dash-card-head">
          <div>
            <h3>Daftar Website ({projects.length})</h3>
            <p>Setiap proyek terisolasi ke akun pemiliknya di server.</p>
          </div>
        </div>

        {projects.length === 0 ? (
          <div className="dash-empty-inner">
            <Icon name="globe" size={26} />
            <p>Belum ada website yang didaftarkan. Tambahkan domain pertama Anda melalui formulir di atas.</p>
          </div>
        ) : (
          <div className="projects-grid">
            {projects.map((p) => {
              const isActive = p.id === activeProjectId;
              return (
                <article key={p.id} className={`project-card${isActive ? ' is-active' : ''}`}>
                  <div className="project-card-top">
                    <div>
                      <h4>{p.name}</h4>
                      <span className="mono">{p.domain}</span>
                    </div>
                    <span className={`src-badge ${p.googleConnected ? 'src-live' : 'src-off'}`}>
                      {p.googleConnected ? 'GSC CONNECTED' : 'GSC NOT CONNECTED'}
                    </span>
                  </div>

                  <dl className="project-meta">
                    <div>
                      <dt>Verifikasi Domain</dt>
                      <dd>{p.verificationStatus}</dd>
                    </div>
                    <div>
                      <dt>Status Data</dt>
                      <dd>{p.dataStatus}</dd>
                    </div>
                    <div>
                      <dt>Crawling Otomatis</dt>
                      <dd>{p.crawlingEnabled ? 'Aktif' : 'Nonaktif (Aman)'}</dd>
                    </div>
                    <div>
                      <dt>Property GSC</dt>
                      <dd className="mono">{p.gscProperty || '—'}</dd>
                    </div>
                  </dl>

                  <div className="project-card-actions">
                    {isActive ? (
                      <span className="src-badge src-live">PROYEK AKTIF</span>
                    ) : (
                      <button type="button" className="btn btn-outline btn-sm" onClick={() => handleSelect(p)}>
                        Jadikan Aktif
                      </button>
                    )}
                    <button type="button" className="btn btn-ghost btn-sm" onClick={onOpenSettings}>
                      Koneksi Google
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      onClick={() => setDeleteTarget(p)}
                    >
                      Hapus
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      <Modal
        open={Boolean(deleteTarget)}
        title="Konfirmasi Hapus Website"
        eyebrow="WEBSITE PROJECTS"
        onClose={() => !deleting && setDeleteTarget(null)}
      >
        {deleteTarget && (
          <div className="modal-stack">
            <p>
              Anda akan menghapus proyek <strong>{deleteTarget.name}</strong> (<code>{deleteTarget.domain}</code>) dari workspace Anda. Tindakan ini tidak mengubah website maupun DNS asli domain tersebut.
            </p>
            <div className="modal-actions">
              <button
                type="button"
                className="btn btn-danger"
                disabled={deleting}
                onClick={handleDeleteConfirm}
              >
                {deleting ? 'Menghapus...' : 'Ya, Hapus Proyek'}
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                disabled={deleting}
                onClick={() => setDeleteTarget(null)}
              >
                Batal
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
