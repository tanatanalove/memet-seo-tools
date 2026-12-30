import React, { useCallback, useEffect, useState } from 'react';
import { BrandLogo } from '../components/BrandLogo';
import { Icon } from '../components/Icons';
import { DashboardOverview } from '../components/DashboardOverview';
import { ProjectsManager } from '../components/ProjectsManager';
import { DashboardSettings } from '../components/DashboardSettings';
import { ModulePreviewPanel } from '../components/ModulePreviewPanel';
import { SitemapAnalyzerPanel } from '../components/SitemapAnalyzerPanel';
import { IndexCheckerPanel } from '../components/IndexCheckerPanel';
import { ImageIntelPanel } from '../components/ImageIntelPanel';
import { KeywordResearchPanel } from '../components/KeywordResearchPanel';
import { OrganicTrafficPanel } from '../components/OrganicTrafficPanel';
import { ArticleGeneratorPanel } from '../components/ArticleGeneratorPanel';
import { SiteAuditPanel } from '../components/SiteAuditPanel';
import {
  api,
  ApiError,
  type AuthUser,
  type DashboardOverviewResponse,
  type WebsiteProject,
} from '../lib/api';

interface DashboardPageProps {
  onRequireLogin: (notice?: string) => void;
  onNavigateHome: () => void;
}

const SIDEBAR_ITEMS = [
  { id: 'overview', label: 'Overview', icon: 'bar-chart' },
  { id: 'projects', label: 'Website Projects', icon: 'globe' },
  { id: 'index-checker', label: 'Google Index Checker', icon: 'search-check' },
  { id: 'image-index', label: 'Image Index Intelligence', icon: 'image' },
  { id: 'keyword-research', label: 'Keyword Research', icon: 'sparkles' },
  { id: 'keyword-clustering', label: 'Keyword Clustering', icon: 'layers' },
  { id: 'article-generator', label: 'SEO Article Generator', icon: 'file-text' },
  { id: 'seo-audit', label: 'Website SEO Audit', icon: 'shield-check' },
  { id: 'sitemap-analyzer', label: 'Sitemap Analyzer', icon: 'git-branch' },
  { id: 'organic-traffic', label: 'Organic Traffic', icon: 'trending-up' },
  { id: 'rank-tracker', label: 'Rank Tracker', icon: 'target' },
  { id: 'settings', label: 'Settings', icon: 'lock' },
];

