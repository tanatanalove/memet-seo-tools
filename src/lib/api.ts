export interface ApiErrorPayload {
  code: string;
  message: string;
  missingSecrets?: string[];
  setupInstructions?: string[];
}

export class ApiError extends Error {
  status: number;
  code: string;
  details?: ApiErrorPayload;

  constructor(status: number, payload: ApiErrorPayload) {
    super(payload.message || 'Terjadi kesalahan pada permintaan API.');
    this.status = status;
    this.code = payload.code || 'API_ERROR';
    this.details = payload;
  }
}

export interface AuthUser {
  id: string;
  username: string;
  role: string;
  activeProjectId: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface SessionResponse {
  ok: true;
  user: AuthUser;
  csrfToken: string;
  expiresAt: string;
}

export interface WebsiteProject {
  id: string;
  ownerId: string;
  name: string;
  domain: string;
  url: string;
  verificationStatus: string;
  googleConnected: boolean;
  gscProperty: string | null;
  crawlingEnabled: boolean;
  dataStatus: 'CONNECTED' | 'NOT_CONNECTED';
  createdAt: string;
  updatedAt: string;
}

export interface OverviewMetric {
  value: number | string | null;
  source: 'LIVE' | 'NOT_CONNECTED' | 'DEMO';
  label: string;
}

export interface ActivityEntry {
  id: string;
  ts: string;
  action: string;
  detail: string;
  source: string;
}

export interface DashboardOverviewResponse {
  ok: true;
  generatedAt: string;
  activeProject: WebsiteProject | null;
  gscStatus: 'OAUTH_NOT_CONFIGURED' | 'NOT_CONNECTED' | 'CONNECTED';
  metrics: {
    totalWebsites: OverviewMetric;
    totalUrlsDiscovered: OverviewMetric;
    indexedUrls: OverviewMetric;
    notIndexedUrls: OverviewMetric;
    organicClicks: OverviewMetric;
    organicImpressions: OverviewMetric;
    averageCtr: OverviewMetric;
    averagePosition: OverviewMetric;
    keywordOpportunities: OverviewMetric;
  };
  recentActivity: ActivityEntry[];
  projectsCount: number;
}

export interface GoogleStatusResponse {
  ok: true;
  configured: boolean;
  connected: boolean;
  status: string;
  mode: string;
  scopes: string[];
  redirectUri: string;
  missingSecrets?: string[];
  setupInstructions?: string[];
  selectedProperty: string | null;
  connectedAt?: string | null;
  hasRefreshToken?: boolean;
}

export interface GoogleProperty {
  siteUrl: string;
  permissionLevel: string;
}

export interface SitemapFileReport {
  sourceUrl: string;
  validXml: boolean;
  type: 'urlset' | 'sitemapindex' | 'unknown';
  issues: string[];
  httpStatus: number;
  bytes: number;
  contentType: string;
  redirectCount: number;
  parentSitemap?: string;
  childSitemaps: Array<{ loc: string; lastmod: string | null }>;
  urlCount: number;
  uniqueUrlCount: number;
  duplicateCount: number;
  duplicateSamples: string[];
  lastmod: { present: number; missing: number; invalid: number; oldest: string | null; newest: string | null };
  images: { total: number; unique: number; duplicateCount: number; samples: string[] };
}

export interface SitemapReport {
  projectId: string;
  domain: string;
  analyzedAt: string;
  robotsTxt: {
    url: string;
    accessible: boolean;
    httpStatus: number | null;
    code: string | null;
    sitemapsDeclared: string[];
  };
  totals: {
    filesAnalyzed: number;
    validXmlFiles: number;
    invalidXmlFiles: number;
    urlCount: number;
    uniqueUrlCount: number;
    duplicateCount: number;
    lastmodPresent: number;
    lastmodMissing: number;
    lastmodInvalid: number;
    imageLocTotal: number;
    imageLocUnique: number;
    childSitemapsTruncated: boolean;
  };
  files: SitemapFileReport[];
  errors: Array<{ url: string; code: string; message: string }>;
  dataStatus: string;
  note: string;
}

export interface IndexInspectionItem {
  url: string;
  verdict: string;
  coverageState: string | null;
  robotsTxtState: string | null;
  indexingState: string | null;
  pageFetchState: string | null;
  lastCrawlTime: string | null;
  googleCanonical: string | null;
  userCanonical: string | null;
  crawledAs: string | null;
  mobileUsabilityVerdict: string | null;
  richResultsVerdict: string | null;
  inspectionResultLink: string | null;
  checkedAt: string;
  dataSource: string;
  cached?: boolean;
}

export interface IndexQuotaInfo {
  day: string;
  used: number;
  softCap: number;
  googleDailyLimit: number;
  remaining: number;
}

export interface IndexHistoryResponse {
  ok: true;
  projectId: string;
  gscProperty: string | null;
  gscStatus: string;
  ready: boolean;
  quota: IndexQuotaInfo;
  history: IndexInspectionItem[];
  readOnlyNote: string;
}

// Keep CSRF token strictly in JS memory (never localStorage or URL)
let memoryCsrfToken: string | null = null;

export function setCsrfToken(token: string | null) {
  memoryCsrfToken = token;
}

export function getCsrfToken(): string | null {
  return memoryCsrfToken;
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const method = (init.method || 'GET').toUpperCase();
  const headers = new Headers(init.headers);
  if (init.body !== undefined && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method) && memoryCsrfToken) {
    headers.set('X-CSRF-Token', memoryCsrfToken);
  }

