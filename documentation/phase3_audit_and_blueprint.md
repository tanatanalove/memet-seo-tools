# MEMET SEO TOOLS — Phase 3 Pre-Implementation Audit & Blueprint

**Tanggal Laporan:** 2026-12-30 (WIB)  
**Status Fase Ini:** **AUDIT & BLUEPRINT COMPLETE (Zero Production Changes)**  
**Repository:** https://github.com/tanatanalove/memet-seo-tools (commit `fc04444`)  
**Produksi Saat Ini (Tidak Diubah):** https://seo.memet.web.id/ · Worker `memet-seo-api` (`6fd49cf7-cd96-4833-b4ea-052311984e53`) · KV `MEMET_SEO_KV` (`67a435204ce3486bb87c23f76bb5e120`)

---

## 1. Ringkasan Audit Ulang Produksi & Kode (Phase 2 Baseline)

Verifikasi read-only terhadap produksi dan seluruh modul `worker/src/*`, `worker/scripts/*`, serta `src/*` mengonfirmasi bahwa fondasi Phase 2 berjalan stabil, aman, dan terisolasi penuh:

- **Live `GET /api/v1/health`:** `HTTP 200` (`authBootstrapped: false`, `googleOAuthConfigured: false`)
- **Secret di `memet-seo-api` (hanya cek nama, tanpa nilai):** **`0` secret dikonfigurasi** — ini penyebab langsung tampilan **"Bootstrap Diperlukan"** pada screenshot login pengguna.
- **Isi KV `MEMET_SEO_KV`:** **`0` keys** (bersih, belum ada user atau sesi).
- **Automated Test Baseline (`node --test worker/tests/api.test.mjs`):** **`8 / 8 PASS`** (`2.91s`).
- **Isolasi Memet Digital Lama:**
  - `https://memet.web.id/` -> `HTTP 200`
  - `https://memet.web.id/robots.txt` -> `HTTP 200`
  - `https://memet.web.id/sitemap.xml` -> `HTTP 200`
  - `https://panel.memet.web.id/` -> `HTTP 200`
  - `https://api.memet.web.id/api/health` -> `HTTP 200`

### Temuan Audit Nyata (Wajib Diperbaiki pada Phase 3)

