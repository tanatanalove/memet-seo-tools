import React, { useEffect, useState } from 'react';
import { Icon } from './Icons';
import { Meditor, markdownToMeditorHtml } from './Meditor';
import {
  ApiError,
  autopilotApi,
  phase3Api,
  type ArticleDefect,
  type ArticleDraft,
  type ArticleQuality,
  type ArticleUniqueness,
  type AutopilotArticle,
  type AutopilotKeyword,
  type AutopilotStatus,
  type WebsiteProject,
} from '../lib/api';

interface ArticleGeneratorPanelProps {
  activeProject: WebsiteProject | null;
  onOpenProjects: () => void;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export const ArticleGeneratorPanel: React.FC<ArticleGeneratorPanelProps> = ({ activeProject, onOpenProjects }) => {
  const [apStatus, setApStatus] = useState<AutopilotStatus | null>(null);
  const [drafts, setDrafts] = useState<ArticleDraft[]>([]);
  const [discovered, setDiscovered] = useState<AutopilotKeyword[]>([]);
  const [keyword, setKeyword] = useState('');
  const [textModel, setTextModel] = useState('colab-qwen2.5-coder-14b');
  const [imageModel, setImageModel] = useState('colab-flux-sdxl');

  const [title, setTitle] = useState('');
  const [metaDesc, setMetaDesc] = useState('');
  const [slug, setSlug] = useState('');
  const [coverAlt, setCoverAlt] = useState('');
  const [imagePrompt, setImagePrompt] = useState('');
  const [coverPreviewUrl, setCoverPreviewUrl] = useState('');
  const [content, setContent] = useState('');
  const [quality, setQuality] = useState<ArticleQuality | null>(null);
  const [defects, setDefects] = useState<ArticleDefect[]>([]);
  const [uniqueness, setUniqueness] = useState<ArticleUniqueness | null>(null);
  const [repairLog, setRepairLog] = useState<string[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);

  const [busy, setBusy] = useState(false);
  const [progressStage, setProgressStage] = useState<string | null>(null);
  const [progressPct, setProgressPct] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [copiedLabel, setCopiedLabel] = useState<string | null>(null);

  const load = async (projectId: string) => {
    try {
      const [s, l] = await Promise.all([autopilotApi.status(projectId), phase3Api.listArticles(projectId)]);
      setApStatus(s);
      setDrafts(l.drafts || []);
    } catch {
      // handled per action
    }
  };

  useEffect(() => {
    setApStatus(null);
    setDrafts([]);
    setDiscovered([]);
    setCoverPreviewUrl('');
    setQuality(null);
    setDefects([]);
    setUniqueness(null);
    setRepairLog([]);
    if (!activeProject) return;
    load(activeProject.id);
  }, [activeProject?.id]);

  const copyText = async (label: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedLabel(label);
      setTimeout(() => setCopiedLabel(null), 1800);
    } catch {
      setError(`Gagal menyalin ${label}.`);
    }
  };

