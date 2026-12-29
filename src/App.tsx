import React, { useState } from 'react';
import { Navbar } from './components/Navbar';
import { HeroSection } from './components/HeroSection';
import { EcosystemSection } from './components/EcosystemSection';
import { KeywordShowcase } from './components/KeywordShowcase';
import { IndexIntelligenceSection } from './components/IndexIntelligenceSection';
import { ContentEngineSection } from './components/ContentEngineSection';
import { OrganicGrowthSection } from './components/OrganicGrowthSection';
import { HowItWorksSection } from './components/HowItWorksSection';
import { PricingSection } from './components/PricingSection';
import { FaqSection } from './components/FaqSection';
import { Footer } from './components/Footer';
import { Modal } from './components/Modal';
import { Icon } from './components/Icons';
import type { SeoToolItem } from './data/seoData';

type LegalKind = 'docs' | 'privacy' | 'terms';

export function App({ onNavigateLogin }: { onNavigateLogin?: () => void }) {
  const [selectedTool, setSelectedTool] = useState<SeoToolItem | null>(null);
  const [authModal, setAuthModal] = useState<'login' | 'start' | null>(null);
  const [selectedTier, setSelectedTier] = useState<string | null>(null);
  const [legalModal, setLegalModal] = useState<LegalKind | null>(null);
  const [waitlistEmail, setWaitlistEmail] = useState('');
  const [waitlistSubmitted, setWaitlistSubmitted] = useState(false);

  const openAuth = (mode: 'login' | 'start') => {
    if (mode === 'login' && onNavigateLogin) {
      onNavigateLogin();
      return;
    }
    setAuthModal(mode);
  };

  const closeAuth = () => {
    setAuthModal(null);
    setSelectedTier(null);
    setWaitlistSubmitted(false);
    setWaitlistEmail('');
  };

  const handleWaitlistSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!waitlistEmail.trim()) return;
    setWaitlistSubmitted(true);
  };

  return (
    <div className="app-shell">
      <a className="skip-link" href="#beranda">Langsung ke konten utama</a>
      <Navbar onOpenAuth={openAuth} />

      <main>
        <HeroSection />
        <EcosystemSection onSelectTool={(tool) => setSelectedTool(tool)} />
        <KeywordShowcase />
        <IndexIntelligenceSection />
        <ContentEngineSection />
        <OrganicGrowthSection />
        <HowItWorksSection />
        <PricingSection
          onSelectTier={(tier) => {
            setSelectedTier(tier);
            setAuthModal('start');
          }}
        />
        <FaqSection />

        <section className="cta-final">
          <div className="container cta-final-card">
            <p className="eyebrow">MEMET SEO TOOLS · EARLY ACCESS</p>
            <h2>Bangun Pertumbuhan Organik yang Terukur &amp; Berkelanjutan</h2>
            <p>
              Daftar minat akses awal untuk menerima pembaruan saat modul Google Index Checker, Keyword Research, dan SEO Content Engine siap digunakan.
            </p>
            <div className="hero-cta center">
              <button type="button" className="btn btn-primary btn-lg" onClick={() => setAuthModal('start')}>
                <span>Mulai Sekarang</span>
                <Icon name="arrow-right" size={17} />
              </button>
              <a href="#tools" className="btn btn-outline btn-lg">Jelajahi 15 Modul</a>
            </div>
          </div>
        </section>
      </main>

      <Footer
        onOpenLegal={(k) => setLegalModal(k)}
        onOpenAuth={openAuth}
      />

      {/* Tool Detail Modal */}
      <Modal
        open={Boolean(selectedTool)}
        title={selectedTool?.name || ''}
        eyebrow={selectedTool ? `${selectedTool.category} · ${selectedTool.status}` : undefined}
        onClose={() => setSelectedTool(null)}
      >
        {selectedTool && (
          <div className="modal-stack">
            <p>{selectedTool.shortDesc}</p>
            <ul className="modal-list">
              {selectedTool.highlights.map((h) => (
                <li key={h}><Icon name="check" size={15} /> <span>{h}</span></li>
              ))}
            </ul>
            <div className="info-callout">
              <Icon name="lock" size={15} />
              <p>{selectedTool.dataSourceNote}</p>
            </div>
            <div className="modal-actions">
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  const name = selectedTool.name;
                  setSelectedTool(null);
                  setSelectedTier(`Modul: ${name}`);
                  setAuthModal('start');
                }}
              >
                Minta Info Rilis Modul
              </button>
              <button type="button" className="btn btn-ghost" onClick={() => setSelectedTool(null)}>
                Tutup
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Auth / Early Access Modal */}
      <Modal
        open={Boolean(authModal)}
        title={authModal === 'login' ? 'Login Workspace — Segera Hadir' : selectedTier ? `Akses Awal — ${selectedTier}` : 'Mulai dengan MEMET SEO TOOLS'}
        eyebrow={authModal === 'login' ? 'AUTHENTICATION' : 'EARLY ACCESS PREVIEW'}
        onClose={closeAuth}
      >
        {authModal === 'login' ? (
          <div className="modal-stack">
            <p>
              Sistem autentikasi workspace MEMET SEO TOOLS sedang disiapkan pada fase pengembangan backend berikutnya. Halaman ini merupakan landing page pra-rilis resmi.
            </p>
            <p className="muted-sm">
              Tidak ada akun atau kata sandi yang dikirim melalui formulir preview ini.
            </p>
            <div className="modal-actions">
              <button type="button" className="btn btn-primary" onClick={() => setAuthModal('start')}>
                Info Akses Awal
              </button>
              <button type="button" className="btn btn-ghost" onClick={closeAuth}>
                Kembali
              </button>
            </div>
          </div>
        ) : waitlistSubmitted ? (
          <div className="modal-stack">
            <div className="success-box">
              <Icon name="check" size={18} />
              <p>
                <strong>Preview berhasil dicatat di browser.</strong> Backend daftar tunggu otomatis belum diaktifkan pada fase landing page ini — untuk komunikasi langsung, silakan kirim email ke <a href="mailto:halo@memet.web.id">halo@memet.web.id</a>.
              </p>
            </div>
            <div className="modal-actions">
              <button type="button" className="btn btn-primary" onClick={closeAuth}>Selesai</button>
            </div>
          </div>
        ) : (
          <form className="modal-stack" onSubmit={handleWaitlistSubmit}>
            <p>
              MEMET SEO TOOLS saat ini berada di fase pra-rilis. Masukkan email Anda untuk mencoba alur preview pendaftaran atau hubungi tim kami langsung melalui email resmi.
            </p>
            <label className="field" htmlFor="waitlist-email">
              <span>Alamat Email</span>
              <input
                id="waitlist-email"
                name="email"
                type="email"
                autoComplete="email"
                required
                placeholder="nama@domainanda.com"
                value={waitlistEmail}
                onChange={(e) => setWaitlistEmail(e.target.value)}
              />
            </label>
            <p className="muted-sm">
              Data tidak dikirim ke server eksternal pada mode landing page pra-rilis ini.
            </p>
            <div className="modal-actions">
              <button type="submit" className="btn btn-primary">Simpan Preview Minat</button>
              <a className="btn btn-outline" href="mailto:halo@memet.web.id?subject=Early%20Access%20MEMET%20SEO%20TOOLS">
                Email Resmi
              </a>
            </div>
          </form>
        )}
      </Modal>

      {/* Docs / Privacy / Terms Modal */}
      <Modal
        open={Boolean(legalModal)}
        title={legalModal === 'docs' ? 'Dokumentasi Singkat' : legalModal === 'privacy' ? 'Kebijakan Privasi' : 'Syarat Layanan'}
        eyebrow="MEMET SEO TOOLS"
        onClose={() => setLegalModal(null)}
      >
        <div className="modal-stack">
          {legalModal === 'docs' && (
            <>
              <p>MEMET SEO TOOLS adalah platform SEO terpisah di bawah ekosistem Memet Digital (<code>seo.memet.web.id</code>).</p>
              <ul className="modal-list">
                <li><Icon name="check" size={15} /> <span>Seluruh metrik mockup di landing page diberi label <strong>DEMO</strong>.</span></li>
                <li><Icon name="check" size={15} /> <span>Data performa &amp; indexing live akan menggunakan koneksi <em>read-only</em> Google Search Console.</span></li>
                <li><Icon name="check" size={15} /> <span>Tidak ada API key atau secret yang disimpan di kode frontend.</span></li>
              </ul>
            </>
          )}
          {legalModal === 'privacy' && (
            <>
              <p>Landing page <code>seo.memet.web.id</code> bersifat statis dan tidak mengumpulkan kata sandi, token, atau data pribadi pengunjung melalui formulir preview.</p>
              <p>Pertanyaan privasi dapat dikirim ke <a href="mailto:halo@memet.web.id">halo@memet.web.id</a>.</p>
            </>
          )}
          {legalModal === 'terms' && (
            <>
              <p>MEMET SEO TOOLS menyediakan alat bantu analisis dan optimasi SEO berbasis data. Kami tidak menjamin peringkat pertama pada Google Search atau mesin pencari lainnya.</p>
              <p>Penggunaan data contoh pada halaman ini semata untuk ilustrasi antarmuka produk.</p>
            </>
          )}
          <div className="modal-actions">
            <button type="button" className="btn btn-primary" onClick={() => setLegalModal(null)}>Mengerti</button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

export default App;