| Severitas | Lokasi | Temuan | Rencana Perbaikan Phase 3 |
|---|---|---|---|
| **HIGH** | `worker/src/google.js` (`handleGoogleSelectProperty`) | Belum memverifikasi bahwa `siteUrl` yang dikirim client benar-benar ada pada daftar `/sites` akun Google milik user sebelum disimpan & menandai proyek `googleConnected: true`. | Validasi `siteUrl` terhadap respons live `/sites` (atau cache terverifikasi user) sebelum menyimpan. |
| **HIGH** | `worker/scripts/hash-password.mjs` | Kombinasi `readline.createInterface(..., terminal: true)` + `setRawMode(true)` rawan perilaku tidak konsisten pada Windows PowerShell/ConPTY (tombol backspace/paste multi-byte/escape code). Juga batas minimal **12 karakter**, sedangkan `config.js` **10 karakter**. | Perbaiki CLI agar stabil di PowerShell (seragamkan `PASSWORD_MIN_LENGTH = 12` di backend, frontend, dan CLI) serta dukung input tersembunyi sederhana yang aman. |
| **MEDIUM** | `worker/src/google.js` (`handleGoogleOAuthCallback`) | Saat re-authorization Google tanpa field `refresh_token`, `data.refresh_token || null` berpotensi menimpa `refreshToken` lama yang masih valid dengan `null`. | Pertahankan `existingTokens?.refreshToken` bila respons baru tidak menyertakan `refresh_token`. |
| **MEDIUM** | `worker/src/google.js` (`handleGoogleSearchAnalytics`, `handleGoogleSitemaps`) | `selectedProperty` disimpan global per user (`gsc_tokens:<userId>`), belum terikat per proyek (`?projectId=...`), sehingga user multi-website hanya bisa membaca 1 property default. | Dukung pemilihan property per proyek (`project.gscProperty`) dengan verifikasi `ownerId === session.userId`. |
| **MEDIUM** | `worker/src/google.js` & `src/components/DashboardSettings.tsx` | Callback OAuth mengarahkan ke `/app/settings?gsc=connected\|denied\|error`, namun UI `DashboardSettings.tsx` belum membaca query string tersebut untuk menampilkan notifikasi hasil koneksi. | Tambahkan handler query `?gsc=...` di `DashboardSettings.tsx` lalu bersihkan URL via `history.replaceState`. |
| **MEDIUM** | `worker/src/auth.js` (`handleLogin`) | Saat `ADMIN_BOOTSTRAP_HASH` sudah terisi tetapi password yang ditebak salah, `tryBootstrapAdmin` mengembalikan `null` lalu `handleLogin` menjalankan `getDummyHash()` (2× PBKDF2 100k iterasi per request gagal -> memakan CPU Worker ekstra). | Lewati `getDummyHash()` ketika `tryBootstrapAdmin` sudah menjalankan `verifyPassword()`. |
| **LOW** | `worker/src/auth.js` (`user_sessions:<userId>`) | Array pointer sesi memakai read-modify-write KV (race condition mungkin terjadi bila 2 login bersamaan). **Mitigasi aktif:** `tokenVersion` pada `user:awik` tetap langsung mencabut **seluruh** sesi lama saat ganti password. | Dokumentasikan & tambahkan pembersihan pointer otomatis pada login berikutnya. |
| **LOW** | `worker/src/google.js` | Belum ada caching KV maupun rate limit khusus panggilan Google API; URL Inspection API juga memakai host berbeda (`searchconsole.googleapis.com/v1`), bukan `www.googleapis.com/webmasters/v3`. | Tambah `GSC_INSPECT_API_BASE` terpisah, KV caching per proyek, dan quota guard. |

---

## 2. Verifikasi Mekanisme Autentikasi, Session & `ADMIN_BOOTSTRAP_HASH`

### A. Status Endpoint Autentikasi
- `POST /api/v1/auth/login` — Validasi `Origin` (`403`), JSON (`415`/`400`), rate limit (`429`, 5 gagal/15m per IP+user, 15/15m per IP), `503 AUTH_NOT_BOOTSTRAPPED` jika belum diinisialisasi, `PBKDF2-SHA256` (100.000 iterasi), cookie `HttpOnly; Secure; SameSite=Lax; Max-Age=86400`, token CSRF 24-byte di memori JS.
- `GET /api/v1/auth/me` — Validasi SHA-256 hash token sesi di KV, cek `expiresAt`, cek kecocokan `user.tokenVersion`.
- `POST /api/v1/auth/logout` — Wajib `Origin` + `X-CSRF-Token`, hapus session key di KV + kosongkan cookie.
- `POST /api/v1/auth/change-password` — Wajib `Origin` + `X-CSRF-Token` + verifikasi password lama, generate salt/hash baru, naikkan `tokenVersion`, hapus seluruh sesi lama, kosongkan cookie.
- **Tidak ada endpoint registrasi publik.**

### B. Audit `ADMIN_BOOTSTRAP_HASH` & Cara Aktivasi Aman
- Setelah `user:awik` tersimpan di `MEMET_SEO_KV`, secret `ADMIN_BOOTSTRAP_HASH` / `ADMIN_BOOTSTRAP_PASSWORD` **tidak pernah dipakai lagi**.
- **Format JSON valid untuk `ADMIN_BOOTSTRAP_HASH`:**
  `{"algorithm":"PBKDF2-SHA256","iterations":100000,"salt":"<base64url-16B>","hash":"<base64url-32B>"}`
