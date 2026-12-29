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
};