  const res = await fetch(path, {
    ...init,
    method,
    headers,
    credentials: 'same-origin',
  });

  const data = await res.json().catch(() => ({ ok: false, error: { code: 'INVALID_RESPONSE', message: 'Respons server tidak valid.' } }));
  if (!res.ok || data?.ok === false) {
    throw new ApiError(res.status, data?.error || { code: 'API_ERROR', message: `HTTP ${res.status}` });
  }
  return data as T;
}

export const api = {
  async health() {
    return request<{ ok: true; service: string; version: string; authBootstrapped: boolean; googleOAuthConfigured: boolean }>('/api/v1/health');
  },
  async login(username: string, password: string) {
    const res = await request<SessionResponse>('/api/v1/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    });
    setCsrfToken(res.csrfToken);
    return res;
  },
  async me() {
    const res = await request<SessionResponse>('/api/v1/auth/me');
    setCsrfToken(res.csrfToken);
    return res;
  },
  async logout() {
    try {
      return await request<{ ok: true; message: string }>('/api/v1/auth/logout', { method: 'POST', body: JSON.stringify({}) });
    } finally {
      setCsrfToken(null);
    }
  },
  async changePassword(currentPassword: string, newPassword: string) {
    const res = await request<{ ok: true; message: string; sessionsInvalidated: boolean }>('/api/v1/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword }),
    });
    setCsrfToken(null);
    return res;
  },
  async overview() {
    return request<DashboardOverviewResponse>('/api/v1/dashboard/overview');
  },
  async listProjects() {
    return request<{ ok: true; projects: WebsiteProject[]; activeProjectId: string | null; total: number }>('/api/v1/projects');
  },
  async createProject(name: string, domain: string) {
    return request<{ ok: true; project: WebsiteProject }>('/api/v1/projects', {
      method: 'POST',
      body: JSON.stringify({ name, domain }),
    });
  },
  async selectProject(id: string) {
    return request<{ ok: true; activeProjectId: string }>(`/api/v1/projects/${encodeURIComponent(id)}/select`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
  },
  async deleteProject(id: string) {
    return request<{ ok: true; deletedId: string }>(`/api/v1/projects/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },
  async googleStatus() {
    return request<GoogleStatusResponse>('/api/v1/google/status');
  },
  async googleProperties() {
    return request<{ ok: true; configured: boolean; connected: boolean; status: string; properties: GoogleProperty[]; selectedProperty?: string | null; message?: string }>('/api/v1/google/properties');
  },
  async googleOAuthStart() {
    return request<{ ok: true; authUrl: string; mode: string }>('/api/v1/google/oauth/start');
  },
  async googleSelectProperty(siteUrl: string, projectId?: string | null) {
    return request<{ ok: true; selectedProperty: string }>('/api/v1/google/select-property', {
      method: 'POST',
      body: JSON.stringify({ siteUrl, projectId: projectId || null }),
    });
  },
  async googleDisconnect() {
    return request<{ ok: true; connected: false }>('/api/v1/google/disconnect', {
      method: 'POST',
      body: JSON.stringify({}),
    });
  },
  async getLatestSitemap(projectId: string) {
    return request<{ ok: true; report: SitemapReport | null }>(`/api/v1/projects/${encodeURIComponent(projectId)}/sitemap/latest`);
  },
  async analyzeSitemap(projectId: string, options: { sitemapUrl?: string; force?: boolean } = {}) {
    return request<{ ok: true; cached: boolean; report: SitemapReport }>(`/api/v1/projects/${encodeURIComponent(projectId)}/sitemap/analyze`, {
      method: 'POST',
      body: JSON.stringify(options),
    });
  },
  async getIndexHistory(projectId: string) {
    return request<IndexHistoryResponse>(`/api/v1/projects/${encodeURIComponent(projectId)}/index-history`);
  },
  async checkIndexUrls(projectId: string, urls: string[], forceRefresh = false) {
    return request<{
      ok: true;
      projectId: string;
      gscProperty: string;
      apiCallsMade: number;
      quota: IndexQuotaInfo;
      results: IndexInspectionItem[];
      errors: Array<{ url: string; status: number; message: string }>;
    }>(`/api/v1/projects/${encodeURIComponent(projectId)}/index-check`, {
      method: 'POST',
      body: JSON.stringify({ urls, forceRefresh }),
    });
  },
  async diagnoseIndexUrl(projectId: string, url: string, inspection?: Partial<IndexInspectionItem>) {
    return request<{ ok: true; url: string; diagnosis: IndexDiagnosis }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/index-diagnose`,
      { method: 'POST', body: JSON.stringify({ url, inspection }) },
    );
  },
  async getSiteAudit(projectId: string) {
    return request<{ ok: true; projectId: string; domain: string; audit: SiteAuditReport | null }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/site-audit`,
    );
  },
  async scanSiteAudit(projectId: string) {
    return request<{ ok: true; audit: SiteAuditReport }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/site-audit/scan`,
      { method: 'POST', body: JSON.stringify({}) },
    );
  },
};