- **Langkah aktivasi pemilik sistem di PowerShell (jangan kirim password/hash ke chat):**
  ```powershell
  cd C:\Users\MEMY\Desktop\MEMET\memet-seo-tools\worker
  node scripts/hash-password.mjs
  npx wrangler secret put ADMIN_BOOTSTRAP_HASH
  ```
  *(Catatan: jika `npx wrangler` belum terpasang di `worker/`, gunakan Wrangler yang sudah ada di workstation atau jalankan `C:\Users\MEMY\Desktop\MEMET\memet-web\worker\node_modules\.bin\wrangler.cmd secret put ADMIN_BOOTSTRAP_HASH`.)*
- **Setelah itu**, login di `https://seo.memet.web.id/login` dengan username `awik` dan password yang baru dibuat.

---

## 3. Rancangan Detail PHASE 3 (Data Engines Nyata)

> **Prinsip mutlak:** ZERO angka fiktif untuk volume, CPC, KD, ranking, klik, impresi, atau status indexing. Bila sumber eksternal belum dihubungkan atau data tidak tersedia, tampilkan status **`NOT CONNECTED`** / **`UNAVAILABLE`** secara jujur.

### Urutan Modul Phase 3
1. **Phase 3.1 — Hardening Auth & Google Search Console Integration (Read-Only)**
2. **Phase 3.2 — Sitemap Analyzer (On-Demand + SSRF-Safe)**
3. **Phase 3.3 — Google Index Checker (URL Inspection API)**
4. **Phase 3.4 — Google Image Index Intelligence (Honest Multi-Signal)**
5. **Phase 3.5 — Advanced Keyword Research (Real Data Provider)**
6. **Phase 3.6 — Organic Traffic Intelligence**
7. **Phase 3.7 — SEO Article Generator (Editorial Quality-First)**

---

### 3.1 Google Search Console Integration (Hardened Read-Only)

- **Scope:** Tetap ketat `https://www.googleapis.com/auth/webmasters.readonly` (tanpa akses tulis, tanpa Indexing API).
- **Secrets yang diperlukan pemilik sistem:**
  - `GOOGLE_CLIENT_ID`
  - `GOOGLE_CLIENT_SECRET`
  - `TOKEN_ENCRYPTION_KEY` (32-byte random base64url untuk AES-256-GCM)
- **Authorized Redirect URI:** `https://seo.memet.web.id/api/v1/google/oauth/callback`
- **Peningkatan API:**
  - `POST /api/v1/google/select-property` — wajib validasi `siteUrl` ada di `/sites` akun Google user.
  - `GET /api/v1/google/search-analytics?projectId=&startDate=&endDate=&type=web|image&dimension=query|page|date|device|country`
  - `GET /api/v1/google/sitemaps?projectId=`
  - Pertahankan `refresh_token` lama saat re-consent.
  - Baca query `?gsc=connected|denied|error` di `DashboardSettings.tsx`.
- **Caching KV:** Key `cache:gsc:<userId>:<projectId>:<sha256(params)>`, TTL **`6 jam`** untuk Search Analytics (data GSC sendiri memiliki lag 2–3 hari), **`2 jam`** untuk `/sites` dan `/sitemaps`.
- **Isolasi:** Setiap query wajib memeriksa `project.ownerId === session.userId` dan memetakan hanya `project.gscProperty` yang telah diverifikasi milik user.

---

### 3.2 Google Index Checker (URL Inspection API)

- **Endpoint resmi Google (host berbeda dari webmasters v3!):**
  `POST https://searchconsole.googleapis.com/v1/urlInspection/index:inspect`
  Body: `{ "inspectionUrl": "<url>", "siteUrl": "<project.gscProperty>", "languageCode": "id-ID" }`
- **Batas Kuota Resmi Google (Wajib Ditegakkan):**
  - **2.000 queries / hari per property GSC**
  - **600 queries / menit per property GSC**
