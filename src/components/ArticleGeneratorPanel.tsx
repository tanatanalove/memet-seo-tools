import React, { useEffect, useState } from 'react';
import { Icon } from './Icons';
import {
  ApiError,
  phase3Api,
  type ArticleBrief,
  type ArticleDraft,
  type ArticleStatusResponse,
  type WebsiteProject,
} from '../lib/api';

interface ArticleGeneratorPanelProps {
  activeProject: WebsiteProject | null;
  onOpenProjects: () => void;
}

export const ArticleGeneratorPanel: React.FC<ArticleGeneratorPanelProps> = ({ activeProject, onOpenProjects }) => {
  const [status, setStatus] = useState<ArticleStatusResponse | null>(null);
  const [drafts, setDrafts] = useState<ArticleDraft[]>([]);
  const [keyword, setKeyword] = useState('');
  const [brief, setBrief] = useState<ArticleBrief | null>(null);
  const [title, setTitle] = useState('');
  const [metaDesc, setMetaDesc] = useState('');
  const [slug, setSlug] = useState('');
  const [content, setContent] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = async (projectId: string) => {
    try {
      const [s, l] = await Promise.all([phase3Api.articleStatus(projectId), phase3Api.listArticles(projectId)]);
      setStatus(s);
      setDrafts(l.drafts || []);
    } catch {
      // handled per action
    }
  };

  useEffect(() => {
    setBrief(null);
    setDrafts([]);
    setStatus(null);
    if (!activeProject) return;
    load(activeProject.id);
  }, [activeProject?.id]);

  const handleBrief = async () => {
    if (!activeProject || keyword.trim().length < 2) return;
    setBusy(true); setError(null); setNotice(null);
    try {
      const res = await phase3Api.articleBrief(activeProject.id, keyword.trim());
      setBrief(res.brief);
      setTitle(res.brief.seoMetadata.titleTemplate);
      setMetaDesc(res.brief.seoMetadata.metaDescriptionTemplate);
      setSlug(res.brief.seoMetadata.suggestedSlug);
      setNotice('Content brief, outline semantik, dan metadata SEO berhasil disusun.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal membuat content brief.');
    } finally {
      setBusy(false);
    }
  };

  const handleGenerate = async () => {
    if (!activeProject || keyword.trim().length < 2) return;
    setBusy(true); setError(null); setNotice(null);
    try {
      const res = await phase3Api.articleGenerate(activeProject.id, keyword.trim());
      setTitle(res.title);
      setMetaDesc(res.metaDescription);
      setSlug(res.slug);
      setContent(res.content);
      setNotice(`Draft AI dihasilkan via ${res.provider} (${res.model}). Wajib ditinjau manusia sebelum publikasi.`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal menghasilkan artikel AI.');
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
      setNotice(`Draft disimpan (Skor kualitas editorial: ${res.draft.quality.score}/100 · Status: ${res.draft.status}).`);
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
          <p>Pilih proyek website terlebih dahulu untuk menggunakan SEO Article Generator.</p>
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
            <h3>SEO Article Generator — <span className="mono">{activeProject.domain}</span></h3>
            <p>Content brief, outline semantik, checklist kualitas &amp; draft wajib ditinjau manusia.</p>
          </div>
          <span className={`src-badge ${status?.llm.configured ? 'src-live' : 'src-off'}`}>
            LLM: {status?.llm.configured ? status.llm.provider.toUpperCase() : 'PROVIDER_NOT_CONFIGURED'}
          </span>
        </div>

        {status && !status.llm.configured && (
          <div className="alert-box alert-warning">
            <Icon name="lock" size={16} />
            <span>
              API key LLM backend (<code>GEMINI_API_KEY</code> atau <code>OPENAI_API_KEY</code>) belum dikonfigurasi. Fitur <strong>Buat Content Brief &amp; Outline</strong> serta <strong>Editor Draft + Quality Check</strong> tetap berfungsi penuh tanpa AI palsu.
            </span>
          </div>
        )}

        {error && <div className="alert-box alert-error" role="alert"><Icon name="x" size={16} /><span>{error}</span></div>}
        {notice && <div className="alert-box alert-success" role="status"><Icon name="check" size={16} /><span>{notice}</span></div>}

        <div className="tool-action-bar">
          <div className="field tool-url-field">
            <label htmlFor="art-keyword">Target Keyword</label>
            <input
              id="art-keyword"
              name="keyword"
              type="text"
              placeholder="contoh: cara memilih jasa pembuatan website"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
            />
          </div>
          <div className="dash-inline-actions">
            <button type="button" className="btn btn-outline" disabled={busy || keyword.trim().length < 2} onClick={handleBrief}>
              Buat Brief &amp; Outline
            </button>
            <button type="button" className="btn btn-primary" disabled={busy || keyword.trim().length < 2 || !status?.llm.configured} onClick={handleGenerate}>
              Generate Draft (LLM)
            </button>
          </div>
        </div>
      </section>

      {brief && (
        <section className="dash-card">
          <div className="dash-card-head">
            <div>
              <h3>Content Brief — {brief.keyword}</h3>
              <p>{brief.recommendedAngle}</p>
            </div>
            <span className="src-badge src-demo">INTENT: {brief.intent}</span>
          </div>
          <div className="dash-two-col">
            <div className="setup-box">
              <h4>Outline Semantik</h4>
              <ul>
                {brief.outline.map((o) => <li key={`${o.level}-${o.heading}`}><strong>{o.level}</strong> — {o.heading}</li>)}
              </ul>
            </div>
            <div className="setup-box">
              <h4>Saran Internal Link &amp; Kebijakan</h4>
              <p className="muted-sm">{brief.internalLinkNote}</p>
              {brief.internalLinkSuggestions.length > 0 && (
                <ul>{brief.internalLinkSuggestions.map((l) => <li key={l.url} className="mono">{l.url}</li>)}</ul>
              )}
              <p className="muted-sm">Status SERP Research: <code>{brief.serpResearchStatus}</code> · Policy: <code>{brief.reviewPolicy}</code></p>
            </div>
          </div>
        </section>
      )}

      <section className="dash-card">
        <div className="dash-card-head">
          <div><h3>Editor Draft &amp; Evaluasi Kualitas</h3><p>Semua artikel tersimpan sebagai draft (menunggu review manusia).</p></div>
          <span className="src-badge src-off">HUMAN REVIEW REQUIRED</span>
        </div>
        <form className="auth-form" onSubmit={handleSave}>
          <div className="dash-two-col">
            <div className="field">
              <label htmlFor="art-title">SEO Title (45–65 karakter)</label>
              <input id="art-title" name="title" type="text" required value={title} onChange={(e) => setTitle(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="art-slug">Slug URL</label>
              <input id="art-slug" name="slug" type="text" value={slug} onChange={(e) => setSlug(e.target.value)} />
            </div>
          </div>
          <div className="field">
            <label htmlFor="art-meta">Meta Description (120–160 karakter)</label>
            <input id="art-meta" name="metaDescription" type="text" value={metaDesc} onChange={(e) => setMetaDesc(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="art-content">Konten Artikel (Markdown H1–H3)</label>
            <textarea id="art-content" name="content" rows={6} value={content} onChange={(e) => setContent(e.target.value)} placeholder="# Judul Artikel&#10;&#10;## Pendahuluan&#10;Tulis konten bermanfaat..." />
          </div>
          <div className="dash-inline-actions">
            <button type="submit" className="btn btn-primary" disabled={busy || keyword.trim().length < 2 || title.trim().length < 5}>
              Simpan Draft &amp; Cek Kualitas
            </button>
          </div>
        </form>
      </section>

      <section className="dash-card">
        <div className="dash-card-head">
          <div><h3>Draft Tersimpan ({drafts.length})</h3><p>Isolasi penuh per proyek.</p></div>
        </div>
        {drafts.length === 0 ? <p className="muted-sm">Belum ada draft artikel untuk proyek ini.</p> : (
          <div className="gsc-props-list">
            {drafts.map((d) => (
              <div key={d.id} className="gsc-prop-row">
                <div>
                  <strong>{d.title}</strong>
                  <small>{d.keyword} · Skor: {d.quality.score}/100 ({d.quality.passedCount}/{d.quality.totalChecks} cek) · {d.status}</small>
                </div>
                <div className="dash-inline-actions">
                  <button type="button" className="btn btn-outline btn-sm" onClick={() => {
                    setEditingId(d.id); setKeyword(d.keyword); setTitle(d.title); setMetaDesc(d.metaDescription); setSlug(d.slug); setContent(d.content);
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