export interface SiteAuditIssue {
  severity: 'high' | 'medium' | 'low';
  text: string;
}

export interface SiteAuditUrlItem {
  url: string;
  type: 'core' | 'article' | 'service' | 'demo' | 'other';
  title: string | null;
  category: string;
  summary: string | null;
  coverUrl: string | null;
  coverAlt: string | null;
  publishedAt: string | null;
  source: string;
  gscVerdict: string | null;
  gscCoverage: string | null;
  gscLastCrawl: string | null;
  gscInspectionLink: string | null;
  clicks: number | null;
  impressions: number | null;
  ctr: number | null;
  position: number | null;
  seoScore: number;
  gscSeen?: boolean;
  isIndexed?: boolean;
  lockedByIndex?: boolean;
  issues: SiteAuditIssue[];
}

export interface SiteAuditReport {
  projectId: string;
  domain: string;
  scannedAt: string;
  avgSeoScore: number;
  counts: {
    total: number;
    core: number;
    article: number;
    service: number;
    demo: number;
    indexedPass: number;
    indexedVerifiedPass?: number;
    indexedByImpressions?: number;
    notIndexed: number;
    unchecked: number;
    withIssues: number;
    totalIssues: number;
  };
  sourcesUsed: Array<{ id: string; label: string; ok: boolean }>;
  topQueries: Array<{ query: string; clicks: number; impressions: number; ctr: number; position: number }>;
  urls: SiteAuditUrlItem[];
}

export interface IndexDiagnosis {
  category: string;
  severity: 'ok' | 'high' | 'medium';
  title: string;
  rootCause: string;
  fixes: string[];
  recommendedFixes: string[];
  sendToAutopilot: boolean;
  coverageState: string | null;
  verdict: string | null;
  robotsTxtState: string | null;
  googleCanonical: string | null;
  userCanonical: string | null;
  lastCrawlTime: string | null;
  fetchNote: string | null;
  inspectionResultLink?: string | null;
  diagnosedAt: string;
  liveAudit: {
    httpStatus: number;
    finalUrl: string;
    redirectCount: number;
    title: string;
    titleLength: number;
    metaDescLength: number;
    metaRobots: string | null;
    xRobotsTag: string | null;
    canonical: string | null;
    h1Count: number;
    h2Count: number;
    wordCount: number;
    totalImages: number;
    missingAlt: number;
    internalLinks: number;
    findings: string[];
    fixes: string[];
  } | null;
}

