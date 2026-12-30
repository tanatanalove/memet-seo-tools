import React, { useEffect, useRef, useState } from 'react';

export type MeditorMode = 'visual' | 'html' | 'markdown';

interface MeditorProps {
  value: string;
  onChange: (markdown: string) => void;
  placeholder?: string;
}

const ALLOWED_TAGS = new Set([
  'P', 'BR', 'H1', 'H2', 'H3', 'H4', 'STRONG', 'B', 'EM', 'I', 'U',
  'UL', 'OL', 'LI', 'BLOCKQUOTE', 'A', 'CODE', 'PRE', 'HR', 'DIV', 'SPAN',
  'TABLE', 'THEAD', 'TBODY', 'TR', 'TH', 'TD',
]);

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function isSafeHref(url: string): boolean {
  const trimmed = String(url || '').trim();
  return /^https?:\/\//i.test(trimmed) || (trimmed.startsWith('/') && !trimmed.startsWith('//'));
}

export function sanitizeMeditorHtml(rawHtml: string): string {
  if (typeof DOMParser === 'undefined') return rawHtml;
  const parser = new DOMParser();
  const doc = parser.parseFromString(`<body>${rawHtml}</body>`, 'text/html');

  const cleanNode = (node: Node): void => {
    const children = Array.from(node.childNodes);
    for (const child of children) {
      if (child.nodeType === Node.ELEMENT_NODE) {
        const el = child as HTMLElement;
        if (!ALLOWED_TAGS.has(el.tagName)) {
          if (el.tagName === 'SCRIPT' || el.tagName === 'STYLE' || el.tagName === 'IFRAME' || el.tagName === 'OBJECT') {
            el.remove();
            continue;
          }
          const frag = doc.createDocumentFragment();
          while (el.firstChild) frag.appendChild(el.firstChild);
          el.replaceWith(frag);
          cleanNode(node);
          continue;
        }
        for (const attr of Array.from(el.attributes)) {
          const name = attr.name.toLowerCase();
          if (el.tagName === 'A' && name === 'href' && isSafeHref(attr.value)) {
            el.setAttribute('rel', 'noopener noreferrer');
            continue;
          }
          if (el.tagName === 'A' && (name === 'target' || name === 'rel')) continue;
          el.removeAttribute(attr.name);
        }
        cleanNode(el);
      } else if (child.nodeType === Node.COMMENT_NODE) {
        child.remove();
      }
    }
  };

  cleanNode(doc.body);
  return doc.body.innerHTML;
}