- **Endpoint Backend Baru (`memet-seo-api`):**
  - `POST /api/v1/projects/:id/index-check` — inspeksi 1 URL atau batch kecil (maks **10 URL per request** agar aman dalam batas subrequest & timeout Worker!).
  - `GET /api/v1/projects/:id/index-history` — riwayat inspeksi terbaru dari KV (ringkas, maks 100 URL terakhir per proyek).
- **Validasi Keamanan:**
  - URL yang diinspeksi **harus** cocok dengan host/domain `project.gscProperty` (`sc-domain:example.com` atau URL-prefix `https://example.com/`). Tolak URL lintas domain (`400 URL_OUT_OF_PROPERTY`).
- **Data Nyata yang Dikembalikan:**
  - `verdict` (`PASS`, `FAIL`, `NEUTRAL`, `VERDICT_UNSPECIFIED`)
  - `coverageState` (contoh: *Submitted and indexed*, *Discovered - currently not indexed*, *Crawled - currently not indexed*)
  - `robotsTxtState`, `indexingState`, `pageFetchState`
  - `lastCrawlTime`, `googleCanonical`, `userCanonical`, `crawledAs`
  - `mobileUsabilityResult`, `richResultsResult` (jika tersedia dari respons Google)
- **Caching & Quota Tracking:**
  - Cache hasil per `(projectId, sha256(url))` selama **`24 jam`** (tombol *"Paksa Cek Ulang"* tetap dibatasi kuota harian).
  - Counter harian KV: `quota:gsc_inspect:<projectId>:<YYYY-MM-DD>` (TTL 48 jam) — tampilkan sisa kuota transparan di UI (contoh: *12 / 2.000 terpakai hari ini*, dengan soft safety cap **500/hari** default per proyek).
- **Penting:** Fitur ini **read-only**. Tidak pernah mengirim permintaan "Request Indexing" otomatis.

---

### 3.3 Sitemap Analyzer (On-Demand + SSRF-Safe)

- **Trigger:** **Hanya dijalankan saat user menekan tombol "Analisis Sitemap"** (tidak pernah crawling otomatis).
- **Endpoint Backend Baru:**
  - `POST /api/v1/projects/:id/sitemap/analyze` (wajib CSRF + domain proyek tervalidasi).
  - `GET /api/v1/projects/:id/sitemap/latest` (ambil hasil analisis tersimpan dari KV).
- **Alur Kerja:**
  1. Cek `https://<project.domain>/robots.txt` untuk menemukan direktif `Sitemap:` dan gabungkan dengan daftar sitemap resmi dari GSC (jika terhubung) atau input URL sitemap manual milik domain proyek.
  2. Validasi SSRF ketat:
     - Hanya `https:` (atau `http:` jika diminta eksplisit untuk redirect check).
     - Host **harus** sama dengan `project.domain` atau subdomain resminya (tolak redirect ke host eksternal, IP literal, `localhost`, `.internal`, port non-standar).
     - Timeout fetch `8s`, batas ukuran XML `2 MB`, batas maksimum `5` child sitemap per scan on-demand, `redirect: 'manual'` dengan validasi ulang setiap hop (maks `3` hop).
  3. Parsing XML ringan (streaming regex/SAX-lite bebas dependency berat):
     - Deteksi `<sitemapindex>` vs `<urlset>`.
     - Hitung total URL, URL duplikat, kelengkapan `<lastmod>`, validitas format tanggal ISO, serta ekstrak `<image:loc>`, `<image:title>`, `<image:caption>`.
     - Opsional sample HTTP status check (HEAD/GET maks **15 URL** per scan atas izin user untuk menghemat subrequest Cloudflare Workers).
- **Caching & Rate Limit:** Cache hasil di KV `6 jam`; rate limit `10 scan / jam / proyek`.

---

### 3.4 Google Image Index Intelligence (Transparansi Batasan Data Resmi)

**Batasan Teknis Penting (Wajib Disampaikan Jujur di UI):**
Google **TIDAK** menyediakan endpoint resmi API yang melaporkan status *index/not-indexed* per URL gambar secara langsung (URL Inspection API hanya memeriksa **halaman web HTML**, bukan file `.jpg`/`.webp` individual).