export const DashboardPage: React.FC<DashboardPageProps> = ({ onRequireLogin, onNavigateHome }) => {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [expiresAt, setExpiresAt] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<string>(() => {
    const seg = window.location.pathname.replace(/^\/app\/?/, '').split('/')[0];
    return SIDEBAR_ITEMS.some((i) => i.id === seg) ? seg : 'overview';
  });
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('memet_seo_sidebar_collapsed') === '1';
    } catch {
      return false;
    }
  });
  const [loading, setLoading] = useState(true);
  const [overview, setOverview] = useState<DashboardOverviewResponse | null>(null);
  const [projects, setProjects] = useState<WebsiteProject[]>([]);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);

  const loadWorkspaceData = useCallback(async () => {
    const [ov, prj] = await Promise.all([api.overview(), api.listProjects()]);
    setOverview(ov);
    setProjects(prj.projects);
    setActiveProjectId(prj.activeProjectId);
  }, []);

  const navigateTab = useCallback((tab: string) => {
    setActiveTab(tab);
    setDrawerOpen(false);
    const nextPath = tab === 'overview' ? '/app' : `/app/${tab}`;
    if (window.location.pathname !== nextPath) {
      window.history.pushState({}, '', nextPath);
    }
    if (tab === 'overview') {
      loadWorkspaceData().catch(() => undefined);
    }
  }, [loadWorkspaceData]);

  useEffect(() => {
    document.title = 'Dashboard — MEMET SEO TOOLS';
    let mounted = true;
    (async () => {
      try {
        const me = await api.me();
        if (!mounted) return;
        setUser(me.user);
        setExpiresAt(me.expiresAt);
        await loadWorkspaceData();
      } catch (err) {
        if (!mounted) return;
        if (err instanceof ApiError && err.status === 401) {
          onRequireLogin();
        } else {
          onRequireLogin('Sesi tidak dapat diverifikasi. Silakan login kembali.');
        }
      } finally {
        if (mounted) setLoading(false);
      }
    })();
    return () => { mounted = false; };
  }, [loadWorkspaceData, onRequireLogin]);

  useEffect(() => {
    const onPop = () => {
      const seg = window.location.pathname.replace(/^\/app\/?/, '').split('/')[0];
      setActiveTab(SIDEBAR_ITEMS.some((i) => i.id === seg) ? seg : 'overview');
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const toggleSidebar = useCallback(() => {
    if (window.innerWidth <= 900) {
      setDrawerOpen((v) => !v);
    } else {
      setSidebarCollapsed((prev) => {
        const next = !prev;
        try { window.localStorage.setItem('memet_seo_sidebar_collapsed', next ? '1' : '0'); } catch { /* ignore */ }
        return next;
      });
    }
  }, []);

  const handleLogout = async () => {
    await api.logout().catch(() => undefined);
    onRequireLogin('Anda telah berhasil keluar dari sesi.');
  };

  const activeProject = projects.find((p) => p.id === activeProjectId) || projects[0] || null;
  const activeItem = SIDEBAR_ITEMS.find((i) => i.id === activeTab) || SIDEBAR_ITEMS[0];

  if (loading && !user) {
    return (
      <div className="auth-shell">
        <div className="dash-loading-center">
          <BrandLogo />
          <p className="muted-sm">Memverifikasi sesi workspace...</p>
        </div>
      </div>
    );
  }

  if (!user) return null;

  return (
    <div className={`dash-shell${sidebarCollapsed ? ' is-collapsed' : ''}`} data-ui-rev="7.2">
      <div
        className={`dash-backdrop${drawerOpen ? ' is-open' : ''}`}
        onClick={() => setDrawerOpen(false)}
        aria-hidden="true"
      />

      <aside className={`dash-sidebar${drawerOpen ? ' is-open' : ''}${sidebarCollapsed ? ' is-collapsed' : ''}`} aria-label="Menu Dashboard">
        <div className="dash-sidebar-head">
          <button type="button" className="brand-btn" onClick={onNavigateHome} title="MEMET SEO TOOLS">
            <BrandLogo compact={sidebarCollapsed} />
          </button>
          <button
            type="button"
            className="dash-close-btn"
            aria-label="Tutup menu sidebar"
            onClick={() => setDrawerOpen(false)}
          >
            <Icon name="x" size={18} />
          </button>
        </div>

        <nav className="dash-nav">
          {SIDEBAR_ITEMS.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`dash-nav-item${activeTab === item.id ? ' is-active' : ''}`}
              aria-current={activeTab === item.id ? 'page' : undefined}
              title={item.label}
              aria-label={item.label}
              onClick={() => navigateTab(item.id)}
            >
              <Icon name={item.icon} size={17} />
              <span className="dash-nav-label">{item.label}</span>
            </button>
          ))}
        </nav>

        <div className="dash-sidebar-foot">
          <div className="dash-user-pill" title={`${user.username} (${user.role})`}>
            <span className="dash-avatar" aria-hidden="true">{user.username.slice(0, 1).toUpperCase()}</span>
            <div className="dash-user-meta">
              <strong className="mono">{user.username}</strong>
              <small>{user.role}</small>
            </div>
          </div>
          <button
            type="button"
            className="btn btn-outline btn-full btn-sm dash-logout-btn"
            onClick={handleLogout}
            title="Keluar"
            aria-label="Keluar dari sesi"
          >
            {sidebarCollapsed ? <Icon name="log-out" size={16} /> : 'Keluar'}
          </button>
        </div>
      </aside>

      <div className="dash-main">
        <header className="dash-topbar">
          <div className="dash-topbar-left">
            <button
              type="button"
              className="sidebar-toggle-btn"
              aria-label={sidebarCollapsed ? 'Perluas menu sidebar' : 'Ciutkan menu sidebar'}
              title={sidebarCollapsed ? 'Tampilkan label menu' : 'Sembunyikan menu jadi ikon'}
              onClick={toggleSidebar}
            >
              <Icon name="menu" size={20} />
            </button>
            <div className="dash-topbar-title">
              <h1>{activeItem.label}</h1>
              <p>
                {activeProject ? (
                  <>Proyek aktif: <strong className="mono">{activeProject.domain}</strong></>
                ) : (
                  'Belum ada proyek website aktif'
                )}
              </p>
            </div>
          </div>

          <div className="dash-topbar-right">
            {projects.length > 0 && (
              <select
                aria-label="Pilih proyek aktif"
                className="dash-select"
                value={activeProject?.id || ''}
                onChange={async (e) => {
                  const id = e.target.value;
                  if (!id) return;
                  await api.selectProject(id);
                  await loadWorkspaceData();
                }}
              >
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>{p.name} ({p.domain})</option>
                ))}
              </select>
            )}
            <button type="button" className="btn btn-outline btn-sm" onClick={onNavigateHome}>
              Landing Page
            </button>
          </div>
        </header>

        <main className="dash-content">
          {activeTab === 'overview' && (
            <DashboardOverview
              data={overview}
              loading={loading}
              onNavigate={navigateTab}
            />
          )}
          {activeTab === 'projects' && (
            <ProjectsManager
              projects={projects}
              activeProjectId={activeProjectId}
              onRefresh={loadWorkspaceData}
              onOpenSettings={() => navigateTab('settings')}
            />
          )}
          {activeTab === 'settings' && (
            <DashboardSettings
              user={user}
              expiresAt={expiresAt}
              activeProject={activeProject}
              onPasswordChanged={(msg) => onRequireLogin(msg)}
              onRefreshAll={loadWorkspaceData}
            />
          )}
          {activeTab === 'index-checker' && (
            <IndexCheckerPanel
              activeProject={activeProject}
              onOpenSettings={() => navigateTab('settings')}
              onOpenProjects={() => navigateTab('projects')}
              onOpenAutopilot={() => navigateTab('article-generator')}
            />
          )}
          {activeTab === 'sitemap-analyzer' && (
            <SitemapAnalyzerPanel
              activeProject={activeProject}
              onOpenProjects={() => navigateTab('projects')}
            />
          )}
          {activeTab === 'image-index' && (
            <ImageIntelPanel
              activeProject={activeProject}
              onOpenProjects={() => navigateTab('projects')}
              onOpenSettings={() => navigateTab('settings')}
            />
          )}
          {(activeTab === 'keyword-research' || activeTab === 'keyword-clustering') && (
            <KeywordResearchPanel
              activeProject={activeProject}
              initialMode={activeTab === 'keyword-clustering' ? 'cluster' : 'research'}
              onOpenProjects={() => navigateTab('projects')}
              onOpenSettings={() => navigateTab('settings')}
            />
          )}
          {activeTab === 'organic-traffic' && (
            <OrganicTrafficPanel
              activeProject={activeProject}
              onOpenProjects={() => navigateTab('projects')}
              onOpenSettings={() => navigateTab('settings')}
            />
          )}
          {activeTab === 'article-generator' && (
            <ArticleGeneratorPanel
              activeProject={activeProject}
              onOpenProjects={() => navigateTab('projects')}
            />
          )}
          {activeTab === 'seo-audit' && (
            <SiteAuditPanel
              activeProject={activeProject}
              onOpenProjects={() => navigateTab('projects')}
              onOpenAutopilot={() => navigateTab('article-generator')}
              onOpenSettings={() => navigateTab('settings')}
            />
          )}
          {!['overview', 'projects', 'settings', 'index-checker', 'sitemap-analyzer', 'image-index', 'keyword-research', 'keyword-clustering', 'organic-traffic', 'article-generator', 'seo-audit'].includes(activeTab) && (
            <ModulePreviewPanel
              moduleKey={activeTab}
              onOpenSettings={() => navigateTab('settings')}
              onOpenProjects={() => navigateTab('projects')}
            />
          )}
        </main>
      </div>
    </div>
  );
};