// ---- Phase 3.4–3.7 Types ----
export interface ImageOverviewResponse {
  ok: true;
  projectId: string;
  domain: string;
  limitationNotice: string;
  sitemapInventory: {
    available: boolean;
    totalImageLoc: number | null;
    uniqueImageLoc: number | null;
    samples: string[];
    analyzedAt: string | null;
  };
  gscImageSearch: {
    status: string;
    dataStatus: string;
    startDate?: string;
    endDate?: string;
    rows: Array<{ keys?: string[]; clicks?: number; impressions?: number; ctr?: number; position?: number }>;
    cached?: boolean;
  };
  latestAudit: ImageAuditReport | null;
}

export interface ImageAuditReport {
  projectId: string;
  domain: string;
  auditedAt: string;
  onPage: {
    accessible: boolean;
    httpStatus: number | null;
    pageUrl: string;
    totalImages: number;
    missingAlt?: number;
    emptyAlt?: number;
    missingDimensions?: number;
    nonModernFormat?: number;
    missingLazyLoading?: number;
    code?: string;
    message?: string;
    samples: Array<{ index: number; src: string; alt: string | null; width: string | null; height: string | null; loading: string | null; issues: string[] }>;
  };
  statusChecks: Array<{ url: string; status: number | null; ok: boolean; contentType?: string | null; contentLength?: number | null; note?: string }>;
  limitationNotice: string;
}

export interface KeywordItem {
  keyword: string;
  searchVolume: number | null;
  cpc: number | null;
  keywordDifficulty: number | null;
  intent: string;
  isLongTail?: boolean;
  clicks?: number;
  impressions?: number;
  ctr?: number;
  position?: number | null;
  source: string;
}

export interface KeywordCluster {
  clusterId: string;
  label: string;
  intent: string;
  count: number;
  primaryKeyword: string;
  totalVolume: number | null;
  keywords: KeywordItem[];
}

export interface KeywordStatusResponse {
  ok: true;
  projectId: string;
  dataForSeoConfigured: boolean;
  providerStatus: string;
  gscMiningReady: boolean;
  gscStatus: string;
  dailyBudget: { day: string; used: number; cap: number; remaining: number };
  note: string;
}

export interface TrafficIntelligenceResponse {
  ok: true;
  projectId: string;
  property?: string;
  status: string;
  dataStatus: string;
  message?: string;
  cached?: boolean;
  period: { current: { startDate: string; endDate: string }; previous: { startDate: string; endDate: string } } | null;
  insights: {
    currentSummary: { clicks: number; impressions: number; ctr: number; position: number | null };
    prevSummary: { clicks: number; impressions: number; ctr: number; position: number | null };
    delta: { clicks: number; clicksPct: number | null; impressions: number; impressionsPct: number | null; ctrDelta: number; positionDelta: number | null };
    strikingDistance: Array<{ query: string; clicks: number; impressions: number; ctr: number; position: number }>;
    ctrOpportunities: Array<{ query: string; clicks: number; impressions: number; ctr: number; expectedCtr: number; position: number }>;
    pageMovements: Array<{ page: string; clicks: number; prevClicks: number; clicksDelta: number; impressions: number; ctr: number; position: number | null }>;
    trends: Array<{ date: string; clicks: number; impressions: number; ctr: number; position: number | null }>;
  } | null;
}

export interface ArticleQuality {
  wordCount: number;
  keywordOccurrences: number;
  keywordDensityPct: number;
  h1Count: number;
  h2Count: number;
  linkCount: number;
  passedCount: number;
  totalChecks: number;
  score: number;
  checks: Array<{ id: string; label: string; pass: boolean; value: string }>;
  humanReviewRequired: boolean;
}

export interface ArticleBrief {
  keyword: string;
  intent: string;
  intentSource: string;
  serpResearchStatus: string;
  recommendedAngle: string;
  seoMetadata: { titleTemplate: string; metaDescriptionTemplate: string; suggestedSlug: string };
  outline: Array<{ level: string; heading: string }>;
  internalLinkSuggestions: Array<{ url: string; relevanceScore: number; anchorSuggestion: string }>;
  internalLinkNote: string;
  reviewPolicy: string;
}

export interface ArticleDraft {
  id: string;
  projectId: string;
  keyword: string;
  intent: string;
  title: string;
  metaDescription: string;
  slug: string;
  content: string;
  status: string;
  quality: ArticleQuality;
  createdAt: string;
  updatedAt: string;
}