Oleh karena itu, modul ini dirancang jujur menggunakan **3 sumber sinyal nyata** yang tersedia:

| Sumber Sinyal | Status | Data yang Dihasilkan |
|---|---|---|
| **1. GSC Search Analytics (`type: "image"`)** | Memerlukan GSC OAuth | Klik, impresi, CTR, posisi rata-rata nyata dari tab **Google Images**, per query & landing page. (Bukti nyata bahwa halaman/gambar muncul di Google Images.) |
| **2. Image Sitemap (`<image:loc>`)** | On-demand (izin user) | Inventaris seluruh URL gambar di sitemap, duplikasi `<image:loc>`, keberadaan metadata gambar, dan sample cek status HTTP (`200`/`404`) + `Content-Type` / ukuran file. |
| **3. On-Page Image Audit (HTML halaman proyek)** | On-demand (izin user) | Deteksi `<img>` tanpa `alt`, `alt` kosong/terlalu pendek, ketiadaan atribut `width`/`height` (dampak CLS), `loading="lazy"` pada gambar non-LCP, format modern (`webp`/`avif`), serta URL gambar rusak (maks 1 halaman per klik / batch kecil). |

**Status yang Dilarang:** Dilarang mengklaim *"1.240 gambar terindeks di Google"* jika angka tersebut tidak berasal dari data resmi Google. Yang ditampilkan secara jujur adalah:
- *Total `<image:loc>` di sitemap* (LIVE dari sitemap)
- *Gambar dengan impresi di Google Images (28 hari)* (LIVE dari GSC `type: "image"`)
- *Isu teknis alt/format/status HTTP* (LIVE dari audit on-demand)

---

### 3.5 Advanced Keyword Research (Provider Data Nyata)

Untuk **Search Volume, CPC, dan Keyword Difficulty**, kita **tidak boleh** mengarang angka atau scraping Google secara tidak sah. Tiga jalur resmi yang dievaluasi:

| Opsi Provider | Kelebihan | Kekurangan / Syarat | Rekomendasi |
|---|---|---|---|
| **A. GSC Query Mining (Sudah disiapkan!)** | **Gratis**, 100% data asli situs sendiri (query yang sudah dapat impresi, CTR rendah, posisi 5–20 = *striking distance opportunities*). | Tidak menampilkan volume pasar untuk keyword baru yang belum punya impresi. | **Wajib aktif pertama** (Phase 3.1 / 3.6) |
| **B. DataForSEO API (Labs / Google Ads endpoints)** | Pay-as-you-go murah (tanpa syarat belanja iklan), mengembalikan Search Volume, CPC, Competition, Keyword Difficulty, Search Intent, Suggestions & Clustering dalam JSON resmi. | Memerlukan akun berbayar & secret `DATAFORSEO_LOGIN` / `DATAFORSEO_PASSWORD` di Worker. | **Rekomendasi utama** untuk riset keyword pasar eksternal |
| **C. Google Ads API (KeywordPlanIdeaService)** | Sumber resmi langsung dari Google. | Persetujuan developer token ketat, umumnya butuh akun Google Ads aktif agar volume tidak dibulatkan menjadi rentang kasar. | Opsi lanjutan bila pemilik sudah punya akun Google Ads aktif |

- **Arsitektur Provider Adapter (`worker/src/providers/keywords/`):**
  - Antarmuka seragam: `getKeywordIdeas(seed, location, language)`.
  - Jika secret provider (`DATAFORSEO_*` atau `GOOGLE_ADS_*`) belum dipasang -> endpoint mengembalikan `{ ok: true, provider: "none", status: "PROVIDER_NOT_CONFIGURED", items: [] }` (zero angka palsu!).
  - **Caching KV:** Key `cache:kw:<provider>:<country>:<lang>:<sha256(seed)>`, TTL **`7 hari`** (hemat biaya API).
  - **Rate Limit:** `20 query / jam / user` (plus budget cap harian agar biaya terkendali).

