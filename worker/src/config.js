export const API_VERSION = '1.0.0';
export const SERVICE_NAME = 'memet-seo-api';

export const SESSION_COOKIE_NAME = 'memet_seo_session';
export const SESSION_TTL_SECONDS = 60 * 60 * 24; // 24 hours
export const OAUTH_STATE_TTL_SECONDS = 60 * 10; // 10 minutes

export const PBKDF2_ITERATIONS = 100_000; // Cloudflare Workers Web Crypto maximum
export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 128;

export const LOGIN_RATE_LIMIT_WINDOW_SECONDS = 60 * 15; // 15 minutes
export const LOGIN_MAX_FAILS_PER_USER_IP = 5;
export const LOGIN_MAX_FAILS_PER_IP = 15;

export const MAX_PROJECTS_PER_USER = 50;
export const MAX_ACTIVITY_ENTRIES = 25;

// Google Search Console (strictly read-only)
export const GSC_SCOPES = ['https://www.googleapis.com/auth/webmasters.readonly'];
export const GOOGLE_AUTH_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth';
export const GOOGLE_TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';
export const GSC_API_BASE = 'https://www.googleapis.com/webmasters/v3';
export const GSC_INSPECT_API_BASE = 'https://searchconsole.googleapis.com/v1';

export const GSC_CACHE_TTL_ANALYTICS = 60 * 60 * 6; // 6 hours
export const GSC_CACHE_TTL_META = 60 * 60 * 2; // 2 hours
export const GSC_RATE_LIMIT_ANALYTICS_PER_MIN = 30;
export const GSC_RATE_LIMIT_META_PER_MIN = 20;

// Google URL Inspection API quotas & caching
export const GSC_INSPECT_CACHE_TTL = 60 * 60 * 24; // 24 hours
export const GSC_INSPECT_MAX_BATCH = 10;
export const GSC_INSPECT_DAILY_SOFT_CAP = 500;
export const GSC_INSPECT_API_DAILY_LIMIT = 2000;
export const GSC_INSPECT_HISTORY_MAX = 100;

// Sitemap Analyzer limits & caching
export const SITEMAP_CACHE_TTL = 60 * 60 * 6; // 6 hours
export const SITEMAP_LATEST_TTL = 60 * 60 * 24 * 7; // 7 days
export const SITEMAP_MAX_BYTES = 2 * 1024 * 1024; // 2 MB
export const ROBOTS_MAX_BYTES = 256 * 1024; // 256 KB
export const SITEMAP_MAX_CHILDREN = 5;
export const SITEMAP_MAX_REDIRECTS = 3;
export const SITEMAP_TIMEOUT_MS = 8000;
export const SITEMAP_RATE_LIMIT_PER_HOUR = 10;

export const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Cache-Control': 'no-store, no-cache, must-revalidate',
  'Pragma': 'no-cache',
};

// Phase 3.4 — Google Image Index Intelligence
export const IMAGE_AUDIT_MAX_SAMPLE_URLS = 10;
export const IMAGE_AUDIT_HTML_MAX_BYTES = 512 * 1024; // 512 KB
export const IMAGE_AUDIT_RATE_LIMIT_PER_HOUR = 12;
export const IMAGE_AUDIT_LATEST_TTL = 60 * 60 * 24 * 7; // 7 days

// Phase 3.5 — Advanced Keyword Research
export const KEYWORD_CACHE_TTL = 60 * 60 * 24 * 7; // 7 days
export const KEYWORD_RATE_LIMIT_PER_HOUR = 20;
export const KEYWORD_DAILY_BUDGET_CAP = 50; // cost guard per user/day
export const KEYWORD_MAX_CLUSTER_INPUT = 100;

// Phase 3.6 — Organic Traffic Intelligence
export const TRAFFIC_CACHE_TTL = 60 * 60 * 6; // 6 hours

// Phase 3.7 — SEO Article Generator
export const ARTICLE_RATE_LIMIT_PER_HOUR = 10;
export const ARTICLE_DAILY_BUDGET_CAP = 20; // LLM cost guard per user/day
export const ARTICLE_MAX_DRAFTS_PER_PROJECT = 30;