function inlineMdToHtml(text: string): string {
  let s = escapeHtml(text);
  s = s.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, label, url) => {
    const cleanUrl = url.replace(/&amp;/g, '&').trim();
    if (!isSafeHref(cleanUrl)) return label;
    return `<a href="${escapeHtml(cleanUrl)}" rel="noopener noreferrer">${label}</a>`;
  });
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/\*([^*]+)\*/g, '<em>$1</em>');
  s = s.replace(/`([^`]+)`/g, '<code>$1</code>');
  return s;
}

export function markdownToMeditorHtml(md: string): string {
  const normalized = String(md || '').replace(/\r\n/g, '\n').replace(/([^\n#])\s+(#{1,4}\s+)/g, '$1\n\n$2');
  const lines = normalized.split('\n');
  const out: string[] = [];
  let inUl = false;
  let inOl = false;

  const closeLists = () => {
    if (inUl) { out.push('</ul>'); inUl = false; }
    if (inOl) { out.push('</ol>'); inOl = false; }
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line || line === '.') {
      closeLists();
      continue;
    }
    // Markdown table support (| Col 1 | Col 2 |)
    if (line.startsWith('|') && line.includes('|', 1)) {
      const tableLines: string[] = [];
      let j = i;
      while (j < lines.length && lines[j].trim().startsWith('|')) {
        tableLines.push(lines[j].trim());
        j++;
      }
      if (tableLines.length >= 2 && /^\|[\s:|-]+\|/.test(tableLines[1])) {
        closeLists();
        const parseRow = (r: string) => r.replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
        const headers = parseRow(tableLines[0]);
        const bodyRows = tableLines.slice(2).map(parseRow);
        out.push(
          `<table><thead><tr>${headers.map((h) => `<th>${inlineMdToHtml(h)}</th>`).join('')}</tr></thead>` +
            `<tbody>${bodyRows.map((r) => `<tr>${r.map((c) => `<td>${inlineMdToHtml(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`,
        );
        i = j - 1;
        continue;
      }
    }
    if (/^---+$/.test(line)) {
      closeLists();
      out.push('<hr>');
      continue;
    }
    const hMatch = line.match(/^(#{1,4})\s+(.*)$/);
    if (hMatch) {
      closeLists();
      const lvl = hMatch[1].length;
      out.push(`<h${lvl}>${inlineMdToHtml(hMatch[2])}</h${lvl}>`);
      continue;
    }
    const bqMatch = line.match(/^>\s+(.*)$/);
    if (bqMatch) {
      closeLists();
      out.push(`<blockquote>${inlineMdToHtml(bqMatch[1])}</blockquote>`);
      continue;
    }
    const ulMatch = line.match(/^[-*]\s+(.*)$/);
    if (ulMatch) {
      if (inOl) { out.push('</ol>'); inOl = false; }
      if (!inUl) { out.push('<ul>'); inUl = true; }
      out.push(`<li>${inlineMdToHtml(ulMatch[1])}</li>`);
      continue;
    }
    const olMatch = line.match(/^\d+\.\s+(.*)$/);
    if (olMatch) {
      if (inUl) { out.push('</ul>'); inUl = false; }
      if (!inOl) { out.push('<ol>'); inOl = true; }
      out.push(`<li>${inlineMdToHtml(olMatch[1])}</li>`);
      continue;
    }
    closeLists();
    out.push(`<p>${inlineMdToHtml(line)}</p>`);
  }
  closeLists();
  return sanitizeMeditorHtml(out.join('\n'));
}

function inlineHtmlToMd(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent || '';
  if (node.nodeType !== Node.ELEMENT_NODE) return '';
  const el = node as HTMLElement;
  const inner = Array.from(el.childNodes).map(inlineHtmlToMd).join('');
  switch (el.tagName) {
    case 'STRONG':
    case 'B':
      return inner.trim() ? `**${inner.trim()}**` : '';
    case 'EM':
    case 'I':
      return inner.trim() ? `*${inner.trim()}*` : '';
    case 'U':
      return inner;
    case 'CODE':
      return inner ? `\`${inner}\`` : '';
    case 'BR':
      return '\n';
    case 'A': {
      const href = el.getAttribute('href') || '';
      return isSafeHref(href) ? `[${inner.trim() || href}](${href})` : inner;
    }
    default:
      return inner;
  }
}

export function meditorHtmlToMarkdown(rawHtml: string): string {
  if (typeof DOMParser === 'undefined') return rawHtml;
  const safe = sanitizeMeditorHtml(rawHtml);
  const doc = new DOMParser().parseFromString(`<body>${safe}</body>`, 'text/html');
  const blocks: string[] = [];

  for (const child of Array.from(doc.body.childNodes)) {
    if (child.nodeType === Node.TEXT_NODE) {
      const txt = (child.textContent || '').trim();
      if (txt) blocks.push(txt);
      continue;
    }
    if (child.nodeType !== Node.ELEMENT_NODE) continue;
    const el = child as HTMLElement;
    const tag = el.tagName;
    if (tag === 'H1') blocks.push(`# ${inlineHtmlToMd(el).trim()}`);
    else if (tag === 'H2') blocks.push(`## ${inlineHtmlToMd(el).trim()}`);
    else if (tag === 'H3') blocks.push(`### ${inlineHtmlToMd(el).trim()}`);
    else if (tag === 'H4') blocks.push(`#### ${inlineHtmlToMd(el).trim()}`);
    else if (tag === 'HR') blocks.push('---');
    else if (tag === 'BLOCKQUOTE') blocks.push(`> ${inlineHtmlToMd(el).trim()}`);
    else if (tag === 'UL') {
      const items = Array.from(el.querySelectorAll(':scope > li'))
        .map((li) => `- ${inlineHtmlToMd(li).trim()}`)
        .filter((s) => s.length > 2);
      if (items.length) blocks.push(items.join('\n'));
    } else if (tag === 'OL') {
      const items = Array.from(el.querySelectorAll(':scope > li'))
        .map((li, i) => `${i + 1}. ${inlineHtmlToMd(li).trim()}`)
        .filter((s) => s.length > 3);
      if (items.length) blocks.push(items.join('\n'));
    } else if (tag === 'TABLE') {
      const ths = Array.from(el.querySelectorAll('thead th')).map((th) => inlineHtmlToMd(th).trim());
      const trs = Array.from(el.querySelectorAll('tbody tr')).map((tr) =>
        Array.from(tr.querySelectorAll('td')).map((td) => inlineHtmlToMd(td).trim()),
      );
      if (ths.length) {
        blocks.push([
          `| ${ths.join(' | ')} |`,
          `| ${ths.map(() => '---').join(' | ')} |`,
          ...trs.map((r) => `| ${r.join(' | ')} |`),
        ].join('\n'));
      }
    } else {
      const txt = inlineHtmlToMd(el).trim();
      if (txt) blocks.push(txt);
    }
  }
  return blocks.join('\n\n').trim();
}

export function countEditorWords(md: string): number {
  const plain = String(md || '').replace(/[#*`>[\]()]/g, ' ').trim();
  if (!plain) return 0;
  return plain.split(/\s+/).filter(Boolean).length;
}

export const Meditor: React.FC<MeditorProps> = ({ value, onChange, placeholder }) => {
  const [mode, setMode] = useState<MeditorMode>('visual');
  const [htmlSource, setHtmlSource] = useState<string>(() => markdownToMeditorHtml(value));
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const internalUpdateRef = useRef(false);

  // Sync external updates (e.g. AI generation / Auto-Fix / Draft switch) into Visual & HTML views
  useEffect(() => {
    if (internalUpdateRef.current) {
      internalUpdateRef.current = false;
      return;
    }
    const nextHtml = markdownToMeditorHtml(value);
    setHtmlSource(nextHtml);
    if (canvasRef.current && canvasRef.current.innerHTML !== nextHtml) {
      canvasRef.current.innerHTML = nextHtml;
    }
  }, [value, mode]);

  const emitFromHtml = (rawHtml: string) => {
    const safe = sanitizeMeditorHtml(rawHtml);
    setHtmlSource(safe);
    internalUpdateRef.current = true;
    onChange(meditorHtmlToMarkdown(safe));
  };

  const exec = (cmd: string, arg?: string) => {
    if (!canvasRef.current) return;
    canvasRef.current.focus();
    document.execCommand(cmd, false, arg);
    emitFromHtml(canvasRef.current.innerHTML);
  };

  const switchMode = (next: MeditorMode) => {
    if (next === mode) return;
    if (mode === 'visual' && canvasRef.current) {
      const safe = sanitizeMeditorHtml(canvasRef.current.innerHTML);
      setHtmlSource(safe);
      onChange(meditorHtmlToMarkdown(safe));
    } else if (mode === 'html') {
      onChange(meditorHtmlToMarkdown(htmlSource));
    } else if (mode === 'markdown') {
      setHtmlSource(markdownToMeditorHtml(value));
    }
    setMode(next);
  };

  const handleLink = () => {
    const url = window.prompt('Masukkan URL tautan (https:// atau /halaman):', 'https://memet.web.id/');
    if (!url) return;
    if (!isSafeHref(url)) {
      window.alert('URL harus diawali https://, http://, atau /');
      return;
    }
    exec('createLink', url.trim());
  };

  const wordCount = countEditorWords(value);

  return (
    <div className="meditor-wrap">
      <div className="meditor-label-row">
        <div className="meditor-brand-head">
          <span className="meditor-badge">Meditor</span>
          <span className="meditor-sub">Visual SEO Editor</span>
          <span className="meditor-count">{wordCount} kata</span>
        </div>
        <div className="meditor-mode-switch" role="tablist" aria-label="Mode Meditor">
          <button type="button" role="tab" aria-selected={mode === 'visual'} className={`mode-pill ${mode === 'visual' ? 'active' : ''}`} onClick={() => switchMode('visual')}>
            Visual
          </button>
          <button type="button" role="tab" aria-selected={mode === 'html'} className={`mode-pill ${mode === 'html' ? 'active' : ''}`} onClick={() => switchMode('html')}>
            HTML
          </button>
          <button type="button" role="tab" aria-selected={mode === 'markdown'} className={`mode-pill ${mode === 'markdown' ? 'active' : ''}`} onClick={() => switchMode('markdown')}>
            Markdown
          </button>
        </div>
      </div>

      <div className="meditor-box">
        {mode === 'visual' && (
          <div className="meditor-toolbar" role="toolbar" aria-label="Toolbar Meditor">
            <button type="button" className="mtb-btn" title="Tebal" onMouseDown={(e) => { e.preventDefault(); exec('bold'); }}><b>B</b></button>
            <button type="button" className="mtb-btn" title="Miring" onMouseDown={(e) => { e.preventDefault(); exec('italic'); }}><i>I</i></button>
            <button type="button" className="mtb-btn" title="Garis Bawah" onMouseDown={(e) => { e.preventDefault(); exec('underline'); }}><u>U</u></button>
            <span className="mtb-sep" />
            <button type="button" className="mtb-btn" title="Judul Utama H1" onMouseDown={(e) => { e.preventDefault(); exec('formatBlock', 'H1'); }}>H1</button>
            <button type="button" className="mtb-btn" title="Subjudul H2" onMouseDown={(e) => { e.preventDefault(); exec('formatBlock', 'H2'); }}>H2</button>
            <button type="button" className="mtb-btn" title="Subjudul H3" onMouseDown={(e) => { e.preventDefault(); exec('formatBlock', 'H3'); }}>H3</button>
            <button type="button" className="mtb-btn" title="Paragraf" onMouseDown={(e) => { e.preventDefault(); exec('formatBlock', 'P'); }}>P</button>
            <span className="mtb-sep" />
            <button type="button" className="mtb-btn" title="Daftar Poin" onMouseDown={(e) => { e.preventDefault(); exec('insertUnorderedList'); }}>• List</button>
            <button type="button" className="mtb-btn" title="Daftar Angka" onMouseDown={(e) => { e.preventDefault(); exec('insertOrderedList'); }}>1. List</button>
            <button type="button" className="mtb-btn" title="Kutipan" onMouseDown={(e) => { e.preventDefault(); exec('formatBlock', 'BLOCKQUOTE'); }}>❝ Quote</button>
            <span className="mtb-sep" />
            <button type="button" className="mtb-btn" title="Sisipkan Tautan" onMouseDown={(e) => { e.preventDefault(); handleLink(); }}>Link</button>
            <button type="button" className="mtb-btn" title="Garis Pemisah" onMouseDown={(e) => { e.preventDefault(); exec('insertHorizontalRule'); }}>HR</button>
            <button type="button" className="mtb-btn" title="Bersihkan Format" onMouseDown={(e) => { e.preventDefault(); exec('removeFormat'); }}>Clear</button>
          </div>
        )}

        {mode === 'visual' && (
          <div
            ref={canvasRef}
            className="meditor-canvas"
            contentEditable
            suppressContentEditableWarning
            data-placeholder={placeholder || 'Klik "2. Buat Artikel + Gambar Otomatis" di atas atau mulai menulis di Meditor...'}
            onInput={(e) => emitFromHtml((e.target as HTMLDivElement).innerHTML)}
          />
        )}

        {mode === 'html' && (
          <textarea
            className="meditor-source"
            rows={14}
            aria-label="Kode HTML Meditor"
            value={htmlSource}
            onChange={(e) => emitFromHtml(e.target.value)}
            placeholder="<h2>Subjudul Artikel</h2><p>Isi artikel HTML siap salin ke panel.memet.web.id...</p>"
          />
        )}

        {mode === 'markdown' && (
          <textarea
            className="meditor-source"
            rows={14}
            aria-label="Kode Markdown Meditor"
            value={value}
            onChange={(e) => {
              const md = e.target.value;
              setHtmlSource(markdownToMeditorHtml(md));
              internalUpdateRef.current = true;
              onChange(md);
            }}
            placeholder="# Judul Artikel..."
          />
        )}
      </div>
    </div>
  );
};