---

### 3.6 Organic Traffic Intelligence & 3.7 SEO Article Generator (Brief)

- **Organic Traffic Intelligence (Phase 3.6):** Memanfaatkan endpoint `search-analytics` GSC yang sudah di-hardening untuk menghitung:
  - Halaman *striking distance* (posisi rata-rata `5–20` dengan impresi tinggi).
  - Peluang optimasi CTR (impresi tinggi, CTR di bawah median posisi).
  - Deteksi penurunan klik 28 hari vs 28 hari sebelumnya.
  - Grafik tren harian dari data **LIVE GSC** (bila `NOT CONNECTED`, tampilkan state kosong jujur).
- **SEO Article Generator (Phase 3.7):**
  - Membutuhkan secret provider LLM di backend (mis. `GEMINI_API_KEY` atau provider pilihan pemilik — **zero key di frontend**).
  - Workflow 7 tahap berbasis *search intent* & outline terstruktur -> simpan draf ke KV proyek -> wajib review manusia sebelum terbit.

---

## 4. Rate Limit, Caching & Isolasi Data Antarproyek

### A. Ringkasan Rate Limit & Cache KV (`MEMET_SEO_KV`)
| Fitur | Key Pattern KV | Rate Limit | Cache TTL |
|---|---|---|---|
| Login | `ratelimit:login:u:<ipHash>:<user>` | 5 gagal / 15 menit (IP+user), 15 / 15 menit (IP) | 15 menit |
| GSC Search Analytics | `cache:gsc:<userId>:<projectId>:<hash>` | 30 req / menit / user | 6 jam |
| GSC Sites / Sitemaps | `cache:gsc_meta:<userId>:<hash>` | 20 req / menit / user | 2 jam |
| URL Inspection | `quota:gsc_inspect:<projectId>:<YYYY-MM-DD>` | 10 URL / req, soft cap 500 / hari / proyek (API limit: 2.000/hari, 600/m) | 24 jam |
| Sitemap Analyzer | `ratelimit:sitemap:<projectId>` | 10 scan / jam / proyek, max 5 child sitemap, max 15 sample URL | 6 jam |
| Keyword Research | `cache:kw:<provider>:<loc>:<lang>:<hash>` | 20 query / jam / user | 7 hari |

### B. Aturan Isolasi & Keamanan Multi-Proyek
1. Seluruh key proyek & hasil analisis wajib memakai prefix yang diperiksa terhadap `project.ownerId === session.userId` di server (bukan hanya di frontend).
2. Hapus proyek (`DELETE /api/v1/projects/:id`) turut menghapus cache/riwayat terkait proyek tersebut dari KV (tidak meninggalkan data yatim).
3. Seluruh fetch URL milik pengguna (Sitemap Analyzer, On-Page Image Audit) wajib melewati helper `safeExternalFetch()` dengan blokir SSRF (hanya host domain proyek, tolak IPv4/IPv6 literal, `localhost`, `.local`, `.internal`, batas ukuran & timeout).
4. Tidak ada secret pihak ketiga (Google, DataForSEO, LLM) yang dikirim ke frontend atau di-log.

---

## 5. Test Plan Phase 3 (Wajib Lulus Sebelum Deployment)

1. **Auth & Bootstrap Regression:**
   - Test `hash-password.mjs` di Windows PowerShell (input panjang, backspace, paste).
   - Standardisasi min password `12` karakter di backend/CLI/frontend.
   - Pastikan double-PBKDF2 pada gagal bootstrap telah dihilangkan.
   - Seluruh 8 test Phase 2 tetap `PASS`.