export interface ArticleStatusResponse {
  ok: true;
  projectId: string;
  llm: { configured: boolean; provider: string; model: string | null };
  draftCount: number;
  maxDrafts: number;
  dailyBudget: { day: string; used: number; cap: number; remaining: number };
  humanReviewPolicy: string;
}

export const phase3Api = {
  imageOverview(projectId: string) {
    return request<ImageOverviewResponse>(`/api/v1/projects/${encodeURIComponent(projectId)}/images/overview`);
  },
  imageAudit(projectId: string, payload: { pageUrl?: string; checkSitemapSamples?: boolean }) {
    return request<{ ok: true; report: ImageAuditReport }>(`/api/v1/projects/${encodeURIComponent(projectId)}/images/audit`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  keywordStatus(projectId: string) {
    return request<KeywordStatusResponse>(`/api/v1/projects/${encodeURIComponent(projectId)}/keywords/status`);
  },
  keywordResearch(projectId: string, seedKeyword: string) {
    return request<{ ok: true; status: string; provider: string; items: KeywordItem[]; clusters: KeywordCluster[]; message?: string; cached?: boolean; longTailCount?: number }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/keywords/research`,
      { method: 'POST', body: JSON.stringify({ seedKeyword }) },
    );
  },
  keywordGscMining(projectId: string) {
    return request<{ ok: true; status: string; dataStatus: string; items: KeywordItem[]; clusters: KeywordCluster[]; longTailCount?: number; startDate?: string; endDate?: string }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/keywords/gsc-mining`,
    );
  },
  keywordCluster(projectId: string, keywords: string[]) {
    return request<{ ok: true; source: string; totalKeywords: number; clusters: KeywordCluster[]; note: string }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/keywords/cluster`,
      { method: 'POST', body: JSON.stringify({ keywords }) },
    );
  },
  trafficIntelligence(projectId: string, refresh = false) {
    return request<TrafficIntelligenceResponse>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/traffic/intelligence${refresh ? '?refresh=1' : ''}`,
    );
  },
  articleStatus(projectId: string) {
    return request<ArticleStatusResponse>(`/api/v1/projects/${encodeURIComponent(projectId)}/articles/status`);
  },
  listArticles(projectId: string) {
    return request<{ ok: true; drafts: ArticleDraft[] }>(`/api/v1/projects/${encodeURIComponent(projectId)}/articles`);
  },
  articleBrief(projectId: string, keyword: string) {
    return request<{ ok: true; brief: ArticleBrief }>(`/api/v1/projects/${encodeURIComponent(projectId)}/articles/brief`, {
      method: 'POST',
      body: JSON.stringify({ keyword }),
    });
  },
  articleGenerate(projectId: string, keyword: string) {
    return request<{ ok: true; provider: string; model: string; title: string; metaDescription: string; slug: string; keyword: string; intent: string; content: string; quality: ArticleQuality; status: string }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/articles/generate`,
      { method: 'POST', body: JSON.stringify({ keyword }) },
    );
  },
  saveArticleDraft(projectId: string, draft: { id?: string; keyword: string; title: string; metaDescription: string; slug: string; content: string }) {
    return request<{ ok: true; draft: ArticleDraft }>(`/api/v1/projects/${encodeURIComponent(projectId)}/articles`, {
      method: 'POST',
      body: JSON.stringify(draft),
    });
  },
  deleteArticleDraft(projectId: string, draftId: string) {
    return request<{ ok: true; deletedId: string }>(`/api/v1/projects/${encodeURIComponent(projectId)}/articles/${encodeURIComponent(draftId)}`, {
      method: 'DELETE',
    });
  },
};

// ---- Phase 5 Autopilot API ----
export interface AutopilotKeyword {
  keyword: string;
  seed: string;
  intent: string;
  wordCount: number;
  isLongTail: boolean;
  opportunityScore: number;
  source: string;
  volumeNote: string;
}

export interface AutopilotStatus {
  ok: true;
  configured: boolean;
  gpuOnline: boolean;
  gpuInfo: { gpu: string; activeModel: string; busy: boolean; vramUsedGb: number; vramTotalGb: number } | null;
  textModels: Record<string, { label: string }>;
  imageModels: Record<string, { label: string; steps: number }>;
  indexingHonestyNote?: string;
}

export interface ArticleDefect {
  id: string;
  severity: 'high' | 'medium' | 'low';
  label: string;
}

export interface ArticleUniqueness {
  uniquenessPct: number;
  highestOverlapPct: number;
  mostSimilarTitle: string | null;
}

export interface AutopilotArticle {
  keyword: string;
  title: string;
  metaDescription: string;
  slug: string;
  content: string;
  coverAlt: string;
  coverCaption?: string;
  imagePrompt: string;
  internalLinkAdded?: { url: string; anchor: string } | null;
  deterministicFixes?: string[];
  defects?: ArticleDefect[];
  needsAiRepair?: boolean;
  uniqueness?: ArticleUniqueness;
  quality: ArticleQuality;
}

export const autopilotApi = {
  status(projectId: string) {
    return request<AutopilotStatus>(`/api/v1/projects/${encodeURIComponent(projectId)}/autopilot/status`);
  },
  discover(projectId: string, seed = '') {
    return request<{ ok: true; source: string; seedsChecked: string[]; keywords: AutopilotKeyword[]; recommended: AutopilotKeyword | null; note: string }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/autopilot/discover`,
      { method: 'POST', body: JSON.stringify(seed ? { seed } : {}) },
    );
  },
  startText(projectId: string, keyword: string, textModel: string) {
    return request<{ ok: true; jobId: string; model: string; modelLabel: string; keyword: string; stage: string }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/autopilot/start-text`,
      { method: 'POST', body: JSON.stringify({ keyword, textModel }) },
    );
  },
  startRepair(
    projectId: string,
    payload: { keyword: string; title: string; metaDescription: string; content: string; coverAlt?: string; textModel?: string },
  ) {
    return request<{ ok: true; jobId: string; model: string; issuesTargeted: string[]; stage: string }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/autopilot/repair-text`,
      { method: 'POST', body: JSON.stringify(payload) },
    );
  },
  startExpand(
    projectId: string,
    payload: { keyword: string; title: string; content: string; usedSlots?: string[]; slotId?: string; textModel?: string },
  ) {
    return request<{ ok: true; done: boolean; message?: string; jobId?: string; slotId?: string; slotHeading?: string; model?: string; stage?: string }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/autopilot/expand-section`,
      { method: 'POST', body: JSON.stringify(payload) },
    );
  },
  mergeSection(
    projectId: string,
    payload: {
      keyword: string;
      title: string;
      metaDescription: string;
      slug: string;
      content: string;
      coverAlt?: string;
      sectionMarkdown: string;
      slotHeading?: string;
      excludeDraftId?: string | null;
    },
  ) {
    return request<{
      ok: true;
      beforeWords: number;
      afterWords: number;
      addedWords: number;
      uniqueness: ArticleUniqueness;
      fixed: Omit<AutopilotArticle, 'imagePrompt' | 'coverCaption'>;
    }>(`/api/v1/projects/${encodeURIComponent(projectId)}/autopilot/merge-section`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  startImage(projectId: string, imagePrompt: string, keyword: string, imageModel: string) {
    return request<{ ok: true; jobId: string; model: string; modelLabel: string; usedPrompt: string; stage: string }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/autopilot/start-image`,
      { method: 'POST', body: JSON.stringify({ imagePrompt, keyword, imageModel }) },
    );
  },
  poll(projectId: string, jobId: string, kind: 'text' | 'image' | 'expand', keyword = '') {
    const qs = new URLSearchParams({ kind, keyword }).toString();
    return request<{
      ok: true;
      status: string;
      progress: number;
      stage: string;
      error?: string | null;
      imageProxyUrl?: string;
      sectionMarkdown?: string;
      article?: AutopilotArticle;
    }>(`/api/v1/projects/${encodeURIComponent(projectId)}/autopilot/poll/${encodeURIComponent(jobId)}?${qs}`);
  },
  autoFix(projectId: string, draft: { keyword: string; title: string; metaDescription: string; slug: string; content: string; coverAlt?: string; excludeDraftId?: string | null }) {
    return request<{
      ok: true;
      beforeScore: number;
      fixed: Omit<AutopilotArticle, 'imagePrompt' | 'coverCaption'>;
    }>(`/api/v1/projects/${encodeURIComponent(projectId)}/articles/autofix`, {
      method: 'POST',
      body: JSON.stringify(draft),
    });
  },
};