  const handleDiscover = async () => {
    if (!activeProject) return;
    setBusy(true); setError(null); setNotice(null);
    try {
      const res = await autopilotApi.discover(activeProject.id, keyword.trim());
      setDiscovered(res.keywords || []);
      if (res.recommended) {
        setKeyword(res.recommended.keyword);
        setNotice(`Ditemukan ${res.keywords.length} keyword nyata dari Google Suggest ID! Keyword terbaik otomatis dipilih: "${res.recommended.keyword}".`);
      } else {
        setNotice('Belum ada keyword baru ditemukan dari Google Suggest. Coba kata dasar lain.');
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal mencari keyword otomatis.');
    } finally {
      setBusy(false);
    }
  };

  const pollUntilDone = async (projectId: string, jobId: string, kind: 'text' | 'image' | 'expand', kw: string, basePct: number, spanPct: number) => {
    const startedAt = Date.now();
    // Up to 120 * 3s = 6 min to survive cold model swaps on Google Colab L4
    for (let i = 0; i < 120; i++) {
      const res = await autopilotApi.poll(projectId, jobId, kind, kw);
      if (res.status === 'failed' || res.status === 'cancelled') {
        throw new Error(res.error || res.stage || `Job ${kind} gagal di GPU L4.`);
      }
      const elapsedSec = Math.round((Date.now() - startedAt) / 1000);
      setProgressPct(Math.min(99, basePct + Math.round(((res.progress || 20) / 100) * spanPct)));
      setProgressStage(`${res.stage || `Memproses ${kind} di GPU L4...`} (${elapsedSec}d)`);
      if (res.status === 'completed') return res;
      await sleep(3000);
    }
    throw new Error(`Timeout menunggu hasil ${kind} dari GPU Colab L4 (>6 menit). Coba ulangi atau pilih model lebih ringan (Dolphin 3.0 8B).`);
  };

  /**
   * Multi-pass autonomous editorial loop:
   * 1) Surgical AI rewrite if stuffing / AI-slop / absurd prices exist
   * 2) Focused section expansion loop (up to 4 passes) while wordCount < 650
   *    — because 14B local chat models excel at 200-260 word focused sections!
   * 3) Auto-fix & uniqueness check
   */
  const runAutonomousRepairLoop = async (
    projectId: string,
    initial: Omit<AutopilotArticle, 'imagePrompt' | 'coverCaption'> & { imagePrompt?: string },
    targetKw: string,
    excludeDraftId: string | null,
    basePct: number,
    spanPct: number,
  ) => {
    let cur = initial;
    const logs: string[] = [];
    const usedSlots: string[] = [];

    if (cur.deterministicFixes?.length) {
      logs.push(`Auto-Fix awal: ${cur.deterministicFixes.join('; ')}`);
    }

    // Pass A: Surgical rewrite ONLY for prose/factual/stuffing defects (not mere word count — expansion handles depth far better!)
    const proseDefects = (cur.defects || []).filter((d) =>
      d.id === 'absurd_price' || d.id === 'ai_slop' || d.id === 'keyword_stuffing',
    );
    if (proseDefects.length > 0 && apStatus?.gpuOnline) {
      const bScore = cur.quality.score;
      const bWords = cur.quality.wordCount;
      setProgressPct(basePct);
      setProgressStage(`Memperbaiki ${proseDefects.map((d) => d.id).join(', ')} di GPU L4...`);
      try {
        const repJob = await autopilotApi.startRepair(projectId, {
          keyword: targetKw,
          title: cur.title,
          metaDescription: cur.metaDescription,
          content: cur.content,
          coverAlt: cur.coverAlt,
          textModel,
        });
        const repDone = await pollUntilDone(projectId, repJob.jobId, 'text', targetKw, basePct, Math.round(spanPct * 0.35));
        if (repDone.article) {
          const cand = repDone.article;
          const candProseDefects = (cand.defects || []).filter((d) => d.id === 'absurd_price' || d.id === 'ai_slop' || d.id === 'keyword_stuffing').length;
          if (candProseDefects < proseDefects.length || cand.quality.score > bScore || (cand.quality.score === bScore && cand.quality.wordCount > bWords)) {
            cur = cand;
            logs.push(`Rewrite AI memperbaiki cacat bahasa/harga/stuffing: ${bScore} → ${cand.quality.score}/100 (${bWords} → ${cand.quality.wordCount} kata)`);
          }
        }
      } catch (e) {
        logs.push(`Rewrite AI dilewati sementara (${e instanceof Error ? e.message : 'error'})`);
      }
    }

    // Pass B: Focused Autonomous Section Expansion Loop until >= 650 words (max 4 passes)
    for (let pass = 1; pass <= 4; pass++) {
      if (cur.quality.wordCount >= 650 && cur.quality.score >= 100) break;
      if (cur.quality.wordCount >= 650) break;
      if (!apStatus?.gpuOnline) break;

      const passBase = basePct + Math.round(spanPct * (0.3 + (pass - 1) * 0.16));
      setProgressPct(Math.min(92, passBase));
      setProgressStage(`Memperdalam artikel (${cur.quality.wordCount}/650 kata) — Menambah bagian #${pass}...`);
      try {
        const expStart = await autopilotApi.startExpand(projectId, {
          keyword: targetKw,
          title: cur.title,
          content: cur.content,
          usedSlots,
          textModel,
        });
        if (expStart.done || !expStart.jobId) {
          logs.push('Semua bagian SEO bernilai tinggi sudah terpasang.');
          break;
        }
        if (expStart.slotId) usedSlots.push(expStart.slotId);
        setProgressStage(`Menulis "${expStart.slotHeading}" (${cur.quality.wordCount} kata → target 650+)...`);
        const expDone = await pollUntilDone(projectId, expStart.jobId, 'expand', targetKw, passBase, Math.round(spanPct * 0.15));
        if (expDone.sectionMarkdown) {
          const merged = await autopilotApi.mergeSection(projectId, {
            keyword: targetKw,
            title: cur.title,
            metaDescription: cur.metaDescription,
            slug: cur.slug,
            content: cur.content,
            coverAlt: cur.coverAlt,
            sectionMarkdown: expDone.sectionMarkdown,
            slotHeading: expStart.slotHeading,
            excludeDraftId,
          });
          cur = { ...merged.fixed, uniqueness: merged.uniqueness, imagePrompt: cur.imagePrompt };
          logs.push(`+ Bagian "${expStart.slotHeading}" (+${merged.addedWords} kata → ${merged.afterWords} kata · Skor ${merged.fixed.quality.score}/100)`);
        }
      } catch (e) {
        logs.push(`Ekspansi bagian #${pass} gagal sementara (${e instanceof Error ? e.message : 'error'})`);
        break;
      }
    }

    return { article: cur, logs };
  };

  const handleFullAutopilot = async () => {
    if (!activeProject) return;
    setBusy(true); setError(null); setNotice(null);
    setProgressPct(5);
    try {
      let targetKw = keyword.trim();
      // Step 1: If no keyword typed, auto-discover the best untapped keyword from Google Suggest ID
      if (targetKw.length < 3) {
        setProgressStage('1/4 Riset keyword terbaik via Google Suggest ID...');
        const disc = await autopilotApi.discover(activeProject.id);
        setDiscovered(disc.keywords || []);
        targetKw = disc.recommended?.keyword || 'cara memilih jasa pembuatan website';
        setKeyword(targetKw);
      }

      // Step 2: Generate full structured SEO article via CET AI Qwen 2.5 14B (async job)
      setProgressPct(12);
      setProgressStage(`2/4 Menulis artikel lengkap (${textModel}) untuk "${targetKw}"...`);
      const textJob = await autopilotApi.startText(activeProject.id, targetKw, textModel);
      const textDone = await pollUntilDone(activeProject.id, textJob.jobId, 'text', targetKw, 10, 20);
      if (!textDone.article) throw new Error('Artikel kosong dari GPU L4.');

      const initialScore = textDone.article.quality.score;
      const initialWords = textDone.article.quality.wordCount;

      // Step 2b: Autonomous Multi-Pass Repair + Section Expansion until >= 650 words & clean SEO!
      const repaired = await runAutonomousRepairLoop(activeProject.id, textDone.article, targetKw, null, 32, 40);
      const a = repaired.article;
      setRepairLog(repaired.logs);

      setTitle(a.title);
      setMetaDesc(a.metaDescription);
      setSlug(a.slug);
      setCoverAlt(a.coverAlt);
      if (a.imagePrompt) setImagePrompt(a.imagePrompt);
      setContent(a.content);
      setQuality(a.quality);
      setDefects(a.defects || []);
      setUniqueness(a.uniqueness || null);

      // Step 3: Generate editorial featured image via CET AI FLUX.2 / Z-Image-Turbo
      let imgUrl = '';
      setProgressPct(74);
      setProgressStage(`3/4 Merender gambar utama (${imageModel})...`);
      try {
        const imgJob = await autopilotApi.startImage(activeProject.id, a.imagePrompt || a.title, targetKw, imageModel);
        const imgDone = await pollUntilDone(activeProject.id, imgJob.jobId, 'image', targetKw, 76, 18);
        if (imgDone.imageProxyUrl) {
          imgUrl = imgDone.imageProxyUrl;
          setCoverPreviewUrl(imgUrl);
        }
      } catch (imgErr) {
        setNotice(`Artikel selesai, namun gambar gagal dirender (${imgErr instanceof Error ? imgErr.message : 'error'}). Anda dapat mencoba render gambar terpisah.`);
      }

      // Step 4: Save draft automatically for human review
      setProgressPct(95);
      setProgressStage('4/4 Menyimpan draft & mengevaluasi skor SEO...');
      const saved = await phase3Api.saveArticleDraft(activeProject.id, {
        keyword: targetKw,
        title: a.title,
        metaDescription: a.metaDescription,
        slug: a.slug,
        content: a.content,
      });
      setEditingId(saved.draft.id);
      setQuality(saved.draft.quality);
      setProgressPct(100);
      setProgressStage('Selesai!');
      const uniqTxt = a.uniqueness ? ` · Unik ${a.uniqueness.uniquenessPct}%` : '';
      setNotice(`Paket SEO selesai! "${a.title}" — Skor: ${initialScore}→${saved.draft.quality.score}/100 (${initialWords}→${saved.draft.quality.wordCount} kata · ${saved.draft.quality.passedCount}/${saved.draft.quality.totalChecks} cek${uniqTxt})${imgUrl ? ' + Featured Image siap!' : ''}.`);
      await load(activeProject.id);
    } catch (err) {
      setProgressStage(null);
      setProgressPct(0);
      setError(err instanceof ApiError ? err.message : err instanceof Error ? err.message : 'Autopilot gagal.');
    } finally {
      setBusy(false);
    }
  };

  const handleRenderImageOnly = async () => {
    if (!activeProject || !imagePrompt.trim()) return;
    setBusy(true); setError(null); setNotice(null);
    setProgressPct(10);
    setProgressStage(`Merender gambar (${imageModel})...`);
    try {
      const imgJob = await autopilotApi.startImage(activeProject.id, imagePrompt.trim(), keyword.trim() || title.trim(), imageModel);
      const imgDone = await pollUntilDone(activeProject.id, imgJob.jobId, 'image', keyword.trim() || title.trim(), 15, 80);
      if (imgDone.imageProxyUrl) {
        setCoverPreviewUrl(imgDone.imageProxyUrl);
        setProgressPct(100);
        setProgressStage('Gambar selesai dirender!');
        setNotice(`Featured image berhasil dirender ulang via ${imageModel}.`);
      } else {
        throw new Error('URL preview gambar kosong dari GPU L4.');
      }
    } catch (err) {
      setProgressStage(null);
      setProgressPct(0);
      setError(err instanceof ApiError ? err.message : err instanceof Error ? err.message : 'Gagal merender gambar.');
    } finally {
      setBusy(false);
    }
  };

  const handleAiSelfRepair = async () => {
    if (!activeProject || !keyword.trim() || content.trim().length < 20) return;
    setBusy(true); setError(null); setNotice(null); setRepairLog([]);
    setProgressPct(6);
    setProgressStage('Menganalisis seluruh cacat artikel & keunikan...');
    try {
      const diagRes = await autopilotApi.autoFix(activeProject.id, {
        keyword: keyword.trim(), title, metaDescription: metaDesc, slug, content, coverAlt, excludeDraftId: editingId,
      });
      const beforeScore = diagRes.beforeScore;
      const beforeWords = quality?.wordCount ?? diagRes.fixed.quality.wordCount;

      const repaired = await runAutonomousRepairLoop(
        activeProject.id,
        { ...diagRes.fixed, imagePrompt },
        keyword.trim(),
        editingId,
        12,
        80,
      );
      const b = repaired.article;
      setTitle(b.title);
      setMetaDesc(b.metaDescription);
      setSlug(b.slug);
      setCoverAlt(b.coverAlt);
      if (b.imagePrompt) setImagePrompt(b.imagePrompt);
      setContent(b.content);
      setQuality(b.quality);
      setDefects(b.defects || []);
      setUniqueness(b.uniqueness || null);
      setRepairLog(repaired.logs);

      // Auto-save repaired draft so improvements are never lost!
      setProgressPct(95);
      setProgressStage('Menyimpan hasil perbaikan total...');
      const saved = await phase3Api.saveArticleDraft(activeProject.id, {
        id: editingId || undefined,
        keyword: keyword.trim(),
        title: b.title,
        metaDescription: b.metaDescription,
        slug: b.slug,
        content: b.content,
      });
      setEditingId(saved.draft.id);
      setQuality(saved.draft.quality);
      setProgressPct(100);
      setProgressStage('Perbaikan total selesai!');
      const uniqTxt = b.uniqueness ? ` · Unik ${b.uniqueness.uniquenessPct}%` : '';
      setNotice(`Perbaikan Total AI selesai & tersimpan! Skor: ${beforeScore} → ${saved.draft.quality.score}/100 (${beforeWords} → ${saved.draft.quality.wordCount} kata · ${saved.draft.quality.passedCount}/${saved.draft.quality.totalChecks} cek${uniqTxt}).`);
      await load(activeProject.id);
    } catch (err) {
      setProgressStage(null);
      setProgressPct(0);
      setError(err instanceof ApiError ? err.message : err instanceof Error ? err.message : 'Gagal menjalankan Perbaikan Total AI.');
    } finally {
      setBusy(false);
    }
  };

  const handleAutoFix = async () => {
    if (!activeProject || !keyword.trim()) return;
    setBusy(true); setError(null); setNotice(null);
    try {
      const res = await autopilotApi.autoFix(activeProject.id, {
        keyword: keyword.trim(), title, metaDescription: metaDesc, slug, content, coverAlt, excludeDraftId: editingId,
      });
      setTitle(res.fixed.title);
      setMetaDesc(res.fixed.metaDescription);
      setSlug(res.fixed.slug);
      setCoverAlt(res.fixed.coverAlt);
      setContent(res.fixed.content);
      setQuality(res.fixed.quality);
      setDefects(res.fixed.defects || []);
      setUniqueness(res.fixed.uniqueness || null);
      const fixDetail = [
        res.fixed.internalLinkAdded ? `internal link ke ${res.fixed.internalLinkAdded.url}` : '',
        ...(res.fixed.deterministicFixes || []),
      ].filter(Boolean).join('; ');
      setNotice(`Auto-Fix SEO selesai! Skor: ${res.beforeScore} -> ${res.fixed.quality.score}/100${fixDetail ? ` (${fixDetail})` : ''}.`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal menjalankan Auto-Fix SEO.');
    } finally {
      setBusy(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProject) return;
    setBusy(true); setError(null); setNotice(null);
    try {
      const res = await phase3Api.saveArticleDraft(activeProject.id, {
        id: editingId || undefined,
        keyword: keyword.trim(),
        title: title.trim(),
        metaDescription: metaDesc.trim(),
        slug: slug.trim(),
        content,
      });
      setEditingId(res.draft.id);
      setQuality(res.draft.quality);
      setNotice(`Draft disimpan (Skor: ${res.draft.quality.score}/100 · ${res.draft.quality.passedCount}/${res.draft.quality.totalChecks} cek).`);
      await load(activeProject.id);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal menyimpan draft.');
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (draftId: string) => {
    if (!activeProject) return;
    try {
      await phase3Api.deleteArticleDraft(activeProject.id, draftId);
      if (editingId === draftId) setEditingId(null);
      await load(activeProject.id);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal menghapus draft.');
    }
  };

  if (!activeProject) {
    return (
      <section className="dash-card">
        <div className="dash-empty-inner">
          <Icon name="file-text" size={26} />
          <p>Pilih proyek website terlebih dahulu untuk menjalankan SEO Autopilot.</p>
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
            <h3>SEO Autopilot — <span className="mono">{activeProject.domain}</span></h3>
            <p>1 layar end-to-end: Riset keyword Google Suggest ID → Tulis artikel Qwen 14B → Gambar FLUX/Z-Image → Auto-Fix SEO → Siap Publish.</p>
          </div>
          <span className={`src-badge ${apStatus?.gpuOnline ? 'src-live' : 'src-off'}`}>
            {apStatus?.gpuOnline ? `GPU L4 ONLINE` : apStatus?.configured ? 'GPU OFFLINE' : 'CHECKING'}
          </span>
        </div>

        <div className="dash-two-col">
          <div className="field">
            <label htmlFor="ap-text-model">Model Penulis (ai.falahw.my.id)</label>
            <select id="ap-text-model" className="dash-select" style={{ maxWidth: '100%' }} value={textModel} onChange={(e) => setTextModel(e.target.value)}>
              <option value="colab-qwen2.5-coder-14b">GPU L4 · Qwen 2.5 14B (Terbaik)</option>
              <option value="colab-dolphin-3-8b">GPU L4 · Dolphin 3.0 8B (Cepat)</option>
              <option value="colab-qwen2.5-coder-7b">GPU L4 · Qwen 2.5 7B (Ringan)</option>
              <option value="auto">GPU L4 · Auto Router</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="ap-img-model">Model Gambar Utama (1024×576)</label>
            <select id="ap-img-model" className="dash-select" style={{ maxWidth: '100%' }} value={imageModel} onChange={(e) => setImageModel(e.target.value)}>
              <option value="colab-flux-sdxl">GPU L4 · FLUX.2-klein-4B (Cepat)</option>
              <option value="colab-z-image-turbo">GPU L4 · Z-Image-Turbo 6B (HD)</option>
            </select>
          </div>
        </div>

        <div className="tool-action-bar">
          <div className="field tool-url-field">
            <label htmlFor="art-keyword">Target Keyword (kosongkan agar AI mencari sendiri dari Google Suggest ID)</label>
            <input
              id="art-keyword"
              name="keyword"
              type="text"
              placeholder="kosongkan untuk riset otomatis atau ketik kata kunci"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
            />
          </div>
          <div className="dash-inline-actions">
            <button type="button" className="btn btn-outline" disabled={busy} onClick={handleDiscover}>
              1. Cari Keyword Terbaik
            </button>
            <button type="button" className="btn btn-primary" disabled={busy || !apStatus?.gpuOnline} onClick={handleFullAutopilot}>
              {busy ? 'Sedang Bekerja...' : '2. Buat Artikel + Gambar Otomatis'}
            </button>
          </div>
        </div>

        {progressStage && (
          <div className="quota-strip">
            <span><strong>{progressPct}%</strong> · {progressStage}</span>
          </div>
        )}

        {discovered.length > 0 && (
          <div className="setup-box">
            <h4>Peluang Keyword Nyata (Google Suggest ID — klik untuk pilih)</h4>
            <div className="dash-inline-actions">
              {discovered.slice(0, 8).map((k) => (
                <button
                  key={k.keyword}
                  type="button"
                  className={`btn btn-sm ${keyword === k.keyword ? 'btn-primary' : 'btn-outline'}`}
                  onClick={() => setKeyword(k.keyword)}
                >
                  {k.keyword} ({k.opportunityScore})
                </button>
              ))}
            </div>
          </div>
        )}

        {error && <div className="alert-box alert-error" role="alert"><Icon name="x" size={16} /><span>{error}</span></div>}
        {notice && <div className="alert-box alert-success" role="status"><Icon name="check" size={16} /><span>{notice}</span></div>}
      </section>

      {(coverPreviewUrl || imagePrompt) && (
        <section className="dash-card">
          <div className="dash-card-head">
            <div><h3>Featured Image (1024×576)</h3><p>Alt SEO: {coverAlt || '—'}</p></div>
            <span className={`src-badge ${coverPreviewUrl ? 'src-live' : 'src-off'}`}>
              {coverPreviewUrl ? 'LIVE GPU L4' : 'PROMPT READY'}
            </span>
          </div>
          {coverPreviewUrl && (
            <img src={coverPreviewUrl} alt={coverAlt || title} style={{ width: '100%', maxWidth: 680, borderRadius: 12, border: '1px solid var(--border)', marginBottom: 12 }} />
          )}
          <div className="tool-action-bar">
            <div className="field tool-url-field">
              <label htmlFor="art-img-prompt">Prompt Gambar (edit lalu render ulang bila perlu)</label>
              <input
                id="art-img-prompt"
                name="imagePrompt"
                type="text"
                value={imagePrompt}
                onChange={(e) => setImagePrompt(e.target.value)}
                placeholder="Prompt bahasa Inggris untuk FLUX.2 / Z-Image-Turbo"
              />
            </div>
            <div className="dash-inline-actions">
              <button type="button" className="btn btn-outline" disabled={busy || !apStatus?.gpuOnline || !imagePrompt.trim()} onClick={handleRenderImageOnly}>
                {coverPreviewUrl ? 'Render Ulang Gambar' : 'Render Gambar'}
              </button>
            </div>
          </div>
        </section>
      )}

      <section className="dash-card">
        <div className="dash-card-head">
          <div>
            <h3>Editor Draft &amp; Auto-Fix SEO</h3>
            <p>Review singkat sebelum diterbitkan ke <code>panel.memet.web.id</code>.</p>
          </div>
          <div className="dash-inline-actions">
            {uniqueness && (
              <span className={`src-badge ${uniqueness.uniquenessPct >= 80 ? 'src-live' : 'src-err'}`}>
                UNIK {uniqueness.uniquenessPct}%
              </span>
            )}
            <span className={`src-badge ${quality && quality.score >= 100 ? 'src-live' : quality && quality.score >= 85 ? 'src-demo' : 'src-off'}`}>
              {quality ? (quality.score >= 100 ? 'SIAP TERBIT · 100/100' : `SKOR ${quality.score}/100`) : 'AUTOPILOT SEO'}
            </span>
          </div>
        </div>

        <form className="auth-form" onSubmit={handleSave}>
          <div className="dash-two-col">
            <div className="field">
              <label htmlFor="art-title">SEO Title (45–65 karakter · sekarang {title.length})</label>
              <input id="art-title" name="title" type="text" required value={title} onChange={(e) => setTitle(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="art-slug">Slug URL</label>
              <input id="art-slug" name="slug" type="text" value={slug} onChange={(e) => setSlug(e.target.value)} />
            </div>
          </div>
          <div className="dash-two-col">
            <div className="field">
              <label htmlFor="art-meta">Meta Description (120–160 karakter · sekarang {metaDesc.length})</label>
              <input id="art-meta" name="metaDescription" type="text" value={metaDesc} onChange={(e) => setMetaDesc(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="art-alt">Alt Text Gambar Utama</label>
              <input id="art-alt" name="coverAlt" type="text" value={coverAlt} onChange={(e) => setCoverAlt(e.target.value)} />
            </div>
          </div>
          <div className="field">
            <Meditor
              value={content}
              onChange={setContent}
              placeholder="Klik '2. Buat Artikel + Gambar Otomatis' di atas atau tulis langsung di Meditor..."
            />
          </div>
          <div className="dash-inline-actions">
            <button type="button" className="btn btn-outline" disabled={busy || !keyword.trim()} onClick={handleAutoFix}>
              Perbaiki SEO Otomatis
            </button>
            <button type="button" className="btn btn-primary" disabled={busy || !apStatus?.gpuOnline || !keyword.trim() || content.trim().length < 20} onClick={handleAiSelfRepair}>
              Perbaiki Total Otomatis (AI)
            </button>
            <button type="submit" className="btn btn-primary" disabled={busy || keyword.trim().length < 2 || title.trim().length < 5}>
              Simpan Draft &amp; Cek Skor
            </button>
            <button type="button" className="btn btn-outline" disabled={!content} onClick={() => copyText('HTML Meditor', markdownToMeditorHtml(content))}>
              {copiedLabel === 'HTML Meditor' ? 'HTML Tersalin!' : 'Copy HTML (Meditor)'}
            </button>
            <button type="button" className="btn btn-outline" disabled={!content} onClick={() => copyText('Markdown', content)}>
              {copiedLabel === 'Markdown' ? 'Tersalin!' : 'Copy Markdown'}
            </button>
            <a className="btn btn-outline" href="https://panel.memet.web.id/" target="_blank" rel="noreferrer">
              Buka Panel Publish
            </a>
          </div>
        </form>

        {repairLog.length > 0 && (
          <div className="setup-box" style={{ marginTop: 14 }}>
            <h4>Log Perbaikan Otomatis ({repairLog.length} tindakan AI)</h4>
            <ul className="compact-list">
              {repairLog.map((l, idx) => <li key={idx}>✅ {l}</li>)}
            </ul>
          </div>
        )}

        {defects.length > 0 && (
          <div className="alert-box alert-error" style={{ marginTop: 14 }} role="status">
            <Icon name="alert" size={16} />
            <div>
              <strong>Temuan yang masih perlu diperbaiki ({defects.length}):</strong>
              <ul className="compact-list" style={{ marginTop: 6 }}>
                {defects.map((d, idx) => <li key={`${d.id}-${idx}`}>{d.label}</li>)}
              </ul>
            </div>
          </div>
        )}

        {quality && (
          <div className="setup-box" style={{ marginTop: 14 }}>
            <h4>Checklist Kualitas SEO ({quality.passedCount}/{quality.totalChecks} lulus)</h4>
            <ul>
              {quality.checks.map((c) => (
                <li key={c.id}>{c.pass ? '✅' : '⚠️'} {c.label} — <strong>{c.value}</strong></li>
              ))}
            </ul>
          </div>
        )}

        <p className="muted-sm">
          Catatan jujur pengindeksan: Google membatasi Indexing API hanya untuk JobPosting/BroadcastEvent. Artikel blog diindeks alami lewat <code>sitemap-articles.xml</code> + tautan internal + kualitas konten, dan status indeksnya dipantau di menu <strong>Google Index Checker</strong>.
        </p>
      </section>

      <section className="dash-card">
        <div className="dash-card-head">
          <div><h3>Draft Tersimpan ({drafts.length})</h3><p>Tersimpan aman &amp; terisolasi per proyek.</p></div>
        </div>
        {drafts.length === 0 ? <p className="muted-sm">Belum ada draft artikel.</p> : (
          <div className="gsc-props-list">
            {drafts.map((d) => (
              <div key={d.id} className="gsc-prop-row">
                <div>
                  <strong>{d.title}</strong>
                  <small>{d.keyword} · Skor: {d.quality.score}/100 ({d.quality.passedCount}/{d.quality.totalChecks} cek) · {d.status === 'AUTO_SEO_READY' || d.quality.score >= 100 ? 'AUTO_SEO_READY' : 'PERLU_PERBAIKAN_OTOMATIS'}</small>
                </div>
                <div className="dash-inline-actions">
                  <button type="button" className="btn btn-outline btn-sm" onClick={() => {
                    setEditingId(d.id); setKeyword(d.keyword); setTitle(d.title); setMetaDesc(d.metaDescription); setSlug(d.slug); setContent(d.content); setQuality(d.quality); setDefects([]);
                  }}>Edit</button>
                  <button type="button" className="btn btn-danger btn-sm" onClick={() => handleDelete(d.id)}>Hapus</button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