2. **Google OAuth Hardening Tests (Mock Fetch):**
   - `select-property` **menolak (`403`)** `siteUrl` yang tidak ada di `/sites` akun Google.
   - OAuth callback **mempertahankan** `refresh_token` lama bila respons baru tidak mengirimkannya.
   - Multi-project: proyek A tidak bisa membaca Search Analytics atau Sitemap milik `gscProperty` proyek B.
   - Frontend membaca & membersihkan query `?gsc=connected|denied|error`.
3. **Google Index Checker Tests (Mock Fetch):**
   - Menolak URL di luar domain property (`400 URL_OUT_OF_PROPERTY`).
   - Memotong batch > 10 URL (`400 BATCH_TOO_LARGE`).
   - Mengembalikan hasil cache pada pemanggilan ulang dalam 24 jam tanpa memanggil API Google lagi.
   - Menghentikan pemanggilan saat soft cap harian tercapai (`429 QUOTA_EXCEEDED`).
4. **Sitemap Analyzer & SSRF Tests:**
   - Validasi parsing `<urlset>`, `<sitemapindex>`, `<image:loc>`, duplikat, `<lastmod>`.
   - **SSRF Blocklist:** menolak `http://169.254.169.254/`, `http://127.0.0.1/`, `https://evil.example.com/`, redirect ke host luar domain proyek, dan payload > 2 MB.
5. **Image Index Intelligence Tests:**
   - Pastikan tidak ada klaim angka index gambar fiktif.
   - Audit HTML `<img>` mendeteksi `alt` hilang, `width`/`height` hilang, dan format non-modern secara deterministik.
6. **Keyword Research Provider Tests:**
   - Saat provider belum dikonfigurasi -> status `PROVIDER_NOT_CONFIGURED`, `items: []`, zero angka fiktif.
   - Saat mock provider aktif -> normalisasi JSON, caching KV 7 hari, dan rate limit `429` terverifikasi.
7. **Frontend & Security QA:**
   - `tsc --noEmit`, `vite build`, secret scan (`0` hits), desktop `1440×900` & mobile `390×844` tanpa horizontal overflow, zero CSP violation.
   - Bukti isolasi Memet Digital lama (`memet.web.id`, `panel.memet.web.id`, `api.memet.web.id/api/health` tetap `HTTP 200`).

---

## 6. Tindakan Pemilik Sistem yang Dibutuhkan Sebelum Uji Live Phase 3

1. **Aktivasi Login Admin (`awik`)** — Jalankan secara lokal di PowerShell (jangan kirim password/hash ke chat):
   - Buat hash PBKDF2 (`worker/scripts/hash-password.mjs`).
   - Simpan ke secret `ADMIN_BOOTSTRAP_HASH` di Worker `memet-seo-api`.
2. **Konfigurasi Google Cloud Console (untuk Phase 3.1, 3.3, 3.4, 3.6):**
   - Aktifkan **Google Search Console API**.
   - Buat OAuth 2.0 Web Client dengan Redirect URI `https://seo.memet.web.id/api/v1/google/oauth/callback`.
   - Set secret: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `TOKEN_ENCRYPTION_KEY`.
3. **Pilih Provider Keyword Eksternal (opsional, untuk Phase 3.5):**
   - Putuskan apakah menggunakan **DataForSEO** (rekomendasi pay-as-you-go), **Google Ads API**, atau mulai dari **GSC Query Mining** saja terlebih dahulu.

---

## 7. Status Eksekusi

- **Produksi:** **TIDAK DIUBAH** (sesuai instruksi — menunggu persetujuan implementasi lokal Phase 3.1–3.4 dan aktivasi bootstrap admin oleh pemilik).
- **Rekomendasi Langkah Selanjutnya:** Setelah Anda menyetujui blueprint ini, saya akan mulai mengimplementasikan **Phase 3.1 + 3.2 + 3.3** secara **lokal** (termasuk perbaikan 6 temuan audit, unit test lengkap dengan mock fetch, dan pengujian UI lokal) tanpa menyentuh produksi sampai seluruh test lulus.
